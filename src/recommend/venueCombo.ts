// Сборка заказа в сетевом заведении («Вкусно — и точка», «Братья Караваевы»): суммы, подсказки, подбор.
// Данные заведений — из сторонних источников, поэтому всё считается приблизительно; неизвестное не превращается в ноль.
import { venueData } from '../data/venueRegistry';
import type { MealType, Product, Role } from '../domain/types';
import { dayBudget, mealBudget } from '../domain/day';
import { allergyVerdict } from '../domain/allergens';
import { generateVariants, productIndex, safety, type Ctx, type Variant as EngineVariant } from './engine';

/** guess — ресторан не публикует ни КБЖУ, ни вес: всё оценено по типичному рецепту */
export type ChainStatus = 'secondary' | 'conflict' | 'estimate' | 'guess' | 'review' | 'missing';
export interface ChainNut { kcal: number; protein: number | null; fat: number | null; carbs: number | null }
export interface ChainVariant {
  label: string | null; milk: string | null; size: number | null; unit: 'g' | 'ml' | null; price: number | null;
  status: ChainStatus; productId: string | null; nutrition: ChainNut | null; alt: ChainNut | null; kcalRange: number[] | null; notes: string[];
}
export interface ChainItem { id: string; name: string; group: string; role: string; kind: 'food' | 'drink'; variants: ChainVariant[] }
export interface ChainVenue { id: string; name: string; city: string; source: string; officialMenu: string; retrieved: string; items: ChainItem[];
  /** Своя строка об источнике данных для шапки меню (иначе — общая «со сторонних сайтов») */
  about?: string }

/** Меню сетей; пусто, пока отдельный файл с меню не загружен. */
export const chains = (): ChainVenue[] => (venueData()?.chains ?? []) as ChainVenue[];
/** id заведения в меню → id «магазина» в каталоге продуктов */
export const chainStore = (v: ChainVenue) => v.id;

export interface Line { itemId: string; v: number }
export interface LineInfo { item: ChainItem; variant: ChainVariant; kmin: number; kmax: number; kcal: number; protein: number | null; fat: number | null; carbs: number | null; known: boolean }

export function variantLabel(v: ChainVariant): string {
  const parts = [v.label, v.milk && v.milk !== 'коровье' ? `${v.milk} молоко` : null, v.size != null ? `${v.size} ${v.unit === 'ml' ? 'мл' : 'г'}` : null].filter(Boolean);
  return parts.join(' · ');
}

/** Калорийность варианта: точка, диапазон (источники расходятся или оценка) или «нет данных». */
export function variantNut(v: ChainVariant): { kmin: number; kmax: number; kcal: number; protein: number | null; fat: number | null; carbs: number | null; known: boolean } {
  if (v.nutrition) {
    const a = v.nutrition.kcal, b = v.alt?.kcal ?? a;
    const prot = v.alt && v.nutrition.protein != null && v.alt.protein != null ? Math.min(v.nutrition.protein, v.alt.protein) : v.nutrition.protein;
    return { kmin: Math.min(a, b), kmax: Math.max(a, b), kcal: (a + b) / 2, protein: prot, fat: v.nutrition.fat, carbs: v.nutrition.carbs, known: true };
  }
  if (v.kcalRange && v.kcalRange.length === 2) {
    const [a, b] = v.kcalRange;
    return { kmin: a, kmax: b, kcal: (a + b) / 2, protein: null, fat: null, carbs: null, known: true };
  }
  return { kmin: 0, kmax: 0, kcal: 0, protein: null, fat: null, carbs: null, known: false };
}

export function lineInfo(venue: ChainVenue, l: Line): LineInfo | null {
  const item = venue.items.find((i) => i.id === l.itemId);
  const variant = item?.variants[l.v];
  if (!item || !variant) return null;
  return { item, variant, ...variantNut(variant) };
}

export function totals(lines: LineInfo[]) {
  const sum = (k: 'protein' | 'fat' | 'carbs') => lines.reduce((s, l) => s + (l[k] ?? 0), 0);
  return {
    kmin: lines.reduce((s, l) => s + l.kmin, 0),
    kmax: lines.reduce((s, l) => s + l.kmax, 0),
    kcal: lines.reduce((s, l) => s + l.kcal, 0),
    protein: sum('protein'), proteinPartial: lines.some((l) => l.protein == null),
    fat: sum('fat'), carbs: sum('carbs'),
    unknown: lines.filter((l) => !l.known),
  };
}

export interface Tip { text: string; add?: Line[] }

const isDrink = (i: ChainItem) => i.role === 'drink' || i.kind === 'drink';
const isSauce = (i: ChainItem) => i.group === 'Соусы';
const lineOf = (item: ChainItem, v: ChainVariant): Line => ({ itemId: item.id, v: item.variants.indexOf(v) });

/** Варианты меню с данными, отсортированные по калорийности. */
function menuOptions(venue: ChainVenue, pred: (i: ChainItem) => boolean) {
  const out: { item: ChainItem; v: ChainVariant; kcal: number; protein: number }[] = [];
  for (const item of venue.items) if (pred(item)) for (const v of item.variants) {
    const n = variantNut(v);
    if (!n.known || v.status === 'review') continue;
    out.push({ item, v, kcal: n.kcal, protein: n.protein ?? 0 });
  }
  return out.sort((a, b) => a.kcal - b.kcal);
}

const SIZE_RANK: Record<string, number> = { маленький: 1, средний: 2, большой: 3, двойной: 4 };

/**
 * Подсказки к заказу: чем дополнить и что заменить, чтобы уложиться в план приёма пищи.
 * Только реальные позиции меню с известными КБЖУ.
 */
export function comboTips(venue: ChainVenue, lines: LineInfo[], mealKcal: number, _mealProtein: number, meal: MealType, allowed: (i: ChainItem) => boolean = () => true): Tip[] {
  const tips: Tip[] = [];
  // Аудит 03 (P0): подсказки «добавить» проходят те же фильтры безопасности, что и подбор (аллергии, вегетарианство, пост, «не люблю»)
  const options = (v: ChainVenue, pred: (i: ChainItem) => boolean) => menuOptions(v, (i) => pred(i) && allowed(i));
  if (!lines.length) return tips;
  const t = totals(lines);
  const food = lines.filter((l) => !isDrink(l.item) && !isSauce(l.item));
  const has = (roles: string[]) => food.some((l) => roles.includes(l.item.role));
  const inTray = new Set(lines.map((l) => l.item.id));
  // Поднос из одних напитков: никакой еды не предлагаем (намерение «только напиток»).
  const drinksOnly = !food.length;

  // 1. Перебор по калориям — что заменить
  const over = t.kmin - mealKcal;
  if (over > 80) {
    const sided = food.filter((l) => l.variant.label && SIZE_RANK[l.variant.label.toLowerCase()] > 1);
    const smaller = sided.map((l) => {
      const alt = l.item.variants.filter((v) => v.label && SIZE_RANK[v.label.toLowerCase()] < SIZE_RANK[l.variant.label!.toLowerCase()] && variantNut(v).known).sort((a, b) => variantNut(b).kcal - variantNut(a).kcal)[0];
      return alt ? { l, alt, save: l.kcal - variantNut(alt).kcal } : null;
    }).filter(Boolean) as { l: LineInfo; alt: ChainVariant; save: number }[];
    if (smaller.length) {
      const s = smaller.sort((a, b) => b.save - a.save)[0];
      tips.push({ text: `Больше плана на ${Math.round(over)} ккал. ${s.l.item.name}: если взять «${s.alt.label?.toLowerCase()}», будет на ${Math.round(s.save)} ккал меньше.` });
    } else tips.push({ text: `Больше плана на ${Math.round(over)} ккал. Можно убрать одну позицию или взять что-то полегче.` });
  }

  // 2. Сладкий напиток → лёгкая замена
  const sweet = lines.filter((l) => isDrink(l.item) && l.kcal > 120);
  if (sweet.length) {
    const light = options(venue, (i) => isDrink(i) && !inTray.has(i.id)).filter((o) => o.kcal <= 20).slice(0, 2);
    if (light.length) tips.push({ text: `${sweet[0].item.name}: ${Math.round(sweet[0].kcal)} ккал. Напиток без сахара почти не добавит калорий:`, add: light.map((o) => lineOf(o.item, o.v)) });
  }

  // 3. Нет овощей к основному — предложить лёгкий салат или овощи
  if (!drinksOnly && has(['sandwich', 'main', 'meal']) && !has(['veg', 'salad']) && meal !== 'breakfast') {
    const veg = options(venue, (i) => (i.role === 'veg' || i.role === 'salad') && !inTray.has(i.id)).slice(0, 2);
    if (veg.length) tips.push({ text: 'А может ещё салат? С овощами сытнее почти без лишних калорий:', add: veg.map((o) => lineOf(o.item, o.v)) });
  }

  // Гарнир «раз есть запас калорий» не предлагаем: без явной просьбы никаких дополнений и увеличений порции.

  // 1.21.0: «Больше белка» убрано: не предлагаем добавить еду ради числа на приём (решение по разбору)

  // 6. Соус: калории известны только как оценка
  if (lines.some((l) => isSauce(l.item))) tips.push({ text: 'Калорийность соусов оценочная: по данным на 100 г, вес порции не подтверждён.' });
  if (t.unknown.length) tips.push({ text: `Для «${t.unknown.map((l) => l.item.name).join('», «')}» КБЖУ нет. В сумму не вошло, записать не получится.` });
  // Одна полезная подсказка за раз: первая по важности (перебор → напиток → овощи); справочные пометки (соус, нет КБЖУ) остаются.
  // «Убрать» и «добавить» одновременно не советуем.
  const isInfo = (x: Tip) => !x.add && !/^Больше плана/.test(x.text);
  const action = tips.find((x) => !isInfo(x));
  return [...(action ? [action] : []), ...tips.filter(isInfo)];
}

/** Можно ли предложить позицию меню этому человеку: каждый вариант связан с карточкой и проходит safety(). */
export function itemAllowed(ctx: Ctx, item: ChainItem): boolean {
  const idx = productIndex(ctx.products);
  return item.variants.every((v) => { const p = v.productId ? idx.get(v.productId) : undefined; return !!p && safety(p, ctx.profile, ctx.prefs).ok; });
}

/** Готовые подборки внутри заведения через общий движок (те же ограничения, аллергии, предпочтения). */
export function suggestOrders(ctx: Ctx, venue: ChainVenue, meal: MealType, seed = 0): { orders: { lines: Line[]; variant: EngineVariant }[]; note: string | null } {
  const templates = venue.id === 'vkusnoitochka'
    ? (meal === 'breakfast' ? [['breakfast'], ['breakfast', 'fruit'], ['sandwich']] : meal === 'snack' ? [['dessert'], ['fruit'], ['veg'], ['side']] : [['sandwich', 'veg'], ['sandwich', 'salad'], ['sandwich', 'side'], ['main', 'veg'], ['main', 'side'], ['salad', 'main'], ['sandwich']])
    : undefined;
  const r = generateVariants(ctx, { situation: meal, meal, onlyStores: [chainStore(venue)], seed, templates: templates as Role[][] | undefined });
  const byProduct = new Map<string, Line>();
  for (const item of venue.items) item.variants.forEach((v, i) => { if (v.productId) byProduct.set(v.productId, { itemId: item.id, v: i }); });
  const orders = r.variants.map((variant) => ({ variant, lines: variant.items.map((i) => byProduct.get(i.productId)).filter(Boolean) as Line[] }));
  return { orders: orders.filter((o) => o.lines.length === o.variant.items.length), note: r.note };
}

export function mealTarget(ctx: Ctx, meal: MealType) {
  const b = dayBudget(ctx.profile, ctx.diary, ctx.today, ctx.hour);
  return mealBudget(ctx.profile, b, meal);
}

export const productFor = (products: Product[], v: ChainVariant) => (v.productId ? productIndex(products).get(v.productId) : undefined);

/** Аллергены блюда заведения: состав неизвестен, поэтому только по названию — и никогда не «безопасно». */
export function venueAllergyNote(name: string, group: string, allergies: string[]): string | null {
  if (!allergies.length) return null;
  const v = allergyVerdict({ name, category: group, allergens: [], allergensKnown: false } as unknown as Product, allergies);
  if (v.verdict === 'contains' || v.verdict === 'likely') return `Судя по названию, вероятно содержит: ${v.hits.join(', ')}. Не подходит при твоей аллергии.`;
  return `Состав блюда неизвестен: при аллергии (${allergies.join(', ')}) безопасность не гарантирована. Уточни у персонала.`;
}
