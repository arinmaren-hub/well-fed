// Кнопка «Вернуть скрытую подсказку» видна всегда, пока подсказка скрыта, даже если на главном сейчас другая карточка.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { clearAll, loadData } from '../db/storage';
import { Today } from '../screens/Today';
import { testData } from './fixtures';

let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
beforeEach(async () => { await clearAll(); await loadData(); });
afterEach(() => cleanup());

const mount = (dismissed: Record<string, string>) => render(
  <StoreProvider initial={{ ...testData(), home: { dismissed } }}><Probe /><Today openEat={() => undefined} go={() => undefined} /></StoreProvider>,
);

describe('Скрытые подсказки на главном', () => {
  it('кнопка видна и возвращает все скрытые подсказки', async () => {
    mount({ 'какая-то-подсказка': new Date().toISOString(), 'другая': new Date().toISOString() });
    const btn = await screen.findByRole('button', { name: 'Вернуть скрытые подсказки' });
    fireEvent.click(btn);
    await waitFor(() => expect(store.data.home?.dismissed).toEqual({}));
    expect(screen.queryByRole('button', { name: /Вернуть скрыт/ })).toBeNull();
  });
  it('старое скрытие (больше 6 часов) кнопку не показывает', async () => {
    mount({ x: new Date(Date.now() - 7 * 3600e3).toISOString() });
    await screen.findByText(/ккал/);
    expect(screen.queryByRole('button', { name: /Вернуть скрыт/ })).toBeNull();
  });
});
