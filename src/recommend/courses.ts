// Аудит 02 (P1): кулинарная роль блюда, вкус (сладкое/солёное), реалистичные порции.
// Порция определяется продуктом и приёмом пищи, а не весом упаковки; калорийных «потолков» здесь нет.
import type { DiaryEntry, MealType, Product } from '../domain/types';
import { SWEET_NAME } from './intent';

export type Course = 'main' | 'side' | 'starter' | 'salad' | 'soup' | 'breakfast' | 'snack' | 'dessert' | 'drink' | 'fruit' | 'dairy' | 'bread' | 'sandwich';
export type Flavor = 'sweet' | 'savory' | 'neutral';

/** Закуски: к столу, но не замена основному блюду обеда или ужина. */
const STARTER = /балык|холодного копчения|слабосол|малосол|вялен|сельд(?!ере)|сельдь под шубой|^икра (?!кабачк|баклажан|овощ)|паштет|хамон|прошутто|салями|бастурм|буженин|карпаччо|тартар|оливки|маслины|пикули|корнишон|хумус|антипаст|намазк|закуска (?!из (кур|инд|гов|теля))/i;
const SWEET_HINT = /яблок|сгущ|варень|джем|клубни|ягод|вишн|малин|черник|голубик|смородин|банан|\bмёд|\bмед\b|шоколад|карамел|ванил|сладк|топпинг|изюм|кураг|чернослив|груш|персик|абрикос|манго|кокос|пудинг|нутелл|фруктов/i;
const SAVORY_HINT = /мяс|кур(ин|иц)|цыпл|индейк|говяд|телят|свин|ветчин|бекон|колбас|сосиск|фарш|печен[ьи]|с[её]мг|лосос|форел|треск|рыб|икр|кревет|краб|сыр(?!ник|ок|ки)|гриб|картоф|капуст|шпинат|чеснок|томат|перц|яйц|омлет|фритат|фриттат|зелен|укроп/i;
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
  if (SAVORY_HINT.test(n)) return 'savory';
  if (SWEET_HINT.test(n)) return 'sweet';
  if (p.role === 'fruit') return 'sweet';
  if (SWEET_BASE.test(n)) return p.role === 'breakfast' || p.role === 'dairy' || p.role === 'snack' ? 'sweet' : 'neutral';
  if (p.role === 'main' || p.role === 'meal' || p.role === 'side' || p.role === 'sandwich') return 'savory';
  return 'neutral';
}

const isDessertLike = (p: Product) => p.role === 'dessert' || p.role === 'treat' || sweetName(p.name);
const MAIN_COURSES: Course[] = ['main', 'soup', 'sandwich'];

/**
 * Кулинарная совместимость приёма пищи (не калории):
 * десерт не идёт с солёным; в обед/ужин к основному не добавляют фрукт, йогурт или сладкое;
 * не больше одного основного; обед/ужин из одних закусок — не обед.
 */
export function mealCompatible(products: Product[], meal: MealType): boolean {
  const courses = products.map(courseOf);
  const flavors = products.map(flavorOf);
  const savoryCourse = products.some((_p, k) => flavors[k] === 'savory' && ['main', 'side', 'salad', 'soup', 'sandwich', 'starter'].includes(courses[k]));
  const mainMeal = meal === 'lunch' || meal === 'dinner';
  if (savoryCourse && products.some((p, k) => flavors[k] === 'sweet' && courses[k] !== 'drink' && (mainMeal || isDessertLike(p)))) return false;
  if (courses.filter((c) => c === 'main').length > 1) return false;
  if (mainMeal) {
    const hasMain = courses.some((c) => MAIN_COURSES.includes(c)) || products.some((p, k) => courses[k] === 'salad' && SAVORY_HINT.test(p.name) && (p.per100.protein ?? 0) >= 7);
    if (!hasMain) return false;
    if (courses.some((c) => c === 'main' || c === 'soup') && courses.some((c) => c === 'dairy' || c === 'fruit')) return false;
  }
  return true;
}

// ---------- порции ----------

/** Типичная порция за один приём по виду продукта, граммы. null — порция зависит от упаковки (готовое блюдо). */
export function typicalServing(p: Product): number | null {
  const n = p.name;
  if (/^(смесь )?(орех|миндал|кешью|фундук|семечк|фисташ|пекан|грецк|кедров)/i.test(n)) return 30;
  if (/^икра (?!кабачк|баклажан|овощ)/i.test(n)) return 30;
  if (/^(сыр(?!ник|ок|ки)|моцарелл|пармезан|бри\b|камамбер|фет[аы]\b|брынз|рикотт|маскарпоне|халуми|сулугун|адыгейск|гауд|чеддер|грана)/i.test(n) && !/творож|плавлен/i.test(n)) return 40;
  if (/балык|холодного копчения|слабосол|малосол|вялен|хамон|прошутто|салями|бастурм|буженин/i.test(n)) return 80;
  if (/хумус|паштет|намазк|^икра (кабачк|баклажан|овощ)/i.test(n)) return 70;
  // Целые торты и пироги, печенье пачкой: порция — кусок, а не упаковка
  if (/^торт/i.test(n) && p.packageWeight > 200) return 100;
  if (/^пирог/i.test(n) && p.packageWeight > 300) return 180;
  if (/^печенье/i.test(n)) return 30;
  if (p.serving && p.serving < p.packageWeight) return p.serving;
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

/** «Очень голоден»: основное и суп — всей упаковкой до 700 г, гарнир и салат — увеличенная порция до 300 г. */
function hungryServing(p: Product): number[] {
  const w = p.packageWeight;
  const c = courseOf(p);
  if ((c === 'main' || c === 'soup') && w <= 700) return [w];
  if (c === 'side' || c === 'salad') return [Math.min(w, 300)];
  return [];
}

const roundTo = (g: number, step = 10) => Math.max(step, Math.round(g / step) * step);

/** Варианты порции продукта для подбора: от вида продукта и выученной порции, а не от веса пачки. */
export function servingOptions(p: Product, learned?: number, hungry = false): number[] {
  const w = p.packageWeight;
  if (p.venue) return [w]; // порция заведения фиксирована меню
  const out: number[] = [];
  const t = typicalServing(p);
  const range = servingRange(p);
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
