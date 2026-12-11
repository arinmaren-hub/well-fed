// Совместимость данных между версиями (настоящие сборки прошлых версий в Chromium):
// 1) старая версия открывает данные новой и сохраняет — не теряет ли поля, которых не знает (pantry, quickMap…);
// 2) старая версия восстанавливает копию от новой;
// 3) новая версия восстанавливает копию, сохранённую старой версией;
// 4) переход старая → новая на тех же данных (обновление приложения) и откат новая → старая → новая.
// Запуск: собрать текущую версию в dist и старые (git worktree, BASE_PATH=/well-fed/), затем
//   OLD="1.27.0=/tmp/old-a/dist,1.25.0=/tmp/old-b/dist" FIXTURE=fixture.json node scripts/old-version-backup-check.mjs
// Service worker отключён (иначе старые файлы из кэша мешают переключать версии на одном адресе). Профили — временные.
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import { chromium } from 'playwright-core';

const CUR = process.env.DIST ?? 'dist';
const OLD = (process.env.OLD ?? '').split(',').filter(Boolean).map((x) => x.split('='));
const FULL = JSON.parse(readFileSync(process.env.FIXTURE, 'utf8'));
const OUT = process.env.OUT ?? '.';
const report = [];
let failures = 0;
const say = (ok, m) => { report.push(`${ok ? '✓' : '✗'} ${m}`); console.log(ok ? '✓' : '✗', m); if (!ok) failures++; };

let dist = CUR;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' };
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!p.startsWith('/well-fed/')) { res.writeHead(404).end(); return; }
  p = p.slice('/well-fed/'.length) || 'index.html';
  let f = join(dist, p);
  try { if (statSync(f).isDirectory()) f = join(f, 'index.html'); } catch { f = join(dist, 'index.html'); }
  try { res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(readFileSync(f)); } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, r));
const URL_ = `http://localhost:${server.address().port}/well-fed/`;
const device = { channel: process.env.CHANNEL ?? 'chrome', viewport: { width: 390, height: 844 }, locale: 'ru-RU', isMobile: true, hasTouch: true, acceptDownloads: true, serviceWorkers: 'block' };

const idb = (page, op, key, val) => page.evaluate(([op, k, v]) => new Promise((res, rej) => {
  const o = indexedDB.open('well-fed');
  o.onupgradeneeded = () => { if (!o.result.objectStoreNames.contains('kv')) o.result.createObjectStore('kv'); };
  o.onsuccess = () => { const db = o.result; const tx = db.transaction('kv', op === 'get' ? 'readonly' : 'readwrite'); const s = tx.objectStore('kv');
    let r; if (op === 'get') r = s.get(k); else { s.put(v, k); s.put(Date.now() % 100000, 'rev'); }
    tx.oncomplete = () => { db.close(); res(r ? r.result ?? null : null); }; tx.onerror = () => rej(tx.error); };
}), [op, key, val]);
const canon = (x) => JSON.parse(JSON.stringify(x));
function diff(a, b, path = '') {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => diff(a[k], b[k], `${path}.${k}`));
  }
  return [`${path}: ${a === undefined ? '(нет)' : JSON.stringify(a).slice(0, 70)} → ${b === undefined ? '(ПОТЕРЯНО)' : JSON.stringify(b).slice(0, 70)}`];
}
const ready = (page) => page.getByRole('button', { name: 'Настройки' }).or(page.getByRole('heading', { name: 'Резервная копия' })).first().waitFor({ timeout: 20000 });
const settings = async (page) => { await ready(page); if (await page.getByRole('heading', { name: 'Резервная копия' }).count()) return; await page.getByRole('button', { name: 'Настройки' }).first().click(); await page.getByRole('heading', { name: 'Резервная копия' }).waitFor(); };
const section = (page) => page.locator('section', { has: page.getByRole('heading', { name: 'Резервная копия' }) });
/** Обычная запись через интерфейс: переключить тему (данные целиком перезаписываются этой версией) */
const uiSave = async (page, theme) => { await settings(page); await page.getByRole('group', { name: 'Тема' }).getByRole('button', { name: theme }).click(); await page.waitForTimeout(600); };
const exportFile = async (page, name) => {
  const [dl] = await Promise.all([page.waitForEvent('download'), section(page).getByRole('button', { name: 'Сохранить' }).click()]);
  const f = join(OUT, name); await dl.saveAs(f); return f;
};
const importFile = async (page, f) => {
  await section(page).locator('input[type=file]').setInputFiles(f);
  const q = page.getByRole('button', { name: 'Заменить' });
  const err = page.locator('.note[role=alert]');
  await Promise.race([q.waitFor({ timeout: 6000 }), err.first().waitFor({ timeout: 6000 })]).catch(() => undefined);
  if (!(await q.count())) return (await err.allInnerTexts()).join(' ') || 'нет ответа';
  await q.click(); await page.getByText('Данные восстановлены').first().waitFor({ timeout: 8000 }); await page.waitForTimeout(600); return null;
};
const fresh = async () => { const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'wf-v-')), device); const p = ctx.pages()[0] ?? await ctx.newPage(); return { ctx, p }; };
/** Свежий профиль с данными (как будто приложение уже пользовалось ими) */
const seeded = async (data) => { const s = await fresh(); await s.p.goto(URL_); await s.p.waitForTimeout(1500); await idb(s.p, 'put', 'appdata', data); await s.p.reload(); await ready(s.p); return s; };
/** Свежий профиль после онбординга-заглушки (минимальный профиль), чтобы открыть «Восстановить» */
const onboarded = async () => { const d = { schemaVersion: 2, settings: { theme: 'system', onboarded: true, dayStartHour: 5 }, profile: FULL.profile, diary: [], fridge: [], weights: [], whoop: [], prefs: { scores: {}, favorites: [], disliked: [], hotPreference: 0 }, userProducts: [], plan: null, savedDays: [], shoppingChecked: [], shoppingExtra: [], purchases: [], recLog: [] }; return seeded(d); };
// ALLOW: пути через запятую, которые можно не считать потерей (например, известная потеря в уже выпущенной версии, которую не исправить).
// Каждое исключение — осознанное решение с комментарием в workflow, а не способ «позеленить» проверку.
const ALLOW = (process.env.ALLOW ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const expectSame = (label, before, after, allowed = []) => {
  const d = diff(canon(before), canon(after)).filter((x) => ![...allowed, ...ALLOW].some((a) => x.startsWith(a)));
  say(!d.length, d.length ? `${label}: изменилось/потеряно ${d.length}:\n    ${d.join('\n    ')}` : `${label}: без потерь`);
  return d;
};

for (const [ver, oldDist] of OLD) {
  console.log(`\n=== ${ver} ↔ текущая ===`);
  // 1) старая версия сохраняет поверх данных новой
  dist = oldDist;
  let s = await seeded(FULL);
  await uiSave(s.p, 'Светлая');
  const afterOldSave = await idb(s.p, 'get', 'appdata');
  // writtenBy: если сборка не старше пометки в данных, она законно ставит свою версию; потерей это не считается
  expectSame(`[${ver}] открыла данные текущей версии и сохранила`, FULL, afterOldSave, ['.settings.theme', '.personal.seenAt', '.writtenBy']);
  // 2) старая версия восстанавливает копию от новой
  dist = CUR;
  const cur = await seeded(FULL); await settings(cur.p);
  const curFile = await exportFile(cur.p, 'current-backup.json');
  const curBackup = JSON.parse(readFileSync(curFile, 'utf8'));
  await cur.ctx.close();
  dist = oldDist;
  const o2 = await onboarded(); await settings(o2.p);
  const e2 = await importFile(o2.p, curFile);
  if (e2) say(false, `[${ver}] не приняла копию текущей версии: ${e2}`);
  else { await o2.p.reload(); await ready(o2.p); expectSame(`[${ver}] восстановила копию текущей версии`, curBackup.data, await idb(o2.p, 'get', 'appdata')); }
  await o2.ctx.close();
  // 3) текущая версия восстанавливает копию, сохранённую старой версией
  await settings(s.p);
  const oldFile = await exportFile(s.p, `backup-from-${ver}.json`);
  const oldBackup = JSON.parse(readFileSync(oldFile, 'utf8'));
  // 4a) обновление: та же установка открывается новой версией
  dist = CUR;
  await s.p.reload(); await ready(s.p);
  expectSame(`[${ver} → текущая] обновление приложения на тех же данных`, oldBackup.data, await idb(s.p, 'get', 'appdata'), ['.writtenBy']);
  await uiSave(s.p, 'Тёмная');
  const afterNew = await idb(s.p, 'get', 'appdata');
  // 4b) откат на старую и снова вперёд
  dist = oldDist; await s.p.reload(); await ready(s.p); await uiSave(s.p, 'Светлая');
  dist = CUR; await s.p.reload(); await ready(s.p);
  expectSame(`[текущая → ${ver} → текущая] откат и возврат с сохранением в старой`, afterNew, await idb(s.p, 'get', 'appdata'), ['.settings.theme', '.settings.lastBackupAt', '.personal.seenAt']);
  await s.ctx.close();
  const n = await onboarded(); await settings(n.p);
  const e3 = await importFile(n.p, oldFile);
  if (e3) say(false, `[текущая] не приняла копию от ${ver}: ${e3}`);
  else { await n.p.reload(); await ready(n.p); expectSame(`[текущая] восстановила копию, сохранённую в ${ver}`, oldBackup.data, await idb(n.p, 'get', 'appdata'), ['.writtenBy']); }
  await n.ctx.close();
}
server.close();
writeFileSync(join(OUT, 'old-version-report.txt'), report.join('\n') + '\n');
console.log(failures ? `\nПроблем: ${failures}` : '\nВсё совместимо');
process.exit(failures ? 1 : 0);
