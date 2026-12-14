// Разбор CSV перед бетой (Арина, 2026-12-14): «Собрать самому» использует ту же логику разнообразия и недавнего, что основной подбор.
// Регрессия: B8, сид 1, день 1 — один и тот же бутерброд с гаудой на завтрак, обед и перекус.
import { describe, expect, it } from 'vitest';
import { referenceProducts } from '../data/reference';
import { addToFridge } from '../domain/fridge';
import { addDays } from '../domain/dates';
import { emptyPrefs } from '../domain/prefs';
import type { DiaryEntry, FridgeItem } from '../domain/types';
import { assemblyIdeas } from '../recommend/assembly';
import { TODAY } from './fixtures';

const ref = (id: string) => referenceProducts().find((p) => p.id === id)!;
const find = (id: string) => referenceProducts().find((p) => p.id === id);

function stock(): FridgeItem[] {
  let fr: FridgeItem[] = [];
  for (const [id, g] of [['ref-bread-rye', 400], ['ref-cheese-gouda', 300]] as [string, number][]) fr = addToFridge(fr, ref(id), 1, addDays(TODAY, -1), addDays(TODAY, 5), g);
  return fr;
}
const eaten = (ids: string[], meal: DiaryEntry['meal'], date = TODAY): DiaryEntry[] =>
  ids.map((productId, n) => ({ id: `${meal}${n}${date}`, date, time: '08:00', meal, productId, grams: 40, kcal: 100, protein: 5, fat: 3, carbs: 10, source: 'fridge', origin: 'recommended' } as unknown as DiaryEntry));

describe('«Собрать самому»: та же логика недавнего, что в подборе', () => {
  it('без истории бутерброд предлагается', () => {
    const ideas = assemblyIdeas(stock(), find, 'lunch', TODAY, {}, 2, { diary: [], prefs: emptyPrefs() });
    expect(ideas.map((i) => i.tpl.id)).toContain('sandwich');
  });
  it('бутерброд, съеденный на завтрак, не предлагается снова на обед и перекус того же дня', () => {
    const diary = eaten(['ref-bread-rye', 'ref-cheese-gouda'], 'breakfast');
    for (const meal of ['lunch', 'snack'] as const) {
      const ideas = assemblyIdeas(stock(), find, meal, TODAY, {}, 2, { diary, prefs: emptyPrefs() });
      expect(ideas.map((i) => i.tpl.id)).not.toContain('sandwich');
    }
  });
  it('на следующий день снова можно', () => {
    const diary = eaten(['ref-bread-rye', 'ref-cheese-gouda'], 'breakfast', addDays(TODAY, -1));
    const ideas = assemblyIdeas(stock(), find, 'breakfast', TODAY, {}, 2, { diary, prefs: emptyPrefs() });
    expect(ideas.map((i) => i.tpl.id)).toContain('sandwich');
  });
});
