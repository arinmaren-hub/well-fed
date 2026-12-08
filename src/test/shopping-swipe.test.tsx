// Список покупок: свайп слева направо убирает позицию, «Вернуть» возвращает,
// убранное не возвращается само после пересборки рациона и перезагрузки,
// холодильник, дневник, покупки и вкусы не меняются.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { catalogProducts } from '../data/catalog';
import { todayISO } from '../domain/dates';
import { displayName } from '../domain/nutrition';
import { migrate } from '../domain/data';
import { addToShopping, REMOVED_KEEP, removeFromShopping, restoreToShopping, shoppingSummary } from '../domain/shopping';
import { clearAll, loadData } from '../db/storage';
import { EDGE_PX, lockAxis, releaseAction, REVEAL_PX } from '../ui/SwipeRow';
import { ShoppingList, useMissingFromPlan, useShoppingList } from '../ui/ShoppingList';
import { testData } from './fixtures';
import type { AppData, Plan } from '../domain/types';

const priced = catalogProducts().filter((p) => !p.venue && p.price != null && p.packageWeight > 0);
const [a, b, c] = priced;
const today = todayISO();
const plan = (ids: string[]): Plan => ({ createdAt: today, days: [{ date: today, meals: [{ meal: 'lunch', items: ids.map((productId) => ({ productId, grams: 50 })) }] }] });

let store!: ReturnType<typeof useStore>;
let visible: string[] = [];
let missing = new Set<string>();
function Probe() {
  const s = useStore();
  const list = useShoppingList();
  const m = useMissingFromPlan();
  useEffect(() => { store = s; visible = list.filter((l) => l.packs > 0).map((l) => l.productId); missing = m; });
  return null;
}
const mount = (d: AppData) => render(<StoreProvider initial={d}><Probe /><ShoppingList /></StoreProvider>);
const rowOf = (name: string) => screen.getAllByTestId('swipe-row').find((r) => r.textContent?.includes(name))!;
const swipe = (el: HTMLElement, from: [number, number], to: [number, number]) => {
  fireEvent.pointerDown(el, { pointerId: 1, clientX: from[0], clientY: from[1], button: 0, pointerType: 'touch' });
  fireEvent.pointerMove(el, { pointerId: 1, clientX: (from[0] + to[0]) / 2, clientY: (from[1] + to[1]) / 2, pointerType: 'touch' });
  fireEvent.pointerMove(el, { pointerId: 1, clientX: to[0], clientY: to[1], pointerType: 'touch' });
  fireEvent.pointerUp(el, { pointerId: 1, clientX: to[0], clientY: to[1], pointerType: 'touch' });
};
/** Касание: палец опустился и поднялся на месте, затем «клик» */
const tap = (el: HTMLElement) => {
  fireEvent.pointerDown(el, { pointerId: 2, clientX: 100, clientY: 100, button: 0, pointerType: 'touch' });
  fireEvent.pointerUp(el, { pointerId: 2, clientX: 100, clientY: 100, pointerType: 'touch' });
  fireEvent.click(el);
};
const name = (p: typeof a) => displayName(p);

beforeEach(async () => {
  await clearAll(); await loadData();
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return 320; } });
});
afterEach(() => cleanup());

describe('Жест', () => {
  it('вертикальная прокрутка и диагональ не становятся свайпом', () => {
    expect(lockAxis(3, 4)).toBeNull();
    expect(lockAxis(4, 40)).toBe('v');
    expect(lockAxis(30, 25)).toBe('v');
    expect(lockAxis(40, 5)).toBe('h');
  });
  it('частичный свайп открывает «Убрать», полный — убирает', () => {
    expect(releaseAction(20, 320)).toBe('close');
    expect(releaseAction(REVEAL_PX, 320)).toBe('open');
    expect(releaseAction(200, 320)).toBe('remove');
    expect(releaseAction(200, 0)).toBe('open');
  });
});

describe('Данные', () => {
  const base = testData({ plan: plan([a.id, b.id]), shoppingExtra: [{ productId: a.id, grams: 30 }, { productId: c.id, grams: 30 }], shoppingChecked: [a.id] });
  it('убирает только из списка: холодильник, дневник, покупки, вкусы и рацион не меняются', () => {
    const { next } = removeFromShopping(base, a.id);
    expect(next.shoppingRemoved).toEqual([a.id]);
    expect(next.shoppingChecked).toEqual([]);
    expect(next.shoppingExtra.map((x) => x.productId)).toEqual([c.id]);
    for (const k of ['fridge', 'diary', 'purchases', 'prefs', 'plan', 'recLog', 'savedDays'] as const) expect(next[k]).toBe(base[k]);
  });
  it('«Вернуть» восстанавливает ровно убранное и не трогает сделанное после', () => {
    const r = removeFromShopping(base, a.id);
    const later = addToShopping(r.next, [{ productId: b.id, grams: 10 }]);
    const back = r.undo(later);
    expect(back.shoppingRemoved).toEqual([]);
    expect(back.shoppingChecked).toEqual([a.id]);
    expect(back.shoppingExtra.map((x) => x.productId).sort()).toEqual([c.id, b.id, a.id].sort());
  });
  it('явное «В список покупок» и «Вернуть в покупки» снимают отметку', () => {
    const { next } = removeFromShopping(base, b.id);
    expect(addToShopping(next, [{ productId: b.id, grams: 10 }]).shoppingRemoved).toEqual([]);
    expect(restoreToShopping(next, b.id).shoppingRemoved).toEqual([]);
  });
  it('отметок не больше предела; повреждённое значение не ломает загрузку', () => {
    let d = base;
    for (let i = 0; i < REMOVED_KEEP + 5; i++) d = removeFromShopping(d, `x${i}`).next;
    expect(d.shoppingRemoved).toHaveLength(REMOVED_KEEP);
    expect(migrate({ ...base, shoppingRemoved: 'oops' }).shoppingRemoved).toEqual([]);
    expect(migrate({ ...base, shoppingRemoved: [a.id, 5] }).shoppingRemoved).toEqual([a.id]);
    expect(migrate({ ...base, shoppingRemoved: undefined }).shoppingRemoved).toBeUndefined();
  });
  it('итог: сколько осталось и сколько стоит', () => {
    const s = shoppingSummary([
      { productId: 'p1', name: '', neededGrams: 1, haveGrams: 0, packs: 2, price: 100 },
      { productId: 'p2', name: '', neededGrams: 1, haveGrams: 0, packs: 1, price: null },
      { productId: 'p3', name: '', neededGrams: 1, haveGrams: 0, packs: 0, price: 50 },
    ], ['p1']);
    expect(s).toEqual({ total: 2, left: 1, cost: 200, unpriced: 1 });
  });
});

describe('Список покупок', () => {
  it('частичный свайп открывает «Убрать»; нажатие по открытой строке закрывает её, а не отмечает', () => {
    mount(testData({ plan: plan([a.id, b.id]) }));
    const row = rowOf(name(a));
    swipe(row, [60, 100], [60 + REVEAL_PX, 104]);
    expect(row.className).toContain('open');
    tap(within(row).getByRole('checkbox'));
    expect(row.className).not.toContain('open');
    expect(store.data.shoppingChecked).toEqual([]);
    expect(visible).toContain(a.id);
  });

  it('кнопка «Убрать» убирает, показывает «Убрала из списка» с «Вернуть», итог пересчитан сразу', async () => {
    mount(testData({ plan: plan([a.id, b.id]) }));
    const before = screen.getByTestId('shopping-summary').textContent!;
    expect(before).toContain('из 2');
    const row = rowOf(name(a));
    swipe(row, [60, 100], [60 + REVEAL_PX, 100]);
    tap(within(row).getByText('Убрать'));
    expect(visible).not.toContain(a.id);
    expect(screen.getByTestId('shopping-summary').textContent).toContain('из 1');
    expect(screen.getByTestId('shopping-summary').textContent).toContain(`${(b.price! * Math.ceil(50 / b.packageWeight - 1e-6)).toLocaleString('ru-RU')} ₽`);
    await waitFor(() => expect(store.toasts.map((t) => t.text)).toContain('Убрала из списка'));
    const t = store.toasts.find((x) => x.text === 'Убрала из списка')!;
    expect(t.undoLabel).toBe('Вернуть');
    // холодильник, дневник и вкусы не тронуты
    expect(store.data.fridge).toEqual([]); expect(store.data.diary).toEqual([]); expect(store.data.prefs.scores).toEqual({});
    act(() => t.undo!());
    expect(visible).toContain(a.id);
    expect(store.data.shoppingRemoved).toEqual([]);
  });

  it('полный свайп убирает сразу', () => {
    mount(testData({ plan: plan([a.id, b.id]) }));
    swipe(rowOf(name(a)), [40, 100], [300, 102]);
    expect(visible).toEqual([b.id]);
  });

  it('вертикальная прокрутка и касание у левого края экрана ничего не убирают', () => {
    mount(testData({ plan: plan([a.id, b.id]) }));
    swipe(rowOf(name(a)), [60, 100], [90, 400]);
    swipe(rowOf(name(a)), [EDGE_PX - 10, 100], [310, 100]);
    expect(visible.sort()).toEqual([a.id, b.id].sort());
    expect(rowOf(name(a)).className).not.toContain('open');
  });

  it('без жеста: кнопка «Убрать «…» из списка» доступна диктору и клавиатуре', () => {
    mount(testData({ plan: plan([a.id]) }));
    const btn = screen.getByRole('button', { name: new RegExp(`Убрать «.*» из списка`) });
    act(() => btn.focus());
    expect(rowOf(name(a)).className).toContain('open');
    fireEvent.click(btn);
    expect(visible).toEqual([]);
  });

  it('убранное не возвращается после пересборки рациона, перезагрузки и офлайна; в рационе помечено «нет»', async () => {
    mount(testData({ plan: plan([a.id, b.id]) }));
    fireEvent.click(within(rowOf(name(a))).getByRole('button', { name: /Убрать/ }));
    expect(missing.has(a.id)).toBe(true);
    // пересборка рациона: тот же продукт снова в плане, план сохранён целиком
    act(() => store.update((d) => ({ ...d, plan: plan([a.id, c.id]), shoppingChecked: [] })));
    expect(visible).not.toContain(a.id);
    expect(store.data.plan!.days[0].meals[0].items.map((i) => i.productId)).toContain(a.id);
    // запись на устройство и повторная загрузка (как после перезапуска без сети)
    await waitFor(async () => expect((await loadData()).shoppingRemoved).toEqual([a.id]));
    cleanup();
    mount(await loadData());
    expect(visible).not.toContain(a.id);
    expect(visible).toContain(c.id);
    expect(missing.has(a.id)).toBe(true);
  });
});
