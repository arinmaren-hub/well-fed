// Корзина: без суммарных калорий, «Корзина · N товаров», закреплённая кнопка «Куплено, в холодильник»,
// свайп вниз за шапку закрывает окно, прокрутка списка — нет; закрытие не теряет корзину; покупка → холодильник без дневника.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { catalogProducts } from '../data/catalog';
import { Shop, basketCounts, basketSummary } from '../screens/Shop';
import { Sheet, shouldDismiss } from '../ui/Sheet';
import { testData } from './fixtures';
import type { AppData, CartLine } from '../domain/types';

afterEach(() => { cleanup(); vi.useRealTimers(); });

const shopItems = catalogProducts().filter((p) => !p.venue && p.packageWeight > 0 && p.availability !== 'discontinued');
const cartOf = (n: number, packs = 1): CartLine[] => shopItems.slice(0, n).map((p, i) => ({ key: 'k' + i, productId: p.id, packs, grams: p.packageWeight * packs }));

let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
const mountShop = (d: AppData) => render(<StoreProvider initial={d}><Probe /><Shop go={() => undefined} /></StoreProvider>);

const drag = (el: Element, dy: number, ms = 400) => {
  const t0 = 1000;
  fireEvent.pointerDown(el, { pointerId: 1, clientY: 100, button: 0, pointerType: 'touch', timeStamp: t0 });
  fireEvent.pointerMove(el, { pointerId: 1, clientY: 100 + dy / 2, pointerType: 'touch' });
  fireEvent.pointerMove(el, { pointerId: 1, clientY: 100 + dy, pointerType: 'touch' });
  fireEvent(el, Object.assign(new MouseEvent('pointerup', { bubbles: true, clientY: 100 + dy }), { pointerId: 1, pointerType: 'touch' }));
  void ms;
};

describe('Счётчики корзины', () => {
  it('склонение и различие товаров, упаковок и цены', () => {
    const P = (price: number | null) => ({ price } as never);
    const prod = (id: string) => (id === 'x' ? P(100) : id === 'y' ? P(null) : P(50));
    expect(basketSummary(basketCounts([{ key: '1', productId: 'x', packs: 3, grams: 1 }], prod))).not.toContain('₽');
    expect(basketSummary(basketCounts([{ key: '1', productId: 'x', packs: 1, grams: 1 }], prod))).toBe('1 товар');
    expect(basketSummary(basketCounts([{ key: '1', productId: 'x', packs: 2, grams: 1 }, { key: '2', productId: 'y', packs: 1, grams: 1 }], prod))).toBe('2 товара · 3 упаковки');
    const many = Array.from({ length: 31 }, (_, i) => ({ key: String(i), productId: 'z', packs: 1, grams: 1 }));
    expect(basketSummary(basketCounts(many, prod))).toBe('31 товар');
    expect(basketSummary(basketCounts(many.slice(0, 5), prod))).toMatch(/^5 товаров/);
    expect(basketSummary(basketCounts(many.slice(0, 22), prod))).toMatch(/^22 товара/);
  });

  it('порог закрытия свайпом', () => {
    expect(shouldDismiss(30, 400, 800)).toBe(false);
    expect(shouldDismiss(150, 600, 800)).toBe(false);
    expect(shouldDismiss(220, 600, 800)).toBe(true);
    expect(shouldDismiss(60, 50, 800)).toBe(true); // быстрый рывок
    expect(shouldDismiss(-50, 50, 800)).toBe(false);
  });
});

describe('Нижнее окно: свайп вниз', () => {
  it('длинный свайп за шапку закрывает, короткий — нет, свайп по содержимому — нет', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<Sheet title="Тест" onClose={onClose} footer={<button>Ок</button>}><div data-testid="content">Список</div></Sheet>);
    const head = screen.getByTestId('sheet-handle');
    drag(head, 30);
    act(() => { vi.advanceTimersByTime(400); });
    expect(onClose).not.toHaveBeenCalled();
    drag(screen.getByTestId('content'), 400);
    act(() => { vi.advanceTimersByTime(400); });
    expect(onClose).not.toHaveBeenCalled();
    drag(head, 400);
    act(() => { vi.advanceTimersByTime(400); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('кнопки — вне прокручиваемой области, крестик работает', () => {
    const onClose = vi.fn();
    render(<Sheet title="Тест" onClose={onClose} footer={<button>Ок</button>}><div>Список</div></Sheet>);
    const foot = document.querySelector('.sheet-foot')!;
    expect(foot.closest('.sheet-body')).toBeNull();
    expect(within(foot as HTMLElement).getByText('Ок')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('Корзина в «Магазине»', () => {
  for (const n of [1, 10, 31, 100]) {
    it(`${n} товаров: без суммарных калорий, кнопка «Куплено, в холодильник» закреплена`, () => {
      mountShop(testData({ cart: cartOf(n) }));
      const btn = screen.getByTestId('basket-button');
      expect(btn.textContent).toMatch(new RegExp(`Корзина · ${n} товар`));
      expect(btn.textContent).not.toMatch(/ккал|разобрать/);
      expect(screen.queryByText(/В корзине \d+ шт/)).toBeNull();
      fireEvent.click(btn);
      const sheet = document.querySelector('.sheet')!;
      expect(sheet.querySelector('.sheet-foot [data-testid="basket-bought"]')?.textContent).toMatch('Куплено, в холодильник');
      expect(sheet.querySelector('.sheet-body [data-testid="basket-bought"]')).toBeNull();
      expect(screen.getByTestId('basket-summary').textContent).toMatch(new RegExp(`^${n} товар`));
      // в обычной покупке: ни суммарных, ни построчных калорий, ни «Съесть»
      expect(sheet.querySelector('.sheet-body')!.textContent).not.toMatch(/Съесть:|\d+ ккал · \d+ г белка/);
      expect(screen.queryByRole('group', { name: 'Приём пищи' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Половина' })).toBeNull();
    });
  }

  it('закрыть и открыть заново: корзина на месте', () => {
    mountShop(testData({ cart: cartOf(3) }));
    fireEvent.click(screen.getByTestId('basket-button'));
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    expect(document.querySelector('.sheet')).toBeNull();
    expect(store.data.cart).toHaveLength(3);
    fireEvent.click(screen.getByTestId('basket-button'));
    expect(screen.getByTestId('basket-summary').textContent).toMatch(/^3 товара/);
  });

  it('«Куплено, в холодильник»: в холодильник, дневник пуст, двойное нажатие не дублирует, «Отменить» возвращает', async () => {
    const d = testData({ cart: cartOf(2, 2) });
    mountShop(d);
    fireEvent.click(screen.getByTestId('basket-button'));
    const btn = screen.getByTestId('basket-bought');
    fireEvent.click(btn);
    fireEvent.click(btn);
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(store.data.diary).toHaveLength(0);
    expect(store.data.cart ?? []).toHaveLength(0);
    expect(store.data.purchases.length).toBe(2);
    const packsInFridge = store.data.fridge.length;
    expect(packsInFridge).toBeGreaterThan(0);
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    const t = store.toasts.find((x) => x.text.startsWith('Покупки в холодильнике'));
    expect(t?.undo).toBeTruthy();
    expect(store.toasts.filter((x) => x.text.startsWith('Покупки в холодильнике'))).toHaveLength(1);
    act(() => t!.undo!());
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(store.data.fridge).toHaveLength(0);
    expect(store.data.purchases).toHaveLength(0);
    expect(store.data.cart).toHaveLength(2);
  });

  it('приём пищи: калории и «Целиком/Половина» появляются только в режиме «На один приём пищи»', () => {
    mountShop(testData({ cart: cartOf(2) }));
    fireEvent.click(screen.getByTestId('basket-button'));
    fireEvent.click(screen.getByRole('button', { name: 'На один приём пищи' }));
    expect(screen.getByRole('group', { name: 'Приём пищи' })).toBeTruthy();
    expect(document.querySelector('.sheet-body')!.textContent).toMatch(/Съесть:/);
  });
});

describe('Свежие овощи и фрукты в корзине', () => {
  it('показывают штуки, а не «съесть упаковку»', async () => {
    const { naturalPurchase, edibleFromGross } = await import('../domain/naturalUnits');
    const fruit = shopItems.find((p) => naturalPurchase(p, edibleFromGross(p, p.packageWeight)));
    expect(fruit).toBeTruthy();
    mountShop(testData({ cart: [{ key: 'f', productId: fruit!.id, packs: 1, grams: fruit!.packageWeight }] }));
    fireEvent.click(screen.getByTestId('basket-button'));
    const row = document.querySelector('.sheet-body .product')!;
    expect(row.textContent).toMatch(/≈ \d+ [а-яё -]+/);
    expect(row.textContent).not.toMatch(/Съесть|ккал/);
  });
});
