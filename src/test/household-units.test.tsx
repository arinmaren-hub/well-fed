// Бытовые меры: у каждого вида продукта свои (не «ложка на всё»), готовые блюда с соусом — не соус.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StoreProvider } from '../app/store';
import { catalogProducts } from '../data/catalog';
import { householdGrams, householdLabel, householdUnits, sizeVariants } from '../domain/householdUnits';
import type { Product } from '../domain/types';
import { ProductSheet } from '../ui/ProductSheet';
import { testData } from './fixtures';

afterEach(cleanup);
const all = catalogProducts();
const P = (name: string, category: string, extra: Partial<Product> = {}) => ({ ...all[0], id: 'x', name, category, venue: undefined, ...extra } as Product);
const ids = (p: Product) => householdUnits(p).map((u) => u.id);

describe('Меры по виду продукта', () => {
  it('мёд — чайная 7 г и столовая 21 г; масло растительное — 4,5 и 13,5 г', () => {
    const honey = householdUnits(P('Мёд цветочный, 250 г', 'Бакалея'));
    expect(honey.map((u) => [u.id, u.grams])).toEqual([['tsp', 7], ['tbsp', 21]]);
    const oil = householdUnits(P('Масло оливковое Extra Virgin, 500 мл', 'Бакалея'));
    expect(oil.find((u) => u.id === 'tbsp')!.grams).toBe(13.5);
  });
  it('сливочное масло — слой тонкий/обычный/щедрый', () => {
    const b = householdUnits(P('Масло сливочное 82,5%, 180 г', 'Молочные продукты'));
    expect(sizeVariants(b, 'layer').map((u) => u.sizeLabel)).toEqual(['Тонкий', 'Обычный', 'Щедрый']);
    expect(sizeVariants(b, 'layer').map((u) => u.grams)).toEqual([5, 8, 12]);
  });
  it('хлеб целый — ломтик тонкий/обычный/толстый; в нарезке — просто ломтик', () => {
    const whole = householdUnits(P('Хлеб «Спельтовый», 200 г', 'Хлеб'));
    expect(sizeVariants(whole, 'slice').map((u) => u.sizeLabel)).toEqual(['Тонкий', 'Обычный', 'Толстый']);
    expect(ids(P('Хлеб «Бородино» в нарезке, 400 г', 'Хлеб'))).toEqual(['slice']);
    expect(householdLabel(whole.find((u) => u.id === 'slice_thick')!, 2)).toBe('2 толстых ломтика');
  });
  it('орехи — половина горсти, горсть и штуки по виду; семечки — ложка без горки и с горкой', () => {
    const w = householdUnits(all.find((p) => p.id === 'av-021096')!); // Орехи грецкие
    expect(w.map((u) => u.id)).toEqual(['half_handful', 'handful', 'few', 'nut']);
    expect(householdLabel(w[0], 1)).toBe('половина горсти');
    const seeds = householdUnits(all.find((p) => p.id === 'av-360383')!);
    expect(sizeVariants(seeds, 'tbsp').map((u) => u.grams)).toEqual([9, 14]);
  });
  it('у разных продуктов разный вес ложки', () => {
    const tbsp = (name: string, cat: string) => householdUnits(P(name, cat)).find((u) => u.id === 'tbsp')!.grams;
    expect(new Set([tbsp('Мёд', 'Бакалея'), tbsp('Кетчуп', 'Бакалея'), tbsp('Майонез', 'Бакалея'), tbsp('Масло подсолнечное', 'Бакалея')]).size).toBe(4);
  });
  it('готовые блюда «в соусе», чипсы «со сметаной» и каши — без ложек', () => {
    for (const p of all.filter((x) => /соус|сметан|каша/i.test(x.name) && !['Бакалея'].includes(x.category))) {
      if (/^(соус|сметана|хумус|паштет)/i.test(p.name)) continue; // это и есть соус или паста
      expect([p.name, ids(p)]).toEqual([p.name, []]);
    }
  });
  it('нарезка сыра — ломтики; свежие фрукты здесь не считаются', () => {
    expect(ids(all.find((p) => p.category === 'Сыры' && /нарезка/.test(p.name))!)).toEqual(['slice']);
    expect(ids(all.find((p) => /мандарин/i.test(p.name))!)).toEqual([]);
    expect(householdGrams({ id: 'tsp', forms: ['a', 'b', 'c'], grams: 7 }, 1.5)).toBe(11);
  });
});

describe('Карточка товара: мерами вместо доли упаковки', () => {
  it('хлеб: ломтик, толщина переключается, вес меняется; «Долей упаковки» возвращает доли', () => {
    const bread = all.find((p) => p.category === 'Хлеб' && /Спельтов/.test(p.name))!;
    render(<StoreProvider initial={testData()}><ProductSheet p={bread} mode="eat" onClose={() => undefined} /></StoreProvider>);
    const box = screen.getByTestId('household');
    expect(box.textContent).toContain('1 ломтик');
    expect(screen.getByText(/≈ 30 г ·/)).toBeTruthy();
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    fireEvent.click(within(screen.getByTestId('portion-visual')).getByRole('radio', { name: /Толстый/ }));
    expect(screen.getByText(/≈ 45 г ·/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Больше' }));
    expect(box.textContent).toContain('1,5 толстых ломтика');
    fireEvent.click(screen.getByRole('button', { name: 'Долей упаковки' }));
    expect(screen.queryByTestId('household')).toBeNull();
    expect(screen.getByRole('group', { name: 'Порция' })).toBeTruthy();
  });
});
