// Главная по контексту: «Как обычно» за 7 дней, «Рада тебя видеть» после паузы, свежие запасы, списание при «Съедено».
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { Today } from '../screens/Today';
import { ProductSheet } from '../ui/ProductSheet';
import { addToFridge, diaryEntryFor, freshStock } from '../domain/fridge';
import { addDays } from '../domain/dates';
import { todayInsights } from '../recommend/insights';
import { catalogProducts } from '../data/catalog';
import { testCtx, testData, TODAY } from './fixtures';
import type { AppData } from '../domain/types';

let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
const mount = (d: AppData) => render(<StoreProvider initial={d}><Probe /><Today openEat={() => undefined} go={() => undefined} /></StoreProvider>);
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(`${TODAY}T08:30:00`)); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const meals = catalogProducts().filter((p) => p.role === 'meal' && !p.venue && !/молок|сыр|орех/i.test(p.name));

describe('Главная по контексту', () => {
  it('привычный завтрак (3 своих дня за 30) предлагается «Как обычно» и записывается одним нажатием', async () => {
    const p = catalogProducts().find((x) => x.role === 'breakfast' && !x.venue)!;
    mount(testData({ diary: [3, 5, 8].map((n) => ({ ...diaryEntryFor(p, p.packageWeight, addDays(TODAY, -n), 'breakfast'), time: '08:00', origin: 'independent' as const })) }));
    const btn = await screen.findByRole('button', { name: 'Как обычно' });
    fireEvent.click(btn);
    await waitFor(() => expect(store.data.diary.filter((e) => e.date === TODAY)).toHaveLength(1));
  });
  it('«Рада тебя видеть» — только если приложение не открывали 2+ дня', async () => {
    mount(testData({ personal: { seenAt: addDays(TODAY, -4) } }));
    expect(await screen.findByText('Рада тебя видеть. Чем сегодня помочь?')).toBeTruthy();
    await waitFor(() => expect(store.data.personal?.seenAt).toBe(TODAY));
    cleanup();
    mount(testData({ personal: { seenAt: addDays(TODAY, -1) } }));
    await screen.findByRole('navigation', { name: 'Основные действия' });
    expect(screen.queryByText(/Рада тебя видеть/)).toBeNull();
  });
});

describe('Устаревшие запасы', () => {
  it('«ничего докупать не нужно» не опирается на продукты, купленные две недели назад', () => {
    const old = meals.slice(0, 3).reduce((f, p) => addToFridge(f, p, 1, addDays(TODAY, -14)), [] as AppData['fridge']);
    expect(freshStock(old, TODAY)).toHaveLength(0);
    expect(todayInsights(testCtx(testData({ fridge: old }), 13)).find((i) => i.id === 'fridge')).toBeUndefined();
    // но сами продукты не удалены и не считаются съеденными
    expect(old.every((f) => f.remainingGrams > 0)).toBe(true);
  });
  it('с точным сроком годности продукт по-прежнему считается домашним', () => {
    const f = addToFridge([], meals[0], 1, addDays(TODAY, -14), addDays(TODAY, 5));
    expect(freshStock(f, TODAY)).toHaveLength(1);
  });
});

describe('Целостность данных', () => {
  it('«Съедено» из поиска списывает продукт из холодильника', async () => {
    vi.useRealTimers();
    const p = meals[0];
    const today = (await import('../domain/dates')).todayISO();
    render(<StoreProvider initial={testData({ fridge: addToFridge([], p, 1, today) })}><Probe /><ProductSheet p={p} onClose={() => undefined} /></StoreProvider>);
    fireEvent.click(screen.getByRole('button', { name: /^(Съедено|Выпито)$/ }));
    await waitFor(() => expect(store.data.diary).toHaveLength(1));
    expect(store.data.fridge.reduce((s, f) => s + f.remainingGrams, 0)).toBeLessThan(p.packageWeight);
  });
});
