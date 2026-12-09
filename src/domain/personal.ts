// Личные мелочи: подсказки при первом использовании, редкие тёплые фразы и пасхалка от Арины.
// Всё хранится только на устройстве (AppData.personal) и не влияет на расчёты и рекомендации.
import type { AppData, Personal, Product } from './types';
import { SWEET_NAME } from '../recommend/intent';

export type HintId = 'swipe' | 'portion' | 'split' | 'swap' | 'usual' | 'days';

export const HINTS: Record<HintId, string> = {
  swipe: 'Лишнее можно смахнуть вправо. Если передумаешь, нажми «Вернуть».',
  portion: 'Порцию можно выбрать долей упаковки, взвешивать не нужно.',
  split: 'Можно съесть часть: остаток останется дома на следующий раз.',
  swap: 'Не хочется чего-то одного? Нажми «⋯» рядом с ним, и я заменю только это.',
  usual: 'Одно нажатие, и записано как обычно.',
  days: 'Если покупаешь на несколько дней, выбери «На несколько дней»: распределю по приёмам пищи.',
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
// Только когда человек сам выбрал или записал сладкое. Не чаще раза в 14 дней, и даже тогда не каждый раз.
// Никогда не связана с весом, дефицитом калорий, пропусками записей или «соблюдением» плана.

export const ARINA: readonly string[] = [
  'Арина разрешила побаловать себя чем-нибудь вкусным.',
  'У меня тут особое распоряжение от Арины: иногда себя нужно баловать.',
  'Арина просила напомнить, что еда должна приносить удовольствие.',
  'Арина на твоей стороне. Я, кстати, тоже.',
  'Арина передаёт: маленькая вредность иногда — это нормально и даже приятно.',
];
export const ARINA_COOLDOWN_MS = 14 * 86400e3;
/** Вероятность после окончания перерыва, на каждое подходящее действие. */
export const ARINA_CHANCE = 0.25;

export const isSweet = (p: Product | undefined) => !!p && (p.role === 'dessert' || p.role === 'treat' || SWEET_NAME.test(p.name));

/**
 * Подходящий момент (человек сам выбрал сладкое) → возможно, одна фраза.
 * Возвращает новые данные с отметкой времени и текст, или null. Ничего не меняет в питании.
 */
export function arinaNote(d: AppData, now = new Date(), rnd: () => number = Math.random): { next: AppData; text: string } | null {
  const p = personal(d);
  const last = p.arina;
  if (last?.at && now.getTime() - Date.parse(last.at) < ARINA_COOLDOWN_MS) return null;
  if (rnd() >= ARINA_CHANCE) return null;
  const pool = ARINA.map((_, i) => i).filter((i) => i !== last?.last);
  const idx = pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))];
  return { next: { ...d, personal: { ...p, arina: { at: now.toISOString(), last: idx } } }, text: ARINA[idx] };
}

/** Повреждённое значение из старой копии не ломает загрузку. */
export function sanitizePersonal(v: unknown): Personal | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const strMap = (x: unknown) => (x && typeof x === 'object' ? Object.fromEntries(Object.entries(x as Record<string, unknown>).filter(([, t]) => typeof t === 'string')) as Record<string, string> : undefined);
  const a = o.arina as { at?: unknown; last?: unknown } | undefined;
  return {
    hints: strMap(o.hints),
    said: strMap(o.said),
    seenAt: typeof o.seenAt === 'string' ? o.seenAt : undefined,
    arina: a && typeof a === 'object' && typeof a.at === 'string' ? { at: a.at, last: typeof a.last === 'number' ? a.last : undefined } : undefined,
  };
}
