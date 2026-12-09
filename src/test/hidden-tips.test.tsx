// «Скрыть» на главном: подсказка сама вернётся через несколько часов, отдельной кнопки «Вернуть» нет (меньше кнопок).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { StoreProvider } from '../app/store';
import { clearAll, loadData } from '../db/storage';
import { Today } from '../screens/Today';
import { testData } from './fixtures';

beforeEach(async () => { await clearAll(); await loadData(); });
afterEach(() => cleanup());

describe('Скрытые подсказки на главном', () => {
  it('после «Скрыть» нет лишней ссылки «Вернуть скрытые подсказки»', async () => {
    render(<StoreProvider initial={{ ...testData(), home: { dismissed: { a: new Date().toISOString(), b: new Date().toISOString() } } }}><Today openEat={() => undefined} go={() => undefined} /></StoreProvider>);
    await screen.findByRole('navigation', { name: 'Основные действия' });
    expect(screen.queryByRole('button', { name: /Вернуть скрыт/ })).toBeNull();
  });
  it('на главном «Что мне поесть?», магазин, холодильник и кафе; рацион и прогресс — в нижнем меню', async () => {
    render(<StoreProvider initial={testData()}><Today openEat={() => undefined} go={() => undefined} /></StoreProvider>);
    const nav = await screen.findByRole('navigation', { name: 'Основные действия' });
    expect([...nav.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Что мне поесть?', 'Я в магазине', 'Что есть дома?', 'Я в кафе']);
  });
});
