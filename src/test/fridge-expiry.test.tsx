// Сроки годности: точные отдельно от примерных, просроченное отдельно, «Убрать просроченное» с отменой.
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { Fridge } from '../screens/Fridge';
import { addToFridge, needsExpiryCheck, removeExpired, verifiedSoon } from '../domain/fridge';
import { addDays, todayISO } from '../domain/dates';
import { homeCard } from '../recommend/homeCard';
import { catalogProducts } from '../data/catalog';
import { testCtx, testData, TODAY } from './fixtures';
import type { AppData, FridgeItem } from '../domain/types';

let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
afterEach(() => cleanup());
const meals = catalogProducts().filter((p) => p.role === 'meal' && !p.venue);
const item = (i: number, over: Partial<FridgeItem>, date = TODAY): FridgeItem => ({ ...addToFridge([], meals[i], 1, date)[0], ...over });

describe('Проверка срока', () => {
  it('точная дата с упаковки проверки не требует; неизвестный или давний примерный срок — требует', () => {
    expect(needsExpiryCheck(item(0, { expiresAt: addDays(TODAY, 4), expiresApprox: false }, addDays(TODAY, -10)), TODAY)).toBe(false);
    expect(needsExpiryCheck(item(0, { expiresAt: null, expiresApprox: undefined }), TODAY)).toBe(true);
    expect(needsExpiryCheck(item(0, { expiresAt: addDays(TODAY, 2), expiresApprox: true }, addDays(TODAY, -6)), TODAY)).toBe(true);
    expect(needsExpiryCheck(item(0, { expiresAt: addDays(TODAY, 2), expiresApprox: true }), TODAY)).toBe(false);
  });
  it('карточка «срок подходит к концу» на главном — только по дате с упаковки', () => {
    const approx = item(0, { expiresAt: addDays(TODAY, 1), expiresApprox: true });
    const exact = item(1, { expiresAt: addDays(TODAY, 1), expiresApprox: false });
    expect(verifiedSoon(approx, TODAY)).toBe(false);
    expect(verifiedSoon(exact, TODAY)).toBe(true);
    const run = (fridge: FridgeItem[]) => homeCard({ ctx: testCtx(testData({ fridge, diary: [] }), 13), home: undefined, nowMin: 13 * 60, nowISO: `${TODAY}T13:00:00`, hasFridgeCombo: false, hasRepeat: false, hasCombo: false })?.kind;
    expect(run([approx])).not.toBe('soon');
    expect(run([exact])).toBe('soon');
  });
  it('«Убрать просроченное» убирает только просроченное и не трогает дневник', () => {
    const f = [item(0, { expiresAt: addDays(TODAY, -2), expiresApprox: false }), item(1, { expiresAt: addDays(TODAY, -1), expiresApprox: true }), item(2, { expiresAt: addDays(TODAY, 3), expiresApprox: false })];
    expect(removeExpired(f, TODAY).map((x) => x.id)).toEqual([f[2].id]);
  });
});

describe('Экран холодильника', () => {
  const today = todayISO();
  const data = (): AppData => testData({ fridge: [
    { ...addToFridge([], meals[0], 1, addDays(today, -6))[0], expiresAt: addDays(today, -3), expiresApprox: false },
    { ...addToFridge([], meals[1], 1, addDays(today, -6))[0], expiresAt: addDays(today, -2), expiresApprox: true },
    { ...addToFridge([], meals[2], 1, today)[0], expiresAt: null, expiresApprox: undefined },
  ] });
  it('просроченное — отдельной группой без «Съедено»; «Убрать просроченное» с отменой, дневник и покупки не меняются', async () => {
    render(<StoreProvider initial={data()}><Probe /><Fridge goShop={() => undefined} /></StoreProvider>);
    const group = screen.getByRole('region', { name: 'Срок истёк' });
    expect(within(group).queryByRole('button', { name: 'Съедено' })).toBeNull();
    expect(within(group).getByText('примерный срок прошёл, не рекомендую')).toBeTruthy();
    expect(screen.getAllByText('Проверь срок годности').length).toBeGreaterThanOrEqual(2);
    fireEvent.click(within(group).getByRole('button', { name: 'Убрать просроченное' }));
    await waitFor(() => expect(store.data.fridge).toHaveLength(1));
    expect(store.data.diary).toHaveLength(0);
    expect(store.data.shoppingExtra).toHaveLength(0);
    expect(store.data.purchases).toHaveLength(0);
    await waitFor(() => expect(store.toasts.some((t) => t.undo)).toBe(true));
    act(() => { store.toasts.filter((t) => t.undo).at(-1)!.undo!(); });
    await waitFor(() => expect(store.data.fridge).toHaveLength(3));
  });
  it('у каждого продукта есть «Убрать» (свайп влево) с отменой', async () => {
    render(<StoreProvider initial={data()}><Probe /><Fridge goShop={() => undefined} /></StoreProvider>);
    const btns = screen.getAllByRole('button', { name: /этого уже нет дома/ });
    expect(btns.length).toBe(3);
    fireEvent.click(btns[0]);
    await waitFor(() => expect(store.data.fridge).toHaveLength(2));
    expect(store.data.diary).toHaveLength(0);
    await waitFor(() => expect(store.toasts.some((t) => t.undo)).toBe(true));
    act(() => { store.toasts.filter((t) => t.undo).at(-1)!.undo!(); });
    await waitFor(() => expect(store.data.fridge).toHaveLength(3));
  });
  it('свайп справа налево убирает продукт, слева направо — ничего', async () => {
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return 320; } });
    render(<StoreProvider initial={data()}><Probe /><Fridge goShop={() => undefined} /></StoreProvider>);
    const swipe = (el: HTMLElement, x0: number, x1: number) => {
      fireEvent.pointerDown(el, { pointerId: 1, clientX: x0, clientY: 100, button: 0, pointerType: 'touch' });
      fireEvent.pointerMove(el, { pointerId: 1, clientX: (x0 + x1) / 2, clientY: 101, pointerType: 'touch' });
      fireEvent.pointerMove(el, { pointerId: 1, clientX: x1, clientY: 102, pointerType: 'touch' });
      fireEvent.pointerUp(el, { pointerId: 1, clientX: x1, clientY: 102, pointerType: 'touch' });
    };
    swipe(screen.getAllByTestId('swipe-row')[0], 20, 310);
    expect(store.data.fridge).toHaveLength(3);
    swipe(screen.getAllByTestId('swipe-row')[0], 310, 20);
    await waitFor(() => expect(store.data.fridge).toHaveLength(2));
    expect(store.data.diary).toHaveLength(0);
  });
});
