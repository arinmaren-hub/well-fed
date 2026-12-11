// Сквозная проверка резервной копии в настоящем браузере (Chromium через Playwright):
// устройство A (полные данные) → «Сохранить» в Настройках → файл → устройство B (новый пустой профиль браузера,
// как свежая установка) → онбординг → «Восстановить» → перезапуск → побайтное сравнение данных в IndexedDB.
// Плюс путь iPhone: «Поделиться» с файлом (navigator.share подменён, проверяем, какой файл уходит в системное меню).
// Запуск: BASE_PATH=/well-fed/ npm run build
//   node --experimental-strip-types -e "import('./src/test/backup-fixture.ts').then(m=>require('fs').writeFileSync('/tmp/fixture.json',JSON.stringify(m.FULL)))"
//   FIXTURE=/tmp/fixture.json OUT=/tmp/backup-check node scripts/backup-restore-check.mjs
// Существующие профили и данные не трогаются: оба профиля — новые временные папки.
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import { chromium } from 'playwright-core';

const DIST = process.env.DIST ?? 'dist';
const OUT = process.env.OUT ?? 'backup-check';
mkdirSync(OUT, { recursive: true });
const FULL = JSON.parse(readFileSync(process.env.FIXTURE ?? join(OUT, 'fixture.json'), 'utf8'));
const errors = [];
const log = (...a) => console.log('•', ...a);
const fail = (m) => { errors.push(m); console.log('✗', m); };

// Раздача без кэша (иначе 304 на старые файлы путает проверки, см. SPEC-STATUS)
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

const device = { channel: process.env.CHANNEL ?? 'chrome', viewport: { width: 390, height: 844 }, locale: 'ru-RU', hasTouch: true, isMobile: true, acceptDownloads: true };
const readDb = (page, key = 'appdata') => page.evaluate((k) => new Promise((res, rej) => {
  const o = indexedDB.open('well-fed'); o.onerror = () => rej(o.error);
  o.onsuccess = () => { const db = o.result; if (!db.objectStoreNames.contains('kv')) { res(null); return; } const g = db.transaction('kv').objectStore('kv').get(k); g.onsuccess = () => { res(g.result ?? null); db.close(); }; g.onerror = () => rej(g.error); };
}), key);
const dbKeys = (page) => page.evaluate(() => new Promise((res) => {
  const o = indexedDB.open('well-fed');
  o.onsuccess = () => { const db = o.result; if (!db.objectStoreNames.contains('kv')) { res([]); return; } const g = db.transaction('kv').objectStore('kv').getAllKeys(); g.onsuccess = () => { res(g.result.map(String)); db.close(); }; };
}));
const writeDb = (page, data) => page.evaluate((d) => new Promise((res, rej) => {
  const o = indexedDB.open('well-fed');
  o.onsuccess = () => { const db = o.result; const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(d, 'appdata'); tx.objectStore('kv').put(1, 'rev'); tx.oncomplete = () => { db.close(); res(); }; tx.onerror = () => rej(tx.error); };
}), data);
const canon = (x) => JSON.parse(JSON.stringify(x));
/** Глубокое сравнение: список путей, где значения различаются */
function diff(a, b, path = '') {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].flatMap((k) => diff(a[k], b[k], `${path}.${k}`));
  }
  return [`${path}: ${JSON.stringify(a)?.slice(0, 80)} ≠ ${JSON.stringify(b)?.slice(0, 80)}`];
}
const openSettings = async (page) => {
  // после перезагрузки приложение может открыться сразу на Настройках (экран запоминается)
  await page.getByRole('button', { name: 'Настройки' }).or(page.getByRole('heading', { name: 'Резервная копия' })).first().waitFor({ timeout: 15000 });
  if (await page.getByRole('heading', { name: 'Резервная копия' }).count()) return;
  await page.getByRole('button', { name: 'Настройки' }).first().click();
  await page.getByRole('heading', { name: 'Резервная копия' }).waitFor();
};
const backupSection = (page) => page.locator('section', { has: page.getByRole('heading', { name: 'Резервная копия' }) });



// ---------- Устройство A: приложение с полными данными ----------
const profA = mkdtempSync(join(tmpdir(), 'wf-A-'));
const A = await chromium.launchPersistentContext(profA, device);
const pa = A.pages()[0] ?? await A.newPage();
pa.on('pageerror', (e) => fail('A pageerror: ' + e.message));
await pa.goto(URL_);
await pa.getByRole('button', { name: 'Дальше' }).waitFor(); // онбординг: база создана
await writeDb(pa, FULL);
await pa.reload();
await pa.getByRole('button', { name: 'Настройки' }).first().waitFor({ timeout: 15000 });
log('A: данные загружены, ключей в хранилище:', (await dbKeys(pa)).join(', '));
// Настоящее действие в интерфейсе поверх данных: смена темы (запись идёт обычным сохранением)
await openSettings(pa);
await pa.getByRole('group', { name: 'Тема' }).getByRole('button', { name: 'Светлая' }).click();
await pa.waitForTimeout(400);
const aBefore = await readDb(pa);
if (aBefore.settings.theme !== 'light') fail('A: смена темы не сохранилась');

// 1) Обычное скачивание (компьютер, браузер без «Поделиться» с файлами)
const [dl] = await Promise.all([pa.waitForEvent('download'), backupSection(pa).getByRole('button', { name: 'Сохранить' }).click()]);
const file = join(OUT, dl.suggestedFilename());
await dl.saveAs(file);
const text = readFileSync(file, 'utf8');
log('A: копия скачана:', dl.suggestedFilename(), `${(text.length / 1024).toFixed(1)} КБ`);
if (!/^well-fed-backup-\d{4}-\d{2}-\d{2}\.json$/.test(dl.suggestedFilename())) fail('имя файла копии: ' + dl.suggestedFilename());
const backup = JSON.parse(text);
if (backup.app !== 'well-fed' || backup.schemaVersion !== 2) fail('заголовок копии: ' + JSON.stringify({ app: backup.app, v: backup.schemaVersion }));
const d1 = diff(canon(aBefore), backup.data);
if (d1.length) fail('файл копии отличается от данных на устройстве A:\n  ' + d1.join('\n  ')); else log('A: файл копии = данные A один в один');
await pa.waitForTimeout(400);
const aAfter = await readDb(pa);
if (!aAfter.settings.lastBackupAt) fail('A: дата последней копии не записалась');

// 2) Путь iPhone: системное меню «Поделиться» с файлом (подмена navigator.share: что именно уходит в меню)
await pa.evaluate(() => {
  window.__shared = null;
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => !!d?.files?.length });
  Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => { const f = d.files[0]; window.__shared = { name: f.name, type: f.type, size: f.size, text: await f.text(), title: d.title }; } });
});
await backupSection(pa).getByRole('button', { name: 'Сохранить' }).click();
await pa.waitForFunction(() => window.__shared, null, { timeout: 5000 }).catch(() => fail('«Поделиться» не вызвано'));
const shared = await pa.evaluate(() => window.__shared);
if (shared) {
  log('A: в «Поделиться» уходит файл', shared.name, shared.type, `${shared.size} байт`, `«${shared.title}»`);
  if (shared.type !== 'application/json' || !shared.name.endsWith('.json')) fail('тип/имя файла для «Поделиться»');
  const sd = diff(canon(await readDb(pa)), JSON.parse(shared.text).data);
  if (sd.length) fail('файл в «Поделиться» отличается от данных:\n  ' + sd.join('\n  ')); else log('A: файл в «Поделиться» = данные A один в один');
}
await pa.getByText(/Копия передана/).first().waitFor({ timeout: 5000 }).catch(() => fail('нет сообщения «Копия передана»'));
// 3) Отмена в меню «Поделиться»: не считается сохранённой копией
await pa.evaluate(() => Object.defineProperty(navigator, 'share', { configurable: true, value: async () => { throw new DOMException('cancel', 'AbortError'); } }));
await backupSection(pa).getByRole('button', { name: 'Сохранить' }).click();
await pa.getByText(/Копию не сохранили/).first().waitFor({ timeout: 5000 }).then(() => log('A: отмена «Поделиться» → «Копию не сохранили», не ошибка')).catch(() => fail('нет сообщения об отмене'));
await pa.screenshot({ path: join(OUT, 'A-settings.png') });
await A.close();

// ---------- Устройство B: свежая установка в отдельном пустом профиле ----------
const profB = mkdtempSync(join(tmpdir(), 'wf-B-'));
const B = await chromium.launchPersistentContext(profB, { ...device, colorScheme: 'dark' });
const pb = B.pages()[0] ?? await B.newPage();
pb.on('pageerror', (e) => fail('B pageerror: ' + e.message));
await pb.goto(URL_);
await pb.getByRole('button', { name: 'Дальше' }).waitFor();
const bEmpty = await readDb(pb);
log('B: свежий профиль, данных нет:', bEmpty == null);
if (bEmpty != null) fail('B не пустой');
// Онбординг, как у человека на новой установке
await pb.getByRole('button', { name: 'Дальше' }).click();
await pb.getByLabel('Возраст').fill('30');
await pb.getByLabel('Рост, см').fill('170');
await pb.getByLabel('Текущий вес, кг').fill('70');
await pb.getByLabel('К чему идём, кг').fill('65');
for (let i = 0; i < 3; i++) await pb.getByRole('button', { name: 'Дальше' }).click();
await pb.getByRole('button', { name: 'Готово' }).click();
await pb.getByRole('button', { name: 'Настройки' }).first().waitFor();
await openSettings(pb);
await backupSection(pb).locator('input[type=file]').setInputFiles(file);
await pb.getByText(/Заменить текущие данные на копию/).waitFor();
log('B: вопрос перед заменой:', (await pb.getByText(/Заменить текущие данные/).innerText()).replace(/\s+/g, ' ').slice(0, 140));
await pb.getByRole('button', { name: 'Заменить' }).click();
await pb.getByText('Данные восстановлены').first().waitFor({ timeout: 8000 });
await pb.waitForTimeout(500);
// «Перезапуск приложения»: закрыть и открыть заново
await B.close();
const B2 = await chromium.launchPersistentContext(profB, { ...device, colorScheme: 'dark' });
const pb2 = B2.pages()[0] ?? await B2.newPage();
pb2.on('pageerror', (e) => fail('B2 pageerror: ' + e.message));
await pb2.goto(URL_);
await pb2.getByRole('button', { name: 'Настройки' }).first().waitFor({ timeout: 15000 });
const restored = await readDb(pb2);
const d2 = diff(backup.data, canon(restored));
if (d2.length) fail('после восстановления и перезапуска данные отличаются от копии:\n  ' + d2.join('\n  '));
else log('B: после восстановления и перезапуска данные = копия один в один (все разделы)');
const sections = Object.keys(backup.data);
log('B: сравнено разделов:', sections.length, '—', sections.join(', '));
const keysB = await dbKeys(pb2);
log('B: ключи хранилища после восстановления:', keysB.join(', '));
if (!keysB.includes('before-import')) fail('нет автокопии «До последнего восстановления»');
// Видно ли восстановленное в интерфейсе
const theme = await pb2.evaluate(() => document.documentElement.dataset.theme ?? document.documentElement.className);
log('B: тема после восстановления:', theme, '| localStorage wf-theme =', await pb2.evaluate(() => localStorage.getItem('wf-theme')));
await pb2.screenshot({ path: join(OUT, 'B-restored-home.png') });
await openSettings(pb2);
const ownProducts = await pb2.getByText('Борщ мамин').count();
if (!ownProducts) fail('B: свои продукты не видны в Настройках');
await pb2.screenshot({ path: join(OUT, 'B-restored-settings.png'), fullPage: true });
await B2.close();

// ---------- Устройство C: данные от более новой версии, а приложение ещё старое (кэш) ----------
// Имитация: в данных есть поля и значения, которых эта версия не знает, и пометка writtenBy новее своей.
const future = JSON.parse(JSON.stringify(FULL));
future.futureSection = { a: 1 }; future.settings.futureSetting = 'x'; future.diary[0].futureMark = true;
future.pantry.push({ productId: 'av-279012', status: 'future-status', addedAt: '2026-12-12' });
future.writtenBy = '9.0.0';
const C = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'wf-C-')), device);
const pc = C.pages()[0] ?? await C.newPage();
await pc.goto(URL_); await pc.getByRole('button', { name: 'Дальше' }).waitFor();
await writeDb(pc, future); await pc.reload();
await openSettings(pc);
await pc.getByRole('group', { name: 'Тема' }).getByRole('button', { name: 'Тёмная' }).click();
await pc.waitForTimeout(600);
const cAfter = await readDb(pc);
const dc = diff(canon(future), canon(cAfter)).filter((x) => !x.startsWith('.settings.theme') && !x.startsWith('.personal.seenAt'));
if (dc.length) fail('C: старая версия потеряла данные новой при сохранении:\n  ' + dc.join('\n  ')); else log('C: данные более новой версии после сохранения на месте (неизвестные поля и статусы тоже), writtenBy =', cAfter.writtenBy);
const keysC = await dbKeys(pc);
if (!keysC.includes('appdata-from-app-9.0.0')) fail('C: нет нетронутой копии данных новой версии'); else log('C: нетронутая копия данных новой версии сохранена (appdata-from-app-9.0.0)');
await pc.reload(); await openSettings(pc);
await pc.getByText(/Автокопии на этом телефоне/).click();
if (!(await pc.getByText(/Данные из версии 9\.0\.0/).count())) fail('C: копия новой версии не видна в списке автокопий'); else log('C: в Настройках видна автокопия «Данные из версии 9.0.0»');
await pc.screenshot({ path: join(OUT, 'C-newer-data-snapshot.png'), fullPage: true });
await C.close();

// ---------- Устройство D: неудачное восстановление не меняет данные ----------
const goodText = text;
const bad = {
  'обрезанный.json': goodText.slice(0, Math.floor(goodText.length / 2)),
  'пустой.json': '',
  'мусор.json': '\u0000\u0001PK\u0003\u0004 not json',
  'чужой.json': JSON.stringify({ app: 'other-app', data: {} }),
  'новая-схема.json': JSON.stringify({ ...backup, schemaVersion: backup.schemaVersion + 1 }),
  'всё-испорчено.json': JSON.stringify({ app: 'well-fed', schemaVersion: 2, data: { diary: [{ date: 'вчера' }], weights: [{ kg: 'сто' }], fridge: [{}] } }),
  'неверные-разделы.json': JSON.stringify({ app: 'well-fed', schemaVersion: 2, data: { ...backup.data, diary: {} } }),
};
const D = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'wf-D-')), device);
const pd = D.pages()[0] ?? await D.newPage();
pd.on('pageerror', (e) => fail('D pageerror: ' + e.message));
await pd.goto(URL_); await pd.getByRole('button', { name: 'Дальше' }).waitFor();
await writeDb(pd, FULL); await pd.reload();
await openSettings(pd);
await pd.waitForTimeout(1500); // первое сохранение после открытия (отметка версии, автокопия дня) должно закончиться
const snapshotD = async () => ({ data: await readDb(pd), rev: await readDb(pd, 'rev'), keys: (await dbKeys(pd)).join(',') });
const beforeD = await snapshotD();
for (const [name, body] of Object.entries(bad)) {
  await backupSection(pd).locator('input[type=file]').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(body, 'utf8') });
  const alert = backupSection(pd).locator('.note[role=alert]');
  await alert.first().waitFor({ timeout: 5000 }).catch(() => undefined);
  const msg = (await alert.allInnerTexts()).join(' ').replace(/\s+/g, ' ');
  if (await pd.getByRole('button', { name: 'Заменить' }).count()) { fail(`D: «${name}» предложен к восстановлению`); await pd.getByRole('button', { name: 'Отмена' }).click(); }
  else if (!msg) fail(`D: «${name}» — нет сообщения об ошибке`);
  else log(`D: «${name}» → ${msg.slice(0, 90)}`);
  await pd.waitForTimeout(300);
  const now = await snapshotD();
  if (JSON.stringify(now) !== JSON.stringify(beforeD)) fail(`D: после «${name}» данные на устройстве изменились: ` + diff(beforeD, now).join('; '));
}
// Хороший файл, но «Отмена» в вопросе — тоже ничего не меняет
await backupSection(pd).locator('input[type=file]').setInputFiles(file);
await pd.getByRole('button', { name: 'Отмена' }).click();
await pd.waitForTimeout(300);
if (JSON.stringify(await snapshotD()) !== JSON.stringify(beforeD)) fail('D: «Отмена» изменила данные'); else log('D: неудачные восстановления и «Отмена» не изменили данные, ревизию и автокопии');
await pd.screenshot({ path: join(OUT, 'D-bad-file.png') });
await D.close();

server.close();

writeFileSync(join(OUT, 'result.json'), JSON.stringify({ errors, sections, fileBytes: text.length }, null, 1));
if (errors.length) { console.log(`\nОШИБКИ (${errors.length}):\n- ` + errors.join('\n- ')); process.exit(1); }
console.log('\nВсё в порядке: экспорт → свежая установка → импорт → перезапуск без потерь.');
