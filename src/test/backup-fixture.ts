// Полный набор данных для проверки резервной копии: заполнено КАЖДОЕ поле AppData (и необязательные внутри).
// Тип Required<AppData>: если в AppData появится новое поле, этот файл перестанет компилироваться —
// значит, новое поле нужно добавить сюда и убедиться, что копия его сохраняет (backup-roundtrip.test.ts).
// Данные вымышленные, не реального человека.
import type { BarcodeMapping } from '../domain/barcodes';
import type {
  AppData, ComboItem, DiaryEntry, FridgeItem, HomeState, Nutrients, Personal, PlannedMeal, Preferences, Product, QuickDraft, QuickDraftItem, Settings, VenuePrefs,
} from '../domain/types';

// Вложенные записи с необязательными полями: тип Required<…> — новое необязательное поле внутри записи
// тоже не соберётся, пока его не добавят сюда (и копия будет проверена с ним).
const settingsFull: Required<Settings> = {
  theme: 'dark', onboarded: true, dayStartHour: 4, lastBackupAt: '2026-11-20', backupSnoozedAt: '2026-12-01',
  startedAt: '2026-10-01', targetsReview: { date: '2026-11-15', weight: 96.4 }, memoryLearning: false, shopStores: [],
};
const nutrientsFull: Required<Nutrients> = { kcal: 396.5, kcalUnknown: false, protein: 25.2, proteinUnknown: false, fat: 18.1, carbs: 31.4, fiber: 0.9 };
const diaryFull: Required<DiaryEntry> = { id: 'd1', date: '2026-12-09', time: '09:12', meal: 'breakfast', productId: 'av-279012', name: 'Сырники', grams: 180, unit: 'g',
  nutrients: nutrientsFull, approximate: false, source: 'catalog', txId: 'tx-1', origin: 'independent' };
const fridgeFull: Required<FridgeItem> = { id: 'f1', productId: 'av-249780', name: 'Котлеты', packageWeight: 400, remainingGrams: 240, purchasedAt: '2026-12-08', expiresAt: '2026-12-12',
  expiresApprox: false, opened: true, openedAt: '2026-12-09', expiresOriginal: '2026-12-15', checkedAt: '2026-12-10', expiryCheckedAt: '2026-12-10', txId: 'tx-2', pantry: true };
const prefsFull: Required<Preferences> = {
  scores: { 'av-279012': 4.5, 'av-370770': -2, 'user-borsch-mamin': 3 }, scoreAt: { 'av-279012': '2026-12-09', 'av-370770': '2026-11-30' },
  favorites: ['av-279012', 'user-borsch-mamin'], disliked: ['av-566068'], hotPreference: 0.4,
  shown: { 'av-566069': { d: '2026-12-10', n: 3 } }, notToday: { 'av-370770': '2026-12-10' },
};
const comboFull: Required<ComboItem> = { productId: 'av-249780', grams: 200, lots: ['f1', 'f2'] };
const mealFull: Required<PlannedMeal> = { meal: 'lunch', items: [comboFull, { productId: 'ref-persimmon-raw', grams: 150 }], locked: true, away: false };
const barcodeFull: Required<BarcodeMapping> = { code: '4600000000015', productId: 'av-370770', packageWeight: 300, source: 'confirmed', at: '2026-12-02T00:00:00.000Z', origin: 'device', note: 'перепутала', removedAt: '2026-12-03T00:00:00.000Z' };
const personalFull: Required<Personal> = { hints: { swipe: '2026-11-02' }, said: { morning: '2026-12-10' }, arina: { at: '2026-12-01', last: 2, pending: true, thanked: '2026-12-02', forced: '2026-12-22.2' }, seenAt: '2026-12-10' };
const homeFull: Required<HomeState> = { dismissed: { 'planned': '2026-12-10T08:00:00.000Z' }, askedOn: '2026-12-10', notEatenOn: '2026-12-09' };
const venueFull: Required<VenuePrefs> = { favorites: ['skuratov'], recent: { skuratov: '2026-12-10T19:50:00.000Z' }, visits: { skuratov: 7 } };
const draftItemFull: Required<QuickDraftItem> = { raw: 'мёд', query: 'мёд', productId: null, optId: 'spoon', count: 1, missing: 'мёд', approx: true, chooseIds: ['ref-honey'], dish: 'Мой бутерброд' };
const draftFull: Required<QuickDraft> = { text: 'хурма и ложка мёда', meal: 'snack', at: '2026-12-11T10:00:00.000Z',
  items: [{ raw: 'хурма', query: 'хурма', productId: 'ref-persimmon-raw', optId: 'piece', count: 1 }, draftItemFull] };

const custom: Product = {
  id: 'user-borsch-mamin', store: 'user', name: 'Борщ мамин', brand: 'Домашний', manufacturer: 'Мама', category: 'Супы',
  role: 'soup', meals: ['lunch', 'dinner'], cuisine: 'русская', serve: 'hot', packageWeight: 1500,
  piece: { unit: 'тарелка', grams: 350, forms: ['тарелка', 'тарелки', 'тарелок'] },
  per100: { kcal: 54, protein: 3.1, fat: 2.4, carbs: 5.2, fiber: null }, price: null, url: 'https://example.org/borsch',
  allergens: ['сельдерей'], allergensKnown: true, heating: 'required', heatingInstructions: 'Разогреть в кастрюле 5 минут',
  airfryer: 'no', portionable: true, source: 'user', checkedAt: '2026-11-02', reliability: 'user',
  needsCooking: false, unit: 'g', fresh: true, seasonal: false, serving: 350,
};
const customDrink: Product = {
  ...custom, id: 'user-kompot', name: 'Компот из сухофруктов', brand: null, manufacturer: null, category: 'Напитки', role: 'drink',
  meals: ['snack'], cuisine: null, serve: 'cold', packageWeight: 1000, piece: undefined, unit: 'ml', url: null,
  per100: { kcal: 38, protein: 0.2, fat: 0, carbs: 9.4, fiber: 0.3 }, allergens: [], heating: 'none', heatingInstructions: null,
};
// 1.30.0: остаток приготовленного дома блюда — свой продукт с отметкой prepared и партия в холодильнике
const preparedSalad: Product = {
  ...custom, id: 'prep-salad-1', name: 'Салат с курицей', brand: null, manufacturer: null, category: 'Приготовлено дома', role: 'meal',
  meals: ['lunch', 'dinner'], cuisine: null, serve: 'cold', packageWeight: 245, piece: undefined, url: null, heating: 'none', heatingInstructions: null,
  per100: { kcal: 162.4, protein: 14.1, fat: 10.2, carbs: 2.3, fiber: 0.6 }, allergens: [], allergensKnown: false, source: 'Приготовлено дома',
  prepared: { at: '2026-12-11T19:00:00.000Z', storage: 'в холодильнике, в закрытом контейнере', hours: 48, from: ['ref-chicken-roasted', 'ref-tomato-raw'] },
};
const customUnknownProtein: Product = {
  ...custom, id: 'user-pirozhok', name: 'Пирожок с капустой из пекарни у дома', brand: null, category: 'Выпечка', role: 'snack',
  per100: { kcal: 230, protein: null, fat: null, carbs: null, fiber: null }, packageWeight: 90, allergensKnown: false, allergens: [],
  piece: { unit: 'шт', grams: 90 }, url: null,
};

export const FULL: Required<AppData> = {
  schemaVersion: 2,
  writtenBy: '1.27.1',
  settings: settingsFull,
  profile: {
    name: 'Тест', sex: 'male', age: 41, heightCm: 182, startWeight: 104.2, currentWeight: 96.4, goalWeight: 85, activity: 'moderate',
    mode: 'lose', calorieTarget: 2150, proteinMin: 140, proteinMax: 170, fatTarget: 70, fiberTarget: 30, mealsPerDay: 3, snacks: true,
    allergies: ['орехи'], dislikes: ['грибы', 'творог'], diet: ['без свинины'],
    equipment: { fridge: true, airfryer: true, microwave: true, stove: false, oven: false, freezer: true },
    milestones: [100, 95, 90, 85], whoopAvgKcal: 2650, targetsFormula: 2, specialNutrition: false,
  },
  diary: [
    diaryFull,
    { id: 'd2', date: '2026-12-09', time: '13:40', meal: 'lunch', productId: 'user-borsch-mamin', name: 'Борщ мамин', grams: 350,
      nutrients: { kcal: 189, protein: 10.85, fat: 8.4, carbs: 18.2, fiber: null }, approximate: true, source: 'user' },
    // 1.25.0: неизвестная калорийность из быстрого ввода — kcal 0 + флаг, не «ноль калорий»
    { id: 'd3', date: '2026-12-09', time: '16:05', meal: 'snack', productId: null, name: 'что-то у коллеги', grams: null,
      nutrients: { kcal: 0, kcalUnknown: true, protein: 0, proteinUnknown: true, fat: null, carbs: null, fiber: null }, approximate: true, source: 'estimate' },
    { id: 'd4', date: '2026-12-09', time: '02:30', meal: 'snack', productId: 'user-kompot', name: 'Компот', grams: 250, unit: 'ml',
      nutrients: { kcal: 95, protein: 0.5, fat: 0, carbs: 23.5, fiber: 0.75 }, approximate: false, source: 'user' },
    { id: 'd5', date: '2026-12-10', time: '20:10', meal: 'dinner', productId: 'skuratov-latte', name: 'Латте в кафе', grams: 300, unit: 'ml',
      nutrients: { kcal: 160, protein: 8, fat: 7.5, carbs: 14, fiber: null }, approximate: true, source: 'restaurant' },
    { id: 'd6', date: '2026-12-10', time: '12:00', meal: 'lunch', productId: 'ref-persimmon-raw', name: 'Хурма', grams: 210,
      nutrients: { kcal: 141, protein: 1.1, fat: 0.6, carbs: 35, fiber: 7.6 }, approximate: true, source: 'fridge' },
    { id: 'd7', date: '2026-12-10', time: '08:00', meal: 'breakfast', productId: null, name: 'Пропустил', grams: null,
      nutrients: { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: 0 }, approximate: false, source: 'skip' },
  ],
  fridge: [
    fridgeFull,
    { id: 'f2', productId: 'av-249780', name: 'Котлеты', packageWeight: 400, remainingGrams: 400, purchasedAt: '2026-12-10', expiresAt: '2026-12-17', opened: false },
    { id: 'f3', productId: 'ref-persimmon-raw', name: 'Хурма', packageWeight: 630, remainingGrams: 420, purchasedAt: '2026-12-07', expiresAt: '2026-12-14', expiresApprox: true, opened: false },
    { id: 'f5', productId: 'prep-salad-1', name: 'Салат с курицей', packageWeight: 245, remainingGrams: 245, purchasedAt: '2026-12-11', expiresAt: '2026-12-13', expiresApprox: true, opened: true, openedAt: '2026-12-11' },
    { id: 'f4', productId: 'user-borsch-mamin', name: 'Борщ мамин', packageWeight: 1500, remainingGrams: 0.5, purchasedAt: '2026-12-05', expiresAt: null, opened: true, expiresOriginal: null },
  ],
  weights: [
    { id: 'w1', date: '2026-10-01', kg: 104.2 }, { id: 'w2', date: '2026-11-01', kg: 99.85 }, { id: 'w3', date: '2026-12-10', kg: 96.4 },
  ],
  waist: [{ id: 'wa1', date: '2026-11-01', cm: 108 }, { id: 'wa2', date: '2026-12-10', cm: 104.5 }],
  whoop: [{ id: 'wh1', date: '2026-12-09', kcal: 2710 }],
  prefs: prefsFull,
  userProducts: [custom, customDrink, customUnknownProtein, preparedSalad],
  plan: {
    createdAt: '2026-12-09T10:00:00.000Z',
    days: [{ date: '2026-12-11', meals: [
      mealFull,
      { meal: 'dinner', items: [], away: true },
    ] }],
  },
  savedDays: [{ id: 'sd1', title: 'Лёгкий день', meals: [{ meal: 'breakfast', items: [{ productId: 'av-279012', grams: 180 }] }] }],
  shoppingChecked: ['av-370770'],
  shoppingExtra: [{ productId: 'av-566069', grams: 300 }],
  shoppingRemoved: ['av-566068'],
  purchases: [
    { id: 'p1', date: '2026-12-08', productId: 'av-249780', packs: 2 }, { id: 'p2', date: '2026-12-10', productId: 'av-279012', packs: 1 },
  ],
  recLog: [{ id: 'r1', date: '2026-12-10', context: 'lunch', productIds: ['av-279012', 'av-249780'], action: 'chosen' }],
  cart: [{ key: 'c1', productId: 'av-370770', packs: 2, grams: 600 }],
  mealDrafts: { 'skuratov': { lines: [{ itemId: 'latte', v: 300 }], meal: 'breakfast', updatedAt: '2026-12-10T09:00:00.000Z' } },
  availability: { scope: 'azbuka', since: '2026-12-10T18:00:00.000Z', ids: ['av-566069'] },
  missingHistory: { 'av-566069': { n: 2, last: '2026-12-10', visit: 'v-2026-12-10' } },
  leftoverAsked: { 'av-249780': '2026-12-09' },
  home: homeFull,
  venuePrefs: venueFull,
  drinkConfigs: { 'skuratov:latte': { size: 300, milk: 'овсяное', addons: ['сироп'], at: '2026-12-10T19:55:00.000Z' } },
  recentTx: { 'eat:av-279012': '2026-12-10T09:12:00.000Z' },
  personal: personalFull,
  barcodes: [
    { code: '4607001234562', productId: 'av-279012', packageWeight: 180, source: 'confirmed', at: '2026-12-09T09:00:00.000Z', origin: 'device', note: 'с кухни' },
    { code: '46070012', productId: 'av-249780', packageWeight: 400, source: 'retailer', at: '2026-12-01T00:00:00.000Z', origin: 'import' },
    barcodeFull,
  ],
  quickMap: { 'хлеб': 'av-566068', 'борщ': 'user-borsch-mamin', 'мой компот': 'user-kompot' },
  portionPrefs: { 'av-566068': { optId: 'slice-thick', count: 2 }, 'ref-persimmon-raw': { optId: 'piece-m', count: 1 } },
  packCounts: { 'av-566068': 12 },
  pantry: [
    { productId: 'ref-persimmon-raw', status: 'have', addedAt: '2026-12-10' }, { productId: 'av-566069', status: 'low', addedAt: '2026-12-10' },
    { productId: 'av-370770', status: 'out', addedAt: '2026-12-09' }, { productId: 'user-kompot', status: 'unknown', addedAt: '2026-12-11' },
  ],
  dishes: [{ id: 'dish-sandwich', name: 'Мой бутерброд', createdAt: '2026-12-10T08:00:00.000Z', updatedAt: '2026-12-11T08:00:00.000Z', items: [
    { productId: 'av-566068', optId: 'slice', count: 2, grams: 60 }, { productId: 'ref-persimmon-raw', optId: 'piece', count: 1, grams: 168 },
  ] }],
  dishPromptOff: ['av-566068+ref-persimmon-raw'],
  tastePairs: { 'chicken-salad|mustard-oil': { n: 2, at: '2026-12-11' }, 'tvorog|honey': { n: 1, at: '2026-12-10' } },
  habitsOff: { 'c:av-566068|ref-persimmon-raw': '2026-12-11', 'p:ref-tvorog-5': '2026-12-09' },
  quickDraft: draftFull,
};
