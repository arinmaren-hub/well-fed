// Холодильник: категории как в магазине, поиск по тому, что дома, несколько продуктов — одним приёмом.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { catalogProducts } from '../data/catalog';
import { addToFridge, addProduce } from '../domain/fridge';
import { fridgeCategories, fridgeCategoryOf, orderItems, searchFridge, showCategories } from '../domain/fridgeView';
import { addDays, todayISO } from '../domain/dates';
import { Fridge } from '../screens/Fridge';
import { testData } from './fixtures';
import type { AppData, FridgeItem, Product } from '../domain/types';

beforeEach(() => sessionStorage.clear());
afterEach(() => { cleanup(); sessionStorage.clear(); });

const all = catalogProducts();
const byId = (id: string) => all.find((p) => p.id === id);
const pick = (re: RegExp, cat?: string) => all.find((p) => !p.venue && re.test(p.name) && (!cat || p.category === cat))!;
const yogurt = pick(/^Йогурт/i, 'Молочные продукты');
const mandarin = pick(/мандарин/i, 'Фрукты и ягоды');
const soup = pick(/^Суп/i, 'Супы');
const cutlets = pick(/котлет/i);
const cheese = all.find((p) => !p.venue && p.category === 'Сыры')!;
const fish = all.find((p) => !p.venue && p.category === 'Рыба')!;
const salad = all.find((p) => !p.venue && p.category === 'Салаты')!;
const today = todayISO();
const far = '2099-01-01';

function stock(): FridgeItem[] {
  let f: FridgeItem[] = [];
  for (const p of [yogurt, soup, cutlets, cheese, fish, salad]) f = addToFridge(f, p, 1, today, far);
  f = addProduce(f, mandarin, today, { pieces: 6 }, far);
  return f;
}

describe('Категории и порядок', () => {
  it('категории из каталога, только непустые, с количеством', () => {
    expect(fridgeCategoryOf(yogurt)).toBe('Молочные продукты');
    expect(fridgeCategoryOf(mandarin)).toBe('Фрукты и ягоды');
    expect(fridgeCategoryOf(undefined)).toBe('Другое');
    const cats = fridgeCategories(stock(), byId, today);
    expect(cats.map((c) => c.name)).toContain('Супы');
    expect(cats.every((c) => c.count > 0)).toBe(true);
    expect(cats.map((c) => c.name)).not.toContain('Напитки');
  });
  it('при паре продуктов категорий нет', () => {
    const small = addToFridge(addToFridge([], yogurt, 1, today, far), soup, 1, today, far);
    expect(showCategories(small, byId, today)).toBe(false);
    expect(showCategories(stock(), byId, today)).toBe(true);
  });
  it('скоро истекающее — первым, остальное по алфавиту', () => {
    // Завтра — «скоро» в любое время суток (срок считается по календарю, а «сегодня» приложения начинается в 5:00)
    const soonDate = addDays(today, 1);
    let f = addToFridge([], soup, 1, today, far);
    f = addToFridge(f, yogurt, 1, today, far);
    f = addToFridge(f, cheese, 1, today, soonDate);
    const names = orderItems(f, byId, today).map((x) => x.productId);
    expect(names[0]).toBe(cheese.id);
    const rest = orderItems(f, byId, today).slice(1).map((x) => byId(x.productId)!.name);
    expect([...rest].sort((a, b) => a.localeCompare(b, 'ru'))).toEqual(rest);
  });
});

describe('Поиск по тому, что дома', () => {
  it('«йогурт» и «мандарин» находятся, опечатка и часть слова тоже', () => {
    const f = stock();
    expect(searchFridge(f, 'йогурт', byId).map((x) => x.productId)).toEqual([yogurt.id]);
    expect(searchFridge(f, 'мандарин', byId).map((x) => x.productId)).toEqual([mandarin.id]);
    expect(searchFridge(f, 'мандарины', byId).map((x) => x.productId)).toEqual([mandarin.id]);
    expect(searchFridge(f, 'йогрут', byId).length + searchFridge(f, 'йогу', byId).length).toBeGreaterThan(0);
    // только то, что дома
    expect(searchFridge(f, 'лазанья', byId)).toEqual([]);
  });
});

let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
const mount = (d: AppData) => render(<StoreProvider initial={d}><Probe /><Fridge goShop={() => undefined} /></StoreProvider>);
const search = (q: string) => fireEvent.change(screen.getByRole('searchbox'), { target: { value: q } });
const nameOf = (p: Product) => p.name.split(',')[0].slice(0, 12);

describe('Экран «Что есть дома»', () => {
  it('категории: «Все» и непустые; выбор категории; поиск по всему холодильнику', () => {
    mount(testData({ fridge: stock() }));
    const chips = screen.getByRole('group', { name: 'Категории' });
    expect(within(chips).getByRole('button', { name: /^Все · 7$/ })).toBeTruthy();
    fireEvent.click(within(chips).getByRole('button', { name: /^Супы · 1$/ }));
    expect(document.querySelectorAll('[data-testid="swipe-row"]').length).toBe(1);
    // поиск — по всему холодильнику, даже когда выбрана категория
    search('йогурт');
    const rows = document.querySelectorAll('[data-testid="swipe-row"]');
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain(nameOf(yogurt));
    search('');
    // категория сохранилась после поиска
    expect(within(screen.getByRole('group', { name: 'Категории' })).getByRole('button', { name: /^Супы/ }).getAttribute('aria-pressed')).toBe('true');
  });

  it('йогурт + мандарин одним приёмом: выбор переживает смену поиска, запись списывает и отменяется', async () => {
    mount(testData({ fridge: stock() }));
    search('йогурт');
    fireEvent.click(screen.getByRole('checkbox', { name: /Выбрать «Йогурт/ }));
    search('мандарин');
    fireEvent.click(screen.getByRole('checkbox', { name: /Выбрать «Мандарин/ }));
    search('');
    const btn = screen.getByTestId('multi-eat-button');
    expect(btn.textContent).toMatch(/Выбрано 2 продукта/);
    fireEvent.click(btn);
    const rows = screen.getAllByTestId('multi-eat-row');
    expect(rows).toHaveLength(2);
    // мандарин — штуками, по умолчанию один
    expect(rows.find((r) => r.textContent?.includes('Мандарин'))!.textContent).toMatch(/1 мандарин/);
    const before = store.data.fridge.map((f) => ({ id: f.id, g: f.remainingGrams }));
    fireEvent.click(screen.getByTestId('multi-eat-record'));
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(store.data.diary.map((e) => e.productId).sort()).toEqual([yogurt.id, mandarin.id].sort());
    expect(store.data.diary.every((e) => e.nutrients.kcal >= 0 && e.source === 'fridge')).toBe(true);
    const mand = store.data.fridge.find((f) => f.productId === mandarin.id)!;
    expect(mand.remainingGrams).toBeLessThan(before.find((b) => b.id === mand.id)!.g);
    expect(store.data.fridge.some((f) => f.productId === yogurt.id)).toBe(false);
    expect(screen.queryByTestId('multi-eat-button')).toBeNull();
    // точная отмена
    const t = store.toasts.find((x) => x.text.startsWith('Записала вместе'))!;
    act(() => t.undo!());
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(store.data.diary).toHaveLength(0);
    expect(store.data.fridge.map((f) => ({ id: f.id, g: f.remainingGrams }))).toEqual(before);
  });

  it('выбор сам ничего не записывает; одиночное «Съедено» остаётся', () => {
    mount(testData({ fridge: stock() }));
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    expect(store.data.diary).toHaveLength(0);
    expect(screen.getAllByRole('button', { name: 'Съедено' }).length).toBeGreaterThan(3);
  });

  it('выбранное → «Это одно блюдо»: быстрый ввод с теми же продуктами, название и доля работают', async () => {
    mount(testData({ fridge: stock() }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Выбрать «Йогурт/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Выбрать «Мандарин/ }));
    fireEvent.click(screen.getByTestId('multi-eat-button'));
    fireEvent.click(screen.getByTestId('multi-as-dish'));
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(screen.queryByTestId('multi-eat-record')).toBeNull();
    expect(screen.getByTestId('quick-record')).toBeTruthy();
    fireEvent.click(screen.getByTestId('dish-more'));
    fireEvent.click(screen.getByTestId('dish-name-link'));
    fireEvent.change(screen.getByLabelText('Название блюда'), { target: { value: 'Йогурт с мандарином' } });
    fireEvent.click(screen.getByTestId('quick-record'));
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    expect(store.data.diary.map((e) => e.productId).sort()).toEqual([yogurt.id, mandarin.id].sort());
    expect(store.data.dishes?.[0]?.name).toBe('Йогурт с мандарином');
    expect(store.data.fridge.some((f) => f.productId === yogurt.id)).toBe(false);
  });
});
