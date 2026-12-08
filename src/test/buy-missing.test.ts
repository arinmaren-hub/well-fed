import { describe, expect, it } from 'vitest';
import { addMissingToCart, planCartScenario } from '../recommend/cart';

describe('«Купить недостающее» из рациона', () => {
  let n = 0;
  const key = () => `k${++n}`;
  const w = () => 200;

  it('кладёт в корзину недостающие упаковки', () => {
    const r = addMissingToCart([], [{ productId: 'a', packs: 2 }, { productId: 'b', packs: 0 }], w, key);
    expect(r.added).toBe(1);
    expect(r.lines).toEqual([{ key: 'k1', productId: 'a', packs: 2, grams: 400 }]);
  });

  it('повторное нажатие не удваивает корзину', () => {
    const first = addMissingToCart([], [{ productId: 'a', packs: 2 }], w, key).lines;
    const again = addMissingToCart(first, [{ productId: 'a', packs: 2 }], w, key);
    expect(again.added).toBe(0);
    expect(again.lines).toEqual(first);
  });

  it('доводит число упаковок до нужного, не трогая остальное', () => {
    const r = addMissingToCart([{ key: 'x', productId: 'a', packs: 1, grams: 200 }, { key: 'y', productId: 'c', packs: 1, grams: 100 }], [{ productId: 'a', packs: 3 }], w, key);
    expect(r.lines).toEqual([{ key: 'x', productId: 'a', packs: 3, grams: 600 }, { key: 'y', productId: 'c', packs: 1, grams: 100 }]);
  });

  it('сценарий корзины зависит от рациона', () => {
    expect(planCartScenario([{ date: '2026-12-08' }], '2026-12-08')).toBe('day');
    expect(planCartScenario([{ date: '2026-12-09' }], '2026-12-08')).toBe('tomorrow');
    expect(planCartScenario([{ date: '2026-12-08' }, { date: '2026-12-09' }], '2026-12-08')).toBe('days');
  });
});
