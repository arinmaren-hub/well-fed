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

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' };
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
const ART = ['fir-branch', 'frost-corner', 'gold-star', 'snow-edge'];
const assets = readdirSync(join(DIST, 'assets'));
const sw = readFileSync(join(DIST, 'sw.js'), 'utf8');
for (const a of ART) {
  const f = assets.find((x) => x.startsWith(a) && x.endsWith('.png'));
  // маленькие картинки (< 4 КБ) Vite встраивает прямо в CSS — они тоже работают офлайн
  if (!f && assets.some((x) => x.endsWith('.css') && readFileSync(join(DIST, 'assets', x), 'utf8').includes('data:image/png'))) continue;
  if (!f) fail(`нет картинки ${a} в сборке`);
  else if (!sw.includes(f)) fail(`${f} нет в офлайн-кэше`);
}
log('Картинки в сборке и в офлайн-кэше:', ART.length);

const writeDb = (page, data) => page.evaluate((d) => new Promise((res, rej) => {
  const o = indexedDB.open('well-fed');
  o.onsuccess = () => { const db = o.result; const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(d, 'appdata'); tx.objectStore('kv').put(1, 'rev'); tx.oncomplete = () => { db.close(); res(); }; tx.onerror = () => rej(tx.error); };
}), data);

const TABS = [['today', 'Сегодня'], ['shop', 'Магазин'], ['fridge', 'Холодильник'], ['plan', 'Рацион'], ['progress', 'Прогресс']];
const browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'chrome' });

async function open({ theme, width, height, scale, time }) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, locale: 'ru-RU', hasTouch: true, isMobile: true, colorScheme: theme });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => fail(`pageerror ${theme} ${width}: ${e.message}`));
  await page.clock.install({ time });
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
    root.querySelectorAll('button, a, input, svg').forEach((e) => { if (e !== root) { const r = e.getBoundingClientRect(); if (r.width) out.push({ ...R(r), what: e.tagName + ' ' + (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 20) }); } });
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
  const primary = document.querySelector('.actions > .action.primary');
  const branch = (hero && pseudo(hero, '::after')) || (primary && pseudo(primary, '::after'));
  const topControls = [...document.querySelectorAll('.topbar button')].map((b) => ({ ...R(b.getBoundingClientRect()), what: b.getAttribute('aria-label') ?? b.textContent }));
  for (const [name, d] of [['звёздочка', star], ['веточка', branch]]) {
    if (!d) continue;
    for (const c of topControls) if (hit(d, c)) problems.push(`${name} задевает кнопку шапки «${c.what}»`);
    if (d.r > document.documentElement.clientWidth + 0.5) problems.push(`${name} выходит за край экрана`);
  }
  const cards = [...document.querySelectorAll('main.app .hero, main.app .action, main.app .card')].filter((e) => getComputedStyle(e).backgroundImage !== 'none');
  const areas = [];
  for (const c of cards) for (const a of bgAreas(c)) areas.push(a.name);
  const targets = [...topControls, ...cards.flatMap((c) => textRects(c))];
  return { targets, onTab, on, star: !!star, branch: !!branch, hero: !!hero, areas, problems, logoAfter: logo ? getComputedStyle(logo, '::after').content : 'none' };
});

/** Положение всех элементов с оформлением и без него — должно совпадать. */
const layoutSame = (page) => page.evaluate(() => {
  const main = document.querySelector('main.app');
  const els = [...document.querySelectorAll('main.app *, nav.nav *')];
  const snap = () => els.map((e) => { const r = e.getBoundingClientRect(); return `${r.x.toFixed(1)},${r.y.toFixed(1)},${r.width.toFixed(1)},${r.height.toFixed(1)}`; }).join('|') + `#${document.documentElement.scrollWidth}x${document.documentElement.scrollHeight}`;
  const a = snap();
  const had = main.hasAttribute('data-wf-winter-today'); const tab = main.getAttribute('data-wf-winter-tab');
  main.removeAttribute('data-wf-winter-today'); main.removeAttribute('data-wf-winter-tab');
  const b = snap();
  if (had) main.setAttribute('data-wf-winter-today', ''); if (tab) main.setAttribute('data-wf-winter-tab', tab);
  return { same: a === b, overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth };
});

/** Пиксельная проверка: сравниваем снимок с оформлением и без него внутри каждого текста и кнопки. */
async function pixelOverlap(page, targets) {
  const shot = async () => (await page.screenshot({ type: 'png' })).toString('base64');
  const on = await shot();
  const saved = await page.evaluate(() => { const m = document.querySelector('main.app'); const s = [m.getAttribute('data-wf-winter-today'), m.getAttribute('data-wf-winter-tab')]; m.removeAttribute('data-wf-winter-today'); m.removeAttribute('data-wf-winter-tab'); return s; });
  const off = await shot();
  await page.evaluate(([t, tab]) => { const m = document.querySelector('main.app'); if (t != null) m.setAttribute('data-wf-winter-today', t); if (tab != null) m.setAttribute('data-wf-winter-tab', tab); }, saved);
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
  }, { on, off, targets });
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
        if (w > 360 && !r.branch) fail(`${tag}: нет веточки`);
        if (w <= 360 && r.branch) fail(`${tag}: веточка на узком экране должна быть скрыта`);
      } else {
        log(`${tag}: звёздочка ${r.star}, иней на карточках: ${r.areas.length}`);
        if (r.on || r.branch) fail(`${tag}: украшения «Сегодня» на другой вкладке`);
        if (r.onTab !== id || (!r.star && !(id === 'shop' && w <= 360))) fail(`${tag}: нет звёздочки у заголовка`);
        if (!r.areas.length) fail(`${tag}: нет инея на карточке`);
      }
      r.problems.forEach((p) => fail(`${tag}: ${p}`));
      (await pixelOverlap(page, r.targets)).forEach((p) => fail(`${tag}: украшение заходит на «${p}»`));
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
      await hide.click(); await page.waitForTimeout(300);
      const r = await inspect(page); const l = await layoutSame(page);
      log(`${w}px ${theme} после «Скрыть» ×${k + 1}: карточка ${r.hero}, веточка ${r.branch}, снег: ${r.areas.join(', ') || 'нет'}`);
      if (w > 360 && !r.branch) fail(`${w}px ${theme} после «Скрыть» ×${k + 1}: веточки нет`);
      r.problems.forEach((p) => fail(`${w}px ${theme} без карточки: ${p}`));
      (await pixelOverlap(page, r.targets)).forEach((p) => fail(`${w}px ${theme} без карточки: украшение заходит на «${p}»`));
      if (!l.same) fail(`${w}px ${theme} без карточки: сдвиг раскладки`);
      if (shots) await page.screenshot({ path: join(OUT, `today-${theme}-no-hero${k ? '-' + (k + 1) : ''}.png`) });
    }
    // «Что мне поесть?» внутри «Сегодня» — уже другой экран
    await page.getByRole('button', { name: 'Что мне поесть?' }).click(); await page.waitForTimeout(300);
    if ((await inspect(page)).on) fail(`${w}px ${theme}: оформление на экране «Что мне поесть?»`);
    await ctx.close();
  }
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
