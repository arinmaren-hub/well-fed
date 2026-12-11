// Локальное хранилище: IndexedDB (основные данные) + localStorage (только тема — для запуска без вспышки).
import { openDB, type IDBPDatabase } from 'idb';
import { emptyData, isNewerVersion, migrate, SCHEMA_VERSION, stampVersion } from '../domain/data';
import { APP_VERSION } from '../app/about';
import { todayISO } from '../domain/dates';
import type { AppData, ThemeMode } from '../domain/types';

const DB_NAME = 'well-fed';
const STORE = 'kv';
const KEY = 'appdata';
/** Номер ревизии данных: растёт при каждом сохранении. По нему видно, что данные изменила другая вкладка или установленное приложение. */
const REV_KEY = 'rev';
export const THEME_KEY = 'wf-theme';

/** Ревизия, с которой работает эта вкладка (прочитана при загрузке или записана этой вкладкой). */
let baseRev = 0;
/** Данные в хранилище изменены в другой вкладке: сохранение остановлено, чтобы не затереть их. */
export class ConflictError extends Error {}

const channel: BroadcastChannel | null = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('well-fed') : null;
/** Подписка на сохранения в других вкладках и в установленном приложении (тот же браузер). */
export function onOtherTabSaved(f: (rev: number) => void): () => void {
  if (!channel) return () => undefined;
  const h = (e: MessageEvent) => { if (e.data?.type === 'saved' && typeof e.data.rev === 'number') f(e.data.rev); };
  channel.addEventListener('message', h);
  return () => channel.removeEventListener('message', h);
}
/** Текущая ревизия в хранилище (для проверки при возвращении во вкладку). */
export async function storedRev(): Promise<number> {
  return Number((await (await db()).get(STORE, REV_KEY)) ?? 0);
}
export const localRev = () => baseRev;

let dbp: Promise<IDBPDatabase> | null = null;
function db() {
  dbp ??= openDB(DB_NAME, 1, {
    upgrade(d) {
      if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE);
    },
  });
  return dbp;
}

/** Ошибка чтения: приложение не должно стартовать «с нуля» и затирать сохранённое. */
export class LoadError extends Error {}

export async function loadData(): Promise<AppData> {
  let raw: unknown;
  try {
    raw = await (await db()).get(STORE, KEY);
    baseRev = await storedRev();
  } catch (e) {
    console.error('Не удалось прочитать данные', e);
    throw new LoadError('read');
  }
  if (!raw) return emptyData();
  try {
    const v = Number((raw as { schemaVersion?: number }).schemaVersion ?? 1);
    // Перед миграцией на новую версию структуры сохраняем исходные данные как есть
    if (v < SCHEMA_VERSION) await (await db()).put(STORE, raw, `appdata-pre-v${SCHEMA_VERSION}`).catch(() => undefined);
    // Данные от более новой версии (например, после отката сайта) — сохраняем оригинал, поля не теряются
    if (v > SCHEMA_VERSION) await (await db()).put(STORE, raw, `appdata-from-v${v}`).catch(() => undefined);
    // 1.27.2: данные записаны более новой версией приложения (например, установленное приложение ещё не обновилось):
    // до первой записи сохраняем их нетронутыми — если эта версия чего-то не знает, оно не пропадёт насовсем
    const by = (raw as { writtenBy?: unknown }).writtenBy;
    if (isNewerVersion(by, APP_VERSION)) {
      const conn = await db();
      const k = `${NEWER_PREFIX}${String(by)}`;
      if (!(await conn.get(STORE, k).catch(() => undefined))) await conn.put(STORE, raw, k).catch(() => undefined);
    }
    const d = migrate(raw);
    const lists = [d.diary, d.fridge, d.weights, d.userProducts, d.purchases, d.shoppingExtra] as unknown[];
    if (lists.some((x) => x != null && !Array.isArray(x))) throw new Error('bad shape');
    return d;
  } catch (e) {
    console.error('Не удалось перенести данные на новую версию', e);
    await (await db()).put(STORE, raw, `appdata-unreadable-${Date.now()}`).catch(() => undefined);
    throw new LoadError('migrate');
  }
}

/** Сырые данные как есть — для аварийной выгрузки, если приложение не может их открыть. */
export async function loadRaw(): Promise<unknown> {
  return (await db()).get(STORE, KEY);
}

const SNAP_PREFIX = 'snap-';
/** Нетронутые данные более новой версии приложения (см. loadData) */
export const NEWER_PREFIX = 'appdata-from-app-';
const SNAP_KEEP = 3;
const WEEK_PREFIX = 'week-';
const WEEK_KEEP = 4;
let lastSnapDay = '';

/** Ежедневная автокопия на устройстве (последние 3 дня) — на случай случайного удаления или ошибки. */
async function dailySnapshot(d: AppData) {
  const day = todayISO();
  if (day === lastSnapDay || !d.settings.onboarded) return;
  const conn = await db();
  const keys = (await conn.getAllKeys(STORE)).map(String).filter((k) => k.startsWith(SNAP_PREFIX)).sort();
  if (!keys.includes(SNAP_PREFIX + day)) {
    await conn.put(STORE, d, SNAP_PREFIX + day);
    keys.push(SNAP_PREFIX + day);
    for (const k of keys.sort().slice(0, Math.max(0, keys.length - SNAP_KEEP))) await conn.delete(STORE, k);
  }
  // 1.21.0 (Арина: «авто копии раз в неделю»): ещё и недельная автокопия на устройстве, последние 4 недели.
  // Это не файл: при удалении приложения или очистке Safari она пропадёт вместе с данными, поэтому напоминание о копии в файл остаётся.
  const weeks = (await conn.getAllKeys(STORE)).map(String).filter((k) => k.startsWith(WEEK_PREFIX)).sort();
  const lastWeek = weeks.at(-1)?.slice(WEEK_PREFIX.length);
  if (!lastWeek || (Date.parse(day) - Date.parse(lastWeek)) / 86400000 >= 7) {
    await conn.put(STORE, d, WEEK_PREFIX + day);
    weeks.push(WEEK_PREFIX + day);
    for (const k of weeks.slice(0, Math.max(0, weeks.length - WEEK_KEEP))) await conn.delete(STORE, k);
  }
  lastSnapDay = day;
}

/** Автокопии на устройстве: ключи вида snap-YYYY-MM-DD и before-import, новые первыми. */
export async function listSnapshots(): Promise<string[]> {
  const keys = (await (await db()).getAllKeys(STORE)).map(String);
  const days = keys.filter((k) => k.startsWith(SNAP_PREFIX)).sort().reverse();
  const weeks = keys.filter((k) => k.startsWith(WEEK_PREFIX)).sort().reverse();
  const newer = keys.filter((k) => k.startsWith(NEWER_PREFIX)).sort().reverse();
  return [...keys.filter((k) => k === 'before-import'), ...newer, ...days, ...weeks];
}

export async function loadSnapshot(key: string): Promise<AppData | null> {
  if (!key.startsWith(SNAP_PREFIX) && !key.startsWith(WEEK_PREFIX) && !key.startsWith(NEWER_PREFIX) && key !== 'before-import') return null;
  const raw = await (await db()).get(STORE, key);
  return raw ? migrate(raw) : null;
}

/** Копия перед заменой всех данных (восстановление из файла, удаление). */
export async function snapshotBeforeImport(d: AppData) {
  if (!d.settings.onboarded) return;
  await (await db()).put(STORE, d, 'before-import').catch(() => undefined);
}

/**
 * Сохранение. Успех — только после завершения транзакции IndexedDB (нехватка места иногда
 * проявляется лишь при фиксации транзакции). Если данные успела изменить другая вкладка,
 * бросает ConflictError и ничего не пишет (кроме force — «оставить мои изменения»).
 */
export async function saveData(d: AppData, opts: { force?: boolean } = {}): Promise<void> {
  const conn = await db();
  const tx = conn.transaction(STORE, 'readwrite');
  const cur = Number((await tx.store.get(REV_KEY)) ?? 0);
  if (cur !== baseRev && !opts.force) {
    await tx.done;
    throw new ConflictError(`rev ${cur} != ${baseRev}`);
  }
  // Отмечаем, какая версия записала данные (версию новее своей не понижаем)
  const rec = stampVersion(d, APP_VERSION);
  await tx.store.put(rec, KEY);
  await tx.store.put(cur + 1, REV_KEY);
  await tx.done;
  baseRev = cur + 1;
  try { channel?.postMessage({ type: 'saved', rev: baseRev }); } catch { /* */ }
  try { localStorage.setItem(THEME_KEY, d.settings.theme); } catch { /* приватный режим */ }
  try { await dailySnapshot(rec); } catch { /* автокопия не должна мешать сохранению */ }
}

/** «Удалить все мои данные» удаляет и автокопии: на телефоне не остаётся ничего. */
export async function clearAll(): Promise<void> {
  await (await db()).clear(STORE);
  lastSnapDay = '';
  baseRev = 0;
  try { localStorage.removeItem(THEME_KEY); } catch { /* */ }
}

/** Просим браузер не удалять данные автоматически (где поддерживается). */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch { /* */ }
  return false;
}

export function readThemeSync(): ThemeMode {
  try {
    const t = localStorage.getItem(THEME_KEY);
    if (t === 'light' || t === 'dark' || t === 'system') return t;
  } catch { /* */ }
  return 'system';
}
