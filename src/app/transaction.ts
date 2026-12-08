// Записи с отменой: «Записала» + «Отменить» отменяет ровно это действие (дневник, холодильник,
// покупки, обучение предпочтений) и не трогает то, что было сделано после.
import type { AppData } from '../domain/types';

type WithId = { id: string; txId?: string };
const LISTS = ['diary', 'fridge', 'purchases'] as const;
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
  const hotChanged = next.prefs.hotPreference !== prev.prefs.hotPreference;
  const hotDelta = next.prefs.hotPreference - prev.prefs.hotPreference;

  const draftChanged = next.mealDrafts !== prev.mealDrafts;

  const undo = (cur: AppData): AppData => {
    const out: AppData = { ...cur };
    for (const k of LISTS) {
      const r = restore[k] ?? [];
      const byId = new Map(r.map((x) => [x.id, x]));
      const list = ((cur[k] ?? []) as WithId[]).filter((x) => x.txId !== txId).map((x) => byId.get(x.id) ?? x);
      const present = new Set(list.map((x) => x.id));
      (out as unknown as Record<string, WithId[]>)[k] = [...list, ...r.filter((x) => !present.has(x.id))];
    }
    const scores = { ...cur.prefs.scores };
    for (const id of scoreKeys) { if (prevScores[id] === undefined) delete scores[id]; else scores[id] = prevScores[id]; }
    out.prefs = { ...cur.prefs, scores, hotPreference: hotChanged ? cur.prefs.hotPreference - hotDelta : cur.prefs.hotPreference };
    if (draftChanged) out.mealDrafts = prev.mealDrafts;
    return out;
  };
  return { next: tagged, undo };
}
