// Обзор для занятого пользователя: меньше шагов, никаких заданий и оценок при неполных данных.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { StoreProvider } from '../app/store';
import { WhatToEat } from '../screens/WhatToEat';
import { ProductSheet } from '../ui/ProductSheet';
import { Fridge } from '../screens/Fridge';
import { Progress } from '../screens/Progress';
import { catalogProducts } from '../data/catalog';
import { addToFridge, diaryEntryFor } from '../domain/fridge';
import { addDays } from '../domain/dates';
import { testData, TODAY } from './fixtures';
import type { AppData } from '../domain/types';

const mount = (data: AppData, el: ReturnType<typeof createElement>) => render(createElement(StoreProvider, { initial: data, children: el }));
afterEach(() => cleanup());

describe('Меньше шагов', () => {
  it('«Что мне поесть?» сразу показывает один вариант, без выбора', () => {
    mount(testData(), createElement(WhatToEat, { onRestaurant: () => undefined, onBack: () => undefined }));
    expect(document.querySelectorAll('.variant').length).toBe(1);
  });
  it('вариант записывается одним нажатием «Съедено», без «Выбрать этот вариант»', () => {
    mount(testData(), createElement(WhatToEat, { onRestaurant: () => undefined, onBack: () => undefined }));
    expect(screen.queryByRole('button', { name: 'Выбрать этот вариант' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Съедено' }).length).toBeGreaterThan(0);
  });
  it('порция по умолчанию — последняя записанная для этого продукта', () => {
    const p = catalogProducts().find((x) => !x.venue && x.packageWeight >= 200 && x.unit !== 'ml')!;
    const half = Math.round(p.packageWeight / 2);
    const data = testData({ diary: [diaryEntryFor(p, half, addDays(TODAY, -2), 'lunch')] });
    mount(data, createElement(ProductSheet, { p, onClose: () => undefined }));
    expect(screen.getByRole('button', { name: 'Половина' }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('Без заданий и оценок', () => {
  it('в холодильнике нет баннера «Давно не проверяли», даже если продукты старые', () => {
    const p = catalogProducts().find((x) => !x.venue)!;
    const data = testData({ fridge: addToFridge([], p, 1, addDays(TODAY, -20)) });
    mount(data, createElement(Fridge, { goShop: () => undefined }));
    expect(screen.queryByText(/Давно не проверяли/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Проверить' })).toBeNull();
  });
  it('пустой холодильник не утверждает, что дома ничего нет', () => {
    mount(testData(), createElement(Fridge, { goShop: () => undefined }));
    expect(screen.queryByText(/Холодильник пуст/)).toBeNull();
  });
  it('«Прогресс» без взвешиваний и записей не требует данных и не ставит оценок', () => {
    mount(testData({ weights: [] }), createElement(Progress, { openSettings: () => undefined }));
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/нужно 2\+ недели|Появятся, когда|уложились|белка хватило/);
  });
});
