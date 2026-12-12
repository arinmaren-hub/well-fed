import { APP_VERSION } from '../app/about';
import { isNewerVersion, migrate, SCHEMA_VERSION, stampVersion } from './data';
import type { AppData } from './types';
import { WAIST_MAX, WAIST_MIN } from './progress';

export interface BackupFile {
  app: 'well-fed';
  exportedAt: string;
  schemaVersion: number;
  /** 1.27.2: версия приложения, сохранившая копию */
  appVersion?: string;
  data: AppData;
}

export function makeBackup(data: AppData): BackupFile {
  return { app: 'well-fed', exportedAt: new Date().toISOString(), schemaVersion: SCHEMA_VERSION, appVersion: APP_VERSION, data: stampVersion(data, APP_VERSION) };
}

const isArr = Array.isArray;
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isNum = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
const isDate = (x: unknown) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);

/** Проверка импортируемого файла. Возвращает данные или список понятных ошибок. */
/** Резервная копия больше 20 МБ — точно не наша (обычная — десятки килобайт). */
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;

/** newerApp: копию сохранила более новая версия приложения — часть новых данных эта версия может не знать (лучше сначала обновиться). */
export function parseBackup(text: string): { ok: true; data: AppData; skipped: string[]; newerApp?: string } | { ok: false; errors: string[] } {
  if (text.length > MAX_BACKUP_BYTES) return { ok: false, errors: ['Файл слишком большой для резервной копии Well Fed.'] };
  let json: unknown;
  // Метка BOM в начале (файл пересохранён редактором) копию не портит
  try { json = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return { ok: false, errors: ['Файл не похож на JSON. Выбери файл резервной копии Well Fed.'] }; }
  if (!isObj(json) || json.app !== 'well-fed' || !isObj(json.data)) return { ok: false, errors: ['Это не резервная копия Well Fed.'] };
  const d = json.data as Record<string, unknown>;
  const errors: string[] = [];
  if (Number(json.schemaVersion) > SCHEMA_VERSION) errors.push('Копия создана более новой версией приложения. Обнови приложение и попробуй снова.');
  for (const k of ['diary', 'fridge', 'weights', 'waist']) if (d[k] != null && !isArr(d[k])) errors.push(`Раздел «${k}» повреждён.`);
  // Отдельные повреждённые записи не блокируют всё восстановление: пропускаем их и сообщаем, что пропущено.
  const skipped: string[] = [];
  const keep = (k: string, ok: (e: any) => boolean, label: (i: number) => string) => {
    if (!isArr(d[k])) return;
    d[k] = (d[k] as unknown[]).filter((e, i) => { const good = ok(e); if (!good) skipped.push(label(i)); return good; });
  };
  keep('diary', (e) => isDate(e?.date) && isObj(e?.nutrients) && isNum(e.nutrients.kcal) && e.nutrients.kcal >= 0 && isNum(e.nutrients.protein), (i) => `запись дневника №${i + 1}`);
  keep('weights', (e) => isDate(e?.date) && isNum(e?.kg) && e.kg >= 30 && e.kg <= 400, (i) => `взвешивание №${i + 1}`);
  keep('waist', (e) => typeof e?.id === 'string' && isDate(e?.date) && isNum(e?.cm) && e.cm >= WAIST_MIN && e.cm <= WAIST_MAX, (i) => `замер талии №${i + 1}`);
  keep('fridge', (e) => typeof e?.productId === 'string' && isNum(e?.remainingGrams), (i) => `продукт холодильника №${i + 1}`);
  if (d.profile != null) {
    const p = d.profile as any;
    if (!isNum(p.calorieTarget) || !isNum(p.goalWeight)) errors.push('Профиль повреждён.');
  }
  if (d.userProducts != null && !isArr(d.userProducts)) errors.push('Раздел «свои продукты» повреждён.');
  keep('userProducts', (p: any) => { const k = p?.per100?.kcal; const w = p?.packageWeight; return isObj(p) && typeof p.id === 'string' && typeof p.name === 'string' && isObj(p.per100) && isNum(k) && k >= 0 && k <= 900 && isNum(w) && w > 0; }, (i) => `свой продукт №${i + 1}`);
  // Если повреждено всё или большинство записей, это не та копия: не восстанавливаем
  const kept = ['diary', 'weights', 'waist', 'fridge', 'userProducts'].reduce((n, k) => n + (isArr(d[k]) ? (d[k] as unknown[]).length : 0), 0);
  if (skipped.length && skipped.length >= kept) errors.push(`Повреждены записи: ${skipped.slice(0, 3).join(', ')}${skipped.length > 3 ? ` и ещё ${skipped.length - 3}` : ''}. Похоже, файл испорчен.`);
  if (d.prefs != null && (!isObj(d.prefs) || (d.prefs as any).scores != null && !isObj((d.prefs as any).scores))) errors.push('Настройки подбора повреждены.');
  if (d.cart != null && !isArr(d.cart)) errors.push('Корзина повреждена.');
  if (errors.length) return { ok: false, errors: errors.slice(0, 8) };
  const data = migrate(d);
  // Безопасность: ссылки только https, лишние поля в корзине и «показанном» отбрасываем
  data.userProducts = (data.userProducts ?? []).map((p) => ({ ...p, url: typeof p.url === 'string' && /^https:\/\//.test(p.url) ? p.url : null }));
  data.cart = (data.cart ?? []).filter((l: any) => isObj(l) && typeof l.productId === 'string' && isNum(l.grams) && isNum(l.packs));
  // Черновики трапез: только корректные строки меню, остальное отбрасываем
  if (data.mealDrafts != null) {
    const out: NonNullable<typeof data.mealDrafts> = {};
    if (isObj(data.mealDrafts)) for (const [k, v] of Object.entries(data.mealDrafts as Record<string, any>)) {
      const lines = isObj(v) && isArr(v.lines) ? v.lines.filter((l: any) => isObj(l) && typeof l.itemId === 'string' && isNum(l.v)).map((l: any) => ({ itemId: l.itemId, v: l.v })) : [];
      if (lines.length && ['breakfast', 'lunch', 'dinner', 'snack'].includes(v.meal)) out[k] = { lines, meal: v.meal, updatedAt: String(v.updatedAt ?? '') };
    }
    data.mealDrafts = out;
  }
  if (data.home != null) {
    const h = data.home as any;
    const dismissed: Record<string, string> = {};
    if (isObj(h) && isObj(h.dismissed)) for (const [k, v] of Object.entries(h.dismissed)) if (typeof v === 'string') dismissed[k] = v;
    const day = (x: unknown) => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : undefined);
    data.home = { dismissed, askedOn: isObj(h) ? day(h.askedOn) : undefined, notEatenOn: isObj(h) ? day(h.notEatenOn) : undefined };
  }
  if (data.prefs.shown && !isObj(data.prefs.shown)) data.prefs = { ...data.prefs, shown: {} };
  if (data.venuePrefs != null) {
    const v = data.venuePrefs as any;
    const favorites = isObj(v) && isArr(v.favorites) ? v.favorites.filter((x: unknown) => typeof x === 'string') : [];
    const recent: Record<string, string> = {};
    if (isObj(v) && isObj(v.recent)) for (const [k, t] of Object.entries(v.recent)) if (typeof t === 'string') recent[k] = t;
    const visits: Record<string, number> = {};
    if (isObj(v) && isObj(v.visits)) for (const [k, n] of Object.entries(v.visits)) if (isNum(n) && (n as number) >= 0) visits[k] = Math.round(n as number);
    data.venuePrefs = { favorites, recent, visits };
  }
  if (data.drinkConfigs != null) {
    const out: Record<string, { size: number | null; milk: string | null; addons: string[]; at: string }> = {};
    if (isObj(data.drinkConfigs)) for (const [k, c] of Object.entries(data.drinkConfigs as Record<string, any>)) {
      if (!isObj(c) || typeof (c as any).at !== 'string') continue;
      out[k] = { size: isNum(c.size) ? (c.size as number) : null, milk: typeof c.milk === 'string' ? c.milk : null, addons: isArr(c.addons) ? c.addons.filter((a: unknown) => typeof a === 'string') : [], at: String(c.at) };
    }
    data.drinkConfigs = out;
  }
  if (data.prefs.notToday && !isObj(data.prefs.notToday)) data.prefs = { ...data.prefs, notToday: {} };
  if (data.prefs.scoreAt && !isObj(data.prefs.scoreAt)) data.prefs = { ...data.prefs, scoreAt: {} };
  const by = json.appVersion ?? (d as { writtenBy?: unknown }).writtenBy;
  return { ok: true, data, skipped, ...(isNewerVersion(by, APP_VERSION) ? { newerApp: String(by) } : {}) };
}

/** Пора ли ненавязчиво предложить копию в файл: раз в месяц (1.21.0, Арина: «не навязывать», было раз в 10 дней). Автокопии на устройстве делаются сами раз в день и раз в неделю. */
export function backupDue(d: AppData, today: string, every = 30): boolean {
  const s = d.settings;
  const starts = [s.lastBackupAt, s.backupSnoozedAt, s.startedAt, d.diary[0]?.date].filter(Boolean) as string[];
  if (!starts.length) return false;
  const ref = starts.sort().at(-1)!;
  // если копию ни разу не делали — считаем от самой ранней даты пользования
  const from = s.lastBackupAt || s.backupSnoozedAt ? ref : starts.sort()[0];
  const days = (Date.parse(today) - Date.parse(from)) / 86400000;
  return days >= every;
}

export function downloadBackup(d: AppData, today: string) {
  const blob = new Blob([JSON.stringify(makeBackup(d), null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `well-fed-backup-${today}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Чем закончилось сохранение копии: передана в «Поделиться», скачана, отменена человеком или не получилась. */
export type BackupOutcome = 'shared' | 'downloaded' | 'cancelled' | 'failed';

/**
 * 1.21.0: на iPhone копию удобнее сохранить через системное меню «Поделиться» («Сохранить в Файлы», AirDrop, заметки).
 * Файл никуда не отправляется сам: человек выбирает, куда его сохранить. Отмена — не ошибка и не сохранённая копия.
 * Где «Поделиться» с файлами нет (компьютер, старые браузеры), остаётся обычное скачивание.
 */
export async function saveBackup(d: AppData, today: string, nav: Navigator | undefined = typeof navigator !== 'undefined' ? navigator : undefined): Promise<BackupOutcome> {
  const name = `well-fed-backup-${today}.json`;
  const json = JSON.stringify(makeBackup(d), null, 1);
  let file: File | null = null;
  try { file = new File([json], name, { type: 'application/json' }); } catch { file = null; }
  if (file && nav && typeof nav.canShare === 'function' && typeof nav.share === 'function') {
    let can = false;
    try { can = nav.canShare({ files: [file] }); } catch { can = false; }
    if (can) {
      try {
        await nav.share({ files: [file], title: 'Резервная копия Well Fed' });
        return 'shared';
      } catch (e) {
        if ((e as { name?: string })?.name === 'AbortError') return 'cancelled';
        // «Поделиться» не сработало (например, нет разрешения) — пробуем обычное скачивание
      }
    }
  }
  try {
    downloadBackup(d, today);
    return 'downloaded';
  } catch {
    return 'failed';
  }
}

/** Текст для человека по итогу сохранения. Отмена — без упрёка и без «сохранено». */
export function backupOutcomeText(o: BackupOutcome): string {
  switch (o) {
    case 'shared': return 'Копия передана. Если выбрано «Сохранить в Файлы», она там';
    case 'downloaded': return 'Копия скачана в «Загрузки»';
    case 'cancelled': return 'Копию не сохранили. Можно сделать это позже в настройках';
    default: return 'Не получилось сохранить копию. Попробуй ещё раз';
  }
}

/** Сохранение считаем состоявшимся только если файл передан или скачан. */
export const backupSaved = (o: BackupOutcome) => o === 'shared' || o === 'downloaded';

/** Открыто как установленное приложение (с экрана «Домой»), а не во вкладке браузера. */
export function isStandalone(w: (Window & { navigator: Navigator & { standalone?: boolean } }) | undefined = typeof window !== 'undefined' ? (window as never) : undefined): boolean {
  if (!w) return false;
  if (w.navigator?.standalone === true) return true;
  try { return !!w.matchMedia?.('(display-mode: standalone)').matches || !!w.matchMedia?.('(display-mode: fullscreen)').matches; } catch { return false; }
}

/** iPhone или iPad (в том числе iPad, который представляется компьютером Mac с сенсорным экраном). */
export function isIOS(nav: Navigator | undefined = typeof navigator !== 'undefined' ? navigator : undefined): boolean {
  if (!nav) return false;
  return /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && (nav.maxTouchPoints ?? 0) > 1);
}
