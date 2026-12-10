// Общий признак «клавиатура открыта» (<html data-kb>): меню, кнопка корзины и плавающие кнопки прячутся на время ввода.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { isTextEntry, keyboardOpen, useKeyboardLayout } from '../ui/keyboard';
import { Sheet } from '../ui/Sheet';

describe('keyboardOpen', () => {
  it('без фокуса в поле — закрыта при любой высоте', () => {
    expect(keyboardOpen({ focused: false, touch: true, drop: 400, settled: true })).toBe(false);
  });
  it('телефон: открыта сразу при фокусе, до анимации клавиатуры', () => {
    expect(keyboardOpen({ focused: true, touch: true, drop: 0, settled: false })).toBe(true);
  });
  it('планшет с внешней клавиатурой: область не уменьшилась — после ожидания не считается открытой', () => {
    expect(keyboardOpen({ focused: true, touch: true, drop: 0, settled: true })).toBe(false);
  });
  it('по уменьшению области (Safari и PWA) — открыта; панели браузера (< 120 px) — нет', () => {
    expect(keyboardOpen({ focused: true, touch: false, drop: 336, settled: true })).toBe(true);
    expect(keyboardOpen({ focused: true, touch: false, drop: 60, settled: true })).toBe(false);
  });
});

describe('isTextEntry', () => {
  it('текстовые поля — да; флажки, кнопки, только чтение — нет', () => {
    const mk = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; };
    expect(isTextEntry(mk('<input type="search">'))).toBe(true);
    expect(isTextEntry(mk('<input>'))).toBe(true);
    expect(isTextEntry(mk('<textarea></textarea>'))).toBe(true);
    expect(isTextEntry(mk('<input type="checkbox">'))).toBe(false);
    expect(isTextEntry(mk('<input readonly>'))).toBe(false);
    expect(isTextEntry(mk('<button>x</button>'))).toBe(false);
    expect(isTextEntry(null)).toBe(false);
  });
});

describe('useKeyboardLayout', () => {
  const realMM = window.matchMedia;
  beforeEach(() => {
    vi.useFakeTimers();
    window.matchMedia = ((q: string) => ({ matches: q.includes('coarse'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); window.matchMedia = realMM; });

  function Host() { useKeyboardLayout(); return <><input aria-label="поиск" type="search" /><input type="checkbox" aria-label="флажок" /></>; }

  it('фокус в поле → data-kb; уход фокуса → признак снят сразу; флажок клавиатуру не открывает', () => {
    const { getByLabelText } = render(<Host />);
    const root = document.documentElement;
    expect(root.hasAttribute('data-kb')).toBe(false);
    act(() => { (getByLabelText('поиск') as HTMLInputElement).focus(); });
    expect(root.hasAttribute('data-kb')).toBe(true);
    act(() => { (getByLabelText('флажок') as HTMLInputElement).focus(); vi.advanceTimersByTime(1); });
    expect(root.hasAttribute('data-kb')).toBe(false);
  });

  it('при размонтировании признак снимается', () => {
    const { getByLabelText, unmount } = render(<Host />);
    act(() => { (getByLabelText('поиск') as HTMLInputElement).focus(); });
    unmount();
    expect(document.documentElement.hasAttribute('data-kb')).toBe(false);
  });
});

describe('data-sheet', () => {
  it('ставится, пока открыто хотя бы одно окно, в том числе вложенное', () => {
    const root = document.documentElement;
    const a = render(<Sheet title="A" onClose={() => {}}>a</Sheet>);
    const b = render(<Sheet title="B" onClose={() => {}}>b</Sheet>);
    expect(root.hasAttribute('data-sheet')).toBe(true);
    b.unmount();
    expect(root.hasAttribute('data-sheet')).toBe(true);
    a.unmount();
    expect(root.hasAttribute('data-sheet')).toBe(false);
  });
});
