// Крестик «×» в поле поиска: виден только при тексте, очищает запрос одним касанием, фокус остаётся в поле.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { SearchBox } from '../ui/ProductSearch';

afterEach(cleanup);

function Host({ onSel }: { onSel?: () => void }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(false);
  return <>
    <SearchBox value={q} onChange={setQ} placeholder="Поиск" />
    <label><input type="checkbox" checked={sel} onChange={() => { setSel(!sel); onSel?.(); }} />фильтр</label>
  </>;
}

describe('SearchBox: крестик очистки', () => {
  it('пустое поле — крестика нет; с текстом — есть', () => {
    render(<Host />);
    expect(screen.queryByRole('button', { name: 'Очистить поиск' })).toBeNull();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'суп' } });
    expect(screen.getByRole('button', { name: 'Очистить поиск' })).toBeTruthy();
  });

  it('одно касание очищает весь запрос, фокус остаётся в поле, фильтр не сбрасывается', () => {
    render(<Host />);
    const input = screen.getByRole('searchbox') as HTMLInputElement;
    fireEvent.click(screen.getByLabelText('фильтр'));
    input.focus();
    fireEvent.change(input, { target: { value: 'куриный суп с лапшой' } });
    const btn = screen.getByRole('button', { name: 'Очистить поиск' });
    // касание не уводит фокус: pointerdown/mousedown отменены
    expect(fireEvent.pointerDown(btn)).toBe(false);
    expect(fireEvent.mouseDown(btn)).toBe(false);
    fireEvent.click(btn);
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
    expect((screen.getByLabelText('фильтр') as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByRole('button', { name: 'Очистить поиск' })).toBeNull();
  });

  it('крестик — простой значок без своего фона: класс search-clear и иконка close', () => {
    render(<Host />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'x' } });
    const btn = screen.getByRole('button', { name: 'Очистить поиск' });
    expect(btn.className).toBe('search-clear');
    expect(btn.getAttribute('type')).toBe('button');
    expect(btn.querySelector('svg path')?.getAttribute('d')).toBe('M6 6l12 12M18 6 6 18');
  });
});
