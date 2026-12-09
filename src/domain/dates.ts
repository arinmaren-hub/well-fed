export const pad = (n: number) => String(n).padStart(2, '0');
export const toISODate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/**
 * Час, с которого начинаются «сутки» приложения. Человек ложится поздно: всё,
 * что съедено до этого часа, относится к предыдущему дню, и норма не обнуляется в полночь.
 */
export const DEFAULT_DAY_START = 5;
export const DAY_START_OPTIONS = [0, 3, 4, 5, 6] as const;
let dayStart = DEFAULT_DAY_START;
export const dayStartHour = () => dayStart;
export function setDayStartHour(h: number | undefined) {
  dayStart = Number.isInteger(h) && (h as number) >= 0 && (h as number) <= 8 ? (h as number) : DEFAULT_DAY_START;
}
/** Дата дня приложения: до начала суток — ещё вчерашний день */
export const appDateOf = (d: Date) => (d.getHours() < dayStart ? toISODate(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1)) : toISODate(d));
export const todayISO = (now = new Date()) => appDateOf(now);
/**
 * Дата для сравнения со сроком годности. Срок на упаковке — календарный: в 2:00 ночи
 * продукт «до 7-го» уже просрочен, хотя сутки приложения ещё 7-е (Аудит 03, FIFO).
 * Если передан не текущий день приложения (план, тесты), сравниваем с ним как есть.
 */
export const expiryRef = (today: string, now = new Date()) => (today === appDateOf(now) ? toISODate(now) : today);
/** Ночь после полуночи, но до начала новых суток */
export const isLateNight = (hour: number) => hour < dayStart;
/** Час внутри суток приложения: 1:00 ночи → 25, чтобы «вечер» не превращался в «утро» */
export const dayHour = (hour: number) => (hour < dayStart ? hour + 24 : hour);
/** Минуты от полуночи календарного дня, с которого начались сутки приложения ('01:30' → 25·60+30) */
export function dayMinutes(time: string | undefined | null): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(time ?? '');
  if (!m) return null;
  return dayHour(Number(m[1])) * 60 + Number(m[2]);
}
/** Ключ для сортировки записей по времени внутри суток приложения */
export const dayTimeKey = (date: string, time: string | undefined) => `${date} ${String(dayMinutes(time) ?? 0).padStart(4, '0')}`;
export const nowTime = (now = new Date()) => `${pad(now.getHours())}:${pad(now.getMinutes())}`;
export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  return toISODate(dt);
}
export function daysBetween(a: string, b: string): number {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export function humanDate(iso: string, today = todayISO()): string {
  const diff = daysBetween(today, iso);
  if (diff === 0) return 'сегодня';
  if (diff === 1) return 'завтра';
  if (diff === -1) return 'вчера';
  const [, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
