// Локальное хранилище: IndexedDB (основные данные) + localStorage (только тема — для запуска без вспышки).
import { openDB, type IDBPDatabase } from 'idb';
import { emptyData, migrate } from '../domain/data';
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

export async function loadData(): Promise<AppData> {
  try {
    const raw = await (await db()).get(STORE, KEY);
    if (!raw) return emptyData();
    return migrate(raw);
  } catch (e) {
    console.error('Не удалось прочитать данные', e);
    return emptyData();
  }
}

export async function saveData(d: AppData): Promise<void> {
  await (await db()).put(STORE, d, KEY);
  try { localStorage.setItem(THEME_KEY, d.settings.theme); } catch { /* приватный режим */ }
}

export async function clearAll(): Promise<void> {
  await (await db()).delete(STORE, KEY);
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
