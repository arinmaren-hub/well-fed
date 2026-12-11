// 1.31.0: подтверждённые в «Что съедено?» порции → граммы для подбора. Только размер порции: на частоту предложений не влияет.
import { amountOpts } from '../domain/quickResolve';
import type { AppData, Product } from '../domain/types';

export function portionGrams(prefs: AppData['portionPrefs'], find: (id: string) => Product | undefined, data: Pick<AppData, 'packCounts'>): Map<string, number> {
  const m = new Map<string, number>();
  for (const [id, v] of Object.entries(prefs ?? {})) {
    const p = find(id);
    if (!p) continue;
    const o = amountOpts(p, { data: { fridge: [], diary: [], packCounts: data.packCounts } }).find((x) => x.id === v.optId);
    if (o && o.grams > 0 && v.count > 0) m.set(id, Math.round(o.grams * v.count));
  }
  return m;
}
