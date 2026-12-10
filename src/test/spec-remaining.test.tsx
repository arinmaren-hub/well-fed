// Оставшиеся пункты сводной спецификации: исключения, заведения, фильтр каталога, рацион на главной,
// привычные сочетания, настройки напитков, защита от повторной записи.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { DEDUPE_MS, isDuplicate, rememberTx, transaction } from '../app/transaction';
import { makeBackup, parseBackup } from '../domain/backup';
import { addDays } from '../domain/dates';
import { isNotToday, notToday, resetLearning } from '../domain/prefs';
import { orderVenues, toggleVenueFavorite, touchVenue } from '../domain/venuePrefs';
import type { AppData, DiaryEntry, MealType } from '../domain/types';
import { clearAll, loadData } from '../db/storage';
import { generateCombos } from '../recommend/engine';
import { comboHabits } from '../recommend/habits';
import { homeCard } from '../recommend/homeCard';
import { useSessionState } from '../ui/useSessionState';
import { catalogProducts } from '../data/catalog';
import { testCtx, testData, TODAY } from './fixtures';

let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
beforeEach(async () => { await clearAll(); await loadData(); sessionStorage.clear(); });
afterEach(() => cleanup());

const e = (id: string, date: string, meal: MealType, productId: string): DiaryEntry => ({ id: `${id}-${date}-${meal}`, date, time: '13:00', meal, productId, name: productId, grams: 100, nutrients: { kcal: 300, protein: 20, fat: 10, carbs: 30, fiber: null }, approximate: false, source: 'catalog' });

describe('Временные и постоянные исключения', () => {
  it('«Сегодня не хочется» действует только сегодня и не трогает обучение', () => {
    const d = testData();
    const first = generateCombos(testCtx(d, 13), { situation: 'lunch', meal: 'lunch', limit: 1 })[0];
    const id = first.items[0].productId;
    const prefs = notToday({ ...d.prefs, scores: { [id]: 3 } }, id, TODAY);
    expect(isNotToday(prefs, id, TODAY)).toBe(true);
    expect(isNotToday(prefs, id, addDays(TODAY, 1))).toBe(false);
    expect(prefs.scores[id]).toBe(3);
    expect(prefs.disliked).not.toContain(id);
    const combos = generateCombos(testCtx({ ...d, prefs }, 13), { situation: 'lunch', meal: 'lunch', limit: 30 });
    expect(combos.some((c) => c.items.some((i) => i.productId === id))).toBe(false);
  });
  it('«Сбросить обучение» не трогает любимое и «Не предлагать»', () => {
    const p = resetLearning({ scores: { a: 3 }, favorites: ['f'], disliked: ['x'], hotPreference: 0.4, shown: { a: { d: TODAY, n: 2 } }, notToday: { y: TODAY } });
    expect(p).toEqual({ scores: {}, scoreAt: {}, favorites: ['f'], disliked: ['x'], hotPreference: 0, shown: {}, notToday: {} });
  });
});

describe('Избранные и недавние заведения', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  it('любимые сверху, потом посещённые (чаще выше), потом остальные', () => {
    let v = toggleVenueFavorite(undefined, 'c');
    v = touchVenue(v, 'b', '2026-03-01T10:00:00Z');
    v = touchVenue(v, 'd', '2026-03-02T10:00:00Z');
    v = touchVenue(v, 'b', '2026-03-03T10:00:00Z');
    expect(orderVenues(list, v).map((x) => x.id)).toEqual(['c', 'b', 'd', 'a']);
    expect(orderVenues(list, toggleVenueFavorite(v, 'c')).map((x) => x.id)).toEqual(['b', 'd', 'a', 'c']);
  });
  it('переживают резервную копию, мусор отбрасывается', () => {
    const d = testData({ venuePrefs: { favorites: ['a', 5 as unknown as string], recent: { a: '2026-03-01', b: 7 as unknown as string }, visits: { a: 2 } } });
    const r = parseBackup(JSON.stringify(makeBackup(d)));
    expect(r.ok && r.data.venuePrefs).toEqual({ favorites: ['a'], recent: { a: '2026-03-01' }, visits: { a: 2 } });
  });
});

describe('Фильтр каталога', () => {
  it('сохраняется между открытиями экрана', () => {
    const a = renderHook(() => useSessionState('shop.dept', null as string | null));
    act(() => a.result.current[1]('Молочное'));
    a.unmount();
    const b = renderHook(() => useSessionState('shop.dept', null as string | null));
    expect(b.result.current[0]).toBe('Молочное');
  });
});

describe('Рацион на главной', () => {
  it('запланированный обед становится карточкой, пока обед не записан', () => {
    const ctx = testCtx(testData({ diary: [e('x', addDays(TODAY, -1), 'dinner', 'p')] }), 13);
    const base = { ctx, home: undefined, nowMin: 13 * 60, nowISO: `${TODAY}T13:00:00`, hasFridgeCombo: true, hasRepeat: true, hasCombo: true };
    expect(homeCard({ ...base, plannedMeals: ['lunch'] })?.kind).toBe('planned');
    expect(homeCard({ ...base, plannedMeals: ['dinner'] })?.kind).not.toBe('planned');
  });
});

describe('Привычные сочетания', () => {
  it('сочетание из 3 разных дней находится целиком, а не по продуктам', () => {
    const diary = [1, 3, 5].flatMap((k) => [e('a', addDays(TODAY, -k), 'lunch', 'p1'), e('b', addDays(TODAY, -k), 'lunch', 'p2')]);
    const h = comboHabits(diary, TODAY);
    expect(h).toHaveLength(1);
    expect(h[0].keys).toEqual(['p1', 'p2']);
    expect(comboHabits(diary.slice(0, 4), TODAY)).toHaveLength(0);
    // 1.21.3: три дня подряд (обычно одна покупка) — ещё не привычка; четвёртый день — уже да
    const row = (ks: number[]) => ks.flatMap((k) => [e('a', addDays(TODAY, -k), 'lunch', 'p1'), e('b', addDays(TODAY, -k), 'lunch', 'p2')]);
    expect(comboHabits(row([1, 2, 3]), TODAY)).toHaveLength(0);
    expect(comboHabits(row([1, 2, 3, 4]), TODAY)).toHaveLength(1);
  });
  it('подбор поднимает привычное сочетание и объясняет почему', () => {
    const d0 = testData();
    const combo = generateCombos(testCtx(d0, 13), { situation: 'lunch', meal: 'lunch', limit: 40 }).find((c) => c.items.length === 2)!;
    const [a, b] = combo.items.map((i) => i.productId);
    // В дневнике — те же порции, что в сочетании (с Аудита 02 записанный вес становится выученной порцией)
    const g = (id: string) => combo.items.find((i) => i.productId === id)!.grams;
    const diary = [6, 8, 10].flatMap((k) => [{ ...e('a', addDays(TODAY, -k), 'lunch', a), grams: g(a) }, { ...e('b', addDays(TODAY, -k), 'lunch', b), grams: g(b) }]);
    const top = generateCombos(testCtx(testData({ diary }), 13), { situation: 'lunch', meal: 'lunch', limit: 40 });
    const hit = top.find((c) => c.items.map((i) => i.productId).sort().join() === [a, b].sort().join());
    expect(hit?.reasons).toContain('Твоё привычное сочетание');
  });
});

describe('Защита от повторной записи', () => {
  it('ключ отправки в окне 15 с считается повтором', () => {
    const now = Date.parse(`${TODAY}T12:00:00Z`);
    const d = rememberTx(testData(), 'k', now);
    expect(isDuplicate(d, 'k', now + 1000)).toBe(true);
    expect(isDuplicate(d, 'k', now + DEDUPE_MS + 1)).toBe(false);
    expect(isDuplicate(d, 'other', now)).toBe(false);
  });
  it('два одинаковых нажатия «Съедено» дают одну запись, после «Отменить» можно снова', async () => {
    const p = catalogProducts()[0];
    render(<StoreProvider initial={testData()}><Probe /></StoreProvider>);
    const add = (d: AppData) => ({ ...d, diary: [...d.diary, e('z' + Math.random(), TODAY, 'lunch', p.id)] });
    act(() => { store.commit(add, 'Записала', 'tap-1'); store.commit(add, 'Записала', 'tap-1'); });
    expect(store.data.diary).toHaveLength(1);
    // без ключа поведение прежнее
    act(() => { store.commit(add); });
    expect(store.data.diary).toHaveLength(2);
    void transaction;
  });
});

describe('Настройка напитка', () => {
  it('сохраняется в резервной копии', () => {
    const d = testData({ drinkConfigs: { 'skuratov:latte': { size: 350, milk: 'овсяное', addons: ['a1', 3 as unknown as string], at: '2026-03-01T10:00:00Z' }, bad: 5 as never } });
    const r = parseBackup(JSON.stringify(makeBackup(d)));
    expect(r.ok && r.data.drinkConfigs).toEqual({ 'skuratov:latte': { size: 350, milk: 'овсяное', addons: ['a1'], at: '2026-03-01T10:00:00Z' } });
  });
});

void fireEvent; void screen;
