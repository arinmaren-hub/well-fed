// 1.21.8: одна карточка на продукт в холодильнике, партии внутри; списание по сроку через несколько партий; точная отмена.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { logCombo } from '../app/actions';
import { catalogProducts } from '../data/catalog';
import { addProduce, addToFridge } from '../domain/fridge';
import { fridgeCategories, groupStock, groupUnits, stockKey } from '../domain/fridgeView';
import { addDays, todayISO } from '../domain/dates';
import { Fridge } from '../screens/Fridge';
import { testData } from './fixtures';
import type { AppData, FridgeItem } from '../domain/types';

beforeEach(() => sessionStorage.clear());
afterEach(() => { cleanup(); sessionStorage.clear(); });

const all = catalogProducts();
const byId = (id: string) => all.find((p) => p.id === id);
const today = todayISO();
const m500 = byId('av-282609')!; // Мандарины, 500 г
const mNet = byId('av-283493')!; // Мандарины отборные в сетке, 2 кг
const mGen = byId('gen-mandarin')!; // Мандарины (около 3 шт.)
const savushkin = byId('av-240518')!; // Творог зернёный Савушкин 5%
const valio = byId('av-317853')!; // Творог мягкий 0,1% Valio
const soup = all.find((p) => !p.venue && p.category === 'Супы')!;

/** Мандарины трёх покупок в разные дни: 6,5 + 6,5 + 1 шт. */
function mandarins(): FridgeItem[] {
  let f: FridgeItem[] = [];
  f = addProduce(f, m500, addDays(today, -4), { pieces: 6.5 }, addDays(today, 6));
  f = addProduce(f, mNet, addDays(today, -2), { pieces: 6.5 }, addDays(today, 9));
  f = addProduce(f, mGen, addDays(today, -6), { pieces: 1 }, addDays(today, 3));
  return f;
}

describe('Объединение партий', () => {
  it('мандарины трёх покупок — одна карточка, 14 шт., три партии; ближайший срок первым', () => {
    const f = mandarins();
    const groups = groupStock(f, byId);
    expect(groups).toHaveLength(1);
    expect(groups[0].items).toHaveLength(3);
    expect(Math.round(groupUnits(groups[0], byId)! * 2) / 2).toBe(14);
    expect(groups[0].lead.productId).toBe(mGen.id); // срок через 3 дня
    // партии не слиты: даты покупки, сроки и продукты на месте
    expect(new Set(groups[0].items.map((x) => x.purchasedAt)).size).toBe(3);
    expect(new Set(groups[0].items.map((x) => x.productId)).size).toBe(3);
  });

  it('разные творожки не объединяются, даже с похожими названиями; суп — отдельно', () => {
    let f = addToFridge([], savushkin, 1, today, addDays(today, 5));
    f = addToFridge(f, valio, 1, today, addDays(today, 5));
    f = addToFridge(f, savushkin, 1, addDays(today, -1), addDays(today, 3));
    f = addToFridge(f, soup, 1, today, addDays(today, 3));
    const groups = groupStock(f, byId);
    expect(groups).toHaveLength(3);
    expect(stockKey(f[0], byId)).not.toBe(stockKey(f[1], byId));
    expect(groups.find((g) => g.lead.productId === savushkin.id)!.items).toHaveLength(2);
  });

  it('категории считают карточки, а не партии', () => {
    const cats = fridgeCategories(mandarins(), byId, today);
    expect(cats.find((c) => c.name === 'Фрукты и ягоды')!.count).toBe(1);
  });

  it('два мандарина через партии: сначала ближайший срок, потом следующая; нутриенты своего варианта', () => {
    const d = testData({ fridge: mandarins() });
    const lots = groupStock(d.fridge, byId)[0].items.map((x) => x.id);
    const next = logCombo(d, [{ productId: mGen.id, grams: 160, lots }], 'snack', byId, today);
    // партия «около 3 шт.» (1 шт.) закончилась, вторая — из партии с ближайшим сроком (мандарины 500 г)
    expect(next.fridge.some((x) => x.productId === mGen.id)).toBe(false);
    const fromM500 = next.fridge.find((x) => x.productId === m500.id)!;
    expect(Math.round(fromM500.remainingGrams)).toBe(Math.round(6.5 * 80 - 80));
    expect(next.fridge.find((x) => x.productId === mNet.id)!.remainingGrams).toBe(6.5 * 80);
    expect(next.diary.map((e) => e.productId)).toEqual([mGen.id, m500.id]);
    expect(next.diary.reduce((s, e) => s + (e.grams ?? 0), 0)).toBe(160);
    // калорийность — каждой партии по своему продукту
    expect(next.diary[1].nutrients.kcal).toBeCloseTo((m500.per100.kcal! * 80) / 100, 1);
  });

  it('просроченная партия не списывается и не попадает в свежую карточку', () => {
    let f = mandarins();
    f = addProduce(f, m500, addDays(today, -20), { pieces: 2 }, addDays(today, -3));
    const d = testData({ fridge: f });
    const fresh = groupStock(d.fridge.filter((x) => !x.expiresAt || x.expiresAt >= today), byId);
    expect(fresh[0].items).toHaveLength(3);
    const next = logCombo(d, [{ productId: m500.id, grams: 80, lots: f.map((x) => x.id) }], 'snack', byId, today);
    expect(next.fridge.find((x) => x.expiresAt === addDays(today, -3))!.remainingGrams).toBe(160);
  });
});

let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
const mount = (d: AppData) => render(<StoreProvider initial={d}><Probe /><Fridge goShop={() => undefined} /></StoreProvider>);
const wait = (ms = 300) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

describe('Экран: одна карточка мандаринов', () => {
  it('одна карточка «14 мандаринов», покупки — по запросу, без «без разогрева»', () => {
    mount(testData({ fridge: mandarins() }));
    const cards = screen.getAllByTestId('fridge-card');
    expect(cards).toHaveLength(1);
    expect(cards[0].textContent).toMatch(/Дома: 14 мандаринов/);
    expect(cards[0].textContent).not.toMatch(/без разогрева|лучше тёплым/);
    expect(screen.queryAllByTestId('fridge-lot')).toHaveLength(0);
    fireEvent.click(within(cards[0]).getByRole('button', { name: 'Покупки · 3' }));
    expect(screen.getAllByTestId('fridge-lot')).toHaveLength(3);
  });

  it('«Съедено» 2 шт. списывает через партии; «Отменить» возвращает партии в точности', async () => {
    mount(testData({ fridge: mandarins() }));
    const before = JSON.stringify(store.data.fridge);
    fireEvent.click(within(screen.getByTestId('fridge-card')).getByRole('button', { name: 'Съедено' }));
    expect(screen.getByRole('dialog').textContent).toMatch(/Дома: 14 мандаринов/);
    // шаг — половинка мандарина
    fireEvent.click(screen.getByRole('button', { name: 'Больше' }));
    fireEvent.click(screen.getByRole('button', { name: 'Больше' }));
    expect(screen.getByText('2 мандарина')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Съедено' }).at(-1)!);
    await wait();
    expect(store.data.diary).toHaveLength(2);
    expect(store.data.fridge.some((x) => x.productId === mGen.id)).toBe(false);
    expect(screen.getByTestId('fridge-card').textContent).toMatch(/Дома: 12 мандаринов/);
    act(() => store.toasts.find((t) => t.text.startsWith('Записала'))!.undo!());
    await wait(100);
    expect(store.data.diary).toHaveLength(0);
    expect(JSON.stringify(store.data.fridge)).toBe(before);
  });

  it('отметка карточки и «записать вместе» работают с объединённой карточкой', async () => {
    let f = mandarins();
    f = addToFridge(f, savushkin, 1, today, addDays(today, 5));
    mount(testData({ fridge: f }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Выбрать «Мандарин/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Выбрать «Творог/ }));
    fireEvent.click(screen.getByTestId('multi-eat-button'));
    const rows = screen.getAllByTestId('multi-eat-row');
    expect(rows.find((r) => r.textContent?.includes('Мандарин'))!.textContent).toMatch(/Дома: 14 мандаринов/);
    fireEvent.click(screen.getByTestId('multi-eat-record'));
    await wait();
    expect(store.data.diary.map((e) => e.productId).sort()).toEqual([mGen.id, savushkin.id].sort());
  });
});
