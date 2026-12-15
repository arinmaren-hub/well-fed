// Аудит 02 (P1): кулинарная роль блюда, вкус (сладкое/солёное), реалистичные порции.
// Порция определяется продуктом и приёмом пищи, а не весом упаковки; калорийных «потолков» здесь нет.
import type { DiaryEntry, MealType, Product } from '../domain/types';
import { SWEET_NAME } from './intent';
import { knownPieces, produceUnit } from '../domain/naturalUnits';

export type Course = 'main' | 'side' | 'starter' | 'salad' | 'soup' | 'breakfast' | 'snack' | 'dessert' | 'drink' | 'fruit' | 'dairy' | 'bread' | 'sandwich';
export type Flavor = 'sweet' | 'savory' | 'neutral';

/** Закуски: к столу, но не замена основному блюду обеда или ужина. */
const STARTER = /балык|холодного копчения|слабосол|малосол|вялен|сельд(?!ере)|сельдь под шубой|^икра (?!кабачк|баклажан|овощ)|паштет|хамон|прошутто|салями|бастурм|буженин|карпаччо|тартар|оливки|маслины|пикули|корнишон|хумус|антипаст|намазк|закуска (?!из (кур|инд|гов|теля))/i;
const SWEET_HINT = /яблок|сгущ|варень|джем|клубни|ягод|вишн|малин|черник|голубик|смородин|банан|(?:^|[^а-яё])мёд|(?:^|[^а-яё])мед(?![а-яё])|шоколад|карамел|ванил|сладк|топпинг|изюм|кураг|чернослив|груш|персик|абрикос|манго|кокос|пудинг|нутелл|фруктов/i;
const SAVORY_HINT = /хачапури|хычин|самс[аы]|пеновани|мяс|кур(ин|иц)|цыпл|индейк|говяд|телят|свин|ветчин|бекон|колбас|сосиск|фарш|печен[ьи]|с[её]мг|лосос|форел|треск|рыб|икр|кревет|краб|сыр(?!ник|ок|ки)|гриб|картоф|капуст|шпинат|чеснок|томат|перц|яйц|омлет|фритат|фриттат|зелен|укроп/i;
const SWEET_BASE = /сырник|каша|овсян|гранол|мюсли|чиа|панкейк|оладь|блин|вафл|запеканк|творог|творож|йогурт|кефир|смузи/i;

export function courseOf(p: Product): Course {
  const n = p.name;
  if (p.role === 'drink') return 'drink';
  if (p.role === 'dessert' || p.role === 'treat') return 'dessert';
  if (STARTER.test(n.split(',')[0]) && p.role !== 'meal' && p.role !== 'soup') return 'starter';
  switch (p.role) {
    case 'meal': case 'main': return 'main';
    case 'veg': return 'side';
    default: return p.role as Course;
  }
}

/** Вкус блюда. Овощи и супы не становятся сладкими из-за сорта («черри медовые»). */
const sweetName = (n: string) => SWEET_NAME.test(n.replace(/чипс\S*/gi, '')); // чипсы — солёное
export function flavorOf(p: Product): Flavor {
  const n = p.name;
  if (p.role === 'dessert' || p.role === 'treat' || sweetName(n)) return 'sweet';
  if (p.role === 'veg' || p.role === 'salad' || p.role === 'soup') return 'savory';
  if (courseOf(p) === 'starter') return 'savory'; // копчёная рыба, тартар, паштет — солёное, даже без «мясного» слова
  if (SAVORY_HINT.test(n)) return 'savory';
  if (SWEET_HINT.test(n)) return 'sweet';
  if (p.role === 'fruit') return 'sweet';
  if (SWEET_BASE.test(n)) return p.role === 'breakfast' || p.role === 'dairy' || p.role === 'snack' ? 'sweet' : 'neutral';
  if (p.role === 'main' || p.role === 'meal' || p.role === 'side' || p.role === 'sandwich') return 'savory';
  return 'neutral';
}

const isDessertLike = (p: Product) => p.role === 'dessert' || p.role === 'treat' || sweetName(p.name);
const MAIN_COURSES: Course[] = ['main', 'soup', 'sandwich'];

// ---------- совместимость ----------

/** Мясо, к которому по кулинарной традиции подают фрукты и ягоды (утка с яблоками, свинина с брусникой). */
const FRUIT_FRIENDLY_MEAT = /свин|утк|утин|гус|дич|оленин|кабан|индейк|буженин|окорок/i;
const MEAT_FRUIT = /яблок|груш|айв|брусник|клюкв|инжир|слив|чернослив|кураг|гранат/i;
/** Рыба и морепродукты с цитрусовыми. */
const FISH = /рыб|лосос|с[её]мг|форел|треск|судак|сибас|дорадо|тунец|кревет|кальмар|мид[иі]|осьмин/i;
const CITRUS = /лимон|лайм|грейпфрут/i;
/** Молочное как заправка или напиток к блюду: сметана к борщу, айран к шашлыку, цацики. */
const SOUR_CREAM = /сметан/i;
const SOUR_CREAM_DISH = /борщ|щи(?![а-яё])|солянк|рассольник|свекольник|пельмен|вареник|голубц|драник|бефстроган|жульен|котлет|тефтел|чахохбил|блин/i;
const SOUR_MILK_DRINK = /айран|(?:^|[^а-яё])тан(?![а-яё])|мацони|катык/i;
const SOUR_MILK_DISH = /шашлык|кебаб|люля|плов|шаурм|манты|хинкал|долм|лагман|чебурек|кутаб|самс|лепёшк|лепешк/i;
const YOGURT_SAUCE = /цацики|дзадзики|соус/i;

/**
 * Обоснованные кулинарные исключения: пара «солёное блюдо + фрукт/молочное/сладкое», которая принята в кухне.
 * a — основное или суп, b — фрукт, молочное или сладкое.
 */
export function culinaryException(a: Product, b: Product): boolean {
  const cb = courseOf(b);
  if (cb === 'fruit' && FRUIT_FRIENDLY_MEAT.test(a.name) && MEAT_FRUIT.test(b.name)) return true;
  if (cb === 'fruit' && FISH.test(a.name) && CITRUS.test(b.name)) return true;
  if (SOUR_CREAM.test(b.name) && SOUR_CREAM_DISH.test(a.name)) return true;
  if (SOUR_MILK_DRINK.test(b.name) && SOUR_MILK_DISH.test(a.name)) return true;
  if (YOGURT_SAUCE.test(b.name) && /йогурт|кисломолоч/i.test(b.name) && (courseOf(a) === 'main' || courseOf(a) === 'sandwich')) return true;
  return false;
}

export interface CompatOptions {
  /** Выбрано человеком: конфликты только между выбранным не запрещаются (его выбор), запрещено лишь то, что добавляет подбор */
  fixed?: Set<string>;
  /** Подбор внутри заведения: десерт отдельной подачей после основного допустим (если человек попросил сладкое) */
  venue?: boolean;
}
export interface Compat { ok: boolean; reason?: string }

/** Полноценный ли это обед/ужин: есть основное, суп или сытный белковый салат. Завтрак и перекус — всегда да. */
export function isFullMeal(products: Product[], meal: MealType): boolean {
  if (meal !== 'lunch' && meal !== 'dinner') return true;
  return products.some((p) => MAIN_COURSES.includes(courseOf(p))) || products.some((p) => courseOf(p) === 'salad' && SAVORY_HINT.test(p.name) && (p.per100.protein ?? 0) >= 7);
}

/**
 * Кулинарная совместимость приёма пищи (не калории), с учётом контекста.
 * Подбор сам по себе (без выбора человека): десерт не идёт с солёным; к основному не добавляют фрукт, йогурт или сладкое,
 * кроме принятых в кухне пар (утка с яблоком, рыба с лимоном, борщ со сметаной, шашлык с айраном);
 * не больше одного основного; обед/ужин из одних закусок — не обед.
 * Выбранное человеком не запрещается: правила касаются только того, что добавляет подбор.
 */
export function mealCompatibility(products: Product[], meal: MealType, opts: CompatOptions = {}): Compat {
  const fixed = opts.fixed ?? new Set<string>();
  const isFixed = (p: Product) => fixed.has(p.id);
  const courses = products.map(courseOf);
  const flavors = products.map(flavorOf);
  const mainMeal = meal === 'lunch' || meal === 'dinner';
  // Пара конфликтует, только если хотя бы один продукт добавил подбор
  const pairBad = (i: number, j: number) => !(isFixed(products[i]) && isFixed(products[j]));
  for (let i = 0; i < products.length; i++) {
    if (!(flavors[i] === 'savory' && ['main', 'side', 'salad', 'soup', 'sandwich', 'starter'].includes(courses[i]))) continue;
    for (let j = 0; j < products.length; j++) {
      if (i === j || flavors[j] !== 'sweet' || courses[j] === 'drink') continue;
      // Перекус тоже: копчёная/солёная рыба или тартар со сладким фруктом — не пара (рыба с лимоном — исключение ниже)
      if (!(mainMeal || isDessertLike(products[j]) || (courses[i] === 'starter' && courses[j] === 'fruit'))) continue;
      if (!pairBad(i, j)) continue;
      if (culinaryException(products[i], products[j])) continue;
      // В заведении десерт — отдельная подача после основного, не «смешивание»
      if (opts.venue && isDessertLike(products[j]) && products.every((p) => p.venue)) continue;
      return { ok: false, reason: 'sweet-savory' };
    }
  }
  const mains = products.filter((_p, k) => courses[k] === 'main');
  if (mains.length > 1 && !mains.every(isFixed)) return { ok: false, reason: 'two-mains' };
  if (mainMeal) {
    // Обед только из выбранного человеком — его решение; подбор же должен собрать полноценный приём
    if (!products.every(isFixed) && !isFullMeal(products, meal)) return { ok: false, reason: 'no-main' };
    for (let i = 0; i < products.length; i++) {
      if (courses[i] !== 'main' && courses[i] !== 'soup') continue;
      for (let j = 0; j < products.length; j++) {
        if (courses[j] !== 'dairy' && courses[j] !== 'fruit') continue;
        if (!pairBad(i, j) || culinaryException(products[i], products[j])) continue;
        return { ok: false, reason: 'main-with-dairy-or-fruit' };
      }
    }
  }
  return { ok: true };
}

/** Совместимость для подбора без выбора человека (прежний интерфейс). */
export function mealCompatible(products: Product[], meal: MealType, opts: CompatOptions = {}): boolean {
  return mealCompatibility(products, meal, opts).ok;
}

// ---------- порции ----------

/** Типичная порция за один приём по виду продукта, граммы. null — порция зависит от упаковки (готовое блюдо). */
export function typicalServing(p: Product): number | null {
  const n = p.name;
  if (/^(смесь )?(орех|миндал|кешью|фундук|семечк|фисташ|пекан|грецк|кедров)/i.test(n)) return 30;
  if (/^икра (?!кабачк|баклажан|овощ)/i.test(n)) return 30;
  if (/^(сыр(?!ник|ок|ки)|моцарелл|пармезан|бри(?![а-яё])|камамбер|фет[аы](?![а-яё])|брынз|рикотт|маскарпоне|халуми|сулугун|адыгейск|гауд|чеддер|грана)/i.test(n) && !/творож|плавлен/i.test(n)) return 40;
  if (/балык|холодного копчения|слабосол|малосол|вялен|хамон|прошутто|салями|бастурм|буженин/i.test(n)) return 80;
  if (/хумус|паштет|намазк|^икра (кабачк|баклажан|овощ)/i.test(n)) return 70;
  // Целые торты и пироги, печенье пачкой: порция — кусок, а не упаковка
  if (/^торт/i.test(n) && p.packageWeight > 200) return 100;
  if (/^пирог/i.test(n) && p.packageWeight > 300) return 180;
  if (/^печенье/i.test(n)) return 30;
  // Мюсли и гранола — тарелка, финики и сухофрукты — горсть, а не вся пачка
  if (/^(мюсли|гранола)/i.test(n)) return 50;
  if (/^(финики|сухофрукты|курага|чернослив|изюм)/i.test(n)) return 40;
  // Набор (мини-)пирожных без веса штуки — несколько штук, а не вся коробка
  if (/^набор (мини|пирожн|тарталет)/i.test(n) && p.packageWeight > 90 && !p.serving) return 60;
  // Большой хычин или хачапури (больше 280 г) обычно делят: порция — половина
  if (/^(хычин|хачапури)/i.test(n) && p.packageWeight > 280) return Math.round(p.packageWeight / 2);
  if (p.serving && p.serving < p.packageWeight) return p.serving;
  return null;
}

/**
 * 1.21.0: «чистый» белок без гарнира и овощей (котлеты, сосиски, телятина, рыба) и творог — порция меньше, чем у готового
 * блюда: обычно 120–200 г мяса или рыбы и 150–200 г творога. Упаковка 240–300 г — это чаще половина, а не вся.
 * Целая упаковка остаётся вариантом (её выбирает подбор при голоде или выученной привычке), но не по умолчанию.
 */
function naturalRange(p: Product): [number, number] | null {
  const c = courseOf(p);
  if (c === 'main') {
    const comp = compositionOf(p);
    if (comp.protein && !comp.starch && !comp.veg && !comp.standalone) return [120, 200];
  }
  if (c === 'dairy' && /^творог(?! зерн)|^творожн(ая|ый) (масс|паст)/i.test(p.name)) return [150, 200];
  return null;
}

/** Порция по виду блюда для больших упаковок: [обычная, максимум], граммы. Не калорийный лимит: сколько блюда разумно съесть за раз. */
function servingRange(p: Product): [number, number] | null {
  switch (courseOf(p)) {
    case 'fruit': return [150, 200];
    case 'side': return [150, 250];
    case 'salad': return [150, 250];
    case 'starter': return [80, 150];
    case 'snack': return [100, 150];
    case 'dessert': return [100, 150];
    case 'soup': return [300, 350];
    case 'main': return [250, 400];
    case 'bread': return [40, 60];
    case 'dairy': return [250, 300]; // кефир или питьевой йогурт 900 г — стакан, а не бутылка
    default: return null;
  }
}

/**
 * Порция заведения больше, чем обычно съедают за раз (наггетсы 18 шт., двойной картофель, салат 350 г):
 * в меню это одна позиция, но в подбор без просьбы она не попадает. По просьбе или при сильном голоде — можно.
 */
export function venueOversized(p: Product): boolean {
  if (!p.venue || p.role === 'drink') return false;
  if (p.unit === 'ml') return false;
  if (/(^|[^0-9])(1[2-9]|[2-9][0-9]) шт|для компании|на компанию/i.test(p.name)) return true;
  const c = courseOf(p);
  if (c === 'side' && /двойн|большой/i.test(p.name)) return true;
  const range = servingRange(p);
  return ['main', 'side', 'salad', 'starter'].includes(c) && range != null && p.packageWeight > range[1] * 1.3;
}

/** «Очень голоден»: основное и суп — верхняя граница обычной порции, гарнир и салат — увеличенная порция до 300 г. */
function hungryServing(p: Product): number[] {
  const w = p.packageWeight;
  const c = courseOf(p);
  // Этап 3 (Pre-Beta Remediation): голод увеличивает порцию разумно — до верхней границы обычной порции
  // (основное 400 г, суп 350 г, гарнир и салат до 300 г), а не целая многопорционная упаковка (лакедра 500 г = 1437 ккал).
  const range = servingRange(p);
  if (c === 'main' || c === 'soup') return range ? [Math.min(w, range[1])] : [];
  if (c === 'side' || c === 'salad') return [Math.min(w, 300)];
  return [];
}

const roundTo = (g: number, step = 10) => Math.max(step, Math.round(g / step) * step);

/** Варианты порции продукта для подбора: от вида продукта и выученной порции, а не от веса пачки. */
/** Сколько ккал разумно для перекуса одним продуктом: больше — это уже приём пищи (Аудит 03: нэмы 160 г, творог 300 г, тартар). */
export const SNACK_ITEM_KCAL = 300;
const RAW_STARTER = /тартар|карпаччо|севиче/i;
/** Сырая закуска к столу (тартар, карпаччо, севиче) — обычно часть обеда или ужина, а не перекус */
export const isRawStarter = (p: Product) => RAW_STARTER.test(p.name);

export function servingOptions(p: Product, learned?: number, hungry = false, snack = false): number[] {
  const base = servingOptionsMeal(p, learned, hungry);
  if (!snack || hungry || p.venue) return base;
  // На перекус свежие овощи и фрукты — 1–2 штуки или около 100 г
  if (produceUnit(p) && !learned) return p.piece && !produceUnit(p)!.approx ? base : [Math.min(...base)];
  const k100 = p.per100.kcal ?? 0;
  const kcalOf = (g: number) => (k100 * g) / 100;
  // Сырые закуски (тартар, карпаччо, севиче) вне обеда и ужина — не больше 120 г за раз
  if (RAW_STARTER.test(p.name)) {
    const small = [...new Set([...base, roundTo(p.packageWeight / 2), 120].map((g) => Math.min(g, 120, p.packageWeight)))].filter((g) => g >= 50);
    if (small.length) return small;
  }
  if (base.every((g) => kcalOf(g) <= SNACK_ITEM_KCAL)) return base;
  // На перекус большая упаковка — часть: половина или столько, чтобы уложиться в перекус (не меньше 50 г)
  const fit = Math.max(50, Math.floor(((SNACK_ITEM_KCAL / Math.max(k100, 1)) * 100) / 10) * 10);
  const opts = [...new Set([...base.filter((g) => kcalOf(g) <= SNACK_ITEM_KCAL), Math.min(p.packageWeight, roundTo(p.packageWeight / 2)), Math.min(p.packageWeight, fit)])]
    .filter((g) => g > 0 && g <= p.packageWeight && kcalOf(g) <= SNACK_ITEM_KCAL * 1.1);
  return opts.length && p.portionable !== false ? opts : base;
}

/**
 * Целая рыба штуками (окунь, 2 шт., 650 г): вес на карточке — брутто, с костями и головой, съедобная часть не указана.
 * Порция — одна рыба, и при сильном голоде тоже: вторая целая рыба сверху — это уже еда на двоих.
 */
export function wholeFishPiece(p: Product): number | null {
  if (!p.piece || p.piece.grams >= p.packageWeight) return null;
  if (p.category !== 'Рыба' || /филе|стейк|котлет|кусоч|ломтик|нарезк|тартар|фарш/i.test(p.name)) return null;
  return /\d+\s*шт|тушк|целик/i.test(p.name) ? p.piece.grams : null;
}

function servingOptionsMeal(p: Product, learned?: number, hungry = false): number[] {
  const w = p.packageWeight;
  if (p.venue) return [w]; // порция заведения фиксирована меню
  const fish = wholeFishPiece(p);
  if (fish) return [fish];
  const out: number[] = [];
  // 1.19.6–1.20.0: свежие овощи и фрукты — порция к еде, а не вся упаковка: 1–2 штуки, горсть ягод, несколько черри
  const pu = produceUnit(p);
  if (pu) {
    if (learned && learned > 0 && learned <= w) return [Math.round(learned)];
    const piece = p.piece?.grams;
    const opts = pu.approx === 'handful' ? [50, 100] : pu.approx === 'several' || !piece ? [100, 150] : [piece, piece * 2].filter((g, k) => k === 0 || g <= 250);
    return [...new Set(opts.map((g) => Math.min(g, w)))];
  }
  // Блюда штуками (котлеты, сырники, пирожки), если число штук в упаковке известно: 1, 2, 3… штуки, а не только вся упаковка
  const kp = knownPieces(p);
  if (kp && !wholeFishPiece(p) && ['main', 'breakfast', 'snack', 'side'].includes(courseOf(p))) {
    if (learned && learned > 0 && learned <= w) return [Math.round(learned)];
    const range = servingRange(p);
    const cap = Math.max(kp.grams, range ? range[1] * (hungry ? 1.4 : 1.1) : w);
    const opts: number[] = [];
    for (let k = 1; k <= kp.count; k++) if (kp.grams * k <= cap + 1) opts.push(Math.round(kp.grams * k));
    return opts.length ? opts : [w];
  }
  const t = typicalServing(p);
  const natural = p.portionable !== false ? naturalRange(p) : null;
  const range = natural ?? servingRange(p);
  // Выученная порция — сколько человек обычно ест; но не больше разумного для такого продукта
  const learnedMax = t != null ? t * 2 : range ? range[1] * 1.25 : Infinity;
  // Выученная порция заменяет типовые варианты (а не добавляет балл продукту: иначе подбор «залипает» на съеденном раньше)
  if (learned && learned > 0 && learned <= w && learned <= learnedMax) {
    out.push(Math.round(learned));
    if (hungry) out.push(...hungryServing(p).filter((g) => g > learned));
    return out;
  }
  if (t != null) {
    out.push(Math.min(w, t));
    return [...new Set(out)];
  }
  if (range == null || w <= range[1] * 1.1) {
    out.push(w);
    if (p.portionable && w >= 250 && (courseOf(p) === 'main' || courseOf(p) === 'side' || courseOf(p) === 'salad')) out.push(Math.round(w / 2));
  } else {
    // Большая упаковка: половина, если она в пределах порции, и обычная порция такого блюда
    if (w / 2 <= range[1]) out.push(roundTo(w / 2));
    else if (natural) out.push(range[1]);
    out.push(range[0]);
    // «Очень голоден»: сытость важнее, блюдо можно целиком (не калорийный потолок)
    if (hungry) out.push(...hungryServing(p));
  }
  return [...new Set(out.filter((g) => g > 0 && g <= w))];
}

// ---------- выученные порции ----------

const learnedCache = new WeakMap<DiaryEntry[], Map<string, number>>();
/** Медиана съеденного веса по продукту (≥3 записи за 60 дней). Показывает, сколько человек реально ест за раз. */
export function learnedPortions(diary: DiaryEntry[], today: string): Map<string, number> {
  let m = learnedCache.get(diary);
  if (m) return m;
  const from = new Date(new Date(`${today}T12:00:00`).getTime() - 60 * 864e5).toISOString().slice(0, 10);
  const by = new Map<string, number[]>();
  for (const e of diary) {
    if (!e.productId || !e.grams || e.grams <= 0 || e.source === 'skip' || e.date < from || e.date > today) continue;
    (by.get(e.productId) ?? by.set(e.productId, []).get(e.productId)!).push(e.grams);
  }
  m = new Map();
  for (const [id, gs] of by) {
    if (gs.length < 3) continue;
    const s = [...gs].sort((a, b) => a - b);
    const med = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
    m.set(id, roundTo(med));
  }
  learnedCache.set(diary, m);
  return m;
}

// ---------- состав готового блюда ----------

/** Семейство соуса: два разных тяжёлых соуса в одном приёме конкурируют. */
export type SauceFamily = 'creamy' | 'tomato' | 'asian' | 'herb' | 'mushroom' | 'other';

export interface DishComposition {
  /** Основная кулинарная роль */
  course: Course;
  /** Есть ли внутри блюда белковая основа (мясо, рыба, яйцо, бобовые) */
  protein: boolean;
  /** Есть ли внутри гарнир или крахмальная основа (рис, картофель, паста, лапша, крупа, блин) */
  starch: boolean;
  /** Есть ли внутри овощи */
  veg: boolean;
  /** Соус блюда, если есть */
  sauce: SauceFamily | null;
  /** Самостоятельное блюдо: белок вместе с гарниром или овощами (котлета с пюре, треска с брокколи) */
  standalone: boolean;
  /** Готовое овощное блюдо (фаршированный перец, рагу, тыква с рикоттой) — не простой овощной гарнир */
  composedVeg: boolean;
  /** Простая добавка: свежие или отварные овощи, простой салат, отварная крупа без соуса */
  simple: boolean;
  /** Что разумно к нему добавить */
  complements: ('starch' | 'veg' | 'none')[];
}

const PROTEIN_RE = /карне|плов|голубц|ветчин|колбас|сосиск|крабов|фалафел|фасол(?!ь стручк)|кур(ин|иц)|цыпл|индейк|говяд|говяж|телят|свин|утк|утин|кролик|оленин|баран|ягн|мяс|котлет|биточ|тефтел|фрикадел|боллы|ёжики|ежики|болоньез|фарш|печен[ьи]|язык|карбонад|лосос|с[её]мг|треск|рыб|судак|щук|форел|эсколар|лакедр|корюшк|угор|тунец|тунц|кревет|морепрод|гребеш|краб|кальмар|каракатиц|раков|яйц|омлет|чечевиц|нут(?![а-яё])|тофу|пельмен|равиоли|перепёл|перепел|суфле из/i;
const STARCH_RE = /голубц|(?:^|[^а-яё])рис|рисом|риса|гречк|гречн|картоф|пюре|паст[аыеу](?![а-яё])|пенне|спагетти|лингвини|феттучини|фарфалле|лазань|лапш|удон|фунчоз|плов|ризотто|киноа|булгур|кускус|перлов|полб|пшен|батат|блин|равиоли|пельмен|суши|кимпаб|поке|паэлья|гарнир|гратен|ширатаки|макарон|клёцк|клецк|хлеб|лаваш|тортиль|бенто|унадзю|каша/i;
const VEG_RE = /овощ|брокколи|капуст|кабач|баклажан|перец|перц|томат|помидор|черри|огур|морков|тыкв|цукини|шпинат|романо|сельдер|свёкл|свекл|фасоль стручк|стручков|салат|винегрет|рагу|кольраби|водоросл|гриб|шампиньон|вешенк|лисичк|опят|маслят/i;
const SAUCE_RE = /соус|болоньез|карбонар|альфредо|песто|терияки|велюте|том ям|чимичурри|айоли|спайси|чатни|сливочн|сырн[аоы]|четыре сыра|в бульоне|подлив|сметанн|кари|карри|свит чили|чили кон/i;

function sauceFamily(n: string): SauceFamily | null {
  if (!SAUCE_RE.test(n)) return null;
  if (/сливочн|альфредо|карбонар|сырн|четыре сыра|велюте|сметанн|айоли|трюфел/i.test(n)) return 'creamy';
  if (/томатн|болоньез|чили|аррабьят|кетчуп|чили кон/i.test(n)) return 'tomato';
  if (/терияки|соев|том ям|свит чили|спайси|имбир|унадзю|кари|карри|манго-чили|кисло-сладк/i.test(n)) return 'asian';
  if (/песто|чимичурри|зелен/i.test(n)) return 'herb';
  if (/грибн/i.test(n)) return 'mushroom';
  return 'other';
}

/** Только смысловая часть названия: без бренда и веса («, «Уже Готово», 300 г»). */
const dishName = (n: string) => n.replace(/[«"]([^»"]*)[»"]/g, (_m, x: string) => (/уже готово|азбука|считаем|вкусно|открывая|экстра|просто|life|taste/i.test(x) ? ' ' : ` ${x} `)).replace(/,?\s*\d+([.,]\d+)?\s*(г|мл|шт)\.?/gi, ' ').replace(/от бренд-шефа АВ|TASTE OF|Taste of|a la carte/gi, ' ');

const compCache = new WeakMap<Product, DishComposition>();
/**
 * Состав блюда по названию и роли. Для готовой еды важно, что уже внутри:
 * «филе куриное с рисом» — это белок и гарнир сразу, к нему не нужен второй гарнир или второе сложное блюдо.
 */
export function compositionOf(p: Product): DishComposition {
  const hit = compCache.get(p);
  if (hit) return hit;
  const n = dishName(p.name);
  const course = courseOf(p);
  const role = p.role;
  const protein = PROTEIN_RE.test(n) && !/без мяса|постн|котлеты? (морковн|картофельн|капустн|овощн)/i.test(n) || role === 'main' && course !== 'starter';
  const starch = STARCH_RE.test(n) || (role === 'side' && !/^(морковь|тыкв|цукини|фасоль)/i.test(n.trim()) && !/овощи запеч|запечённ(ая|ые) с трав/i.test(n));
  const veg = VEG_RE.test(n) || role === 'veg' || role === 'salad';
  const sauce = sauceFamily(n);
  const mainish = course === 'main' || role === 'meal' || role === 'sandwich';
  const standalone = role === 'meal' ? (protein || starch) : mainish && protein && (starch || veg);
  // Овощное блюдо «со сложной начинкой»: фаршированное, с мясом, сыром, соусом, рагу или тушёное
  const composedVeg = (role === 'veg' || role === 'side') && !starch &&
    (/фарширован|рагу|рикотт|с сыр|моцарел|пармезан|мясн|утин|креветк|тушён|тушен|гриль|жарен/i.test(n) || sauce != null);
  const heavyDressing = /оливье|крабов|цезарь|шуб|майонез|слоён|моцарел|паст[аыу]|фузилли|тортеллини/i.test(n);
  const simple = !sauce && !composedVeg && !heavyDressing && (
    (role === 'veg' || role === 'salad') && !protein && !starch ||
    role === 'side' && /отварн|на пару|запечённ|запеченн|с маслом|натуральн/i.test(n) && !protein ||
    role === 'fruit' || role === 'bread');
  const complements: DishComposition['complements'] = standalone
    ? (starch && veg ? ['none'] : starch ? ['veg', 'none'] : ['starch', 'veg', 'none'])
    : mainish ? ['starch', 'veg'] : ['none'];
  const c: DishComposition = { course, protein, starch, veg, sauce, standalone, composedVeg, simple, complements };
  compCache.set(p, c);
  return c;
}

/**
 * Мягкая оценка кулинарной связности набора: штрафы за дублирование (два гарнира, два сложных блюда, конкурирующие соусы)
 * и небольшой плюс за простую добавку к самостоятельному блюду. Не запрет: при сильном голоде штрафы мягче.
 * Пары из выбранного человеком не штрафуются.
 */
export function coherencePenalty(products: Product[], opts: { fixed?: Set<string>; hungry?: boolean } = {}): { penalty: number; reasons: string[] } {
  const fixed = opts.fixed ?? new Set<string>();
  const comps = products.map(compositionOf);
  const reasons: string[] = [];
  let penalty = 0;
  const pairFree = (i: number, j: number) => fixed.has(products[i].id) && fixed.has(products[j].id);
  const food = (k: number) => comps[k].course !== 'drink' && comps[k].course !== 'dessert';
  for (let i = 0; i < products.length; i++) {
    for (let j = i + 1; j < products.length; j++) {
      if (!food(i) || !food(j) || pairFree(i, j)) continue;
      const a = comps[i], b = comps[j];
      // Два крахмальных гарнира: курица с рисом + перловка, лазанья + паста, бефстроганов с пюре + гречка, плов + картофель
      if (a.starch && b.starch && a.course !== 'soup' && b.course !== 'soup' && a.course !== 'bread' && b.course !== 'bread') { penalty += 35; reasons.push('double-starch'); }
      // Самостоятельное блюдо + ещё одно сложное блюдо (фаршированный перец, рагу, блюдо в соусе)
      const heavy = (c: DishComposition) => c.standalone || c.composedVeg || (c.sauce != null && c.course !== 'soup');
      if ((a.standalone && heavy(b)) || (b.standalone && heavy(a))) { penalty += 25; reasons.push('composite-redundant'); }
      // Конкурирующие соусы
      if (a.sauce && b.sauce && a.course !== 'soup' && b.course !== 'soup') { penalty += a.sauce === b.sauce ? 8 : 15; reasons.push('competing-sauces'); }
    }
  }
  // Простая добавка к самостоятельному блюду — то, что нужно (лосось с овощами + зелёный салат)
  if (comps.some((c) => c.standalone) && comps.some((c, k) => c.simple && !c.starch && !fixed.has(products[k].id))) penalty -= 4;
  if (opts.hungry) penalty = penalty > 0 ? penalty * 0.5 : penalty;
  // Pre-Beta Remediation, этап 3 (разбор CSV): эти повторы не смягчаются голодом — голод увеличивает порции,
  // а не добавляет второе овощное блюдо или второй обед.
  const free = (k: number) => fixed.has(products[k].id);
  const cookedVeg = comps.map((c, k) => food(k) && isCookedVegDish(products[k], c));
  const vegSide = comps.map((c, k) => food(k) && c.course !== 'soup' && c.starch && c.veg && !c.standalone && products[k].role === 'side');
  // Гарнир уже с овощами (гречка с овощами, чечевица с овощами) + ещё готовое овощное блюдо (печёные овощи, баклажаны с моцареллой, рагу);
  // или два готовых овощных блюда. Свежие овощи и простой салат — можно.
  {
    const idx = comps.map((_, k) => k).filter((k) => cookedVeg[k] || vegSide[k]);
    if (idx.length >= 2 && idx.some((k) => !free(k))) { penalty += 30; reasons.push('cooked-veg-redundant'); }
  }
  // Суп с белком + полноценная тарелка (белок и гарнир внутри: салат с форелью, бататом и киноа) — два обеда, а не обед
  {
    const soup = comps.findIndex((c) => c.course === 'soup' && c.protein);
    const plate = comps.findIndex((c, k) => k !== soup && food(k) && c.course !== 'soup' && c.course !== 'bread' && c.protein && c.starch);
    if (soup >= 0 && plate >= 0 && !(free(soup) && free(plate))) { penalty += 30; reasons.push('soup+full-plate'); }
  }
  return { penalty, reasons };
}

/** Готовое (приготовленное) овощное блюдо: печёные/тушёные/гриль овощи, рагу, овощи с сыром. Не свежие овощи и не простой салат. */
function isCookedVegDish(p: Product, c: DishComposition): boolean {
  if (c.course === 'soup' || c.protein || c.starch) return false;
  if (p.role !== 'veg' && p.role !== 'side' && p.role !== 'salad') return false;
  return c.composedVeg || /печ[её]н|запеч|туш[её]н|рагу|гриль|жарен|соте|рататуй|на пару/i.test(dishName(p.name));
}
