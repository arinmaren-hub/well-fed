// Записи с отменой: «Записала» + «Отменить» отменяет ровно это действие (дневник, холодильник,
// покупки, обучение предпочтений) и не трогает то, что было сделано после.
import type { AppData } from '../domain/types';

type WithId = { id: string; txId?: string };
// 1.30.0: свои продукты (остаток приготовленного блюда) и твои блюда — тоже отменяются точно
const LISTS = ['diary', 'fridge', 'purchases', 'userProducts', 'dishes'] as const;
// Память быстрого ввода: отмена возвращает ровно те слова и порции, что изменила запись
const MAPS = ['quickMap', 'portionPrefs', 'tastePairs', 'packCounts', 'habitsOff'] as const;
type ListKey = (typeof LISTS)[number];

export interface Tx {
  /** Данные после действия; новые элементы помечены txId */
  next: AppData;
  /** Отменить действие в текущих данных */
  undo: (cur: AppData) => AppData;
}

/** Сравнивает данные до и после действия и готовит точную отмену. Детерминированна для одного txId. */
export function transaction(prev: AppData, next: AppData, txId: string): Tx {
  const tagged: AppData = { ...next };
  const restore: Partial<Record<ListKey, WithId[]>> = {};
  for (const k of LISTS) {
    const before = (prev[k] ?? []) as WithId[];
    const after = (next[k] ?? []) as WithId[];
    const beforeIds = new Map(before.map((x) => [x.id, x]));
    const afterIds = new Map(after.map((x) => [x.id, x]));
    (tagged as unknown as Record<string, WithId[]>)[k] = after.map((x) => (beforeIds.has(x.id) ? x : { ...x, txId }));
    // изменённые или исчезнувшие элементы: вернуть как было
    restore[k] = before.filter((x) => afterIds.get(x.id) !== x);
  }
  const scoreKeys = Object.keys(next.prefs.scores).filter((id) => next.prefs.scores[id] !== prev.prefs.scores[id]);
  const prevScores = Object.fromEntries(scoreKeys.map((id) => [id, prev.prefs.scores[id]]));
  const prevScoreAt = Object.fromEntries(scoreKeys.map((id) => [id, prev.prefs.scoreAt?.[id]]));
  const hotChanged = next.prefs.hotPreference !== prev.prefs.hotPreference;
  const hotDelta = next.prefs.hotPreference - prev.prefs.hotPreference;

  const mapKeys = MAPS.map((m) => {
    const a = (prev[m] ?? {}) as Record<string, unknown>, b = (next[m] ?? {}) as Record<string, unknown>;
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]);
    return { m, keys, before: Object.fromEntries(keys.map((k) => [k, a[k]])) };
  });
  const promptOffChanged = next.dishPromptOff !== prev.dishPromptOff;
  const draftChanged = next.mealDrafts !== prev.mealDrafts;
  const planChanged = next.plan !== prev.plan;
  // «Куплено» и «Съедено сейчас» очищают корзину: отмена возвращает её как было
  const cartChanged = next.cart !== prev.cart;

  const undo = (cur: AppData): AppData => {
    const out: AppData = { ...cur };
    for (const k of LISTS) {
      const r = restore[k] ?? [];
      const byId = new Map(r.map((x) => [x.id, x]));
      const list = ((cur[k] ?? []) as WithId[]).filter((x) => x.txId !== txId).map((x) => byId.get(x.id) ?? x);
      const present = new Set(list.map((x) => x.id));
      // убранные действием элементы возвращаются на свои прежние места
      const order = new Map(((prev[k] ?? []) as WithId[]).map((x, i) => [x.id, i]));
      const merged = [...list, ...r.filter((x) => !present.has(x.id))];
      if (r.some((x) => !present.has(x.id))) merged.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
      (out as unknown as Record<string, WithId[]>)[k] = merged;
    }
    const scores = { ...cur.prefs.scores };
    for (const id of scoreKeys) { if (prevScores[id] === undefined) delete scores[id]; else scores[id] = prevScores[id]; }
    const scoreAt = { ...(cur.prefs.scoreAt ?? {}) };
    for (const id of scoreKeys) { if (prevScoreAt[id] === undefined) delete scoreAt[id]; else scoreAt[id] = prevScoreAt[id]!; }
    out.prefs = { ...cur.prefs, scores, scoreAt, hotPreference: hotChanged ? cur.prefs.hotPreference - hotDelta : cur.prefs.hotPreference };
    for (const { m, keys, before } of mapKeys) {
      if (!keys.length) continue;
      const map = { ...((cur[m] ?? {}) as Record<string, unknown>) };
      for (const k of keys) { if (before[k] === undefined) delete map[k]; else map[k] = before[k]; }
      (out as unknown as Record<string, unknown>)[m] = map;
    }
    if (promptOffChanged) out.dishPromptOff = prev.dishPromptOff;
    if (draftChanged) out.mealDrafts = prev.mealDrafts;
    if (planChanged) out.plan = prev.plan;
    if (cartChanged) out.cart = prev.cart;
    return out;
  };
  return { next: tagged, undo };
}

/** Окно, в котором одно и то же действие (по ключу) считается повтором. */
export const DEDUPE_MS = 15_000;

/** Было ли действие с этим ключом совсем недавно. */
export function isDuplicate(d: AppData, key: string, now: number): boolean {
  const t = d.recentTx?.[key];
  return !!t && now - Date.parse(t) < DEDUPE_MS;
}

/** Запомнить ключ действия; старые ключи (старше окна) убираем. */
export function rememberTx(d: AppData, key: string, now: number): AppData {
  const recentTx: Record<string, string> = {};
  for (const [k, t] of Object.entries(d.recentTx ?? {})) if (now - Date.parse(t) < DEDUPE_MS) recentTx[k] = t;
  recentTx[key] = new Date(now).toISOString();
  return { ...d, recentTx };
}

export function forgetTx(d: AppData, key: string): AppData {
  if (!d.recentTx?.[key]) return d;
  const recentTx = { ...d.recentTx };
  delete recentTx[key];
  return { ...d, recentTx };
}
