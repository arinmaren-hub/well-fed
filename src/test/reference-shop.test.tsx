// Общий справочник в «Магазине» (1.23.0): «Хурма» — запасной вариант «Из общего справочника», две хурмы в корзину,
// «Куплено, в холодильник» → запас дома. Без цены, упаковки, бренда и наличия; в подбор и списки отделов не попадает.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { buyNatural } from '../app/actions';
import { referenceProduct, referenceProducts, setReferenceFoods } from '../data/reference';
import data from '../data/reference/foods.json';
import { householdUnits } from '../domain/householdUnits';
import { produceModel } from '../domain/naturalUnits';
import { searchProducts } from '../domain/search';
import { Shop } from '../screens/Shop';
import { generateCombos } from '../recommend/engine';
import { testCtx, testData } from './fixtures';
import type { AppData, ReferenceDataset, ReferenceFood } from '../domain/types';

const SRC = { dataset: 'USDA FDC SR Legacy', version: '2018-04' };
const PERSIMMON: ReferenceFood = {
  id: 'ref-persimmon-raw', name: 'Хурма', synonyms: ['королёк', 'шарон'], group: 'fruit', state: 'raw',
  per100: { kcal: 70, protein: 0.58, fat: 0.19, carbs: 15, fiber: 3.6 }, edibleShare: 0.93,
  units: [{ id: 'piece', forms: ['хурма', 'хурмы', 'хурм'], grams: 168, source: 'USDA 169941: 1 fruit', default: true }],
  source: { ...SRC, recordId: '169941', name: 'Persimmons, japanese, raw' }, uncertainty: 'low',
};
const HONEY: ReferenceFood = {
  id: 'ref-honey', name: 'Мёд', synonyms: ['мед'], group: 'sweetener', state: 'ready',
  per100: { kcal: 304, protein: 0.3, fat: 0, carbs: 82.2, fiber: 0.2 },
  units: [{ id: 'tsp', forms: ['ч. л.', 'ч. л.', 'ч. л.'], grams: 7, source: 'USDA 169640', default: true }, { id: 'tbsp', forms: ['ст. л.', 'ст. л.', 'ст. л.'], grams: 21, source: 'USDA 169640' }],
  source: { ...SRC, recordId: '169640', name: 'Honey' }, uncertainty: 'low',
};
const DILL: ReferenceFood = {
  id: 'ref-dill-fresh', name: 'Укроп', synonyms: ['укропчик'], group: 'herb', state: 'fresh',
  per100: { kcal: 43, protein: 3.5, fat: 1.1, carbs: 4.9, fiber: null },
  units: [{ id: 'sprig', forms: ['веточка', 'веточки', 'веточек'], grams: 0.2, source: 'USDA 172233', default: true }, { id: 'bunch', forms: ['пучок', 'пучка', 'пучков'], grams: 30, source: 'оценка' }],
  source: { ...SRC, recordId: '172233', name: 'Dill weed, fresh' }, uncertainty: 'low',
};

let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
const mountShop = (d: AppData) => render(<StoreProvider initial={d}><Probe /><Shop go={() => undefined} /></StoreProvider>);

beforeAll(() => setReferenceFoods([PERSIMMON, HONEY, DILL]));
afterAll(() => { const ds = data as unknown as ReferenceDataset; setReferenceFoods(ds.foods, ds.datasetVersion); });
afterEach(() => { cleanup(); sessionStorage.clear(); });

describe('Продукт общего справочника', () => {
  it('без магазинных полей: цены, бренда, артикула; источник и запись указаны', () => {
    const p = referenceProduct(PERSIMMON, '2026-12-10.1');
    expect(p.store).toBe('reference');
    expect(p.price).toBeNull();
    expect(p.brand).toBeNull();
    expect(p.url).toBeNull();
    expect(p.availability).toBeUndefined();
    expect(p.source).toContain('169941');
    expect(p.reliability).toBe('approximate');
  });
  it('хурма считается штуками россыпью, мёд — ложками, укроп — веточками и пучком', () => {
    const [persimmon, honey, dill] = referenceProducts();
    const m = produceModel(persimmon)!;
    expect(m.kind).toBe('piece');
    expect(m.loose).toBe(true);
    expect(m.forms[0]).toBe('хурма');
    expect(produceModel(honey)).toBeNull();
    expect(householdUnits(honey).map((u) => u.id)).toEqual(['tsp', 'tbsp', 'tsp_heaped', 'tbsp_heaped']);
    expect(householdUnits(dill).map((u) => u.id)).toEqual(['sprig', 'bunch']);
    // Неизвестная клетчатка — не ноль
    expect(dill.per100.fiber).toBeNull();
  });
  it('поиск по синонимам и падежам', () => {
    expect(searchProducts(referenceProducts(), 'королёк')[0]?.id).toBe('ref-persimmon-raw');
    expect(searchProducts(referenceProducts(), 'мед')[0]?.id).toBe('ref-honey');
    expect(searchProducts(referenceProducts(), 'хурмы')[0]?.id).toBe('ref-persimmon-raw');
  });
  it('не попадает в подбор', () => {
    const ctx = testCtx();
    const ids = generateCombos(ctx, { situation: 'snack', meal: 'snack', limit: 40 }).flatMap((c) => c.items.map((i) => i.productId));
    expect(ids.some((id) => id.startsWith('ref-'))).toBe(false);
  });
  it('мёд покупается примерным весом, без выдуманной упаковки', () => {
    const honey = referenceProducts()[1];
    const d = buyNatural(testData(), honey, 250, 1);
    const f = d.fridge.find((x) => x.productId === 'ref-honey')!;
    expect(f.remainingGrams).toBe(250);
    expect(f.opened).toBe(false);
  });
});

describe('«Хурма» в магазине', () => {
  it('запасной вариант «Из общего справочника» → 2 хурмы в корзину → куплено → дома', () => {
    mountShop(testData());
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Хурма' } });
    const box = screen.getByTestId('reference-fallback');
    expect(box.textContent).toContain('Из общего справочника');
    expect(box.textContent).toContain('без цены и наличия');
    expect(box.textContent).not.toMatch(/₽/);
    fireEvent.click(within(box).getByRole('button', { name: /Добавить Хурма в корзину/ }));
    expect(store.data.cart).toHaveLength(1);
    fireEvent.click(screen.getByTestId('basket-button'));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Больше' }));
    const line = within(dialog).getByText('Хурма').closest('.product')!;
    expect(line.textContent).toContain('2 хурмы');
    expect(line.textContent).not.toMatch(/упаков|уп\.|₽/);
    expect(within(dialog).getByTestId('basket-summary').textContent).toBe('1 товар');
    fireEvent.click(within(dialog).getByTestId('basket-bought'));
    const home = store.data.fridge.filter((f) => f.productId === 'ref-persimmon-raw');
    expect(home.reduce((s, f) => s + f.remainingGrams, 0)).toBe(336);
    expect(store.data.diary).toHaveLength(0);
    expect(store.data.cart ?? []).toHaveLength(0);
  });
  it('в отделах и без поиска справочника нет', () => {
    mountShop(testData());
    expect(screen.queryByTestId('reference-fallback')).toBeNull();
    expect(document.body.textContent).not.toContain('Хурма');
  });
});
