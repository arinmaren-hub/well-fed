// Pre-beta review: performance with a one-year diary (≈ 2900 entries) and 400 fridge lots on an iPhone-size screen with 4× CPU slowdown.
import { createServer } from 'node:http';
import { readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';
import { chromium } from 'playwright-core';
const DIST = process.env.DIST ?? 'dist', OUT = process.env.OUT ?? '/tmp/ux';
mkdirSync(OUT, { recursive: true });
const FULL = JSON.parse(readFileSync(process.env.FIXTURE ?? '/tmp/fixture.json', 'utf8'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' };
const server = createServer((req, res) => { let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (!p.startsWith('/well-fed/')) { res.writeHead(404).end(); return; } p = p.slice(10) || 'index.html'; let f = join(DIST, p); try { if (statSync(f).isDirectory()) f = join(f, 'index.html'); } catch { f = join(DIST, 'index.html'); } try { res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(readFileSync(f)); } catch { res.writeHead(404).end(); } });
await new Promise((r) => server.listen(0, r));
const URL_ = `http://localhost:${server.address().port}/well-fed/`;
const today = new Date(); const iso = (d) => d.toISOString().slice(0, 10);
const base = FULL.diary.filter((e) => e.source !== 'skip');
const diary = [];
for (let k = 1; k <= 365; k++) { const d = new Date(today); d.setDate(d.getDate() - k); for (const [i, e] of base.entries()) diary.push({ ...e, id: `y${k}-${i}`, date: iso(d), txId: `t${k}-${i}` }); }
const weights = Array.from({ length: 200 }, (_, k) => { const d = new Date(today); d.setDate(d.getDate() - k * 2); return { id: `w${k}`, date: iso(d), kg: 100 - k * 0.05 }; });
const data = { ...FULL, profile: { ...FULL.profile, allergies: [] }, settings: { ...FULL.settings, shopStores: ['azbuka'] }, diary, weights };
console.log('diary entries', diary.length, 'size KB', Math.round(JSON.stringify(data).length / 1024));
const browser = await chromium.launch({ channel: 'chrome' });
const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, locale: 'ru-RU', hasTouch: true, isMobile: true });
const page = await ctx.newPage(); page.setDefaultTimeout(60000);
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
const cdp = await ctx.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
await page.goto(URL_); await page.waitForTimeout(500);
await page.evaluate((d) => new Promise((res) => { const o = indexedDB.open('well-fed'); o.onupgradeneeded = () => o.result.createObjectStore('kv'); o.onsuccess = () => { const tx = o.result.transaction('kv', 'readwrite'); tx.objectStore('kv').put(d, 'appdata'); tx.objectStore('kv').put(1, 'rev'); tx.oncomplete = () => res(); }; }), data);
const r = {}; let t = Date.now();
await page.reload(); await page.getByRole('navigation', { name: 'Разделы' }).waitFor(); r.coldStart = Date.now() - t;
const nav = page.getByRole('navigation', { name: 'Разделы' });
for (const [k, n] of ['Сегодня', 'Магазин', 'Холодильник', 'Рацион', 'Прогресс'].entries()) { t = Date.now(); await nav.getByRole('button').nth(k).click(); await page.waitForLoadState('networkidle'); await page.evaluate(() => new Promise((s) => requestAnimationFrame(() => requestAnimationFrame(s)))); r[n] = Date.now() - t; }
await nav.getByRole('button').first().click();
t = Date.now(); await page.getByText('Что мне поесть?').first().click(); await page.locator('.variant').first().waitFor(); r.whatToEat = Date.now() - t;
t = Date.now(); await page.getByRole('button', { name: 'Съедено', exact: true }).first().click(); await page.waitForTimeout(50); await page.getByText(/Записала|Отменить/).first().waitFor({ timeout: 20000 }).catch(() => {}); r.logMeal = Date.now() - t;
console.log(JSON.stringify(r), 'errors', errs);
writeFileSync(`${OUT}/perf-year.json`, JSON.stringify({ entries: diary.length, ms: r, errors: errs }, null, 1));
await browser.close(); server.close();
