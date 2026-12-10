// Карточка упакованного товара: в магазине — покупка (упаковки, вес, цена), в остальных местах — порция и «Съедено».
// Подробности и редкие действия — в «Подробнее»; главная кнопка видна без прокрутки через КБЖУ.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { catalogProducts } from '../data/catalog';
import { produceModel } from '../domain/naturalUnits';
import { ProductSheet } from '../ui/ProductSheet';
import { testData } from './fixtures';

afterEach(cleanup);
const p = catalogProducts().find((x) => !x.venue && x.price != null && x.packageWeight >= 200 && x.unit !== 'ml' && !produceModel(x) && x.category === 'Горячие блюда')!;
let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('Карточка товара в магазине', () => {
  it('сколько упаковок и вес, без цены; без приёма пищи; «В корзину» с числом упаковок', () => {
    const add = vi.fn();
    render(<StoreProvider initial={testData()}><ProductSheet p={p} onClose={() => undefined} onAddToCart={add} /></StoreProvider>);
    expect(screen.getByTestId('buy-note').textContent).toContain(`${p.packageWeight} г`);
    expect(screen.getByTestId('buy-note').textContent).not.toContain('₽');
    fireEvent.click(screen.getByRole('button', { name: 'Больше' }));
    expect(screen.getByText('2 упаковки')).toBeTruthy();
    // приём пищи и КБЖУ не на виду: только в «Подробнее»
    const details = document.querySelector('details')!;
    expect(details.open).toBe(false);
    expect(screen.queryByRole('combobox', { name: /Приём пищи/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Съедено/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'В корзину' }));
    expect(add).toHaveBeenCalledWith(p.packageWeight * 2, 2);
  });

  it('«Куплено» кладёт в холодильник и ничего не записывает в дневник', async () => {
    render(<StoreProvider initial={testData()}><Probe /><ProductSheet p={p} onClose={() => undefined} onAddToCart={() => undefined} /></StoreProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Куплено' }));
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(store.data.fridge.filter((f) => f.productId === p.id)).toHaveLength(1);
    expect(store.data.diary).toHaveLength(0);
  });
});

describe('Карточка товара дома', () => {
  it('порция и «Съедено» — до подробностей; КБЖУ и аллергены — в «Подробнее»', () => {
    render(<StoreProvider initial={testData()}><ProductSheet p={p} onClose={() => undefined} /></StoreProvider>);
    const eat = screen.getByRole('button', { name: /^Съедено$/ });
    const details = document.querySelector('details')!;
    expect(before(eat, details)).toBe(true);
    expect(details.textContent).toMatch(/На 100 г/);
    expect(details.textContent).toMatch(/Аллергены/);
    expect(screen.getByRole('group', { name: 'Порция' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'В любимое' })).toBeTruthy();
  });
  it('из «Добавить в холодильник» карточка сразу в режиме покупки', () => {
    render(<StoreProvider initial={testData()}><ProductSheet p={p} mode="buy" onClose={() => undefined} /></StoreProvider>);
    expect(screen.getByRole('button', { name: 'Куплено' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'В список покупок' })).toBeTruthy();
  });
});
