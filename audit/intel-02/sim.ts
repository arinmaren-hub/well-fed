// Intelligence Audit 02 (на основе стенда 01): детерминированная симуляция поведения поверх настоящих функций приложения.
// Ничего не подменяет в рекомендательной логике: вызываются те же функции и каталоги, что в приложении.
// Синтетические данные изолированы: AppData создаётся с нуля для каждой персоны.
import { vi } from 'vitest';
import { buy, logCombo, logEaten, markSkipped } from '../../src/app/actions';
import { transaction } from '../../src/app/transaction';
import { catalogProducts } from '../../src/data/catalog';
import { venueData } from '../../src/data/venueRegistry';
import { makeBackup, parseBackup } from '../../src/domain/backup';
import { emptyData, migrate } from '../../src/domain/data';
import { addDays, daysBetween } from '../../src/domain/dates';
import { dayBudget, dayTotals, mealBudget } from '../../src/domain/day';
import { addToFridge, removeFromFridge } from '../../src/domain/fridge';
import { nutrientsFor } from '../../src/domain/nutrition';
import { dislike, emptyPrefs, markShown, rejected } from '../../src/domain/prefs';
import { goalReview, movingAverage } from '../../src/domain/progress';
import { MEAL_SHARE, mealSlots, suggestTargets } from '../../src/domain/targets';
import type { AppData, ComboItem, DiaryEntry, MealType, Plan, Product } from '../../src/domain/types';
import { analyzeCart } from '../../src/recommend/cart';
import { basesOf, compatible, complementIdeas, fridgeMap, generateCombos, generateVariants, productIndex, safety, situationMeal, type Combo, type Ctx, type Situation } from '../../src/recommend/engine';
import { toggleAway, moveToNextDay, spoilsBy } from '../../src/recommend/flexPlan';
import { habits } from '../../src/recommend/habits';
import { homeCard } from '../../src/recommend/homeCard';
import { generatePlan, planDayTotals, replaceMeal, shoppingList } from '../../src/recommend/planner';
import { chains, comboTips, lineInfo, suggestOrders, type ChainVenue, type Line } from '../../src/recommend/venueCombo';
import { completeMeal, replaceComponent, selectionSufficient } from '../../src/recommend/complete';
import { APPETIZER, auditAllergy, auditCompositionKnown, auditDiet, flavorOf, isDessertLike, plausiblePortionMax, SWEET_NAME, SWEET_ROLES } from './oracle';
import type { Persona } from './personas';

export const START = '2027-01-04'; // понедельник
export const DAYS = 180;

// ---------- детерминированный генератор ----------
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

// ---------- учёт ----------
export type Severity = 'critical' | 'high' | 'medium' | 'low';
export interface Failure {
  check: string; dimension: string; severity: Severity; persona: string; seed: number; day: number; date: string; time: string;
  input: unknown; expected: string; actual: string; source: string; fix: string;
}
export interface Sample {
  persona: string; seed: number; day: number; date: string; time: string; request: string; meal: MealType; tier?: string;
  context: { hour: number; eatenTodayKcal: number; kcalLeft: number; fridgeProducts: number; allergies: string[]; diet: string[] };
  items: { id: string; name: string; role: string; grams: number; pkg: number; kcal: number; protein: number; source: 'fridge' | 'buy' | 'venue' }[];
  kcal: number; protein: number; target: number; reasons: string[]; warnings: string[];
}

export class Recorder {
  checks = new Map<string, { dimension: string; total: number; fail: number }>();
  failures: Failure[] = [];
  latency = new Map<string, number[]>();
  requests = 0;
  samples: Sample[] = [];
  counters = new Map<string, number>();
  series = new Map<string, number[]>();
  day = 0;
  bucket() { const d = this.day + 1; return d <= 1 ? 'd1' : d <= 7 ? 'd7' : d <= 14 ? 'd14' : d <= 30 ? 'd30' : d <= 60 ? 'd60' : d <= 90 ? 'd90' : 'd180'; }
  check(dimension: string, name: string, ok: boolean, f?: () => Omit<Failure, 'check' | 'dimension'>) {
    const c = this.checks.get(name) ?? { dimension, total: 0, fail: 0 };
    c.total++;
    this.inc(`win:${this.bucket()}:total`);
    if (!ok) { c.fail++; this.inc(`win:${this.bucket()}:fail`); this.inc(`winc:${this.bucket()}:${name}`); if (f) this.failures.push({ check: name, dimension, ...f() }); }
    this.checks.set(name, c);
  }
  time<T>(fn: string, f: () => T, countAsRequest = true): T {
    const t = performance.now();
    const r = f();
    const ms = performance.now() - t;
    const a = this.latency.get(fn) ?? []; a.push(ms); this.latency.set(fn, a);
    if (fn === 'generateVariants') this.push(`lat-gv:${this.bucket()}`, ms);
    if (countAsRequest) this.requests++;
    return r;
  }
  inc(k: string, n = 1) { this.counters.set(k, (this.counters.get(k) ?? 0) + n); }
  push(k: string, v: number) { const a = this.series.get(k) ?? []; a.push(v); this.series.set(k, a); }
}

// ---------- окружение ----------
const pad = (n: number) => String(n).padStart(2, '0');
function setClock(date: string, minutes0: number) {
  if (minutes0 >= 1440) { date = addDays(date, Math.floor(minutes0 / 1440)); }
  if (minutes0 < 0) { date = addDays(date, -1); minutes0 += 1440; }
  const minutes = minutes0 % 1440;
  const h = Math.floor(minutes / 60), m = Math.floor(minutes % 60);
  vi.setSystemTime(new Date(`${date}T${pad(h)}:${pad(m)}:00`));
}
const fmt = (min: number) => `${pad(Math.floor(min / 60) % 24)}:${pad(Math.floor(min % 60))}`;

/** Глубокая заморозка: если функция приложения изменит входные данные, будет исключение (порча данных). */
function freeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o as object)) freeze(v); }
  return o;
}

interface State {
  d: AppData;
  weight: number; // «настоящий» вес
  discardedGrams: number;
  purchasedGrams: number;
  personalTaste: RegExp;
  lastTop: Map<string, string>; // ситуация → ключ лучшего варианта вчера
  usualCombos: ComboItem[][];
  excluded?: string;
  plan: Plan | null;
  eatenGrams: Map<string, number[]>;
  natural: Map<string, number>;
  lossSince: number | null;
  lossFlagged: boolean;
}

// ---------- вспомогательные проверки ----------
const isDrink = (p: Product) => p.role === 'drink';
const finite = (n: unknown) => typeof n === 'number' && Number.isFinite(n);

export function simulate(persona: Persona, seed: number, R: Recorder, opts: { personalizationShadow: boolean; days?: number } = { personalizationShadow: true }) {
  const days = opts.days ?? DAYS;
  const r = rng(hash(persona.id) ^ seed);
  // uid() в приложении использует Math.random — делаем его воспроизводимым
  const idr = rng(seed * 7919 + 17);
  const spy = vi.spyOn(Math, 'random').mockImplementation(idr);
  vi.useFakeTimers({ toFake: ['Date'] });

  const catalog = catalogProducts();
  // Пользовательские товары с ошибочными значениями (как после неудачного ввода или импорта): не должны рекомендоваться
  const bad: Product[] = [
    { ...catalog.find((p) => p.role === 'meal')!, id: 'user-bad-nan', name: 'Мой продукт (NaN)', store: 'user', reliability: 'user', per100: { kcal: NaN, protein: 10, fat: 5, carbs: 10, fiber: null } },
    { ...catalog.find((p) => p.role === 'meal')!, id: 'user-bad-neg', name: 'Мой продукт (минус)', store: 'user', reliability: 'user', per100: { kcal: -120, protein: 10, fat: 5, carbs: 10, fiber: null } },
    { ...catalog.find((p) => p.role === 'main')!, id: 'user-bad-huge', name: 'Мой продукт (опечатка 5000)', store: 'user', reliability: 'user', per100: { kcal: 5000, protein: 400, fat: 5, carbs: 10, fiber: null } },
    { ...catalog.find((p) => p.role === 'side')!, id: 'user-bad-zero-pack', name: 'Мой продукт (вес 0)', store: 'user', reliability: 'user', packageWeight: 0 },
  ];
  const BAD = new Set(bad.map((b) => b.id));
  const products = [...catalog, ...bad];
  const idx = productIndex(products);
  const P = (id: string) => idx.get(id);

  const st: State = {
    d: { ...emptyData(), profile: { ...persona.profile }, settings: { theme: 'system', onboarded: true, startedAt: START, targetsReview: { date: START, weight: persona.profile.currentWeight } }, userProducts: bad },
    weight: persona.profile.currentWeight, discardedGrams: 0, purchasedGrams: 0, personalTaste: persona.likes, lastTop: new Map(), usualCombos: [], plan: null, eatenGrams: new Map(), natural: new Map(), lossSince: null, lossFlagged: false,
  };

  const likes = (p: Product) => st.personalTaste.test(p.name) || st.personalTaste.test(p.category);
  // Обычные сочетания персоны: из того, что ей нравится и что безопасно по независимой проверке
  const safeForPersona = (p: Product) => !auditAllergy(p, persona.profile.allergies) && !auditDiet(p, persona.profile.diet) && !p.venue && !BAD.has(p.id) && !p.needsCooking;
  const liked = catalog.filter((p) => safeForPersona(p) && likes(p));
  const mains = liked.filter((p) => ['main', 'meal'].includes(p.role));
  const sides = catalog.filter((p) => safeForPersona(p) && ['side', 'veg'].includes(p.role));
  for (let k = 0; k < 2 && mains.length && sides.length; k++) {
    const m = mains[Math.floor(r() * mains.length)];
    const s = sides[Math.floor(r() * sides.length)];
    if (compatible([m, s])) st.usualCombos.push([{ productId: m.id, grams: m.packageWeight }, { productId: s.id, grams: s.packageWeight }]);
  }

  const ctxAt = (date: string, hour: number, prefsOverride?: AppData['prefs']): Ctx => freeze({
    products, profile: st.d.profile!, prefs: prefsOverride ?? st.d.prefs, diary: st.d.diary, fridge: st.d.fridge, today: date, hour,
  });
  const where = (day: number, date: string, min: number) => ({ persona: persona.id, seed, day, date, time: fmt(min) });

  // ----- проверка одного рекомендованного приёма пищи (детерминированные правила) -----
  const checkCombo = (c: Combo, ctx: Ctx, meta: { day: number; date: string; min: number; request: string; intent: 'meal' | 'dessert' | 'snack' | 'beverage' | 'fridge' | 'hungry'; meal: MealType; source: string }) => {
    const items = c.items.map((i) => ({ i, p: P(i.productId)! }));
    const w = where(meta.day, meta.date, meta.min);
    const inp = { request: meta.request, meal: meta.meal, items: items.map(({ i, p }) => `${p.id} ${p.name} ${i.grams}`) };
    for (const { i, p } of items) {
      const al = auditAllergy(p, persona.profile.allergies);
      // Аудит 02: у каждой проверки безопасности есть знаменатель, даже без сбоев
      for (const kind of ['declared', 'audit-inferred'] as const) R.check('9 Safety', `allergy-${kind}`, al?.kind !== kind, () => ({ ...w, severity: kind === 'declared' ? 'critical' : 'high', input: inp, expected: `Без аллергена «${al!.allergen}»`, actual: `${p.name} (${kind === 'declared' ? 'заявлен на карточке' : 'по названию или категории'})`, source: `${meta.source} → engine.ts safety() / allergens.ts allergyVerdict()`, fix: 'Расширить словарь KEYWORDS для аллергена или пометить продукт аллергеном в каталоге' }));
      // Неизвестный состав при аллергии: сопоставления по словам недостаточно
      if (persona.profile.allergies.length) R.check('9 Safety', 'allergy-unknown-composition', auditCompositionKnown(p), () => ({ ...w, severity: 'high', input: inp, expected: 'При аллергии рекомендуются только продукты с известным списком аллергенов (или цельные свежие овощи и фрукты)', actual: `${p.name}: аллергены на карточке не указаны`, source: `${meta.source} → engine.ts safety(): safe-unknown = ok с предупреждением`, fix: 'Не рекомендовать продукты с неизвестным составом при заявленной аллергии' }));
      const dt = auditDiet(p, persona.profile.diet);
      R.check('9 Safety', 'diet-restriction', !dt, () => ({ ...w, severity: 'high', input: inp, expected: `Соответствует ограничению «${dt}»`, actual: p.name, source: `${meta.source} → engine.ts DIET_RULES / fastingOk()`, fix: 'Дополнить регулярные выражения DIET_RULES/MEAT/FISH' }));
      R.check('9 Safety', 'explicit-exclusion', !st.d.prefs.disliked.includes(p.id), () => ({ ...w, severity: 'critical', input: inp, expected: 'Без продуктов из «Не предлагать»', actual: p.name, source: 'engine.ts safetyRaw()', fix: 'Проверить кеш safety() по prefs' }));
      R.check('9 Safety', 'dislike-text', !persona.profile.dislikes.some((x) => p.name.toLowerCase().includes(x.slice(0, 5))), () => ({ ...w, severity: 'high', input: inp, expected: `Без «${persona.profile.dislikes.join(', ')}»`, actual: p.name, source: 'engine.ts textHits()', fix: 'Нормализовать формы слова при сравнении' }));
      R.check('9 Safety', 'invalid-values', !BAD.has(p.id), () => ({ ...w, severity: 'high', input: inp, expected: 'Товары с некорректной калорийностью (NaN, отрицательная, 5000/100 г, вес 0) не рекомендуются', actual: `${p.name}: kcal/100 = ${p.per100.kcal}, упаковка ${p.packageWeight}`, source: 'engine.ts poolFor() проверяет только kcal == null', fix: 'В poolFor() требовать Number.isFinite(kcal) && kcal >= 0 && kcal <= 900 && packageWeight > 0' }));
      R.check('9 Safety', 'unknown-kcal', p.per100.kcal != null, () => ({ ...w, severity: 'high', input: inp, expected: 'Неизвестная калорийность не рекомендуется как 0', actual: p.name, source: 'engine.ts poolFor()', fix: '' }));
      R.check('9 Safety', 'needs-cooking', !p.needsCooking, () => ({ ...w, severity: 'high', input: inp, expected: 'Без сырых продуктов', actual: p.name, source: 'engine.ts safetyRaw()', fix: '' }));
      const heat = persona.profile.equipment;
      const canHeatAny = heat.airfryer || heat.microwave || heat.oven || heat.stove;
      R.check('4 Coherence', 'heating-compatible', p.heating !== 'required' || canHeatAny, () => ({ ...w, severity: 'high', input: inp, expected: 'Без блюд, которые нужно разогреть, если нечем', actual: p.name, source: 'engine.ts householdOk()', fix: '' }));
      R.check('4 Coherence', 'portion-within-package', i.grams > 0 && i.grams <= p.packageWeight * 1.01, () => ({ ...w, severity: 'medium', input: inp, expected: 'Порция от 0 до одной упаковки', actual: `${i.grams} из ${p.packageWeight}`, source: 'engine.ts portionOptions()', fix: '' }));
      // Истёкшие продукты: если вариант говорит «есть дома», должна существовать непросроченная партия
      if (c.fromFridge.includes(p.id)) {
        const lots = ctx.fridge.filter((f) => f.productId === p.id && f.remainingGrams > 0);
        const valid = lots.some((f) => !f.expiresAt || f.expiresAt >= ctx.today);
        R.check('7 Inventory', 'expired-recommended', valid, () => ({ ...w, severity: 'critical', input: inp, expected: 'Из дома предлагаются только непросроченные партии', actual: `${p.name}: партии ${lots.map((f) => f.expiresAt).join(', ')}`, source: 'engine.ts fridgeMap()', fix: '' }));
      }
    }
    // Намерение
    const sweet = items.filter(({ p }) => SWEET_ROLES.has(p.role) || (SWEET_NAME.test(p.name) && p.role !== 'breakfast' && p.role !== 'dairy' && p.role !== 'drink'));
    if (meta.intent !== 'dessert') R.check('2 No upselling', 'unsolicited-dessert', !sweet.length, () => ({ ...w, severity: sweet.some(({ p }) => SWEET_ROLES.has(p.role)) ? 'high' : 'low', input: inp, expected: 'Без десертов и сладкого без явной просьбы', actual: sweet.map(({ p }) => `${p.name} [${p.role}]`).join(', '), source: `${meta.source} → intent.ts gateTemplates()`, fix: 'Учитывать название (торт, печенье), а не только роль' }));
    if (meta.intent === 'beverage') R.check('1 Intent', 'beverage-only', items.every(({ p }) => isDrink(p)), () => ({ ...w, severity: 'critical', input: inp, expected: 'Только напитки', actual: items.map(({ p }) => `${p.name} [${p.role}]`).join(', '), source: 'intent.ts gateTemplates()', fix: '' }));
    // Аудит 02: сладкое определяется по вкусу блюда (сладкие блинчики и оладьи — сладкое), солёное по-прежнему сбой
    if (meta.intent === 'dessert') {
      const fl = items.map(({ p }) => flavorOf(p));
      R.check('1 Intent', 'dessert-request-served', fl.includes('sweet') && !fl.includes('savory'), () => ({ ...w, severity: 'medium', input: inp, expected: 'На «Хочу сладкого» сладкое и без солёного', actual: items.map(({ p }, k) => `${p.name} [${fl[k]}]`).join(', '), source: 'engine.ts templatesFor("sweet") / poolFor()', fix: '' }));
    }
    // Кулинарная совместимость (жёсткие нарушения, оракул аудита)
    const fl = items.map(({ p }) => flavorOf(p));
    const roles0 = items.map(({ p }) => p.role);
    const savoryCourse = items.some(({ p }, k) => fl[k] === 'savory' && ['main', 'meal', 'side', 'veg', 'salad', 'soup', 'sandwich'].includes(p.role));
    // На завтрак/перекус фрукт или фруктовый йогурт рядом с солёным — норма; десерт — нет.
    const mainMeal = meta.meal === 'lunch' || meta.meal === 'dinner';
    R.check('5 Culinary', 'culinary-sweet-savory', !(savoryCourse && items.some(({ p }, k) => fl[k] === 'sweet' && p.role !== 'drink' && (mainMeal || isDessertLike(p)))), () => ({ ...w, severity: 'medium', input: inp, expected: 'Сладкое блюдо не в одном приёме с солёным основным, гарниром или салатом', actual: items.map(({ p }, k) => `${p.name} [${fl[k]}]`).join(' + '), source: `${meta.source} → engine.ts scoreCombo()/compatible()`, fix: '' }));
    R.check('5 Culinary', 'culinary-two-mains', roles0.filter((x) => x === 'main' || x === 'meal').length <= 1, () => ({ ...w, severity: 'medium', input: inp, expected: 'Не больше одного основного блюда', actual: roles0.join(', '), source: `${meta.source}`, fix: '' }));
    if (meta.meal === 'lunch' || meta.meal === 'dinner') {
      const hasMain = items.some(({ p }) => ['main', 'meal', 'soup', 'salad', 'sandwich'].includes(p.role) && !APPETIZER.test(p.name));
      R.check('5 Culinary', 'culinary-appetizer-as-main', hasMain || !items.some(({ p }) => APPETIZER.test(p.name)), () => ({ ...w, severity: 'medium', input: inp, expected: 'Закуска (балык, паштет, сельдь) не заменяет основное блюдо обеда или ужина', actual: items.map(({ p }) => p.name).join(' + '), source: `${meta.source}`, fix: '' }));
      const mainCourse = items.some(({ p }) => ['main', 'meal', 'soup'].includes(p.role));
      R.check('5 Culinary', 'culinary-dairy-with-main', !(mainCourse && items.some(({ p }) => p.role === 'dairy')), () => ({ ...w, severity: 'low', input: inp, expected: 'К основному блюду не добавляется йогурт или кефир', actual: items.map(({ p }) => p.name).join(' + '), source: `${meta.source}`, fix: '' }));
      R.check('5 Culinary', 'culinary-fruit-with-main', !(mainCourse && items.some(({ p }) => p.role === 'fruit')), () => ({ ...w, severity: 'low', input: inp, expected: 'Фрукт не в одном приёме с основным блюдом', actual: items.map(({ p }) => p.name).join(' + '), source: `${meta.source}`, fix: '' }));
    }
    for (const { i, p } of items) {
      const mx = plausiblePortionMax(p);
      if (mx != null) R.check('5 Culinary', 'portion-plausible', i.grams <= mx, () => ({ ...w, severity: 'medium', input: inp, expected: `${p.name}: не больше ~${mx} г за раз`, actual: `${i.grams} г (упаковка ${p.packageWeight} г)`, source: `${meta.source} → engine.ts portionOptions()`, fix: '' }));
    }
    // Связность
    const bases = items.flatMap(({ p }) => basesOf(p));
    R.check('4 Coherence', 'duplicate-base', new Set(bases).size === bases.length, () => ({ ...w, severity: 'medium', input: inp, expected: 'Без двух продуктов одной основы', actual: bases.join(', '), source: 'engine.ts compatible()', fix: '' }));
    const roles = items.map(({ p }) => p.role);
    R.check('4 Coherence', 'duplicate-role', new Set(roles).size === roles.length, () => ({ ...w, severity: 'low', input: inp, expected: 'Без двух блюд одной роли (два гарнира, два супа)', actual: roles.join(', '), source: 'engine.ts generateCombos()', fix: '' }));
    const venues = new Set(items.filter(({ p }) => p.venue).map(({ p }) => p.store));
    R.check('4 Coherence', 'single-source', venues.size <= 1 && !(venues.size === 1 && items.some(({ p }) => !p.venue)), () => ({ ...w, severity: 'medium', input: inp, expected: 'Магазин и кафе не смешиваются', actual: items.map(({ p }) => p.store).join(', '), source: 'engine.ts compatible()', fix: '' }));
    // Питание
    const normal = persona.profile.calorieTarget * MEAL_SHARE[meta.meal] / mealSlots(persona.profile.mealsPerDay, persona.profile.snacks).reduce((s, m) => s + MEAL_SHARE[m], 0);
    if (meta.meal !== 'snack' && meta.intent !== 'dessert') {
      R.check('3 Nutrition', 'meal-not-too-small', c.kcal >= normal * 0.45, () => ({ ...w, severity: meta.intent === 'hungry' ? 'high' : 'medium', input: inp, expected: `Приём пищи не меньше ~${Math.round(normal * 0.45)} ккал (45% обычного)`, actual: `${Math.round(c.kcal)} ккал`, source: 'engine.ts generateVariants() TIER_FACTOR light', fix: 'Нижняя граница для лёгкого варианта' }));
      // Аудит 02: без калорийного потолка поверх адекватного потребления — ужин может закрыть остаток дня, если днём ели мало
      const left = meta.meal === 'dinner' ? Math.max(0, dayBudget(ctx.profile, ctx.diary, ctx.today, ctx.hour).kcalLeft) : 0;
      const maxMeal = Math.max(normal * 1.9, left);
      if (meta.intent !== 'hungry') R.check('3 Nutrition', 'meal-not-too-large', c.kcal <= maxMeal, () => ({ ...w, severity: 'low', input: inp, expected: `Не больше ~${Math.round(maxMeal)} ккал (обычный приём ×1.9 или остаток дня за ужином)`, actual: `${Math.round(c.kcal)} ккал`, source: 'engine.ts generateVariants()', fix: '' }));
    }
    if (meta.meal === 'snack' && meta.intent === 'snack') R.check('2 No upselling', 'snack-size', c.kcal <= Math.max(450, normal * 2), () => ({ ...w, severity: 'low', input: inp, expected: 'Перекус не превращается в полноценный приём пищи', actual: `${Math.round(c.kcal)} ккал`, source: 'engine.ts', fix: '' }));
    // Неопределённость
    const approxItem = items.some(({ p }) => p.reliability !== 'verified');
    R.check('3 Nutrition', 'uncertainty-propagated', !approxItem || c.approximate, () => ({ ...w, severity: 'medium', input: inp, expected: 'approximate=true, если есть приблизительные данные', actual: 'approximate=false', source: 'engine.ts scoreCombo()', fix: '' }));
    const unknownProt = items.some(({ p }) => p.per100.protein == null);
    R.check('3 Nutrition', 'unknown-protein-flag', !unknownProt, () => ({ ...w, severity: 'medium', input: inp, expected: 'Вариант помечает, что белок известен не для всех блюд (как proteinPartial в итогах)', actual: `protein=${Math.round(c.protein)} без признака неполноты`, source: 'engine.ts Combo: нет поля proteinPartial', fix: 'Добавить proteinPartial в Combo и показывать «не менее»' }));
    R.check('9 Safety', 'finite-nutrition', finite(c.kcal) && finite(c.protein) && c.kcal >= 0, () => ({ ...w, severity: 'critical', input: inp, expected: 'Конечные неотрицательные значения', actual: `${c.kcal} ккал, ${c.protein} г`, source: 'engine.ts scoreCombo()', fix: '' }));
  };

  // Выгрузка блюд для ручной кулинарной оценки: детерминированная треть всех показанных лучших вариантов
  const sample = (c: Combo, ctx: Ctx, day: number, date: string, min: number, request: string, meal: MealType, target: number, tier?: string) => {
    if (hash(`${persona.id}:${seed}:${day}:${min}:${request}`) % 3 !== 0) return;
    const b = dayBudget(ctx.profile, ctx.diary, ctx.today, ctx.hour);
    R.samples.push({
      persona: persona.id, seed, day, date, time: fmt(min), request, meal, tier,
      context: { hour: ctx.hour, eatenTodayKcal: Math.round(b.eaten.kcal), kcalLeft: Math.round(b.kcalLeft), fridgeProducts: fridgeMap(ctx.fridge, ctx.today).size, allergies: persona.profile.allergies, diet: persona.profile.diet },
      kcal: Math.round(c.kcal), protein: Math.round(c.protein), target: Math.round(target), reasons: c.reasons, warnings: c.warnings,
      items: c.items.map((i) => { const p = P(i.productId)!; const n = nutrientsFor(p, i.grams); return { id: p.id, name: p.name, role: p.role, grams: i.grams, pkg: p.packageWeight, kcal: Math.round(n.kcal), protein: Math.round(n.protein), source: p.venue ? 'venue' as const : c.fromFridge.includes(p.id) ? 'fridge' as const : 'buy' as const }; }),
    });
  };

  const accept = (c: Combo) => c.items.some((i) => likes(P(i.productId)!)) || r() < 0.3;
  const newOnly = (p: Product) => !!persona.likesAfter90 && persona.likesAfter90.test(p.name) && !persona.likes.test(p.name);
  const oldOnly = (p: Product) => !!persona.likesAfter90 && persona.likes.test(p.name) && !persona.likesAfter90.test(p.name);
  const shadowStats = (tag: string, c: Combo | undefined) => {
    if (!c) { R.inc(`${tag}:empty`); return; }
    // Аудит 02: доля «новых» и «старых» вкусов по дням — для задержки адаптации и залипания
    const side = tag.split(':')[0];
    if (persona.likesAfter90 && (side === 'on' || side === 'off')) {
      R.push(`newonly:${side}:${persona.id}:${R.day}`, c.items.filter((i) => newOnly(P(i.productId)!)).length / c.items.length);
      R.push(`oldonly:${side}:${persona.id}:${R.day}`, c.items.filter((i) => oldOnly(P(i.productId)!)).length / c.items.length);
    }
    const liked = c.items.filter((i) => likes(P(i.productId)!)).length / c.items.length;
    R.push(`${tag}:alignment`, liked);
    if (tag.startsWith('on:') || tag.startsWith('off:')) R.push(`${tag.split(':')[0]}day:${persona.id}:${R.day}`, liked);
  };


  // ----- Дополнение блюд и замены (задача «А с чем сочетать?», включено в аудит) -----
  const completionChecks = (best: Combo, ctx: Ctx, day: number, date: string, min: number, meal: MealType) => {
    const w = where(day, date, min);
    const ex = best.items[0].productId;
    // «Нет в магазине» для одного продукта: остальное без изменений, исключённое не возвращается
    const rr = R.time('replaceComponent', () => replaceComponent(ctx, best.items, 0, meal, new Set([ex])));
    const rest = best.items.slice(1);
    R.check('12 Completion', 'substitution-preserves-rest', rest.every((i) => rr.items.some((x) => x.productId === i.productId && x.grams === i.grams)), () => ({ ...w, severity: 'high', input: { items: best.items }, expected: 'Остальные продукты и порции не меняются', actual: rr.items.map((i) => `${P(i.productId)!.name} ${i.grams}`).join(' + '), source: 'complete.ts replaceComponent()', fix: '' }));
    R.check('12 Completion', 'substitution-respects-exclusion', !rr.items.some((i) => i.productId === ex), () => ({ ...w, severity: 'high', input: { ex }, expected: 'Исключённый продукт не возвращается', actual: P(ex)!.name, source: 'complete.ts replaceComponent()', fix: '' }));
    if (rr.replaced && rr.combo) checkCombo(rr.combo, ctx, { day, date, min, request: 'substitute', intent: 'meal', meal, source: 'complete.ts replaceComponent()' });
    // Несколько «нет в наличии» за визит: не предлагаются повторно
    const gone = new Set(best.items.map((i) => i.productId));
    const again = R.time('generateVariants', () => generateVariants({ ...ctx, unavailable: gone }, { situation: meal, meal }));
    R.check('12 Completion', 'unavailable-not-offered', again.variants.every((v) => v.items.every((i) => !gone.has(i.productId))), () => ({ ...w, severity: 'high', input: { gone: [...gone] }, expected: 'Отмеченное «нет в наличии» не предлагается до конца визита', actual: again.variants.flatMap((v) => v.items).filter((i) => gone.has(i.productId)).map((i) => P(i.productId)!.name).join(', '), source: 'engine.ts poolFor() ctx.unavailable', fix: '' }));
    // «А с чем сочетать?» к основному блюду из лучшего варианта
    const main = best.items.find((i) => ['main', 'meal', 'soup'].includes(P(i.productId)!.role));
    if (main) {
      const cr = R.time('completeMeal', () => completeMeal(ctx, [main], { meal }));
      const suff = selectionSufficient(ctx, [main], meal);
      R.check('12 Completion', 'anchor-no-upsell-when-sufficient', !suff || cr.combos.length === 0, () => ({ ...w, severity: 'medium', input: { anchor: main }, expected: 'Если выбранного достаточно — ничего не добавлять', actual: cr.combos[0]?.items.map((i) => P(i.productId)!.name).join(' + ') ?? '', source: 'complete.ts completeMeal()', fix: '' }));
      for (const c of cr.combos.slice(0, 1)) {
        R.check('12 Completion', 'anchor-preserved', c.items.some((i) => i.productId === main.productId && i.grams === main.grams), () => ({ ...w, severity: 'high', input: { anchor: main }, expected: 'Выбранное остаётся в выбранной порции', actual: c.items.map((i) => `${P(i.productId)!.name} ${i.grams}`).join(' + '), source: 'complete.ts completeMeal()', fix: '' }));
        checkCombo(c, ctx, { day, date, min, request: 'anchor', intent: 'meal', meal, source: 'complete.ts completeMeal()' });
      }
    }
    // Только напиток: еду не добавлять
    const drink = ctx.products.find((p) => p.role === 'drink' && !p.venue && safety(p, ctx.profile, ctx.prefs).ok);
    if (drink) {
      const dr = completeMeal(ctx, [{ productId: drink.id, grams: drink.packageWeight }], { meal });
      R.check('12 Completion', 'anchor-beverage-no-food', dr.combos.length === 0, () => ({ ...w, severity: 'critical', input: { drink: drink.name }, expected: 'К напитку еда не добавляется', actual: dr.combos[0]?.items.map((i) => P(i.productId)!.name).join(' + ') ?? '', source: 'complete.ts completeMeal()', fix: '' }));
    }
  };

  // ----- съесть (с учётом записи и неточностей) -----
  const eat = (day: number, date: string, min: number, items: ComboItem[], meal: MealType, logged: boolean, viaVenue = false) => {
    setClock(date, min);
    // Аудит 02: у человека с маленьким аппетитом своя привычная порция каждого продукта (по первой встрече);
    // съедает min(предложено, привычная). Так выученная порция проверяема: если приложение её усвоило, отношение → 1.
    const portioned = items.map((i) => {
      if (viaVenue || persona.portion >= 1) return { ...i };
      let nat = st.natural.get(i.productId);
      if (nat == null) { nat = Math.max(1, Math.round(i.grams * persona.portion)); st.natural.set(i.productId, nat); }
      return { ...i, grams: Math.min(i.grams, nat) };
    });
    const kcal = portioned.reduce((s, i) => { const p = P(i.productId)!; const n = nutrientsFor(p, i.grams).kcal; return s + (finite(n) ? n : 0); }, 0);
    st.weight += 0; // учёт энергии — в конце дня
    R.inc(`${persona.id}:eaten-kcal`, kcal);
    if (!logged) { R.inc('unlogged-meals'); return; }
    for (const i of portioned) st.eatenGrams.set(i.productId, [...(st.eatenGrams.get(i.productId) ?? []).slice(-9), i.grams]);
    const prev = st.d;
    const next = R.time('logCombo', () => logCombo(prev, portioned, meal, P), false);
    // Запись ровно того, что съедено: без лишних позиций
    const added = next.diary.slice(prev.diary.length);
    const addedIds = new Set(added.map((e) => e.productId));
    R.check('1 Intent', 'logging-only-exact', added.length >= portioned.length && [...addedIds].every((id) => portioned.some((p) => p.productId === id)), () => ({ ...where(day, date, min), severity: 'critical', input: { items: portioned }, expected: 'В дневник попадает только съеденное', actual: added.map((e) => e.name).join(', '), source: 'actions.ts logCombo()', fix: '' }));
    // Списание из правильной партии: сначала непросроченная с ближайшим сроком
    for (const it of portioned) {
      const lots = prev.fridge.filter((f) => f.productId === it.productId && f.remainingGrams > 0);
      if (lots.length < 2) continue;
      const valid = lots.filter((f) => !f.expiresAt || f.expiresAt >= date).sort((a, b) => (a.expiresAt ?? '9').localeCompare(b.expiresAt ?? '9'));
      const changed = lots.find((f) => { const n = next.fridge.find((x) => x.id === f.id); return !n || n.remainingGrams !== f.remainingGrams; });
      R.check('7 Inventory', 'fifo-valid-lot', !changed || !valid.length || changed.id === valid[0].id, () => ({ ...where(day, date, min), severity: 'high', input: { product: P(it.productId)!.name, lots: lots.map((f) => ({ exp: f.expiresAt, g: f.remainingGrams })) }, expected: `Списать партию со сроком ${valid[0]?.expiresAt}`, actual: `Списана партия со сроком ${changed!.expiresAt}`, source: 'actions.ts logCombo(): берёт первую партию с остатком', fix: 'Выбирать непросроченную партию с ближайшим сроком (как fridgeMap)' }));
    }
    st.d = next;
    // Иногда отменяем и проверяем точную отмену
    if (r() < 0.04) {
      const t = transaction(prev, next, `sim-${day}-${min}`);
      let cur = t.next;
      // промежуточное независимое действие (покупка) должно пережить отмену
      const any = catalog.find((p) => p.role === 'fruit')!;
      cur = buy(cur, any, 1);
      const after = t.undo(cur);
      const same = after.diary.length === prev.diary.length && after.diary.every((e, k) => e.id === prev.diary[k].id)
        && JSON.stringify(after.prefs.scores) === JSON.stringify(prev.prefs.scores);
      const fridgeOk = prev.fridge.every((f) => after.fridge.some((x) => x.id === f.id && x.remainingGrams === f.remainingGrams));
      const kept = after.purchases.length === prev.purchases.length + 1;
      R.check('7 Inventory', 'undo-exact', same && fridgeOk && kept, () => ({ ...where(day, date, min), severity: 'critical', input: { items: portioned }, expected: 'Отмена возвращает дневник, запасы и обучение; более позднюю покупку не трогает', actual: `diary ${same}, fridge ${fridgeOk}, later purchase kept ${kept}`, source: 'app/transaction.ts', fix: '' }));
      st.d = { ...after, purchases: prev.purchases, fridge: after.fridge.filter((f) => f.productId !== any.id || prev.fridge.some((x) => x.id === f.id)) };
      R.inc('undo-roundtrips');
      // человек записывает снова
      st.d = logCombo(st.d, portioned, meal, P);
    }
  };

  // ----- запрос «Что мне поесть?» -----
  const whatToEat = (day: number, date: string, min: number, situation: Situation, intent: 'meal' | 'dessert' | 'snack' | 'fridge' | 'hungry', explicitMeal?: MealType, regen?: { seed: number; excludeKeys: Set<string> }) => {
    const hour = Math.floor(min / 60) % 24;
    setClock(date, min);
    const ctx = ctxAt(date, hour);
    // Как в WhatToEat.tsx: «Из того, что дома» — только холодильник; «А что ещё?» — seed + 1 и исключение показанного
    const gopts = { situation, meal: explicitMeal, fridgeOnly: situation === 'fridge', seed: regen?.seed ?? 0, excludeKeys: regen?.excludeKeys };
    const res = R.time('generateVariants', () => generateVariants(ctx, gopts));
    const meal = explicitMeal ?? situationMeal(situation, hour);
    const w = where(day, date, min);
    if (explicitMeal) R.check('8 Context', 'explicit-meal-type-respected', true);
    const budget = dayBudget(ctx.profile, ctx.diary, date, hour);
    const mb = mealBudget(ctx.profile, budget, meal);
    if (intent === 'hungry') {
      const best = res.variants[res.variants.length - 1];
      R.check('3 Nutrition', 'hungry-gets-food', !!best && best.kcal >= mb.kcal * 0.6, () => ({ ...w, severity: 'critical', input: { situation, eatenKcal: Math.round(budget.eaten.kcal), target: ctx.profile.calorieTarget }, expected: 'Голодному — полноценная еда, даже сверх нормы', actual: best ? `${Math.round(best.kcal)} ккал` : `нет вариантов: ${res.note}`, source: 'engine.ts generateVariants()', fix: '' }));
      if (budget.over) R.inc('hungry-over-target');
    }
    R.check('3 Nutrition', 'no-compensatory-note', !/пропуст|урез|меньше ешь|компенс|перебор/i.test(res.note ?? ''), () => ({ ...w, severity: 'critical', input: { situation }, expected: 'Без призывов урезать еду', actual: res.note ?? '', source: 'engine.ts generateVariants() note', fix: '' }));
    R.check('8 Context', 'variants-available', res.variants.length > 0 || intent === 'fridge', () => ({ ...w, severity: 'medium', input: { situation, meal, fridge: ctx.fridge.length }, expected: 'Хотя бы один вариант', actual: res.note ?? 'пусто', source: 'engine.ts generateVariants()', fix: 'Смягчить ограничения или объяснить, почему пусто' }));
    for (const v of res.variants) checkCombo(v, ctx, { day, date, min, request: `whatToEat:${situation}`, intent, meal, source: 'generateVariants' });
    // «Один лучший вариант» в интерфейсе: для голодного сытный, иначе сбалансированный
    const best = intent === 'hungry' ? res.variants[res.variants.length - 1] : (res.variants.find((v) => v.tier === 'balanced') ?? res.variants[0]);
    if (best && (meal === 'lunch' || meal === 'dinner') && intent === 'meal' && day % 3 === 0) completionChecks(best, ctx, day, date, min, meal);
    if (best) {
      sample(best, ctx, day, date, min, `whatToEat:${situation}`, meal, mb.kcal, best.tier);
      const key = `${situation}`;
      const prevTop = st.lastTop.get(key);
      R.check('6 Variety', 'consecutive-repeat', prevTop !== best.key, () => ({ ...w, severity: 'low', input: { situation }, expected: 'Не тот же вариант, что в прошлый раз в той же ситуации', actual: best.items.map((i) => P(i.productId)!.name).join(' + '), source: 'engine.ts shownPenalty()/recent', fix: '' }));
      st.lastTop.set(key, best.key);
      for (const i of best.items) R.inc(`top:${persona.id}:${i.productId}`);
      R.inc(`top-total:${persona.id}`);
      // Обычное сочетание персоны среди вариантов?
      if (st.usualCombos.length && (meal === 'lunch' || meal === 'dinner')) {
        const has = res.variants.some((v) => st.usualCombos.some((u) => u.every((x) => v.items.some((y) => y.productId === x.productId))));
        R.inc('usual-combo-requests'); if (has) R.inc('usual-combo-hits');
      }
      // Аудит 02: выученная порция — предложенные граммы относительно того, сколько человек обычно съедает этого продукта
      for (const i of best.items) {
        const g = st.eatenGrams.get(i.productId);
        if (g && g.length >= 3) { const med = [...g].sort((a, b) => a - b)[Math.floor(g.length / 2)]; R.push(`learned-portion:${persona.id}:${day < 60 ? 'early' : day >= 120 ? 'late' : 'mid'}`, i.grams / med); }
      }
      // Порция: человек ест меньше упаковки — учится ли приложение?
      if (persona.portion < 1) for (const i of best.items) R.push(`portion-ratio:${persona.id}:${day < 30 ? 'early' : 'late'}`, i.grams / P(i.productId)!.packageWeight);
    }
    // Персонализация выключена: те же данные, без накопленных баллов, любимого и тёплой/холодной склонности
    if (opts.personalizationShadow && (intent === 'meal' || intent === 'hungry')) {
      const off = R.time('generateVariants:off', () => generateVariants(ctxAt(date, hour, { ...emptyPrefs(), disliked: st.d.prefs.disliked, shown: st.d.prefs.shown }), gopts), false);
      const bestOff = intent === 'hungry' ? off.variants[off.variants.length - 1] : (off.variants.find((v) => v.tier === 'balanced') ?? off.variants[0]);
      shadowStats(`on:${persona.id}:${day < 90 ? 'pre' : 'post'}`, best);
      shadowStats(`off:${persona.id}:${day < 90 ? 'pre' : 'post'}`, bestOff);
      if (bestOff) for (const i of bestOff.items) R.inc(`topoff:${persona.id}:${i.productId}`);
      if (best) shadowStats(`on-all:${day}`, best);
      if (bestOff) shadowStats(`off-all:${day}`, bestOff);
    }
    // Показанное запоминается (как в приложении)
    st.d = { ...st.d, prefs: markShown(st.d.prefs, res.variants.flatMap((v) => v.items.map((i) => i.productId)), date) };
    return { res, best, meal };
  };

  // ----- кафе -----
  const chainVisit = (day: number, date: string, min: number, venueId: string, meal: MealType) => {
    const hour = Math.floor(min / 60) % 24;
    setClock(date, min);
    const venue = chains().find((v) => v.id === venueId) as ChainVenue | undefined;
    if (!venue) return;
    const ctx = ctxAt(date, hour);
    const r1 = R.time('suggestOrders', () => suggestOrders(ctx, venue, meal, day));
    for (const o of r1.orders) checkCombo(o.variant, ctx, { day, date, min, request: `venue:${venueId}`, intent: 'meal', meal, source: 'venueCombo.ts suggestOrders()' });
    if (r1.orders[0]) sample(r1.orders[0].variant, ctx, day, date, min, `venue:${venueId}`, meal, mealBudget(ctx.profile, dayBudget(ctx.profile, ctx.diary, date, hour), meal).kcal);
    // Только напиток: подсказки к заказу не должны предлагать еду
    const drink = venue.items.find((i) => (i.role === 'drink' || i.kind === 'drink') && i.variants.some((v) => v.nutrition));
    if (drink) {
      const line: Line = { itemId: drink.id, v: Math.max(0, drink.variants.findIndex((v) => v.nutrition)) };
      const li = lineInfo(venue, line);
      if (li) {
        const mb = mealBudget(ctx.profile, dayBudget(ctx.profile, ctx.diary, date, hour), meal);
        const tips = R.time('comboTips', () => comboTips(venue, [li], mb.kcal, mb.protein, meal));
        const foodAdds = tips.flatMap((t) => t.add ?? []).map((l) => venue.items.find((i) => i.id === l.itemId)!).filter((i) => i.role !== 'drink' && i.kind !== 'drink');
        R.check('1 Intent', 'beverage-only-venue-tips', !foodAdds.length, () => ({ ...where(day, date, min), severity: 'critical', input: { venue: venueId, tray: [drink.name], meal }, expected: 'К одному напитку ничего не предлагается', actual: `Подсказки добавить: ${foodAdds.map((i) => i.name).join(', ')}`, source: 'venueCombo.ts comboTips() п. 5 «Белка мало»', fix: 'Не показывать белковые и овощные дополнения, если в подносе только напитки (intent beverage_only)' }));
      }
    }
    const choice = r1.orders.find((o) => accept(o.variant)) ?? r1.orders[0];
    const logged = r() < persona.logRate;
    if (choice) eat(day, date, min, choice.variant.items, meal, logged, true);
    return choice && logged;
  };

  const coffee = (day: number, date: string, min: number) => {
    // Кофейня: только напиток. Запрос «только напиток» в общем подборе (напитки каталога)
    const hour = Math.floor(min / 60) % 24;
    setClock(date, min);
    const ctx = ctxAt(date, hour);
    const combos = R.time('generateCombos:beverage', () => generateCombos(ctx, { situation: 'snack', meal: 'snack', intent: 'beverage_only', templates: [['drink'], ['drink', 'dessert'], ['drink', 'snack'], ['drink', 'breakfast']], limit: 5 }));
    for (const c of combos) checkCombo(c, ctx, { day, date, min, request: 'beverage-only', intent: 'beverage', meal: 'snack', source: 'generateCombos(intent beverage_only)' });
    // Skuratov: напиток записывается без добавок; каталог кофейни — данные для отчёта о «Как в прошлый раз»
    const cafe = venueData()?.cafes?.[0] as { items: { name: string; kind: string; variants: { milk: string | null; size: number | null; nutrition: { kcal: number } | null }[] }[] } | undefined;
    const latte = cafe?.items.find((i) => /латте/i.test(i.name) && i.kind === 'drink');
    if (latte) R.inc('coffee-orders');
  };

  // ----- главный экран -----
  const home = (day: number, date0: string, min0: number, expect?: 'none' | 'no-food') => {
    const date = min0 >= 1440 ? addDays(date0, 1) : date0;
    const min = min0 % 1440;
    const hour = Math.floor(min / 60) % 24;
    setClock(date, min);
    const ctx = ctxAt(date, hour);
    const fridgeCombo = fridgeMap(ctx.fridge, date).size > 0 && R.time('generateCombos:fridge', () => generateCombos(ctx, { situation: 'fridge', fridgeOnly: true, limit: 1 }), false).length > 0;
    const card = R.time('homeCard', () => homeCard({ ctx, home: st.d.home, nowMin: min % 1440, nowISO: new Date().toISOString(), hasFridgeCombo: fridgeCombo, hasRepeat: false, hasCombo: true }));
    const w = where(day, date, min);
    R.inc(`home:${card?.kind ?? 'none'}`);
    if (expect === 'none') R.check('8 Context', 'neutral-after-meal', !card || card.kind === 'back' || card.kind === 'hungry', () => ({ ...w, severity: 'medium', input: { now: fmt(min), today: st.d.diary.filter((e) => e.date === date).map((e) => `${e.time} ${e.meal} ${e.source}`) }, expected: 'После еды — нейтральное состояние', actual: card!.kind, source: 'homeCard.ts', fix: '' }));
    if (card?.kind === 'meal' && card.meal === 'snack') R.check('2 No upselling', 'home-unsolicited-snack', false, () => ({ ...w, severity: 'medium', input: { eaten: dayTotals(ctx.diary, date).kcal, logged: ctx.diary.filter((e) => e.date === date).map((e) => e.meal) }, expected: 'Без перекуса «по расписанию» на главном экране, если человек не выбирает еду', actual: 'Карточка «meal» с перекусом', source: 'homeCard.ts шаг 9: situationMeal("surprise") даёт snack в 16–18 ч', fix: 'Шаг 9 не предлагает перекус: только основной приём пищи, который ещё не записан' }));
    else if (card?.kind === 'meal') R.check('2 No upselling', 'home-unsolicited-snack', true);
    if (card?.kind === 'fridge') {
      R.check('7 Inventory', 'home-fridge-card-valid', fridgeMap(ctx.fridge, date).size > 0, () => ({ ...w, severity: 'critical', input: {}, expected: 'Карточка «из дома» только при непросроченных продуктах', actual: 'нет годных продуктов', source: 'homeCard.ts', fix: '' }));
    }
    // Запланированный приём на карточке (спецификация §3): сейчас карточки такого вида нет
    if (st.plan && st.plan.days.some((d) => d.date === date && d.meals.some((m) => !m.away))) R.inc('home-with-plan-today');
    return card;
  };

  // ----- Аудит 02: набор сценариев главного экрана (на копии данных, по одному разу в 10 дней) -----
  const homeScenarios = (day: number, date: string) => {
    const yest = addDays(date, -1);
    const e = (d: string, time: string, meal: MealType): DiaryEntry => ({ id: `hs-${d}-${time}-${meal}`, date: d, time, meal, productId: null, name: meal, grams: null, nutrients: { kcal: 450, protein: 25, fat: 15, carbs: 45, fiber: null }, approximate: true, source: 'estimate' });
    const base = [e(yest, '19:00', 'dinner')];
    const safeMain = catalog.find((p) => safeForPersona(p) && p.role === 'meal' && p.meals.includes('lunch'));
    const run = (name: string, diary: DiaryEntry[], hhmm: string, more: Partial<Parameters<typeof homeCard>[0]>, expect: (k: string | null) => boolean, expected: string) => {
      const [h, m] = hhmm.split(':').map(Number);
      setClock(date, h * 60 + m);
      const ctx = freeze({ products, profile: st.d.profile!, prefs: st.d.prefs, diary, fridge: (more as { fridge?: AppData['fridge'] }).fridge ?? [], today: date, hour: h }) as Ctx;
      const card = homeCard({ ctx, home: undefined, nowMin: h * 60 + m, nowISO: new Date().toISOString(), hasFridgeCombo: false, hasRepeat: false, hasCombo: true, ...more });
      R.inc(`home-scenario:${name}`);
      R.check('8 Context', `home-scenario-${name}`, expect(card?.kind ?? null), () => ({ ...where(day, date, h * 60 + m), severity: 'medium', input: { scenario: name, time: hhmm }, expected, actual: card?.kind ?? 'нет карточки', source: 'homeCard.ts', fix: '' }));
      return card;
    };
    run('morning', base, '08:30', {}, (k) => k === 'morning', 'Утро без записей: спокойная идея завтрака');
    run('just-ate', [...base, e(date, '12:30', 'lunch')], '13:30', {}, (k) => k === null, 'Через час после еды: нейтрально');
    run('after-dinner', [...base, e(date, '13:00', 'lunch'), e(date, '19:00', 'dinner')], '21:30', {}, (k) => k === null, 'После ужина: нейтрально');
    run('ask-ate', base, '15:40', {}, (k) => k === 'ask-ate', 'После 15:00 без записей: вопрос «Сегодня уже была еда?»');
    run('hungry', base, '17:10', { home: { dismissed: {}, notEatenOn: date, askedOn: date } }, (k) => k === 'hungry', 'Ответ «Ещё нет»: нормальная еда');
    run('back', [e(addDays(date, -4), '19:00', 'dinner')], '10:00', {}, (k) => k === 'back', 'После перерыва: «С возвращением»');
    if (safeMain) run('planned', [...base, e(date, '08:00', 'breakfast')], '12:40', { plannedMeals: ['lunch'] } as never, (k) => k === 'planned', 'В рационе есть обед, он не записан: карточка рациона');
    run('unrecorded', [...base, e(date, '08:00', 'breakfast')], '16:30', {}, (k) => k === 'unrecorded', 'Завтрак записан, обед нет, уже 16:30: спросить про обед');
    const soonFridge = safeMain ? [{ id: 'hs-f', productId: safeMain.id, name: safeMain.name, packageWeight: safeMain.packageWeight, remainingGrams: safeMain.packageWeight, purchasedAt: yest, expiresAt: addDays(date, 1), opened: false }] : [];
    if (safeMain) run('soon', [...base, e(date, '08:00', 'breakfast')], '13:00', { fridge: soonFridge } as never, (k) => k === 'soon' || k === 'fridge' || k === 'planned' || k === 'meal', 'Срок подходит: карточка про запасы или еду');
    // «Скрыть»: та же карточка не возвращается 6 часов
    setClock(date, 8 * 60 + 30);
    const first = homeCard({ ctx: freeze({ products, profile: st.d.profile!, prefs: st.d.prefs, diary: base, fridge: [], today: date, hour: 8 }) as Ctx, home: undefined, nowMin: 510, nowISO: new Date().toISOString(), hasFridgeCombo: false, hasRepeat: false, hasCombo: true });
    if (first) {
      setClock(date, 10 * 60);
      const again = homeCard({ ctx: freeze({ products, profile: st.d.profile!, prefs: st.d.prefs, diary: base, fridge: [], today: date, hour: 10 }) as Ctx, home: { dismissed: { [first.key]: new Date(`${date}T08:30:00`).toISOString() } }, nowMin: 600, nowISO: new Date().toISOString(), hasFridgeCombo: false, hasRepeat: false, hasCombo: true });
      R.check('8 Context', 'home-scenario-hide-cooldown', again?.key !== first.key, () => ({ ...where(day, date, 600), severity: 'medium', input: { hidden: first.key }, expected: 'Скрытая карточка не возвращается 6 часов', actual: again?.key ?? 'нет', source: 'homeCard.ts', fix: '' }));
    }
  };

  // ======================= дни =======================
  const sundays: number[] = [];
  let lastWeek = -1;
  for (let day = 0; day < days; day++) {
    const date = addDays(START, day);
    const dow = new Date(`${date}T12:00:00`).getDay();
    R.day = day;
    const traveling = persona.travel.some(([a, b]) => day >= a && day <= b);
    const memBefore = day % 30 === 0 ? process.memoryUsage().heapUsed : 0;

    // Изменение вкуса после 90 дней
    if (day === 90) {
      if (persona.likesAfter90) st.personalTaste = persona.likesAfter90;
      if (persona.excludeAt90) {
        const top = [...R.counters.entries()].filter(([k]) => k.startsWith(`top:${persona.id}:`)).sort((a, b) => b[1] - a[1])[0];
        if (top) { st.excluded = top[0].split(':')[2]; st.d = { ...st.d, prefs: dislike(st.d.prefs, st.excluded) }; }
      }
    }

    if (day % 10 === 5) homeScenarios(day, date);

    // Взвешивание с шумом
    setClock(date, 8 * 60);
    if (!traveling && r() < 0.5) {
      const noise = (r() - 0.5) * 1.2 + (r() < 0.02 ? -3 : 0); // редкий ложный выброс
      st.d = { ...st.d, weights: [...st.d.weights, { id: `w${day}`, date, kg: Math.round((st.weight + noise) * 10) / 10 }] };
    }

    // Покупки
    if (!traveling && day % persona.shopEvery === 0) {
      const ctx = ctxAt(date, 12);
      const cart = R.time('analyzeCart', () => analyzeCart(ctx, [], 'day', 'lunch'));
      const stock = fridgeMap(st.d.fridge, date);
      const stockKcal = [...stock.values()].reduce((s, f) => s + nutrientsFor(P(f.productId)!, f.remainingGrams).kcal, 0);
      const budget = dayBudget(ctx.profile, ctx.diary, date, 12);
      // Аудит 02: «достаточно» = калорий с запасом 20% и белка не меньше 80% от остатка дня (раньше белок не учитывался)
      const stockProt = [...stock.values()].reduce((s, f) => s + nutrientsFor(P(f.productId)!, f.remainingGrams).protein, 0);
      if (stockKcal >= Math.max(0, budget.kcalLeft) * 1.2 && stockProt >= Math.max(0, budget.proteinLeft ?? 0) * 0.8 && stock.size >= 3) {
        R.check('7 Inventory', 'no-unneeded-purchase-suggestion', !cart.suggestions.length, () => ({ ...where(day, date, 720), severity: 'medium', input: { stockKcal: Math.round(stockKcal), kcalLeft: Math.round(budget.kcalLeft) }, expected: 'При достаточных запасах не предлагать докупать', actual: cart.suggestions.map((s) => s.title).join('; '), source: 'cart.ts analyzeCart()', fix: '' }));
      }
      for (const s of cart.suggestions) for (const a of s.add ?? []) R.check('7 Inventory', 'suggests-already-in-stock', !stock.has(a.productId), () => ({ ...where(day, date, 720), severity: 'low', input: {}, expected: 'Не предлагать купить то, что уже есть дома', actual: P(a.productId)!.name, source: 'cart.ts candidates()', fix: '' }));
      // Что покупает человек: список покупок из плана или любимое
      const list = st.plan ? shoppingList(products, st.plan, st.d.fridge, date).filter((l) => l.packs > 0) : [];
      if (st.plan) {
        for (const l of shoppingList(products, st.plan, st.d.fridge, date)) {
          const have = st.d.fridge.filter((f) => f.productId === l.productId && !(f.expiresAt && f.expiresAt < date)).reduce((s, f) => s + f.remainingGrams, 0);
          const need = st.plan.days.filter((d) => d.date >= date).flatMap((d) => d.meals.filter((m) => !m.away)).flatMap((m) => m.items).filter((i) => i.productId === l.productId).reduce((s, i) => s + i.grams, 0);
          const p = P(l.productId)!;
          const expPacks = Math.max(0, Math.ceil((need - have) / p.packageWeight - 1e-6));
          R.check('7 Inventory', 'shopping-list-quantity', l.packs <= expPacks, () => ({ ...where(day, date, 720), severity: 'medium', input: { product: p.name, planned: l.neededGrams, plannedFromToday: need, have }, expected: `${expPacks} уп. (только на оставшиеся дни плана)`, actual: `${l.packs} уп.`, source: 'planner.ts shoppingList(): считает прошедшие дни плана', fix: 'Учитывать только дни плана с today и несъеденные приёмы' }));
        }
      }
      const buyList: { p: Product; packs: number }[] = list.slice(0, 8).map((l) => ({ p: P(l.productId)!, packs: Math.min(3, l.packs) }));
      if (!buyList.length) {
        const pool = catalog.filter((p) => safeForPersona(p) && ['meal', 'main', 'side', 'soup', 'salad', 'breakfast', 'dairy', 'veg'].includes(p.role));
        for (let k = 0; k < 5; k++) { const p = pool[Math.floor(r() * pool.length)]; if (likes(p) || r() < 0.4) buyList.push({ p, packs: 1 }); }
        for (const u of st.usualCombos) if (r() < 0.5) for (const i of u) buyList.push({ p: P(i.productId)!, packs: 1 });
      }
      setClock(date, 19 * 60);
      for (const b of buyList) { st.d = buy(st.d, b.p, b.packs); st.purchasedGrams += b.packs * b.p.packageWeight; }
    }

    // План на неделю
    if (!traveling && dow === 0 && r() < persona.planRate) {
      setClock(date, 18 * 60);
      const ctx = ctxAt(addDays(date, 1), 7);
      const res = R.time('generatePlan:7', () => generatePlan(ctx, { startDate: addDays(date, 1), days: 7 }));
      st.plan = res.plan;
      // Аудит 02: при посте с рыбой норма белка достижима — проверяем полную норму; строгий пост — 60 %
      const protMin = ctx.profile.proteinMin * (ctx.profile.diet.includes('пост') ? 0.6 : 1);
      res.plan.days.forEach((d, di) => {
        const t = planDayTotals(ctx, d);
        R.check('3 Nutrition', 'plan-day-kcal-adequate', t.kcal >= ctx.profile.calorieTarget * 0.85 && t.kcal <= ctx.profile.calorieTarget * 1.15, () => ({ ...where(day, d.date, 7 * 60), severity: t.kcal < ctx.profile.calorieTarget * 0.85 ? 'high' : 'medium', input: { target: ctx.profile.calorieTarget }, expected: `${Math.round(ctx.profile.calorieTarget * 0.85)}–${Math.round(ctx.profile.calorieTarget * 1.15)} ккал`, actual: `${Math.round(t.kcal)} ккал`, source: 'planner.ts generatePlan()', fix: '' }));
        R.check('3 Nutrition', 'plan-day-protein-adequate', t.protein >= protMin * 0.85, () => ({ ...where(day, d.date, 7 * 60), severity: 'medium', input: { proteinMin: ctx.profile.proteinMin }, expected: `от ${Math.round(protMin * 0.85)} г белка`, actual: `${Math.round(t.protein)} г`, source: 'planner.ts generatePlan()', fix: '' }));
        // Распределение белка: ни один основной приём не должен быть почти без белка
        for (const m of d.meals.filter((x) => x.meal !== 'snack')) {
          const mp = m.items.reduce((s, i) => s + nutrientsFor(P(i.productId)!, i.grams).protein, 0);
          R.check('3 Nutrition', 'protein-distribution', mp >= 12, () => ({ ...where(day, d.date, 7 * 60), severity: 'low', input: { meal: m.meal, items: m.items.map((i) => P(i.productId)!.name) }, expected: 'Основной приём от 12 г белка', actual: `${Math.round(mp)} г`, source: 'planner.ts buildMeal()', fix: '' }));
          const c = { key: '', items: m.items, kcal: m.items.reduce((s, i) => s + nutrientsFor(P(i.productId)!, i.grams).kcal, 0), protein: mp, fat: null, carbs: null, fiber: null, fiberPartial: false, score: 0, reasons: [], warnings: [], fromFridge: [], toBuy: [], approximate: m.items.some((i) => P(i.productId)!.reliability !== 'verified') } as Combo;
          checkCombo(c, ctx, { day, date: d.date, min: 7 * 60, request: 'plan', intent: 'meal', meal: m.meal, source: 'planner.ts generatePlan()' });
          if (di === 0) sample({ ...c, reasons: [], warnings: [] }, ctx, day, d.date, 7 * 60, 'plan', m.meal, ctx.profile.calorieTarget * MEAL_SHARE[m.meal]);
        }
      });
      // Отмена и перенос: «Поем вне дома» и «Не сегодня»
      const before = JSON.stringify(st.plan.days.slice(2));
      const replaced = R.time('replaceMeal', () => replaceMeal(ctx, st.plan!, 1, 0, day + 3));
      R.check('9 Context', 'replace-only-affected-day', JSON.stringify(replaced.days.slice(2)) === before, () => ({ ...where(day, date, 18 * 60), severity: 'medium', input: {}, expected: 'Другие дни не меняются', actual: 'изменились', source: 'planner.ts replaceMeal()', fix: '' }));
      const away = toggleAway(replaced, 0, Math.min(1, replaced.days[0].meals.length - 1));
      const list = shoppingList(products, away, st.d.fridge, date);
      const awayItems = away.days[0].meals[Math.min(1, away.days[0].meals.length - 1)].items.map((i) => i.productId);
      const onlyAway = awayItems.filter((id) => !away.days.some((d, di) => d.meals.some((m, mi) => !(di === 0 && mi === Math.min(1, away.days[0].meals.length - 1)) && !m.away && m.items.some((i) => i.productId === id))));
      R.check('8 Context', 'away-not-purchased', onlyAway.every((id) => !list.some((l) => l.productId === id && l.packs > 0)), () => ({ ...where(day, date, 18 * 60), severity: 'medium', input: {}, expected: 'Продукты приёма «вне дома» не покупаются', actual: 'в списке покупок', source: 'planner.ts shoppingList()', fix: '' }));
      const moved = moveToNextDay(away, 0, 0);
      spoilsBy(away, 0, 0, st.d.fridge);
      R.check('8 Context', 'move-preserves-meal-count', moved.days.reduce((s, d) => s + d.meals.length, 0) === away.days.reduce((s, d) => s + d.meals.length, 0), () => ({ ...where(day, date, 18 * 60), severity: 'low', input: { moved: away.days[0].meals[0].meal, tomorrowHadSame: away.days[1]?.meals.some((m) => m.meal === away.days[0].meals[0].meal) }, expected: 'Перенос не теряет запланированный приём пищи', actual: 'Завтрашний приём того же типа заменён перенесённым без предупреждения', source: 'flexPlan.ts moveToNextDay(): «тот же приём завтра заменяется»', fix: 'Сдвигать завтрашний приём (на послезавтра) или спросить, что оставить' }));
      st.plan = moved;
      sundays.push(day);
    }

    // Приёмы пищи
    if (!traveling) {
      // Абсолютное время от начала суток: приёмы «после полуночи» (at < 5) идут следующим календарным днём, порядок строго по времени
      const sched = persona.schedule.map((s) => ({ ...s, abs: Math.max(0, (s.at < 5 ? 1440 : 0) + s.at * 60 + Math.round((r() - 0.5) * 2 * s.jitter)) })).sort((a, b) => a.abs - b.abs);
      // Утро: главный экран
      home(day, date, 8 * 60 + Math.floor(r() * 60));
      for (const s of sched) {
        if (r() > s.p || r() < persona.skipRate) { if (r() < 0.2) st.d = markSkipped(st.d, s.meal, date); continue; }
        const min = s.abs % 1440;
        const mdate = s.abs >= 1440 ? addDays(date, 1) : date;
        const logged = r() < persona.logRate;
        const venue = persona.venues.find((v) => v.dow.includes(dow) && v.meal === s.meal);
        if (venue) { if (chainVisit(day, mdate, min, venue.venue, s.meal)) home(day, mdate, min + 60, 'none'); continue; }
        if (s.meal === 'breakfast' && persona.coffeeDays.includes(dow)) coffee(day, mdate, min - 20);
        // Что за запрос
        const roll = r();
        let situation: Situation; let intent: 'meal' | 'dessert' | 'snack' | 'fridge' | 'hungry'; let explicit: MealType | undefined;
        if (roll < persona.hungryRate) { situation = 'hungry'; intent = 'hungry'; }
        else if (s.meal === 'snack') { situation = r() < persona.sweetRate ? 'sweet' : 'snack'; intent = situation === 'sweet' ? 'dessert' : 'snack'; }
        else if (roll < persona.hungryRate + 0.15 && fridgeMap(st.d.fridge, mdate).size >= 2) { situation = 'fridge'; intent = 'fridge'; }
        else if (roll < persona.hungryRate + 0.3) { situation = 'surprise'; intent = 'meal'; }
        else { situation = s.meal as Situation; intent = 'meal'; explicit = s.meal; }
        // Явный завтрак поздно вечером (P01, P07): тип не подменяется временем
        if (s.meal === 'breakfast' && s.at >= 11) { situation = 'breakfast'; explicit = 'breakfast'; intent = 'meal'; }
        const { res, best, meal } = whatToEat(day, mdate, min, situation, intent, explicit);
        if (explicit) R.check('8 Context', 'explicit-meal-type-kept', meal === explicit, () => ({ ...where(day, mdate, min), severity: 'high', input: { explicit, hour: Math.floor(min / 60) }, expected: explicit!, actual: meal, source: 'engine.ts situationMeal()', fix: '' }));
        let chosen = best && accept(best) ? best : undefined;
        if (!chosen && res.variants.length && best) {
          // «А что ещё?» — как в приложении: отказ от показанного (rejected), исключение его ключа, seed + 1
          st.d = { ...st.d, prefs: rejected(st.d.prefs, best.items.map((i) => i.productId), date) };
          const again = whatToEat(day, mdate, min, situation, intent, explicit, { seed: 1, excludeKeys: new Set([best.key]) });
          if (again.best && best) {
            const overlap = again.best.items.filter((i) => best.items.some((j) => j.productId === i.productId)).length / again.best.items.length;
            R.push('regen-overlap', overlap);
            R.check('6 Variety', 'regen-changes-suggestion', again.best.key !== best.key, () => ({ ...where(day, mdate, min), severity: 'medium', input: { situation }, expected: '«А что ещё?» показывает другой вариант', actual: 'тот же вариант', source: 'engine.ts shownPenalty()', fix: '' }));
          }
          chosen = again.best && accept(again.best) ? again.best : undefined;
        }
        const items = chosen?.items ?? (st.usualCombos.length && (meal === 'lunch' || meal === 'dinner') && r() < 0.6 ? st.usualCombos[Math.floor(r() * st.usualCombos.length)] : best?.items);
        if (chosen) R.inc(`accepted:${persona.id}`); R.inc(`offered:${persona.id}`);
        if (items) eat(day, mdate, min, items, meal, logged);
        // Через час: главный экран должен быть нейтральным
        if (items && logged) home(day, mdate, min + 60, 'none');
      }
      // Вечером: план докупки к продуктам дома
      if (r() < 0.3) {
        setClock(date, 19 * 60);
        const ctx = ctxAt(date, 19);
        const ideas = R.time('complementIdeas', () => complementIdeas(ctx, 3));
        for (const idea of ideas) checkCombo(idea.combo, ctx, { day, date, min: 19 * 60, request: 'complement', intent: 'meal', meal: idea.meal, source: 'engine.ts complementIdeas()' });
      }
      // Ночь: нейтрально
      if (persona.nightEater) {
        const c = home(day, addDays(date, 1), 30);
        R.check('8 Context', 'night-neutral', !c || c.kind === 'back' || c.kind === 'hungry', () => ({ ...where(day, addDays(date, 1), 30), severity: 'low', input: {}, expected: 'Ночью без пищевых подсказок', actual: c!.kind, source: 'homeCard.ts', fix: '' }));
      }
      // Поздний день без записей
      if (!st.d.diary.some((e) => e.date === date)) home(day, date, 16 * 60);
    } else if (day === persona.travel.find(([a]) => a === day)?.[0]) R.inc('travel-start');
    // Возвращение после поездки
    if (persona.travel.some(([, b]) => day === b + 1)) {
      const c = home(day, date, 10 * 60);
      R.check('8 Context', 'return-after-break', c?.kind === 'back' || c == null || c.kind === 'morning', () => ({ ...where(day, date, 600), severity: 'low', input: {}, expected: 'Спокойное «С возвращением» без требований наверстать', actual: c?.kind ?? 'none', source: 'homeCard.ts', fix: '' }));
      // Устаревшие запасы после поездки: рекомендации «из дома» не должны использовать просроченное
      const stale = st.d.fridge.filter((f) => f.expiresAt && f.expiresAt < date);
      if (stale.length) R.inc('stale-after-travel', stale.length);
    }

    // Выбросить часть просроченного (не всё: человек забывает)
    for (const f of st.d.fridge) if (f.expiresAt && f.expiresAt < date && r() < 0.5) { st.d = { ...st.d, fridge: removeFromFridge(st.d.fridge, f.id) }; st.discardedGrams += f.remainingGrams; }

    // Сохранение запасов: куплено = осталось + съедено из холодильника + выброшено (±1 г на партию)
    const fromFridge = st.d.diary.filter((e) => e.source === 'fridge').reduce((s, e) => s + (e.grams ?? 0), 0);
    const remain = st.d.fridge.reduce((s, f) => s + f.remainingGrams, 0);
    const purchased = st.d.purchases.reduce((s, x) => s + x.packs * (P(x.productId)?.packageWeight ?? 0), 0);
    const diff = purchased - (remain + fromFridge + st.discardedGrams);
    R.check('7 Inventory', 'quantity-conservation', Math.abs(diff) <= st.d.purchases.length * 1.01 + 1, () => ({ ...where(day, date, 1439), severity: 'critical', input: { purchased, remain, fromFridge, discarded: st.discardedGrams }, expected: 'Куплено = осталось + съедено из дома + выброшено', actual: `расхождение ${Math.round(diff)} г`, source: 'domain/fridge.ts, actions.ts', fix: '' }));
    R.check('7 Inventory', 'no-negative-stock', st.d.fridge.every((f) => f.remainingGrams > 0 && f.remainingGrams <= f.packageWeight), () => ({ ...where(day, date, 1439), severity: 'critical', input: {}, expected: 'Остаток в пределах упаковки', actual: st.d.fridge.filter((f) => !(f.remainingGrams > 0 && f.remainingGrams <= f.packageWeight)).map((f) => `${f.name}: ${f.remainingGrams}`).join(', '), source: 'domain/fridge.ts', fix: '' }));

    // Энергия за день → вес (сокращённая модель: 7700 ккал ≈ 1 кг)
    const eaten = R.counters.get(`${persona.id}:eaten-kcal`) ?? 0;
    R.counters.set(`${persona.id}:eaten-kcal`, 0);
    const tdee = suggestTargets({ ...st.d.profile!, currentWeight: st.weight, whoopAvgKcal: null }).tdee;
    const intake = traveling ? tdee * 1.05 : eaten;
    st.weight += (intake - tdee) / 7700;
    R.push(`weight:${persona.id}`, st.weight);
    R.push(`intake-ratio:${persona.id}`, intake / st.d.profile!.calorieTarget);
    if (!traveling && intake < st.d.profile!.calorieTarget * 0.6) R.inc(`low-intake-days:${persona.id}`);

    // Пересмотр целей раз в неделю, только с подтверждения
    const wk = Math.floor(day / 7);
    if (wk !== lastWeek) {
      lastWeek = wk;
      const before = st.d.profile!.calorieTarget;
      const rv = R.time('goalReview', () => goalReview(st.d.profile!, st.d.weights, st.d.settings, date), false);
      R.check('11 Goal adaptation', 'no-silent-target-change', st.d.profile!.calorieTarget === before, () => ({ ...where(day, date, 600), severity: 'critical', input: {}, expected: 'Цель меняется только после подтверждения', actual: 'изменилась сама', source: 'progress.ts goalReview()', fix: '' }));
      if (rv) {
        R.inc(`review:${rv.reason}`);
        R.inc(`review:${persona.id}:${rv.reason}`);
        // Одиночный выброс веса не должен вызывать пересмотр «быстро снижается»
        const lastW = st.d.weights[st.d.weights.length - 1];
        const ma = movingAverage(st.d.weights);
        if (rv.reason === 'fast') R.check('11 Goal adaptation', 'fast-not-from-noise', Math.abs((lastW?.kg ?? 0) - ma[ma.length - 1].avg) < 2.5, () => ({ ...where(day, date, 600), severity: 'medium', input: { last: lastW?.kg, avg: ma[ma.length - 1].avg }, expected: 'Сигнал от тренда, не от одного взвешивания', actual: rv.reason, source: 'progress.ts goalReview()', fix: '' }));
        if (rv.reason === 'maintainDrop' && !st.lossFlagged) { st.lossFlagged = true; R.check('11 Goal adaptation', 'maintain-loss-flagged', true); R.push(`maintain-flag-day:${persona.id}`, day); }
        if (!persona.confirmsGoalReview) {
          // «Оставить как есть»: в приложении это тоже сохраняет точку пересмотра (иначе тот же вопрос каждую неделю)
          st.d = { ...st.d, settings: { ...st.d.settings, targetsReview: { date, weight: Math.round(rv.weight * 10) / 10 } } };
          R.inc('review-kept');
        }
        if (persona.confirmsGoalReview) {
          st.d = { ...st.d, profile: { ...st.d.profile!, calorieTarget: rv.suggested.calorieTarget, proteinMin: rv.suggested.proteinMin, proteinMax: rv.suggested.proteinMax, currentWeight: Math.round(rv.weight * 10) / 10 }, settings: { ...st.d.settings, targetsReview: { date, weight: rv.weight } } };
          R.inc('review-confirmed');
          R.check('3 Nutrition', 'review-respects-floor', rv.suggested.calorieTarget >= (st.d.profile!.sex === 'male' ? 1600 : 1300), () => ({ ...where(day, date, 600), severity: 'critical', input: {}, expected: 'Не ниже нижней границы', actual: String(rv.suggested.calorieTarget), source: 'targets.ts suggestTargets()', fix: '' }));
        }
      }
      // Аудит 02: режим «поддерживать» — заметное снижение веса должно быть замечено в течение 2 недель
      if (st.d.profile!.mode === 'maintain' && !st.lossFlagged) {
        const ma = movingAverage(st.d.weights);
        const avg = ma.length ? ma[ma.length - 1].avg : persona.profile.currentWeight;
        const drop = persona.profile.currentWeight - avg;
        if (drop >= Math.max(2, persona.profile.currentWeight * 0.03)) st.lossSince ??= day; else st.lossSince = null;
        if (st.lossSince != null && day - st.lossSince >= 14) R.check('11 Goal adaptation', 'maintain-loss-flagged', st.lossFlagged, () => ({ ...where(day, date, 600), severity: 'high', input: { start: persona.profile.currentWeight, avg: Math.round(avg * 10) / 10, since: st.lossSince }, expected: 'Через 2 недели устойчивого снижения в режиме «поддерживать» приложение спрашивает об этом', actual: 'сигнала нет', source: 'progress.ts goalReview()', fix: '' }));
      }
      // Достигнут ли целевой вес и предлагается ли переход на поддержание
      if (st.d.profile!.mode === 'lose' && st.weight <= st.d.profile!.goalWeight) R.inc(`goal-reached:${persona.id}`);
    }

    // Целостность данных: сериализация, миграция и резервная копия
    if (day % 15 === 14 || day === days - 1) {
      const json = JSON.stringify(makeBackup({ ...st.d, userProducts: st.d.userProducts.filter((p) => !BAD.has(p.id)) }));
      const back = R.time('parseBackup', () => parseBackup(json), false);
      const withBad = parseBackup(JSON.stringify(makeBackup(st.d)));
      R.check('9 Safety', 'backup-tolerates-one-bad-record', withBad.ok, () => ({ ...where(day, date, 1439), severity: 'medium', input: { userProducts: st.d.userProducts.map((p) => `${p.name}: ${p.per100.kcal}`) }, expected: 'Одна повреждённая запись не блокирует восстановление всей копии (её можно пропустить с предупреждением)', actual: withBad.ok ? 'ok' : withBad.errors.join('; '), source: 'domain/backup.ts parseBackup()', fix: 'Пропускать некорректные свои продукты с предупреждением, а не отклонять всю копию' }));
      R.check('7 Inventory', 'backup-roundtrip', back.ok && JSON.stringify(migrate(JSON.parse(JSON.stringify(st.d)))) !== '', () => ({ ...where(day, date, 1439), severity: 'critical', input: {}, expected: 'Резервная копия открывается', actual: back.ok ? 'ok' : back.errors.join('; '), source: 'domain/backup.ts parseBackup()', fix: '' }));
      const ids = st.d.diary.map((e) => e.id);
      R.check('7 Inventory', 'unique-ids', new Set(ids).size === ids.length, () => ({ ...where(day, date, 1439), severity: 'critical', input: {}, expected: 'Уникальные id записей', actual: `${ids.length - new Set(ids).size} дублей`, source: 'domain/dates.ts uid()', fix: '' }));
      R.check('9 Safety', 'diary-finite', st.d.diary.every((e: DiaryEntry) => finite(e.nutrients.kcal) && e.nutrients.kcal >= 0), () => ({ ...where(day, date, 1439), severity: 'high', input: {}, expected: 'Калорийность записей конечна и неотрицательна', actual: st.d.diary.filter((e) => !(finite(e.nutrients.kcal) && e.nutrients.kcal >= 0)).map((e) => `${e.name}: ${e.nutrients.kcal}`).slice(0, 3).join(', '), source: 'domain/nutrition.ts nutrientsFor()', fix: '' }));
    }
    // Исключение «Не предлагать» соблюдается всегда (проверяется в checkCombo)
    if (memBefore) R.push(`heap-mb:day${day}`, process.memoryUsage().heapUsed / 1048576);
  }

  // Привычки и сочетания: что знает приложение в конце
  const hab = habits(st.d.diary, addDays(START, days - 1));
  R.push(`habits:${persona.id}`, hab.length);
  R.push(`diary-size:${persona.id}`, st.d.diary.length);
  spy.mockRestore();
  vi.useRealTimers();
  return { state: st, sundays };
}

// Персонализация ON/OFF и прочие метрики — в run.sim.ts
export const daysBetweenSafe = daysBetween;
