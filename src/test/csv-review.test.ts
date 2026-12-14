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

// Этап 3: составы, которые оракул пропустил с нулевым весом. Не запрет продуктов, а штраф за повтор в одном приёме.
import { allStores, catalogProducts } from '../data/catalog';
import { coherencePenalty } from '../recommend/courses';
import type { Product } from '../domain/types';

const ALL = (): Product[] => [...catalogProducts(), ...allStores().flatMap((s) => s.products ?? [])];
const byId = (id: string) => ALL().find((p) => p.id === id)!;

describe('Кулинарная связность: регрессии из разбора CSV', () => {
  const cases: [string, string[], string][] = [
    ['лакедра терияки + чечевица с овощами + баклажаны с моцареллой', ['av-561569', 'av-279295', 'av-255327'], 'cooked-veg-redundant'],
    ['кордон блю + гречка с овощами + печёные овощи', ['kar-031', 'kar-019', 'kar-072'], 'cooked-veg-redundant'],
    ['суп из маша с креветками + салат с форелью, бататом и киноа', ['av-324472', 'av-565384'], 'soup+full-plate'],
  ];
  for (const [name, ids, reason] of cases) {
    it(`${name}: штраф, и голод его не смягчает`, () => {
      const ps = ids.map(byId);
      for (const hungry of [false, true]) {
        const r = coherencePenalty(ps, { hungry });
        expect(r.reasons).toContain(reason);
        expect(r.penalty).toBeGreaterThanOrEqual(30);
      }
    });
  }
  it('без лишнего блюда всё нормально: лакедра + чечевица с овощами; кордон блю + гречка с овощами; суп + свежий салат', () => {
    for (const ids of [['av-561569', 'av-279295'], ['kar-031', 'kar-019'], ['kar-031', 'kar-072']]) {
      const r = coherencePenalty(ids.map(byId));
      expect(r.reasons).not.toContain('cooked-veg-redundant');
      expect(r.reasons).not.toContain('soup+full-plate');
    }
  });
  it('выбранное человеком не штрафуется', () => {
    const ps = ['av-324472', 'av-565384'].map(byId);
    expect(coherencePenalty(ps, { fixed: new Set(ps.map((p) => p.id)) }).reasons).not.toContain('soup+full-plate');
  });
});

import { servingOptions } from '../recommend/courses';
describe('Голод: порция больше, но не вся многопорционная упаковка', () => {
  it('лакедра 500 г: при голоде не больше 400 г; обычно — меньше', () => {
    const p = byId('av-561569');
    expect(Math.max(...servingOptions(p, undefined, true))).toBeLessThanOrEqual(400);
    expect(Math.max(...servingOptions(p, undefined, true))).toBeGreaterThanOrEqual(Math.max(...servingOptions(p, undefined, false)));
  });
});

import { referenceProducts as refs } from '../data/reference';
describe('Справочник: к какому приёму подходит (контекст, не запрет)', () => {
  const r = (id: string) => refs().find((p) => p.id === id)!;
  it('голубцы и варёная гречка — обед и ужин; каша — завтрак; кефир — завтрак и перекус; яйца — когда угодно', () => {
    expect(r('ref-dish-cabbage-rolls').meals).toEqual(['lunch', 'dinner']);
    expect(r('ref-buckwheat-boiled').meals).toEqual(['lunch', 'dinner']);
    expect(r('ref-oatmeal-water').meals).toContain('breakfast');
    expect(r('ref-kefir-1').meals).toEqual(['breakfast', 'snack']);
    expect(r('ref-omelet').meals).toHaveLength(4);
  });
});
