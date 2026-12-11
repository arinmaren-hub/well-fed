// Плитка «Обычные продукты» в «Магазине» (Арина, 2026-12-11): вход в общий справочник рядом с отделами.
// Внутри — разделы, А–Я и поиск только по справочнику; товары магазина не смешиваются; цен и брендов нет.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StoreProvider } from '../app/store';
import { setReferenceFoods } from '../data/reference';
import data from '../data/reference/foods.json';
import { Shop } from '../screens/Shop';
import { testData } from './fixtures';
import type { ReferenceDataset, ReferenceFood } from '../domain/types';

const SRC = { dataset: 'USDA FDC SR Legacy', version: '2018-04' };
const food = (id: string, name: string, group: ReferenceFood['group'], synonyms: string[] = []): ReferenceFood => ({
  id, name, synonyms, group, state: 'fresh', per100: { kcal: 50, protein: 1, fat: 0.5, carbs: 10, fiber: null },
  units: [{ id: 'portion', forms: ['порция', 'порции', 'порций'], grams: 100, source: 'test', default: true }],
  source: { ...SRC, recordId: '1', name }, uncertainty: 'low',
});
const FOODS = [food('ref-dill', 'Укроп', 'herb'), food('ref-apple', 'Яблоко', 'fruit'), food('ref-apricot', 'Абрикос', 'fruit'), food('ref-buckwheat', 'Гречка', 'grain', ['греча'])];

beforeAll(() => setReferenceFoods(FOODS));
afterAll(() => { const ds = data as unknown as ReferenceDataset; setReferenceFoods(ds.foods, ds.datasetVersion); });
afterEach(() => { cleanup(); sessionStorage.clear(); });

const mount = () => render(<StoreProvider initial={testData()}><Shop go={() => undefined} /></StoreProvider>);
const names = () => [...document.querySelectorAll('.product .name')].map((x) => x.textContent);

describe('Плитка «Обычные продукты»', () => {
  it('есть среди отделов, с подписью и локальной картинкой', () => {
    mount();
    const tile = screen.getByTestId('reference-tile');
    expect(tile.textContent).toContain('Обычные продукты');
    expect(tile.textContent).toContain('Без привязки к магазину');
    const src = tile.querySelector('img')!.getAttribute('src') ?? '';
    expect(src).not.toMatch(/^https?:/);
  });
  it('открывает только справочник: А–Я, разделы, поиск по синонимам', () => {
    mount();
    fireEvent.click(screen.getByTestId('reference-tile'));
    expect(screen.getByTestId('reference-note').textContent).toMatch(/без цен/);
    expect(names()).toEqual(['Абрикос', 'Гречка', 'Укроп', 'Яблоко']);
    fireEvent.click(screen.getByRole('button', { name: 'Фрукты и ягоды' }));
    expect(names()).toEqual(['Абрикос', 'Яблоко']);
    fireEvent.click(screen.getByRole('button', { name: 'Фрукты и ягоды' }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'греча' } });
    expect(names()).toEqual(['Гречка']);
    expect(screen.queryByText(/₽/)).toBeNull();
  });
  it('«+» кладёт продукт справочника в обычную корзину', () => {
    mount();
    fireEvent.click(screen.getByTestId('reference-tile'));
    fireEvent.click(screen.getByRole('button', { name: 'Добавить Укроп в корзину' }));
    expect(screen.getByTestId('basket-button').textContent).toContain('1 товар');
    fireEvent.click(screen.getByRole('button', { name: 'Назад к отделам' }));
    expect(within(document.body).getByTestId('reference-tile')).toBeTruthy();
  });
});
