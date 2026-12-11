// 1.27.0: «Всегда дома» — в «Холодильнике» под поиском и в «Память»; статусы, корзина без повторов, покупка → «Есть».
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { buyNatural } from '../app/actions';
import { catalogProducts } from '../data/catalog';
import { referenceProducts } from '../data/reference';
import { addToFridge } from '../domain/fridge';
import { migrate } from '../domain/data';
import { addToPantry, removeFromPantry, setPantryStatus } from '../domain/pantry';
import { Fridge } from '../screens/Fridge';
import { Settings } from '../screens/Settings';
import { testData } from './fixtures';
import type { Product } from '../domain/types';

afterEach(() => { cleanup(); sessionStorage.clear(); });
let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }

const honey = referenceProducts().find((p) => p.id === 'ref-honey')!;
const butter = catalogProducts().find((p) => p.id === 'av-521137')!; // Teos греческий — товар магазина
const all = [...catalogProducts(), ...referenceProducts()];
const find = (id: string): Product | undefined => all.find((p) => p.id === id);

describe('«Всегда дома»: правила', () => {
  it('изначально пусто; без повторов; разные каталоги', () => {
    let d = testData();
    expect(d.pantry ?? []).toEqual([]);
    d = addToPantry(addToPantry(addToPantry(d, honey.id), butter.id), honey.id);
    expect(d.pantry!.map((x) => [x.productId, x.status])).toEqual([[honey.id, 'unknown'], [butter.id, 'unknown']]);
  });
  it('«На исходе» и «Закончилось» кладут в корзину один раз; покупка возвращает «Есть»', () => {
    let d = addToPantry(testData(), honey.id);
    d = setPantryStatus(d, honey.id, 'low', find);
    d = setPantryStatus(d, honey.id, 'out', find);
    expect(d.cart!.filter((l) => l.productId === honey.id)).toHaveLength(1);
    d = buyNatural(d, honey, 100, 1);
    expect(d.pantry![0].status).toBe('have');
  });
  it('только что добавленное — «не отмечено», а не «есть»; покупка → «Есть»', () => {
    let d = addToPantry(testData(), honey.id);
    expect(d.pantry![0].status).toBe('unknown');
    d = buyNatural(d, honey, 100, 1);
    expect(d.pantry![0].status).toBe('have');
  });
  it('уже лежащее в корзине не дублируется', () => {
    let d = addToPantry(testData({ cart: [{ key: 'k', productId: butter.id, packs: 2, grams: 360 }] }), butter.id);
    d = setPantryStatus(d, butter.id, 'out', find);
    expect(d.cart).toEqual([{ key: 'k', productId: butter.id, packs: 2, grams: 360 }]);
  });
  it('убрать из «Всегда дома» — холодильник не меняется', () => {
    let d = addToPantry(testData({ fridge: addToFridge([], butter, 1, '2026-12-10') }), butter.id);
    const fridge = d.fridge;
    d = removeFromPantry(d, butter.id);
    expect(d.pantry).toEqual([]);
    expect(d.fridge).toBe(fridge);
  });
  it('migrate чистит мусор и повторы', () => {
    const m = migrate({ ...testData(), pantry: [{ productId: 'a', status: 'low', addedAt: 'x' }, { productId: 'a', status: 'have' }, { productId: 5 }, { productId: 'c', status: 7 }, { productId: 'b', status: 'later' }] });
    // 1.27.2: незнакомый статус-строка — возможно, из более новой версии: сохраняем (1.27.0 так теряла «не отмечено» из 1.27.1)
    expect(m.pantry).toEqual([{ productId: 'a', status: 'low', addedAt: 'x' }, { productId: 'b', status: 'later', addedAt: '' }]);
  });
});

describe('«Закончилось» — не дома для подсказок', () => {
  it('остаток в холодильнике не попадает в ctx().fridge', () => {
    const d = setPantryStatus(addToPantry(testData({ fridge: addToFridge([], butter, 1, '2026-12-10') }), butter.id), butter.id, 'out', find);
    render(<StoreProvider initial={d}><Probe /></StoreProvider>);
    expect(store.ctx().fridge).toHaveLength(0);
    expect(store.data.fridge).toHaveLength(1);
  });
});

describe('«Всегда дома» на экране', () => {
  it('пустой холодильник: блок виден, сворачивается, добавить из справочника и магазина, статус → корзина', () => {
    render(<StoreProvider initial={testData()}><Probe /><Fridge goShop={() => undefined} /></StoreProvider>);
    const box = screen.getByTestId('pantry');
    expect(box.textContent).toContain('Всегда дома');
    expect(box.textContent).toContain('Пока пусто');
    fireEvent.click(within(box).getByRole('button', { name: /Всегда дома/ }));
    expect(screen.queryByTestId('pantry-list')).toBeNull();
    fireEvent.click(within(box).getByRole('button', { name: /Всегда дома/ }));
    fireEvent.click(screen.getByTestId('pantry-add'));
    const sheet = screen.getByRole('dialog');
    fireEvent.change(within(sheet).getByRole('searchbox'), { target: { value: 'мёд' } });
    fireEvent.click(within(sheet).getAllByRole('button', { name: /Добавить во «Всегда дома»: Мёд/ })[0]);
    fireEvent.change(within(sheet).getByRole('searchbox'), { target: { value: 'teos' } });
    fireEvent.click(within(sheet).getAllByRole('button', { name: /Добавить во «Всегда дома»: .*Teos/i })[0]);
    expect(store.data.pantry).toHaveLength(2);
    expect(store.data.fridge).toHaveLength(0);
    fireEvent.keyDown(document, { key: 'Escape' });
    const rows = screen.getAllByTestId('pantry-item');
    expect(rows).toHaveLength(2);
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'На исходе' }));
    expect(store.data.cart).toHaveLength(1);
    fireEvent.click(within(screen.getAllByTestId('pantry-item')[0]).getByRole('button', { name: 'Закончилось' }));
    expect(store.data.cart).toHaveLength(1);
    expect(screen.getAllByTestId('pantry-item')[0].textContent).toContain('в корзине');
  });
  it('тот же список — в «Настройки → Память»', () => {
    render(<StoreProvider initial={addToPantry(testData(), honey.id)}><Probe /><Settings onBack={() => undefined} /></StoreProvider>);
    const mem = screen.getByTestId('memory');
    expect(within(mem).getAllByTestId('pantry-item')).toHaveLength(1);
    fireEvent.click(within(mem).getByRole('button', { name: /Убрать из «Всегда дома»/ }));
    expect(store.data.pantry).toEqual([]);
  });
});
