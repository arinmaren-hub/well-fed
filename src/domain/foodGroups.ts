// Пищевые группы и клетчатка (1.19.0).
// Клетчатка — полноправный критерий подбора, а не «бонус за огурец». Но точных цифр клетчатки на карточках av.ru нет,
// поэтому у каждого значения есть происхождение:
//  • 'label'     — указано на упаковке или карточке товара (per100.fiber из каталога);
//  • 'reference' — справочное значение для простого узнаваемого продукта (фрукт, черри, отварная чечевица): src/data/fiberReference.ts;
//  • 'group'     — только качественная оценка по группе продуктов (гарнир из цельной крупы, овощное рагу, суп с чечевицей).
//                  Это ДИАПАЗОН для ранжирования, а не число для показа: на экране такие значения не появляются;
//  • 'unknown'   — сложное блюдо без признаков растительной части. Неизвестно ≠ ноль: нижняя граница 0, верхняя — небольшая.
// Группы (овощи, бобовые, цельные крупы, фрукты, ягоды, орехи и семена) нужны для разнообразия растительной еды,
// тип блюда и источник белка — чтобы не предлагать котлеты на ужин после котлет на обед.

import { FIBER_REFERENCE } from '../data/fiberReference';
import type { DiaryEntry, Product } from './types';

export type PlantGroup = 'veg' | 'legume' | 'wholegrain' | 'fruit' | 'berry' | 'nuts';
export type StarchKind = 'wholegrain' | 'refined' | 'potato';
export type ProteinSource = 'beef' | 'pork' | 'meat' | 'poultry' | 'fish' | 'seafood' | 'dairy' | 'egg' | 'legume';
export type DishType = 'patty' | 'soup' | 'salad' | 'pasta' | 'noodles' | 'pancake' | 'porridge' | 'stew' | 'dumplings' | 'pie' | 'sandwich' | 'bowl' | 'sausage' | 'casserole' | 'piece';
export type FiberProvenance = 'label' | 'reference' | 'group' | 'unknown';

export interface FiberInfo {
  /** Число для показа: только с упаковки или из справочника для простого продукта */
  per100: number | null;
  /** Диапазон на 100 г для ранжирования (для 'label'/'reference' совпадает с per100) */
  low: number;
  high: number;
  provenance: FiberProvenance;
}

export interface FoodProfile {
  plants: PlantGroup[];
  /** Доля овощей и фруктов в весе блюда, консервативно (для ориентира ВОЗ 400 г в день). Картофель не считается. */
  produceShare: number;
  starch: StarchKind | null;
  protein: ProteinSource[];
  dish: DishType | null;
  fiber: FiberInfo;
  /** Качественные признаки по названию (в каталоге нет насыщенных жиров и натрия — числа не выдумываем):
   *  processed — колбасы, копчёности; salty — солёное, маринованное; rich — сливочное, жареное, во фритюре */
  quality: { processed: boolean; salty: boolean; rich: boolean };
}

const lc = (s: string) => s.toLowerCase().replace(/ё/g, 'е');

// ---------- растительные группы ----------
const LEGUME = /чечевиц|фасол(?!ь стручк)|нут(?![а-яё])|хумус|горох(?!ов[а-яё]* с копч)|гороховый|маш(?![а-яё])|бобов|фалафел|эдамам|соев(?:ые бобы)/;
const WHOLEGRAIN = /греч|перлов|перловк|полб|булгур|киноа|овсян|толокн|ячнев|ячмен|бурый рис|рис коричнев|коричневый рис|дикий рис|диким рис|цельнозерн|спельт|отруб|пшен|5 злаков|мюсли|гранол|кинва/;
const REFINED = /паст[аеуыо](?![а-яё])|пасто(?:й|ю)|спагетти|пенне|фарфалле|лингвини|феттучин|конкилье|фузилли|лазан|макарон|лапш|удон|фунчоз|рис(?![а-яё])|рисом|рисов|ризотто|кускус|блин|оладь|панкейк|хлеб|булк|бриош|круассан|лаваш|тортиль|пицц|пирог|пирож|выпечк|сэндвич|бургер|тост|вафл|манн/;
const POTATO = /картоф|пюре(?! из (тыкв|сельдер|брокол|кабач|горош|спарж))|драник/;
const FRUIT = /яблок|груш|банан|мандарин|апельсин|грейпфрут|киви|манго|ананас|персик|абрикос|слив(?!оч|к)|хурм|гранат|инжир|финик|чернослив|кураг|арбуз|дын/;
const BERRY = /голубик|черник|малин|клубник|ежевик|смородин|брусник|клюкв|вишн|черешн|крыжовник|ягод/;
const NUTS = /орех|миндал|фундук|кешью|фисташ|пекан|семечк|семена|семен(?:ами|ем)|кунжут|чиа|лен(?:ом|а)|урбеч|тахини/;
const VEG = /овощ|капуст|брокол|цветн|кабач|цукини|баклажан|перец|перц|помидор|томат|черри|огур|морков|свекл|свекольн|тыкв|шпинат|спарж|сельдер|салатн|рукол|айсберг|романо|лист|лук-порей|горошек|фасоль стручк|стручков|грибы|гриб|шампиньон|лисичк|вешенк|опят|масля|рагу|гаспачо|ратату|винегрет|коул-слоу|кольраби|редис|водоросл|папоротник|авокадо|батат|зелен|щи(?![а-яё])|борщ|минестрон/;

// ---------- качественные признаки (1.19.5) ----------
const PROCESSED = /колбас|сосис|сардел|бекон|ветчин|салями|копчен|вялен|сыровял|карбонад|буженин|пастром|хамон|прошутто|грудинк|паштет/;
const SALTY = /соленн?ы|малосол|маринов|сельд|икр[аыо]|чипс|крекер|сухарик|соевом соусе|квашен/;
const RICH = /сливочн|в сливк|сырн(?:ом|ым) соус|майонез|в кляре|кляр|фритюр|(?<![а-яё])фри(?![а-яё])|жарен|наггетс|бургер|карбонар|четыре сыра|фондю|чизкейк/;

// ---------- конкретный растительный продукт (1.19.6) ----------
// Разные упаковки одного овоща (черри красные, медовые, «Томаты черри») — один источник: повтор считается по нему
const PLANT_KEYS: [string, RegExp][] = [
  ['tomato', /томат|помидор|черри/], ['cucumber', /огурц|огурец|огурч/], ['pepper', /перец сладк|перец рамиро|перцы/], ['cabbage', /капуст/],
  ['carrot', /морков/], ['beet', /свекл|винегрет/], ['eggplant', /баклажан/], ['zucchini', /кабач|цукини/], ['broccoli', /брокол|цветн/],
  ['greens', /рукол|салатн|шпинат|романо|айсберг|микс салат/], ['mushroom', /гриб|шампиньон|лисичк|вешенк|опят|масля/], ['pumpkin', /тыкв/],
  ['lentil', /чечевиц/], ['chickpea', /нут(?![а-яё])|хумус|фалафел/], ['bean', /фасол|маш(?![а-яё])|эдамам/], ['pea', /горох|горошек/],
  ['buckwheat', /греч/], ['barley', /перлов|ячмен|ячнев/], ['quinoa', /киноа|кинва/], ['bulgur', /булгур/], ['brownrice', /бурый рис|коричнев/], ['oat', /овсян|мюсли|гранол/], ['spelt', /полб|спельт/],
  ['banana', /банан/], ['citrus', /мандарин|апельсин|грейпфрут/], ['apple', /яблок/], ['pear', /груш/], ['blueberry', /голубик|черник/], ['berry', /малин|клубник|ежевик|смородин/],
  ['nuts', /орех|миндал|фундук|кешью|фисташ|пекан/], ['seeds', /семечк|семена|кунжут|чиа/],
];
export function plantKeys(p: Product): string[] {
  const prof = foodProfile(p);
  if (!prof.plants.length) return [];
  const n = lc(p.name);
  return PLANT_KEYS.filter(([, re]) => re.test(n)).map(([k]) => k);
}

// ---------- белок ----------
const SRC: [ProteinSource, RegExp][] = [
  ['beef', /говяд|говяж|телят|бефстроган|ростбиф|болоньез|бифштекс|щечк|оленин|кролик|баран|ягнят/],
  ['pork', /свин|бекон|ветчин|карбонад|прошутто|хамон|салями|колбас|сосиск|сардел|буженин|грудинк/],
  ['poultry', /куриц|курин|кур(?:а|ы)(?![а-яё])|цыпл|птиц|индейк|утк|утин|перепел|чикен|наггетс|пожарск|по-киевски|де-воляй|бризоль/],
  ['fish', /рыб|уха(?![а-яё])|ухи|лосос|семг|форел|треск|судак|щук|щуч|сельд|скумбри|тунц|тунец|горбуш|нерк|кижуч|окун|камбал|корюшк|эсколар|угор|унадзю|лакедр|балык|сибас|дорад|калья/],
  ['seafood', /кревет|кальмар|мидии|краб|осьмин|гребеш|морепродукт|раков|каракатиц/],
  ['egg', /яйц|омлет|фриттат|скрэмбл|бенедикт|шакшук/],
  ['dairy', /творог|творож|сырник|сыр(?![а-яё])|сыром|сыра|сырн|йогурт|кефир|ряженк|молоч|рикотт|моцарелл|пармезан|бурат|скир|запеканк/],
];
const MEAT_CATS: Record<string, ProteinSource> = { 'Мясо': 'meat', 'Птица': 'poultry', 'Рыба': 'fish', 'Морепродукты': 'seafood', 'Молочные продукты': 'dairy', 'Сыры': 'dairy', 'Сырники': 'dairy', 'Омлеты': 'egg' };

// ---------- тип блюда ----------
const DISH: [DishType, RegExp][] = [
  ['patty', /котлет|биточ|тефтел|фрикадел|митбол|боллы|чикенбол|люля|наггетс|ежики|суфле из (кролик|индейк|кур)|пуфики|шницел/],
  ['soup', /суп|борщ|щи(?![а-яё])|уха(?![а-яё])|рассольник|солянк|харчо|бульон|похлебк|окрошк|гаспачо|том ям|минестрон|калья|харира|чихиртм|лывжа|кукси/],
  ['dumplings', /пельмен|вареник|хинкал|манты|гедз|равиоли|дамплинг|китайские пельмени/],
  ['pancake', /блин|оладь|панкейк|сырник|драник/],
  ['porridge', /каш|овсянк|гранол|мюсли/],
  ['pasta', /паст[аеуыо](?![а-яё])|пасто(?:й|ю)|спагетти|пенне|фарфалле|лингвини|феттучин|конкилье|лазан|макарон/],
  ['noodles', /лапш|удон|фунчоз|пад тай|рамен/],
  ['sausage', /сосиск|сардел|колбас/],
  ['casserole', /запеканк|гратен|мусака/],
  ['pie', /пирог|пирож|киш(?![а-яё])|самс|чебурек|хачапур|пицц/],
  ['sandwich', /сэндвич|бургер|шаверм|шаурм|клаб|тост|кимпаб|ролл|буррито|кесадиль/],
  ['bowl', /поке|боул|бенто|плов|паэлья|ризотто|унадзю/],
  ['stew', /рагу|гуляш|тушен|томлен|жарко|бефстроган|чахохбил|голубц|чили кон|по-строганов|капуста тушен/],
  ['salad', /салат|винегрет|коул-слоу|закуска свекольн/],
];

// ---------- клетчатка по группе: консервативный диапазон, г на 100 г блюда ----------
// Порядок значений сверен со справочниками состава (USDA FoodData Central, таблицы Скурихина): отварная чечевица ≈ 8, отварная гречка ≈ 2,7,
// большинство овощей 1–3, салатные листья ≈ 1–2, фрукты 1,5–3, орехи 6–12. Для блюд берём нижнюю часть: в рецептах есть масло, соус, мясо.
const RANGE = {
  legumeSide: [3, 6], legumeSoup: [1, 3], legumeOther: [1.5, 4],
  wholegrainSide: [1.5, 3.5], wholegrainPorridge: [1, 2.5], wholegrainOther: [0.8, 2],
  vegDish: [1.2, 3], vegSoup: [0.6, 1.8], vegInMeal: [0.4, 1.5],
  fruit: [1.2, 3], nuts: [5, 11],
  unknown: [0, 1.2],
} satisfies Record<string, [number, number]>;

const cache = new WeakMap<Product, FoodProfile>();

/** Профиль продукта из каталога (кешируется). */
export function foodProfile(p: Product): FoodProfile {
  let f = cache.get(p);
  if (!f) { f = buildProfile(lc(p.name), p); cache.set(p, f); }
  return f;
}

/** Профиль по одному названию (свободные записи «Своё блюдо», блюда ресторанов). */
export function foodProfileByName(name: string): FoodProfile {
  return buildProfile(lc(name), null);
}

function buildProfile(n: string, p: Product | null): FoodProfile {
  const role = p?.role;
  const cat = p?.category ?? '';
  const sweet = role === 'dessert' || role === 'treat' || role === 'drink' || cat === 'Десерты' || cat === 'Чипсы и снеки' || cat === 'Напитки';
  const plants = new Set<PlantGroup>();
  if (!sweet) {
    if (LEGUME.test(n) || cat === 'Хумус') plants.add('legume');
    if (WHOLEGRAIN.test(n) && !/мук/.test(n)) plants.add('wholegrain');
    if (BERRY.test(n)) plants.add('berry');
    if (FRUIT.test(n) || cat === 'Фрукты и ягоды') plants.add(BERRY.test(n) && !FRUIT.test(n) ? 'berry' : 'fruit');
    if (NUTS.test(n) || cat === 'Орехи') plants.add('nuts');
    if (VEG.test(n) || role === 'veg' || cat === 'Овощи') plants.add('veg');
  }
  // Ягоды и фрукты в йогурте или каше — вкусовая добавка, а не порция фруктов
  if ((role === 'dairy' || role === 'breakfast') && !/^(голубик|черник|малин|клубник|яблок|банан|груш)/.test(n)) { plants.delete('fruit'); plants.delete('berry'); }

  const starch: StarchKind | null = plants.has('wholegrain') ? 'wholegrain' : POTATO.test(n) ? 'potato' : REFINED.test(n) ? 'refined' : null;

  const protein = new Set<ProteinSource>();
  for (const [s, re] of SRC) if (re.test(n)) protein.add(s);
  if (!protein.size && MEAT_CATS[cat]) protein.add(MEAT_CATS[cat]);
  if (plants.has('legume') && (role === 'side' || role === 'salad' || role === 'soup' || role === 'snack' || role === 'meal')) protein.add('legume');
  if (role === 'dairy') protein.add('dairy');

  let dish: DishType | null = null;
  for (const [d, re] of DISH) if (re.test(n)) { dish = d; break; }
  if (!dish && (role === 'main' || role === 'meal') && protein.size) dish = 'piece';
  if (!dish && role === 'veg') dish = 'salad';

  // Доля овощей и фруктов в весе — консервативно
  let produceShare = 0;
  if (role === 'fruit' || cat === 'Фрукты и ягоды') produceShare = 0.95;
  else if (role === 'veg' || cat === 'Овощи') produceShare = /сыр|моцарелл|рикотт|кревет/.test(n) ? 0.6 : 0.8;
  else if (plants.has('veg')) {
    if (dish === 'soup') produceShare = /овощ|щи|борщ|гаспачо|минестрон|тыкв|брокол|кабач|сельдер|спарж|горошк/.test(n) ? 0.3 : 0.12;
    else if (role === 'side') produceShare = /овощ|рагу|капуст|морков|тыкв|цукини|кабач|баклажан/.test(n) ? 0.5 : 0.25;
    else if (role === 'salad') produceShare = 0.35;
    else produceShare = 0.2;
  } else if (role === 'salad') produceShare = 0.15;
  if (sweet) produceShare = 0;

  // Клетчатка
  let fiber: FiberInfo;
  const label = p?.per100.fiber;
  const ref = p ? FIBER_REFERENCE[p.id] : undefined;
  // Общие продукты (generic.json) — значения из справочных таблиц, а не с упаковки
  if (label != null) fiber = { per100: label, low: label, high: label, provenance: ref || p?.store === 'generic' ? 'reference' : 'label' };
  else if (ref) fiber = { per100: ref.per100, low: ref.per100, high: ref.per100, provenance: 'reference' };
  else {
    let r: [number, number] | null = null;
    const pick = (x: [number, number]) => { if (!r || x[0] > r[0]) r = x; };
    if (plants.has('legume')) pick(dish === 'soup' ? RANGE.legumeSoup : role === 'side' || cat === 'Хумус' ? RANGE.legumeSide : RANGE.legumeOther);
    if (plants.has('wholegrain')) pick(role === 'side' ? RANGE.wholegrainSide : dish === 'porridge' ? RANGE.wholegrainPorridge : RANGE.wholegrainOther);
    if (plants.has('nuts') && (cat === 'Орехи' || role === 'snack')) pick(RANGE.nuts);
    if (plants.has('fruit') || plants.has('berry')) { if (produceShare > 0.5) pick(RANGE.fruit); }
    if (plants.has('veg')) pick(produceShare >= 0.5 ? RANGE.vegDish : dish === 'soup' ? RANGE.vegSoup : RANGE.vegInMeal);
    fiber = r ? { per100: null, low: r[0], high: r[1], provenance: 'group' } : { per100: null, low: RANGE.unknown[0], high: RANGE.unknown[1], provenance: 'unknown' };
    if (sweet) fiber = { per100: null, low: 0, high: 1.5, provenance: 'unknown' };
  }
  // 1.19.5: состав из приложения магазина (если есть) уточняет качество: колбасы и бекон в составе, фритюр.
  // Растительные группы по составу не добавляем: присутствие в списке не говорит о доле в блюде.
  const ing = p?.ingredients ? lc(p.ingredients.text) : '';
  const quality = { processed: PROCESSED.test(n) || /бекон|сервелат|сосиск|колбас|грудинк/.test(ing), salty: SALTY.test(n) || /солен[а-я]* огурц|каперс|оливк/.test(ing), rich: RICH.test(n) || /фритюр/.test(ing) };
  return { plants: [...plants], produceShare, starch, protein: [...protein], dish, fiber, quality };
}

/** Клетчатка порции: точное число (если есть), диапазон для ранжирования и происхождение. */
export function fiberFor(p: Product, grams: number) {
  const f = foodProfile(p).fiber;
  const k = grams / 100;
  return { value: f.per100 == null ? null : f.per100 * k, low: f.low * k, high: f.high * k, provenance: f.provenance };
}

/**
 * 1.46: откуда известна клетчатка набора, когда она известна для всего. true — хотя бы одно значение справочное
 * (оценка), false — всё с упаковки/карточки. Используется только для подписи на экране.
 */
export function fiberEstimated(products: Product[]): boolean {
  return products.some((p) => foodProfile(p).fiber.provenance !== 'label');
}

/** Оценка «скорее всего» внутри диапазона: ближе к нижней границе (осторожно). */
export const fiberLikely = (low: number, high: number) => low * 0.7 + high * 0.3;

// ---------- дневной и недельный баланс ----------

export interface BalanceSnapshot {
  /** Дни (кроме сегодняшнего) с записями за последние 7 дней */
  loggedDays: number;
  /** Средняя «вероятная» клетчатка в день с записями (оценка, г) */
  avgFiber: number | null;
  today: { protein: number; kcal: number; fiberLow: number; fiberLikely: number; produce: number; plants: Set<PlantGroup>; dishes: Map<DishType, number>; sources: Map<ProteinSource, number>; meals: number; processed: number; rich: number; plantKeys: Map<string, number> };
  week: { plants: Map<PlantGroup, number>; dishes: Map<DishType, number>; sources: Map<ProteinSource, number>; meals: number; processed: number; plantKeys: Map<string, number> };
  /** Выбрано самим человеком (продукт не предлагали в тот день): сигнал предпочтения, а не правило */
  selfChosen: { dishes: Map<DishType, number>; plants: Map<PlantGroup, number> };
}

export interface HistoryEntry { date: string; meal: string; productId: string | null; name: string; grams: number | null; fiber?: number | null; protein: number; kcal: number; virtual?: boolean }

const inc = <K,>(m: Map<K, number>, k: K, by = 1) => m.set(k, (m.get(k) ?? 0) + by);

export function entryProfile(e: HistoryEntry, find: (id: string) => Product | undefined): { prof: FoodProfile; grams: number | null } {
  const p = e.productId ? find(e.productId) : undefined;
  return { prof: p ? foodProfile(p) : foodProfileByName(e.name), grams: e.grams };
}

export function toHistory(d: DiaryEntry): HistoryEntry {
  return { date: d.date, meal: d.meal, productId: d.productId, name: d.name, grams: d.unit === 'ml' ? null : d.grams, fiber: d.nutrients.fiber, protein: d.nutrients.protein, kcal: d.nutrients.kcal };
}

/**
 * Сводка уже съеденного: сегодня и за прошлые 7 дней. Записи принимаются как есть: отсутствие записи не значит,
 * что человек не ел, поэтому дефицитов отсюда не выводим — только «что уже было», чтобы следующий приём дополнял, а не повторял.
 */
export function balanceSnapshot(entries: HistoryEntry[], today: string, find: (id: string) => Product | undefined, shownOn?: (id: string, date: string) => boolean): BalanceSnapshot {
  const from = addDaysISO(today, -7);
  const snap: BalanceSnapshot = {
    loggedDays: 0, avgFiber: null,
    today: { protein: 0, kcal: 0, fiberLow: 0, fiberLikely: 0, produce: 0, plants: new Set(), dishes: new Map(), sources: new Map(), meals: 0, processed: 0, rich: 0, plantKeys: new Map() },
    week: { plants: new Map(), dishes: new Map(), sources: new Map(), meals: 0, processed: 0, plantKeys: new Map() },
    selfChosen: { dishes: new Map(), plants: new Map() },
  };
  const dayFiber = new Map<string, number>();
  const mealKeys = new Set<string>();
  const weekMealKeys = new Set<string>();
  for (const e of entries) {
    if (e.date > today || e.date < from) continue;
    const { prof, grams } = entryProfile(e, find);
    const prod = e.productId ? find(e.productId) : undefined;
    const keys = prod ? plantKeys(prod) : [];
    const g = grams ?? 0;
    const fLow = e.fiber != null ? e.fiber : prof.fiber.low * g / 100;
    const fLikely = e.fiber != null ? e.fiber : fiberLikely(prof.fiber.low, prof.fiber.high) * g / 100;
    if (e.date === today) {
      snap.today.protein += e.protein; snap.today.kcal += e.kcal;
      snap.today.fiberLow += fLow; snap.today.fiberLikely += fLikely;
      snap.today.produce += g * prof.produceShare;
      prof.plants.forEach((x) => snap.today.plants.add(x));
      if (prof.dish) inc(snap.today.dishes, prof.dish);
      prof.protein.forEach((s) => inc(snap.today.sources, s));
      if (prof.quality.processed) snap.today.processed++;
      if (prof.quality.rich) snap.today.rich++;
      keys.forEach((k) => inc(snap.today.plantKeys, k));
      mealKeys.add(e.meal);
    } else {
      dayFiber.set(e.date, (dayFiber.get(e.date) ?? 0) + fLikely);
    }
    prof.plants.forEach((x) => inc(snap.week.plants, x));
    if (prof.dish) inc(snap.week.dishes, prof.dish);
    prof.protein.forEach((s) => inc(snap.week.sources, s));
    if (prof.quality.processed) snap.week.processed++;
    keys.forEach((k) => inc(snap.week.plantKeys, k));
    weekMealKeys.add(`${e.date}:${e.meal}`);
    // Сам выбрал то, что не предлагали (свежие дни: показанное храним 3 дня)
    if (!e.virtual && e.productId && shownOn && addDaysISO(today, -2) <= e.date && !shownOn(e.productId, e.date)) {
      if (prof.dish) inc(snap.selfChosen.dishes, prof.dish);
      prof.plants.forEach((x) => inc(snap.selfChosen.plants, x));
    }
  }
  snap.today.meals = mealKeys.size;
  snap.week.meals = weekMealKeys.size;
  snap.loggedDays = dayFiber.size;
  snap.avgFiber = dayFiber.size ? [...dayFiber.values()].reduce((s, x) => s + x, 0) / dayFiber.size : null;
  return snap;
}

function addDaysISO(d: string, n: number): string {
  const t = new Date(d + 'T12:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/**
 * Цель по клетчатке на сегодня. Ориентир ВОЗ для взрослых — не менее 25 г в день (и 400 г овощей и фруктов).
 * Если по записям видно, что обычно клетчатки заметно меньше, повышаем постепенно: не больше чем на ~8 г к привычному уровню.
 */
export function fiberGoalToday(profileTarget: number | undefined, snap: BalanceSnapshot): number {
  const full = Math.max(25, Math.min(35, profileTarget || 30));
  if (snap.loggedDays >= 3 && snap.avgFiber != null) return Math.min(full, Math.max(18, snap.avgFiber + 8));
  return Math.min(full, 25);
}

export const PRODUCE_GOAL_G = 400;

/** Винительный падеж для объяснений: «Добавила гречку». */
export function plantSideName(p: Product): string | null {
  const n = lc(p.name);
  if (/гречк/.test(n)) return 'гречку';
  if (/чечевиц/.test(n)) return 'чечевицу';
  if (/перлов/.test(n)) return 'перловку';
  if (/полб/.test(n)) return 'полбу';
  if (/булгур/.test(n)) return 'булгур';
  if (/киноа/.test(n)) return 'киноа';
  if (/рис коричнев|бурый рис/.test(n)) return 'бурый рис';
  if (/фасоль стручк/.test(n)) return 'стручковую фасоль';
  if (/фасол/.test(n)) return 'фасоль';
  if (/нут|хумус/.test(n)) return 'нут';
  return null;
}

