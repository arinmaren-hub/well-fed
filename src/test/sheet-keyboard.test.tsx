// iOS: клавиатура не уменьшает layout viewport. Окно должно подниматься над клавиатурой (низ = верх клавиатуры),
// а не укорачиваться и опускаться за неё (регрессия 1.21.3, «Отметить съеденное»).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { StoreProvider } from '../app/store';
import { ProductSearchSheet } from '../ui/ProductSearch';
import { Sheet } from '../ui/Sheet';
import { testData } from './fixtures';

const LAYOUT_H = 844;
class FakeVV extends EventTarget { height = LAYOUT_H; offsetTop = 0; width = 390; offsetLeft = 0; pageTop = 0; pageLeft = 0; scale = 1; }
let vv: FakeVV;
const realVV = Object.getOwnPropertyDescriptor(window, 'visualViewport');
const realRect = HTMLElement.prototype.getBoundingClientRect;

beforeEach(() => {
  vv = new FakeVV();
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
  // Невидимый «зонд» position: fixed; bottom: 0 показывает низ layout viewport
  HTMLElement.prototype.getBoundingClientRect = function () {
    if (this.style.position === 'fixed' && this.style.bottom === '0px') return { bottom: LAYOUT_H, top: LAYOUT_H, left: 0, right: 0, width: 0, height: 0, x: 0, y: LAYOUT_H, toJSON() {} } as DOMRect;
    return realRect.call(this);
  };
});
afterEach(() => {
  cleanup();
  HTMLElement.prototype.getBoundingClientRect = realRect;
  if (realVV) Object.defineProperty(window, 'visualViewport', realVV); else delete (window as { visualViewport?: unknown }).visualViewport;
});

const keyboard = (kbHeight: number, offsetTop = 0) => act(() => {
  vv.height = LAYOUT_H - kbHeight; vv.offsetTop = offsetTop;
  vv.dispatchEvent(new Event('resize')); vv.dispatchEvent(new Event('scroll'));
});

describe('Sheet и клавиатура iOS', () => {
  it('низ окна поднимается на высоту клавиатуры, высота — по видимой области; без клавиатуры всё как было', () => {
    render(<Sheet title="Окно" onClose={() => {}}><input aria-label="поле" /></Sheet>);
    const sheet = screen.getByRole('dialog');
    expect(sheet.style.getPropertyValue('--wf-kb')).toBe('0px');
    expect(sheet.hasAttribute('data-kb')).toBe(false);
    keyboard(336);
    expect(sheet.style.getPropertyValue('--wf-kb')).toBe('336px');
    expect(sheet.style.getPropertyValue('--wf-vvh')).toBe('508px');
    expect(sheet.hasAttribute('data-kb')).toBe(true);
    // Safari сдвинул видимую область вниз, чтобы показать поле: окно остаётся у верхнего края клавиатуры
    keyboard(336, 120);
    expect(sheet.style.getPropertyValue('--wf-kb')).toBe('216px');
    keyboard(0);
    expect(sheet.style.getPropertyValue('--wf-kb')).toBe('0px');
    expect(sheet.hasAttribute('data-kb')).toBe(false);
  });

  it('панели браузера (небольшая разница высот) не считаются клавиатурой', () => {
    render(<Sheet title="Окно" onClose={() => {}}>x</Sheet>);
    keyboard(50);
    expect(screen.getByRole('dialog').hasAttribute('data-kb')).toBe(false);
  });

  it('«Отметить съеденное»: при вводе прочие кнопки скрыты, поиск закреплён, запрос и результаты сохраняются после закрытия клавиатуры', () => {
    function Host() { const [open] = useState(true); return <StoreProvider initial={testData()}>{open && <ProductSearchSheet title="Отметить съеденное" onClose={() => {}} extra={<button>Еда в ресторане</button>} />}</StoreProvider>; }
    render(<Host />);
    expect(screen.getByRole('button', { name: 'Еда в ресторане' })).toBeTruthy();
    const input = screen.getByRole('searchbox') as HTMLInputElement;
    expect(input.closest('.sheet-sticky')).toBeTruthy();
    keyboard(336);
    fireEvent.change(input, { target: { value: 'суп' } });
    expect(screen.queryByRole('button', { name: 'Еда в ресторане' })).toBeNull();
    const rows = document.querySelectorAll('.sheet .product').length;
    keyboard(0);
    expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('суп');
    expect(document.querySelectorAll('.sheet .product').length).toBe(rows);
  });

  it('закрытие окна убирает служебный элемент и подписки', () => {
    const { unmount } = render(<Sheet title="Окно" onClose={() => {}}>x</Sheet>);
    expect(document.querySelectorAll('[data-wf-probe]').length).toBe(1);
    unmount();
    expect(document.querySelectorAll('[data-wf-probe]').length).toBe(0);
  });
});
