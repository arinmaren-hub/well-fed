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
import { todayISO } from '../domain/dates';
import { comboHabits, habits } from '../recommend/habits';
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

describe('1.36.0: Твои привычки', () => {
  const day = (n: number) => { const t = new Date(`${todayISO()}T12:00:00`); t.setDate(t.getDate() - n); return t.toISOString().slice(0, 10); };
  const e = (id: string, pid: string, name: string, date: string, meal: 'breakfast' | 'snack' = 'breakfast') =>
    ({ id, date, time: '09:00', meal, productId: pid, name, grams: 100, nutrients: { kcal: 50, protein: 1, fat: 1, carbs: 10, fiber: 0 }, approximate: false, source: 'catalog' as const });
  // Хурма + мёд на завтрак 4 разных дня; яблоко на перекус 3 дня
  const diary = [1, 3, 5, 8].flatMap((n) => [e(`p${n}`, 'ref-persimmon-raw', 'Хурма', day(n)), e(`h${n}`, 'ref-honey', 'Мёд', day(n))])
    .concat([2, 4, 6].map((n) => e(`a${n}`, 'ref-apple-raw', 'Яблоко', day(n), 'snack')));
  const mount = (d: AppData) => render(<StoreProvider initial={d}><Probe /><MemorySettings /></StoreProvider>);

  it('видно сочетание и отдельную привычку; «Забыть» убирает из «Памяти» и из подбора, дневник не трогает, отмена возвращает', async () => {
    const d = testData({ diary });
    mount(d);
    const rows = () => screen.queryAllByTestId('memory-habit').map((r) => r.textContent ?? '');
    expect(rows().some((t) => /Хурма \+ Мёд|Мёд \+ Хурма/.test(t) && /завтрак · 4 дня из 30/.test(t))).toBe(true);
    expect(rows().some((t) => /Яблоко/.test(t) && /3 дня из 30/.test(t))).toBe(true);
    // хурма и мёд по отдельности не дублируются
    expect(rows().filter((t) => /^Хурма\d/.test(t) || /^Мёд\d/.test(t))).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /Забыть привычку: (Хурма|Мёд) \+/ }));
    await wait();
    expect(rows().some((t) => /\+/.test(t))).toBe(false);
    expect(store.data.diary).toEqual(d.diary);
    expect(comboHabits(store.data.diary, todayISO(), undefined, undefined, undefined, store.data.habitsOff)).toHaveLength(0);
    expect(store.ctx().habitsOff).toEqual(store.data.habitsOff);
    act(() => store.toasts.find((t) => t.text === 'Привычку забыла')!.undo!());
    await wait();
    expect(store.data.habitsOff ?? {}).toEqual({});
    expect(rows().some((t) => /\+/.test(t))).toBe(true);
  });

  it('«Забыть всё в этом разделе» — все привычки; новые записи после этого снова складываются в привычку', async () => {
    mount(testData({ diary }));
    fireEvent.click(within(screen.getByTestId('memory')).getAllByRole('button', { name: 'Забыть всё в этом разделе' })[0]);
    await wait();
    expect(screen.queryAllByTestId('memory-habit')).toHaveLength(0);
    const off = store.data.habitsOff!;
    expect(Object.keys(off).sort()).toEqual(['c:ref-honey|ref-persimmon-raw', 'p:ref-apple-raw', 'p:ref-honey', 'p:ref-persimmon-raw'].sort());
    // через три дня после «Забыть» яблоко трижды — снова привычка
    const later = (n: number) => { const t = new Date(`${todayISO()}T12:00:00`); t.setDate(t.getDate() + n); return t.toISOString().slice(0, 10); };
    const more = [1, 2, 3].map((n) => e(`x${n}`, 'ref-apple-raw', 'Яблоко', later(n), 'snack'));
    expect(habits([...diary, ...more], later(3), undefined, undefined, undefined, off).map((h) => h.key)).toEqual(['ref-apple-raw']);
  });
});
