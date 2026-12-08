// Локальное хранилище: IndexedDB (основные данные) + localStorage (только тема — для запуска без вспышки).
import { openDB, type IDBPDatabase } from 'idb';
import { emptyData, migrate, SCHEMA_VERSION } from '../domain/data';
import { todayISO } from '../domain/dates';
import type { AppData, ThemeMode } from '../domain/types';

const DB_NAME = 'well-fed';
const STORE = 'kv';
const KEY = 'appdata';
export const THEME_KEY = 'wf-theme';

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
const SNAP_KEEP = 3;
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
  lastSnapDay = day;
}

/** Автокопии на устройстве: ключи вида snap-YYYY-MM-DD и before-import, новые первыми. */
export async function listSnapshots(): Promise<string[]> {
  const keys = (await (await db()).getAllKeys(STORE)).map(String);
  const days = keys.filter((k) => k.startsWith(SNAP_PREFIX)).sort().reverse();
  return [...keys.filter((k) => k === 'before-import'), ...days];
}

export async function loadSnapshot(key: string): Promise<AppData | null> {
  if (!key.startsWith(SNAP_PREFIX) && key !== 'before-import') return null;
  const raw = await (await db()).get(STORE, key);
  return raw ? migrate(raw) : null;
}

/** Копия перед заменой всех данных (восстановление из файла, удаление). */
export async function snapshotBeforeImport(d: AppData) {
  if (!d.settings.onboarded) return;
  await (await db()).put(STORE, d, 'before-import').catch(() => undefined);
}

export async function saveData(d: AppData): Promise<void> {
  await (await db()).put(STORE, d, KEY);
  try { localStorage.setItem(THEME_KEY, d.settings.theme); } catch { /* приватный режим */ }
  try { await dailySnapshot(d); } catch { /* автокопия не должна мешать сохранению */ }
}

/** «Удалить все мои данные» удаляет и автокопии: на телефоне не остаётся ничего. */
export async function clearAll(): Promise<void> {
  await (await db()).clear(STORE);
  lastSnapDay = '';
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
