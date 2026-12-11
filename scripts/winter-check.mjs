// Зимнее оформление в настоящем браузере: снимки 5 вкладок × 2 темы, раскладка не сдвигается,
// нет горизонтальной/лишней прокрутки, украшения не перехватывают касания и фокус, корзина работает,
// граница сезона 15 → 16 января без перезапуска.
// Запуск: BASE_PATH=/well-fed/ npm run build
//   node --experimental-strip-types -e "import('./src/test/backup-fixture.ts').then(m=>require('fs').writeFileSync('/tmp/fixture.json',JSON.stringify(m.FULL)))"
//   FIXTURE=/tmp/fixture.json OUT=/tmp/winter node scripts/winter-check.mjs
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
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
  // разовое напоминание поверх экрана мешает снимкам — закрываем (данные временного профиля)
  const thanks = page.getByRole('button', { name: 'Спасибо' });
  if (await thanks.count()) { await thanks.click(); await page.waitForTimeout(200); }
  return { ctx, page };
}
const goTab = async (page, label) => {
  await page.getByRole('button', { name: label, exact: true }).click();
  await page.waitForTimeout(250);
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(100);
};

/** Положение всех элементов экрана с украшениями и без них — должно совпадать до пикселя. */
const layoutCheck = (page) => page.evaluate(() => {
  const els = [...document.querySelectorAll('main.app *, nav.nav *')].filter((e) => !e.closest('.wf-winter'));
  const snap = () => els.map((e) => { const r = e.getBoundingClientRect(); return `${r.x.toFixed(1)},${r.y.toFixed(1)},${r.width.toFixed(1)},${r.height.toFixed(1)}`; });
  const page = () => [document.documentElement.scrollWidth, document.documentElement.scrollHeight];
  const withW = snap(), pW = page();
  const deco = [...document.querySelectorAll('.wf-winter')];
  const hosts = [...document.querySelectorAll('[data-wf-winter-host]')];
  deco.forEach((d) => { d.style.display = 'none'; });
  hosts.forEach((h) => h.removeAttribute('data-wf-winter-host'));
  const without = snap(), pO = page();
  deco.forEach((d) => { d.style.display = ''; });
  hosts.forEach((h) => h.setAttribute('data-wf-winter-host', ''));
  const moved = withW.map((s, i) => (s === without[i] ? null : `${els[i].tagName}.${els[i].className}: ${without[i]} → ${s}`)).filter(Boolean);
  // касания: в центре каждого украшения элемент под пальцем — не украшение
  const hits = deco.filter((d) => { const r = d.getBoundingClientRect(); if (r.width === 0 || r.bottom < 0 || r.top > innerHeight) return false; const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return el && el.closest('.wf-winter'); }).length;
  const a11y = deco.filter((d) => d.getAttribute('aria-hidden') !== 'true' || getComputedStyle(d).pointerEvents !== 'none' || getComputedStyle(d).position !== 'absolute').length;
  const overflowX = pW[0] > document.documentElement.clientWidth;
  return { count: deco.length, moved, scrollChanged: pW.join() !== pO.join(), overflowX, hits, a11y };
});

const WINTER = new Date('2026-12-11T12:00:00');

// 1. Снимки и проверки раскладки: обычный iPhone и маленький (SE 1-го поколения)
for (const [w, h, scale, shots] of [[390, 844, 2, true], [320, 568, 1, false], [375, 667, 1, false]]) {
  for (const theme of ['light', 'dark']) {
    const { ctx, page } = await open({ theme, width: w, height: h, scale, time: WINTER });
    for (const [id, label] of TABS) {
      await goTab(page, label);
      const r = await layoutCheck(page);
      const tag = `${w}×${h} ${theme} ${id}`;
      log(`${tag}: украшений ${r.count}`);
      if (!r.count) fail(`${tag}: нет украшений`);
      if (r.moved.length) fail(`${tag}: сдвиг раскладки (${r.moved.length}): ${r.moved.slice(0, 3).join(' | ')}`);
      if (r.scrollChanged) fail(`${tag}: изменилась прокрутка страницы`);
      if (r.overflowX) fail(`${tag}: горизонтальная прокрутка`);
      if (r.hits) fail(`${tag}: украшение перехватывает касание (${r.hits})`);
      if (r.a11y) fail(`${tag}: украшение без aria-hidden / pointer-events:none / absolute (${r.a11y})`);
      if (shots) {
        await page.screenshot({ path: join(OUT, `${id}-${theme}.png`) });
        // второй снимок — конец экрана: карточки холодильника, кнопка корзины, итоги недели
        if (id !== 'today' && id !== 'progress') {
          if (id === 'shop') await page.locator('.dept-grid').scrollIntoViewIfNeeded();
          else await page.evaluate((t) => scrollTo(0, t === 'fridge' ? 560 : document.documentElement.scrollHeight), id);
          await page.waitForTimeout(250);
          if (id === 'shop') await page.evaluate(() => scrollBy(0, 300));
          await page.waitForTimeout(150);
          await page.screenshot({ path: join(OUT, `${id}-${theme}-2.png`) });
        }
      }
    }
    await ctx.close();
  }
}

// 2. Клавиатура: порядок фокуса тот же, ни одно украшение не получает фокус
{
  const { ctx, page } = await open({ theme: 'light', width: 390, height: 844, scale: 1, time: WINTER });
  for (const [, label] of TABS) {
    await goTab(page, label);
    const stops = [];
    await page.evaluate(() => document.activeElement?.blur?.());
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab');
      stops.push(await page.evaluate(() => { const a = document.activeElement; return a?.closest('.wf-winter') ? 'WINTER' : a?.tagName ?? ''; }));
    }
    if (stops.includes('WINTER')) fail(`${label}: украшение получило фокус`);
  }
  log('Клавиатура: украшения не получают фокус');

  // 3. Корзина: кнопка видна при прокрутке, открывается касанием по снегу/звёздочке
  await goTab(page, 'Магазин');
  const basket = page.getByTestId('basket-button');
  if (!(await basket.count())) {
    await page.getByRole('searchbox').first().fill('сэндвич лосос');
    await page.getByRole('button', { name: /Добавить .* в корзину/ }).first().click();
    await page.getByRole('searchbox').first().fill('');
  }
  await page.mouse.wheel(0, 900); await page.waitForTimeout(300);
  if (!(await basket.isVisible())) fail('кнопка корзины не видна после прокрутки');
  const label = await basket.innerText();
  if (!/^Корзина · \d+ товар/.test(label.trim())) fail(`подпись корзины изменилась: «${label}»`);
  const sp = await page.locator('.wf-winter-basket-sparkle').boundingBox();
  if (!sp) fail('нет звёздочки на корзине');
  else { await page.mouse.click(sp.x + sp.width / 2, sp.y + sp.height / 2); }
  const opened = await page.getByRole('heading', { name: 'Корзина' }).waitFor({ timeout: 3000 }).then(() => true, () => false);
  if (!opened) fail('касание по звёздочке на корзине не открыло корзину');
  log('Корзина: видна при прокрутке, касание по украшению открывает её:', opened);
  await ctx.close();
}

// 4. Граница сезона без перезапуска: 15 января 23:59 → 16 января
{
  const { ctx, page } = await open({ theme: 'dark', width: 390, height: 844, scale: 1, time: new Date('2027-01-15T23:59:00') });
  const before = await page.evaluate(() => document.documentElement.hasAttribute('data-winter') && document.querySelectorAll('.wf-winter').length);
  await page.clock.runFor(2 * 60_000);
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => document.documentElement.hasAttribute('data-winter') || document.querySelectorAll('.wf-winter').length > 0);
  log('15.01 23:59 украшений:', before, '→ 16.01 00:01 есть оформление:', after);
  if (!before) fail('15 января нет оформления');
  if (after) fail('16 января оформление не снялось без перезапуска');
  await ctx.close();
}
{
  const { ctx, page } = await open({ theme: 'light', width: 390, height: 844, scale: 1, time: new Date('2026-11-30T23:59:00') });
  const before = await page.evaluate(() => document.querySelectorAll('.wf-winter').length);
  await page.clock.runFor(2 * 60_000);
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => document.querySelectorAll('.wf-winter').length);
  log('30.11 23:59 украшений:', before, '→ 01.12 00:01:', after);
  if (before || !after) fail('1 декабря оформление не включилось в полночь');
  await ctx.close();
}

await browser.close();
server.close();
if (errors.length) { console.log(`\n${errors.length} ошибок`); process.exit(1); }
console.log('\nЗимнее оформление: все проверки пройдены');
