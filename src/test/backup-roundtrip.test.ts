// Резервная копия: экспорт → JSON-файл → импорт возвращает ВСЕ данные без потерь (каждое поле AppData),
// и копии из прошлых версий приложения (старая схема) восстанавливаются.
import { describe, expect, it } from 'vitest';
import { makeBackup, parseBackup } from '../domain/backup';
import { emptyData, SCHEMA_VERSION } from '../domain/data';
import type { AppData } from '../domain/types';
import { FULL } from './backup-fixture';

/** Как файл выглядит после сохранения: только то, что переживает JSON (undefined-поля исчезают).
 * Пометку writtenBy (какая версия записала) сравниваем отдельно: копия ставит версию, которая её сохранила. */
const asFile = (d: unknown) => { const x = JSON.parse(JSON.stringify(d)); if (x && typeof x === 'object' && 'schemaVersion' in x) delete x.writtenBy; return x; };
const roundTrip = (d: unknown, schemaVersion = SCHEMA_VERSION) => {
  const file = { ...makeBackup(d as AppData), schemaVersion };
  return parseBackup(JSON.stringify(file, null, 1));
};

describe('резервная копия: полный круг без потерь', () => {
  it('фикстура заполняет каждое поле AppData', () => {
    // Required<AppData> проверяет это при сборке; здесь — что ни одно поле не пустое
    for (const [k, v] of Object.entries(FULL)) {
      expect(v, k).not.toBeUndefined();
      if (Array.isArray(v)) expect(v.length, k).toBeGreaterThan(0);
      else if (v && typeof v === 'object') expect(Object.keys(v).length, k).toBeGreaterThan(0);
    }
  });

  it('экспорт → импорт возвращает данные один в один', () => {
    const r = roundTrip(FULL);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.skipped).toEqual([]);
    expect(asFile(r.data)).toEqual(asFile(FULL));
  });

  it('копия помечена версией приложения, которая её сохранила', async () => {
    const { APP_VERSION } = await import('../app/about');
    const b = makeBackup(FULL);
    expect(b.appVersion).toBe(APP_VERSION);
    if (APP_VERSION !== 'dev') expect(b.data.writtenBy).toBe(APP_VERSION);
    // данные от более новой версии свою пометку не теряют
    expect(makeBackup({ ...FULL, writtenBy: '99.0.0' }).data.writtenBy).toBe('99.0.0');
  });

  it('повторный круг (копия восстановленной копии) тоже без изменений', () => {
    const r1 = roundTrip(FULL);
    if (!r1.ok) throw new Error('first');
    const r2 = roundTrip(r1.data);
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(asFile(r2.data)).toEqual(asFile(FULL));
  });

  it('по разделам: ничего не теряется ни в одном', () => {
    const r = roundTrip(FULL);
    if (!r.ok) throw new Error(r.errors.join());
    const d = r.data;
    expect(d.diary).toHaveLength(FULL.diary.length);
    expect(d.diary.find((e) => e.id === 'd3')!.nutrients).toMatchObject({ kcal: 0, kcalUnknown: true, proteinUnknown: true });
    expect(d.diary.find((e) => e.id === 'd4')!.unit).toBe('ml');
    expect(d.fridge).toEqual(FULL.fridge);
    expect(d.purchases).toEqual(FULL.purchases);
    expect(d.shoppingExtra).toEqual(FULL.shoppingExtra);
    expect(d.prefs).toEqual(FULL.prefs);
    expect(d.portionPrefs).toEqual(FULL.portionPrefs);
    expect(d.packCounts).toEqual(FULL.packCounts);
    expect(d.userProducts).toEqual(asFile(FULL.userProducts));
    expect(d.savedDays).toEqual(FULL.savedDays);
    expect(d.pantry).toEqual(FULL.pantry);
    expect(d.quickMap).toEqual(FULL.quickMap);
    expect(d.barcodes).toEqual(FULL.barcodes);
    // 1.28–1.30: черновик быстрого ввода, твои блюда, отказы от названия, остаток приготовленного блюда
    expect(d.quickDraft).toEqual(FULL.quickDraft);
    expect(d.dishes).toEqual(FULL.dishes);
    expect(d.dishPromptOff).toEqual(FULL.dishPromptOff);
    expect(d.tastePairs).toEqual(FULL.tastePairs);
    expect(d.habitsOff).toEqual(FULL.habitsOff);
    expect(d.userProducts.find((p) => p.id === 'prep-salad-1')?.prepared).toEqual(FULL.userProducts.find((p) => p.id === 'prep-salad-1')!.prepared);
    expect(d.fridge.find((f) => f.id === 'f5')).toEqual(FULL.fridge.find((f) => f.id === 'f5'));
    expect(d.weights).toEqual(FULL.weights);
    expect(d.waist).toEqual(FULL.waist);
    expect(d.profile).toEqual(FULL.profile);
    expect(d.settings).toEqual(FULL.settings);
  });
});

// Поля по версиям: копия, сделанная старой версией, не содержит полей, появившихся позже.
// Схема данных: v1 (до 1.3) → v2. Остальные поля добавлялись как необязательные без смены номера схемы.
const LATER_FIELDS: [string, (keyof AppData)[]][] = [
  ['1.38 → без замеров талии', ['waist']],
  ['1.35 → без забытых привычек', ['waist', 'habitsOff']],
  ['1.31 → без вкусов в контексте', ['waist', 'tastePairs', 'habitsOff']],
  ['1.29 → без своих блюд', ['waist', 'habitsOff', 'dishes', 'dishPromptOff', 'tastePairs']],
  ['1.28 → без черновика быстрого ввода', ['waist', 'habitsOff', 'quickDraft', 'dishes', 'dishPromptOff', 'tastePairs']],
  ['1.27 → без «Всегда дома»', ['waist', 'habitsOff', 'pantry', 'quickDraft', 'dishes', 'dishPromptOff']],
  ['1.26 → без памяти быстрого ввода', ['waist', 'habitsOff', 'pantry', 'quickMap', 'portionPrefs', 'packCounts', 'quickDraft', 'dishes', 'dishPromptOff']],
  ['1.24 → без штрихкодов', ['waist', 'habitsOff', 'quickDraft', 'dishes', 'dishPromptOff', 'tastePairs', 'pantry', 'quickMap', 'portionPrefs', 'packCounts', 'barcodes']],
  ['1.21 → без пропусков в магазине и «Остальное дома?»', ['waist', 'habitsOff', 'quickDraft', 'dishes', 'dishPromptOff', 'tastePairs', 'pantry', 'quickMap', 'portionPrefs', 'packCounts', 'barcodes', 'missingHistory', 'leftoverAsked', 'personal']],
  ['1.15 → без заведений и наличия', ['waist', 'habitsOff', 'quickDraft', 'dishes', 'dishPromptOff', 'tastePairs', 'pantry', 'quickMap', 'portionPrefs', 'packCounts', 'barcodes', 'missingHistory', 'leftoverAsked', 'personal', 'availability', 'venuePrefs', 'drinkConfigs', 'recentTx', 'mealDrafts', 'home', 'shoppingRemoved', 'cart']],
];

describe('совместимость: копии из прошлых версий', () => {
  for (const [label, drop] of LATER_FIELDS) {
    it(label, () => {
      const old: Record<string, unknown> = asFile(FULL);
      for (const k of drop) delete old[k];
      const r = roundTrip(old, 2);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      // всё, что было в старой копии, восстановлено как было
      for (const k of Object.keys(old)) expect(asFile(r.data)[k], k).toEqual(old[k]);
    });
  }

  it('схема v1 (самые первые копии): без покупок, истории подбора и начала суток', () => {
    const old: any = asFile(FULL);
    for (const k of LATER_FIELDS.at(-1)![1]) delete old[k];
    delete old.purchases; delete old.recLog;
    delete old.settings.dayStartHour; delete old.settings.backupSnoozedAt; delete old.settings.targetsReview;
    old.schemaVersion = 1;
    old.userProducts[0].category = 'Вредности';
    const r = roundTrip(old, 1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const d = r.data;
    expect(d.schemaVersion).toBe(SCHEMA_VERSION);
    expect(d.purchases).toEqual([]);
    expect(d.recLog).toEqual([]);
    expect(d.settings.dayStartHour).toBe(5);
    // ночная запись (02:30) по старым календарным суткам переносится во вчерашний день — так задумано (1.17.0)
    expect(d.diary.find((e) => e.id === 'd4')!.date).toBe('2026-12-08');
    // остальные записи дневника не тронуты
    expect(d.diary.filter((e) => e.id !== 'd4')).toEqual(old.diary.filter((e: any) => e.id !== 'd4'));
    expect(d.userProducts[0].category).toBe('Чипсы и снеки');
    expect(d.fridge).toEqual(old.fridge);
    expect(d.weights).toEqual(old.weights);
    expect(d.prefs).toEqual(old.prefs);
    expect(d.profile).toEqual(old.profile);
  });

  it('копия совсем без необязательных разделов (минимальная) открывается', () => {
    const r = roundTrip({ schemaVersion: 1, settings: { theme: 'system', onboarded: true }, profile: FULL.profile, diary: [], fridge: [], weights: [] }, 1);
    expect(r.ok).toBe(true);
    if (r.ok) expect(Object.keys(r.data).sort()).toEqual(expect.arrayContaining(Object.keys(emptyData())));
  });

  it('копия от более новой версии не восстанавливается молча, а объясняет почему', () => {
    const r = roundTrip(FULL, SCHEMA_VERSION + 1);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/более новой версией/);
  });
});

// 1.27.2: более старая версия приложения (старый кэш установленного приложения) открывает и сохраняет данные новой.
// Она не должна молча терять то, чего не знает. Здесь «будущие» поля и значения имитируют следующую версию.
describe('вперёд-совместимость: данные из более новой версии не теряются', () => {
  const future = () => {
    const d: any = asFile(FULL);
    d.futureSection = { a: 1, list: [1, 2] }; // новый раздел целиком
    d.settings.futureSetting = 'x';
    d.profile.futureGoal = 7;
    d.diary[0].futureMark = true;
    d.fridge[0].futureBatch = 'lot-9';
    d.userProducts[0].futureField = { k: 1 };
    d.pantry.push({ productId: 'av-279012', status: 'future-status', addedAt: '2026-12-12', note: 'новое' });
    d.pantry[0].futureNote = 'n';
    d.personal.futureCounter = 3;
    d.barcodes[0].futureConfidence = 0.9;
    d.prefs.futurePref = { x: 1 };
    d.waist[0].futureSite = 'navel';
    d.writtenBy = '9.0.0';
    return d;
  };
  it('загрузка (migrate) сохраняет всё неизвестное: новые разделы, поля и значения', async () => {
    const { migrate } = await import('../domain/data');
    const f = future();
    expect(JSON.parse(JSON.stringify(migrate(f)))).toEqual(f);
  });
  it('восстановление копии из более новой версии: всё на месте и есть предупреждение', () => {
    const f = future();
    const r = parseBackup(JSON.stringify({ app: 'well-fed', schemaVersion: SCHEMA_VERSION, appVersion: '9.0.0', data: f }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.newerApp).toBe('9.0.0');
    expect(r.data.writtenBy).toBe('9.0.0');
    for (const k of ['futureSection', 'settings', 'profile', 'diary', 'fridge', 'userProducts', 'pantry', 'personal', 'barcodes', 'prefs', 'waist']) expect(asFile(r.data)[k], k).toEqual(f[k]);
  });
  it('копия своей или старой версии — без предупреждения', () => {
    const r = roundTrip(FULL);
    expect(r.ok && r.newerApp).toBeFalsy();
  });
  it('сравнение версий', async () => {
    const { isNewerVersion } = await import('../domain/data');
    expect(isNewerVersion('1.28.0', '1.27.2')).toBe(true);
    expect(isNewerVersion('1.27.10', '1.27.9')).toBe(true);
    expect(isNewerVersion('1.27.2', '1.27.2')).toBe(false);
    expect(isNewerVersion('1.27.1', '1.27.2')).toBe(false);
    expect(isNewerVersion('dev', '1.0.0')).toBe(false);
    expect(isNewerVersion(undefined, '1.0.0')).toBe(false);
  });
});
