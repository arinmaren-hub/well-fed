// Свайп вправо — «назад» на один уровень: раздел магазина → отделы, меню кафе → заведения, вложенные экраны.
// Не срабатывает от прокрутки, свайпа влево, короткого движения, с полей ввода, счётчиков и из окна поверх экрана.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { catalogProducts } from '../data/catalog';
import { Shop } from '../screens/Shop';
import { canStartBack, shouldGoBack, useSwipeBack } from '../ui/SwipeBack';
import { lockAxis as rowLock } from '../ui/SwipeRow';
import { lockAxis } from '../ui/gestures';
import { testData } from './fixtures';
import type { AppData, CartLine } from '../domain/types';

beforeEach(() => { sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); sessionStorage.clear(); });

let t = 1000;
const ev = (type: string, x: number, y: number) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperties(e, { pointerId: { value: 7 }, pointerType: { value: 'touch' }, timeStamp: { value: (t += 40) } });
  return e;
};
/** Палец от (x0, y0) на (dx, dy) за steps шагов; отпускание или отмена (браузер забрал жест себе). */
const swipe = (el: Element, x0: number, y0: number, dx: number, dy: number, steps = 6, end: 'pointerup' | 'pointercancel' = 'pointerup') => {
  fireEvent(el, ev('pointerdown', x0, y0));
  for (let i = 1; i <= steps; i++) fireEvent(el, ev('pointermove', x0 + (dx * i) / steps, y0 + (dy * i) / steps));
  fireEvent(el, ev(end, x0 + dx, y0 + dy));
  act(() => { vi.advanceTimersByTime(400); });
};

describe('Общие правила жестов', () => {
  it('один и тот же выбор направления для строк и «назад»', () => {
    expect(rowLock).toBe(lockAxis);
    expect(lockAxis(40, 5)).toBe('h');
    expect(lockAxis(30, 25)).toBe('v');
  });
  it('порог «назад»: треть ширины или рывок', () => {
    expect(shouldGoBack(60, 600, 390)).toBe(false);
    expect(shouldGoBack(140, 600, 390)).toBe(true);
    expect(shouldGoBack(60, 60, 390)).toBe(true);
    expect(shouldGoBack(0, 10, 390)).toBe(false);
  });
});

function Nested({ onBack }: { onBack: () => void }) {
  const [inner, setInner] = useState(true);
  const outer = useSwipeBack(onBack);
  const nested = useSwipeBack(inner ? () => setInner(false) : null);
  return (
    <div {...outer} data-testid="outer">
      <p data-testid="outer-text">Экран</p>
      <input data-testid="field" />
      <div className="qty" data-testid="qty"><button>+</button></div>
      <div className="sheet"><div {...nested} data-testid="inner">{inner ? 'меню' : 'список'}</div></div>
    </div>
  );
}

describe('canStartBack', () => {
  it('поля ввода, счётчики, край экрана в Safari и чужое окно — нет', () => {
    vi.useFakeTimers();
    const onBack = vi.fn();
    render(<Nested onBack={onBack} />);
    const outer = screen.getByTestId('outer');
    expect(canStartBack(screen.getByTestId('outer-text'), outer, 100, false)).toBe(true);
    expect(canStartBack(screen.getByTestId('field'), outer, 100, false)).toBe(false);
    expect(canStartBack(screen.getByTestId('qty').querySelector('button')!, outer, 100, false)).toBe(false);
    expect(canStartBack(screen.getByTestId('outer-text'), outer, 10, false)).toBe(false); // край — жест Safari
    expect(canStartBack(screen.getByTestId('outer-text'), outer, 10, true)).toBe(true); // установленное приложение
    expect(canStartBack(screen.getByTestId('inner'), outer, 100, false)).toBe(false); // окно поверх
  });
  it('во вложенном окне работает его «назад», экран под ним не уходит', () => {
    vi.useFakeTimers();
    const onBack = vi.fn();
    render(<Nested onBack={onBack} />);
    swipe(screen.getByTestId('inner'), 60, 100, 200, 4);
    expect(screen.getByTestId('inner').textContent).toBe('список');
    expect(onBack).not.toHaveBeenCalled();
  });
});

const shopItems = catalogProducts().filter((p) => !p.venue && p.packageWeight > 0 && p.availability !== 'discontinued');
const cart: CartLine[] = shopItems.slice(0, 3).map((p, i) => ({ key: 'k' + i, productId: p.id, packs: 1, grams: p.packageWeight }));
let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
const mountShopIn = (dept: string, d: AppData = testData({ cart })) => {
  sessionStorage.setItem('wf-ui:shop.dept', JSON.stringify(dept));
  return render(<StoreProvider initial={d}><Probe /><Shop go={() => undefined} /></StoreProvider>);
};
const inDept = () => !!screen.queryByRole('button', { name: 'Назад к отделам' });
const firstProduct = () => document.querySelector('.product')!;

describe('«Магазин»: свайп вправо из отдела', () => {
  it('длинный свайп по списку — к отделам; корзина и поиск на месте; товар не открылся', () => {
    vi.useFakeTimers();
    mountShopIn('Салаты и закуски');
    expect(inDept()).toBe(true);
    swipe(firstProduct(), 60, 300, 220, 6);
    expect(inDept()).toBe(false);
    expect(screen.getByRole('button', { name: /Супы/ })).toBeTruthy(); // плитки отделов
    expect(store.data.cart).toHaveLength(3);
    expect(document.querySelector('.sheet')).toBeNull();
    // повторный свайп на главной ничего не делает
    swipe(document.querySelector('.dept')!, 60, 300, 220, 6);
    expect(screen.getByRole('button', { name: /Супы/ })).toBeTruthy();
  });

  it('короткий, вертикальный, влево и отменённый браузером — остаёмся в отделе', () => {
    vi.useFakeTimers();
    mountShopIn('Салаты и закуски');
    swipe(firstProduct(), 60, 300, 40, 2, 3);
    expect(inDept()).toBe(true);
    swipe(firstProduct(), 60, 300, 30, 260);
    expect(inDept()).toBe(true);
    swipe(firstProduct(), 260, 300, -200, 4);
    expect(inDept()).toBe(true);
    swipe(firstProduct(), 60, 300, 220, 4, 6, 'pointercancel');
    expect(inDept()).toBe(true);
    expect((document.querySelector('[data-swipe-back]') as HTMLElement).style.transform).toBe('');
  });

  it('из «Любимого» — назад на главную магазина', () => {
    vi.useFakeTimers();
    sessionStorage.setItem('wf-ui:shop.filter', JSON.stringify('fav'));
    render(<StoreProvider initial={testData()}><Shop go={() => undefined} /></StoreProvider>);
    expect(inDept()).toBe(true);
    swipe(screen.getByRole('heading', { name: 'Любимое' }), 60, 200, 220, 4);
    expect(inDept()).toBe(false);
  });
});

describe('Кафе: свайп вправо в меню — к списку заведений', () => {
  it('«Другое заведение» → свайп → список заведений, окно не закрылось', async () => {
    vi.useFakeTimers();
    const { RestaurantSheet } = await import('../screens/Restaurant');
    const onClose = vi.fn();
    render(<StoreProvider initial={testData()}><RestaurantSheet onClose={onClose} /></StoreProvider>);
    fireEvent.click(screen.getByRole('button', { name: /Другое заведение/ }));
    expect(screen.getByRole('button', { name: '← Все заведения' })).toBeTruthy();
    swipe(screen.getByRole('button', { name: '← Все заведения' }), 60, 300, 220, 6);
    expect(screen.queryByRole('button', { name: '← Все заведения' })).toBeNull();
    expect(screen.getByRole('list', { name: 'Заведения' })).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});
