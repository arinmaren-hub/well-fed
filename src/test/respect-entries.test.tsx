// 1.17.2: записи человека принимаются как есть. Отзыв пользователя: фраза «Не все приёмы пищи записаны,
// поэтому цифры ориентировочные» звучит недоверчиво. Приложение не делает вывод о неполных записях по времени,
// частоте еды или малому числу калорий и не спрашивает об этом. Приблизительность — только у данных о продукте.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { StoreProvider } from '../app/store';
import { clearAll, loadData } from '../db/storage';
import { Today } from '../screens/Today';
import { addDays } from '../domain/dates';
import { dayBudget, mealBudget } from '../domain/day';
import { goalReview, progressSummary } from '../domain/progress';
import { homeCard } from '../recommend/homeCard';
import { todayInsights } from '../recommend/insights';
import { CHANGELOG } from '../app/about';
import { testCtx, testData, testProfile, TODAY } from './fixtures';
import type { DiaryEntry, MealType, WeightEntry } from '../domain/types';

/** Недоверчивые или поучающие формулировки о полноте записей */
const DISTRUST = /не все при[её]мы|ориентировоч|(?<!ничего )не записан|как было\?|уже была еда|вс[её] ли (при[её]мы|записан)|проверь,? вс|если записи полные|записей нет|не помнишь|неудачн/i;

const entry = (meal: MealType, time: string, kcal: number, date = TODAY, over: Partial<DiaryEntry> = {}): DiaryEntry => ({
  id: `${meal}-${date}-${time}`, date, time, meal, productId: null, name: `Еда ${meal}`, grams: null,
  nutrients: { kcal, protein: 20, fat: 10, carbs: 30, fiber: null }, approximate: false, source: 'estimate', ...over,
});
const yesterday = entry('dinner', '19:00', 700, addDays(TODAY, -1));

describe('Главный экран: без сомнений в записях', () => {
  beforeEach(async () => { await clearAll(); await loadData(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  const mountAt = (hh: number, mm: number, diary: DiaryEntry[]) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const [y, m, d] = TODAY.split('-').map(Number);
    vi.setSystemTime(new Date(y, m - 1, d, hh, mm));
    return render(<StoreProvider initial={testData({ diary })}><Today openEat={() => undefined} go={() => undefined} /></StoreProvider>);
  };

  const cases: [string, number, number, DiaryEntry[]][] = [
    ['вечер, записан только завтрак', 17, 30, [yesterday, entry('breakfast', '08:30', 400)]],
    ['поздний вечер, мало калорий за день', 21, 40, [yesterday, entry('lunch', '14:00', 350)]],
    ['день без единой записи', 16, 0, [yesterday]],
    ['один приём пищи за весь день', 20, 0, [yesterday, entry('dinner', '12:00', 900)]],
  ];
  for (const [name, hh, mm, diary] of cases) {
    it(`${name}: нет фразы про неполные записи и вопросов о пропущенной еде`, async () => {
      const { container } = mountAt(hh, mm, diary);
      await screen.findByText(/ккал осталось|ккал сверх плана/);
      expect(container.textContent).not.toMatch(DISTRUST);
      expect(container.querySelector('[data-card="ask-ate"], [data-card="unrecorded"]')).toBeNull();
      expect(screen.queryByRole('button', { name: /Пропущено|Было, но без записи|Записать точно|Да, была|Ещё нет/ })).toBeNull();
    });
  }

  it('цифры на карточке — ровно то, что записано: незаписанное не прибавляется', async () => {
    mountAt(17, 30, [yesterday, entry('breakfast', '08:30', 400)]);
    expect(await screen.findByText('400 / 2000')).toBeTruthy();
    expect(screen.getByText('1600')).toBeTruthy();
  });

  it('неточные данные о продукте по-прежнему видны: «примерно» и неизвестный белок', async () => {
    const approx = entry('breakfast', '08:30', 400, TODAY, { approximate: true });
    const noProt = entry('lunch', '13:00', 300, TODAY, { nutrients: { kcal: 300, protein: 0, fat: null, carbs: null, fiber: null, proteinUnknown: true } });
    const { container } = mountAt(17, 30, [yesterday, approx, noProt]);
    await screen.findByText(/ккал осталось/);
    expect(container.textContent).toMatch(/примерно/);
    expect(container.textContent).toMatch(/белок неизвестен/);
    expect(container.textContent).toMatch(/не менее \d+ \/ \d+ г/);
    expect(container.textContent).not.toMatch(DISTRUST);
  });
});

describe('Логика карточки: вывод о неполных записях не делается', () => {
  const diaries: DiaryEntry[][] = [
    [yesterday],
    [yesterday, entry('breakfast', '08:30', 250)],
    [yesterday, entry('lunch', '13:00', 300)],
    [yesterday, entry('breakfast', '08:00', 200), entry('snack', '11:00', 100)],
  ];
  it('ни в какой час и ни при каких записях нет карточек «не записан» / «была ли еда»', () => {
    for (const diary of diaries) for (let h = 0; h < 24; h++) for (const m of [0, 30]) {
      const ctx = testCtx(testData({ diary }), h);
      const hh = String(h).padStart(2, '0'), mm = String(m).padStart(2, '0');
      for (const hasCombo of [true, false]) {
        const c = homeCard({ ctx, home: undefined, nowMin: h * 60 + m, nowISO: `${TODAY}T${hh}:${mm}:00`, hasFridgeCombo: false, hasRepeat: false, hasCombo });
        expect(['ask-ate', 'unrecorded']).not.toContain(c?.kind);
      }
    }
  });
});

describe('Внутренняя неопределённость сохранена для подбора', () => {
  it('прошедшие приёмы без записи не считаются съеденными, но и не планируются задним числом', () => {
    const p = testProfile();
    const diary = [entry('breakfast', '08:30', 400)];
    const b = dayBudget(p, diary, TODAY, 17);
    expect(b.eaten.kcal).toBe(400);
    expect(b.kcalLeft).toBe(1600);
    expect(b.incomplete).toBe(true); // внутренний признак остаётся
    expect(b.remainingSlots).not.toContain('lunch');
    // ужин после «пропущенного» обеда — обычного размера, без компенсации
    const mb = mealBudget(p, b, 'dinner');
    expect(mb.kcal).toBeLessThan(1300);
  });
});

describe('Остальные тексты: без сомнений в записях', () => {
  const series = (pts: [number, number][]): WeightEntry[] => pts.map(([dayAgo, kg], i) => ({ id: 'w' + i, date: addDays(TODAY, -dayAgo), kg }));
  it('плато в прогрессе и пересмотре целей не просит проверить записи', () => {
    const p = testProfile({ startWeight: 100, currentWeight: 95, calorieTarget: 2100 });
    const w = series([[40, 95.1], [32, 95.0], [24, 95.1], [18, 95.0], [12, 95.2], [6, 95.0], [0, 95.1]]);
    const r = goalReview(p, w, { theme: 'system', onboarded: true, targetsReview: { date: addDays(TODAY, -40), weight: 97 } }, TODAY);
    expect(r?.reason).toBe('plateau');
    expect(r!.text).not.toMatch(DISTRUST);
    for (const n of progressSummary(p, w, TODAY).notes) expect(n).not.toMatch(DISTRUST);
  });
  it('снижение веса в режиме «поддерживать» не просит проверить записи', () => {
    const p = testProfile({ mode: 'maintain', startWeight: 90, currentWeight: 86, calorieTarget: 2400 });
    const w = series([[30, 90], [20, 88.5], [10, 87], [0, 86]]);
    const r = goalReview(p, w, { theme: 'system', onboarded: true, targetsReview: { date: addDays(TODAY, -30), weight: 90 } }, TODAY);
    expect(r?.reason).toBe('maintainDrop');
    expect(r!.text).not.toMatch(DISTRUST);
  });
  it('после перерыва нет отдельного сообщения о днях без записей, тексты без сомнений', () => {
    const ctx = testCtx(testData({ diary: [entry('dinner', '19:00', 700, addDays(TODAY, -5))] }), 10);
    const ins = todayInsights(ctx);
    expect(ins.find((i) => i.id === 'back')).toBeUndefined();
    for (const i of ins) expect(i.text).not.toMatch(DISTRUST);
  });
  it('запись о версии не повторяет убранную фразу', () => {
    expect(CHANGELOG[0].items.join(' ')).not.toMatch(DISTRUST);
  });
});
