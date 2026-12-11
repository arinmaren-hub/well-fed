// 1.28.0: сохранность данных — новые поля памяти не теряются в копии, при откате и при сохранении;
// черновик быстрого ввода переживает закрытие; «бородинский» проверяется на самом бородинском хлебе.
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { catalogProducts } from '../data/catalog';
import { referenceProducts } from '../data/reference';
import { makeBackup, parseBackup } from '../domain/backup';
import { migrate } from '../domain/data';
import { addToPantry } from '../domain/pantry';
import { amountOpts, draftAlive, draftFromStored, draftToStored, itemOpt, resolveText, type ResolveCtx } from '../domain/quickResolve';
import { QuickEntrySheet, record } from '../ui/QuickEntry';
import { testData } from './fixtures';
import type { AppData, Product } from '../domain/types';

afterEach(() => { cleanup(); sessionStorage.clear(); });
let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
const all = [...catalogProducts(), ...referenceProducts()];
const find = (id: string): Product | undefined => all.find((p) => p.id === id);
const honey = referenceProducts().find((p) => p.id === 'ref-honey')!;
const borodino = catalogProducts().find((p) => /Бородино/.test(p.name))!;

const memory = (): AppData => ({
  ...addToPantry(testData(), honey.id),
  quickMap: { 'хлеб': borodino.id },
  portionPrefs: { [borodino.id]: { optId: 'slice', count: 2 } },
  packCounts: { [borodino.id]: 16 },
  quickDraft: { text: '2 хурмы', meal: 'snack', at: new Date().toISOString() },
});

describe('Память в резервной копии', () => {
  it('выгрузка → загрузка сохраняет «Всегда дома», слова, порции, ломтики, черновик', () => {
    const r = parseBackup(JSON.stringify(makeBackup(memory())));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.pantry).toEqual([{ productId: honey.id, status: 'unknown', addedAt: expect.any(String) }]);
    expect(r.data.quickMap).toEqual({ 'хлеб': borodino.id });
    expect(r.data.portionPrefs).toEqual({ [borodino.id]: { optId: 'slice', count: 2 } });
    expect(r.data.packCounts).toEqual({ [borodino.id]: 16 });
    expect(r.data.quickDraft?.text).toBe('2 хурмы');
  });
});

describe('Откат и сохранение не теряют незнакомые поля', () => {
  it('migrate оставляет поля, которых эта версия не знает (данные из более новой версии)', () => {
    const fromFuture = { ...memory(), savedDishes: [{ id: 'd1', name: 'Мой бутерброд' }], someNewThing: { a: 1 } };
    const m = migrate(fromFuture) as AppData & Record<string, unknown>;
    expect(m.savedDishes).toEqual([{ id: 'd1', name: 'Мой бутерброд' }]);
    expect(m.someNewThing).toEqual({ a: 1 });
    expect(m.quickMap).toEqual({ 'хлеб': borodino.id });
  });
  it('обычное действие (запись съеденного) не стирает незнакомые и новые поля', () => {
    const d = migrate({ ...memory(), someNewThing: { a: 1 } });
    render(<StoreProvider initial={d}><Probe /></StoreProvider>);
    act(() => store.commit((s) => ({ ...s, weights: [...s.weights, { id: 'w9', date: '2026-12-11', kg: 99 }] }), 'ok'));
    const s = store.data as AppData & Record<string, unknown>;
    expect(s.someNewThing).toEqual({ a: 1 });
    expect(s.pantry).toHaveLength(1);
    expect(s.packCounts).toEqual({ [borodino.id]: 16 });
  });
  it('повреждённые поля памяти не ломают загрузку', () => {
    const m = migrate({ ...testData(), quickMap: 5, portionPrefs: { a: { optId: 1 } }, pantry: 'x', quickDraft: { text: 3 } });
    expect(m.quickMap).toEqual({});
    expect(m.portionPrefs).toEqual({});
    expect(m.pantry).toEqual([]);
    expect(m.quickDraft).toBeUndefined();
  });
});

describe('Черновик быстрого ввода', () => {
  it('строки разбора сохраняются по id и восстанавливаются; пропавший продукт — «не нашлось», а не исчезает', () => {
    const ctx: ResolveCtx = { products: catalogProducts(), reference: referenceProducts(), data: { fridge: [], diary: [] } };
    const items = resolveText('Хурма две штуки, квазиблюдо', ctx);
    const stored = draftToStored(items);
    expect(JSON.parse(JSON.stringify(stored))).toEqual(stored);
    const back = draftFromStored(stored, find);
    expect(back[0].product?.id).toBe(items[0].product?.id);
    expect(back[0].count).toBe(2);
    expect(back[1].product).toBeNull();
    const lost = draftFromStored([{ raw: 'старый товар', productId: 'av-gone', optId: 'pack', count: 1 }], find);
    expect(lost[0].product).toBeNull();
    expect(lost[0].missing).toBe('старый товар');
  });
  it('старше 12 часов — не возвращается', () => {
    expect(draftAlive({ text: 'x', meal: 'snack', at: new Date(Date.now() - 13 * 3600e3).toISOString() })).toBe(false);
    expect(draftAlive({ text: 'x', meal: 'snack', at: new Date().toISOString() })).toBe(true);
  });
  it('закрыли окно → открыли снова: текст на месте; «Очистить» убирает; запись стирает черновик', async () => {
    const { unmount } = render(<StoreProvider initial={testData()}><Probe /><QuickEntrySheet onClose={() => undefined} /></StoreProvider>);
    fireEvent.change(screen.getByTestId('quick-text'), { target: { value: 'Хурма две штуки' } });
    await act(() => new Promise((r) => setTimeout(r, 500)));
    expect(store.data.quickDraft?.text).toBe('Хурма две штуки');
    const kept = store.data;
    unmount();
    render(<StoreProvider initial={kept}><Probe /><QuickEntrySheet onClose={() => undefined} /></StoreProvider>);
    expect((screen.getByTestId('quick-text') as HTMLTextAreaElement).value).toBe('Хурма две штуки');
    expect(screen.getByTestId('quick-restored')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Дальше' }));
    await act(() => new Promise((r) => setTimeout(r, 500)));
    expect(store.data.quickDraft?.items?.length).toBe(1);
    fireEvent.click(screen.getByTestId('quick-record'));
    expect(store.data.quickDraft).toBeUndefined();
    expect(store.data.diary).toHaveLength(1);
    await act(() => new Promise((r) => setTimeout(r, 500)));
    expect(store.data.quickDraft).toBeUndefined();
  });
});

describe('Бородинский хлеб (сценарий E)', () => {
  it('в данных бородинский только в заводской нарезке: толщину не спрашиваем, ломтики считаем по упаковке', () => {
    const ids = amountOpts(borodino).map((o) => o.id);
    expect(ids).toContain('slice');
    expect(ids).not.toContain('slice_thick');
    expect(ids).not.toContain('slice_thin');
  });
  it('запомненная порция бородинского возвращается при следующем вводе — без хлеба-заменителя', () => {
    const ctx = (d: AppData): ResolveCtx => ({ products: catalogProducts(), reference: referenceProducts(), data: d });
    const first = resolveText('Два ломтика бородинского', ctx(testData()));
    expect(first[0].product?.id).toBe(borodino.id);
    const after = record(testData(), first, first, 'breakfast', find, '2026-12-11');
    const again = resolveText('бородинский', ctx(after));
    expect(again[0].product?.id).toBe(borodino.id);
    expect(itemOpt(again[0]).id).toBe('slice');
    expect(again[0].count).toBe(2);
  });
});
