// 1.21.1: время приёмов по привычкам (решение по разбору, P2)
import { afterEach, describe, expect, it } from 'vitest';
import { dayBudget } from '../domain/day';
import { diaryEntryFor } from '../domain/fridge';
import { learnWindows, mealAt, setActiveWindows } from '../domain/mealTiming';
import { mealByTime } from '../domain/targets';
import { addDays } from '../domain/dates';
import type { DiaryEntry, MealType } from '../domain/types';
import { find, testProfile, TODAY } from './fixtures';

const e = (date: string, meal: MealType, time: string): DiaryEntry => ({ ...diaryEntryFor(find('gen-apple'), 180, date, meal), time });
// Поздний режим: завтрак ~13:00, обед ~17:30, ужин ~0:30
const late = Array.from({ length: 7 }, (_, i) => addDays(TODAY, -1 - i)).flatMap((d) => [e(d, 'breakfast', '13:05'), e(d, 'lunch', '17:30'), e(d, 'dinner', '00:30')]);

afterEach(() => setActiveWindows(null));

describe('Время приёмов по привычкам', () => {
  it('мало записей — ничего не выводим, обычные границы', () => {
    const w = learnWindows(late.slice(0, 6), TODAY);
    expect(w.usual.breakfast).toBeUndefined();
    expect(w.end.breakfast).toBe(12);
    expect(mealAt(13, w)).toBeNull();
  });
  it('поздний завтрак в 13:00 не считается пропущенным, если это привычка', () => {
    const w = learnWindows(late, TODAY);
    expect(w.end.breakfast).toBeGreaterThan(13);
    const b = dayBudget(testProfile(), late, TODAY, 13);
    expect(b.remainingSlots).toContain('breakfast');
    expect(b.incomplete).toBe(false);
  });
  it('ужин после полуночи — ужин, а не ночной перекус; в 13:00 — завтрак', () => {
    setActiveWindows(learnWindows(late, TODAY));
    expect(mealByTime(0)).toBe('dinner');
    expect(mealByTime(13)).toBe('breakfast');
    expect(mealByTime(18)).toBe('lunch');
  });
  it('без привычек — прежние значения по умолчанию', () => {
    expect(mealByTime(9)).toBe('breakfast');
    expect(mealByTime(13)).toBe('lunch');
    expect(mealByTime(20)).toBe('dinner');
  });
  it('окно только расширяется к позднему времени и не больше чем на 6 часов', () => {
    const early = Array.from({ length: 7 }, (_, i) => addDays(TODAY, -1 - i)).map((d) => e(d, 'breakfast', '07:00'));
    expect(learnWindows(early, TODAY).end.breakfast).toBe(12);
  });
});
