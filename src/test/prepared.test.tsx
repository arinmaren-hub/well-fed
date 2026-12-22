// 1.30.0: приготовленное блюдо, съеденная доля и остаток (сценарий M спецификации).
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { logCombo } from '../app/actions';
import { catalogProducts } from '../data/catalog';
import { referenceProducts } from '../data/reference';
import { addToFridge } from '../domain/fridge';
import { nutrientsFor } from '../domain/nutrition';
import { LEFTOVER_HOURS, prepareDish, recipePer100 } from '../domain/prepared';
import { QuickEntrySheet } from '../ui/QuickEntry';
import { testData } from './fixtures';
import type { AppData, Product } from '../domain/types';

afterEach(() => { cleanup(); sessionStorage.clear(); });
let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
const ref = (id: string) => referenceProducts().find((p) => p.id === id)!;
const chicken = ref('ref-chicken-roasted');
const tomato = ref('ref-tomato-raw');
const parmesan = ref('ref-parmesan');
const oil = ref('ref-olive-oil');
const all: Product[] = [...catalogProducts(), ...referenceProducts()];
const find = (id: string) => all.find((p) => p.id === id);
const TODAY = '2026-12-11';
// Срок курицы — с запасом: UI-тест берёт настоящую дату, и просроченная курица не списывалась бы (тест «сломался» 2026-12-14)
// Дома: курица 300 г, помидоры 400 г, пармезан 100 г; масла дома нет (не в холодильнике)
const home = (): AppData => {
  let fridge = addToFridge([], { ...chicken, packageWeight: 300 }, 1, '2026-12-10', '2027-12-13');
  fridge = addToFridge(fridge, { ...tomato, packageWeight: 400 }, 1, '2026-12-10', '2026-12-17');
  fridge = addToFridge(fridge, { ...parmesan, packageWeight: 100 }, 1, '2026-12-01', '2027-01-10');
  return testData({ fridge });
};
const salad = [
  { productId: chicken.id, grams: 200 }, { productId: tomato.id, grams: 240 }, { productId: parmesan.id, grams: 30 }, { productId: oil.id, grams: 20 },
];
const kcalOf = (d: AppData) => d.diary.reduce((s, e) => s + e.nutrients.kcal, 0);
const total = salad.reduce((s, i) => s + nutrientsFor(find(i.productId)!, i.grams).kcal, 0);
const left = (d: AppData, id: string) => d.fridge.filter((f) => f.productId === id).reduce((s, f) => s + f.remainingGrams, 0);

describe('Приготовлено целиком, съедена половина (M)', () => {
  it('в дневник — половина калорий, ингредиенты списаны целиком, остаток — одним блюдом на 48 часов', () => {
    const d = prepareDish(home(), salad, 'dinner', find, TODAY, { fraction: 0.5, keep: { name: 'Салат с курицей' }, at: '2026-12-11T19:00:00.000Z' });
    expect(kcalOf(d)).toBeCloseTo(total / 2, -1);
    expect(d.diary.every((e) => e.approximate)).toBe(true);
    expect(left(d, chicken.id)).toBe(100);
    expect(left(d, tomato.id)).toBe(160);
    expect(left(d, parmesan.id)).toBe(70);
    expect(left(d, oil.id)).toBe(0); // масла дома не было — ничего «фантомного» не появилось
    const p = d.userProducts.find((x) => x.prepared)!;
    expect(p.name).toBe('Салат с курицей');
    expect(p.prepared).toMatchObject({ hours: LEFTOVER_HOURS, at: '2026-12-11T19:00:00.000Z' });
    const lot = d.fridge.find((f) => f.productId === p.id)!;
    expect(lot.remainingGrams).toBe(245);
    expect(lot.expiresAt).toBe('2026-12-13');
    expect(lot.expiresApprox).toBe(true);
    // Остаток по калорийности ≈ вторая половина
    expect(nutrientsFor(p, lot.remainingGrams).kcal).toBeCloseTo(total / 2, -1);
  });
  it('остаток доедают позже: списывается блюдо, ингредиенты второй раз не трогаются', () => {
    const d = prepareDish(home(), salad, 'dinner', find, TODAY, { fraction: 0.5, keep: { name: 'Салат' } });
    const p = d.userProducts.find((x) => x.prepared)!;
    const f2 = (id: string) => (id === p.id ? p : find(id));
    const later = logCombo(d, [{ productId: p.id, grams: 245 }], 'lunch', f2, '2026-12-12');
    expect(left(later, p.id)).toBe(0);
    expect(left(later, chicken.id)).toBe(100);
    expect(left(later, tomato.id)).toBe(160);
    expect(kcalOf(later)).toBeCloseTo(total, -1);
  });
  it('без подтверждения остаток в холодильник не кладётся', () => {
    const d = prepareDish(home(), salad, 'dinner', find, TODAY, { fraction: 0.25 });
    expect(d.userProducts.some((x) => x.prepared)).toBe(false);
    expect(left(d, chicken.id)).toBe(100);
    expect(kcalOf(d)).toBeCloseTo(total / 4, -1);
  });
  it('неизвестная калорийность ингредиента — запас не выдумывается', () => {
    const odd: Product = { ...chicken, id: 'odd-1', name: 'Соус без данных', per100: { ...chicken.per100, kcal: null as unknown as number } };
    expect(recipePer100([{ p: chicken, grams: 100 }, { p: odd, grams: 20 }])).toBeNull();
  });
});

describe('Интерфейс «Что съедено?»', () => {
  it('ссылка «съедено не всё» → ½ → запись: доля в дневник, остаток в холодильник; отмена возвращает всё', async () => {
    render(<StoreProvider initial={home()}><Probe /><QuickEntrySheet onClose={() => undefined} /></StoreProvider>);
    fireEvent.change(screen.getByTestId('quick-text'), { target: { value: 'курица 200 г, помидоры 240 г, пармезан 30 г' } });
    fireEvent.click(screen.getByRole('button', { name: 'Дальше' }));
    expect(screen.queryByTestId('share')).toBeNull();
    fireEvent.click(screen.getByTestId('dish-more'));
    fireEvent.click(screen.getByTestId('share-link'));
    fireEvent.click(screen.getByRole('button', { name: '½' }));
    fireEvent.change(screen.getByLabelText('Как назвать остаток'), { target: { value: 'Салат' } });
    const before = store.data;
    fireEvent.click(screen.getByTestId('quick-record'));
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    const p = store.data.userProducts.find((x) => x.prepared);
    expect(p?.name).toBe('Салат');
    expect(store.data.fridge.find((f) => f.productId === p!.id)?.remainingGrams).toBe(235);
    expect(left(store.data, chicken.id)).toBe(100);
    act(() => store.toasts.find((t) => t.text.startsWith('Записала'))!.undo!());
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    expect(store.data.fridge).toEqual(before.fridge);
    expect(store.data.diary).toEqual(before.diary);
    expect(store.data.userProducts).toEqual(before.userProducts);
  });
  it('своя доля граммами: 141 г из 470 → в дневник 30 %, остаток 329 г', async () => {
    render(<StoreProvider initial={home()}><Probe /><QuickEntrySheet onClose={() => undefined} /></StoreProvider>);
    fireEvent.change(screen.getByTestId('quick-text'), { target: { value: 'курица 200 г, помидоры 240 г, пармезан 30 г' } });
    fireEvent.click(screen.getByRole('button', { name: 'Дальше' }));
    fireEvent.click(screen.getByTestId('dish-more'));
    fireEvent.click(screen.getByTestId('share-link'));
    expect(screen.getByText('из ≈ 470 г')).toBeTruthy();
    fireEvent.change(screen.getByTestId('share-grams'), { target: { value: '141 г' } });
    for (const l of ['¼', '½', '¾']) expect(screen.getByRole('button', { name: l }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByTestId('quick-record'));
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    const p = store.data.userProducts.find((x) => x.prepared);
    expect(store.data.fridge.find((f) => f.productId === p!.id)?.remainingGrams).toBe(329);
    const full = salad.slice(0, 3).reduce((s2, i) => s2 + nutrientsFor(find(i.productId)!, i.grams).kcal, 0);
    expect(kcalOf(store.data)).toBeCloseTo(full * 0.3, 0);
  });
});
