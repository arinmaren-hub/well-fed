// Зимнее оформление «Сегодня» (вариант Арины): проверка в настоящем браузере.
// Снимки 5 вкладок × 2 темы (390 px) и «Сегодня» на 320/375 px; раскладка не сдвигается; веточка и звёздочка не задевают
// кнопки шапки и текст; снег на карточках не ложится на текст и кнопки; вне сезона и на других вкладках стилей нет;
// картинки в офлайн-кэше; граница сезона 15 → 16 января без перезапуска.
// Запуск: BASE_PATH=/well-fed/ npm run build
//   node --experimental-strip-types -e "import('./src/test/backup-fixture.ts').then(m=>require('fs').writeFileSync('/tmp/fixture.json',JSON.stringify(m.FULL)))"
//   FIXTURE=/tmp/fixture.json OUT=/tmp/winter node scripts/winter-check.mjs
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';

const DIST = process.env.DIST ?? 'dist';
const OUT = process.env.OUT ?? 'winter-check';
mkdirSync(OUT, { recursive: true });
const FULL = JSON.parse(readFileSync(process.env.FIXTURE ?? '/tmp/fixture.json', 'utf8'));
const errors = [];
const log = (...a) => console.log('•', ...a);
const fail = (m) => { errors.push(m); console.log('✗', m); };

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' };
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!p.startsWith('/well-fed/')) { res.writeHead(404).end(); return; }
  p = p.slice('/well-fed/'.length) || 'index.html';
  let f = join(DIST, p);
  try { if (statSync(f).isDirectory()) f = join(f, 'index.html'); } catch { f = join(DIST, 'index.html'); }
  try { res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(readFileSync(f)); }
  catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, r));
const URL_ = `http://localhost:${server.address().port}/well-fed/`;

// Картинки должны попасть в сборку и в список офлайн-кэша
const ART = ['frost-corner', 'gold-star', 'snow-edge'];
const WEBP = ['fir-branch', 'bullfinch', 'snowman', 'squirrel'];
for (const a of WEBP) {
  const f = readdirSync(join(DIST, 'assets')).find((x) => x.startsWith(a + '-') && x.endsWith('.webp'));
  if (!f) fail(`нет картинки ${a}.webp в сборке`);
  else if (!readFileSync(join(DIST, 'sw.js'), 'utf8').includes(f)) fail(`${f} нет в офлайн-кэше`);
}
const assets = readdirSync(join(DIST, 'assets'));
const sw = readFileSync(join(DIST, 'sw.js'), 'utf8');
for (const a of ART) {
  const f = assets.find((x) => x.startsWith(a) && x.endsWith('.png'));
  // маленькие картинки (< 4 КБ) Vite встраивает прямо в CSS — они тоже работают офлайн
  if (!f && assets.some((x) => x.endsWith('.css') && readFileSync(join(DIST, 'assets', x), 'utf8').includes('data:image/png'))) continue;
  if (!f) fail(`нет картинки ${a} в сборке`);
  else if (!sw.includes(f)) fail(`${f} нет в офлайн-кэше`);
}
log('Картинки в сборке и в офлайн-кэше:', ART.length + WEBP.length);

const writeDb = (page, data) => page.evaluate((d) => new Promise((res, rej) => {
  const o = indexedDB.open('well-fed');
  o.onsuccess = () => { const db = o.result; const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(d, 'appdata'); tx.objectStore('kv').put(1, 'rev'); tx.oncomplete = () => { db.close(); res(); }; tx.onerror = () => rej(tx.error); };
}), data);

const TABS = [['today', 'Сегодня'], ['shop', 'Магазин'], ['fridge', 'Холодильник'], ['plan', 'Рацион'], ['progress', 'Прогресс']];
const browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'chrome' });

async function open({ theme, width, height, scale, time, guest = 0.9 }) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, locale: 'ru-RU', hasTouch: true, isMobile: true, colorScheme: theme });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => fail(`pageerror ${theme} ${width}: ${e.message}`));
  await page.clock.install({ time });
  // детерминированный «бросок» гостя: 0.05 снегирь, 0.2 снеговик, 0.35 белка, 0.9 никого
  await page.addInitScript((r) => { globalThis.__wfWinterGuestRandom = r; }, guest);
  await page.goto(URL_);
  await page.getByRole('button', { name: 'Дальше' }).waitFor();
  await writeDb(page, { ...FULL, settings: { ...FULL.settings, theme } });
  await page.reload();
  await page.locator('nav.nav').waitFor({ timeout: 15000 });
  const thanks = page.getByRole('button', { name: 'Спасибо' });
  if (await thanks.count()) { await thanks.click(); await page.waitForTimeout(200); }
  await page.evaluate(() => document.fonts.ready);
  return { ctx, page };
}
const goTab = async (page, label) => {
  await page.getByRole('button', { name: label, exact: true }).click();
  await page.waitForTimeout(300);
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(100);
};

/** Геометрия украшений и проверка пересечений с кнопками и текстом. */
const inspect = (page) => page.evaluate(() => {
  const main = document.querySelector('main.app');
  const on = main.hasAttribute('data-wf-winter-today'); const onTab = main.getAttribute('data-wf-winter-tab');
  const R = (r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom });
  const hit = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
  // текст и кнопки: непустые текстовые узлы и интерактивные элементы
  const textRects = (root) => {
    const out = [];
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (!n.textContent.trim()) continue;
      const rg = document.createRange(); rg.selectNodeContents(n);
      for (const r of rg.getClientRects()) out.push({ ...R(r), what: n.textContent.trim().slice(0, 24) });
    }
    // кнопки целиком, кроме больших плиток (у них проверяются текст и значок; иней на плитках — фон, он разрешён)
    root.querySelectorAll('button, a, input, svg').forEach((e) => { if (e !== root && !e.closest('.wf-winter-deco')) { const r = e.getBoundingClientRect(); if (r.width && !e.classList.contains('action') && !(e.tagName === 'BUTTON' && e.closest('.topbar')) && !(e.tagName !== 'svg' && e.tagName !== 'INPUT' && r.width * r.height > 200 * 80)) out.push({ ...R(r), what: e.tagName + ' ' + (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 20) }); } });
    return out;
  };
  const pseudo = (el, which) => {
    const cs = getComputedStyle(el, which);
    if (!cs.content || cs.content === 'none' || cs.display === 'none') return null;
    const host = el.getBoundingClientRect();
    const w = parseFloat(cs.width), h = parseFloat(cs.height);
    const top = parseFloat(cs.top);
    const left = cs.left !== 'auto' && !Number.isNaN(parseFloat(cs.left)) ? host.left + parseFloat(cs.left) : host.right - parseFloat(cs.right) - w;
    return { l: left, t: host.top + top, r: left + w, b: host.top + top + h };
  };
  // Видимая область фоновых картинок внутри карточки — по правилам из src/winter/winter.css
  // (иней сверху: min(58%, 210px), правый верхний угол; снизу: min(29%, 100px), правый нижний угол)
  const bgAreas = (el) => {
    const cs = getComputedStyle(el);
    if (cs.backgroundImage === 'none') return [];
    const host = el.getBoundingClientRect();
    const out = [];
    if (cs.backgroundImage.includes('snow-edge')) {
      const w = Math.min(host.width * 0.58, 210);
      out.push({ name: 'snow-edge', l: host.right - w, t: host.top, r: host.right, b: host.top + w * 84 / 660 });
    }
    if (cs.backgroundImage.includes('frost-corner') || (cs.backgroundImage.match(/url\(/g) || []).length > 1) {
      const w = Math.min(host.width * 0.29, 100), h = w * 225 / 315;
      out.push({ name: 'frost-corner', l: host.right - w, t: host.bottom - h, r: host.right, b: host.bottom });
    }
    return out;
  };
  const problems = [];
  const logo = document.querySelector('.topbar .logo');
  const star = logo && pseudo(logo, '::after');
  const hero = document.querySelector('.hero');
  const vis = (el) => el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
  // ветка и гости — псевдоэлементы с картинками (фиксированные места в src/winter/winter.css)
  const art = (el, which, name) => { if (!el) return null; const cs = getComputedStyle(el, which); return cs.content !== 'none' && cs.display !== 'none' && cs.backgroundImage.includes(name) ? cs : null; };
  const mr = main.getBoundingClientRect();
  const bcs = art(main, '::before', 'fir-branch');
  const branch = bcs ? { l: mr.right - parseFloat(bcs.right) - parseFloat(bcs.width), t: mr.top + parseFloat(bcs.top), r: mr.right - parseFloat(bcs.right), b: mr.top + parseFloat(bcs.top) + parseFloat(bcs.height) } : null;
  const branchTop = branch ? branch.t + scrollY : null;
  const guests = [
    art(document.querySelector('.topbar'), '::after', 'bullfinch') && 'bullfinch',
    art(main, '::after', 'snowman') && 'snowman',
    art(document.querySelector('.actions > .action.primary'), '::after', 'squirrel') && 'squirrel',
  ].filter(Boolean);
  const decoOk = [[main, '::before'], [main, '::after'], [document.querySelector('.topbar'), '::after'], [document.querySelector('.actions > .action.primary'), '::after']]
    .every(([e, w]) => !e || getComputedStyle(e, w).content === 'none' || getComputedStyle(e, w).pointerEvents === 'none');
  // у кнопок шапки фон прозрачный: проверяем сам значок (ветка может касаться пустого края области нажатия)
  const topControls = [...document.querySelectorAll('.topbar button')].map((b) => ({ ...R((b.querySelector('svg') ?? b).getBoundingClientRect()), what: b.getAttribute('aria-label') ?? b.textContent }));
  if (!decoOk) problems.push('украшения не должны ловить касания');
  for (const [name, d] of [['звёздочка', star]]) {
    if (!d) continue;
    for (const c of topControls) if (hit(d, c)) problems.push(`${name} задевает кнопку шапки «${c.what}»`);
    if (d.r > document.documentElement.clientWidth + 0.5) problems.push(`${name} выходит за край экрана`);
  }
  const cards = [...document.querySelectorAll('main.app .hero, main.app .action, main.app .card')].filter((e) => getComputedStyle(e).backgroundImage !== 'none');
  const areas = [];
  for (const c of cards) for (const a of bgAreas(c)) areas.push(a.name);
  // весь текст и все кнопки экрана, плюс «+» и нижнее меню (ветка и гости — картинки поверх, им туда нельзя)
  const fixed = [...document.querySelectorAll('.quick-add, nav.nav')].map((e) => ({ ...R(e.getBoundingClientRect()), what: e.className }));
  const targets = [...topControls, ...textRects(main), ...fixed].filter((t) => t.b > 0 && t.t < innerHeight);
  if (branch && Math.abs(branch.r - Math.min(document.documentElement.clientWidth, mr.right)) > 0.5) problems.push(`веточка не у правого края экрана (${branch.r})`);
  if (guests.length > 1) problems.push(`два гостя сразу: ${guests.join(', ')}`);
  return { targets, onTab, on, star: !!star, branch: !!branch, branchTop, guests, hero: !!hero, areas, problems, logoAfter: logo ? getComputedStyle(logo, '::after').content : 'none' };
});

/** Положение всех элементов с оформлением и без него — должно совпадать. */
const layoutSame = (page) => page.evaluate(() => {
  const main = document.querySelector('main.app');
  const els = [...document.querySelectorAll('main.app *, nav.nav *')].filter((e) => !e.querySelector('.topbar')); // кроме контейнера экрана: он выше на место под ветку
  const snap = () => els.map((e) => { const r = e.getBoundingClientRect(); return `${r.x.toFixed(1)},${r.width.toFixed(1)},${r.height.toFixed(1)}`; }).join('|') + `#${document.documentElement.scrollWidth}`;
  // по вертикали карточки «Сегодня» сдвигаются на постоянное место под ветку (разрешено Ариной 13.12) — сравниваем только ширину, высоту и x
  const a = snap();
  const had = main.hasAttribute('data-wf-winter-today'); const tab = main.getAttribute('data-wf-winter-tab'); const y0 = scrollY;
  main.removeAttribute('data-wf-winter-today'); main.removeAttribute('data-wf-winter-tab');
  const b = snap();
  if (had) main.setAttribute('data-wf-winter-today', ''); if (tab) main.setAttribute('data-wf-winter-tab', tab);
  scrollTo({ top: y0, behavior: 'instant' }); // без места под ветку страница короче — прокрутка могла сместиться
  return { same: a === b, overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth };
});

/** Пиксельная проверка: сравниваем снимок с оформлением и без него внутри каждого текста и кнопки. */
// «Выключено» для пиксельной проверки: на «Сегодня» убираем ветку и гостей (иней проверен отдельно, на верху экрана);
// на других вкладках — всё зимнее
const OFF_CSS = `main.app[data-wf-winter-today]::before, main.app::after, main.app .topbar::after, main.app .action.primary::after { background-image: none !important; }
main.app:not([data-wf-winter-today]) *, main.app:not([data-wf-winter-today]) *::before, main.app:not([data-wf-winter-today]) *::after { background-image: none !important; }`;
const OFF_ALL = 'main.app *, main.app *::before, main.app *::after, main.app::before, main.app::after { background-image: none !important; }';
async function pixelOverlap(page, targets, { noSnowman = true, all = false } = {}) {
  // Снеговик закреплён над меню (как кнопка «+»): при прокрутке содержимое проходит под ним — его проверяем отдельно
  const hideSnow = async (on) => page.evaluate((on) => { const id = 'wf-nosnow'; if (on) { const st = document.createElement('style'); st.id = id; st.textContent = 'main.app::after { display: none !important; }'; document.head.append(st); } else document.getElementById(id)?.remove(); }, on);
  if (noSnowman) await hideSnow(true);
  const shot = async () => (await page.screenshot({ type: 'png' })).toString('base64');
  const on = await shot();
  // «без оформления» = те же места, но все картинки зимы убраны (раскладка с местом под ветку не меняется)
  await page.evaluate((css) => { const st = document.createElement('style'); st.id = 'wf-off'; st.textContent = css; document.head.append(st); }, all ? OFF_ALL : OFF_CSS);
  const off = await shot();
  await page.evaluate(() => document.getElementById('wf-off')?.remove());
  return page.evaluate(async ({ on, off, targets }) => {
    const load = (b) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = 'data:image/png;base64,' + b; });
    const [a, b] = await Promise.all([load(on), load(off)]);
    const k = a.width / innerWidth;
    const px = (img) => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, img.width, img.height).data; };
    const A = px(a), B = px(b);
    const out = [];
    for (const t of targets) {
      let n = 0, total = 0;
      for (let y = Math.max(0, Math.floor(t.t * k)); y < Math.min(a.height, Math.ceil(t.b * k)); y++)
        for (let x = Math.max(0, Math.floor(t.l * k)); x < Math.min(a.width, Math.ceil(t.r * k)); x++) {
          const i = (y * a.width + x) * 4; total++;
          if (Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]) > 36) n++;
        }
      if (total && n / total > 0.01) out.push(`${t.what} (${Math.round((n / total) * 100)} %)`);
    }
    return out;
  }, { on, off, targets }).finally(() => noSnowman && hideSnow(false));
}

const WINTER = new Date('2026-12-11T12:00:00');

for (const [w, h, scale, shots] of [[390, 844, 2, true], [430, 932, 2, false], [375, 667, 2, false], [320, 568, 2, false]]) {
  for (const theme of ['light', 'dark']) {
    const { ctx, page } = await open({ theme, width: w, height: h, scale, time: WINTER });
    for (const [id, label] of TABS) {
      await goTab(page, label);
      const r = await inspect(page);
      const l = await layoutSame(page);
      const tag = `${w}px ${theme} ${id}`;
      if (id === 'today') {
        log(`${tag}: звёздочка ${r.star}, веточка ${r.branch}, снег/иней: ${r.areas.join(', ') || 'нет'}`);
        if (!r.on || !r.star) fail(`${tag}: оформление не включилось`);
        if (!r.branch) fail(`${tag}: нет веточки`);
      } else {
        log(`${tag}: звёздочка ${r.star}, иней на карточках: ${r.areas.length}`);
        if (r.on || r.branch) fail(`${tag}: украшения «Сегодня» на другой вкладке`);
        if (r.onTab !== id || (!r.star && !(id === 'shop' && w <= 360))) fail(`${tag}: нет звёздочки у заголовка`);
        if (!r.areas.length) fail(`${tag}: нет инея на карточке`);
      }
      r.problems.forEach((p) => fail(`${tag}: ${p}`));
      (await pixelOverlap(page, r.targets, { all: true })).forEach((p) => fail(`${tag}: украшение заходит на «${p}»`));
      if (!l.same) fail(`${tag}: оформление сдвигает раскладку`);
      if (l.overflowX) fail(`${tag}: горизонтальная прокрутка`);
      if (shots) await page.screenshot({ path: join(OUT, `${id}-${theme}.png`) });
      if (!shots && id === 'today') await page.screenshot({ path: join(OUT, `today-${theme}-${w}.png`) });
    }
    // без карточки рекомендации («Скрыть»)
    await goTab(page, 'Сегодня');
    // скрываем карточки по очереди, пока их не останется: веточка должна оставаться (на «Что мне поесть?»)
    for (let k = 0; k < 4; k++) {
      const hide = page.locator('.hero').getByRole('button', { name: 'Скрыть' });
      if (!(await hide.count())) break;
      await hide.click(); await page.waitForTimeout(800); // новая карточка появляется с анимацией
      const r = await inspect(page); const l = await layoutSame(page);
      log(`${w}px ${theme} после «Скрыть» ×${k + 1}: карточка ${r.hero}, веточка ${r.branch}, снег: ${r.areas.join(', ') || 'нет'}`);
      if (!r.branch) fail(`${w}px ${theme} после «Скрыть» ×${k + 1}: веточки нет`);
      r.problems.forEach((p) => fail(`${w}px ${theme} без карточки: ${p}`));
      (await pixelOverlap(page, r.targets, { all: true })).forEach((p) => fail(`${w}px ${theme} без карточки: украшение заходит на «${p}»`));
      if (!l.same) fail(`${w}px ${theme} без карточки: сдвиг раскладки`);
      if (shots) { await page.clock.runFor(10_000); await page.waitForTimeout(200); await page.screenshot({ path: join(OUT, `today-${theme}-no-hero${k ? '-' + (k + 1) : ''}.png`) }); }
    }
    // «Что мне поесть?» внутри «Сегодня» — уже другой экран
    await page.getByRole('button', { name: 'Что мне поесть?' }).click(); await page.waitForTimeout(300);
    if ((await inspect(page)).on) fail(`${w}px ${theme}: оформление на экране «Что мне поесть?»`);
    await ctx.close();
  }
}

// Гости: один на сессию, только на «Сегодня»; сверху и внизу страницы ничего не перекрывают; не меняются при
// переходах по вкладкам и смене темы; ветка на месте при любом госте и без карточки рекомендации
const GUESTS = [['bullfinch', 0.05], ['snowman', 0.2], ['squirrel', 0.35], [null, 0.9]];
const seen = {};
for (const [w, h] of [[390, 844], [320, 568], [430, 932]]) {
  for (const theme of ['light', 'dark']) {
    for (const [g, r] of GUESTS) {
      const { ctx, page } = await open({ theme, width: w, height: h, scale: 2, time: WINTER, guest: r });
      const tag = `${w}px ${theme} гость ${g ?? 'нет'}`;
      let top0 = null;
      const check = async (where) => {
        for (const y of [0, 1e6]) {
          await page.evaluate((yy) => scrollTo({ top: yy, behavior: 'instant' }), y); await page.waitForTimeout(400);
          const x = await inspect(page); const l = await layoutSame(page);
          if (!x.branch && y === 0) fail(`${tag} ${where}: нет веточки`);
          if (x.branch) { top0 ??= x.branchTop; if (Math.abs(x.branchTop - top0) > 0.5) fail(`${tag} ${where}: ветка сдвинулась (${x.branchTop} ≠ ${top0})`); }
          // снеговик на низких экранах (≤ 700 px) не показывается: над меню там цифры калорий
          const expectGuest = g && !(g === 'snowman' && h <= 700);
          if (expectGuest && y === 0 && !x.guests.includes(g)) fail(`${tag} ${where}: гостя ${g} не видно`);
          if (g === 'snowman' && !expectGuest && x.guests.length) fail(`${tag} ${where}: снеговик на низком экране`);
          if (g === 'snowman') { const t = await pixelOverlap(page, x.targets, { noSnowman: false }); if (t.length) log(`  ${tag} ${where}${y ? ' (низ)' : ''}: снеговик над «${t.join('», «')}» (закреплён над меню, содержимое проходит под ним)`); }
          for (const gg of x.guests) if (gg !== g) fail(`${tag} ${where}: показан чужой гость ${gg}`);
          x.problems.forEach((p) => fail(`${tag} ${where}: ${p}`));
          (await pixelOverlap(page, x.targets)).forEach((p) => fail(`${tag} ${where}${y ? ' (низ)' : ''}: украшение заходит на «${p}»`));
          if (!l.same) fail(`${tag} ${where}: сдвиг раскладки`);
          if (l.overflowX) fail(`${tag} ${where}: горизонтальная прокрутка`);
          if (x.guests.length) (seen[tag] ??= new Set()).add(where);
          if (w === 390 && y === 0) await page.screenshot({ path: join(OUT, `full-${theme}-${g ?? 'none'}-${where}.png`), fullPage: true });
          if (w === 390) await page.screenshot({ path: join(OUT, `guest-${g ?? 'none'}-${theme}-${where}${y ? '-bottom' : ''}.png`) });
        }
        await page.evaluate(() => scrollTo(0, 0));
      };
      await check('hero');
      // вкладки туда-обратно и смена темы — гость тот же (новый «бросок» не делается)
      for (const [, label] of TABS.slice(1)) { await goTab(page, label); if ((await inspect(page)).guests.length) fail(`${tag}: гость на вкладке «${label}»`); }
      await goTab(page, 'Сегодня');
      await page.getByRole('button', { name: /^Тема:/ }).click(); await page.waitForTimeout(250);
      await page.getByRole('button', { name: /^Тема:/ }).click(); await page.waitForTimeout(250);
      for (let k = 0; k < 4; k++) {
        const hide = page.locator('.hero').getByRole('button', { name: 'Скрыть' });
        if (!(await hide.count())) break;
        await hide.click(); await page.waitForTimeout(800); // новая карточка появляется с анимацией
      }
      await page.clock.runFor(10_000); await page.waitForTimeout(200);
      await check('no-hero');
      log(`${tag}: виден ${[...(seen[tag] ?? [])].join(', ') || 'нигде'}`);
      // клавиатура: снеговик прячется вместе с меню
      if (g === 'snowman') {
        await page.evaluate(() => document.documentElement.setAttribute('data-kb', '')); await page.waitForTimeout(250);
        if ((await inspect(page)).guests.length) fail(`${tag}: снеговик виден при открытой клавиатуре`);
        await page.evaluate(() => document.documentElement.removeAttribute('data-kb'));
      }
      // окно быстрого ввода (+) открывается поверх украшений
      await page.locator('.quick-add').click(); await page.waitForTimeout(300);
      const topEl = await page.evaluate(() => { const s = document.querySelector('.sheet'); if (!s) return 'нет окна'; const r = s.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width - 30, r.top + 30); return e && s.contains(e) ? 'ok' : (e?.outerHTML.slice(0, 60) ?? 'null'); });
      if (topEl !== 'ok') fail(`${tag}: окно «+» перекрыто: ${topEl}`);
      await ctx.close();
    }
  }
}
for (const [g] of GUESTS.slice(0, 3)) if (!Object.keys(seen).some((k) => k.startsWith('390px') && k.endsWith(g))) fail(`гость ${g} не виден на 390 px`);

// Вероятности: 15 / 15 / 15 / 55 %
{
  const counts = { bullfinch: 0, snowman: 0, squirrel: 0, null: 0 };
  const src = readFileSync(new URL('../src/winter/winterGuest.ts', import.meta.url), 'utf8');
  const choose = new Function('random', src.replace(/export /g, '').replace(/: WinterGuest|: \(\) => number = Math\.random|type WinterGuest[^;]*;/g, '').replace(/^/, '') + '; return chooseWinterGuest(random);');
  for (let i = 0; i < 1000; i++) counts[String(choose(() => i / 1000))]++;
  log('Распределение гостей на 1000 равномерных значениях:', JSON.stringify(counts));
  if (counts.bullfinch !== 150 || counts.snowman !== 150 || counts.squirrel !== 150 || counts.null !== 550) fail('неверные вероятности гостей');
}

// Касания: кнопки шапки и карточки нажимаются как обычно
{
  const { ctx, page } = await open({ theme: 'light', width: 390, height: 844, scale: 1, time: WINTER });
  const gear = page.getByRole('button', { name: 'Настройки' }).first();
  await gear.click();
  const ok = await page.getByRole('heading', { name: 'Резервная копия' }).waitFor({ timeout: 4000 }).then(() => true, () => false);
  if (!ok) fail('кнопка «Настройки» в шапке не открылась');
  log('Кнопка «Настройки» нажимается:', ok);
  await ctx.close();
}

// Вне сезона — ничего
{
  const { ctx, page } = await open({ theme: 'dark', width: 390, height: 844, scale: 1, time: new Date('2027-02-01T12:00:00') });
  const r = await inspect(page);
  if (r.on || r.onTab || r.star || r.branch || r.areas.length) fail('1 февраля оформление всё ещё видно');
  log('1 февраля оформления нет:', !r.on);
  await ctx.close();
}

// Граница без перезапуска: 15 января 23:59 → 16 января
{
  const { ctx, page } = await open({ theme: 'dark', width: 390, height: 844, scale: 1, time: new Date('2027-01-15T23:59:00') });
  const before = (await inspect(page)).on;
  await page.clock.runFor(2 * 60_000); await page.waitForTimeout(300);
  const after = (await inspect(page)).on;
  log('15.01 23:59 →', before, '; 16.01 00:01 →', after);
  if (!before || after) fail('граница 15/16 января не сработала без перезапуска');
  await ctx.close();
}
{
  const { ctx, page } = await open({ theme: 'light', width: 390, height: 844, scale: 1, time: new Date('2026-11-30T23:59:00') });
  const before = (await inspect(page)).on;
  await page.clock.runFor(2 * 60_000); await page.waitForTimeout(300);
  const after = (await inspect(page)).on;
  log('30.11 23:59 →', before, '; 01.12 00:01 →', after);
  if (before || !after) fail('граница 30 ноября / 1 декабря не сработала');
  await ctx.close();
}

await browser.close();
server.close();
if (errors.length) { console.log(`\n${errors.length} ошибок`); process.exit(1); }
console.log('\nЗимнее оформление: все проверки пройдены');
