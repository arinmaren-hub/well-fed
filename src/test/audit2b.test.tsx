// Второй этап аудита (продолжение): единицы, хранилище, вкладки, дата и часовые пояса,
// ошибки React, некорректный ввод, обновление и откат версии.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { openDB } from 'idb';
import { useEffect } from 'react';
import { catalogProducts } from '../data/catalog';
import { addDays, daysBetween, todayISO } from '../domain/dates';
import { dayBudget, dayTotals } from '../domain/day';
import { diaryEntryFor } from '../domain/fridge';
import { parseDecimal } from '../domain/input';
import { migrate, SCHEMA_VERSION } from '../domain/data';
import { parseBackup } from '../domain/backup';
import { portionLabel, unitLabel, unitOf } from '../domain/nutrition';
import { goalReview } from '../domain/progress';
import { clearAll, ConflictError, loadData, LoadError, saveData } from '../db/storage';
import { logEaten } from '../app/actions';
import { StoreProvider, useStore } from '../app/store';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { profileErrors } from '../screens/ProfileForm';
import { cafeTotal, venues, type Addon } from '../screens/Venue';
import { chains } from '../recommend/venueCombo';
import { generateVariants } from '../recommend/engine';
import { testCtx, testData, testProfile } from './fixtures';
import type { AppData } from '../domain/types';

const raw = () => openDB('well-fed', 1);
// часовой пояс процесса Node (TZ читается при каждом вызове Date)
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;

describe('Единицы измерения', () => {
  const products = catalogProducts();
  it('напитки в миллилитрах, еда в граммах', () => {
    const latte = products.find((p) => p.name === 'Латте, 300 мл')!;
    expect(unitOf(latte)).toBe('ml');
    expect(portionLabel(latte, latte.packageWeight)).toBe('упаковка, 300 мл');
    const food = products.find((p) => p.id === 'av-308704')!;
    expect(unitLabel(food)).toBe('г');
  });
  it('блюдо заведения — «порция», напиток заведения — в мл', () => {
    const shake = products.find((p) => p.venue && /Коктейль ванильный, большой/.test(p.name))!;
    expect(portionLabel(shake, shake.packageWeight)).toBe('порция, 500 мл');
    const burger = products.find((p) => p.venue && p.name.startsWith('Биг Спешиал'))!;
    expect(portionLabel(burger, burger.packageWeight)).toMatch(/^порция, \d+ г$/);
  });
  it('единица товара совпадает с единицей варианта в меню (мл ↔ мл, г ↔ г)', () => {
    const byId = new Map(products.map((p) => [p.id, p]));
    let checked = 0;
    for (const c of chains()) for (const it of c.items) for (const v of it.variants) {
      const p = v.productId ? byId.get(v.productId) : undefined;
      if (!p || !v.unit) continue;
      expect(unitOf(p), `${p.name}`).toBe(v.unit);
      checked++;
    }
    expect(checked).toBeGreaterThan(300);
  });
  it('запись в дневник хранит единицу напитка', () => {
    const latte = products.find((p) => p.name === 'Латте, 300 мл')!;
    expect(diaryEntryFor(latte, 300, '2026-03-10', 'snack').unit).toBe('ml');
    expect(diaryEntryFor(products.find((p) => p.id === 'av-308704')!, 200, '2026-03-10', 'lunch').unit).toBeUndefined();
    // старые записи без поля unit: единица по названию
    expect(unitLabel({ name: 'Латте, 300 мл' })).toBe('мл');
  });
});

describe('Кофейня: молоко, добавки, сиропы', () => {
  const v = venues().find((x) => x.id === 'skuratov-msk')!;
  const latte = v.items.find((i) => i.name === 'Латте')!;
  const cow350 = latte.variants.find((x) => x.milk === 'коровье' && x.size === 350)!;
  const milk = v.extraMilk.find((m) => m.nutrition)! as Addon;
  const syrup = v.addons.find((a) => !a.nutrition)! as Addon;
  it('объём и молоко меняют итог; дополнительное молоко прибавляется', () => {
    const base = cafeTotal(cow350, [])!;
    expect(base.kcal).toBe(cow350.nutrition!.kcal);
    const withMilk = cafeTotal(cow350, [milk])!;
    expect(withMilk.kcal).toBeCloseTo(base.kcal + milk.nutrition!.kcal, 5);
    expect(withMilk.protein).toBeCloseTo(base.protein! + milk.nutrition!.protein!, 5);
  });
  it('сироп без КБЖУ не считается нулём: итог помечен как неполный', () => {
    const t = cafeTotal(cow350, [syrup])!;
    expect(t.unknownAddons).toBe(1);
    expect(t.kcal).toBe(cow350.nutrition!.kcal);
  });
  it('неправдоподобные данные по растительному и низколактозному молоку помечены к уточнению', () => {
    const coco = latte.variants.find((x) => x.milk === 'кокосовое' && x.size === 350)!;
    expect(coco.review).toBe(true);
    const lowLact = latte.variants.find((x) => x.milk === 'низколактозное' && x.size === 350)!;
    expect(lowLact.review).toBe(true);
  });
  it('у вариантов с подтверждёнными данными и без замечаний нет пометки «к уточнению»', () => {
    for (const i of v.items) for (const x of i.variants) if (x.status === 'checked' && !x.kcalMismatch) expect(x.review).toBeFalsy();
  });
});

describe('Смена даты после полуночи и часовые пояса', () => {
  const tz = env.TZ;
  afterEach(() => { vi.useRealTimers(); env.TZ = tz; });

  it('запись в 23:59 и ночью — в одном дне; новый день начинается в 5:00 с нуля', () => {
    env.TZ = 'Europe/Moscow';
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 2, 10, 23, 59));
    const p = catalogProducts().find((x) => x.id === 'av-308704')!;
    const d = logEaten(testData(), p, p.packageWeight, 'dinner');
    const day1 = todayISO();
    expect(day1).toBe('2026-03-10');
    // после полуночи сутки приложения ещё не сменились: норма не обнуляется
    vi.setSystemTime(new Date(2026, 2, 11, 0, 1));
    expect(todayISO()).toBe(day1);
    expect(dayTotals(d.diary, todayISO()).kcal).toBeGreaterThan(0);
    vi.setSystemTime(new Date(2026, 2, 11, 5, 1));
    const day2 = todayISO();
    expect(day2).toBe('2026-03-11');
    expect(dayTotals(d.diary, day2).kcal).toBe(0);
    expect(dayTotals(d.diary, day1).kcal).toBeGreaterThan(0);
    const b = dayBudget(d.profile!, d.diary, day2, 5);
    expect(b.eaten.kcal).toBe(0);
  });

  it('переход на летнее время не ломает арифметику дат', () => {
    env.TZ = 'Europe/Berlin'; // 29.03.2026 — переход на летнее время
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
  });

  it('при смене часового пояса «сегодня» следует времени устройства, записи не сдвигаются', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-10T22:30:00Z'));
    env.TZ = 'Europe/London';
    expect(todayISO()).toBe('2026-03-10');
    env.TZ = 'Europe/Athens'; // 00:30 — ещё вчерашние сутки приложения (начало в 5:00)
    expect(todayISO()).toBe('2026-03-10');
    env.TZ = 'Asia/Vladivostok';
    expect(todayISO()).toBe('2026-03-11');
    // записи хранятся с локальной датой момента записи и при перелёте не «переезжают»
    const e = { ...diaryEntryFor(catalogProducts()[0], 100, '2026-03-10', 'dinner') };
    expect(dayTotals([e], '2026-03-10').kcal).toBeGreaterThan(0);
  });
});

describe('Ошибки React', () => {
  afterEach(() => cleanup());
  it('упавший экран показывает понятное сообщение, данные остаются на месте', async () => {
    await clearAll();
    await saveData(testData({ diary: [diaryEntryFor(catalogProducts()[0], 100, '2026-03-10', 'lunch')] }));
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    function Boom(): never { throw new Error('boom'); }
    render(<ErrorBoundary><Boom /></ErrorBoundary>);
    expect(screen.getByRole('alert').textContent).toContain('Что-то пошло не так');
    expect(screen.getByText('Сохранить аварийную копию данных')).toBeTruthy();
    err.mockRestore();
    expect((await loadData()).diary.length).toBe(1);
  });
});

describe('Некорректный ввод', () => {
  it('числа с запятой и точкой; мусор отклоняется', () => {
    expect(parseDecimal('72,5')).toBe(72.5);
    expect(parseDecimal(' 72.5 ')).toBe(72.5);
    for (const bad of ['', 'abc', '7O', '1,2,3', '1.2.3', '-5', 'Infinity', '1e9999', 'NaN']) expect(parseDecimal(bad), bad).toBeNull();
  });
  it('анкета с NaN или невозможными значениями не проходит', () => {
    expect(profileErrors(testProfile({ age: NaN }), 'body')).not.toBeNull();
    expect(profileErrors(testProfile({ heightCm: 17 }), 'body')).not.toBeNull();
    expect(profileErrors(testProfile({ currentWeight: 1000 }), 'body')).not.toBeNull();
    expect(profileErrors(testProfile({ calorieTarget: 50 }), 'targets')).not.toBeNull();
    expect(profileErrors(testProfile(), 'body')).toBeNull();
  });
  it('повреждённая резервная копия отклоняется с понятной ошибкой', () => {
    expect(parseBackup('{').ok).toBe(false);
    expect(parseBackup(JSON.stringify({ app: 'well-fed', schemaVersion: 2, data: { weights: [{ date: '2026-01-01', kg: 'сто' }] } })).ok).toBe(false);
    expect(parseBackup(JSON.stringify({ app: 'well-fed', schemaVersion: 2, data: { diary: [{ date: 'вчера', nutrients: { kcal: 1, protein: 1 } }] } })).ok).toBe(false);
  });
  it('повреждённые данные в хранилище: не запускаемся «с нуля», оригинал сохраняется', async () => {
    await clearAll();
    await (await raw()).put('kv', { schemaVersion: 2, diary: 'не массив' }, 'appdata');
    await expect(loadData()).rejects.toBeInstanceOf(LoadError);
    const keys = (await (await raw()).getAllKeys('kv')).map(String);
    expect(keys.some((k) => k.startsWith('appdata-unreadable-'))).toBe(true);
    expect(await (await raw()).get('kv', 'appdata')).toEqual({ schemaVersion: 2, diary: 'не массив' });
  });
});

describe('Нехватка места и ошибки сохранения', () => {
  beforeEach(async () => { await clearAll(); await loadData(); });
  afterEach(() => { vi.restoreAllMocks(); cleanup(); });

  it('saveData сообщает об ошибке, если хранилище переполнено; старые данные целы', async () => {
    await saveData(testData({ weights: [{ id: 'w', date: '2026-03-01', kg: 99 }] }));
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    await expect(saveData(testData())).rejects.toMatchObject({ name: 'QuotaExceededError' });
    vi.restoreAllMocks();
    expect((await loadData()).weights.length).toBe(1);
  });

  it('при ошибке записи приложение не показывает «Записано» и сообщает о проблеме', async () => {
    let store!: ReturnType<typeof useStore>;
    function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
    render(<StoreProvider initial={testData()}><Probe /></StoreProvider>);
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    act(() => { store.update((d) => ({ ...d, weights: [{ id: 'x', date: '2026-03-10', kg: 95 }] })); store.toast('Вес записан'); });
    await waitFor(() => expect(store.saveError).toBe('quota'));
    expect(store.toasts.map((t) => t.text)).not.toContain('Вес записан');
  });

  it('при успешной записи «Записано» появляется после сохранения', async () => {
    let store!: ReturnType<typeof useStore>;
    function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
    render(<StoreProvider initial={testData()}><Probe /></StoreProvider>);
    act(() => { store.update((d) => ({ ...d, weights: [{ id: 'x', date: '2026-03-10', kg: 95 }] })); store.toast('Вес записан'); });
    expect(store.toasts.length).toBe(0);
    await waitFor(() => expect(store.toasts.map((t) => t.text)).toContain('Вес записан'));
    expect((await loadData()).weights[0].kg).toBe(95);
  });
});

describe('Несколько вкладок и установленное приложение', () => {
  beforeEach(async () => { await clearAll(); });

  it('если данные изменила другая вкладка, сохранение не затирает их молча', async () => {
    await saveData(testData());
    await loadData();
    // «Другая вкладка» сохраняет свою версию
    const other = testData({ weights: [{ id: 'o', date: '2026-03-10', kg: 90 }] });
    const db = await raw();
    await db.put('kv', other, 'appdata');
    await db.put('kv', Number(await db.get('kv', 'rev')) + 1, 'rev');
    await expect(saveData(testData())).rejects.toBeInstanceOf(ConflictError);
    expect((await (await raw()).get('kv', 'appdata')).weights.length).toBe(1);
    // осознанный выбор «Оставить мои изменения»
    await saveData(testData(), { force: true });
    expect((await (await raw()).get('kv', 'appdata')).weights.length).toBe(0);
  });

  it('после «Удалить все данные» в другой вкладке старая вкладка не восстанавливает их тихо', async () => {
    await saveData(testData());
    await loadData();
    await (await raw()).clear('kv'); // так выглядит удаление из другой вкладки
    await expect(saveData(testData())).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('Обновление со старых версий и откат', () => {
  beforeEach(async () => { await clearAll(); });

  it('данные версии 1.0 (схема 1) открываются, переносятся и работают в подборе', async () => {
    const v1 = {
      schemaVersion: 1,
      settings: { theme: 'dark', onboarded: true },
      profile: { ...testProfile(), equipment: undefined },
      diary: [{ id: 'e1', date: '2026-03-09', time: '13:00', meal: 'lunch', productId: 'av-308704', name: 'Старая запись', grams: 300, nutrients: { kcal: 400, protein: 30, fat: 10, carbs: 40, fiber: null }, approximate: false, source: 'catalog' }],
      fridge: [], weights: [{ id: 'w1', date: '2026-03-01', kg: 100 }], whoop: [], prefs: { scores: {}, favorites: ['av-308704'] }, userProducts: [], plan: null, savedDays: [], shoppingChecked: [], shoppingExtra: [],
    };
    await (await raw()).put('kv', v1, 'appdata');
    const d = await loadData();
    expect(d.schemaVersion).toBe(SCHEMA_VERSION);
    expect(d.diary[0].name).toBe('Старая запись');
    expect(d.purchases).toEqual([]);
    expect(d.profile!.equipment.fridge).toBe(true);
    expect(d.prefs.favorites).toContain('av-308704');
    expect(await (await raw()).get('kv', `appdata-pre-v${SCHEMA_VERSION}`)).toEqual(v1);
    // приложение на этих данных работает: подбор, бюджет дня, пересмотр целей
    const ctx = testCtx(d);
    expect(generateVariants(ctx, { situation: 'dinner' }).variants.length).toBeGreaterThan(0);
    expect(() => goalReview(d.profile!, d.weights, d.settings, '2026-03-10')).not.toThrow();
  });

  it('данные версии 1.7 (без новых полей) открываются без потерь', async () => {
    const v17: AppData = testData({ diary: [{ id: 'e', date: '2026-03-10', time: '09:00', meal: 'breakfast', productId: null, name: 'Латте, 300 мл', grams: 300, nutrients: { kcal: 150, protein: 8, fat: 6, carbs: 14, fiber: null }, approximate: false, source: 'catalog' }] });
    await (await raw()).put('kv', v17, 'appdata');
    const d = await loadData();
    expect(d).toEqual(migrate(v17));
    expect(unitLabel(d.diary[0])).toBe('мл');
  });

  it('откат на предыдущую версию: новые поля не мешают и не теряются', () => {
    // данные, записанные этой версией: новые поля settings.targetsReview и diary[].unit
    const now = testData({ settings: { theme: 'system', onboarded: true, targetsReview: { date: '2026-03-01', weight: 99 } } });
    now.diary = [{ ...diaryEntryFor(catalogProducts().find((p) => p.name === 'Латте, 300 мл')!, 300, '2026-03-10', 'snack') }];
    // предыдущая версия читает данные той же функцией migrate (схема не менялась — 2)
    expect(now.schemaVersion).toBe(2);
    const old = migrate(JSON.parse(JSON.stringify(now)));
    expect(old.settings.targetsReview).toEqual({ date: '2026-03-01', weight: 99 });
    expect(old.diary[0].unit).toBe('ml');
  });

  it('данные от более новой версии (после отката сайта) открываются, оригинал сохраняется отдельно', async () => {
    const future = { ...testData(), schemaVersion: SCHEMA_VERSION + 1, futureField: { a: 1 } };
    await (await raw()).put('kv', future, 'appdata');
    const d = await loadData();
    expect(d.profile?.calorieTarget).toBe(2000);
    expect((d as unknown as { futureField: unknown }).futureField).toEqual({ a: 1 });
    expect(await (await raw()).get('kv', `appdata-from-v${SCHEMA_VERSION + 1}`)).toEqual(future);
  });
});
