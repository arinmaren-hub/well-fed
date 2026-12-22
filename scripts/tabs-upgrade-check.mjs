// Проверка в настоящем браузере: обновление с предыдущей версии, откат на неё и работа в двух вкладках.
// Нужны две сборки с BASE_PATH=/well-fed/: текущая (NEW) и предыдущая (OLD). Скрипт сам переключает,
// какая из них раздаётся (символическая ссылка SRV/well-fed), и поднимает http-сервер.
//   NEW=dist OLD=/tmp/old-dist node scripts/tabs-upgrade-check.mjs
import { chromium } from 'playwright-core';
import { rmSync, symlinkSync, mkdirSync, realpathSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { thankArina } from './arina-note.mjs';

const NEW = resolve(process.env.NEW ?? 'dist');
const OLD = resolve(process.env.OLD ?? '/tmp/old-dist');
const SRV = '/tmp/srv-upgrade';
const PORT = 4174;
const URL = `http://localhost:${PORT}/well-fed/`;
const errors = [];
const log = (...a) => console.log('•', ...a);

mkdirSync(SRV, { recursive: true });
const serve = (dir) => { rmSync(`${SRV}/well-fed`, { force: true, recursive: false }); symlinkSync(realpathSync(dir), `${SRV}/well-fed`); };
serve(OLD);
// Важно: обычный http.server отвечает 304 на If-Modified-Since, если файл старее даты в запросе. После переключения
// на сборку с более старыми файлами браузер оставлял у себя index.html другой сборки, её скрипты уже не находились,
// и страница зависала на заставке. Это и были «редкие таймауты». Здесь сервер всегда отдаёт файл целиком и без кэша.
const PY = `import http.server, sys
class H(http.server.SimpleHTTPRequestHandler):
    def send_head(self):
        del self.headers['If-Modified-Since']
        return super().send_head()
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
    def log_message(self, *a): pass
http.server.ThreadingHTTPServer(('', int(sys.argv[1])), H).serve_forever()`;
const server = spawn('python3', ['-c', PY, String(PORT)], { cwd: SRV, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));

const today = new Date();
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const T = iso(today);
// Вымышленный профиль для проверки (не данные реального пользователя)
const seed = {
  schemaVersion: 2,
  settings: { theme: 'light', onboarded: true, startedAt: T },
  profile: { name: '', sex: 'male', age: 35, heightCm: 178, startWeight: 100, currentWeight: 100, goalWeight: 80, activity: 'moderate', mode: 'lose',
    calorieTarget: 2000, proteinMin: 130, proteinMax: 150, fatTarget: 65, fiberTarget: 30, mealsPerDay: 3, snacks: true, allergies: [], dislikes: [], diet: [],
    milestones: [95, 90, 85, 80], whoopAvgKcal: null, equipment: { fridge: true, airfryer: true, microwave: false, stove: false, oven: false, freezer: false } },
  diary: [{ id: 'e1', date: T, time: '09:00', meal: 'breakfast', productId: null, name: 'Тестовая запись', grams: null, nutrients: { kcal: 400, protein: 30, fat: 10, carbs: 40, fiber: null }, approximate: true, source: 'estimate' }],
  fridge: [], weights: [{ id: 'w0', date: '2026-01-01', kg: 100 }], whoop: [], prefs: { scores: {}, favorites: [], disliked: [], hotPreference: 0 },
  userProducts: [], plan: null, savedDays: [], shoppingChecked: [], shoppingExtra: [], purchases: [], recLog: [],
  // 1.28.0: память новых версий — старая версия при откате не должна её стирать
  pantry: [{ productId: 'ref-honey', status: 'low', addedAt: T }], quickMap: { 'хлеб': 'ref-bread-rye' }, portionPrefs: { 'ref-honey': { optId: 'tsp', count: 2 } },
  packCounts: { 'av-231590': 16 }, quickDraft: { text: '2 хурмы', meal: 'snack', at: new Date().toISOString() }, futureField: { keep: true },
};

const browser = await chromium.launch({ channel: 'chrome' });
// Сервис-воркер отключён, чтобы переключение сборок было мгновенным (офлайн проверяет smoke-test)
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU', serviceWorkers: 'block' });
const watch = (p, name) => { p.on('pageerror', (e) => errors.push(`${name} pageerror: ${e.message}`)); };
const page = await ctx.newPage(); watch(page, 'A');
await thankArina(page);

const opened = async (p) => {
  try { await p.getByRole('button', { name: 'Прогресс', exact: true }).waitFor({ timeout: 6000 }); } catch { await p.screenshot({ path: '/tmp/upg-fail.png' }); console.log(await p.locator('body').innerText()); }
  await p.waitForLoadState('domcontentloaded');
  const bad = await p.getByText('Не получилось открыть данные').count() + await p.getByText('Что-то пошло не так').count();
  if (bad) errors.push('Экран ошибки вместо приложения');
  await p.getByRole('button', { name: 'Прогресс', exact: true }).waitFor({ timeout: 10000 });
};
const weightShown = async (p) => {
  await p.getByRole('button', { name: 'Прогресс', exact: true }).click();
  return p.locator('input[inputmode=decimal]').first().getAttribute('placeholder');
};
const addWeight = async (p, kg) => {
  await p.getByRole('button', { name: 'Прогресс', exact: true }).click();
  await p.locator('input[inputmode=decimal]').first().fill(kg);
  await p.getByRole('button', { name: 'Записать', exact: true }).first().click();
  await p.waitForTimeout(600);
};
const entries = (p) => p.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('well-fed', 1);
  r.onsuccess = () => { const g = r.result.transaction('kv').objectStore('kv').get('appdata'); g.onsuccess = () => res({ diary: g.result?.diary?.length, weights: g.result?.weights?.length, schema: g.result?.schemaVersion, memory: [g.result?.pantry?.length, Object.keys(g.result?.quickMap ?? {}).length, Object.keys(g.result?.portionPrefs ?? {}).length, Object.keys(g.result?.packCounts ?? {}).length, g.result?.quickDraft?.text ?? null, !!g.result?.futureField?.keep].join('/') }); };
}));

// 1. Предыдущая версия: данные пользователя
await page.goto(URL);
await page.evaluate((d) => new Promise((res, rej) => {
  const r = indexedDB.open('well-fed', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => { const tx = r.result.transaction('kv', 'readwrite'); tx.objectStore('kv').put(d, 'appdata'); tx.oncomplete = () => res(); tx.onerror = rej; };
}), seed);
await page.reload();
await opened(page);
await addWeight(page, '99,5');
log('Предыдущая версия: вес записан, данные', JSON.stringify(await entries(page)));

// 2. Обновление до текущей версии
serve(NEW);
await page.reload();
await opened(page);
const afterUpgrade = await entries(page);
const w1 = await weightShown(page);
log('После обновления: вес', w1, 'данные', JSON.stringify(afterUpgrade));
if (w1 !== '99.5') errors.push(`После обновления вес ${w1}, ожидалось 99.5`);
if (afterUpgrade.diary !== 1) errors.push('После обновления потерялась запись дневника');
await addWeight(page, '99');

// 3. Откат на предыдущую версию
serve(OLD);
await page.reload();
await opened(page);
const w2 = await weightShown(page);
log('После отката: вес', w2, 'данные', JSON.stringify(await entries(page)));
if (w2 !== '99') errors.push(`После отката вес ${w2}, ожидалось 99`);
await addWeight(page, '98,8');

// 4. Снова текущая версия (данные, записанные старой версией после отката)
serve(NEW);
await page.reload();
await opened(page);
const w3 = await weightShown(page);
log('Повторное обновление: вес', w3);
const mem = (await entries(page)).memory;
log('Память после записи старой версией и обновления:', mem);
if (mem !== '1/1/1/1/2 хурмы/true') errors.push(`Память потерялась при откате: ${mem}`);
if (w3 !== '98.8') errors.push(`После повторного обновления вес ${w3}, ожидалось 98.8`);

// 5. Две вкладки текущей версии
const page2 = await ctx.newPage(); watch(page2, 'B');
await thankArina(page2);
await page2.goto(URL);
await opened(page2);
await page.getByRole('button', { name: 'Прогресс', exact: true }).click();
await addWeight(page2, '98,2');
await page.waitForTimeout(800);
const wA = await page.locator('input[inputmode=decimal]').first().getAttribute('placeholder');
log('Вкладка A после записи во вкладке B: вес', wA);
if (wA !== '98.2') errors.push(`Вкладка A не подтянула изменения из вкладки B (${wA})`);

// Конфликт: данные изменены «снаружи» без уведомления (например, старая версия в другой вкладке)
await page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('well-fed', 1);
  r.onsuccess = () => { const tx = r.result.transaction('kv', 'readwrite'); const s = tx.objectStore('kv'); const g = s.get('rev'); g.onsuccess = () => s.put((g.result ?? 0) + 5, 'rev'); tx.oncomplete = () => res(); };
}));
await addWeight(page, '97,9');
const banner = await page.getByText('Данные изменены в другой вкладке').count();
log('Конфликт: предупреждение показано —', banner > 0);
if (!banner) errors.push('Нет предупреждения о данных, изменённых в другой вкладке');
const stored = await entries(page);
await page.getByRole('button', { name: 'Загрузить актуальные' }).click();
await page.waitForTimeout(500);
const wAfter = await weightShown(page);
log('После «Загрузить актуальные»: вес', wAfter, '; предупреждение скрыто —', (await page.getByText('Данные изменены в другой вкладке').count()) === 0);
if (wAfter !== '98.2') errors.push(`После загрузки актуальных вес ${wAfter}, ожидалось 98.2`);
void stored;

await browser.close();
server.kill();
if (errors.length) { console.error('ОШИБКИ:\n' + errors.join('\n')); process.exit(1); }
console.log('Проверка обновления, отката и вкладок пройдена');
