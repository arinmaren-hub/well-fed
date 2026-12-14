// 1.42.1: «Салат из огурца и капусты 120гр упаковка» — самая частая еда. Раньше «120гр упаковка» читалось как 120 упаковок (14,4 кг),
// а «салат огурец капуста» без предлогов распадался на салат айсберг, огурец и капусту.
import { describe, expect, it } from 'vitest';
import { catalogProducts } from '../data/catalog';
import { referenceProducts } from '../data/reference';
import { cafeProducts } from '../data/cafeProducts';
import { parsePart } from '../domain/quickParse';
import { resolveText, itemGrams, suggest } from '../domain/quickResolve';

const ctx = () => ({ products: [...catalogProducts(), ...cafeProducts()], reference: referenceProducts(), data: { fridge: [], diary: [] } });
const SALAD = /^Салат из капусты с огурцом, (.*)?120 г$/;

describe('салат из огурца и капусты, 120 г', () => {
  it.each([
    ['Салат из огурца и капусты 120гр упаковка', 120],
    ['салат из огурца и капусты 120 г', 120],
    ['упаковка салата из огурца и капусты 120 г', 120],
    ['салат из огурца и капусты', 120],
    ['салат из огурцов и капусты', 120],
    ['салат с капустой и огурцом', 120],
    ['салат огурец капуста', 120],
    ['салат капуста огурец', 120],
    ['2 упаковки салата из огурца и капусты', 240],
    ['половина упаковки салата из капусты с огурцом', 60],
  ])('%s → одна строка, %i г', (text, grams) => {
    const r = resolveText(text, ctx());
    expect(r).toHaveLength(1);
    expect(r[0].product?.name).toMatch(SALAD);
    expect(itemGrams(r[0])).toBe(grams);
  });

  it('вес рядом со словом «упаковка» — это вес, а не число упаковок', () => {
    for (const t of ['творог 200гр упаковка', 'творог упаковка 200 г', 'кефир 500 мл бутылка']) {
      const p = parsePart(t);
      expect(p.packShare, t).toBeUndefined();
      expect(p.unit, t).toMatch(/^(g|ml)$/);
    }
    expect(parsePart('2 упаковки творога').packShare).toBe(2);
    expect(parsePart('полпачки творога').packShare).toBe(0.5);
  });

  it('подсказка под полем показывает салат и для фразы с «и»', () => {
    for (const t of ['салат из огурца и капусты', 'салат огурец капуста', 'салат огур']) {
      expect(suggest(t, ctx())?.products[0]?.name, t).toMatch(SALAD);
    }
  });

  it('просто «огурцы помидоры» всё ещё две строки', () => {
    expect(resolveText('огурцы помидоры', ctx()).length).toBe(2);
  });
});
