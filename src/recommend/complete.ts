// Дополнение блюд и замены: «Нет в магазине», «Хочу другое», «А с чем сочетать?», блюда из корзины.
// Всё через общий движок (generateCombos/scoreCombo): те же ограничения, аллергии, совместимость и порции.
import { appDateOf } from '../domain/dates';
import type { AppData, Availability, ComboItem, MealType, Product, Role } from '../domain/types';
import { nutrientsFor, sumNutrients } from '../domain/nutrition';
import { dayBudget, mealBudget } from '../domain/day';
import { recentProductIds } from '../domain/day';
import { compositionOf, courseOf, flavorOf, isFullMeal, servingOptions } from './courses';
import { foodProfile } from '../domain/foodGroups';
import { balanceFor, fridgeMap, generateCombos, simpleFresh, productIndex, safety, scoreCombo, situationMeal, type Combo, type Ctx } from './engine';
const isDrink = (p: Product) => p.role === 'drink';

// ---------- временная недоступность (на визит) ----------

/** Сколько живёт отметка «нет в наличии», если визит явно не закончили: 4 часа. */
export const AVAILABILITY_TTL_MS = 4 * 3600_000;

/** Действующие отметки «нет в магазине / в наличии». Истёкшие и вчерашние не действуют. */
export function activeAvailability(a: Availability | undefined, now = new Date()): Availability | undefined {
  if (!a || !a.ids.length) return undefined;
  const since = Date.parse(a.since);
  if (!Number.isFinite(since) || now.getTime() - since > AVAILABILITY_TTL_MS) return undefined;
  if (appDateOf(new Date(since)) !== appDateOf(now)) return undefined; // новый день — новый визит
  return a;
}

/** Отметить «нет в наличии». Другой магазин или заведение = новый визит: прежние отметки сбрасываются. */
export function markUnavailable(d: AppData, scope: string, productId: string, now = new Date()): AppData {
  const cur = activeAvailability(d.availability, now);
  const base = cur && cur.scope === scope ? cur : { scope, since: now.toISOString(), ids: [] };
  if (base.ids.includes(productId)) return d;
  // Повторное «нет» в другом визите — копится; в том же визите — не считается дважды
  const h = d.missingHistory?.[productId];
  const n = h && h.visit === base.since ? h.n : (h?.n ?? 0) + 1;
  return { ...d, availability: { ...base, ids: [...base.ids, productId] }, missingHistory: { ...d.missingHistory, [productId]: { n, last: now.toISOString().slice(0, 10), visit: base.since } } };
}

/**
 * Мягкий минус к покупке продукта, которого не было в нескольких разных визитах. Не «не люблю» и не «снят с продажи»:
 * первый раз — ничего (на это есть отметка на визит), дальше по 3 балла за раз, не больше 9, и вдвое меньше каждые 14 дней.
 */
export function missingPenalties(d: AppData, today: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const [id, h] of Object.entries(d.missingHistory ?? {})) {
    if (h.n < 2) continue;
    const days = Math.max(0, (Date.parse(today) - Date.parse(h.last)) / 864e5);
    const w = Math.min(9, 3 * (h.n - 1)) * Math.pow(0.5, days / 14);
    if (w >= 0.5) m.set(id, Math.round(w * 10) / 10);
  }
  return m;
}

/** Явно начать новый визит (или сменить магазин): временные отметки сбрасываются. Вкусы не трогаются. */
export function newVisit(d: AppData): AppData {
  return d.availability ? { ...d, availability: undefined } : d;
}

/** Набор временно недоступного для контекста подбора. */
export function unavailableSet(d: AppData, now = new Date()): Set<string> {
  return new Set(activeAvailability(d.availability, now)?.ids ?? []);
}

// ---------- замена одного продукта ----------

export interface ReplaceResult { items: ComboItem[]; combo: Combo | null; replaced: boolean; note?: string }

/**
 * Заменить один продукт варианта, остальное не трогать (ни продукты, ни граммы).
 * Подбирается продукт той же кулинарной роли, совместимый с остальным, безопасный и не исключённый.
 */
export function replaceComponent(ctx: Ctx, items: ComboItem[], index: number, meal: MealType, exclude: Set<string> = new Set()): ReplaceResult {
  const idx = productIndex(ctx.products);
  const target = idx.get(items[index]?.productId ?? '');
  if (!target) return { items, combo: null, replaced: false };
  const keep = items.filter((_, k) => k !== index);
  const keepIds = new Set(keep.map((i) => i.productId));
  const ex = new Set([...exclude, target.id, ...(ctx.unavailable ?? [])]);
  const roles = items.map((i) => idx.get(i.productId)!.role);
  const combos = generateCombos(ctx, { situation: meal, meal, templates: [roles], mustInclude: [...keepIds], locked: keep, excludeProducts: ex, limit: 400 })
    // Остальное остаётся ровно как было, включая порции
    .filter((c) => keep.every((k) => c.items.some((i) => i.productId === k.productId && i.grams === k.grams)));
  const best = combos[0];
  if (best) {
    const add = best.items.find((i) => !keepIds.has(i.productId))!;
    const next = items.map((x, k) => (k === index ? add : x));
    return { items: next, combo: rescore(ctx, next, meal), replaced: true };
  }
  // Замены нет: просто убираем продукт, остальное остаётся
  const combo = keep.length ? rescore(ctx, keep, meal) : null;
  return { items: keep, combo, replaced: false, note: `Подходящей замены для «${target.name.split(',')[0]}» не нашла, убрала его из варианта.` };
}

/** Пересчитать вариант после ручной правки (замена, порция, «убрать»): КБЖУ, причины, предупреждения. */
export function rescore(ctx: Ctx, items: ComboItem[], meal: MealType): Combo | null {
  const b = dayBudget(ctx.profile, ctx.diary, ctx.today, ctx.hour);
  const mb = mealBudget(ctx.profile, b, meal);
  return scoreCombo(items, { ctx, meal, situation: meal, kcalTarget: mb.kcal, proteinTarget: mb.protein, recent: recentProductIds(ctx.diary, ctx.today, 5), fridgeIds: fridgeMap(ctx.fridge, ctx.today), userEdited: true, balance: balanceFor(ctx) });
}

/** Варианты порции для «Изменить порцию»: обычная порция, половина, вся упаковка. */
export function portionChoices(p: Product): number[] {
  const w = p.packageWeight;
  return [...new Set([...servingOptions(p), Math.round(w / 2), w].filter((g) => g > 0 && g <= w))].sort((a, b) => a - b);
}

// ---------- «А с чем сочетать?» ----------

export interface CompleteOptions {
  meal?: MealType;
  /** Намерение: только напиток или только записать — ничего не добавляем */
  intent?: 'meal' | 'beverage' | 'logging';
  exclude?: Set<string>;
  seed?: number;
  excludeKeys?: Set<string>;
  /** Сильный голод: «почти хватает» не считается достаточным */
  hungry?: boolean;
}
export interface CompleteResult {
  /** Лучшие сочетания (первое — лучшее); пусто, если добавлять нечего */
  combos: Combo[];
  /** Выбранное уже достаточно: ничего не добавляю */
  sufficient: boolean;
  /** Что пришлось убрать из выбранного (небезопасно при ограничениях) */
  dropped: string[];
  note: string | null;
}

/** Достаточно ли выбранного как приёма пищи: калорий хватает и это полноценный приём (для обеда — есть основное). */
export function selectionSufficient(ctx: Ctx, items: ComboItem[], meal: MealType, hungry = false): boolean {
  const idx = productIndex(ctx.products);
  const ps = items.map((i) => idx.get(i.productId)!).filter(Boolean);
  if (!ps.length) return false;
  const kcal = sumNutrients(items.map((i) => nutrientsFor(idx.get(i.productId)!, i.grams))).kcal;
  const mb = mealBudget(ctx.profile, dayBudget(ctx.profile, ctx.diary, ctx.today, ctx.hour), meal);
  if (!isFullMeal(ps, meal)) return false;
  if (kcal >= mb.kcal * 0.8) return true;
  // При сильном голоде «почти хватает» не считается: нужен полный ориентир
  if (hungry) return false;
  // Одно самостоятельное блюдо (белок с гарниром) — уже полноценный приём, даже если калорий меньше ориентира,
  // но только если белка в нём хотя бы 60% от ориентира на приём: иначе за неделю набегает недобор белка
  const protein = sumNutrients(items.map((i) => nutrientsFor(idx.get(i.productId)!, i.grams))).protein;
  const comps = ps.map(compositionOf);
  return comps.some((c) => c.standalone && c.protein && c.starch) && kcal >= mb.kcal * 0.55 && protein >= mb.protein * 0.6;
}

/**
 * Дополнить выбранное до приёма пищи. Выбранное сохраняется (кроме небезопасного), порции — те, что выбрал человек.
 * Добавляется только то, что делает приём полноценным по кулинарному шаблону (гарнир к мясу и т. п.), не «добор калорий».
 * Сначала — то, что есть дома (движок даёт за это баллы), потом — покупки.
 */
export function completeMeal(ctx: Ctx, locked: ComboItem[], opts: CompleteOptions = {}): CompleteResult {
  const idx = productIndex(ctx.products);
  const dropped: string[] = [];
  const safe = locked.filter((i) => {
    const p = idx.get(i.productId);
    if (!p) return false;
    if (!safety(p, ctx.profile, ctx.prefs).ok && !ctx.prefs.disliked.includes(p.id)) { dropped.push(p.name); return false; }
    return true;
  });
  const ps = safe.map((i) => idx.get(i.productId)!);
  const meal = opts.meal ?? (ps.some((p) => p.role === 'breakfast') ? 'breakfast' : ps.every((p) => ['dessert', 'treat', 'snack'].includes(p.role)) ? 'snack' : situationMeal('surprise', ctx.hour));
  const none = (note: string | null, sufficient = false): CompleteResult => ({ combos: [], sufficient, dropped, note });
  if (!safe.length) return none(dropped.length ? 'Выбранное не подходит под твои ограничения, поэтому сочетание не составляю.' : null);
  if (opts.intent === 'logging') return none(null, true);
  if (opts.intent === 'beverage' || ps.every((p) => isDrink(p))) return none('Это напиток: еду к нему сама не добавляю.', true);
  // Человек сам выбрал напиток и выпечку или десерт (кофе с круассаном): это законченный выбор, ничего не добавляем
  const pastryLike = (p: Product) => ['Выпечка', 'Десерты'].includes(p.category) || ['dessert', 'treat'].includes(p.role);
  if (ps.some((p) => isDrink(p)) && ps.some((p) => !isDrink(p)) && ps.every((p) => isDrink(p) || pastryLike(p))) return none('Напиток с выпечкой: так и оставим, добавлять ничего не нужно.', true);
  // Только мясо или рыба без гарнира (курица су-вид, язык, котлеты, яйца): к ним всегда предлагаем овощи (Арина, 1.19.3)
  // (грибы или пара листьев в блюде не считаются гарниром: язык с лисичками — тоже «только мясо»)
  const proteinOnly = ps.every((p) => { const f = foodProfile(p); return f.protein.length > 0 && f.starch == null && !f.plants.some((g) => g === 'wholegrain' || g === 'legume') && f.produceShare <= 0.2 && flavorOf(p) !== 'sweet' && !['dessert', 'drink', 'treat', 'dairy'].includes(p.role); });
  const enough = selectionSufficient(ctx, safe, meal, opts.hungry);
  if (enough && !proteinOnly) return none('Этого достаточно для приёма пищи, добавлять ничего не нужно.', true);
  const mains = ps.filter((p) => courseOf(p) === 'main');
  if (mains.length > 1) return none('Здесь несколько основных блюд: это на разные приёмы пищи. Удобнее разложить их в корзине через «Собрать трапезу».');

  const roles = ps.map((p) => p.role);
  const templates = completionTemplates(roles, meal);
  if (!templates.length) return none('Не знаю, чем это разумно дополнить. Можно записать как есть.');
  const ex = new Set([...(opts.exclude ?? []), ...(ctx.unavailable ?? [])]);
  // Всё, что составлено только из выбранного и того, что уже есть дома, не должно выпасть из-за лимита по оценке
  const all = generateCombos(ctx, { situation: meal, meal, templates, mustInclude: safe.map((i) => i.productId), locked: safe, excludeProducts: ex, excludeKeys: opts.excludeKeys, seed: opts.seed, limit: 5000 });
  const homeIds = fridgeMap(ctx.fridge, ctx.today);
  const homeOnly = all.filter((c) => c.items.every((i) => safe.some((k) => k.productId === i.productId) || homeIds.has(i.productId)));
  const combos = [...all.slice(0, 300), ...homeOnly.filter((c) => !all.slice(0, 300).includes(c))]
    .filter((c) => safe.every((k) => c.items.some((i) => i.productId === k.productId && i.grams === k.grams)) && c.items.length > safe.length);
  // Калорий уже хватает: только овощи (свежие или овощной салат), без гарнира и лишней еды
  if (enough) {
    const vegOnly = combos.filter((c) => c.items.every((i) => safe.some((k) => k.productId === i.productId) || idx.get(i.productId)?.role === 'veg'));
    combos.splice(0, combos.length, ...vegOnly);
    if (!combos.length) return none('Этого достаточно для приёма пищи, добавлять ничего не нужно.', true);
  }
  if (!combos.length) return none('Подходящего дополнения не нашла с учётом ограничений и того, что есть.');
  // Сначала то, что уже есть дома: меньше докупать — лучше, при равенстве решает оценка движка
  const lockedIds = new Set(safe.map((i) => i.productId));
  const toBuy = (c: Combo) => c.toBuy.filter((id) => !lockedIds.has(id)).length;
  combos.sort((a, b) => toBuy(a) - toBuy(b) || b.score - a.score);
  // Только мясо или рыба без гарнира (курица су-вид, язык, котлеты, яйца): к ним — овощи, и разные.
  // Первые варианты по очереди: простые свежие овощи штуками, готовый салат, тёплые овощи или гарнир с крупой.
  // Какой вид первым — меняется по дням и по блюду, чтобы не было одного и того же огурца каждый раз.
  if (proteinOnly) {
    const kindOf = (c: Combo): 'fresh' | 'salad' | 'side' | null => {
      const add = c.items.filter((i) => !lockedIds.has(i.productId)).map((i) => idx.get(i.productId)!);
      if (!add.length || !add.every((p) => foodProfile(p).plants.length > 0)) return null;
      if (add.every((p) => simpleFresh(p) && p.role === 'veg')) return 'fresh';
      if (add.some((p) => p.role === 'fruit')) return null; // к мясу и яйцам — овощи, не банан
      if (add.some((p) => p.role === 'salad')) return null; // салат с курицей или тунцом к мясу — это белок к белку, не овощи
      if (add.some((p) => p.category === 'Салаты')) return 'salad';
      return 'side';
    };
    const kinds: ('fresh' | 'salad' | 'side')[] = ['fresh', 'salad', 'side'];
    const shift = [...`${ctx.today}:${[...lockedIds].sort().join()}`].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % 3;
    const order = [...kinds.slice(shift), ...kinds.slice(0, shift)];
    const head: Combo[] = [];
    const minBuy = toBuy(combos[0]); // то, что уже есть дома, по-прежнему первым
    for (const k of order) { const c = combos.find((x) => kindOf(x) === k && toBuy(x) <= minBuy && !head.includes(x)); if (c) head.push(c); }
    if (head.length) combos.splice(0, combos.length, ...head, ...combos.filter((c) => !head.includes(c)));
  }
  return { combos, sufficient: enough, dropped, note: enough ? 'Этого хватит. Если хочется, к нему хорошо подойдут овощи.' : null };
}

/** Кулинарные шаблоны, которые содержат выбранные роли и добавляют хотя бы одну позицию. */
function completionTemplates(roles: Role[], meal: MealType): Role[][] {
  const base: Record<MealType, Role[][]> = {
    breakfast: [['breakfast', 'fruit'], ['breakfast', 'veg'], ['dairy', 'fruit'], ['main', 'veg'], ['sandwich', 'veg'], ['dessert', 'drink'], ['snack', 'drink']],
    lunch: [['main', 'side'], ['main', 'veg'], ['main', 'side', 'veg'], ['meal', 'veg'], ['soup', 'salad'], ['soup', 'veg'], ['soup', 'main'], ['salad', 'main'], ['sandwich', 'veg'], ['side', 'main'], ['veg', 'main']],
    dinner: [['main', 'side'], ['main', 'veg'], ['main', 'side', 'veg'], ['meal', 'veg'], ['soup', 'main'], ['soup', 'veg'], ['salad', 'main']],
    // Выпечка и пирожное по выбору человека: к ним — напиток (кофе, чай), а не ещё еда
    snack: [['snack', 'veg'], ['main', 'veg'], ['dairy', 'fruit'], ['snack', 'fruit'], ['dessert', 'drink'], ['snack', 'drink']],
  };
  const out: Role[][] = [];
  for (const t of base[meal]) {
    const rest = [...t];
    let ok = true;
    for (const r of roles) { const k = rest.indexOf(r); if (k < 0) { ok = false; break; } rest.splice(k, 1); }
    if (ok && rest.length) out.push([...roles, ...rest]);
  }
  // Короткие дополнения сначала: одна добавка лучше двух
  return out.sort((a, b) => a.length - b.length).filter((t, k, arr) => arr.findIndex((x) => x.join() === t.join()) === k);
}

// ---------- блюда из корзины ----------

export interface PlannedFromCart {
  meal: MealType;
  /** Продукты: из корзины (selected), из дома (home) или докупить (buy) */
  items: (ComboItem & { from: 'selected' | 'home' | 'buy' })[];
  kcal: number;
  protein: number;
}
export interface CartMealsResult { meals: PlannedFromCart[]; leftover: string[]; buy: ComboItem[]; note: string | null }

/**
 * Разложить выбранное в корзине (плюс подтверждённое дома) на несколько приёмов пищи, не впихивая всё в один.
 * Каждое основное — свой приём; гарнир и овощи берутся из выбранного, потом из дома, и только потом докупаются.
 * Ничего не записывает и не меняет запасы: это предложение.
 */
export function mealsFromCart(ctx: Ctx, selected: ComboItem[]): CartMealsResult {
  const idx = productIndex(ctx.products);
  const home = fridgeMap(ctx.fridge, ctx.today);
  const pool = selected.map((i) => ({ ...i, p: idx.get(i.productId)! })).filter((x) => x.p && safety(x.p, ctx.profile, ctx.prefs).ok);
  const used = new Set<string>();
  const meals: PlannedFromCart[] = [];
  const slots: MealType[] = ['lunch', 'dinner', 'lunch', 'dinner', 'lunch', 'dinner'];
  const anchors = pool.filter((x) => ['main', 'meal', 'soup'].includes(x.p.role));
  const fromOf = (id: string): 'selected' | 'home' | 'buy' => (pool.some((x) => x.productId === id) ? 'selected' : home.has(id) ? 'home' : 'buy');
  const portionOf = (x: { p: Product; grams: number }) => Math.min(x.grams, servingOptions(x.p)[0] ?? x.grams);
  anchors.forEach((a, k) => {
    const meal = slots[k % slots.length];
    const anchor = { productId: a.productId, grams: portionOf(a) };
    // Сначала дополняем тем, что выбрано в корзине или есть дома; докупка — только если без неё приём неполный
    const tryWith = (only: Set<string> | null) => {
      const r = completeMeal({ ...ctx, products: only ? ctx.products.filter((p) => only.has(p.id) || p.id === a.productId) : ctx.products }, [anchor], { meal, exclude: used });
      return r;
    };
    const own = new Set([...pool.map((x) => x.productId), ...home.keys()]);
    let r = tryWith(own);
    if (!r.sufficient && !r.combos.length) r = tryWith(null);
    const items = r.sufficient || !r.combos.length ? [anchor] : r.combos[0].items;
    items.forEach((i) => { if (i.productId !== a.productId) used.add(i.productId); });
    used.add(a.productId);
    const n = sumNutrients(items.map((i) => nutrientsFor(idx.get(i.productId)!, i.grams)));
    meals.push({ meal, items: items.map((i) => ({ ...i, from: i.productId === a.productId ? 'selected' : fromOf(i.productId) })), kcal: n.kcal, protein: n.protein });
  });
  // Остальное выбранное (завтраки, молочное, фрукты) — к завтраку или перекусу, по одному приёму на позицию
  for (const x of pool) {
    if (used.has(x.productId)) continue;
    if (['breakfast', 'dairy', 'fruit', 'snack', 'dessert'].includes(x.p.role)) {
      const meal: MealType = x.p.role === 'breakfast' ? 'breakfast' : 'snack';
      const it = { productId: x.productId, grams: portionOf(x) };
      const n = nutrientsFor(x.p, it.grams);
      meals.push({ meal, items: [{ ...it, from: 'selected' }], kcal: n.kcal, protein: n.protein });
      used.add(x.productId);
    }
  }
  const leftover = pool.filter((x) => !used.has(x.productId)).map((x) => x.p.name);
  const buy = meals.flatMap((m) => m.items.filter((i) => i.from === 'buy').map(({ productId, grams }) => ({ productId, grams })));
  const unsafe = selected.length - pool.length;
  return {
    meals, leftover, buy,
    note: !anchors.length ? 'В корзине нет основного блюда: могу разложить только перекусы и завтраки.' : unsafe ? 'Часть выбранного не подходит под твои ограничения и в блюда не вошла.' : null,
  };
}
