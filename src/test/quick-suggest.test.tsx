// 1.40.0: подсказки продуктов прямо под полем «Что съедено?» — как раньше в поиске, без отдельного «Выбрать из списка».
// Одно название — список (справочник, магазин, своё, твои блюда); фраза с количеством или из нескольких продуктов — «Дальше».
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { catalogProducts } from '../data/catalog';
import { referenceProducts } from '../data/reference';
import { cafeProducts } from '../data/cafeProducts';
import { suggest, type ResolveCtx } from '../domain/quickResolve';
import { QuickEntrySheet } from '../ui/QuickEntry';
import { testData } from './fixtures';
import type { AppData, Product, SavedDish } from '../domain/types';

afterEach(() => { cleanup(); sessionStorage.clear(); });

const dish: SavedDish = { id: 'dish-1', name: 'Мой бутерброд', items: [{ productId: 'ref-persimmon-raw', optId: 'piece', count: 1, grams: 210 }], createdAt: '2026-12-01', updatedAt: '2026-12-01' };
const ctx = (d: Partial<AppData> = {}, extra: Product[] = []): ResolveCtx => ({
  products: [...catalogProducts(), ...extra, ...cafeProducts()], reference: referenceProducts(),
  data: { fridge: d.fridge ?? [], diary: d.diary ?? [], dishes: d.dishes, quickMap: d.quickMap },
});
const names = (q: string, c = ctx()) => suggest(q, c)?.products.map((p) => p.name) ?? null;

describe('Что подсказывается', () => {
  it('общее слово: сначала обычный продукт из справочника, под ним — товары магазина, не больше трёх строк справочника', () => {
    const s = suggest('сыр', ctx())!;
    expect(s.products[0].store).toBe('reference');
    expect(s.products.filter((p) => p.store === 'reference').length).toBeLessThanOrEqual(3);
    expect(s.products.some((p) => p.store === 'azbuka')).toBe(true);
    // «сыр» — не «сырники» и не «… с сыром»
    for (const n of names('сыр')!) expect(n).not.toMatch(/сырник|с сыр|сыро[йе]/i);
  });
  it('сам продукт выше блюд, где он только упомянут', () => {
    const list = suggest('язык', ctx())!.products;
    const firstComposite = list.findIndex((p) => /^Салат|Солянка/.test(p.name));
    const lastExact = list.map((p) => /^Язык/.test(p.name)).lastIndexOf(true);
    expect(lastExact).toBeGreaterThanOrEqual(0);
    if (firstComposite >= 0) expect(lastExact).toBeLessThan(firstComposite);
    // похожее по буквам («похлёбка» на «хлеб») не показываем, когда есть сам продукт
    expect(names('хлеб')!.join('|')).not.toMatch(/Похл/);
  });
  it('подсказывает уже по началу слова', () => {
    expect(names('хле')!.some((n) => /^Хлеб/.test(n))).toBe(true);
    expect(names('бородин')![0]).toMatch(/Бородино/);
  });
  it('марка, магазин и кафе из запроса уважаются', () => {
    for (const p of suggest('скуратов капучино', ctx())!.products) expect(p.store).toBe('skuratov');
    expect(suggest('азбука гречка', ctx())!.products[0].store).toBe('azbuka');
    const sv = suggest('творог савушкин', ctx())!.products;
    expect(sv[0].store).not.toBe('reference');
  });
  it('свои продукты и съеденное раньше — выше', () => {
    const mine: Product = { ...catalogProducts().find((p) => /^Творог/.test(p.name))!, id: 'user-tvorog', store: 'user', name: 'Творог деревенский' };
    const s = suggest('творог', ctx({ diary: [{ id: 'e1', date: '2026-12-11', time: '09:00', meal: 'breakfast', productId: 'user-tvorog', name: mine.name, grams: 150, nutrients: { kcal: 150, protein: 20, fat: 5, carbs: 3, fiber: 0 }, approximate: false, source: 'user' }] }, [mine]))!;
    expect(s.products[0].id).toBe('user-tvorog');
  });
  it('твои блюда — в подсказках первыми', () => {
    const s = suggest('мой бут', ctx({ dishes: [dish] }))!;
    expect(s.dishes.map((d) => d.name)).toEqual(['Мой бутерброд']);
    expect(suggest('бутерброд', ctx({ dishes: [dish] }))!.dishes).toHaveLength(1);
  });
  it('фраза из нескольких продуктов или с количеством — без подсказок, её разбирает «Дальше»', () => {
    for (const q of ['2 хурмы', 'хлеб, сыр', 'полпачки творога', 'кофе с молоком', 'творог с изюмом', '200 г творога', 'овсянка на молоке', 'бутерброд без масла', '', ' ', 'х']) expect(suggest(q, ctx())).toBeNull();
  });
});

let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
const type = async (v: string) => { await act(async () => { fireEvent.change(screen.getByTestId('quick-text'), { target: { value: v } }); }); };

describe('Окно «Что съедено?» с подсказками', () => {
  it('подсказки под полем; касание открывает карточку с порцией, ничего не записывается само', async () => {
    let closed = false;
    render(<StoreProvider initial={testData()}><Probe /><QuickEntrySheet onClose={() => { closed = true; }} onList={() => undefined} /></StoreProvider>);
    await type('хурма');
    const rows = screen.getAllByTestId('suggest-product');
    expect(rows[0].textContent).toMatch(/Хурма/);
    // «Выбрать из списка» и «Дальше» остаются
    expect(screen.getByRole('button', { name: 'Выбрать из списка' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Дальше' })).toBeTruthy();
    await act(async () => { fireEvent.click(rows[0]); });
    expect(store.data.diary).toHaveLength(0);
    expect(store.data.fridge).toHaveLength(testData().fridge.length);
    // карточка продукта открыта: записываем вручную — окно быстрого ввода закрывается, черновик очищается
    const rec = screen.getAllByRole('button').find((b) => /^Записать|^Съел|Съедено/.test(b.textContent ?? ''));
    expect(rec).toBeTruthy();
    await act(async () => { fireEvent.click(rec!); });
    expect(store.data.diary).toHaveLength(1);
    expect(store.data.diary[0].productId).toBe('ref-persimmon-raw');
    expect(closed).toBe(true);
    expect(store.data.quickDraft).toBeUndefined();
  });
  it('фраза с количеством — прежний разбор через «Дальше», подсказок нет', async () => {
    render(<StoreProvider initial={testData()}><Probe /><QuickEntrySheet onClose={() => undefined} /></StoreProvider>);
    await type('Хурма две штуки, творог');
    expect(screen.queryByTestId('quick-suggest')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Дальше' }));
    expect(screen.getAllByTestId('quick-item')).toHaveLength(2);
    expect(store.data.diary).toHaveLength(0);
  });
  it('твоё блюдо из подсказок → экран проверки, без записи', async () => {
    render(<StoreProvider initial={{ ...testData(), dishes: [dish] }}><Probe /><QuickEntrySheet onClose={() => undefined} /></StoreProvider>);
    await type('мой бут');
    await act(async () => { fireEvent.click(screen.getByTestId('suggest-dish')); });
    expect(screen.getAllByTestId('quick-item')).toHaveLength(1);
    expect(store.data.diary).toHaveLength(0);
  });
});
