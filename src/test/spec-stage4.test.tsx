// Сводная спецификация, этап 4: запасы («Выбросил», проверка), привычки и «Как обычно», магазин по сценарию,
// гибкий план, поиск с опечатками.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { transaction } from '../app/transaction';
import { catalogProducts } from '../data/catalog';
import { addDays } from '../domain/dates';
import { addToFridge, removeFromFridge, setRemaining, stockReviewCandidates } from '../domain/fridge';
import { searchProducts } from '../domain/search';
import { clearAll, loadData } from '../db/storage';
import { analyzeCart, SCENARIO_LABEL } from '../recommend/cart';
import { moveToNextDay, toggleAway } from '../recommend/flexPlan';
import { habits, HABIT_MIN_DAYS } from '../recommend/habits';
import { generatePlan, shoppingList } from '../recommend/planner';
import { chains, productFor } from '../recommend/venueCombo';
import { RestaurantSheet } from '../screens/Restaurant';
import { searchMenu } from '../screens/ChainVenue';
import { testCtx, testData, TODAY } from './fixtures';
import type { DiaryEntry } from '../domain/types';

const products = catalogProducts();
const food = products.find((p) => p.role === 'meal' && !p.venue && p.packageWeight >= 200)!;
let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
beforeEach(async () => { await clearAll(); await loadData(); });
afterEach(() => cleanup());

describe('Запасы', () => {
  const fridge = addToFridge([], food, 2, TODAY, addDays(TODAY, 3));
  it('«Выбросил» убирает продукт и не трогает дневник; «Отменить» возвращает', () => {
    const d = testData({ fridge });
    const next = { ...d, fridge: removeFromFridge(d.fridge, fridge[0].id) };
    expect(next.fridge).toHaveLength(1);
    expect(next.diary).toEqual(d.diary);
    const t = transaction(d, next, 'tx');
    expect(t.undo(t.next).fridge).toEqual(d.fridge);
  });
  it('остаток не бывает отрицательным или больше упаковки, ноль убирает продукт', () => {
    expect(setRemaining(fridge, fridge[0].id, -50, TODAY).map((f) => f.id)).not.toContain(fridge[0].id);
    expect(setRemaining(fridge, fridge[0].id, 99999, TODAY)[0].remainingGrams).toBe(food.packageWeight);
    const half = setRemaining(fridge, fridge[0].id, food.packageWeight / 2, TODAY)[0];
    expect(half).toMatchObject({ opened: true, checkedAt: TODAY });
    expect(setRemaining(fridge, fridge[0].id, Number.NaN, TODAY)).toHaveLength(1);
  });
  it('проверяем только давно не подтверждённые продукты', () => {
    const old = addToFridge([], food, 1, addDays(TODAY, -6), addDays(TODAY, 3));
    const fresh = addToFridge([], food, 1, addDays(TODAY, -1), addDays(TODAY, 3));
    expect(stockReviewCandidates([...old, ...fresh], TODAY).map((f) => f.id)).toEqual([old[0].id]);
    const checked = setRemaining(old, old[0].id, 100, TODAY);
    expect(stockReviewCandidates(checked, TODAY)).toHaveLength(0);
  });
});

describe('Привычки', () => {
  const e = (date: string, productId: string | null, name = 'x', source: DiaryEntry['source'] = 'catalog'): DiaryEntry => ({
    id: `${date}-${productId}-${name}`, date, time: '12:00', meal: 'lunch', productId, name, grams: 100,
    nutrients: { kcal: 300, protein: 20, fat: 10, carbs: 30, fiber: null }, approximate: false, source,
  });
  it('привычка: не меньше 3 разных дней за 30 дней, только подтверждённые записи', () => {
    expect(HABIT_MIN_DAYS).toBe(3);
    const two = [e(TODAY, 'a'), e(addDays(TODAY, -1), 'a'), e(addDays(TODAY, -1), 'a')];
    expect(habits(two, TODAY)).toHaveLength(0);
    const three = [...two, e(addDays(TODAY, -5), 'a')];
    expect(habits(three, TODAY).map((h) => [h.key, h.days])).toEqual([['a', 3]]);
    const tooOld = [e(TODAY, 'b'), e(addDays(TODAY, -10), 'b'), e(addDays(TODAY, -40), 'b')];
    expect(habits(tooOld, TODAY)).toHaveLength(0);
    const skips = [e(TODAY, null, 'Обед', 'skip'), e(addDays(TODAY, -1), null, 'Обед', 'skip'), e(addDays(TODAY, -2), null, 'Обед', 'skip')];
    expect(habits(skips, TODAY)).toHaveLength(0);
  });

  it('«Как обычно» в кафе появляется после 3 дней и ничего не записывает само', async () => {
    const vit = chains().find((c) => c.id === 'vkusnoitochka')!;
    const item = vit.items.find((i) => i.variants[0].productId && productFor(products, i.variants[0]) && i.variants[0].status !== 'conflict' && i.variants[0].status !== 'review')!;
    const p = productFor(products, item.variants[0])!;
    const diary = [0, -2, -6].map((k) => e(addDays(new Date().toISOString().slice(0, 10), k), p.id, p.name));
    render(<StoreProvider initial={testData({ diary })}><Probe /><RestaurantSheet onClose={() => undefined} /></StoreProvider>);
    fireEvent.click(screen.getByRole('button', { name: /^Вкусно — и точка/ }));
    const usual = screen.getByRole('region', { name: 'Как обычно' });
    expect(within(usual).getByText(item.name)).toBeTruthy();
    expect(store.data.diary).toHaveLength(3);
    act(() => { fireEvent.click(within(usual).getAllByRole('button')[0]); });
    await waitFor(() => expect(store.data.diary).toHaveLength(4));
  });
});

describe('Магазин по сценарию', () => {
  it('есть «Купить на сегодня / на завтра / На несколько дней / Просто выбираю»', () => {
    expect(Object.values(SCENARIO_LABEL)).toEqual(expect.arrayContaining(['Купить на сегодня', 'Купить на завтра', 'На несколько дней', 'Просто выбираю']));
  });
  it('«Давай сегодня ничего не докупать» — только если хватает подтверждённых запасов', () => {
    const meals = products.filter((p) => p.role === 'meal' && !p.venue).slice(0, 8);
    let fridge = meals.reduce((f, p) => addToFridge(f, p, 1, TODAY, addDays(TODAY, 3)), [] as ReturnType<typeof addToFridge>);
    const ctx = testCtx(testData({ fridge }), 9);
    const a = analyzeCart(ctx, [], 'day', 'lunch');
    const enough = fridge.length > 0 && a.summary.startsWith('Давай сегодня ничего не докупать');
    // если вдруг 8 блюд не покрыли день, фраза не должна появиться
    const kcal = fridge.reduce((s, f) => s + (products.find((p) => p.id === f.productId)!.per100.kcal! * f.remainingGrams) / 100, 0);
    expect(!!enough).toBe(kcal >= ctx.profile.calorieTarget * 0.9);
    // просроченное не считается
    fridge = fridge.map((f) => ({ ...f, expiresAt: addDays(TODAY, -1) }));
    const b = analyzeCart(testCtx(testData({ fridge }), 9), [], 'day', 'lunch');
    expect(b.summary).not.toMatch(/ничего не докупать/);
  });
  it('«Купить на завтра» не считает то, что испортится к завтра', () => {
    const fridge = addToFridge([], food, 6, TODAY, TODAY);
    const a = analyzeCart(testCtx(testData({ fridge }), 9), [], 'tomorrow', 'lunch');
    expect(a.summary).not.toMatch(/ничего не докупать/);
  });
});

describe('Гибкий план', () => {
  const ctx = testCtx(testData(), 8);
  const { plan } = generatePlan(ctx, { startDate: TODAY, days: 2, mealsPerDay: 3, snacks: false, respectEaten: true });
  it('«Поем вне дома»: продукты этого приёма не попадают в покупки, остальное не меняется', () => {
    const away = toggleAway(plan, 0, 1);
    expect(away.days[0].meals[1].away).toBe(true);
    expect(away.days[1]).toBe(plan.days[1]);
    const before = shoppingList(products, plan, [], TODAY).reduce((s, l) => s + l.neededGrams, 0);
    const after = shoppingList(products, away, [], TODAY).reduce((s, l) => s + l.neededGrams, 0);
    expect(after).toBeLessThan(before);
    expect(toggleAway(away, 0, 1).days[0].meals[1].away).toBe(false);
  });
  it('«Не сегодня»: приём переезжает на завтра, завтрашний такой же не теряется, другие дни не трогаем', () => {
    const m = plan.days[0].meals[0];
    const moved = moveToNextDay(plan, 0, 0);
    expect(moved.days[0].meals).toHaveLength(plan.days[0].meals.length - 1);
    expect(moved.days[1].meals.at(-1)!.items).toEqual(m.items);
    // Аудит R14: раньше завтрашний такой же приём молча заменялся
    expect(moved.days[1].meals).toHaveLength(plan.days[1].meals.length + 1);
    for (const x of plan.days[1].meals) expect(moved.days[1].meals).toContainEqual(x);
  });
  it('«Отменить» возвращает план', () => {
    const d = testData({ plan });
    const t = transaction(d, { ...d, plan: moveToNextDay(plan, 0, 0) }, 'tx');
    expect(t.undo(t.next).plan).toBe(plan);
  });
});

describe('Поиск с опечатками и синонимами', () => {
  const hit = (q: string, re: RegExp) => searchProducts(products, q).slice(0, 10).some((p) => re.test(p.name.toLowerCase()));
  it('находит при одной опечатке', () => {
    expect(hit('сырнеки', /сырник/)).toBe(true);
    expect(hit('лазанъя', /лазань/)).toBe(true);
  });
  it('разговорные названия', () => {
    expect(hit('курица', /кур|цыпл/)).toBe(true);
    expect(hit('гречка', /греч/)).toBe(true);
  });
  it('точные совпадения выше опечаток, мусор не находится', () => {
    expect(searchProducts(products, 'qqqqqq')).toHaveLength(0);
    const r = searchProducts(products, 'сырники');
    expect(r[0].name.toLowerCase()).toMatch(/сырник/);
  });
  it('меню кафе: опечатка', () => {
    const vit = chains().find((c) => c.id === 'vkusnoitochka')!;
    expect(searchMenu(vit.items, 'картофл фри').length).toBeGreaterThan(0);
    expect(searchMenu(vit.items, 'наггетсы').concat(searchMenu(vit.items, 'нагетсы')).length).toBeGreaterThan(0);
  });
});
