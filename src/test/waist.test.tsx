// 1.39.0: замеры талии на вкладке «Прогресс» — запись, замена за сегодня, история и удаление.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createElement } from 'react';
import { StoreProvider } from '../app/store';
import { Progress } from '../screens/Progress';
import { addDays } from '../domain/dates';
import { migrate } from '../domain/data';
import { waistSummary } from '../domain/progress';
import { testData, TODAY } from './fixtures';
import type { AppData } from '../domain/types';

const mount = (data: AppData) => render(createElement(StoreProvider, { initial: data, children: createElement(Progress, { openSettings: () => undefined }) }));
afterEach(() => cleanup());
const card = () => screen.getByTestId('waist-card');
const enter = (v: string) => {
  fireEvent.change(within(card()).getByLabelText(/Талия сегодня, см/), { target: { value: v } });
  fireEvent.click(within(card()).getByRole('button', { name: 'Записать' }));
};

describe('Талия в «Прогрессе»', () => {
  it('карточка стоит сразу после веса и без замеров ничего не требует', () => {
    mount(testData());
    const cards = [...document.querySelectorAll('section.card')];
    expect(cards[0].textContent).toMatch(/Вес сегодня/);
    expect(cards[1]).toBe(card());
    expect(card().textContent).not.toMatch(/Последний замер/);
    expect(screen.queryByRole('button', { name: 'История замеров талии' })).toBeNull();
  });

  it('замер записывается с запятой, повтор за сегодня заменяет прежний', () => {
    mount(testData({ waist: [{ id: 'a', date: addDays(TODAY, -14), cm: 106 }] }));
    enter('104,5');
    expect(card().textContent).toMatch(/Последний замер: 104,5 см/);
    expect(card().textContent).toMatch(/С прошлого замера: −1,5 см/);
    enter('104');
    expect(card().textContent).toMatch(/Последний замер: 104 см/);
    expect(card().textContent).toMatch(/С прошлого замера: −2,0 см/);
    fireEvent.click(screen.getByRole('button', { name: 'История замеров талии' }));
    const rows = document.querySelectorAll('.sheet .list-row, [role="dialog"] .list-row');
    expect(rows).toHaveLength(2);
  });

  it('невозможное значение не записывается', () => {
    mount(testData());
    enter('5');
    enter('абв');
    expect(card().textContent).not.toMatch(/Последний замер/);
  });

  it('удаление из истории', () => {
    mount(testData({ waist: [{ id: 'a', date: addDays(TODAY, -7), cm: 101 }, { id: 'b', date: TODAY, cm: 100 }] }));
    fireEvent.click(screen.getByRole('button', { name: 'История замеров талии' }));
    const dlg = screen.getByRole('dialog');
    fireEvent.click(within(dlg).getAllByRole('button', { name: 'Удалить' })[0]);
    expect(card().textContent).toMatch(/Последний замер: 101 см/);
  });

  it('сводка и миграция: старые данные без поля, битое поле не ломает загрузку', () => {
    expect(waistSummary(undefined).last).toBeNull();
    const old = testData() as any; delete old.waist;
    expect(migrate(old).waist).toBeUndefined();
    expect(migrate({ ...old, waist: 'x' }).waist).toEqual([]);
    expect(migrate({ ...old, waist: [{ id: 'a', date: TODAY, cm: 99, extra: 1 }, { id: 'b' }] }).waist).toEqual([{ id: 'a', date: TODAY, cm: 99, extra: 1 }]);
  });
});
