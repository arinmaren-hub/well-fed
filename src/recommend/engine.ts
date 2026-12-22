import { purchasable } from '../data/catalogIntegrity';
import { homeReadyReferenceIds, referenceProducts } from '../data/reference';
import { produceUnit } from '../domain/naturalUnits';
import { comboHabits, comboKey } from './habits';
import { coherencePenalty, courseOf, flavorOf, isRawStarter, learnedPortions, mealCompatibility, servingOptions, venueOversized, wholeFishPiece } from './courses';
import { gateTemplates, situationIntent, sweetsAllowed, SWEET_NAME, type Intent } from './intent';
// Локальный алгоритм рекомендаций Well Fed.
// Порядок приоритетов: безопасность → бытовые возможности → достаточное питание → калорийность →
// белок → сытость → предпочтения → разнообразие → продукты дома → удобство покупки.
// Комбинации оцениваются по диапазонам, а не по точному совпадению.

import { allergyVerdict, compositionKnown, productAllergens } from '../domain/allergens';
import { dayBudget, mealBudget, recentProductIds } from '../domain/day';
import { addDays, dayHour, daysBetween, expiryRef, isLateNight } from '../domain/dates';
import { mealAt } from '../domain/mealTiming';
import { prefScore } from '../domain/prefs';
import { balanceSnapshot, fiberFor, fiberGoalToday, fiberLikely, foodProfile, plantKeys, plantSideName, PRODUCE_GOAL_G, toHistory, type BalanceSnapshot, type HistoryEntry, type PlantGroup } from '../domain/foodGroups';
import { displayName, nutrientsFor, plausibleNutrition, round, sumNutrients } from '../domain/nutrition';
import type { ComboItem, DiaryEntry, FridgeItem, MealType, Preferences, Product, Profile, Role } from '../domain/types';

export interface Ctx {
  products: Product[];
  profile: Profile;
  prefs: Preferences;
  diary: DiaryEntry[];
  fridge: FridgeItem[];
  today: string;
  hour: number;
  /** Временно нет в магазине или заведении (на этот визит): не предлагать, но и не считать нелюбимым */
  unavailable?: Set<string>;
  /** 1.21.1: «нет в магазине» в разных визитах подряд — мягкий минус к покупке (не вкус; со временем проходит) */
  missing?: Map<string, number>;
  /** 1.31.0: подтверждённые порции из «Что съедено?» (граммы): размер порции в подборе, но не повод предлагать чаще */
  portions?: Map<string, number>;
  /** 1.36.0: забытые в «Памяти» привычки */
  habitsOff?: Record<string, string>;
  /**
   * 1.46.0: в каких магазинах каталога человек покупает (Settings.shopStores). Нет поля — как раньше (все).
   * Товары других магазинов предлагаются, только если уже есть дома.
   */
  shopStores?: string[];
  /**
   * 1.46.0: план на несколько дней для того, кто не покупает в магазинах каталога: готовое к еде из общего справочника
   * можно «купить в своём магазине» (без цены и упаковки), а не только доесть из дома.
   */
  planReference?: boolean;
}

/** Магазин каталога (а не заведение, свой продукт или общий справочник): из него предлагают купить */
const isRetailStore = (p: Product) => !p.venue && p.store !== 'user' && p.store !== 'reference' && p.store !== 'generic';

export type Situation =
  | 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'sweet' | 'hungry' | 'hot' | 'tasty' | 'quick' | 'fridge' | 'surprise';

export const SITUATIONS: { id: Situation | 'restaurant'; label: string }[] = [
  { id: 'breakfast', label: 'Хочу позавтракать' },
  { id: 'lunch', label: 'Хочу пообедать' },
  { id: 'dinner', label: 'Хочу поужинать' },
  { id: 'snack', label: 'Хочу перекусить' },
  { id: 'sweet', label: 'Хочу сладкого' },
  { id: 'hungry', label: 'Очень хочется есть' },
  { id: 'hot', label: 'Хочу горячую еду' },
  { id: 'tasty', label: 'Хочу чего-нибудь вкусного' },
  { id: 'quick', label: 'Нужно быстро что-нибудь купить' },
  { id: 'restaurant', label: 'Хочу поесть в ресторане' },
  { id: 'fridge', label: 'Использовать продукты из холодильника' },
  { id: 'surprise', label: 'Не знаю, удиви меня' },
];

export type Tier = 'light' | 'balanced' | 'hearty';
export const TIER_LABEL: Record<Tier, string> = { light: 'Лёгкий', balanced: 'Сбалансированный', hearty: 'Сытный' };
/** Начало названия без бренда и уточнений: «Тартар из лосося», «Котлеты из говядины». */
/** Что после вскрытия надо убрать в холодильник (свежие фрукты и овощи, сладости и снеки — нет) */
const PERISHABLE_ROLES = new Set<string>(['main', 'meal', 'soup', 'salad', 'side', 'breakfast', 'sandwich', 'dairy']);
const MAIN_LIKE = new Set<string>(['main', 'meal', 'soup', 'breakfast', 'sandwich', 'salad']);

/**
 * Какой вариант показать первым (остальные — по «Ещё варианты»): сбалансированный, при сильном голоде — сытный.
 * 1.22.1: но если лучший по оценке вариант доедает то, что уже есть дома, а выбранный по уровню — нет, первым идёт домашний.
 */
export function firstShownIndex(variants: Combo[], situation: Situation | undefined, fridge: FridgeItem[], today: string): number {
  if (!variants.length) return -1;
  const want = situation === 'hungry' ? 'hearty' : 'balanced';
  const byTier = Math.max(0, variants.findIndex((v) => (v as Variant).tier === want));
  const home = fridgeMap(fridge, today);
  const usesHome = (v: Combo) => v.items.some((i) => home.has(i.productId));
  if (usesHome(variants[byTier])) return byTier;
  const best = variants.reduce((b, v, k) => (usesHome(v) && (b < 0 || v.score > variants[b].score) ? k : b), -1);
  return best >= 0 ? best : byTier;
}

export function nameStem(name: string): string {
  // «Тартар из лосося» и «Тартар из тунца» — одно семейство: после предлога дальше не смотрим
  const w = name.toLowerCase().replace(/ё/g, 'е').split(/[,«(]/)[0].trim().split(/\s+/);
  const cut = w.findIndex((x, i) => i > 0 && /^(из|с|со|в|на|по|под|для)$/.test(x));
  return w.slice(0, cut > 0 ? cut : 2).join(' ');
}
const famCache = new WeakMap<object, { key: string; s: Set<string> }>();
/** Семейства основных блюд, съеденных вчера и сегодня. */
function recentMainFamilies(diary: DiaryEntry[], today: string, idx: Map<string, Product>): Set<string> {
  const c = famCache.get(diary);
  if (c && c.key === today) return c.s;
  const from = addDays(today, -1);
  const s = new Set<string>();
  for (const e of diary) {
    if (e.date < from || e.date > today || !e.productId) continue;
    const p = idx.get(e.productId);
    if (p && MAIN_LIKE.has(p.role)) s.add(nameStem(p.name));
  }
  famCache.set(diary, { key: today, s });
  return s;
}
const stemCache = new WeakMap<object, { key: string; m: Map<string, number> }>();
/** Сколько раз за 7 дней ели продукты с тем же началом названия (по записям дневника). */
/**
 * Повтор семейства блюда за неделю (общая логика подсказок на день и плана на неделю): тартар из лосося и из тунца — одно и то же.
 * Для перекусов сильнее. stems — сколько раз семейство было за 7 дней (разные приёмы).
 */
export function stemRepeatPenalty(products: Product[], stems: Map<string, number>, meal: MealType, fixed?: Set<string>): number {
  let pen = 0;
  for (const p of products) {
    if (fixed?.has(p.id) || p.role === 'veg' || p.role === 'fruit' || p.role === 'salad') continue;
    const n = stems.get(nameStem(p.name)) ?? 0;
    if (n) pen += Math.min(meal === 'snack' ? 16 : 6, n * (meal === 'snack' ? 8 : 2));
  }
  return pen;
}
function recentStems(diary: DiaryEntry[], today: string, idx: Map<string, Product>): Map<string, number> {
  const c = stemCache.get(diary);
  if (c && c.key === today) return c.m;
  const from = addDays(today, -7);
  const m = new Map<string, number>();
  const seen = new Set<string>();
  for (const e of diary) {
    if (!e.productId || e.date < from || e.date > today || e.source === 'skip') continue;
    const p = idx.get(e.productId);
    if (!p) continue;
    const k = nameStem(p.name);
    const once = `${e.date}|${e.meal}|${k}`;
    if (seen.has(once)) continue;
    seen.add(once);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  stemCache.set(diary, { key: today, m });
  return m;
}

const TIER_FACTOR: Record<Tier, number> = { light: 0.75, balanced: 1, hearty: 1.3 };

export interface Combo {
  key: string;
  items: ComboItem[];
  kcal: number;
  protein: number;
  fat: number | null;
  carbs: number | null;
  fiber: number | null;
  fiberPartial: boolean;
  /** Оценка клетчатки для подбора (диапазон, г). Только для ранжирования, на экране не показывается. */
  fiberEstimate?: { low: number; likely: number; high: number };
  score: number;
  reasons: string[];
  warnings: string[];
  fromFridge: string[];
  toBuy: string[];
  approximate: boolean;
  /** 1.20.0: необязательное дополнение («если захочется, на десерт можно мандарин»). Не входит в items, итоги,
   *  покупки, запасы и дневник, пока человек сам его не добавит. */
  optional?: { item: ComboItem; text: string };
}

export interface Variant extends Combo {
  tier: Tier;
}

// ---------- фильтры безопасности и быта ----------

function textHits(p: Product, words: string[]): boolean {
  const name = p.name.toLowerCase();
  return words.some((w) => w.trim().length > 2 && name.includes(w.trim().toLowerCase().slice(0, Math.max(4, w.trim().length - 2))));
}

/** Мясо и птица (без рыбы). Имена сравниваются после замены «ё» на «е». */
const MEAT = /копчен|ветчин|колбас|куриц|курин|кур[иыа](?![а-яё])|цыпл|индейк|говяд|телят|свин|бекон|карбонад|мяс|утк[аиуой]|утин|гус[ья]|перепел|кролик|баран|ягн|оленин|печень(?! трески)|язык|котлет|биточ|бефстроганов|ростбиф|пастрами|кебаб|сосиск|сардел|пельмен|плов|болоньез|прошутто|хамон|салями|пепперони|чоризо|бастурм|буженин|грудинк|окорок|чихиртм|фрикадел|тефтел|гуляш|шашлык|люля|шаверм|шаурм|наггетс|стрипс|чикен|бургер|паштет|холодец|сало(?![а-яё])|фо |карбонара|чили кон карне|говяж|щечк|клопс|чахохбил|жарко(?:е|го)(?! из (гриб|овощ))|солянк|харчо|харир|кукси|брискет|корн-?дог|кордон|крок-? ?(месье|мадам)|митбол|чикенбол|парм(?:[аеу](?![а-яё])|о[йю])|пармск|хинкал|манты|чебурек|беляш|самс[аы]|стейк(?! из (лосос|семг|тунц|рыб|форел|цветн|капуст|тыкв))|ребр[аыо]|рульк|холодец|студень|заливное(?! из (рыб|судак|языка трески))|кай(?![а-яё])|биг (спешиал|хит)|гранд(?![а-яё])|(?<![а-яё])фо(?![а-яё])/i;
/** Рыба и морепродукты. */
const FISH = /уха|эсколар|горбуш|минта|дорад|сибас|суши|ролл|рыб|тун[ец]|тунц|лосос|семг|форел|треск|судак|сельд(?!ере)|скумбри|анчоус|сардин|шпрот|кильк|палтус|угор|унаги|кижуч|нерк|балык|(?<!кабачковая |баклажанная |овощная )икр(?!а (кабачк|баклажан|овощ))|кревет|краб|раков|лангуст|кальмар|мидии|осьмин|гребеш|морепродукт|фиш(?![а-яё])|корюшк|окун|камбал|лакедр|желтохвост|щук|щуч|(?<![а-яё])сом(?![а-яё])|карп(?![а-яё])|налим|тилапи|(?<![а-яё])хек|пикш|зубатк|мойв|сайр|муксун|омул|нельм|(?<![а-яё])сиг(?![а-яё])|осетр|стерляд|тюрбо|барабулк|навага|путасу|пангасиус|дорадо|филадельфи|калифорни|поке(?![а-яё])|мимоз|морской бриз|том ям|нэм|гедз|онигири с (тунц|лосос|кревет)/i;
/**
 * Блюда, где мясо, рыба или мясной бульон обычны, но по названию не видны (борщ, щи, голубцы, лазанья).
 * Для вегетарианского меню и поста такие блюда без явной пометки «постный/овощной» не предлагаем:
 * «не нашли слово» не значит «без мяса» (Аудит 03, P0).
 */
const MEAT_UNLESS_MARKED = /борщ|щи(?![а-яё])|рассольник|голубц|лазань|пад тай|буррито|кесадиль|мексиканск|снек бокс|бульон|суп(?![а-яё])|суп-лапш|лапша куриная|пельмен|вареник с мяс|сэндвич|клаб|ролл|бургер|шаверм|пицц/i;
const VEG_MARK = /постн|овощн|веган|вегетар|гриб|шампиньон|тыкв|гаспачо|чечевиц|сельдер|кабач|брокол|спарж|горош|минестрон|авокадо|фасол|томатн(?!ом соус)|свекольн|со шпинатом|с овощами гриль|с моцарелл|с сыром|сырн|фалафел|хумус|маргарит|четыре сыр|с баклажан|с авокадо|огурц/i;
/** Категории каталога, где всё — мясо/птица или рыба/морепродукты, как бы ни называлось блюдо. */
const MEAT_CATEGORIES = new Set(['Мясо', 'Птица', 'Бургеры', 'Колбасы', 'Мясные деликатесы']);
const FISH_CATEGORIES = new Set(['Рыба', 'Морепродукты', 'Роллы', 'Суши']);
const hasMeat = (p: Product) => MEAT_CATEGORIES.has(p.category) || MEAT.test(dietText(p));
const hasFish = (p: Product) => {
  if (FISH_CATEGORIES.has(p.category) || FISH.test(dietText(p))) return true;
  const { declared } = productAllergens(p);
  return declared.has('рыба') || declared.has('ракообразные') || declared.has('моллюски');
};
/** Обычно с мясом, даже если в названии есть овощи или соус (голубцы в томатном соусе, клаб-сэндвич, цезарь). Снимает только явная пометка. */
const MEAT_TYPICAL = /голубц|клаб|цезар/i;
const STRICT_VEG_MARK = /постн|веган|вегетар/i;
const maybeMeat = (p: Product) => {
  const t = dietText(p);
  if (MEAT_TYPICAL.test(t)) return !STRICT_VEG_MARK.test(t);
  return MEAT_UNLESS_MARKED.test(t) && !VEG_MARK.test(t);
};
const dietText = (p: Product) => p.name.toLowerCase().replace(/ё/g, 'е');
const DIET_RULES: Record<string, RegExp> = {
  'без свинины': /свин|бекон|крок-? ?(месье|мадам)|парм(?:[аеу](?![а-яё])|о[йю])|пармск|кордон|корн-?дог|нэм|мортаделл|пастрами|карбонад|корейк|рульк|пепперони|прошутто|хамон|салями|чоризо|сало(?![а-яё])|грудинк|буженин|(ветчин|колбас|сосиск|сардел)(?![а-я ]*(из |с )?(индейк|куриц|курин|говяд|говяж|телят))/i,
  'без алкоголя': /вино|пиво|коктейл/i,
};

/** В строгий пост белка из разрешённых продуктов меньше — не гонимся за полной нормой, иначе подбор упирается в 1–2 блюда. */
// 1.45 (решение Арины): пост меняет допустимые источники белка, а не потребность в нём — множитель ×0,6 убран.
export function fastingProteinFactor(_profile: Profile): number {
  return 1;
}
export function isFasting(profile: Profile): boolean {
  return profile.diet.some((d) => d.startsWith('пост'));
}

/** Пост: без мяса, птицы, молочного и яиц. «Пост с рыбой» — рыба и морепродукты разрешены. */
const FAST_HIDDEN_ANIMAL = /ризотто|паст[аы](?![а-яё])|фарфалле|спагетти|пенне|лапш|пирог|пирож|выпечк|кекс|маффин|печень[ея]|торт|соус|крем-суп|суп-пюре|теплый салат|запеч/i;
function fastingOk(p: Product, fishAllowed: boolean): boolean {
  if (hasMeat(p) || maybeMeat(p)) return false;
  // Обычно содержат яйца, масло или молочное, даже если это не видно по названию
  if (/цезар|протеинов|майонез|сливоч|пармезан|сыр(?!ник)|сырник|масл(?!ин|о (оливк|растит|подсолн|кунжут|льнян))|круассан|брецел|бриош|блин|оладь|панкейк|запеканк|омлет|молоч|на молоке|топлен|творог|творож|сметан|кефир|йогурт|рикотт|моцарелл/i.test(dietText(p))) return false;
  if (!fishAllowed && hasFish(p)) return false;
  const { declared, inferred } = productAllergens(p);
  for (const a of ['молоко', 'яйцо']) if (declared.has(a) || inferred.has(a)) return false;
  if (!fishAllowed) for (const a of ['рыба', 'ракообразные', 'моллюски']) if (declared.has(a) || inferred.has(a)) return false;
  // Ревью RC: на карточках av.ru нет списка ингредиентов. Блюда, где масло, яйца или молоко обычно есть, но не видны по названию
  // (ризотто, паста, лапша, выпечка, соусы), без подтверждённых аллергенов в пост не предлагаем — только явно постные или веганские.
  if (!compositionKnown(p) && FAST_HIDDEN_ANIMAL.test(dietText(p)) && !/постн|веган/i.test(dietText(p))) return false;
  return true;
}

export interface SafetyResult {
  ok: boolean;
  warning?: string;
  /** Исключено только потому, что состав не подтверждён (при аллергии). */
  unknownComposition?: boolean;
}

const safetyCache = new WeakMap<Profile, WeakMap<Preferences, WeakMap<Product, SafetyResult>>>();
export function safety(p: Product, profile: Profile, prefs: Preferences): SafetyResult {
  let a = safetyCache.get(profile); if (!a) { a = new WeakMap(); safetyCache.set(profile, a); }
  let b = a.get(prefs); if (!b) { b = new WeakMap(); a.set(prefs, b); }
  let r = b.get(p); if (!r) { r = safetyRaw(p, profile, prefs); b.set(p, r); }
  return r;
}
function safetyRaw(p: Product, profile: Profile, prefs: Preferences): SafetyResult {
  if (p.needsCooking) return { ok: false };
  if (prefs.disliked.includes(p.id)) return { ok: false };
  if (profile.dislikes.length && textHits(p, profile.dislikes)) return { ok: false };
  for (const d of profile.diet) {
    const re = DIET_RULES[d];
    if (re && re.test(dietText(p))) return { ok: false };
    if (d === 'вегетарианское' && (hasMeat(p) || hasFish(p) || maybeMeat(p))) return { ok: false };
    if (d === 'пост' && !fastingOk(p, false)) return { ok: false };
    if (d === 'пост, рыба можно' && !fastingOk(p, true)) return { ok: false };
  }
  const v = allergyVerdict(p, profile.allergies);
  if (v.verdict === 'contains' || v.verdict === 'likely') return { ok: false };
  // Аудит 02 (P0): при аллергии продукт с неподтверждённым составом не рекомендуем.
  // Совпадение по названию не доказывает отсутствие аллергена, поэтому «не нашли слово» ≠ «безопасно».
  if (v.verdict === 'safe-unknown') return { ok: false, unknownComposition: true };
  return { ok: true };
}

/** Можно ли подать блюдо с имеющимся оборудованием. Горячее без способа разогрева допустимо только как «можно есть холодным» — такое не рекомендуем. */
export function householdOk(p: Product, profile: Profile): boolean {
  if (p.heating === 'required') return profile.equipment.airfryer || profile.equipment.microwave || profile.equipment.oven || profile.equipment.stove;
  return true;
}

export function canHeat(profile: Profile) {
  const e = profile.equipment;
  return e.airfryer || e.microwave || e.oven || e.stove;
}

// ---------- порции ----------

// Порции: src/recommend/courses.ts servingOptions() — по виду продукта и выученной порции, а не по весу пачки.

// ---------- совместимость ----------

/** Основа продукта: два продукта с одной основой в одном приёме — дубль (сырники + творог, котлеты + салат с курицей). */
const BASES: [string, RegExp][] = [
  ['творог', /творог|творож|сырник|чизкейк/i],
  ['йогурт', /йогурт|кисломолоч|кефир|хай-про|биойогурт/i],
  ['курица', /куриц|курин|птиц|цыпл|индейк/i],
  ['говядина', /говяд|телят|бефстроган|болоньез/i],
  ['рыба', /лосос|треск|тунц|сёмг|семг|форел|рыб|скумбри|печень трески/i],
  ['картофель', /картоф|пюре/i],
  ['сладкое', /десерт|тирамису|панна|батончик|мусс/i],
];
const SWEET_BREAKFAST = /творог|творож|сырник|запеканк|каша|овсян|чиа|оладь|панкейк|блинчики (с яблок|с солён|на топл|со сгущ|с варён|с варен|с творог|с ягод|с джем|с вишн)|йогурт|кефир|гранол|мюсли|смузи-?боул/i;
/** Сладкое к завтраку или перекусу: не сочетаем с солёными блюдами (овсянка + капустный салат). */
const isSweetDish = (p: Product) => (p.role === 'breakfast' || p.role === 'dairy' || p.role === 'snack') && (SWEET_BREAKFAST.test(p.name) || SWEET_NAME.test(p.name));
const SAVORY_ROLES: Role[] = ['veg', 'salad', 'main', 'side', 'soup', 'meal', 'sandwich'];

/** Штраф за то, что продукт уже недавно предлагали (даже если его не выбрали). */
export function shownPenalty(prefs: Preferences, id: string, today: string): number {
  const r = prefs.shown?.[id];
  if (!r) return 0;
  const age = daysBetween(r.d, today);
  if (age <= 0) return Math.min(18, 8 * r.n); // 1.19.5: 6 → 8, иначе гарнир с клетчаткой повторялся при повторном открытии
  // Аудит 02: вчерашний лучший вариант штрафуется сильнее — после сужения пула (аллергии, совместимость) иначе он повторялся день в день
  if (age === 1) return Math.min(14, 7 * r.n);
  if (age === 2) return 3;
  return 0;
}

/**
 * Pre-Beta Remediation (разбор CSV): штраф за недавнее — одна логика для подбора и для «Собрать самому».
 * Съедено сегодня/вчера/2–4 дня назад, то же основное блюдо под другим артикулом, недавно показанное.
 * Открытая упаковка дома — штраф вдвое мягче (доесть естественно). Выбранное человеком (fixed) семейством не штрафуем.
 */
export function exposurePenalty(products: Product[], x: { diary: DiaryEntry[]; prefs: Preferences; today: string; recent?: Map<string, number>; idx?: Map<string, Product>; opened?: (id: string) => boolean; fixed?: Set<string> }): number {
  const recent = x.recent ?? recentProductIds(x.diary, x.today, 5);
  let pen = 0;
  for (const p of products) {
    const age = recent.get(p.id);
    if (age == null) continue;
    // 1.21.0: открытая упаковка дома — доесть её на следующий день естественно (большая упаковка на несколько приёмов),
    // поэтому за «недавно было» штрафуем вдвое мягче
    const k = x.opened?.(p.id) ? 0.5 : 1;
    if (age === 0) pen += 18 * k;
    // 1.22.1: то же основное блюдо, что вчера (не доедание открытой упаковки), — заметно ниже: «филе, опять филе»
    else if (age === 1 && MAIN_LIKE.has(p.role)) pen += 14 * k;
    else if (age <= 2) pen += 9 * k;
    else if (age <= 4) pen += 4 * k;
  }
  // 1.22.1: то же блюдо под другим артикулом («Филе куриное, запечённое» и «…запеченное») вчера или сегодня — почти как тот же товар
  if (x.idx) {
    const fams = recentMainFamilies(x.diary, x.today, x.idx);
    for (const p of products) if (MAIN_LIKE.has(p.role) && recent.get(p.id) == null && !x.fixed?.has(p.id) && fams.has(nameStem(p.name))) pen += 10;
  }
  for (const p of products) pen += shownPenalty(x.prefs, p.id, x.today);
  return pen;
}

const basesCache = new WeakMap<Product, string[]>();
export function basesOf(p: Product): string[] {
  let b = basesCache.get(p);
  if (!b) { b = BASES.filter(([, re]) => re.test(p.name)).map(([x]) => x); basesCache.set(p, b); }
  return b;
}

/** Быстрый поиск продукта по id (кеш на массив продуктов). */
const indexCache = new WeakMap<Product[], Map<string, Product>>();
export function productIndex(products: Product[]): Map<string, Product> {
  let m = indexCache.get(products);
  // Общий справочник находится по ID (то, что уже дома или в корзине), но в подбор сам не попадает: пулы — ctx.products
  if (!m) { m = new Map([...referenceProducts(), ...products].map((p) => [p.id, p])); indexCache.set(products, m); }
  return m;
}
export function compatible(products: Product[]): boolean {
  // Блюда кафе не смешиваем с магазинными и с другими заведениями: заказ — в одном месте
  const venues = new Set(products.filter((p) => p.venue).map((p) => p.store));
  if (venues.size > 1 || (venues.size === 1 && products.some((p) => !p.venue))) return false;
  const seen = new Set<string>();
  for (const p of products) {
    for (const b of basesOf(p)) {
      if (seen.has(b)) return false;
    }
    for (const b of basesOf(p)) seen.add(b);
  }
  return true;
}

// ---------- шаблоны комбинаций ----------

type Template = Role[];
const TEMPLATES: Record<MealType, Template[]> = {
  breakfast: [['breakfast'], ['breakfast', 'fruit'], ['breakfast', 'veg'], ['dairy', 'fruit'], ['main', 'veg'], ['sandwich'], ['sandwich', 'dairy']],
  lunch: [['meal'], ['meal', 'veg'], ['main', 'side'], ['main', 'side', 'veg'], ['main', 'veg'], ['soup', 'sandwich'], ['soup', 'salad'], ['soup', 'veg'], ['sandwich', 'dairy'], ['salad', 'main']],
  dinner: [['meal'], ['meal', 'veg'], ['main', 'side'], ['main', 'side', 'veg'], ['main', 'veg'], ['soup', 'main'], ['soup', 'veg'], ['soup', 'salad'], ['salad', 'main']],
  snack: [['dairy'], ['fruit'], ['dairy', 'fruit'], ['snack'], ['dessert'], ['snack', 'fruit'], ['snack', 'veg']],
};

export function situationMeal(s: Situation, hour: number): MealType {
  if (s === 'breakfast' || s === 'lunch' || s === 'dinner' || s === 'snack') return s;
  if (s === 'sweet') return 'snack';
  // 1.21.1: выученное привычное время приёмов (если записей достаточно); при «очень голоден» перекус не предлагаем
  const learned = mealAt(dayHour(hour));
  if (learned && !(learned === 'snack' && s === 'hungry')) return learned;
  if (isLateNight(hour)) return 'snack';
  if (hour < 11) return 'breakfast';
  if (hour < 16) return 'lunch';
  if (hour < 18 && s !== 'hungry') return 'snack';
  return 'dinner';
}

function templatesFor(s: Situation, meal: MealType): Template[] {
  // 1.22.1: «Хочу сладкого» — настоящий десерт, выпечка или сладость; десерт сам по себе — полноценный перекус, творог и йогурт «для белка» не добавляем
  if (s === 'sweet') return [['dessert'], ['treat'], ['dessert', 'fruit'], ['breakfast']];
  if (s === 'hungry' && meal !== 'snack') return [...TEMPLATES[meal], ['soup', 'main'], ['main', 'side', 'veg']];
  return TEMPLATES[meal];
}

// ---------- оценка ----------

export interface ScoreInput {
  ctx: Ctx;
  meal: MealType;
  situation: Situation;
  kcalTarget: number;
  proteinTarget: number;
  recent: Map<string, number>;
  fridgeIds: Map<string, FridgeItem>;
  /** Подбор внутри одного заведения */
  venueMode?: boolean;
  /** Привычные сочетания (ключи наборов продуктов) */
  usualCombos?: Set<string>;
  /** Набор изменён пользователем вручную (убрал продукт): всё оставшееся — его выбор */
  userEdited?: boolean;
  /** Продукты, выбранные человеком («А с чем сочетать?», замена одного продукта): правила касаются только добавленного */
  fixed?: Set<string>;
  /** Выученные порции: медиана съеденного по продукту */
  learned?: Map<string, number>;
  /** Что уже съедено сегодня и за неделю (1.19.0): клетчатка, растительные группы, типы блюд, источники белка */
  balance?: Balance;
  /** 1.22.1: съесть сейчас вне дома — разогреть негде, убрать остаток некуда */
  eatNow?: boolean;
}

export interface Balance {
  snap: BalanceSnapshot;
  /** Цель по клетчатке на сегодня (постепенная) */
  fiberGoal: number;
  proteinDay: number;
  kcalDay: number;
}

/** Сводка баланса для подбора: дневник + (для рациона) уже запланированные приёмы. */
const balanceCache = new WeakMap<DiaryEntry[], Map<string, Balance>>();
export function balanceFor(ctx: Ctx, extra: HistoryEntry[] = []): Balance {
  // Один и тот же дневник в одном подборе считается один раз (generateVariants вызывает подбор до 6 раз)
  if (!extra.length) {
    let m = balanceCache.get(ctx.diary); if (!m) { m = new Map(); balanceCache.set(ctx.diary, m); }
    const key = `${ctx.today}|${ctx.profile.fiberTarget}|${ctx.profile.calorieTarget}|${ctx.profile.proteinMin}|${ctx.profile.proteinMax}|${JSON.stringify(ctx.prefs.shown ?? {})}`;
    let b = m.get(key); if (!b) { b = balanceRaw(ctx, extra); m.set(key, b); }
    return b;
  }
  return balanceRaw(ctx, extra);
}
function balanceRaw(ctx: Ctx, extra: HistoryEntry[]): Balance {
  const idx = productIndex(ctx.products);
  const hist = [...ctx.diary.filter((e) => e.source !== 'skip').map(toHistory), ...extra];
  const snap = balanceSnapshot(hist, ctx.today, (id) => idx.get(id), (id, date) => ctx.prefs.shown?.[id]?.d === date);
  return { snap, fiberGoal: fiberGoalToday(ctx.profile.fiberTarget, snap), proteinDay: (ctx.profile.proteinMin + ctx.profile.proteinMax) / 2, kcalDay: ctx.profile.calorieTarget };
}

/** Повтор типа блюда в один день: котлеты на обед и котлеты из птицы на ужин — повтор, даже если продукты разные. */
const SAME_DAY_DISH_PENALTY: Partial<Record<string, number>> = { patty: 16, sausage: 14, pancake: 12, pasta: 12, dumplings: 12, noodles: 10, pie: 12, sandwich: 10, casserole: 10, stew: 8, bowl: 8, porridge: 6, soup: 8, piece: 5, salad: 0 };

function fridgeExpiringSoon(f: FridgeItem, today: string) {
  return f.expiresAt != null && daysBetween(today, f.expiresAt) <= 2;
}

/** Простые свежие овощи и фрукты штуками (огурцы, помидоры, перец, черри): без упаковки и соусов. */
export const simpleFresh = (p: Product) => (p.store === 'generic' && (p.role === 'fruit' || (p.role === 'veg' && /^(Огурц|Помидор|Томаты|Перец)/.test(p.name)))) || /^Помидоры черри/.test(p.name);
const shortFresh = (p: Product) => p.name.split(/,|\(/)[0].trim();

/** Клетчатка (диапазон), овощи и фрукты (г), растительные группы набора. */
export function comboFood(products: Product[], items: ComboItem[]) {
  let fiberLow = 0, fiberHigh = 0, likely = 0, produce = 0;
  const plants = new Set<PlantGroup>();
  products.forEach((p, k) => {
    const f = fiberFor(p, items[k].grams);
    fiberLow += f.low; fiberHigh += f.high; likely += fiberLikely(f.low, f.high);
    const prof = foodProfile(p);
    produce += items[k].grams * prof.produceShare;
    prof.plants.forEach((g) => plants.add(g));
  });
  return { fiberLow, fiberHigh, fiberLikely: likely, produce, plants };
}

export function scoreCombo(items: ComboItem[], input: ScoreInput): Combo | null {
  const { ctx, kcalTarget, proteinTarget, recent, fridgeIds, situation } = input;
  const idx = productIndex(ctx.products);
  const products = items.map((i) => idx.get(i.productId)!);
  if (products.some((p) => !p)) return null;
  if (!compatible(products)) return null;
  if (products.some(isSweetDish) && products.some((p) => SAVORY_ROLES.includes(p.role))) return null;
  // Кулинарная совместимость с учётом контекста: выбранное человеком не запрещается, правила — для того, что добавляет подбор
  const fixed = input.userEdited ? new Set(products.map((p) => p.id)) : input.fixed;
  if (!mealCompatibility(products, input.meal, { fixed, venue: input.venueMode }).ok) return null;
  // Завтрак с овощами — только солёный (фриттата, омлет, сосиски) и только лёгкие овощи, без винегретов
  if (input.meal === 'breakfast' && products.some((p) => p.role === 'veg')) {
    if (products.some((p) => p.role === 'veg' && !/помидор|черри|огур|овощ/i.test(p.name))) return null;
    if (products.some((p) => p.role !== 'veg' && SWEET_BREAKFAST.test(p.name))) return null;
  }
  const totals = sumNutrients(items.map((i, k) => nutrientsFor(products[k], i.grams)));
  const reasons: string[] = [];
  const warnings: string[] = [];
  let score = 0;

  // 4. Калорийность — диапазон ±15 % без штрафа
  const d = Math.abs(totals.kcal - kcalTarget) / kcalTarget;
  // Аудит 02: штраф растёт и дальше (раньше упирался в −30 уже при +65 %, и огромный ужин мог победить за счёт прочих баллов).
  // Это не потолок: сытный вариант по-прежнему возможен, при «очень голоден» цель уже увеличена.
  // «А с чем сочетать?»: к выбранному человеком не добираем калории до «полного» приёма — простое дополнение лучше лишней еды
  // 1.21.0: одно готовое самостоятельное блюдо чуть меньше ориентира приёма — нормальный обед, а не недобор: калории не «долг»
  const standaloneDish = !fixed?.size && products.length === 1 && products[0].role === 'meal' && input.meal !== 'snack' && input.meal !== 'breakfast' && totals.kcal >= kcalTarget * 0.55;
  const under = totals.kcal < kcalTarget && (!!fixed?.size || standaloneDish) && situation !== 'hungry';
  const dEff = under ? d * 0.4 : d;
  score += dEff <= 0.15 ? 30 : Math.max(-90, 30 - (dEff - 0.15) * 120);

  // 5. Белок — с убывающей отдачей (1.19.0): до ~90 % цели приёма каждый грамм важен, дальше почти ничего не добавляет,
  // а заметный перебор при уже закрытом дне — мягкий минус. Иначе «белок + белок» (салат с кальмарами + телятина, 74 г белка) всегда выигрывал.
  // Студень: часть белка — желатин (неполноценный белок), его доля неизвестна. Показанный белок не меняем,
  // а в оценке подбора считаем такой белок наполовину — это только порядок ранжирования, не число для показа (1.19.5)
  // Целая рыба на карточке — вес брутто с костями и головой: белок по карточке завышен, в оценке считаем его на ~40 % меньше (1.21.0)
  const gelatin = products.reduce((s, p, k) => s + (p.gelatinProtein ? ((p.per100.protein ?? 0) * items[k].grams) / 200 : wholeFishPiece(p) ? ((p.per100.protein ?? 0) * items[k].grams * 0.4) / 100 : 0), 0);
  const pr = (totals.protein - gelatin) / Math.max(1, proteinTarget);
  const bal = input.balance;
  const meal = input.meal;
  const proteinDayDone = bal ? bal.snap.today.protein / Math.max(1, bal.proteinDay) : 0;
  // 1.21.0: отдача убывает раньше — после ~70 % ориентира приёма белок почти ничего не добавляет. Не максимизируем белок:
  // половина упаковки котлет с гарниром не должна проигрывать целой упаковке только из-за лишних 20 г белка.
  // 1.22.1: просьба о сладком — не просьба о белке: белок не влияет на порядок десертов
  const sweetAsk = input.situation === 'sweet';
  score += sweetAsk ? 19 : 27 * Math.min(pr, 0.7) + 10 * Math.max(0, Math.min(pr, 1) - 0.7) + 3 * Math.max(0, Math.min(pr, 1.3) - 1);
  if (!sweetAsk && meal !== 'snack' && pr > 1.4) score -= Math.min(12, (pr - 1.4) * (proteinDayDone >= 0.6 ? 16 : 10));
  // Реалистичная плотность: белок больше ~40 % калорий приёма — мягкий минус (не потолок), выбранное человеком не трогаем
  const protShare = (totals.protein * 4) / Math.max(1, totals.kcal);
  if (!fixed?.size && meal !== 'snack' && protShare > 0.4) score -= Math.min(8, (protShare - 0.4) * 40);
  // Достаточность белка важнее клетчатки: приём почти без белка (каша на завтрак в пост) не должен выигрывать за счёт крупы
  // 1.21.0: ориентир приёма теперь от нижней границы диапазона, поэтому «почти без белка» — заметнее (каша на 12 г белка)
  if (!sweetAsk && meal !== 'snack' && pr < 0.6) score -= (0.6 - pr) * 34;

  // 1.22.1: кулинарная уместность — мягкие минусы к порядку, не запреты (разбор Арины к 1.21.2)
  if (!fixed?.size) {
    // Завтрак: тушёные или запечённые овощи большой порцией (рагу 250 г, овощи на пару) — непривычно для обычного завтрака
    // 1.47.0: печёные/тушёные овощи и овощной салат большой порцией на завтрак — заметно ниже, даже если в карточке кафе «на завтрак»
    // (глазунья + печёные овощи 200 г). Контекст, не запрет: небольшая порция остаётся возможной.
    if (meal === 'breakfast') for (const [k, p] of products.entries()) if ((p.role === 'veg' || p.role === 'salad') && !simpleFresh(p)) score -= (p.meals.includes('breakfast') && !p.venue ? 5 : 12) + (items[k].grams > 150 ? 10 : 0);
    // Перекус: крупный сырой овощ целиком (перец 150 г) к закуске — реже; мелкие (черри, мини-огурцы, морковные палочки) — как обычно
    if (meal === 'snack') for (const [k, p] of products.entries()) if (p.role === 'veg' && items[k].grams > 120) score -= 8;
    // После этапа 4 (75 из 899 перекусов плана с тартаром): сырая закуска к столу на перекус — ниже; если она уже дома — почти как обычно.
    // Одно правило для подсказок на день и плана на неделю (оба считают через этот же scoreCombo)
    if (meal === 'snack') for (const p of products) if (isRawStarter(p)) score -= input.fridgeIds.has(p.id) ? 3 : 10;
    // Два блюда из бобовых в одном приёме (суп из чечевицы + салат с фасолью) — однообразно
    if (products.filter((p) => foodProfile(p).plants.includes('legume')).length >= 2) score -= 8;
  }

  // 6. Сытость: белок, клетчатка (вероятная оценка), объём на калорию
  const grams = items.reduce((s, i) => s + i.grams, 0);
  const food = comboFood(products, items);
  const satiety = ((sweetAsk ? 0 : totals.protein * 4) + food.fiberLikely * 8 + grams * 0.3) / Math.max(1, totals.kcal);
  score += Math.min(satiety, 0.8) * 12;

  // 6б. Клетчатка, овощи и фрукты, растительное разнообразие (1.19.0). Это часть оценки приёма, а не «бонус за огурец»:
  // ориентир — 25–30 г клетчатки и 400 г овощей и фруктов в день (ВОЗ, 2023). Считаем по дню, а не жёстко на каждый приём.
  let fiberReason: string | null = null;
  const added = products.filter((p) => !fixed?.has(p.id));
  if (bal) {
    const share = Math.max(0.12, Math.min(0.5, kcalTarget / Math.max(1, bal.kcalDay)));
    const mealFiber = Math.max(2, bal.fiberGoal * share);
    const mealProduce = PRODUCE_GOAL_G * share;
    const kcalPace = bal.snap.today.kcal / Math.max(1, bal.kcalDay);
    const fiberPace = bal.snap.today.fiberLikely / Math.max(1, bal.fiberGoal);
    // Клетчатки сегодня уже достаточно — меньше веса; заметно отстаёт от съеденных калорий — чуть больше
    const pace = fiberPace >= 1 ? 0.4 : fiberPace < kcalPace - 0.2 ? 1.25 : 1;
    const W = meal === 'snack' ? 8 : 24;
    // Насыщение раньше полной доли: не нужно «добивать» каждый приём до идеала третьей позицией, баланс считается по дню
    score += W * Math.min(1, food.fiberLikely / (mealFiber * 0.8)) * pace;
    score += (meal === 'snack' ? 3 : 10) * Math.min(1, food.produce / Math.max(40, mealProduce * 0.7));
    // Новые для сегодняшнего дня растительные группы; группы, которых не было всю неделю, — ещё чуть больше
    let div = 0;
    for (const g of food.plants) {
      if (!bal.snap.today.plants.has(g)) div += 3;
      if (!(bal.snap.week.plants.get(g) ?? 0)) div += 1.5;
    }
    score += Math.min(meal === 'snack' ? 3 : 9, div);
    // 1.19.6: убывающая отдача по конкретному растительному продукту. Черри разных упаковок — один источник:
    // второй раз за день и часто за неделю он стоит меньше, а две позиции одного овоща в приёме — лишнее.
    const keysHere = new Map<string, number>();
    for (const p of added) for (const k of plantKeys(p)) {
      const t = bal.snap.today.plantKeys.get(k) ?? 0;
      const w = bal.snap.week.plantKeys.get(k) ?? 0;
      score -= Math.min(10, 5 * t) + (w >= 3 ? Math.min(6, 1.5 * (w - 2)) : 0);
      if (keysHere.has(k)) score -= 6;
      keysHere.set(k, 1);
    }
    // Овощи «для галочки»: если клетчатку и овощи уже дают гарнир или составное блюдо, свежие овощи сверху — механическое
    // добавление, а не замена. Не трогаем выбранное человеком блюдо «только мясо» (там овощи и нужны).
    const raw = added.filter((p) => p.role === 'veg' && simpleFresh(p));
    if (raw.length && !fixed?.size) {
      const restIdx = products.map((_, k) => k).filter((k) => !raw.includes(products[k]));
      const rest = comboFood(restIdx.map((k) => products[k]), restIdx.map((k) => items[k]));
      if (meal === 'snack') score -= 2;
      else if (rest.fiberLikely >= mealFiber * 0.6 || rest.produce >= mealProduce * 0.5) score -= 6;
    }
    // 1.21.0: к готовому самостоятельному блюду (гречка с говядиной, боул) салат или овощи — не обязательная добавка:
    // если в нём уже есть растительная часть и день не отстаёт по овощам, вторая позиция — лишняя покупка
    if (!fixed?.size && meal !== 'snack' && products.length === 2 && products.some((p) => p.role === 'meal' && foodProfile(p).plants.length > 0)
      && products.some((p) => p.role === 'veg' || p.role === 'salad') && pace <= 1) score -= 6;
    // Цельные крупы и бобовые — полезные углеводы; уместны только в обед и ужин в составе гарнира или основного блюда
    if (meal !== 'snack' && (food.plants.has('wholegrain') || food.plants.has('legume'))) score += 4;
    // Белковый приём почти без клетчатки и овощей: не должен раз за разом выигрывать
    if (meal !== 'snack' && pr >= 0.9 && food.fiberLikely < mealFiber * 0.3 && food.produce < 60) score -= proteinDayDone >= 0.6 ? 12 : 7;

    // Повтор типа блюда и источника белка за сегодня и за неделю (выбранное человеком не штрафуем)
    for (const p of added) {
      const prof = foodProfile(p);
      if (prof.dish) {
        if (bal.snap.today.dishes.has(prof.dish)) score -= SAME_DAY_DISH_PENALTY[prof.dish] ?? 6;
        const wk = bal.snap.week.dishes.get(prof.dish) ?? 0;
        if (prof.dish !== 'salad' && prof.dish !== 'soup' && wk >= 4) score -= Math.min(8, (wk - 3) * 2);
      }
      for (const src of prof.protein) {
        if (src === 'legume') continue;
        if (bal.snap.today.sources.has(src)) score -= src === 'dairy' ? 3 : 5;
        const share7 = (bal.snap.week.sources.get(src) ?? 0) / Math.max(4, bal.snap.week.meals);
        if (share7 > 0.4) score -= 4;
      }
      // Сам выбрал похожее недавно (салат, гречка) — сигнал вкуса, но не правило: один случай весит мало
      const sc = prof.dish ? bal.snap.selfChosen.dishes.get(prof.dish) ?? 0 : 0;
      if (sc) score += Math.min(3, 1.5 * sc);
      const sp = prof.plants.reduce((m, g) => Math.max(m, bal.snap.selfChosen.plants.get(g) ?? 0), 0);
      if (sp) score += Math.min(2, sp);
    }
    // Жиры: если известны и дают больше половины калорий основного приёма — мягкий минус
    if (meal !== 'snack' && totals.fat != null && !totals.fatPartial && totals.kcal > 0 && (totals.fat * 9) / totals.kcal > 0.55) score -= 4;
    // 1.19.5: качество, где чисел нет. Насыщенных жиров и натрия в карточках нет, поэтому только мягкие признаки по названию:
    // колбасы и копчёности, солёное и маринованное, сливочное и жареное. Не запрет: выбранное человеком не трогаем,
    // штраф растёт, только если такое уже было сегодня или часто за неделю.
    for (const p of added) {
      const q = foodProfile(p).quality;
      if (q.processed) score -= bal.snap.today.processed || bal.snap.week.processed >= 4 ? 6 : 3;
      if (q.salty) score -= 2;
      if (q.rich) score -= bal.snap.today.rich ? 4 : 2;
    }
    // Углеводы: белый гарнир (паста, белый рис, выпечка) без овощей — чуть ниже, чем с овощами или цельной крупой
    if (meal !== 'snack' && added.some((p) => foodProfile(p).starch === 'refined') && !food.plants.has('wholegrain') && !food.plants.has('legume') && food.produce < 60) score -= 2;

    // Объяснение — по-человечески и только правдивое
    if (meal !== 'snack') {
      const anchor = products.some((p) => p.role === 'main' || p.role === 'meal' || p.role === 'salad' || p.role === 'soup');
      const side = added.find((p) => (p.role === 'side' || p.role === 'veg') && (foodProfile(p).plants.includes('wholegrain') || foodProfile(p).plants.includes('legume')) && plantSideName(p));
      const leafy = food.plants.has('veg') && food.produce >= 120;
      if (side && anchor) fiberReason = `Добавила ${plantSideName(side)} для сытости и клетчатки`;
      else if (proteinDayDone >= 0.6 && (leafy || food.plants.has('wholegrain') || food.plants.has('legume')))
        fiberReason = `С белком сегодня уже хорошо, здесь больше ${leafy && (food.plants.has('wholegrain') || food.plants.has('legume')) ? 'овощей и круп' : leafy ? 'овощей' : 'круп и бобовых'}`;
      else if (food.plants.has('legume') && leafy && !bal.snap.today.plants.has('legume')) fiberReason = 'Овощи и бобовые: сытно и с клетчаткой';
      else if (leafy) fiberReason = 'С овощами: сытнее и больше клетчатки';
    }
  } else {
    const hasVeg = products.some((p) => p.role === 'veg' || p.category === 'Овощи' || p.category === 'Салаты');
    if (hasVeg && meal !== 'snack') { score += 3; fiberReason = 'Есть овощи: блюдо будет сытнее'; }
  }

  // Составные блюда: два гарнира, самостоятельное блюдо + ещё одно сложное, конкурирующие соусы — мягкий штраф.
  // Он сильнее бонуса «есть дома»: запасы не должны перевешивать кулинарную связность.
  const coh = coherencePenalty(products, { fixed, hungry: situation === 'hungry' });
  score -= coh.penalty;

  // 1.20.0: одно готовое самостоятельное блюдо (горячее с гарниром, боул) — проще всего: ничего не нужно докупать и сочетать
  // Удобство выше оптимизации отдельных чисел (приоритет «практичность»), но только для сбалансированного блюда:
  // в нём есть белок (хотя бы ~45% ориентира на приём) и растительная часть или гарнир. Недобор за день добирается в других приёмах.
  if (!fixed?.size && products.length === 1 && products[0].role === 'meal' && meal !== 'snack' && meal !== 'breakfast') {
    const prof = foodProfile(products[0]);
    if (pr >= 0.45 && (prof.plants.length > 0 || prof.starch)) score += 21;
  }

  // Простое свежее дополнение (2 огурца, 2 помидора) к солёному белковому блюду: естественно и без лишних калорий
  const fresh = added.filter(simpleFresh);
  const hasVegRole = products.some((p) => p.role === 'veg');
  // Проверка «солёный белковый продукт» дорогая (регулярные выражения вкуса), поэтому только когда нужна
  const savoryProtein = (fresh.length || (meal === 'snack' && hasVegRole)) && products.some((p) => p.category === 'Хумус' || ((p.role === 'main' || p.role === 'snack' || p.role === 'salad') && (p.per100.protein ?? 0) >= (p.role === 'main' ? 7 : 10) && !['Выпечка', 'Десерты', 'Орехи', 'Чипсы и снеки'].includes(p.category) && flavorOf(p) !== 'sweet'));
  // Перекус с овощами — только солёный белковый продукт или хумус и простые свежие овощи (яйца + помидоры, хумус + огурец), не орехи + огурец и не винегрет
  if (meal === 'snack' && hasVegRole && products.some((p) => p.role === 'veg' && (!savoryProtein || !simpleFresh(p)))) return null;
  if (fresh.length && savoryProtein && products.some((p) => p.role === 'veg' && simpleFresh(p))) {
    // огурцы и помидоры — самое привычное. К выбранному человеком блюду «только мясо» — сильный плюс;
    // в обычном подборе — небольшой, чтобы готовые овощные салаты (винегрет, морковь по-корейски) тоже чередовались (1.19.5)
    score += fixed?.size ? 8 + (fresh.some((p) => /^Огурц/.test(p.name)) ? 7 : fresh.some((p) => /^Помидоры свеж/.test(p.name)) ? 5 : 0) : 2;
    const f = fresh[0];
    fiberReason = `${shortFresh(f)} — просто, свежо и без лишних калорий`;
  }

  // 7. Предпочтения
  let pref = 0;
  for (const p of products) {
    pref += Math.max(-3, Math.min(4, prefScore(ctx.prefs, p.id, ctx.today)));
    if (ctx.prefs.favorites.includes(p.id)) pref += 3;
  }
  score += pref * 2.5;
  // Привычное сочетание целиком (не просто частые продукты по отдельности)
  const usual = input.usualCombos?.has(comboKey(products.map((p) => p.id))) && !products.some((p) => recent.get(p.id) === 0);
  if (usual) { score += 14; reasons.unshift('Твоё привычное сочетание'); }
  else if (pref >= 4) reasons.push('Ты часто это выбираешь');

  // 8. Разнообразие (общая логика с «Собрать самому»: exposurePenalty)
  score -= exposurePenalty(products, { diary: ctx.diary, prefs: ctx.prefs, today: ctx.today, recent, idx, opened: (id) => !!input.fridgeIds.get(id)?.opened, fixed });
  // 1.21.0: семейство блюда за неделю (тартар из лосося трёх разных упаковок — одно и то же для человека).
  // Для перекусов сильнее: там выбор шире (фрукты, ягоды, йогурт, орехи, хумус), и повтор заметнее. Выбранное человеком не трогаем.
  score -= stemRepeatPenalty(products, recentStems(ctx.diary, ctx.today, idx), input.meal, fixed);
  // Перекус: молочное не по умолчанию. Лёгкий штраф всегда и сильнее, если сегодня молочное уже было; выбранное человеком не штрафуем
  if (input.meal === 'snack' && products.some((p) => p.role === 'dairy' && !fixed?.has(p.id))) {
    const dairyToday = ctx.diary.filter((e) => e.date === ctx.today && e.productId && idx.get(e.productId)?.role === 'dairy').length;
    score -= 4 + 6 * Math.min(dairyToday, 2);
  }
  // Тот же набор целиком, что показывали вчера или сегодня, — отдельный штраф: по одному продукту повтор можно, весь вариант — нет
  if (!fixed?.size && products.every((p) => { const r = ctx.prefs.shown?.[p.id]; return r && daysBetween(r.d, ctx.today) <= 1; })) score -= 10;

  // 9. Продукты дома
  const fromFridge: string[] = [];
  const toBuy: string[] = [];
  for (const p of products) {
    const f = fridgeIds.get(p.id);
    if (f) {
      fromFridge.push(p.id);
      // «Всегда дома»: есть — значит, докупать не нужно; но наличие ≠ вкус — плюса за «надо доесть» нет
      if (!f.pantry) score += (fridgeExpiringSoon(f, ctx.today) ? 16 : 9) + (f.opened ? 4 : 0);
    } else {
      toBuy.push(p.id);
      // Наличие под вопросом (не нашлось в приложении, на сайте без цены): не исключаем, но реже предлагаем купить
      if (p.availability === 'unknown') score -= 6;
      score -= ctx.missing?.get(p.id) ?? 0;
    }
  }
  if (fromFridge.length) reasons.push(fromFridge.length === products.length ? 'Всё уже есть дома' : 'Часть продуктов уже есть дома');

  // Горячая/холодная еда
  const hot = products.some((p) => p.serve === 'hot');
  if (situation === 'hot' && !hot) return null;
  if (situation === 'quick' && products.some((p) => p.heating !== 'none')) return null;
  const venue = products.find((p) => p.venue);
  if (venue) {
    // В общем подборе заведение — запасной вариант: чуть ниже домашней еды; внутри заведения штрафа нет
    if (!input.venueMode) score -= 3;
    reasons.push(`Можно взять в «${venue.brand ?? venue.store}»`);
  }
  if (hot && !venue && !canHeat(ctx.profile)) {
    score -= 25;
    warnings.push('Блюдо обычно едят тёплым, а оборудования для разогрева в настройках нет.');
  }
  score += ctx.prefs.hotPreference * (hot ? 3 : -3);

  // 10. Удобство: меньше позиций — проще купить
  score -= (products.length - 1) * 2;
  // 1.19.0: клетчатку добираем заменой гарнира и порциями, а не третьей покупкой: три позиции — только если заметно лучше
  // Этап 3: при голоде тоже — голод увеличивает порции, а не добавляет обязательное третье блюдо
  if (products.length >= 3 && !fixed?.size) score -= 9;

  // Неопределённость данных
  const approximate = products.some((p) => p.reliability !== 'verified');
  if (approximate) score -= 2;
  for (const p of products) {
    const s = safety(p, ctx.profile, ctx.prefs);
    if (s.warning && !warnings.includes(s.warning)) { warnings.unshift(s.warning); score -= 6; }
  }

  // 1.21.1: «Неважно, реши сама» не значит «я рядом с этим кафе»: сначала то, что дома, потом магазин, и только потом кафе.
  // В режиме заведения (выбрано кафе) это не применяется. Крупный размер напитка не берём только потому, что он «влезает» в калории.
  if (!input.venueMode) {
    const venueItems = products.filter((p) => p.venue && !fixed?.has(p.id));
    // 1.47.0: дома есть из чего собрать приём — блюдо кафе заметно ниже (B8: 52 из 52 первых завтраков были из кафе)
    if (venueItems.length) score -= situation === 'sweet' ? 12 : fridgeIds.size >= 3 ? 16 : 6;
  }
  for (const p of products) if (p.venue && p.role === 'drink' && !fixed?.has(p.id) && /больш|(?<![а-яё])L(?![а-яё])|гранде/i.test(p.name)) score -= 6;

  // Ситуации
  if (situation === 'tasty') score += products.some((p) => ['Горячие блюда', 'Десерты', 'Сырники', 'Морепродукты'].includes(p.category)) ? 8 : 0;
  // Хлеб по возможности не предлагаем: сэндвичи — только если нет других хороших вариантов
  if (products.some((p) => p.role === 'bread' || p.role === 'sandwich')) score -= 12;
  if (situation === 'sweet') score += products.some((p) => p.role === 'dessert' || p.category === 'Сырники') ? 10 : 0;
  if (situation === 'hungry') score += Math.min(10, grams / 60);

  // 1.22.1: объяснения — практичные и проверяемые (готовое целиком, есть дома, половина упаковки, только разогреть,
  // не то, что ели недавно), а не «N г белка, хорошая часть нормы» и не калории приёма
  const practical: string[] = [];
  if (products.length === 1 && (products[0].role === 'meal' || products[0].role === 'soup') && meal !== 'snack') practical.push('Готовое блюдо целиком, ничего добавлять не нужно');
  // Остаток упаковки хранить негде (едим вне дома или дома нет холодильника): лучше упаковка, которая съедается целиком
  const noStore = !!input.eatNow || ctx.profile.equipment?.fridge === false;
  const partial = products.filter((p, k) => !p.venue && !fridgeIds.has(p.id) && PERISHABLE_ROLES.has(p.role) && p.portionable !== false && items[k].grams < p.packageWeight * 0.85);
  if (noStore) score -= 8 * partial.length;
  if (input.eatNow && products.some((p) => !p.venue && p.heating === 'required')) score -= 20;
  const halfPack = products.find((p, k) => (p.role === 'main' || p.role === 'meal') && !p.venue && p.store !== 'reference' && !fridgeIds.has(p.id) && items[k].grams < p.packageWeight * 0.7 && items[k].grams >= p.packageWeight * 0.3);
  // 1.48.4: у еды из справочника нет настоящей упаковки (её «упаковка» — одна единица, например одно яйцо)
  const wholePack = products.find((p, k) => MAIN_LIKE.has(p.role) && !p.venue && p.store !== 'reference' && !fridgeIds.has(p.id) && items[k].grams >= p.packageWeight * 0.95);
  if (halfPack && !noStore) practical.push('Часть упаковки, остальное останется на потом');
  // Этап 3: «упаковка как раз на один раз» — только если и остальное не оставляет начатых упаковок (иначе неправда для варианта)
  else if (wholePack && !(products.length === 1 && (wholePack.role === 'meal' || wholePack.role === 'soup'))
    && products.every((p, k) => p === wholePack || p.venue || fridgeIds.has(p.id) || p.piece || produceUnit(p) || items[k].grams >= p.packageWeight * 0.95)) practical.push('Упаковка как раз на один раз');
  if (!fromFridge.length && ctx.diary.some((e) => daysBetween(e.date, ctx.today) <= 7) && products.every((p) => recent.get(p.id) == null) && products.some((p) => p.role !== 'veg' && p.role !== 'fruit'))
    practical.push('Не то, что было в последние дни');
  reasons.push(...practical);
  if (fiberReason) reasons.splice(Math.min(reasons[0] === 'Твоё привычное сочетание' ? 1 : 0, reasons.length), 0, fiberReason);
  if (input.eatNow) { if (products.every((p) => p.venue || p.heating !== 'required')) reasons.push('Можно есть сразу, без разогрева'); }
  else if (hot) reasons.push(products.every((p) => p.serve !== 'hot' || p.heating !== 'none') ? 'Только разогреть' : 'Горячее блюдо');

  return {
    key: items.map((i) => `${i.productId}:${i.grams}`).sort().join('|'),
    items,
    kcal: totals.kcal,
    protein: totals.protein,
    fat: totals.fat,
    carbs: totals.carbs,
    fiber: totals.fiber,
    fiberPartial: totals.fiberPartial,
    fiberEstimate: { low: food.fiberLow, likely: food.fiberLikely, high: food.fiberHigh },
    score,
    reasons: [...new Set(reasons)].slice(0, 3),
    warnings,
    fromFridge,
    toBuy,
    approximate,
  };
}

// ---------- генерация ----------

export interface GenerateOptions {
  /** Намерение пользователя; по умолчанию выводится из ситуации */
  intent?: Intent;
  situation: Situation;
  meal?: MealType;
  kcalTarget?: number;
  proteinTarget?: number;
  excludeKeys?: Set<string>;
  excludeProducts?: Set<string>;
  fridgeOnly?: boolean;
  mustInclude?: string[];
  limit?: number;
  /** Сдвиг для «показать другой» */
  seed?: number;
  /** Свои шаблоны вместо стандартных */
  templates?: Role[][];
  /** Только эти магазины или заведения (например, подбор внутри «Вкусно — и точка») */
  onlyStores?: string[];
  /** Выбранное человеком: эти продукты берутся ровно в указанном весе («А с чем сочетать?», замена одного продукта) */
  locked?: ComboItem[];
  /** Уже запланированные приёмы (рацион): учитываются в балансе дня и недели как съеденные */
  history?: HistoryEntry[];
  /** 1.22.1: съесть сейчас вне дома (без холодильника и разогрева) */
  eatNow?: boolean;
}

function poolFor(ctx: Ctx, role: Role, meal: MealType, opts: GenerateOptions, fridgeIds: Map<string, FridgeItem>): Product[] {
  return ctx.products.filter((p) => {
    if (p.role !== role) return false;
    // Выбранное человеком не отсеиваем по приёму пищи и намерению, только по безопасности
    if (opts.locked?.some((l) => l.productId === p.id)) return safety(p, ctx.profile, ctx.prefs).ok;
    if (opts.onlyStores && !opts.onlyStores.includes(p.store)) return false;
    // 1.46.0: магазин, где человек не покупает, — только то, что уже дома
    if (ctx.shopStores && isRetailStore(p) && !ctx.shopStores.includes(p.store) && !fridgeIds.has(p.id)) return false;
    // Общий справочник — только то, что есть дома (купить «где-то» с выдуманной упаковкой и ценой не предлагаем)
    if (p.store === 'reference' && !fridgeIds.has(p.id) && !ctx.planReference) return false;
    if (meal === 'snack' && role === 'veg' && !simpleFresh(p)) return false; // на перекус — только простые свежие овощи
    if (opts.excludeProducts?.has(p.id)) return false;
    if (ctx.unavailable?.has(p.id)) return false; // «нет в магазине» на этот визит
    // Порция заведения «на компанию» (наггетсы 18 шт., двойной картофель) — только по просьбе или при сильном голоде
    if (venueOversized(p) && opts.situation !== 'hungry' && !opts.mustInclude?.includes(p.id)) return false;
    if (ctx.prefs.notToday?.[p.id] === ctx.today) return false; // «Сегодня не хочется»
    if (opts.fridgeOnly && !fridgeIds.has(p.id)) return false;
    // 1.19.5: снятое с продажи и временно отсутствующее — только если уже есть дома
    if (!purchasable(p) && !fridgeIds.has(p.id)) return false;
    if (!plausibleNutrition(p)) return false;
    if (!p.meals.includes(meal) && !(role === 'dairy' || role === 'fruit' || role === 'veg' || role === 'bread' || role === 'dessert')) return false;
    if (!householdOk(p, ctx.profile)) return false;
    const intent = opts.intent ?? situationIntent(opts.situation);
    // Сладкое по названию — только по явной просьбе; а на «Хочу сладкого» завтрак тоже должен быть сладким
    if (!sweetsAllowed(intent) && role !== 'drink' && role !== 'breakfast' && role !== 'dairy' && SWEET_NAME.test(p.name)) return false;
    if (intent === 'dessert' && (role === 'breakfast' || role === 'dairy') && !SWEET_BREAKFAST.test(p.name) && !SWEET_NAME.test(p.name)) return false;
    // Аудит 02: на «Хочу сладкого» — только сладкое по вкусу блюда (блинчики с икрой и творожным сыром — не десерт)
    if (intent === 'dessert' && role !== 'drink' && flavorOf(p) !== 'sweet') return false;
    return safety(p, ctx.profile, ctx.prefs).ok;
  });
}

export function fridgeMap(fridge: FridgeItem[], today: string): Map<string, FridgeItem> {
  const m = new Map<string, FridgeItem>();
  const ref = expiryRef(today);
  for (const f of fridge) {
    if (f.remainingGrams <= 0) continue;
    if (f.expiresAt && f.expiresAt < ref) continue; // просроченное не рекомендуем
    const prev = m.get(f.productId);
    if (!prev || (f.expiresAt ?? '9999') < (prev.expiresAt ?? '9999')) m.set(f.productId, f);
  }
  return m;
}

export function generateCombos(ctx: Ctx, opts: GenerateOptions): Combo[] {
  const meal = opts.meal ?? situationMeal(opts.situation, ctx.hour);
  const budget = dayBudget(ctx.profile, ctx.diary, ctx.today, ctx.hour);
  const mb = mealBudget(ctx.profile, budget, meal);
  const kcalTarget = opts.kcalTarget ?? mb.kcal;
  const proteinTarget = opts.proteinTarget ?? mb.protein * fastingProteinFactor(ctx.profile);
  const fridgeIds = fridgeMap(ctx.fridge, ctx.today);
  const recent = recentProductIds(ctx.diary, ctx.today, 5);
  const usualCombos = new Set(comboHabits(ctx.diary, ctx.today, undefined, undefined, undefined, ctx.habitsOff).map((h) => comboKey(h.keys)));
  // Явная подтверждённая порция важнее медианы из дневника
  const learned = ctx.portions?.size ? new Map([...learnedPortions(ctx.diary, ctx.today), ...ctx.portions]) : learnedPortions(ctx.diary, ctx.today);
  const balance = balanceFor(ctx, opts.history);
  const input: ScoreInput = { ctx, meal, situation: opts.situation, kcalTarget, proteinTarget, recent, fridgeIds, venueMode: !!opts.onlyStores, usualCombos, learned, fixed: opts.locked ? new Set(opts.locked.map((l) => l.productId)) : undefined, balance, eatNow: opts.eatNow };

  const out: Combo[] = [];
  const seen = new Set<string>();
  // 1.46.0: продукты справочника есть дома в конкретном количестве: порция не больше того, что есть
  const homeGrams = new Map<string, number>();
  for (const f of ctx.fridge) if (f.remainingGrams > 0) homeGrams.set(f.productId, f.pantry ? Infinity : (homeGrams.get(f.productId) ?? 0) + f.remainingGrams);
  const portionsFor = (p: Product, learnedG: number | undefined): number[] => {
    const opts0 = servingOptions(p, learnedG, opts.situation === 'hungry', opts.meal === 'snack' && opts.intent !== 'meal');
    if (p.store !== 'reference') return opts0;
    const cap = homeGrams.get(p.id) ?? (ctx.planReference ? Infinity : 0);
    // Этап 2: у блюда из справочника «упаковка» — одна единица (1 голубец 120 г, 1 порция тефтелей 129 г). Для приёма пищи
    // предлагаем 1–N единиц в пределах обычной порции и того, что есть дома, а не только одну единицу.
    const c = courseOf(p);
    // Основное (курица, тефтели) — до ~260 г (при голоде до 330), блюдо с гарниром внутри (голубцы) — до 400 г
    const hungryK = opts.situation === 'hungry';
    const maxG = !p.piece && opts.meal !== 'snack' ? (p.role === 'meal' ? (hungryK ? 450 : 400) : c === 'main' ? (hungryK ? 330 : 260) : c === 'side' || c === 'salad' ? 250 : 0) : 0;
    if (maxG) for (let k = 2; k <= 6 && p.packageWeight * k <= maxG; k++) opts0.push(p.packageWeight * k);
    const fit = opts0.filter((g) => g <= cap + 1);
    return fit.length ? fit : cap >= Math.min(...opts0) * 0.5 ? [Math.round(cap)] : [];
  };
  // Общая политика намерений: без явной просьбы никаких десертов и чипсов «для добора»
  for (const tpl of gateTemplates(opts.templates ?? templatesFor(opts.situation, meal), opts.intent ?? situationIntent(opts.situation))) {
    const pools = tpl.map((r) => poolFor(ctx, r, meal, opts, fridgeIds));
    if (pools.some((p) => p.length === 0)) continue;
    // Ограничиваем перебор: в каждом пуле берём до 14 лучших по базовому признаку
    // 1.19.5: не больше 4 продуктов одного семейства (котлеты, паста, сырники…) — иначе 14 мест занимают похожие блюда,
    // а салаты, супы, каши и хумус из каталога не доходят до перебора
    const trimmed = pools.map((pool) => {
      const sorted = pool.map((p) => ({ p, r: baseRank(p, input) })).sort((a, b) => b.r - a.r).map((x) => x.p);
      const fam = new Map<string, number>();
      const keep: Product[] = []; const rest: Product[] = [];
      let k = 0;
      for (const p of sorted) {
        // «Кусок» мяса или рыбы — семейство по источнику белка (курица, говядина, рыба), иначе по типу блюда или категории
        const prof = foodProfile(p);
        const key = prof.dish === 'piece' ? `piece:${prof.protein[0] ?? p.category}` : prof.dish ?? p.category;
        const n = fam.get(key) ?? 0;
        if (opts.mustInclude?.includes(p.id) || (p.role === 'veg' && simpleFresh(p))) keep.push(p); // обязательный продукт и простые свежие овощи (их мало) не отсекаем
        else if (k < 14 && n < 4) { keep.push(p); fam.set(key, n + 1); k++; }
        else rest.push(p);
      }
      for (const p of rest) { if (k >= 14) break; keep.push(p); k++; }
      return keep;
    });
    const walk = (i: number, acc: ComboItem[], used: Set<string>) => {
      if (i === trimmed.length) {
        if (opts.mustInclude?.length && !opts.mustInclude.every((id) => acc.some((a) => a.productId === id))) return;
        const c = scoreCombo(acc, input);
        if (!c || seen.has(c.key) || opts.excludeKeys?.has(c.key)) return;
        seen.add(c.key);
        out.push(c);
        return;
      }
      for (const p of trimmed[i]) {
        if (used.has(p.id)) continue;
        const lockedG = opts.locked?.find((l) => l.productId === p.id)?.grams;
        for (const g of lockedG != null ? [lockedG] : portionsFor(p, learned.get(p.id))) {
          used.add(p.id);
          walk(i + 1, [...acc, { productId: p.id, grams: g }], used);
          used.delete(p.id);
        }
      }
    };
    walk(0, [], new Set());
  }
  // Детерминированное «перемешивание» для кнопки «Другой вариант»
  if (opts.seed) for (const c of out) c.score += pseudo(c.key, opts.seed) * 6;
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, opts.limit ?? 200);
}

function baseRank(p: Product, input: ScoreInput): number {
  // Белковая плотность важна, но не должна раз за разом выводить наверх одно и то же (творог, фриттата)
  let r = Math.min(12, (p.per100.protein ?? 0) / Math.max(30, p.per100.kcal ?? 100) * 100);
  // 1.19.0: в пул из 14 лучших по каждой роли должны попадать и гарниры с клетчаткой, и овощи — раньше их отсекала белковая плотность
  const prof = foodProfile(p);
  r += Math.min(8, fiberLikely(prof.fiber.low, prof.fiber.high) * 2) + prof.produceShare * 4;
  if (simpleFresh(p)) r += 2;
  const snap = input.balance?.snap;
  // 1.19.6: тот же растительный продукт уже был сегодня — ниже в отборе (черри разных упаковок не занимают все места)
  if (snap) for (const k of plantKeys(p)) r -= Math.min(8, 4 * (snap.today.plantKeys.get(k) ?? 0)) + Math.min(4, (snap.week.plantKeys.get(k) ?? 0) * 0.5);
  if (snap && prof.dish && (SAME_DAY_DISH_PENALTY[prof.dish] ?? 0) >= 8 && snap.today.dishes.has(prof.dish)) r -= 8;
  r -= shownPenalty(input.ctx.prefs, p.id, input.ctx.today);
  // 1.21.3: выученный вкус помогает попасть в отбор, но не захватывает его (раньше +30 за оценку 10 — и подбор крутил одно и то же)
  r += Math.max(-9, Math.min(6, prefScore(input.ctx.prefs, p.id, input.ctx.today) * 2));
  // 1.21.2: избранное должно доходить до перебора (раньше его отсекал отбор 14 лучших, и плюс за избранное не срабатывал)
  if (input.ctx.prefs.favorites.includes(p.id)) r += 12;
  if (input.fridgeIds.has(p.id) && !input.fridgeIds.get(p.id)!.pantry) r += 30;
  if (input.recent.get(p.id) != null) r -= 10;
  r += pseudo(p.id, input.ctx.today.length + Number(input.ctx.today.slice(-2))) * 14; // ежедневная ротация
  return r;
}

function pseudo(s: string, seed: number): number {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

/**
 * Три варианта: лёгкий, сбалансированный, сытный. Варианты различаются основным продуктом.
 * Сытный не показываем, если он заметно выходит за разумный дневной бюджет.
 */
/** На сколько баллов готовое блюдо целиком может уступать лучшему набору, чтобы стать лёгким вариантом */
const STANDALONE_SLACK = 14;

/**
 * 1.48.4: человек не покупает в магазинах каталога (Settings.shopStores пуст). Обычная готовая еда справочника, которую можно
 * купить в любом магазине (гречка, курица, яйца, кефир), — с тем же правилом, что в плане на неделю (planReference).
 */
export function ownShopCtx(ctx: Ctx): Ctx {
  if (!ctx.shopStores || ctx.shopStores.length || ctx.planReference) return ctx;
  const have = new Set(ctx.products.map((p) => p.id));
  const ready = homeReadyReferenceIds();
  return { ...ctx, products: [...ctx.products, ...referenceProducts().filter((p) => ready.has(p.id) && !have.has(p.id))], planReference: true };
}

export function generateVariants(ctx: Ctx, opts: GenerateOptions): { variants: Variant[]; note: string | null } {
  const r = generateVariantsIn(ctx, opts);
  // 1.48.4 (обзор перед бетой): без магазина каталога и без еды дома остаются только блюда кафе, а при аллергии их состав
  // не подтверждён — подбор был пустым. Тогда предлагаем обычную еду «в своём магазине»; её состав по справочнику известен
  if (r.variants.length || opts.fridgeOnly || opts.onlyStores) return r;
  const own = ownShopCtx(ctx);
  return own === ctx ? r : generateVariantsIn(own, opts);
}

function generateVariantsIn(ctx: Ctx, opts: GenerateOptions): { variants: Variant[]; note: string | null } {
  const meal = opts.meal ?? situationMeal(opts.situation, ctx.hour);
  const budget = dayBudget(ctx.profile, ctx.diary, ctx.today, ctx.hour);
  const mb = mealBudget(ctx.profile, budget, meal);
  const variants: Variant[] = [];
  const usedProducts = new Set<string>();
  const usedBases = new Set<string>();
  // 1.22.1: два варианта с одним и тем же блюдом в разных упаковках (котлеты 140 и 280 г) — для человека это не выбор
  const usedFamilies = new Set<string>();
  const famOf = (id: string) => { const p = productIndex(ctx.products).get(id); return p && MAIN_LIKE.has(p.role) ? nameStem(p.name) : null; };
  let note: string | null = null;
  const tiers: Tier[] = ['light', 'balanced', 'hearty'];
  for (const tier of tiers) {
    const target = mb.kcal * TIER_FACTOR[tier] * (opts.situation === 'hungry' ? 1.15 : 1);
    if (tier === 'hearty') {
      const reserve = budget.remainingSlots.filter((m) => m !== meal).length * 300;
      if (target > Math.max(budget.kcalLeft - reserve, mb.kcal) * 1.25 && opts.situation !== 'hungry') {
        note = 'Сытный вариант сейчас не предлагаю: на остаток дня его будет многовато. Сбалансированный тоже хорошо насытит.';
        continue;
      }
    }
    const combos = generateCombos(ctx, { ...opts, meal, kcalTarget: target, proteinTarget: mb.protein * TIER_FACTOR[tier] * fastingProteinFactor(ctx.profile), limit: 60 });
    // Лёгкий вариант всё равно должен быть приёмом пищи: не меньше половины обычного (кроме перекуса)
    const floor = meal === 'snack' ? 0 : mb.kcal * 0.5;
    const freshLoose = (c: Combo) => c.kcal >= floor && !c.items.some((i) => usedProducts.has(i.productId)) && !variants.some((v) => Math.abs(v.kcal - c.kcal) < 60);
    const fresh = (c: Combo) => freshLoose(c) && !c.items.some((i) => { const f = famOf(i.productId); return f != null && usedFamilies.has(f); });
    // На перекус молочное — одна «основа»: не три молочных варианта подряд (творог, йогурт, кефир), если есть другие
    const basesFor = (p: Product) => (meal === 'snack' && p.role === 'dairy' ? [...basesOf(p), '#snack-dairy'] : basesOf(p));
    const baseFree = (c: Combo) => !c.items.some((i) => { const p = productIndex(ctx.products).get(i.productId); return p && basesFor(p).some((b) => usedBases.has(b)); });
    // Сначала ищем вариант на другой основе (не три творожных подряд), иначе — просто с другими продуктами
    // Если среди лучших 60 нет варианта на другой основе, смотрим глубже, и только потом соглашаемся на повтор основы
    let pick = combos.find((c) => fresh(c) && baseFree(c))
      ?? generateCombos(ctx, { ...opts, meal, kcalTarget: target, proteinTarget: mb.protein * TIER_FACTOR[tier] * fastingProteinFactor(ctx.profile), limit: 250 }).find((c) => fresh(c) && baseFree(c))
      ?? combos.find(fresh) ?? combos.find(freshLoose);
    // 1.21.2: лёгкий вариант обеда или ужина может быть готовым блюдом целиком, если оно почти так же хорошо
    // (раньше его всегда обгоняли наборы «белок + гарнир + овощи» на пару баллов белка)
    if (pick && tier === 'light' && (meal === 'lunch' || meal === 'dinner') && opts.situation !== 'hungry' && !opts.fridgeOnly && !opts.onlyStores && !opts.locked?.length && !opts.mustInclude?.length) {
      const idx = productIndex(ctx.products);
      const best = pick;
      const whole = generateCombos(ctx, { ...opts, meal, templates: [['meal']], kcalTarget: target, proteinTarget: mb.protein * TIER_FACTOR[tier] * fastingProteinFactor(ctx.profile), limit: 30 })
        .find((c) => idx.get(c.items[0].productId)?.role === 'meal' && fresh(c) && baseFree(c) && c.score >= best.score - STANDALONE_SLACK
          // клетчатка остаётся важной: блюдо без овощей и круп не заменяет набор с ними
          // и сам состоит не только из мяса и теста: в блюде есть овощи, крупа или бобовые. Сбалансированный и сытный варианты остаются с клетчаткой
          && (c.fiberEstimate?.likely ?? 0) >= 1.5 && foodProfile(idx.get(c.items[0].productId)!).plants.length > 0);
      if (whole && best.items.length > 1) pick = whole;
    }
    if (!pick) continue;
    pick.items.forEach((i) => { usedProducts.add(i.productId); const f = famOf(i.productId); if (f) usedFamilies.add(f); const p = productIndex(ctx.products).get(i.productId); if (p) basesFor(p).forEach((b) => usedBases.add(b)); });
    variants.push({ ...pick, tier });
  }
  // Сортируем по калорийности, чтобы названия уровней соответствовали содержанию
  variants.sort((a, b) => a.kcal - b.kcal);
  const names: Tier[] = variants.length === 3 ? ['light', 'balanced', 'hearty'] : variants.length === 2 ? ['light', 'balanced'] : ['balanced'];
  variants.forEach((v, i) => (v.tier = names[i]));
  attachOptional(ctx, variants, meal, opts, budget.kcalLeft);
  if (!variants.length) note = ctx.profile.allergies.length
    ? 'Не нашла подходящих блюд с подтверждённым составом. При аллергии блюда с неизвестным составом не предлагаю: их можно выбрать вручную, проверив упаковку.'
    : 'Не получилось подобрать подходящую комбинацию с учётом ограничений. Попробуй другую ситуацию или добавь свои продукты в каталог.';
  return { variants, note };
}

/**
 * Необязательное дополнение к одному из вариантов — не всегда и не к каждому: фрукт или ягоды на десерт, свежий овощ к солёному.
 * Сначала то, что уже есть дома. Не к перекусу, не на «очень голоден» (там основной приём и так сытный), не к напиткам и сладкому,
 * не если в варианте уже есть фрукт, овощи или десерт. Тот же овощ или фрукт, что уже был сегодня, не предлагаем.
 */
function attachOptional(ctx: Ctx, variants: Variant[], meal: MealType, opts: GenerateOptions, kcalLeft: number) {
  if (meal === 'snack' || opts.situation === 'hungry' || opts.situation === 'sweet' || opts.onlyStores || opts.fridgeOnly) return;
  const intent = opts.intent ?? situationIntent(opts.situation);
  if (intent === 'beverage_only' || intent === 'dessert') return;
  if (!variants.length) return;
  const h = [...`${ctx.today}:${meal}`].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 11);
  // Примерно в двух случаях из трёх — ничего: дополнение не должно появляться всегда
  if (h % 3 !== 0) return;
  const idx = productIndex(ctx.products);
  const v = variants[h % variants.length];
  const vp = v.items.map((i) => idx.get(i.productId)).filter((p): p is Product => !!p);
  if (vp.some((p) => p.role === 'fruit' || p.role === 'dessert' || p.role === 'treat' || p.role === 'drink' || (p.role === 'veg' && simpleFresh(p)))) return;
  const used = new Set<string>();
  for (const e of ctx.diary) if (e.date === ctx.today && e.productId) { const p = idx.get(e.productId); if (p) plantKeys(p).forEach((k) => used.add(k)); }
  vp.forEach((p) => plantKeys(p).forEach((k) => used.add(k)));
  const home = fridgeMap(ctx.fridge, ctx.today);
  const savory = vp.some((p) => flavorOf(p) === 'savory');
  // Вид дополнения меняется по дням: фрукт, ягоды, свежий овощ
  const kinds: ('fruit' | 'berry' | 'veg')[] = meal === 'breakfast' ? ['berry', 'fruit'] : savory ? ['fruit', 'veg', 'berry'] : ['fruit', 'berry'];
  const hasVeg = vp.some((p) => p.role === 'veg' || p.role === 'salad' || foodProfile(p).plants.includes('veg'));
  const kindsOk = hasVeg ? kinds.filter((k) => k !== 'veg') : kinds; // 1.22.1: к блюду с овощами свежий овощ «для галочки» не предлагаем
  const kind = kindsOk[(h >>> 3) % kindsOk.length];
  const ok = (p: Product) => {
    const u = produceUnit(p);
    if (!u || !p.piece && !u.approx) return false;
    if (plantKeys(p).some((k) => used.has(k))) return false;
    if (!safety(p, ctx.profile, ctx.prefs).ok || ctx.prefs.notToday?.[p.id] === ctx.today || ctx.unavailable?.has(p.id) || !purchasable(p)) return false;
    const berry = u.approx === 'handful' || /клубник/i.test(p.name);
    if (kind === 'berry') return berry;
    if (kind === 'fruit') return p.role === 'fruit' && !berry;
    return p.role === 'veg';
  };
  const pool = ctx.products.filter(ok);
  if (!pool.length) return;
  // 1.22.1: то же дополнение, что предлагали в последние дни, — в конец очереди (не одно и то же яблоко каждый день)
  const recentOpt = (p: Product) => { const r = ctx.prefs.shown?.[p.id]; return r && daysBetween(r.d, ctx.today) <= 2 ? 1 : 0; };
  const pick = pool.find((p) => home.has(p.id)) ?? pool.sort((a, b) => recentOpt(a) - recentOpt(b) || pseudo(a.id, h) - pseudo(b.id, h))[0];
  const u = produceUnit(pick)!;
  const grams = u.approx === 'handful' ? 50 : u.approx === 'several' ? 100 : pick.piece!.grams;
  // Дополнение не должно выводить заметно за остаток дня
  if (nutrientsFor(pick, grams).kcal > Math.max(0, kcalLeft - v.kcal) + 60) return;
  const atHome = home.has(pick.id);
  const text = pick.role === 'veg'
    ? `Если хочется чего-нибудь свежего, можно добавить ${u.acc}`
    : meal === 'breakfast' ? `К завтраку можно взять ${u.acc}${atHome ? ', есть дома' : ''}`
      : atHome ? `Если захочется сладкого, дома есть ${u.forms[2]}` : `Если захочется, на десерт можно ${u.acc}`;
  v.optional = { item: { productId: pick.id, grams }, text };
}

export function comboTitle(c: Combo, products: Product[]): string {
  return c.items.map((i) => (() => { const p = products.find((x) => x.id === i.productId); return p ? displayName(p) : ''; })()).join(' + ');
}

export const describeDelta = (kcal: number, protein: number) =>
  `${kcal >= 0 ? '+' : '−'}${Math.abs(Math.round(kcal))} ккал, ${protein >= 0 ? '+' : '−'}${Math.abs(round(protein))} г белка`;

// ---------- «Достаточно докупить»: к тому, что есть дома, — понятное дополнение ----------

/** Что естественно докупить к продукту, чтобы получился полноценный приём пищи. */
const COMPLEMENTS: Partial<Record<Role, Role[][]>> = {
  main: [['veg'], ['side'], ['side', 'veg']],
  meal: [['veg']],
  side: [['main'], ['main', 'veg']],
  soup: [['salad'], ['veg'], ['main']],
  salad: [['main'], ['soup']],
  sandwich: [['soup'], ['veg']],
  breakfast: [['fruit']],
};

export interface Complement { anchor: Product; meal: MealType; combo: Combo }

export function complementIdeas(ctx: Ctx, max = 3): Complement[] {
  const fridgeIds = fridgeMap(ctx.fridge, ctx.today);
  const daytime: MealType = ctx.hour >= 11 && ctx.hour < 16 ? 'lunch' : 'dinner';
  const out: Complement[] = [];
  const usedAnchors = new Set<string>();
  // Сначала то, что скоро испортится
  // Отметки «Всегда дома» (масло, горчица) — не повод строить приём пищи вокруг них
  const anchors = [...fridgeIds.values()].filter((f) => !f.pantry)
    .sort((a, b) => (a.expiresAt ?? '9999').localeCompare(b.expiresAt ?? '9999'))
    .map((f) => productIndex(ctx.products).get(f.productId))
    .filter((p): p is Product => !!p && !!COMPLEMENTS[p.role]);
  for (const anchor of anchors) {
    if (out.length >= max || usedAnchors.has(anchor.id)) continue;
    const meal: MealType = anchor.role === 'breakfast' ? 'breakfast' : anchor.meals.includes(daytime) ? daytime : (anchor.meals.find((m) => m !== 'snack') ?? daytime);
    // Шаблоны по порядку: сначала самое простое дополнение (огурцы к котлетам, хлеб к супу)
    let best: Combo | undefined;
    const already = new Set(out.flatMap((o) => o.combo.toBuy));
    for (const t of COMPLEMENTS[anchor.role]!) {
      const combos = generateCombos(ctx, { situation: meal, meal, templates: [[anchor.role, ...t]], mustInclude: [anchor.id], limit: 10 })
        .filter((c) => c.toBuy.length > 0 && !c.toBuy.includes(anchor.id));
      // Не повторяем одну и ту же докупку в соседних карточках
      best = combos.find((c) => c.toBuy.every((id) => !already.has(id))) ?? combos[0];
      if (best) break;
    }
    if (!best) continue;
    usedAnchors.add(anchor.id);
    out.push({ anchor, meal, combo: best });
  }
  return out;
}
