// 1.25.1: общее слово → обычный продукт из справочника, а не готовое блюдо и не случайный SKU;
// своё (место, марка, прошлый выбор) — в приоритете; порция и «ломтиков в упаковке» запоминаются.
import { describe, expect, it } from 'vitest';
import { catalogProducts } from '../data/catalog';
import { referenceProducts } from '../data/reference';
import { amountOpts, headOf, itemGrams, itemOpt, needsPackCount, resolveText, type ResolveCtx } from '../domain/quickResolve';
import type { AppData } from '../domain/types';

const ctx = (d: Partial<AppData> = {}): ResolveCtx => ({
  products: catalogProducts(), reference: referenceProducts(),
  data: { fridge: d.fridge ?? [], diary: d.diary ?? [], quickMap: d.quickMap, portionPrefs: d.portionPrefs, packCounts: d.packCounts },
});
const one = (t: string, d: Partial<AppData> = {}) => resolveText(t, ctx(d));
const COMPOSITE = /завтрак|салат|сэндвич|бутерброд|пицц|запеканк|сырник|с сыром|с хлебом/i;

describe('Общие слова не превращаются в блюда и случайные товары', () => {
  it('«Хлеб, сыр» → обычный хлеб и сыр из справочника, с коротким «Какой?»', () => {
    const r = one('Хлеб, сыр');
    expect(r).toHaveLength(2);
    for (const i of r) {
      expect(i.product?.store).toBe('reference');
      expect(i.product?.name).not.toMatch(COMPOSITE);
      expect(i.choose?.length ?? 0).toBeGreaterThan(1);
    }
    expect(r[0].product?.name).toMatch(/^Хлеб/);
    expect(r[1].product?.name).toMatch(/^Сыр/);
  });
  it('голова названия: «сыр» не находит «сырой», «сырники», «… с сыром»', () => {
    expect(headOf('Английский завтрак с адыгейским сыром')).toEqual(['английский', 'завтрак']);
    const r = one('сыр');
    expect(r[0].product?.name).not.toMatch(/сыро[йе]|сырник|с сыр/i);
  });
  it('названный хлеб и названный магазин уважаются', () => {
    expect(one('Бородинский хлеб')[0].product?.name).toMatch(/Бородин/);
    const g = one('Азбука гречка вся упаковка');
    expect(g[0].product?.store).toBe('azbuka');
    expect(itemOpt(g[0]).id).toBe('pack');
  });
  it('«Хлеб с маслом и помидором» → хлеб, сливочное масло слоем, помидор', () => {
    const r = one('Хлеб с маслом и помидором');
    expect(r.map((i) => i.product?.name ?? '')).toEqual([expect.stringMatching(/^Хлеб/), expect.stringMatching(/Сливочное масло/), expect.stringMatching(/[Пп]омидор/)]);
    expect(itemOpt(r[1]).id).toMatch(/layer/);
  });
  it('«Хурма две штуки» — свежая, не сушёная', () => {
    const r = one('Хурма две штуки');
    expect(r[0].product?.name).not.toMatch(/сушён|вялен/i);
    expect(r[0].count).toBe(2);
  });
  it('«Два ломтика лёгкого сыра» — сыр ломтиками, с пометкой «проверь»', () => {
    const r = one('Два ломтика лёгкого сыра');
    expect(r[0].product?.name).toMatch(/^Сыр/);
    expect(r[0].count).toBe(2);
    expect(itemOpt(r[0]).forms[0]).toMatch(/ломтик/);
    expect(r[0].approx).toBe(true);
  });
  it('бутерброд из шести продуктов — шесть строк', () => {
    const r = one('Два ломтика бородинского, масло, сыр, огурец, помидор, салат');
    expect(r).toHaveLength(6);
    expect(r.every((i) => i.product)).toBe(true);
  });
});

describe('Личная память', () => {
  it('прошлый выбор для «хлеб» побеждает и не спрашивает снова', () => {
    const borodino = catalogProducts().find((p) => /Бородино/.test(p.name))!;
    const r = one('хлеб', { quickMap: { 'хлеб': borodino.id } });
    expect(r[0].product?.id).toBe(borodino.id);
    expect(r[0].choose).toBeUndefined();
  });
  it('запомненная порция подставляется, когда количество не сказано', () => {
    const first = one('хлеб')[0];
    const thick = amountOpts(first.product!).find((o) => o.id === 'slice_thick');
    expect(thick).toBeTruthy();
    const r = one('хлеб', { portionPrefs: { [first.product!.id]: { optId: 'slice_thick', count: 2 } } });
    expect(itemOpt(r[0]).id).toBe('slice_thick');
    expect(r[0].count).toBe(2);
  });
  it('нарезка: спрашиваем «сколько ломтиков в упаковке» один раз, потом считаем ломтиками', () => {
    const sliced = catalogProducts().find((p) => /нарезк/i.test(p.name) && p.packageWeight)!;
    expect(sliced).toBeTruthy();
    expect(needsPackCount(sliced, { data: { fridge: [], diary: [] } })).toBe(true);
    const c = { data: { fridge: [], diary: [], packCounts: { [sliced.id]: 10 } } };
    expect(needsPackCount(sliced, c)).toBe(false);
    const slice = amountOpts(sliced, c).find((o) => o.id === 'slice')!;
    expect(slice.grams).toBeCloseTo(sliced.packageWeight! / 10, 0);
  });
  it('фрукт: маленький / средний / крупный', () => {
    const r = one('яблоко');
    const ids = amountOpts(r[0].product!).map((o) => o.sizeLabel).filter(Boolean);
    expect(ids).toEqual(expect.arrayContaining(['Маленький', 'Средний', 'Крупный']));
    expect(itemGrams(r[0])).toBeGreaterThan(80);
  });
});
