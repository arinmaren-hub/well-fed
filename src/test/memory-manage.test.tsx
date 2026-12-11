// 1.33.0: «Настройки → Память» — правка и выборочный сброс (раздел 17; сценарий S), выключатель запоминания.
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { catalogProducts } from '../data/catalog';
import { referenceProducts } from '../data/reference';
import { saveDish, shouldOfferName } from '../domain/dishes';
import { resolveText, type ResolveCtx } from '../domain/quickResolve';
import { MemorySettings } from '../ui/Memory';
import { record } from '../ui/QuickEntry';
import { testData } from './fixtures';
import type { AppData, Product } from '../domain/types';

afterEach(() => { cleanup(); sessionStorage.clear(); });
let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
const all: Product[] = [...catalogProducts(), ...referenceProducts()];
const find = (id: string) => all.find((p) => p.id === id);
const ctx = (d: AppData): ResolveCtx => ({ products: catalogProducts(), reference: referenceProducts(), data: d });
const wait = () => act(async () => { await new Promise((r) => setTimeout(r, 300)); });
const full = (): AppData => ({
  ...saveDish(testData(), 'Мой перекус', [{ productId: 'ref-honey', optId: 'tsp', count: 1, grams: 7 }]),
  diary: [{ id: 'e1', date: '2026-12-10', time: '09:00', meal: 'breakfast', productId: 'ref-honey', name: 'Мёд', grams: 7, nutrients: { kcal: 21, protein: 0, fat: 0, carbs: 5.7, fiber: 0 }, approximate: false, source: 'catalog' }],
  quickMap: { 'мёд': 'ref-honey', 'хлеб': catalogProducts().find((p) => /Бородино/.test(p.name))!.id },
  portionPrefs: { 'ref-honey': { optId: 'tsp', count: 2 }, 'ref-persimmon-raw': { optId: 'piece', count: 1 } },
  packCounts: { [catalogProducts().find((p) => /Бородино/.test(p.name))!.id]: 16 },
  tastePairs: { 'tvorog|honey': { n: 2, at: '2026-12-10' } },
});

describe('Выключатель запоминания', () => {
  it('выключен: запись не учит слова, порции и вкусы и не предлагает название; своё блюдо сохраняется вручную', () => {
    const d: AppData = { ...testData(), settings: { ...testData().settings, memoryLearning: false } };
    const r = resolveText('две хурмы и ложка мёда', ctx(d));
    const after = record(d, r, r, 'snack', find, '2026-12-11', { name: 'Мой перекус', taste: ['tvorog|honey'] });
    expect(after.quickMap ?? {}).toEqual({});
    expect(after.portionPrefs ?? {}).toEqual({});
    expect(after.tastePairs ?? {}).toEqual({});
    expect(after.dishes?.map((x) => x.name)).toEqual(['Мой перекус']);
    expect(after.diary).toHaveLength(2);
    expect(shouldOfferName({ ...after, diary: [...after.diary.map((e) => ({ ...e, date: '2026-12-09' }))] }, r, '2026-12-11')).toBe(false);
  });
  it('выключение в «Памяти» не стирает запомненное', async () => {
    render(<StoreProvider initial={full()}><Probe /><MemorySettings /></StoreProvider>);
    fireEvent.click(screen.getByTestId('memory-learning'));
    await wait();
    expect(store.data.settings.memoryLearning).toBe(false);
    expect(Object.keys(store.data.quickMap!)).toHaveLength(2);
    expect(store.data.dishes).toHaveLength(1);
  });
});

describe('Правка и выборочный сброс (S)', () => {
  it('порция: «Больше» меняет только её; остальные разделы и дневник не трогаются', async () => {
    const d = full();
    render(<StoreProvider initial={d}><Probe /><MemorySettings /></StoreProvider>);
    fireEvent.click(screen.getByRole('button', { name: /^Больше: Мёд/ }));
    await wait();
    expect(store.data.portionPrefs!['ref-honey']).toEqual({ optId: 'tsp', count: 2.5 });
    expect(store.data.portionPrefs!['ref-persimmon-raw']).toEqual(d.portionPrefs!['ref-persimmon-raw']);
    expect(store.data.quickMap).toEqual(d.quickMap);
    expect(store.data.packCounts).toEqual(d.packCounts);
    expect(store.data.tastePairs).toEqual(d.tastePairs);
    expect(store.data.dishes).toEqual(d.dishes);
    expect(store.data.diary).toEqual(d.diary);
  });
  it('словарь: «Изменить» → другой продукт; старая запись дневника та же', async () => {
    const d = full();
    render(<StoreProvider initial={d}><Probe /><MemorySettings /></StoreProvider>);
    const row = screen.getAllByTestId('memory-word').find((r) => /«хлеб»/.test(r.textContent ?? ''))!;
    fireEvent.click(within(row).getByRole('button', { name: 'Изменить' }));
    const chips = within(row).getAllByRole('button').filter((b) => b.classList.contains('chip'));
    expect(chips.length).toBeGreaterThan(1);
    fireEvent.click(chips.find((c) => c.getAttribute('aria-pressed') !== 'true')!);
    await wait();
    expect(store.data.quickMap!['хлеб']).not.toBe(d.quickMap!['хлеб']);
    expect(store.data.quickMap!['мёд']).toBe('ref-honey');
    expect(store.data.diary).toEqual(d.diary);
  });
  it('«Забыть всё» в порциях убирает только порции; «Отменить» возвращает', async () => {
    const d = full();
    render(<StoreProvider initial={d}><Probe /><MemorySettings /></StoreProvider>);
    fireEvent.click(screen.getAllByRole('button', { name: 'Забыть всё в этом разделе' })[0]);
    await wait();
    expect(store.data.portionPrefs).toEqual({});
    expect(store.data.quickMap).toEqual(d.quickMap);
    expect(store.data.tastePairs).toEqual(d.tastePairs);
    act(() => store.toasts.find((t) => t.text === 'Порции забыла')!.undo!());
    await wait();
    expect(store.data.portionPrefs).toEqual(d.portionPrefs);
  });
  it('ломтики в упаковке: «Меньше» меняет число, «Отменить» возвращает', async () => {
    const d = full();
    const id = Object.keys(d.packCounts!)[0];
    render(<StoreProvider initial={d}><Probe /><MemorySettings /></StoreProvider>);
    fireEvent.click(screen.getByRole('button', { name: /^Меньше ломтиков/ }));
    await wait();
    expect(store.data.packCounts![id]).toBe(15);
    act(() => store.toasts.find((t) => t.text === 'Поправила')!.undo!());
    await wait();
    expect(store.data.packCounts![id]).toBe(16);
  });
});
