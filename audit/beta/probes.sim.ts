// Pre-Beta audit: точечные проверки известных слабостей (базовый замер — 1.42.0). Пишут факты в probes.json;
// с 1.44.0 в конце — список p0_checks (ok: true/false) для подтверждённых P0-багов аудита: повторяться они не должны.
// SIM=1 TZ=Europe/Moscow OUT=docs/audit/pre-beta/raw npx vitest run audit/beta/probes
import { mkdirSync, writeFileSync } from 'node:fs';
import { it, vi } from 'vitest';
import { logCombo } from '../../src/app/actions';
import { catalogProducts } from '../../src/data/catalog';
import { referenceProducts } from '../../src/data/reference';
import { emptyData } from '../../src/domain/data';
import { addDays, uid } from '../../src/domain/dates';
import { dayBudget, dayTotals, mealBudget } from '../../src/domain/day';
import { saveDish } from '../../src/domain/dishes';
import { addToFridge, lotSafety } from '../../src/domain/fridge';
import { recommendationStock } from '../../src/domain/pantry';
import { logUsual } from '../../src/app/actions';
import { usualMeal } from '../../src/domain/usualMeal';
import pkg from '../../package.json';
import { nutrientsFor, sumNutrients } from '../../src/domain/nutrition';
import { emptyPrefs } from '../../src/domain/prefs';
import { suggestTargets, estimateTdee } from '../../src/domain/targets';
import type { AppData, DiaryEntry, MealType, Profile } from '../../src/domain/types';
import { usualMealEntries } from '../../src/domain/usualMeal';
import { fridgeMap, generateCombos, generateVariants, type Ctx } from '../../src/recommend/engine';
import { comboHabits } from '../../src/recommend/habits';
import { PERSONAS } from './personas';

const OUT = process.env.OUT ?? 'docs/audit/pre-beta/raw';
const T = '2026-12-14';

it('probes', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${T}T19:00:00`));
  mkdirSync(OUT, { recursive: true });
  const products = catalogProducts();
  const all = new Map([...referenceProducts(), ...products].map((p) => [p.id, p]));
  const find = (id: string) => all.get(id);
  const profile = PERSONAS[0].profile;
  const R: Record<string, unknown> = {};
  const entry = (id: string, g: number, date: string, meal: MealType, extra: Partial<DiaryEntry> = {}): DiaryEntry => {
    const p = find(id)!;
    return { id: uid(), date, time: '14:00', meal, productId: id, name: p.name, grams: g, nutrients: nutrientsFor(p, g), approximate: false, source: 'catalog', ...extra };
  };
  const ctxOf = (diary: DiaryEntry[], fridge: AppData['fridge'] = [], prof: Profile = profile, hour = 19, habitsOff?: Record<string, string>): Ctx =>
    ({ products, profile: prof, prefs: emptyPrefs(), diary, fridge, today: T, hour, habitsOff });

  // ---------- «Как обычно» ----------
  const lunchA = (date: string) => [entry('av-497908', 270, date, 'lunch')];
  // 1. Один приём вчера — уже «как обычно»
  R.usual_single_meal_yesterday = usualMealEntries(lunchA(addDays(T, -1)), 'lunch', T, profile.calorieTarget).map((e) => e.name);
  // 2. Один приём 6 дней назад, привычки нет — всё равно предлагается
  R.usual_single_meal_6_days_ago = usualMealEntries(lunchA(addDays(T, -6)), 'lunch', T, profile.calorieTarget).map((e) => e.name);
  // 3. Настоящая привычка (8 разных дней за 3 недели, последний раз 9 дней назад) + один случайный обед вчера: предлагается случайный
  const habitDays = [-23, -21, -19, -17, -15, -13, -11, -9].map((k) => addDays(T, k));
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av-410039', 270, dd, 'lunch'), entry('av-304562', 140, dd, 'lunch')]), entry('av-371081', 220, addDays(T, -1), 'lunch')];
  R.usual_habit_vs_one_off = { offered: usualMealEntries(habitDiary, 'lunch', T, profile.calorieTarget).map((e) => e.name), comboHabits: comboHabits(habitDiary, T).map((h) => ({ keys: h.keys, days: h.days })) };
  // 4. Привычка «забыта» в «Памяти» (habitsOff на сочетание и продукты) — «Как обычно» на главном её всё равно предлагает
  const forgotDiary = [-5, -4, -3, -2, -1].map((k) => addDays(T, k)).flatMap((dd) => [entry('av-410039', 270, dd, 'lunch'), entry('av-304562', 140, dd, 'lunch')]);
  const off = { 'c:av-304562|av-410039': T, 'p:av-410039': T, 'p:av-304562': T };
  R.usual_after_forget = { habitsAfterForget: comboHabits(forgotDiary, T, undefined, undefined, undefined, off).length, usualOffered: usualMealEntries(forgotDiary, 'lunch', T, profile.calorieTarget, off).map((e) => e.name) };
  // 5. Принято из подсказки приложения один раз — неотличимо от своего обеда (в записи нет признака происхождения)
  {
    let d: AppData = { ...emptyData(), profile, prefs: emptyPrefs() } as AppData;
    vi.setSystemTime(new Date(`${addDays(T, -1)}T14:00:00`));
    const ctx = ctxOf([], [], profile, 14);
    const v = generateVariants({ ...ctx, today: addDays(T, -1) }, { situation: 'lunch', meal: 'lunch' }).variants[1];
    d = logCombo(d, v.items, 'lunch', find, addDays(T, -1), 'accepted');
    vi.setSystemTime(new Date(`${T}T14:00:00`));
    R.usual_from_app_recommendation = { recommendedYesterday: v.items.map((i) => find(i.productId)!.name), entrySources: d.diary.map((e) => e.source), offeredToday: usualMealEntries(d.diary, 'lunch', T, profile.calorieTarget).map((e) => e.name) };
    // 4 дня подряд принимал одну и ту же подсказку — это уже «Твоё привычное сочетание» (+14 к оценке)
    let d2: AppData = { ...emptyData(), profile, prefs: emptyPrefs() } as AppData;
    for (const k of [-6, -4, -2, -1]) d2 = logCombo(d2, v.items, 'lunch', find, addDays(T, k), 'accepted');
    const c2 = generateCombos(ctxOf(d2.diary, [], profile, 14), { situation: 'lunch', meal: 'lunch', limit: 200 });
    const same = c2.find((c) => c.items.map((i) => i.productId).sort().join() === v.items.map((i) => i.productId).sort().join());
    R.app_recommendation_becomes_habit = { comboHabits: comboHabits(d2.diary, T).map((h) => ({ keys: h.keys.map((k) => find(k)?.name), days: h.days })), reasons: same?.reasons ?? null };
  }
  // 6. Сохранённое «Моё блюдо» не участвует в «Как обычно»
  {
    let d: AppData = { ...emptyData(), profile, prefs: emptyPrefs() } as AppData;
    d = saveDish(d, 'Мой обед', [{ productId: 'av-410039', optId: 'g', count: 270, grams: 270 }, { productId: 'av-304562', optId: 'g', count: 140, grams: 140 }]);
    R.saved_dish_not_used_by_usual = { dishes: d.dishes!.length, offered: usualMealEntries(d.diary, 'lunch', T, profile.calorieTarget).length };
  }
  // 7. Неизвестная калорийность (быстрый ввод без продукта) считается 0: «обычный» приём и ккал на карточке
  {
    const unk: DiaryEntry = { id: uid(), date: addDays(T, -1), time: '20:00', meal: 'dinner', productId: null, name: 'шаурма большая', grams: null, nutrients: { kcal: 0, kcalUnknown: true, protein: 0, proteinUnknown: true, fat: null, carbs: null, fiber: null }, approximate: true, source: 'user' };
    const list = [unk, entry('av-582126', 150, addDays(T, -1), 'dinner')];
    const offered = usualMealEntries(list, 'dinner', T, profile.calorieTarget);
    R.usual_unknown_kcal = { offered: offered.map((e) => e.name), cardKcal: Math.round(offered.reduce((s, e) => s + e.nutrients.kcal, 0)) };
  }
  // ---------- Неизвестные значения ----------
  {
    const unk: DiaryEntry = { id: uid(), date: T, time: '13:00', meal: 'lunch', productId: null, name: 'бизнес-ланч', grams: null, nutrients: { kcal: 0, kcalUnknown: true, protein: 0, proteinUnknown: true, fat: null, carbs: null, fiber: null }, approximate: true, source: 'user' };
    const known = entry('av-238004', 500, T, 'lunch');
    const b1 = dayBudget(profile, [unk], T, 19), b2 = dayBudget(profile, [known], T, 19), b0 = dayBudget(profile, [], T, 19);
    const dinner = (diary: DiaryEntry[]) => { const v = generateVariants(ctxOf(diary), { situation: 'dinner', meal: 'dinner' }).variants; return v.map((x) => Math.round(x.kcal)); };
    R.unknown_kcal_budget = {
      nothingLogged: { kcalLeft: b0.kcalLeft, dinnerTarget: Math.round(mealBudget(profile, b0, 'dinner').kcal), variants: dinner([]) },
      unknownLunch: { kcalLeft: b1.kcalLeft, dinnerTarget: Math.round(mealBudget(profile, b1, 'dinner').kcal), variants: dinner([unk]) },
      knownLunch1073kcal: { kcalLeft: b2.kcalLeft, dinnerTarget: Math.round(mealBudget(profile, b2, 'dinner').kcal), variants: dinner([known]) },
      dayTotalsUnknown: dayTotals([unk], T),
    };
    const az = products.filter((p) => p.store === 'azbuka');
    R.catalog_unknowns = { azbuka: az.length, fiberNull: az.filter((p) => p.per100.fiber == null).length, fatNull: az.filter((p) => p.per100.fat == null).length, carbsNull: az.filter((p) => p.per100.carbs == null).length, priceNull: az.filter((p) => p.price == null).length, venueProducts: products.filter((p) => p.venue).length, venueProteinNull: products.filter((p) => p.venue && p.per100.protein == null).length };
    const s = sumNutrients([nutrientsFor(find('av-238004')!, 300), nutrientsFor(find('av-371081')!, 220)]);
    R.sum_fiber_partial = { fiber: s.fiber, fiberPartial: s.fiberPartial };
  }
  // ---------- Сроки и остатки ----------
  {
    const yog = find('av-391949')!; // йогурт: у молочного приложение срок само не ставит
    let fr = addToFridge([], yog, 1, addDays(T, -14));
    fr = fr.map((f) => ({ ...f, remainingGrams: 90, opened: true, openedAt: addDays(T, -12) }));
    const m = fridgeMap(fr, T);
    const snack = generateVariants(ctxOf([], fr, profile, 16), { situation: 'snack', meal: 'snack' }).variants;
    // 1.44.0: подсказки видят запасы через recommendationStock (как store.tsx)
    const safe = recommendationStock({ fridge: fr, pantry: [] }, find, T);
    const snackSafe = generateVariants(ctxOf([], safe, profile, 16), { situation: 'snack', meal: 'snack' }).variants;
    R.opened_dairy_without_date = { expiresAt: fr[0].expiresAt, inFridgeMap: m.has(yog.id), suggestedFromFridgeRawStock: snack.filter((v) => v.fromFridge.includes(yog.id)).map((v) => v.items.map((i) => find(i.productId)!.name)),
      lotSafety: lotSafety(fr[0], yog, T), inRecommendationStock: safe.length, suggestedFromFridge: snackSafe.filter((v) => v.fromFridge.includes(yog.id)).map((v) => v.items.map((i) => find(i.productId)!.name)) };
    const meal = find('av-497908')!; // готовое блюдо: примерный срок 3 дня от покупки
    let fm = addToFridge([], meal, 1, addDays(T, -2));
    fm = fm.map((f) => ({ ...f, remainingGrams: 135, opened: true, openedAt: addDays(T, -2) }));
    R.opened_ready_meal = { expiresAt: fm[0].expiresAt, approx: fm[0].expiresApprox, inFridgeMap: fridgeMap(fm, T).has(meal.id), shelfLife: meal.shelfLife ?? null };
    const withShelf = products.filter((p) => p.store === 'azbuka' && p.shelfLife?.unopenedHours != null);
    const withOpened = products.filter((p) => p.store === 'azbuka' && p.shelfLife?.openedHours != null);
    R.shelf_life_coverage = { azbuka: products.filter((p) => p.store === 'azbuka').length, unopenedKnown: withShelf.length, openedKnown: withOpened.length, dairyNoApprox: products.filter((p) => p.store === 'azbuka' && p.role === 'dairy' && p.shelfLife?.unopenedHours == null).length };
  }
  // ---------- Цели ----------
  {
    const grid: unknown[] = [];
    for (const sex of ['male', 'female'] as const) for (const age of [22, 45, 70]) for (const [h, w, gw] of [[160, 50, 50], [165, 62, 58], [175, 80, 72], [182, 115, 92], [170, 140, 100]] as const) for (const activity of ['low', 'moderate', 'very_high'] as const) for (const mode of ['lose', 'maintain'] as const) {
      const p = { sex, age, heightCm: h, currentWeight: w, goalWeight: mode === 'maintain' ? w : gw, activity, mode, whoopAvgKcal: null };
      const t = suggestTargets(p);
      const tdee = estimateTdee(p);
      // 1.45+: для части профилей цель не рассчитывается (недовес, пожилой возраст при обычном весе и т. п.)
      if (!t) { grid.push({ sex, age, h, w, activity, mode, kcal: null, reason: 'не рассчитывается' }); continue; }
      grid.push({ sex, age, h, w, activity, mode, bmi: Math.round(w / (h / 100) ** 2 * 10) / 10, tdee: Math.round(tdee), kcal: t.calorieTarget, deficitPct: Math.round((1 - t.calorieTarget / tdee) * 100), proteinMin: t.proteinMin, proteinMax: t.proteinMax, proteinPerKgActual: Math.round(t.proteinMin / w * 100) / 100, proteinKcalShare: Math.round(((t.proteinMin + t.proteinMax) / 2 * 4) / t.calorieTarget * 100), fiber: t.fiberTarget });
    }
    R.targets_grid = grid;
  }
  // ---------- P0 после аудита: каждый подтверждённый баг — проверка «больше не повторяется» ----------
  {
    const P = R as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const checks: { id: string; bug: string; ok: boolean; detail: unknown }[] = [];
    const add = (id: string, bug: string, ok: boolean, detail: unknown) => checks.push({ id, bug, ok, detail });
    add('usual-single-yesterday', 'один приём вчера предлагался как «Как обычно»', P.usual_single_meal_yesterday.length === 0, P.usual_single_meal_yesterday);
    add('usual-single-6d', 'один приём 6 дней назад предлагался', P.usual_single_meal_6_days_ago.length === 0, P.usual_single_meal_6_days_ago);
    add('usual-habit-displaced', 'настоящая привычка (8 дней) вытеснялась разовым обедом вчера',
      P.usual_habit_vs_one_off.offered.length > 0 && !P.usual_habit_vs_one_off.offered.some((n: string) => /пельмен/i.test(n)) && P.usual_habit_vs_one_off.offered.length === 2, P.usual_habit_vs_one_off.offered);
    add('usual-after-forget', '«Забыть» не убирало «Как обычно»', P.usual_after_forget.usualOffered.length === 0, P.usual_after_forget);
    add('usual-from-app-rec', 'принятая один раз подсказка приложения предлагалась как «обычно»', P.usual_from_app_recommendation.offeredToday.length === 0, P.usual_from_app_recommendation);
    add('app-rec-becomes-habit', '4 принятия подсказки становились «Твоим привычным сочетанием» (+14)',
      P.app_recommendation_becomes_habit.comboHabits.length === 0 && !(P.app_recommendation_becomes_habit.reasons ?? []).some((r: string) => /привычн/i.test(r)), P.app_recommendation_becomes_habit);
    // неизвестная калорийность в «Как обычно»: привычка из 3 дней с шаурмой — карточка знает, что ккал неизвестны
    {
      const unk = (n: number): DiaryEntry => ({ id: uid(), date: addDays(T, -n), time: '20:00', meal: 'dinner', productId: null, name: 'шаурма большая', grams: null, nutrients: { kcal: 0, kcalUnknown: true, protein: 0, proteinUnknown: true, fat: null, carbs: null, fiber: null }, approximate: true, source: 'user', origin: 'independent' });
      const list = [6, 4, 2].flatMap((n) => [unk(n), { ...entry('av-582126', 150, addDays(T, -n), 'dinner'), time: '20:00', origin: 'independent' as const }]);
      const u = usualMeal(list, 'dinner', T, profile.calorieTarget);
      add('usual-unknown-kcal', '«Как обычно» показывал 178 ккал за приём с неизвестной калорийностью', !!u && u.kcalUnknown === true, u ? { kcalKnownPart: Math.round(u.kcal), kcalUnknown: u.kcalUnknown } : null);
    }
    const ub = P.unknown_kcal_budget;
    add('unknown-kcal-enlarges-dinner', 'после обеда с неизвестной калорийностью цель ужина росла (738 при 615 без записей)',
      ub.unknownLunch.dinnerTarget <= ub.nothingLogged.dinnerTarget, { nothingLogged: ub.nothingLogged.dinnerTarget, unknownLunch: ub.unknownLunch.dinnerTarget, knownLunch: ub.knownLunch1073kcal.dinnerTarget });
    add('opened-dairy-recommended', 'открытый йогурт 12 дней без даты предлагался из холодильника', P.opened_dairy_without_date.suggestedFromFridge.length === 0 && P.opened_dairy_without_date.lotSafety !== 'ok', { lotSafety: P.opened_dairy_without_date.lotSafety });
    // «Как обычно» списывает запасы и отменяется одним действием
    {
      const lot = addToFridge([], find('av-410039')!, 1, addDays(T, -1), addDays(T, 2));
      let dd: AppData = { ...emptyData(), profile, prefs: emptyPrefs(), fridge: lot } as AppData;
      const hist = [6, 4, 2].flatMap((n) => [{ ...entry('av-410039', 270, addDays(T, -n), 'lunch'), origin: 'independent' as const }]);
      dd = { ...dd, diary: hist };
      const u = usualMeal(dd.diary, 'lunch', T, profile.calorieTarget)!;
      const after = logUsual(dd, u.entries, 'lunch', find, T);
      const left = after.fridge.filter((f) => f.productId === 'av-410039').reduce((s2, f) => s2 + f.remainingGrams, 0);
      add('usual-no-fridge-deduction', '«Как обычно» не списывал продукты из холодильника', left < lot[0].remainingGrams, { before: lot[0].remainingGrams, after: left, origin: after.diary.filter((e) => e.date === T).map((e) => e.origin) });
    }
    const perch = find('av-238049')!;
    const np = nutrientsFor(perch, 325);
    add('bone-in-protein', 'окунь 325 г брутто показывал белок по весу с костями (65 г)', np.protein < 40, { protein325g: Math.round(np.protein), edibleShare: perch.edibleShare ?? null });
    R.p0_checks = { version: pkg.version, passed: checks.filter((c) => c.ok).length, total: checks.length, checks };
  }
  writeFileSync(`${OUT}/probes.json`, JSON.stringify(R, null, 1));
  vi.useRealTimers();
}, 600_000);
