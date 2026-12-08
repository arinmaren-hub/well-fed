// Сводная спецификация, этап 3: одна карточка главного экрана, нейтральное состояние, тишина после «Скрыть».
import { describe, expect, it } from 'vitest';
import { homeCard, pruneDismissed, type HomeInput } from '../recommend/homeCard';
import { addDays } from '../domain/dates';
import { testCtx, testData, TODAY } from './fixtures';
import type { DiaryEntry, HomeState, MealType } from '../domain/types';

const entry = (meal: MealType, time: string, date = TODAY, kcal = 500): DiaryEntry => ({
  id: `${meal}-${date}-${time}`, date, time, meal, productId: null, name: meal, grams: null,
  nutrients: { kcal, protein: 20, fat: 10, carbs: 50, fiber: null }, approximate: true, source: 'estimate',
});
const run = (diary: DiaryEntry[], hhmm: string, home?: HomeState, more: Partial<HomeInput> = {}) => {
  const [h, m] = hhmm.split(':').map(Number);
  const ctx = testCtx(testData({ diary }), h);
  return homeCard({ ctx, home, nowMin: h * 60 + m, nowISO: `${TODAY}T${hhmm}:00`, hasFridgeCombo: false, hasRepeat: false, hasCombo: true, ...more });
};
// чтобы не сработало «С возвращением»: вчера была запись
const y = [entry('dinner', '19:00', addDays(TODAY, -1))];

describe('Карточка главного экрана', () => {
  it('утро без записей: спокойная идея, без предположения о голоде', () => {
    expect(run(y, '08:30')?.kind).toBe('morning');
  });
  it('только что поел: нейтральное состояние, никакой еды', () => {
    expect(run([...y, entry('breakfast', '08:30')], '09:15')).toBeNull();
    expect(run([...y, entry('lunch', '13:00')], '14:00')).toBeNull();
  });
  it('после ужина: нейтральное состояние', () => {
    expect(run([...y, entry('lunch', '13:00'), entry('dinner', '18:30')], '21:30')).toBeNull();
  });
  it('ночью пищевых подсказок нет', () => {
    expect(run([...y, entry('lunch', '13:00')], '23:40')).toBeNull();
  });
  it('днём без записей ничего не навязывает', () => {
    expect(run(y, '12:30')).toBeNull();
  });
  it('после 15:00 без записей один раз спрашивает «Уже успел сегодня поесть?»', () => {
    expect(run(y, '16:00')?.kind).toBe('ask-ate');
    expect(run(y, '16:00', { dismissed: {}, askedOn: TODAY })).toBeNull();
  });
  it('«Ещё не ел» → нормальная еда, даже если калорий уже нет', () => {
    const c = run(y, '17:30', { dismissed: {}, askedOn: TODAY, notEatenOn: TODAY });
    expect(c).toMatchObject({ kind: 'hungry', meal: 'dinner' });
    expect(run(y, '15:30', { dismissed: {}, askedOn: TODAY, notEatenOn: TODAY })?.meal).toBe('lunch');
  });
  it('время обеда, завтрак был: конкретный вариант на обед', () => {
    const c = run([...y, entry('breakfast', '08:30')], '13:30');
    expect(c).toMatchObject({ kind: 'meal', meal: 'lunch' });
  });
  it('«Скрыть»: та же карточка не возвращается 6 часов', () => {
    const c = run([...y, entry('breakfast', '08:30')], '13:30')!;
    const home = { dismissed: { [c.key]: `${TODAY}T13:30:00` } };
    expect(run([...y, entry('breakfast', '08:30')], '14:00', home)).toBeNull();
  });
  it('пропущенный приём: одна карточка, только если сегодня уже что-то записано', () => {
    const c = run([...y, entry('breakfast', '08:30')], '17:00', undefined, { hasCombo: false });
    expect(c).toMatchObject({ kind: 'unrecorded', meal: 'lunch' });
  });
  it('после перерыва: «С возвращением», без упрёков', () => {
    expect(run([entry('dinner', '19:00', addDays(TODAY, -5))], '10:00')?.kind).toBe('back');
  });
  it('продукты дома важнее общего варианта', () => {
    expect(run([...y, entry('breakfast', '08:30')], '13:30', undefined, { hasFridgeCombo: true })?.kind).toBe('fridge');
  });
  it('детерминированно: одинаковые данные — одинаковая карточка', () => {
    const a = run([...y, entry('breakfast', '08:30')], '13:30');
    const b = run([...y, entry('breakfast', '08:30')], '13:31');
    expect(a).toEqual(b);
  });
  it('старые отметки «Скрыть» убираются', () => {
    expect(pruneDismissed({ a: `${addDays(TODAY, -5)}T10:00:00`, b: `${TODAY}T10:00:00` }, TODAY)).toEqual({ b: `${TODAY}T10:00:00` });
  });
});

describe('Резервная копия: состояние главного экрана', () => {
  it('оставляет корректные поля и отбрасывает мусор', async () => {
    const { parseBackup } = await import('../domain/backup');
    const d = { ...testData(), home: { dismissed: { a: '2026-03-10T10:00:00', b: 5 }, askedOn: '2026-03-10', notEatenOn: '<script>' } };
    const r = parseBackup(JSON.stringify({ app: 'well-fed', data: d }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.home).toEqual({ dismissed: { a: '2026-03-10T10:00:00' }, askedOn: '2026-03-10', notEatenOn: undefined });
  });
});

describe('«Что мне поесть?»: источник и один лучший вариант', () => {
  it('«Куплю в магазине» не берёт блюда кафе, «Из того, что дома» — только холодильник', async () => {
    const { render, screen, fireEvent, cleanup } = await import('@testing-library/react');
    const { createElement } = await import('react');
    const { StoreProvider } = await import('../app/store');
    const { WhatToEat } = await import('../screens/WhatToEat');
    const { catalogProducts } = await import('../data/catalog');
    const venueNames = new Set(catalogProducts().filter((p) => p.venue).map((p) => p.name));
    render(createElement(StoreProvider, { initial: testData(), children: createElement(WhatToEat, { onRestaurant: () => undefined, onBack: () => undefined }) }));
    expect(screen.getByRole('group', { name: 'Откуда еда' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Куплю в магазине' }));
    expect(document.querySelectorAll('.variant').length).toBe(1);
    const more = screen.queryByRole('button', { name: /^Ещё варианты/ });
    if (more) fireEvent.click(more);
    const text = [...document.querySelectorAll('.variant li')].map((li) => li.textContent ?? '');
    expect(text.length).toBeGreaterThan(0);
    for (const t of text) for (const n of venueNames) expect(t.includes(n.split(',')[0]) && n.length > 12 ? n : '').toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Из того, что дома' }));
    // в тестовых данных холодильник пуст: честно говорим, что дома собрать не из чего
    expect(document.querySelectorAll('.variant').length).toBe(0);
    expect(screen.getByText(/Дома пока не из чего собрать/)).toBeTruthy();
    cleanup();
  });
});
