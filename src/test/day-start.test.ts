// Сутки приложения начинаются в 5:00: поздняя еда засчитывается во вчерашний день, норма не обнуляется в полночь.
import { afterEach, describe, expect, it } from 'vitest';
import { appDateOf, dayHour, dayMinutes, dayStartHour, setDayStartHour, todayISO } from '../domain/dates';
import { emptyData, migrate, rebaseDayStart } from '../domain/data';
import { dayBudget } from '../domain/day';
import { mealByTime } from '../domain/targets';
import { situationMeal } from '../recommend/engine';
import { hungryMeal } from '../recommend/homeCard';
import { activeAvailability } from '../recommend/complete';
import type { DiaryEntry } from '../domain/types';
import { testData } from './fixtures';

const at = (iso: string) => new Date(iso);
const entry = (date: string, time: string, kcal = 500): DiaryEntry => ({
  id: date + time, date, time, meal: 'snack', productId: null, name: 'x', grams: 100,
  nutrients: { kcal, protein: 10, fat: 10, carbs: 10, fiber: 0 } as DiaryEntry['nutrients'], approximate: false, source: 'user',
});

afterEach(() => setDayStartHour(undefined));

describe('начало суток', () => {
  it('по умолчанию 5:00; до пяти утра — ещё вчерашний день', () => {
    expect(dayStartHour()).toBe(5);
    expect(todayISO(at('2026-12-09T02:30:00'))).toBe('2026-12-08');
    expect(todayISO(at('2026-12-09T04:59:00'))).toBe('2026-12-08');
    expect(todayISO(at('2026-12-09T05:00:00'))).toBe('2026-12-09');
    expect(todayISO(at('2026-12-08T23:59:00'))).toBe('2026-12-08');
    expect(todayISO(at('2026-01-01T01:00:00'))).toBe('2025-12-31');
  });

  it('настройка 0:00 возвращает календарные сутки', () => {
    setDayStartHour(0);
    expect(todayISO(at('2026-12-09T02:30:00'))).toBe('2026-12-09');
    setDayStartHour(99);
    expect(dayStartHour()).toBe(5);
  });

  it('ночью — поздний перекус, а не завтрак', () => {
    for (const h of [0, 1, 2, 3, 4]) {
      expect(mealByTime(h)).toBe('snack');
      expect(situationMeal('surprise', h)).toBe('snack');
      expect(situationMeal('hungry', h)).toBe('snack');
      expect(hungryMeal(h)).toBe('snack');
    }
    expect(mealByTime(5)).toBe('breakfast');
  });

  it('норма не обнуляется в 1:00: съеденное вечером и ночью — в одном дне', () => {
    const d = testData();
    const diary = [entry('2026-12-08', '20:00', 1500), entry(appDateOf(at('2026-12-09T01:30:00')), '01:30', 400)];
    const b = dayBudget(d.profile!, diary, todayISO(at('2026-12-09T02:00:00')), 2);
    expect(b.eaten.kcal).toBe(1900);
    // ночью остались только перекусы, а не завтрак/обед/ужин
    expect(b.remainingSlots.filter((m) => m !== 'snack')).toEqual([]);
  });

  it('время внутри суток: 1:30 позже 23:00', () => {
    expect(dayHour(1)).toBe(25);
    expect(dayMinutes('01:30')!).toBeGreaterThan(dayMinutes('23:00')!);
  });

  it('поход в магазин не обрывается в полночь', () => {
    const a = { scope: 's', since: at('2026-12-08T23:50:00').toISOString(), ids: ['p'] };
    expect(activeAvailability(a, at('2026-12-09T00:20:00'))).toBeTruthy();
    expect(activeAvailability(a, at('2026-12-09T06:00:00'))).toBeUndefined();
  });
});

describe('перенос старых данных', () => {
  it('ночные записи без настройки переезжают во вчерашний день, один раз', () => {
    const raw: any = { ...emptyData(), settings: { theme: 'system', onboarded: true }, diary: [entry('2026-12-09', '01:30'), entry('2026-12-09', '08:00'), entry('2026-12-08', '22:00')] };
    const m = migrate(raw);
    expect(m.settings.dayStartHour).toBe(5);
    expect(m.diary.map((e) => e.date)).toEqual(['2026-12-08', '2026-12-09', '2026-12-08']);
    // повторная загрузка уже перенесённых данных ничего не сдвигает
    expect(migrate(m).diary.map((e) => e.date)).toEqual(['2026-12-08', '2026-12-09', '2026-12-08']);
  });

  it('смена настройки туда и обратно возвращает исходные даты', () => {
    const diary = [entry('2026-12-08', '03:30'), entry('2026-12-08', '05:30'), entry('2026-12-08', '12:00')];
    const to0 = rebaseDayStart(diary, 5, 0);
    expect(to0.map((e) => e.date)).toEqual(['2026-12-09', '2026-12-08', '2026-12-08']);
    expect(rebaseDayStart(to0, 0, 5)).toEqual(diary);
    expect(rebaseDayStart(diary, 5, 6).map((e) => e.date)).toEqual(['2026-12-08', '2026-12-07', '2026-12-08']);
  });
});
