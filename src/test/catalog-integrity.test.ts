// 1.19.5: целостность каталога — фасовки, вскрытые упаковки, весовой товар, кость, наличие, отмена, офлайн-данные.
import { describe, expect, it } from 'vitest';
import { catalogProducts } from '../data/catalog';
import { CATALOG_INTEGRITY, purchasable } from '../data/catalogIntegrity';
import { addToFridge, approxShelfDays, consumeFromFridge, diaryEntryFor, setRemaining } from '../domain/fridge';
import { nutrientsFor } from '../domain/nutrition';
import { notToday } from '../domain/prefs';
import type { Plan, Product } from '../domain/types';
import { transaction } from '../app/transaction';
import { logCombo } from '../app/actions';
import { analyzeCart } from '../recommend/cart';
import { generateCombos, generateVariants } from '../recommend/engine';
import { shoppingList } from '../recommend/planner';
import { find, testCtx, testData, TODAY } from './fixtures';

const salad120 = () => find('av-396524');
const salad500 = () => find('av-374216');

describe('Каталог: значения и фасовки', () => {
  it('сосиски из индейки: 119 ккал (приложение 2026-12-10), история источника сохранена', () => {
    const p = find('av-1000379');
    expect(p.per100.kcal).toBe(119);
    expect(p.verification?.nutrition?.map((r) => r.source)).toEqual(['site', 'app']);
  });
  it('необычные, но подтверждённые значения не заменены', () => {
    expect(find('av-523371').per100.kcal).toBe(472);
    expect(find('av-453610').per100.kcal).toBe(454.4);
    expect(find('av-549504').per100.kcal).toBe(348.4);
    expect(find('av-252418').per100.kcal).toBe(199.3);
    const barley = find('av-238051');
    expect(barley.per100.kcal).toBe(234.2);
    expect(barley.reliability).toBe('approximate'); // ждёт этикетку
  });
  it('салат капуста + огурец: 500 г не тронут, добавлены две фасовки по 120 г', () => {
    expect(salad500().packageWeight).toBe(500);
    expect(salad500().per100.kcal).toBe(26.9);
    for (const id of ['av-396524', 'av-581858']) {
      const p = find(id);
      expect(p.packageWeight).toBe(120);
      expect(p.per100.kcal).toBe(22.1);
      expect(p.role).toBe('veg');
    }
  });
  it('состав из приложения помечен как неполный, кроме полностью видимых списков', () => {
    expect(find('av-523371').ingredients).toMatchObject({ complete: false, source: 'app' });
    expect(find('av-374216').ingredients?.complete).toBe(true);
    // аллергенный статус от состава не меняется: обогащение аллергенов не в этой задаче
    expect(find('av-523371').allergensKnown).toBe(catalogProducts().find((p) => p.id === 'av-523371')!.allergensKnown);
  });
  it('все записи наложения ссылаются на существующие товары', () => {
    const ids = new Set(catalogProducts().map((p) => p.id));
    for (const id of Object.keys(CATALOG_INTEGRITY)) expect(ids.has(id), id).toBe(true);
  });
  it('наличие: одна неудача не делает товар снятым с продажи', () => {
    for (const id of ['av-550314', 'av-565451', 'av-455522', 'av-255327']) {
      expect(find(id).availability).toBe('unknown');
      expect(purchasable(find(id))).toBe(true);
    }
    expect(catalogProducts().some((p) => p.availability === 'discontinued')).toBe(false);
  });
});

describe('Запасы: упаковки и сроки', () => {
  it('1. купил 120 г, съел 80 г → осталось 40 г', () => {
    let fridge = addToFridge([], salad120(), 1, TODAY, '2026-03-12');
    const r = consumeFromFridge(fridge, fridge[0].id, 80, salad120(), TODAY, 'lunch');
    fridge = r.fridge;
    expect(fridge[0].remainingGrams).toBe(40);
    expect(r.entry.grams).toBe(80);
  });
  it('2. две упаковки по 120 г → 240 г дома, две отдельные упаковки', () => {
    const fridge = addToFridge([], salad120(), 2, TODAY, '2026-03-12');
    expect(fridge).toHaveLength(2);
    expect(fridge.reduce((s, f) => s + f.remainingGrams, 0)).toBe(240);
  });
  it('3. вскрыта одна из двух упаковок → срок после вскрытия только у неё и не позже исходного', () => {
    const p = salad120(); // 48 ч, после вскрытия 12 ч
    let fridge = addToFridge([], p, 2, TODAY, '2026-03-12');
    fridge = consumeFromFridge(fridge, fridge[0].id, 50, p, TODAY, 'lunch').fridge;
    const [a, b] = fridge;
    expect(a.opened).toBe(true);
    expect(a.openedAt).toBe(TODAY);
    expect(a.expiresAt).toBe(TODAY); // 12 ч → в тот же день
    expect(a.expiresOriginal).toBe('2026-03-12');
    expect(b.opened).toBe(false);
    expect(b.expiresAt).toBe('2026-03-12');
    // срок после вскрытия никогда не продлевает исходный
    let late = addToFridge([], find('av-312904'), 1, TODAY, '2026-03-11'); // 72 ч после вскрытия
    late = consumeFromFridge(late, late[0].id, 100, find('av-312904'), TODAY, 'lunch').fridge;
    expect(late[0].expiresAt).toBe('2026-03-11');
    expect(late[0].expiresOriginal).toBeUndefined();
  });
  it('срок без даты с упаковки остаётся примерным; консервы не «3 дня»', () => {
    const can = find('av-267294');
    expect(approxShelfDays(can)).toBeGreaterThan(300);
    const f = addToFridge([], can, 1, TODAY)[0];
    expect(f.expiresApprox).toBe(true);
    const f2 = addToFridge([], salad120(), 1, TODAY)[0];
    expect(f2.expiresApprox).toBe(true); // срок от даты изготовления неизвестен — «Проверь срок годности» остаётся
  });
  it('4. весовой товар: фактический вес покупки, упаковка не считается открытой', () => {
    const salmon = find('av-546843');
    expect(salmon.weightBasis).toBe('variable');
    const fridge = addToFridge([], salmon, 1, TODAY, null, 237);
    expect(fridge[0]).toMatchObject({ packageWeight: 237, remainingGrams: 237, opened: false });
  });
  it('5. товар на кости: вес брутто не выдаётся за точный съедобный вес', () => {
    const fish = find('av-238049');
    expect(fish.weightBasis).toBe('bone_in');
    const e = diaryEntryFor(fish, 325, TODAY, 'dinner');
    expect(e.approximate).toBe(true);
    expect(find('av-468652').weightBasis).toBe('bone_in');
    expect(find('av-267294').weightBasis).toBe('with_liquid');
    // можно записать фактическую съеденную часть, остаток уменьшается на неё
    const fridge = addToFridge([], fish, 1, TODAY);
    const r = consumeFromFridge(fridge, fridge[0].id, 180, fish, TODAY, 'dinner');
    expect(r.entry.grams).toBe(180);
    expect(r.fridge[0].remainingGrams).toBe(470);
  });
  it('«Изменить количество» отмечает открытие только этой упаковки', () => {
    const fridge = addToFridge([], salad120(), 2, TODAY, '2026-03-12');
    const next = setRemaining(fridge, fridge[1].id, 60, TODAY);
    expect(next[1]).toMatchObject({ opened: true, openedAt: TODAY, remainingGrams: 60 });
    expect(next[0].opened).toBe(false);
  });
});

describe('Корзина и покупки', () => {
  it('6. замена 500 г на 120 г: КБЖУ, цена и число упаковок пересчитываются', () => {
    const ctx = testCtx();
    const a500 = analyzeCart(ctx, [{ key: 'a', productId: 'av-374216', grams: 500 }], 'meal', 'lunch');
    const a120 = analyzeCart(ctx, [{ key: 'a', productId: 'av-396524', grams: 120 }], 'meal', 'lunch');
    expect(Math.round(a500.totals.kcal)).toBe(Math.round(26.9 * 5));
    expect(Math.round(a120.totals.kcal)).toBe(Math.round(22.1 * 1.2));
    const plan = (id: string): Plan => ({ createdAt: TODAY, days: [{ date: TODAY, meals: [{ meal: 'lunch', items: [{ productId: id, grams: 240 }] }] }] });
    const l500 = shoppingList(catalogProducts(), plan('av-374216'), [], TODAY)[0];
    const l120 = shoppingList(catalogProducts(), plan('av-396524'), [], TODAY)[0];
    expect(l500).toMatchObject({ packs: 1, price: 398 });
    expect(l120).toMatchObject({ packs: 2, price: 229 });
  });
  it('8. снятое с продажи не предлагается купить, но дневник и запасы остаются', () => {
    const base = catalogProducts();
    const gone = { ...find('av-396524'), availability: 'discontinued' as const };
    const products: Product[] = base.map((p) => (p.id === gone.id ? gone : p));
    const d = testData();
    const entry = diaryEntryFor(gone, 120, '2026-03-09', 'lunch');
    const fridgeItem = addToFridge([], gone, 1, '2026-03-09', '2026-03-11');
    const ctx = { ...testCtx({ ...d, diary: [entry] }), products };
    // в подборе для покупки его нет
    const shown = generateCombos(ctx, { situation: 'lunch', meal: 'lunch', templates: [['main', 'veg']], limit: 400 });
    expect(shown.some((c) => c.items.some((i) => i.productId === gone.id))).toBe(false);
    // в списке покупок по плану — нет
    expect(shoppingList(products, { createdAt: TODAY, days: [{ date: TODAY, meals: [{ meal: 'lunch', items: [{ productId: gone.id, grams: 120 }] }] }] }, [], TODAY)).toHaveLength(0);
    // но если он есть дома — его можно съесть и он участвует в подборе «из дома»
    const home = generateCombos({ ...ctx, fridge: fridgeItem }, { situation: 'lunch', meal: 'lunch', templates: [['main', 'veg']], limit: 2000, mustInclude: [gone.id] });
    expect(home.length).toBeGreaterThan(0);
    expect(ctx.diary).toHaveLength(1);
    expect(ctx.diary[0].productId).toBe(gone.id);
  });
  it('9. временное отсутствие не превращается в постоянное исключение предпочтений', () => {
    const d = testData();
    const prefs = notToday(d.prefs, 'av-396524', TODAY);
    expect(prefs.disliked).not.toContain('av-396524');
    const tmp = { ...find('av-396524'), availability: 'temporarily_unavailable' as const };
    expect(purchasable(tmp)).toBe(false);
    expect(purchasable({ ...tmp, availability: 'active' })).toBe(true);
  });
});

describe('Отмена и история', () => {
  it('7. отмена возвращает точное количество, состояние упаковки и срок', () => {
    const p = salad120();
    const d0 = testData({ fridge: addToFridge([], p, 2, TODAY, '2026-03-12') });
    const d1 = logCombo(d0, [{ productId: p.id, grams: 50 }], 'lunch', (id) => (id === p.id ? p : undefined), TODAY);
    const opened = d1.fridge.find((f) => f.opened)!;
    expect(opened.expiresAt).toBe(TODAY);
    const tx = transaction(d0, d1, 'tx1');
    const back = tx.undo(tx.next);
    expect(back.fridge).toEqual(d0.fridge);
    expect(back.diary).toEqual(d0.diary);
  });
  it('10. обновление каталога не меняет записанные ранее значения', () => {
    const old = { ...find('av-1000379'), per100: { ...find('av-1000379').per100, kcal: 130 } };
    const entry = diaryEntryFor(old, 100, '2026-03-01', 'lunch');
    expect(entry.nutrients.kcal).toBe(130);
    // текущий каталог даёт 119, а запись хранит снимок
    expect(nutrientsFor(find('av-1000379'), 100).kcal).toBe(119);
    expect(entry.nutrients.kcal).toBe(130);
  });
});

describe('Подбор: энергоплотные блюда и состав', () => {
  it('карбонад 454 ккал/100 г не предлагается целой упаковкой 250 г (1136 ккал) без сильного голода', () => {
    const ctx = testCtx(testData(), 13);
    for (let k = 0; k < 3; k++) {
      const { variants } = generateVariants({ ...ctx, today: `2026-03-1${k}` }, { situation: 'lunch' });
      for (const v of variants) for (const i of v.items) if (i.productId === 'av-453610') expect(i.grams).toBeLessThan(250);
    }
  });
  it('студень: белок показывается полностью, в оценке желатин не равен полноценному белку', () => {
    const p = find('av-252265');
    expect(p.gelatinProtein).toBe(true);
    expect(nutrientsFor(p, 100).protein).toBeCloseTo(19.2, 1);
  });
});
