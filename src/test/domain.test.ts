import { describe, expect, it } from 'vitest';
import { allergyVerdict } from '../domain/allergens';
import { parseBackup, makeBackup } from '../domain/backup';
import { migrate } from '../domain/data';
import { addDays } from '../domain/dates';
import { addToFridge, approxShelfDays, consumeFromFridge, expiryState, sortFridge } from '../domain/fridge';
import { nutrientsFor, sumNutrients } from '../domain/nutrition';
import { movingAverage, pacePerWeek, progressSummary } from '../domain/progress';
import { searchProducts } from '../domain/search';
import { defaultMilestones, suggestTargets } from '../domain/targets';
import { catalogProducts } from '../data/catalog';
import { find, testData, testProfile, TODAY } from './fixtures';

describe('расчёт КБЖУ', () => {
  const p = find('av-279012'); // сырники 300 г: 291.1 ккал/100 г
  it('считает упаковку', () => {
    const n = nutrientsFor(p, 300);
    expect(n.kcal).toBeCloseTo(873.3, 1);
    expect(n.protein).toBeCloseTo(33, 1);
    expect(n.fat).toBeCloseTo(48.9, 1);
    expect(n.carbs).toBeCloseTo(75.3, 1);
  });
  it('пересчитывает при изменении порции', () => {
    expect(nutrientsFor(p, 150).kcal).toBeCloseTo(873.3 / 2, 1);
    expect(nutrientsFor(p, 75).protein).toBeCloseTo(8.25, 2);
  });
  it('неизвестная клетчатка остаётся неизвестной, а не нулём', () => {
    expect(nutrientsFor(p, 300).fiber).toBeNull();
    const s = sumNutrients([nutrientsFor(p, 300), nutrientsFor(find('gen-apple'), 180)]);
    expect(s.fiber).toBeCloseTo(3.24, 2);
    expect(s.fiberPartial).toBe(true);
  });
  it('неизвестные жиры не превращаются в ноль', () => {
    const yog = find('av-1005586');
    expect(nutrientsFor(yog, 160).fat).toBeNull();
  });
});

describe('каталог', () => {
  it('содержит проверенные товары с источником', () => {
    const verified = catalogProducts().filter((p) => p.reliability === 'verified');
    expect(verified.length).toBeGreaterThanOrEqual(90);
    for (const p of verified) { expect(p.url).toMatch(/^https:\/\/av\.ru\/i\/\d+\/$/); expect(p.checkedAt).toBeTruthy(); }
  });
  it('уникальные идентификаторы', () => {
    const ids = catalogProducts().map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('поиск', () => {
  it('находит по части слова и без учёта регистра и ё', () => {
    expect(searchProducts(catalogProducts(), 'сырник').some((p) => p.id === 'av-279012')).toBe(true);
    expect(searchProducts(catalogProducts(), 'ЛАЗАНЬЯ').length).toBeGreaterThanOrEqual(3);
    expect(searchProducts(catalogProducts(), 'запеченные').some((p) => p.name.includes('запечённ') || p.name.includes('запеченн'))).toBe(true);
    expect(searchProducts(catalogProducts(), 'котлеты птицы').length).toBeGreaterThanOrEqual(2);
    expect(searchProducts(catalogProducts(), 'несуществующийпродукт')).toHaveLength(0);
  });
});

describe('аллергены', () => {
  it('исключает заявленные и вероятные аллергены, предупреждает о неизвестном составе', () => {
    expect(allergyVerdict(find('av-279012'), ['глютен']).verdict).toBe('contains');
    expect(allergyVerdict(find('av-278079'), ['молоко']).verdict).toBe('likely'); // йогурт без списка на карточке
    expect(allergyVerdict(find('av-537736'), ['арахис']).verdict).toBe('likely');
    expect(allergyVerdict(find('av-540698'), ['рыба']).verdict).toBe('safe-unknown');
    expect(allergyVerdict(find('av-540698'), []).verdict).toBe('none');
  });
});

describe('цели', () => {
  it('предлагает умеренный дефицит и белок в разумном диапазоне', () => {
    const t = suggestTargets(testProfile())!;
    expect(t.calorieTarget).toBeGreaterThanOrEqual(1600);
    expect(t.calorieTarget).toBeLessThan(t.tdee);
    expect(t.proteinMin).toBeGreaterThan(100);
    expect(t.proteinMax).toBeGreaterThan(t.proteinMin);
  });
  it('поддержание = расход', () => {
    const t = suggestTargets(testProfile({ mode: "maintain" }))!;
    expect(Math.abs(t.calorieTarget - t.tdee)).toBeLessThanOrEqual(25);
  });
  it('промежуточные цели каждые 5 кг', () => {
    expect(defaultMilestones(110, 85)).toEqual([105, 100, 95, 90, 85]);
    expect(defaultMilestones(103, 90)).toEqual([100, 95, 90]);
  });
});

describe('холодильник', () => {
  const p = find('av-238004'); // плов 500 г
  it('купленное не попадает в дневник, съеденное уменьшает остаток', () => {
    let f = addToFridge([], p, 1, TODAY);
    expect(f).toHaveLength(1);
    const r = consumeFromFridge(f, f[0].id, 250, p, TODAY, 'lunch');
    expect(r.fridge[0].remainingGrams).toBe(250);
    expect(r.fridge[0].opened).toBe(true);
    expect(r.entry.nutrients.kcal).toBeCloseTo(536.25, 1);
    f = consumeFromFridge(r.fridge, r.fridge[0].id, 250, p, TODAY, 'dinner').fridge;
    expect(f).toHaveLength(0);
  });
  it('нельзя съесть больше, чем осталось', () => {
    const f = addToFridge([], p, 1, TODAY, null, 100);
    const r = consumeFromFridge(f, f[0].id, 400, p, TODAY, 'lunch');
    expect(r.entry.grams).toBe(100);
    expect(r.fridge).toHaveLength(0);
  });
  it('примерный срок ставится только готовой еде и помечается как примерный; молочному — нет', () => {
    const ready = addToFridge([], p, 1, TODAY, null)[0];
    if (approxShelfDays(p) != null) { expect(ready.expiresApprox).toBe(true); expect(ready.expiresAt).toBe(addDays(TODAY, approxShelfDays(p)!)); }
    const dairy = catalogProducts().find((x) => x.role === 'dairy')!;
    const d = addToFridge([], dairy, 1, TODAY, null)[0];
    expect(d.expiresAt).toBeNull();
    expect(expiryState(d, TODAY)).toBe('unknown');
  });

  it('сроки годности: истекающие — первыми', () => {
    const items = [
      ...addToFridge([], p, 1, TODAY, null),
      ...addToFridge([], find('av-370770'), 1, TODAY, addDays(TODAY, 1)),
      ...addToFridge([], find('av-469452'), 1, TODAY, addDays(TODAY, -1)),
    ];
    expect(expiryState(items[1], TODAY)).toBe('soon');
    expect(expiryState(items[2], TODAY)).toBe('expired');
    const sorted = sortFridge(items, TODAY);
    expect(sorted[0].productId).toBe('av-370770');
    expect(sorted[sorted.length - 1].productId).toBe('av-469452');
  });
});

describe('прогресс', () => {
  const w = Array.from({ length: 29 }, (_, i) => ({ id: String(i), date: addDays(TODAY, i - 28), kg: 100 - i * 0.1 + (i % 2 ? 0.4 : -0.4) }));
  it('скользящее среднее сглаживает колебания', () => {
    const ma = movingAverage(w);
    expect(ma).toHaveLength(29);
    expect(Math.abs(ma[28].avg - (100 - 2.8 + 0.3))).toBeLessThan(0.5);
  });
  it('темп по нескольким неделям', () => {
    const pace = pacePerWeek(w, TODAY)!;
    expect(pace).toBeLessThan(-0.5);
    expect(pace).toBeGreaterThan(-0.9);
  });
  it('мало данных — темп не считается', () => {
    expect(pacePerWeek(w.slice(-3), TODAY)).toBeNull();
  });
  it('достижение цели определяется по среднему', () => {
    const s = progressSummary(testProfile({ startWeight: 100, goalWeight: 98 }), w, TODAY);
    expect(s.goalReached).toBe(true);
    expect(s.percent).toBe(100);
  });
  it('слишком быстрое снижение — совет обратиться к врачу', () => {
    const fast = Array.from({ length: 15 }, (_, i) => ({ id: String(i), date: addDays(TODAY, i - 14), kg: 100 - i * 0.4 }));
    const s = progressSummary(testProfile(), fast, TODAY);
    expect(s.notes.some((n) => n.includes('врач'))).toBe(true);
  });
  it('плато — спокойное объяснение, без сомнений в записях (1.17.2)', () => {
    const flat = Array.from({ length: 22 }, (_, i) => ({ id: String(i), date: addDays(TODAY, i - 21), kg: 95 + (i % 2) * 0.2 }));
    const s = progressSummary(testProfile(), flat, TODAY);
    expect(s.notes.some((n) => n.includes('почти не меняется'))).toBe(true);
    expect(s.notes.some((n) => /записан/.test(n))).toBe(false);
  });
});

describe('резервная копия и миграции', () => {
  it('экспорт и импорт сохраняют данные', () => {
    const d = testData({ weights: [{ id: '1', date: TODAY, kg: 99.5 }] });
    const r = parseBackup(JSON.stringify(makeBackup(d)));
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.data.weights[0].kg).toBe(99.5); expect(r.data.profile?.calorieTarget).toBe(2000); }
  });
  it('отклоняет чужие и повреждённые файлы', () => {
    expect(parseBackup('не json').ok).toBe(false);
    expect(parseBackup(JSON.stringify({ hello: 1 })).ok).toBe(false);
    const bad = makeBackup(testData({ weights: [{ id: '1', date: 'вчера', kg: 5 }] }));
    const r = parseBackup(JSON.stringify(bad));
    expect(r.ok).toBe(false);
  });
  it('мигрирует старую структуру без потери данных', () => {
    const old = { schemaVersion: 1, settings: { theme: 'dark', onboarded: true }, profile: testProfile(), diary: [], fridge: [], weights: [{ id: 'a', date: TODAY, kg: 101 }], whoop: [], prefs: { scores: { x: 2 }, favorites: [], disliked: [], hotPreference: 0 }, userProducts: [], plan: null, savedDays: [], shoppingChecked: [] };
    const m = migrate(old);
    expect(m.schemaVersion).toBe(2);
    expect(m.purchases).toEqual([]);
    expect(m.shoppingExtra).toEqual([]);
    expect(m.weights[0].kg).toBe(101);
    expect(m.prefs.scores.x).toBe(2);
    expect(m.settings.theme).toBe('dark');
  });
});

import { buildCatalogRequest } from '../domain/catalogRequest';
describe('запрос на пополнение каталога', () => {
  it('содержит пожелания, свои и частые продукты, но не личные данные', () => {
    const own = { ...find('av-279012'), id: 'user-1', name: 'Тефтели домашние', packageWeight: 300, url: null };
    const t = buildCatalogRequest({ wishes: 'Тефтели с пюре\nhttps://av.ru/i/1/', frequent: [find('av-238004')], own: [own], includeFrequent: true, includeOwn: true });
    expect(t).toContain('- Тефтели с пюре');
    expect(t).toContain('Тефтели домашние, 300 г');
    expect(t).toContain('https://av.ru/i/238004/');
    expect(t).not.toMatch(/кг|вес|цель/i);
  });
});
