// Pre-Beta Remediation, этап 1 (P0): происхождение записей, «Как обычно» только для настоящих привычек,
// неизвестная калорийность — не ноль, вес с костью, безопасность запасов в подсказках.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { Today } from '../screens/Today';
import { logCombo, logUsual, pickLot } from '../app/actions';
import { record } from '../ui/QuickEntry';
import { diaryEntryFor, lotSafety, recommendableStock } from '../domain/fridge';
import { addDays } from '../domain/dates';
import { dayBudget, mealBudget, unknownAllowance } from '../domain/day';
import { nutrientsFor } from '../domain/nutrition';
import { weekSummary } from '../domain/progress';
import { usualMeal } from '../domain/usualMeal';
import { comboHabits, habits, occasions, comboOffKey, singleOffKey } from '../recommend/habits';
import { transaction } from '../app/transaction';
import { catalogProducts } from '../data/catalog';
import { find, testData, testProfile, TODAY } from './fixtures';
import type { AppData, DiaryEntry, EntryOrigin, FridgeItem, Product } from '../domain/types';

const meals = catalogProducts().filter((p) => p.role === 'meal' && !p.venue && p.packageWeight > 0 && (p.per100?.kcal ?? 0) > 50 && p.packageWeight * (p.per100.kcal ?? 0) / 100 < 600);
const A = meals[0], B = meals[1], C = meals[2];
const e = (p: Product, date: string, meal: DiaryEntry['meal'], origin?: EntryOrigin, time = '20:00'): DiaryEntry =>
  ({ ...diaryEntryFor(p, p.packageWeight, date, meal), time, ...(origin ? { origin } : {}) });
const dinnerOn = (n: number, origin?: EntryOrigin, ps: Product[] = [A, B]) => ps.map((p) => e(p, addDays(TODAY, -n), 'dinner', origin));
const TARGET = 2000;

describe('Происхождение записей', () => {
  it('принятое предложение — recommended, свой выбор — independent, своё блюдо — saved', () => {
    const d = testData();
    expect(logCombo(d, [{ productId: A.id, grams: 200 }], 'lunch', find, TODAY, 'accepted').diary[0].origin).toBe('recommended');
    expect(logCombo(d, [{ productId: A.id, grams: 200 }], 'lunch', find, TODAY).diary[0].origin).toBe('independent');
    const item = { key: 'k', raw: A.name, product: A, optId: 'g', count: 200, opts: [{ id: 'g', label: 'г', grams: 1 }], dish: 'dish-1' } as unknown as Parameters<typeof record>[1][number];
    expect(record(d, [item], [item], 'lunch', find, TODAY).diary[0].origin).toBe('saved');
    const own = { ...item, dish: undefined } as typeof item;
    const unknown = { key: 'u', raw: 'шаурма', missing: 'шаурма', optId: 'g', count: 1, opts: [] } as unknown as typeof item;
    const r = record(d, [own, unknown], [own, unknown], 'lunch', find, TODAY);
    expect(r.diary.map((x) => x.origin)).toEqual(['independent', 'independent']);
    expect(record(d, [own], [own], 'lunch', find, TODAY, { origin: 'recommended' }).diary[0].origin).toBe('recommended');
  });

  it('старые записи без origin не получают выдуманного происхождения', () => {
    const old = dinnerOn(3);
    const next = logCombo(testData({ diary: old }), [{ productId: C.id, grams: 100 }], 'lunch', find, TODAY);
    expect(next.diary.slice(0, old.length).every((x) => x.origin === undefined)).toBe(true);
  });
});

describe('«Как обычно» — только привычка (3 своих дня за 30)', () => {
  it('один раз съеденное — не привычка (вчера, 6 дней назад)', () => {
    expect(usualMeal(dinnerOn(1, 'independent'), 'dinner', TODAY, TARGET)).toBeNull();
    expect(usualMeal(dinnerOn(6, 'independent'), 'dinner', TODAY, TARGET)).toBeNull();
    expect(usualMeal([...dinnerOn(2, 'independent'), ...dinnerOn(6, 'independent')], 'dinner', TODAY, TARGET)).toBeNull();
  });
  it('три своих дня — привычка, повторяется последний такой приём', () => {
    const u = usualMeal([...dinnerOn(9, 'independent'), ...dinnerOn(5, 'independent'), ...dinnerOn(2, 'independent')], 'dinner', TODAY, TARGET)!;
    expect(u.days).toBe(3);
    expect(u.lastDate).toBe(addDays(TODAY, -2));
    expect(u.entries.map((x) => x.productId).sort()).toEqual([A.id, B.id].sort());
  });
  it('старые записи без отметки происхождения — за половину своего дня: 3 дня ещё не привычка, 6 дней — привычка', () => {
    expect(usualMeal([...dinnerOn(9), ...dinnerOn(5), ...dinnerOn(2)], 'dinner', TODAY, TARGET)).toBeNull();
    expect(usualMeal([13, 11, 9, 7, 5, 2].flatMap((n) => dinnerOn(n)), 'dinner', TODAY, TARGET)).not.toBeNull();
  });
  it('старые записи вместе со своими: 2 своих дня + 2 старых — привычка; история не меняется', () => {
    const diary = [...dinnerOn(12), ...dinnerOn(9), ...dinnerOn(5, 'independent'), ...dinnerOn(2, 'independent')];
    const copy = JSON.parse(JSON.stringify(diary));
    expect(usualMeal(diary, 'dinner', TODAY, TARGET)).not.toBeNull();
    expect(diary).toEqual(copy);
    expect(diary.filter((e) => e.origin == null)).toHaveLength(dinnerOn(12).length * 2);
  });
  it('принятые подсказки приложения привычку не создают, даже 4 раза', () => {
    const diary = [9, 7, 5, 2].flatMap((n) => dinnerOn(n, 'recommended'));
    expect(usualMeal(diary, 'dinner', TODAY, TARGET)).toBeNull();
    expect(comboHabits(diary, TODAY)).toEqual([]);
    expect(habits(diary, TODAY)).toEqual([]);
  });
  it('2 своих дня + 1 принятая подсказка — ещё не привычка', () => {
    expect(usualMeal([...dinnerOn(9, 'independent'), ...dinnerOn(5, 'independent'), ...dinnerOn(2, 'recommended')], 'dinner', TODAY, TARGET)).toBeNull();
  });
  it('повтор «Как обычно» не подкрепляет сам себя', () => {
    expect(usualMeal([...dinnerOn(9, 'independent'), ...dinnerOn(5, 'independent'), ...dinnerOn(2, 'usual'), ...dinnerOn(1, 'usual')], 'dinner', TODAY, TARGET)).toBeNull();
    // и привычка не «продлевается» повторами: последний свой выбор 20 дней назад — уже не «обычно»
    const old = [26, 23, 20].flatMap((n) => dinnerOn(n, 'independent'));
    expect(usualMeal([...old, ...dinnerOn(5, 'usual'), ...dinnerOn(1, 'usual')], 'dinner', TODAY, TARGET)).toBeNull();
  });
  it('«Забыть» сочетание или продукт убирает «Как обычно»; после забывания привычка может сложиться заново', () => {
    const diary = [9, 5, 2].flatMap((n) => dinnerOn(n, 'independent'));
    expect(usualMeal(diary, 'dinner', TODAY, TARGET, { [comboOffKey([A.id, B.id])]: addDays(TODAY, -1) })).toBeNull();
    expect(usualMeal(diary, 'dinner', TODAY, TARGET, { [singleOffKey(A.id)]: addDays(TODAY, -1) })).toBeNull();
    const again = [...diary, ...[4, 3, 1].flatMap((n) => dinnerOn(n, 'independent', [A, B]))];
    expect(usualMeal(again, 'dinner', TODAY, TARGET, { [comboOffKey([A.id, B.id])]: addDays(TODAY, -5) })?.days).toBe(4);
  });
  it('давние записи не возвращают привычку: последний раз больше 14 дней назад', () => {
    expect(usualMeal([28, 24, 20].flatMap((n) => dinnerOn(n, 'independent')), 'dinner', TODAY, TARGET)).toBeNull();
  });
  it('разовый вчерашний приём не вытесняет настоящую привычку', () => {
    const habit = [9, 6, 3].flatMap((n) => dinnerOn(n, 'independent'));
    const u = usualMeal([...habit, ...dinnerOn(1, 'independent', [C])], 'dinner', TODAY, TARGET)!;
    expect(u.entries.map((x) => x.productId).sort()).toEqual([A.id, B.id].sort());
  });
  it('несвязанные записи одного приёма (перекус в 11:00 и в 17:00) не склеиваются в одну трапезу', () => {
    const diary = [8, 5, 2].flatMap((n) => [e(A, addDays(TODAY, -n), 'snack', 'independent', '11:00'), e(B, addDays(TODAY, -n), 'snack', 'independent', '17:00')]);
    expect(occasions(diary)).toHaveLength(6);
    expect(comboHabits(diary, TODAY)).toEqual([]);
    const u = usualMeal(diary, 'snack', TODAY, TARGET)!;
    expect(u.entries).toHaveLength(1);
  });
  it('неизвестная калорийность не показывается нулём', () => {
    const shawarma = (n: number): DiaryEntry => ({ id: `s${n}`, date: addDays(TODAY, -n), time: '20:05', meal: 'dinner', productId: null, name: 'шаурма', grams: null,
      nutrients: { kcal: 0, kcalUnknown: true, protein: 0, proteinUnknown: true, fat: null, carbs: null, fiber: null }, approximate: true, source: 'estimate', origin: 'independent' });
    const diary = [9, 5, 2].flatMap((n) => [shawarma(n), e(A, addDays(TODAY, -n), 'dinner', 'independent')]);
    const u = usualMeal(diary, 'dinner', TODAY, TARGET)!;
    expect(u.kcalUnknown).toBe(true);
    expect(u.kcal).toBeCloseTo(nutrientsFor(A, A.packageWeight).kcal, 0);
  });
});

describe('Повтор «Как обычно»: одно действие, списание запасов, отмена', () => {
  it('списывает из холодильника, помечает usual, вкус не обучает, отменяется целиком', () => {
    const lot: FridgeItem = { id: 'lot1', productId: A.id, name: A.name, packageWeight: A.packageWeight, remainingGrams: A.packageWeight, purchasedAt: addDays(TODAY, -1), expiresAt: addDays(TODAY, 2), opened: false };
    const base = testData({ diary: [9, 5, 2].flatMap((n) => dinnerOn(n, 'independent')), fridge: [lot] });
    const u = usualMeal(base.diary, 'dinner', TODAY, TARGET)!;
    const next = logUsual(base, u.entries, 'dinner', find, TODAY);
    const added = next.diary.filter((x) => x.date === TODAY);
    expect(added).toHaveLength(2);
    expect(added.every((x) => x.origin === 'usual')).toBe(true);
    expect(next.fridge.find((f) => f.id === 'lot1')).toBeUndefined();
    expect(next.prefs).toBe(base.prefs);
    const tx = transaction(base, next, 'tx-usual');
    const undone = tx.undo(tx.next);
    expect(undone.diary).toEqual(base.diary);
    expect(undone.fridge).toEqual(base.fridge);
  });
});

describe('Главная: «Как обычно»', () => {
  let store!: ReturnType<typeof useStore>;
  function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
  const mount = (d: AppData) => render(<StoreProvider initial={d}><Probe /><Today openEat={() => undefined} go={() => undefined} /></StoreProvider>);
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(`${TODAY}T19:40:00`)); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });
  it('после одного ужина вчера карточки нет', async () => {
    mount(testData({ diary: dinnerOn(1, 'independent') }));
    await screen.findByRole('navigation', { name: 'Основные действия' });
    expect(screen.queryByRole('button', { name: 'Как обычно' })).toBeNull();
  });
  it('привычный ужин повторяется одним нажатием с отметкой usual', async () => {
    mount(testData({ diary: [9, 5, 2].flatMap((n) => dinnerOn(n, 'independent')) }));
    fireEvent.click(await screen.findByRole('button', { name: 'Как обычно' }));
    await waitFor(() => expect(store.data.diary.filter((x) => x.date === TODAY)).toHaveLength(2));
    expect(store.data.diary.filter((x) => x.date === TODAY).every((x) => x.origin === 'usual')).toBe(true);
  });
});

describe('Неизвестная калорийность — не ноль', () => {
  const profile = testProfile({ calorieTarget: 2000, mealsPerDay: 3, snacks: false });
  const unknownLunch: DiaryEntry = { id: 'u1', date: TODAY, time: '13:00', meal: 'lunch', productId: null, name: 'бизнес-ланч', grams: null,
    nutrients: { kcal: 0, kcalUnknown: true, protein: 0, proteinUnknown: true, fat: null, carbs: null, fiber: null }, approximate: true, source: 'estimate' };
  it('ужин после обеда с неизвестной калорийностью не больше, чем после обычного обеда, и не меньше', () => {
    const normalKcal = 2000 * 0.35 / 0.9;
    const knownLunch: DiaryEntry = { ...unknownLunch, id: 'k1', nutrients: { kcal: normalKcal, protein: 130 * 0.35 / 0.9, fat: null, carbs: null, fiber: null } };
    const withUnknown = mealBudget(profile, dayBudget(profile, [unknownLunch], TODAY, 18), 'dinner');
    const withKnown = mealBudget(profile, dayBudget(profile, [knownLunch], TODAY, 18), 'dinner');
    expect(withUnknown.kcal).toBe(withKnown.kcal);
    expect(withUnknown.protein).toBe(withKnown.protein);
    expect(dayBudget(profile, [unknownLunch], TODAY, 18).kcalUncertain).toBe(true);
  });
  it('известная часть приёма учитывается, неизвестная добавляется только до обычной доли', () => {
    const big: DiaryEntry = { ...unknownLunch, id: 'b', nutrients: { kcal: 1200, protein: 50, fat: null, carbs: null, fiber: null } };
    expect(unknownAllowance(profile, [unknownLunch, big], TODAY).kcal).toBe(0);
  });
  it('продукт без калорийности даёт kcalUnknown, а не 0 ккал', () => {
    const p = { ...A, per100: { ...A.per100, kcal: null } } as Product;
    expect(nutrientsFor(p, 100).kcalUnknown).toBe(true);
  });
  it('итоги недели: день с неизвестной калорийностью не занижает среднее', () => {
    const day = (n: number, kcal: number, unknown = false): DiaryEntry => ({ ...unknownLunch, id: `d${n}`, date: addDays(TODAY, -n),
      nutrients: { kcal, ...(unknown ? { kcalUnknown: true } : {}), protein: 100, fat: null, carbs: null, fiber: null } });
    const w = weekSummary(profile, [day(1, 2000), day(2, 1800), day(3, 0, true)], TODAY);
    expect(w.avgKcal).toBe(1900);
    expect(w.daysKcalKnown).toBe(2);
    expect(w.daysOnPlan).toBe(2);
  });
});

describe('Вес с костью', () => {
  it('окунь 2 шт. 650 г: КБЖУ по съедобной части (оценка), а не по весу с головой и костями', () => {
    const perch = find('av-238049');
    expect(perch.edibleShare?.source).toBe('estimate');
    const n = nutrientsFor(perch, 325);
    expect(n.protein).toBeCloseTo(20.1 * 3.25 * 0.55, 1);
    expect(n.protein).toBeLessThan(40);
  });
});

describe('Безопасность запасов в подсказках', () => {
  const kefir = find('av-242090');
  const lot = (over: Partial<FridgeItem>): FridgeItem => ({ id: 'x', productId: kefir.id, name: kefir.name, packageWeight: 900, remainingGrams: 500, purchasedAt: addDays(TODAY, -10), expiresAt: null, opened: true, ...over });
  it('открытый кефир без даты вскрытия и без подтверждённого срока — не предлагается', () => {
    expect(lotSafety(lot({}), kefir, TODAY)).toBe('uncertain');
    expect(lotSafety(lot({ openedAt: addDays(TODAY, -8), expiresAt: addDays(TODAY, 3), expiresApprox: true }), kefir, TODAY)).toBe('uncertain');
  });
  it('человек сам указал срок после вскрытия — можно', () => {
    expect(lotSafety(lot({ openedAt: addDays(TODAY, -2), expiresAt: addDays(TODAY, 1), expiryCheckedAt: addDays(TODAY, -1) }), kefir, TODAY)).toBe('ok');
    // подтверждение до вскрытия не считается
    expect(lotSafety(lot({ openedAt: addDays(TODAY, -1), expiresAt: addDays(TODAY, 1), expiryCheckedAt: addDays(TODAY, -3) }), kefir, TODAY)).toBe('uncertain');
  });
  it('срок после вскрытия от производителя считается от даты вскрытия', () => {
    const p = { ...kefir, shelfLife: { openedHours: 48, source: 'site' as const, date: TODAY } };
    expect(lotSafety(lot({ openedAt: addDays(TODAY, -1) }), p, TODAY)).toBe('ok');
    expect(lotSafety(lot({ openedAt: addDays(TODAY, -4) }), p, TODAY)).toBe('expired');
  });
  it('закрытое без даты: только что купленное — да, давно купленное — спросить', () => {
    expect(lotSafety(lot({ opened: false, purchasedAt: TODAY }), kefir, TODAY)).toBe('ok');
    expect(lotSafety(lot({ opened: false, purchasedAt: addDays(TODAY, -6) }), kefir, TODAY)).toBe('uncertain');
  });
  it('нет единого правила для всего: фрукты и «Всегда дома» не требуют подтверждения; просроченное — никогда', () => {
    const apple = catalogProducts().find((p) => p.role === 'fruit')!;
    expect(lotSafety(lot({ productId: apple.id, opened: true }), apple, TODAY)).toBe('ok');
    expect(lotSafety(lot({ pantry: true }), kefir, TODAY)).toBe('ok');
    expect(lotSafety(lot({ opened: false, expiresAt: addDays(TODAY, -1) }), kefir, TODAY)).toBe('expired');
  });
  it('запись съеденного списывает сначала с подтверждённой партии, а не с сомнительной открытой', () => {
    const fresh = lot({ id: 'fresh', opened: false, purchasedAt: TODAY, expiresAt: addDays(TODAY, 7), expiresApprox: false });
    const old = lot({ id: 'old', expiresAt: addDays(TODAY, 1) });
    expect(pickLot([old, fresh], kefir.id, TODAY, kefir)!.id).toBe('fresh');
    expect(pickLot([old], kefir.id, TODAY, kefir)!.id).toBe('old');
  });
  it('в подсказки идут только безопасные партии', () => {
    const ok = lot({ id: 'ok', opened: false, expiresAt: addDays(TODAY, 5), expiresApprox: false });
    const bad = lot({ id: 'bad' });
    expect(recommendableStock([ok, bad], find, TODAY).map((f) => f.id)).toEqual(['ok']);
  });
});

import { referenceProducts as refProducts } from '../data/reference';
describe('1.47.0: приготовленная еда без заводской упаковки', () => {
  const porridge = refProducts().find((p) => p.id === 'ref-oatmeal-water')!;
  const refKefir = refProducts().find((p) => p.id === 'ref-kefir-1')!;
  const lot = (productId: string, over: Partial<FridgeItem>): FridgeItem => ({ id: 'y', productId, name: '', packageWeight: 250, remainingGrams: 200, purchasedAt: addDays(TODAY, -1), expiresAt: addDays(TODAY, 1), expiresApprox: true, opened: true, openedAt: addDays(TODAY, -1), ...over });
  it('сваренная каша с датой: «начата» — не повод не предлагать; без даты — 2 дня', () => {
    expect(porridge.homeCooked).toBe(true);
    expect(lotSafety(lot(porridge.id, {}), porridge, TODAY)).toBe('ok');
    expect(lotSafety(lot(porridge.id, { expiresAt: null, purchasedAt: addDays(TODAY, -4) }), porridge, TODAY)).toBe('uncertain');
    expect(lotSafety(lot(porridge.id, { expiresAt: addDays(TODAY, -1) }), porridge, TODAY)).toBe('expired');
  });
  it('кефир из справочника — упакованный продукт: открытый без подтверждённого срока по-прежнему не предлагается', () => {
    expect(refKefir.homeCooked).toBeFalsy();
    expect(lotSafety(lot(refKefir.id, {}), refKefir, TODAY)).toBe('uncertain');
  });
});
