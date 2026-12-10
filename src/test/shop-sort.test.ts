import { describe, expect, it } from 'vitest';
import azbuka from '../data/stores/azbuka.json';
import { sortByName, sortKey } from '../domain/sort';
import { searchProducts } from '../domain/search';
import type { Product } from '../domain/types';

const P = (name: string, brand?: string) => ({ name, brand });

describe('Алфавитная сортировка в «Магазине»', () => {
  it('А–Я по-русски, без учёта регистра, Ё рядом с Е', () => {
    const r = sortByName([P('яблоко'), P('Борщ'), P('ёжики'), P('арбуз'), P('Ежевика'), P('Жюльен')]).map((p) => p.name);
    expect(r).toEqual(['арбуз', 'Борщ', 'Ежевика', 'ёжики', 'Жюльен', 'яблоко']);
  });

  it('игнорирует ведущие кавычки и знаки', () => {
    expect(sortByName([P('«Цезарь» салат'), P('Борщ'), P('"Оливье"')]).map(sortKey)).toEqual(['Борщ', 'Оливье', 'Цезарь салат']);
  });

  it('сортирует по названию, а не по бренду или весу', () => {
    const r = sortByName([P('Йогурт греческий, 140 г', 'Аааа'), P('Варенье, 300 г', 'Яяя'), P('Сыр, 50 г')]).map((p) => p.name);
    expect(r).toEqual(['Варенье, 300 г', 'Йогурт греческий, 140 г', 'Сыр, 50 г']);
  });

  it('не меняет исходный массив и работает на всём каталоге', () => {
    const all = (azbuka as unknown as { products: Product[] }).products;
    const copy = [...all];
    const sorted = sortByName(all);
    expect(all).toEqual(copy);
    expect(sorted).toHaveLength(all.length);
    const c = new Intl.Collator('ru', { sensitivity: 'base', numeric: true });
    for (let i = 1; i < sorted.length; i++) expect(c.compare(sortKey(sorted[i - 1]), sortKey(sorted[i]))).toBeLessThanOrEqual(0);
  });

  it('поиск сохраняет релевантность (сортировка к нему не применяется)', () => {
    const all = (azbuka as unknown as { products: Product[] }).products;
    const found = searchProducts(all, 'суп');
    expect(found.length).toBeGreaterThan(1);
  });
});
