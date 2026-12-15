// Pre-beta UX & reliability review: walk every main tab on iPhone-size screens, light and dark, new user and full data.
// Collects: page errors, console errors, horizontal overflow, clipped text, tap targets < 44 px, render time.
// Usage: BASE_PATH=/well-fed/ npm run build; FIXTURE=/tmp/fixture.json OUT=/tmp/ux node audit/ux/ux-walk.mjs
import { createServer } from 'node:http';
import { readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';
import { chromium } from 'playwright-core';

const DIST = process.env.DIST ?? 'dist';
const OUT = process.env.OUT ?? '/tmp/ux';
mkdirSync(OUT, { recursive: true });
const FULL = JSON.parse(readFileSync(process.env.FIXTURE ?? '/tmp/fixture.json', 'utf8'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' };
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!p.startsWith('/well-fed/')) { res.writeHead(404).end(); return; }
  p = p.slice('/well-fed/'.length) || 'index.html';
  let f = join(DIST, p);
  try { if (statSync(f).isDirectory()) f = join(f, 'index.html'); } catch { f = join(DIST, 'index.html'); }
  try { res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(readFileSync(f)); } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, r));
const URL_ = `http://localhost:${server.address().port}/well-fed/`;
const writeDb = (page, data) => page.evaluate((d) => new Promise((res, rej) => {
  const o = indexedDB.open('well-fed');
  o.onupgradeneeded = () => o.result.createObjectStore('kv');
  o.onsuccess = () => { const db = o.result; const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(d, 'appdata'); tx.objectStore('kv').put(1, 'rev'); tx.oncomplete = () => { db.close(); res(); }; tx.onerror = () => rej(tx.error); };
}), data);

const ALL_DEVICES = { 'se': { width: 375, height: 667 }, 'iphone15': { width: 393, height: 852 } };
const DEVICES = Object.fromEntries(Object.entries(ALL_DEVICES).filter(([k]) => !process.env.DEVICES || process.env.DEVICES.split(',').includes(k)));
const report = [];
const browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'chrome' });

async function audit(page, label) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'; };
    const name = (el) => (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 50);
    const small = [];
    for (const el of document.querySelectorAll('button, a[href], [role="button"], input:not([type="hidden"]), select, [role="tab"], label.check')) {
      if (!vis(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.height < 44 || r.width < 44) small.push({ n: name(el), w: Math.round(r.width), h: Math.round(r.height) });
    }
    const clipped = [];
    for (const el of document.querySelectorAll('body *')) {
      if (!vis(el) || !el.childNodes.length) continue;
      const cs = getComputedStyle(el);
      if ((cs.overflow === 'hidden' || cs.overflowX === 'hidden' || cs.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 2 && [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) clipped.push(name(el));
    }
    const wide = [...document.querySelectorAll('body *')].filter((el) => vis(el) && el.getBoundingClientRect().right > vw + 1 && getComputedStyle(el).position !== 'fixed').map(name).slice(0, 5);
    return { hscroll: document.scrollingElement.scrollWidth > vw + 1, wide, small, clipped: [...new Set(clipped)].slice(0, 15), height: document.scrollingElement.scrollHeight };
  });
}

for (const [dev, vp] of Object.entries(DEVICES)) for (const theme of ['light', 'dark']) for (const state of ['new', 'full']) {
  const ctx = await browser.newContext({ viewport: vp, locale: 'ru-RU', hasTouch: true, isMobile: true, deviceScaleFactor: 2, colorScheme: theme });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 160)); });
  const tag = `${dev}-${theme}-${state}`;
  const t0 = Date.now();
  await page.goto(URL_);
  if (state === 'full') {
    await page.waitForTimeout(300);
    await writeDb(page, { ...FULL, settings: { ...FULL.settings, theme: 'system' } });
    await page.reload();
  } else {
    await page.getByRole('button', { name: 'Дальше' }).waitFor();
    report.push({ tag, screen: 'onboarding-0', ms: Date.now() - t0, ...(await audit(page)) });
    await page.screenshot({ path: `${OUT}/${tag}-onboarding-0.png`, fullPage: process.env.FULLPAGE === '1' });
    await page.getByRole('button', { name: 'Дальше' }).click();
    await page.getByLabel('Возраст').fill('35'); await page.getByLabel('Рост, см').fill('178');
    await page.getByLabel('Текущий вес, кг').fill('100'); await page.getByLabel('К чему идём, кг').fill('80');
    report.push({ tag, screen: 'onboarding-1', ...(await audit(page)) });
    await page.screenshot({ path: `${OUT}/${tag}-onboarding-1.png`, fullPage: process.env.FULLPAGE === '1' });
    await page.getByRole('button', { name: 'Дальше' }).click();
    report.push({ tag, screen: 'onboarding-2', ...(await audit(page)) });
    await page.screenshot({ path: `${OUT}/${tag}-onboarding-2.png`, fullPage: process.env.FULLPAGE === '1' });
    for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Дальше' }).click();
    report.push({ tag, screen: 'onboarding-4', ...(await audit(page)) });
    await page.getByRole('button', { name: 'Готово' }).click();
  }
  const nav = page.getByRole('navigation', { name: 'Основные действия' });
  await nav.waitFor();
  const tabBar = page.getByRole('navigation', { name: 'Разделы' });
  const tabs = await tabBar.getByRole('button').allTextContents();
  console.log(tag, 'tabs:', tabs.join(' | '));
  for (const [k, t] of tabs.entries()) {
    const label = t.trim() || `tab${k}`;
    const t1 = Date.now();
    await tabBar.getByRole('button').nth(k).click();
    await page.waitForTimeout(400);
    report.push({ tag, screen: label, ms: Date.now() - t1, ...(await audit(page)) });
    await page.screenshot({ path: `${OUT}/${tag}-${label.replace(/[^\p{L}\d]+/gu, '_')}.png`, fullPage: process.env.FULLPAGE === '1' });
  }
  // «Что мне поесть?» from home
  await tabBar.getByRole('button').first().click();
  const t2 = Date.now();
  const what = page.getByText('Что мне поесть?').first();
  if (await what.isVisible().catch(() => false)) {
    await what.click();
    await page.locator('.variant').first().waitFor({ timeout: 15000 }).catch(() => errs.push('варианты не появились за 15 с'));
    report.push({ tag, screen: 'what-to-eat', ms: Date.now() - t2, ...(await audit(page)) });
    await page.screenshot({ path: `${OUT}/${tag}-what-to-eat.png`, fullPage: process.env.FULLPAGE === '1' });
    await page.keyboard.press('Escape');
  }
  report.push({ tag, screen: '_errors', errors: errs });
  await ctx.close();
}
await browser.close();
server.close();
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
for (const r of report) {
  if (r.screen === '_errors') { if (r.errors.length) console.log(r.tag, 'ERRORS', r.errors.slice(0, 5)); continue; }
  console.log(r.tag.padEnd(22), r.screen.padEnd(16), r.ms != null ? `${r.ms}ms` : '', r.hscroll ? 'HSCROLL ' + r.wide.join('; ') : '', `small:${r.small.length}`, r.clipped.length ? 'clipped:' + r.clipped.slice(0, 4).join(' / ') : '');
}
