// Личные мелочи: подсказки при первом использовании, редкие тёплые фразы и пасхалка от Арины.
// Всё хранится только на устройстве (AppData.personal) и не влияет на расчёты и рекомендации.
import type { AppData, Personal, Product } from './types';
import { SWEET_NAME } from '../recommend/intent';

export type HintId = 'swipe' | 'portion' | 'split' | 'swap' | 'usual' | 'days' | 'install';

export const HINTS: Record<HintId, string> = {
  swipe: 'Лишнее можно смахнуть влево. Если передумаешь, нажми «Вернуть».',
  portion: 'Порцию можно выбрать долей упаковки, взвешивать не нужно.',
  split: 'Можно съесть часть: остаток останется дома на следующий раз.',
  swap: 'Не хочется чего-то одного? Нажми «⋯» рядом с ним, и я заменю только это.',
  usual: 'Одно нажатие, и записано как обычно.',
  days: 'Если покупаешь на несколько дней, выбери «На несколько дней»: распределю по приёмам пищи.',
  install: 'Удобнее открывать с экрана «Домой»: «Поделиться» → «На экран „Домой“». Данные там хранятся отдельно от Safari, поэтому сначала сохрани копию в Настройках, а в новом значке нажми «Восстановить».',
};

const personal = (d: AppData): Personal => d.personal ?? {};

export const hintDone = (d: AppData, id: HintId) => !!personal(d).hints?.[id];

/** Подсказка больше не показывается: человек ею воспользовался или закрыл её. */
export function markHint(d: AppData, id: HintId, now = new Date()): AppData {
  if (hintDone(d, id)) return d;
  const p = personal(d);
  return { ...d, personal: { ...p, hints: { ...(p.hints ?? {}), [id]: now.toISOString() } } };
}

// ——— Тёплые фразы: только по подтверждённым действиям, каждая не чаще раза в 3 дня ———

export type PhraseId = 'loved' | 'stocked' | 'fromHome' | 'usual' | 'welcome';
export const PHRASES: Record<PhraseId, string> = {
  loved: 'А вот это ты любишь.',
  stocked: 'С едой на ближайшие дни разобрались.',
  fromHome: 'Отлично придумано. И ничего докупать не пришлось.',
  usual: 'Как обычно. Записала.',
  welcome: 'Рада тебя видеть. Чем сегодня помочь?',
};
const PHRASE_GAP_MS = 3 * 86400e3;

export function phraseReady(d: AppData, id: PhraseId, now = new Date()): boolean {
  const t = personal(d).said?.[id];
  return !t || now.getTime() - Date.parse(t) >= PHRASE_GAP_MS;
}

export function markPhrase(d: AppData, id: PhraseId, now = new Date()): AppData {
  const p = personal(d);
  return { ...d, personal: { ...p, said: { ...(p.said ?? {}), [id]: now.toISOString() } } };
}

// ——— Пасхалка от Арины ———
// Когда человек сам выбрал или записал сладкое. Не чаще раза в 8 дней, считая от нажатия «Спасибо».
// Плюс разовые показы по просьбе Арины (ARINA_DAYS): в первый запуск в этот день или позже, без сладкого и без перерыва.
// Фраза висит, пока он сам не нажмёт «Спасибо» (переживает перезагрузку), без уведомлений.
// Никогда не связана с весом, дефицитом калорий, пропусками записей или «соблюдением» плана.

// Фразы Арины (её формулировки от 2026-12-09, пятая — «вредность» — разрешена ею только здесь). Имя вернули по её просьбе 2026-12-22.
// Порядок не менять: ожидающая «Спасибо» фраза хранится по номеру.
export const ARINA: readonly string[] = [
  'Арина разрешила побаловать себя чем-нибудь вкусным.',
  'У меня тут особое распоряжение от Арины: иногда себя нужно баловать.',
  'Арина просила напомнить, что еда должна приносить удовольствие.',
  'Арина на твоей стороне. Я, кстати, тоже.',
  'Арина передаёт: маленькая вредность иногда — это нормально и даже приятно.',
];
export const ARINA_COOLDOWN_MS = 8 * 86400e3;
/**
 * Разовые показы по просьбе Арины. id — уникальный и растёт (сравнивается как строка), from — день приложения,
 * начиная с которого показать, text — номер фразы (по умолчанию случайная). Каждый срабатывает один раз.
 * '2026-12-22.2': утренний показ ушёл без имени и внизу — показываем ещё раз, с именем и наверху.
 */
export const ARINA_DAYS: readonly { id: string; from: string; text?: number }[] = [
  { id: '2026-12-22', from: '2026-12-22' },
  { id: '2026-12-22.2', from: '2026-12-22', text: 4 },
];

export const isSweet = (p: Product | undefined) => !!p && (p.role === 'dessert' || p.role === 'treat' || SWEET_NAME.test(p.name));

/** Фраза, которая сейчас ждёт «Спасибо», или null. */
export function arinaPending(d: AppData): string | null {
  const a = personal(d).arina;
  return a?.pending && a.last !== undefined && ARINA[a.last] ? ARINA[a.last] : null;
}

/**
 * Подходящий момент (человек сам выбрал сладкое) → возможно, одна фраза.
 * Возвращает новые данные с фразой, ждущей «Спасибо», и текст, или null. Ничего не меняет в питании.
 */
export function arinaNote(d: AppData, now = new Date(), rnd: () => number = Math.random): { next: AppData; text: string } | null {
  const p = personal(d);
  const last = p.arina;
  if (last?.pending) return null;
  const since = last?.thanked ?? last?.at;
  if (since && now.getTime() - Date.parse(since) < ARINA_COOLDOWN_MS) return null;
  const idx = pickArina(last?.last, rnd);
  return { next: { ...d, personal: { ...p, arina: { at: now.toISOString(), last: idx, pending: true, forced: last?.forced } } }, text: ARINA[idx] };
}

function pickArina(last: number | undefined, rnd: () => number): number {
  const pool = ARINA.map((_, i) => i).filter((i) => i !== last);
  return pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))];
}

/**
 * Разовый показ из ARINA_DAYS: при первом открытии в этот день или позже. Если фраза уже висит, новая не добавляется.
 * Возвращает новые данные или null, если показывать нечего.
 */
export function arinaScheduled(d: AppData, today: string, now = new Date(), rnd: () => number = Math.random): AppData | null {
  const p = personal(d);
  const a = p.arina;
  const due = [...ARINA_DAYS].reverse().find((x) => x.from <= today && (!a?.forced || a.forced < x.id));
  if (!due) return null;
  if (a?.pending) return { ...d, personal: { ...p, arina: { ...a, last: due.text ?? a.last, forced: due.id } } };
  const idx = due.text ?? pickArina(a?.last, rnd);
  return { ...d, personal: { ...p, arina: { at: now.toISOString(), last: idx, pending: true, thanked: a?.thanked, forced: due.id } } };
}

/** «Спасибо»: фраза убирается, следующие 8 дней считаются от этого момента. */
export function thankArina(d: AppData, now = new Date()): AppData {
  const p = personal(d);
  if (!p.arina?.pending) return d;
  return { ...d, personal: { ...p, arina: { ...p.arina, pending: false, thanked: now.toISOString() } } };
}

/** Повреждённое значение из старой копии не ломает загрузку. */
export function sanitizePersonal(v: unknown): Personal | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const strMap = (x: unknown) => (x && typeof x === 'object' ? Object.fromEntries(Object.entries(x as Record<string, unknown>).filter(([, t]) => typeof t === 'string')) as Record<string, string> : undefined);
  const a = o.arina as { at?: unknown; last?: unknown; pending?: unknown; thanked?: unknown; forced?: unknown } | undefined;
  return {
    // Поля из более новой версии приложения сохраняем как есть (старая версия не должна их терять при сохранении)
    ...o,
    hints: strMap(o.hints),
    said: strMap(o.said),
    seenAt: typeof o.seenAt === 'string' ? o.seenAt : undefined,
    arina: a && typeof a === 'object' && typeof a.at === 'string' ? { at: a.at, last: typeof a.last === 'number' ? a.last : undefined, pending: a.pending === true ? true : undefined, thanked: typeof a.thanked === 'string' ? a.thanked : undefined, forced: typeof a.forced === 'string' ? a.forced : undefined } : undefined,
  };
}
