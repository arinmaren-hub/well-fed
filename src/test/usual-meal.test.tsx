// 1.41.1, инцидент 2026-12-13: «Ужин как обычно?» скопировал в сегодня ужин из 15 блюд (≈4300 ккал).
// «Как обычно» — только обычный приём; в «Исправить» можно убрать весь приём за сегодня с отменой.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { Today } from '../screens/Today';
import { diaryEntryFor } from '../domain/fridge';
import { addDays } from '../domain/dates';
import { isOrdinaryMeal, usualMealEntries } from '../domain/usualMeal';
import { catalogProducts } from '../data/catalog';
import { testData, TODAY } from './fixtures';
import type { AppData, DiaryEntry } from '../domain/types';

let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
const mount = (d: AppData) => render(<StoreProvider initial={d}><Probe /><Today openEat={() => undefined} go={() => undefined} /></StoreProvider>);
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(`${TODAY}T19:40:00`)); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const meals = catalogProducts().filter((p) => p.role === 'meal' && !p.venue && p.packageWeight > 0 && (p.per100?.kcal ?? 0) > 50);
const dinner = (date: string, n: number, dup = false): DiaryEntry[] =>
  Array.from({ length: n }, (_, i) => ({ ...diaryEntryFor(meals[dup && i === 1 ? 0 : i], meals[i].packageWeight, date, 'dinner'), time: '20:00' }));

describe('«Как обычно» — только обычный приём', () => {
  it('огромный ужин из 15 блюд не считается обычным и не предлагается', () => {
    const big = dinner(addDays(TODAY, -1), 15);
    expect(isOrdinaryMeal(big, 1450)).toBe(false);
    expect(usualMealEntries(big, 'dinner', TODAY, 1450)).toEqual([]);
  });
  it('повторы одного блюда — не обычный приём', () => {
    expect(isOrdinaryMeal(dinner(TODAY, 2, true), 5000)).toBe(false);
  });
  it('если вчерашний ужин огромный, берётся привычный обычный (3 своих дня), последний из них', () => {
    const ok = [5, 4, 3].map((n) => dinner(addDays(TODAY, -n), 1).map((e) => ({ ...e, origin: 'independent' as const })));
    const got = usualMealEntries([...ok.flat(), ...dinner(addDays(TODAY, -1), 15)], 'dinner', TODAY, 2000);
    expect(got.map((e) => e.id)).toEqual(ok[2].map((e) => e.id));
  });
  it('на главной нет «Как обычно» для огромного ужина, и сегодня ничего не записывается само', async () => {
    mount(testData({ diary: dinner(addDays(TODAY, -1), 15) }));
    await screen.findByRole('navigation', { name: 'Основные действия' });
    expect(screen.queryByRole('button', { name: 'Как обычно' })).toBeNull();
    expect(store.data.diary.filter((e) => e.date === TODAY)).toHaveLength(0);
  });
});

describe('Убрать весь приём за сегодня', () => {
  it('убирает только сегодняшний ужин, другое не трогает, и отменяется', async () => {
    const lunch = { ...diaryEntryFor(meals[20], meals[20].packageWeight, TODAY, 'lunch'), time: '13:00' };
    const yesterday = dinner(addDays(TODAY, -1), 2);
    const wrong = dinner(TODAY, 6);
    const fridge = [{ id: 'f1', productId: meals[0].id, remainingGrams: 300, addedAt: TODAY } as unknown as AppData['fridge'][number]];
    mount(testData({ diary: [...yesterday, lunch, ...wrong], fridge }));
    fireEvent.click(await screen.findByRole('button', { name: 'Исправить' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Убрать весь ужин' }));
    await waitFor(() => expect(store.data.diary.filter((e) => e.date === TODAY && e.meal === 'dinner')).toHaveLength(0));
    expect(store.data.diary.map((e) => e.id).sort()).toEqual([...yesterday, lunch].map((e) => e.id).sort());
    expect(store.data.fridge).toEqual(fridge);
    await waitFor(() => expect(store.toasts.some((t) => t.text === 'Ужин убран' && t.undo)).toBe(true));
    store.toasts.find((t) => t.text === 'Ужин убран')!.undo!();
    await waitFor(() => expect(store.data.diary).toHaveLength(9));
  });
});
