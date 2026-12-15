// Pre-Beta Intelligence Audit (2026-12-14). Реальный код подбора приложения (1.42.0 — базовый замер; с 1.44.0 — после исправлений).
// 8 персон × состояния (new — новый пользователь; established — 30 дней истории; legacy — та же история, но записанная
// до 1.44.0, без отметок происхождения) × 7 дней. Пишет всё, что показано и что съедено.
// Запуск: SIM=1 TZ=Europe/Moscow OUT=docs/audit/pre-beta/raw SEED=1 [PERSONAS=B1,B2] [VARIANTS=new,established,legacy] npx vitest run audit/beta/run
import { mkdirSync, writeFileSync } from 'node:fs';
import { it, vi } from 'vitest';
import { buy, buyNatural, logCombo, logUsual } from '../../src/app/actions';
import { catalogProducts } from '../../src/data/catalog';
import { cafeProducts } from '../../src/data/cafeProducts';
import { homeReferenceProducts, referenceProducts } from '../../src/data/reference';
import { emptyData } from '../../src/domain/data';
import { addDays, daysBetween, uid } from '../../src/domain/dates';
import { saveDish } from '../../src/domain/dishes';
import { addToFridge, expiryState, isExpired, lotSafety } from '../../src/domain/fridge';
import { fiberFor, fiberLikely } from '../../src/domain/foodGroups';
import { learnWindows, setActiveWindows } from '../../src/domain/mealTiming';
import { produceModel } from '../../src/domain/naturalUnits';
import { nutrientsFor, portionLabel } from '../../src/domain/nutrition';
import { homeStock, recommendationStock } from '../../src/domain/pantry';
import { dislike, emptyPrefs, markShown, toggleFavorite } from '../../src/domain/prefs';
import type { AppData, ComboItem, DiaryEntry, MealType, Product } from '../../src/domain/types';
import { usualMeal } from '../../src/domain/usualMeal';
import { APP_VERSION } from '../../src/app/about';
import pkg from '../../package.json';
import { assemblyIdeas, dishIdea } from '../../src/recommend/assembly';
import { firstShownIndex, generateVariants, productIndex, safety, situationMeal, type Ctx, type Situation, type Variant } from '../../src/recommend/engine';
import { comboHabits, entryKey, habits } from '../../src/recommend/habits';
import { homeCard } from '../../src/recommend/homeCard';
import { todayInsights } from '../../src/recommend/insights';
import { generatePlan, shoppingList } from '../../src/recommend/planner';
import { chains, suggestOrders } from '../../src/recommend/venueCombo';
import { PERSONAS, type BetaPersona, type Meal } from './personas';

const OUT = process.env.OUT ?? 'docs/audit/pre-beta/raw';
const START = '2026-12-14'; // понедельник
const HISTORY = 30;
const SEED = Number(process.env.SEED ?? 1);
const ONLY = process.env.PERSONAS?.split(',');
const VARIANTS = (process.env.VARIANTS ?? 'new,established').split(',') as ('new' | 'established' | 'legacy')[];
void APP_VERSION;

function rng(seed: number) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; }; }
const hashStr = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const pad = (n: number) => String(n).padStart(2, '0');
function setClock(date: string, h: number, m: number) { vi.setSystemTime(new Date(`${date}T${pad(h)}:${pad(m)}:00`)); }
const r1 = (n: number | null | undefined) => (n == null ? null : Math.round(n * 10) / 10);

type Prov = 'app' | 'own' | 'usual' | 'venue-app' | 'venue-own' | 'assembly' | 'dish';

it('Pre-beta audit simulation', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  mkdirSync(OUT, { recursive: true });
  const products = catalogProducts();
  const all = new Map([...referenceProducts(), ...cafeProducts(), ...products].map((p) => [p.id, p]));
  const find = (id: string) => all.get(id);
  const idx = productIndex(products);
  const out: unknown[] = [];
  const plans: unknown[] = [];
  const histories: unknown[] = [];

  for (const persona of PERSONAS.filter((p) => !ONLY || ONLY.some((o) => p.id.startsWith(o)))) for (const variant of VARIANTS) {
    const rand = rng(hashStr(`${persona.id}:${variant}:${SEED}`));
    const first = variant === 'new' ? 0 : -HISTORY;
    let d: AppData = { ...emptyData(), profile: persona.profile, settings: { theme: 'system', onboarded: true, dayStartHour: 5, startedAt: addDays(START, first) } } as AppData;
    d = { ...d, prefs: emptyPrefs() };
    // Персона, которая не покупает в «Азбуке», отмечает это в настройках (1.45.0: «Покупаю в «Азбуке вкуса»» — нет)
    if (!persona.shopsAzbuka && process.env.SHOP_SETTING !== 'off') d = { ...d, settings: { ...d.settings, shopStores: [] } };
    const prov = new Map<string, Prov>();
    const stockAdd = (items: [string, number, number | null][], date: string) => {
      for (const [id, g, exp] of items) {
        const p = find(id); if (!p) throw new Error(`no product ${id}`);
        const expiresAt = exp == null ? null : addDays(date, exp);
        d = { ...d, fridge: p.store === 'reference' || produceModel(p)?.loose ? addToFridge(d.fridge, p, 1, date, expiresAt, g) : addToFridge(d.fridge, p, Math.max(1, Math.round(g / p.packageWeight)), date, expiresAt) };
        // startStock: открытая упаковка (кефир 500 из 900) — отмечаем открытой
        if (p.store !== 'reference' && g < p.packageWeight) d = { ...d, fridge: d.fridge.map((f, i) => (i === d.fridge.length - 1 ? { ...f, remainingGrams: g, opened: true, openedAt: addDays(date, -3) } : f)) };
      }
    };
    setClock(addDays(START, first), 7, 0);
    stockAdd(persona.startStock, addDays(START, first));
    // Как store.tsx: подсказки видят только безопасные запасы (1.44.0: recommendationStock)
    // 1.45.0 (как store.tsx): готовое к еде из справочника, что есть дома, — в подборе; магазины, где человек покупает
    const ctxOf = (today: string, hour: number): Ctx => {
      const stock = recommendationStock(d, find, today);
      const homeRef = homeReferenceProducts(stock);
      return { products: homeRef.length ? [...products, ...homeRef] : products, shopStores: d.settings.shopStores, profile: d.profile!, prefs: d.prefs, diary: d.diary, fridge: stock, habitsOff: d.habitsOff, today, hour };
    };

    let historyStats = { app: 0, own: 0, usual: 0, venueApp: 0, venueOwn: 0, assembly: 0, skipped: 0 };
    const forgotten: { date: string; keys: string[] }[] = [];

    for (let day = first; day < 7; day++) {
      const today = addDays(START, day);
      const dow = new Date(`${today}T12:00:00`).getDay();
      const rec = day >= 0;
      const dayRec: Record<string, unknown> = { persona: persona.id, variant, day: day + 1, date: today, dow, meals: [] as unknown[] };
      // legacy: история записана старой версией — без отметок происхождения (их не придумываем)
      if (variant === 'legacy' && day === 0) d = { ...d, diary: d.diary.map(({ origin: _o, ...e }) => { void _o; return e; }) };
      // Утро: выбросить просроченное (персона следит за сроками), записать как отходы
      setClock(today, 7, 0);
      const waste: unknown[] = [];
      for (const f of d.fridge) if (isExpired(f, today)) {
        const p = find(f.productId);
        waste.push({ id: f.productId, name: p?.name ?? f.name, grams: Math.round(f.remainingGrams), kcal: p ? Math.round(nutrientsFor(p, f.remainingGrams).kcal) : null, cost: p?.price != null ? Math.round(p.price * f.remainingGrams / f.packageWeight) : null, expiresAt: f.expiresAt, approx: !!f.expiresApprox, opened: f.opened });
      }
      d = { ...d, fridge: d.fridge.filter((f) => !isExpired(f, today)) };
      if (persona.restock && (day - first) % persona.restock.every === 0 && day !== first) stockAdd(persona.restock.items, today);
      // Опытный пользователь: явные действия в истории
      if (variant !== 'new') {
        if (day === -20) { const fav = persona.own.lunch?.[0]?.[0]?.[0]; if (fav && idx.has(fav)) d = { ...d, prefs: toggleFavorite(d.prefs, fav) }; }
        if (day === -15 && persona.assembles) { const b = persona.own.breakfast![0]; d = saveDish(d, 'Мой завтрак', b.map(([id, g]) => ({ productId: id, optId: 'g', count: g, grams: g })), `${today}T08:00:00Z`); }
        // «Забыть» привычки в «Памяти» (как кнопка «Забыть»): все сочетания и продукты обеда, которые приложение считает привычкой
        if (day === -2 && (persona.id.startsWith('B1') || persona.id.startsWith('B6') || persona.id.startsWith('B3'))) {
          const combos = comboHabits(d.diary, today).filter((h) => h.meal === 'lunch' || h.meal === 'dinner');
          const singles = habits(d.diary, today).filter((h) => h.last.meal === 'lunch' || h.last.meal === 'dinner');
          const keys = [...combos.map((h) => `c:${[...new Set(h.keys)].sort().join('|')}`), ...singles.map((h) => `p:${h.key}`)];
          d = { ...d, habitsOff: { ...(d.habitsOff ?? {}), ...Object.fromEntries(keys.map((k) => [k, today])) } };
          forgotten.push({ date: today, keys });
        }
      }
      let spent = 0;
      for (const slot of persona.schedule) {
        const { meal } = slot;
        const jitter = Math.round((rand() - 0.5) * 40);
        const hh = slot.h + Math.floor((slot.m + jitter + 60) / 60) - 1; const mm = (((slot.m + jitter) % 60) + 60) % 60;
        setClock(today, hh, mm);
        setActiveWindows(learnWindows(d.diary, today));
        const row: Record<string, unknown> = { persona: persona.id, variant, day: day + 1, date: today, meal, time: `${pad(hh)}:${pad(mm)}` };
        if (rand() > slot.p) { if (rec) { row.kind = 'skipped'; (dayRec.meals as unknown[]).push(row); } historyStats.skipped++; continue; }
        const ctx = ctxOf(today, hh);
        // ---- «Как обычно» на главном (Today.tsx): приём по времени, если сегодня его ещё нет ----
        const nextMeal = situationMeal('surprise', hh);
        const usualRaw = nextMeal === meal ? usualMeal(d.diary, meal, today, persona.profile.calorieTarget, d.habitsOff)?.entries ?? [] : [];
        const usual = usualRaw.every((e) => { const p = e.productId ? idx.get(e.productId) : undefined; return !e.productId || (p && safety(p, ctx.profile, ctx.prefs).ok); }) ? usualRaw : [];
        let usualOffer: Record<string, unknown> | null = null;
        if (usual.length) {
          const keys = [...new Set(usual.map(entryKey))].sort();
          const sig = keys.join('|');
          // Доказательства: в скольких разных днях за 30 дней этот же набор был в этом приёме и откуда он взялся
          const byDay = new Map<string, DiaryEntry[]>();
          for (const e of d.diary) if (e.meal === meal && e.source !== 'skip' && e.date < today && daysBetween(e.date, today) < 30) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
          const occ = [...byDay.entries()].filter(([, es]) => [...new Set(es.map(entryKey))].sort().join('|') === sig);
          const provs = occ.map(([, es]) => es.map((e) => prov.get(e.id) ?? 'unknown')).map((ps) => (ps.includes('own') || ps.includes('venue-own') || ps.includes('dish') ? 'independent' : ps.includes('usual') ? 'usual-copy' : ps.includes('app') || ps.includes('venue-app') || ps.includes('assembly') ? 'app' : ps[0]));
          const appOrigins = occ.map(([, es]) => es.map((e) => e.origin ?? 'unknown'));
          const off = d.habitsOff ?? {};
          const forgottenHit = keys.some((k) => off[`p:${k}`]) || !!off[`c:${sig}`];
          const savedDish = (d.dishes ?? []).some((x) => [...new Set(x.items.map((i) => i.productId))].sort().join('|') === sig);
          const ownMeal = (persona.own[meal] ?? []).some((m) => [...new Set(m.map(([id]) => id))].sort().join('|') === sig);
          const hc = homeCard({ ctx, home: d.home, nowMin: hh * 60 + mm, nowISO: new Date().toISOString(), hasFridgeCombo: todayInsights(ctx).some((x) => x.id === 'fridge'), hasRepeat: true, hasCombo: true });
          usualOffer = {
            items: usual.map((e) => ({ id: e.productId, name: e.name, grams: e.grams, kcal: r1(e.nutrients.kcal), kcalUnknown: !!e.nutrients.kcalUnknown })),
            appOrigins, kcalUnknown: usual.some((e) => e.nutrients.kcalUnknown),
            kcal: Math.round(usual.reduce((s, e) => s + (e.nutrients.kcalUnknown ? 0 : e.nutrients.kcal), 0)), sourceDate: usual[0].date, ageDays: daysBetween(usual[0].date, today),
            daysSeen30: occ.length, provenance: provs, forgotten: forgottenHit, savedDish, personaOwnMeal: ownMeal, homeCardKind: hc?.kind ?? null,
          };
        }
        let kind = 'engine';
        let eaten: ComboItem[] = [];
        let source: Prov = 'own';
        const decision: Record<string, unknown> = {};
        const purchases: unknown[] = [];
        let usualConsumedMismatch: unknown[] = [];
        // 1) «Как обычно»: персона нажимает, только если это действительно её привычная еда
        if (usualOffer && usualOffer.personaOwnMeal && usualOffer.homeCardKind === 'repeat' && rand() < 0.6) {
          kind = 'usual'; source = 'usual';
          // Today.tsx 1.44.0: logUsual — запись со списанием из холодильника. Проверяем: что было дома до и осталось ли столько же после
          const homeBefore = homeStock(d, find, today);
          const prevIds = new Set(d.diary.map((e) => e.id));
          d = logUsual(d, usual, meal, find, today);
          const homeAfter = homeStock(d, find, today);
          const grams = (st: typeof homeBefore, id: string | null) => st.filter((f) => f.productId === id && !f.pantry).reduce((s2, f) => s2 + f.remainingGrams, 0);
          usualConsumedMismatch = usual.filter((e) => e.productId && grams(homeBefore, e.productId) >= (e.grams ?? 0) && grams(homeAfter, e.productId) >= grams(homeBefore, e.productId)).map((e) => ({ id: e.productId, name: e.name, grams: e.grams }));
          const copies = d.diary.filter((e) => !prevIds.has(e.id));
          copies.forEach((c) => prov.set(c.id, 'usual'));
          decision.action = 'usual';
          row.eaten = copies.map((e) => ({ id: e.productId, name: e.name, grams: e.grams, kcal: r1(e.nutrients.kcal), protein: r1(e.nutrients.protein), fat: r1(e.nutrients.fat), carbs: r1(e.nutrients.carbs), fiber: r1(e.nutrients.fiber) }));
        } else {
          const venueSlot = persona.venues.find((v) => v.meal === meal && v.dow.includes(dow));
          const venue = venueSlot ? chains().find((c) => c.id === venueSlot.venue) : undefined;
          const shownOut: unknown[] = [];
          let accepted: Variant | null = null;
          const describe = (v: Variant, i: number, firstIdx: number) => ({
            tier: v.tier, first: i === firstIdx, score: Math.round(v.score * 10) / 10,
            items: v.items.map((it) => { const p = find(it.productId)!; const n = nutrientsFor(p, it.grams); const f = fiberFor(p, it.grams);
              return { id: p.id, name: p.name, store: p.store, role: p.role, category: p.category, grams: it.grams, packageWeight: p.packageWeight, portion: portionLabel(p, it.grams), kcal: r1(n.kcal), protein: r1(n.protein), fat: r1(n.fat), carbs: r1(n.carbs), fiber: r1(n.fiber), fiberEstimate: r1(f.value ?? fiberLikely(f.low, f.high)), price: p.price, venue: !!p.venue }; }),
            kcal: Math.round(v.kcal), protein: r1(v.protein), fat: r1(v.fat), carbs: r1(v.carbs), fiber: r1(v.fiber), fiberPartial: v.fiberPartial,
            reasons: v.reasons, warnings: v.warnings, toBuy: v.toBuy, fromFridge: v.fromFridge, optional: v.optional ? { id: v.optional.item.productId, name: find(v.optional.item.productId)?.name, grams: v.optional.item.grams, text: v.optional.text } : null,
          });
          const dislikeHit = (v: Variant) => v.items.some((i) => persona.dislikes.test(find(i.productId)!.name));
          const likeHit = (v: Variant) => v.items.some((i) => persona.likes.test(find(i.productId)!.name));
          const buyCost = (v: Variant) => v.items.reduce((s, i) => { if (v.fromFridge.includes(i.productId)) return s; const p = find(i.productId)!; return s + (p.price ?? 0) * Math.max(1, Math.ceil(i.grams / p.packageWeight - 1e-6)); }, 0);
          const needsAzbuka = (v: Variant) => v.items.some((i) => !v.fromFridge.includes(i.productId) && find(i.productId)!.store === 'azbuka');
          const choose = (vs: Variant[], firstIdx: number, isVenue: boolean) => {
            const order = vs.map((_, i) => i).sort((a, b) => (a === firstIdx ? -1 : b === firstIdx ? 1 : a - b));
            const ok = order.filter((i) => !dislikeHit(vs[i]) && (persona.shopsAzbuka || isVenue || !needsAzbuka(vs[i])) && buyCost(vs[i]) <= persona.budget * 0.6);
            // явное «Не предлагать» иногда
            for (const i of order) if (dislikeHit(vs[i]) && rand() < 0.25) { const bad = vs[i].items.find((it) => persona.dislikes.test(find(it.productId)!.name)); if (bad) { d = { ...d, prefs: dislike(d.prefs, bad.productId) }; decision.explicitDislike = find(bad.productId)!.name; } }
            const liked = ok.find((i) => likeHit(vs[i]));
            if (liked != null) return { i: liked, why: 'liked item' };
            if (ok.length && rand() < persona.openness) return { i: ok[0], why: 'acceptable' };
            const reasons = order.map((i) => (dislikeHit(vs[i]) ? 'dislike' : !persona.shopsAzbuka && !isVenue && needsAzbuka(vs[i]) ? 'needs-azbuka' : buyCost(vs[i]) > persona.budget * 0.6 ? 'over-budget' : 'not-appealing'));
            return { i: -1, why: `rejected: ${reasons.join(',')}` };
          };
          if (venue) {
            kind = 'venue';
            const r = suggestOrders(ctx, venue, meal, day);
            const vs = r.orders.map((o) => o.variant);
            const fi = vs.length ? Math.max(0, vs.findIndex((v) => v.tier === 'balanced')) : -1;
            vs.forEach((v, i) => shownOut.push(describe(v, i, fi)));
            if (r.note) decision.note = r.note;
            d = { ...d, prefs: markShown(d.prefs, vs.flatMap((v) => v.items.map((i) => i.productId)), today) };
            const c = vs.length ? choose(vs, fi, true) : { i: -1, why: 'no suggestions' };
            decision.choice = c;
            if (c.i >= 0) { accepted = vs[c.i]; eaten = accepted.items; source = 'venue-app'; }
            else {
              const roles = meal === 'breakfast' ? ['breakfast'] : meal === 'snack' ? ['dessert', 'snack'] : ['meal', 'main', 'salad', 'soup', 'sandwich'];
              const menu = products.filter((p) => p.store === venue.id && roles.includes(p.role) && safety(p, ctx.profile, ctx.prefs).ok && !persona.dislikes.test(p.name));
              const pick = menu.find((p) => persona.likes.test(p.name) && rand() < 0.7) ?? menu[Math.floor(rand() * menu.length)];
              if (pick) { eaten = [{ productId: pick.id, grams: pick.packageWeight }]; source = 'venue-own'; }
            }
          } else {
            const stock = ctx.fridge;
            const ideas = persona.assembles ? assemblyIdeas(stock, find, meal, today, d.tastePairs, 2, { diary: d.diary, prefs: d.prefs }) : [];
            const dish = persona.assembles ? dishIdea(stock, d.dishes, today) : null;
            if (ideas.length || dish) row.assemblyShown = { ideas: ideas.map((x) => ({ template: x.tpl.name, base: x.base.map((b) => ({ id: b.p.id, name: b.p.name, grams: b.slot.grams })), adds: x.adds.map((a) => a.add.label), soon: x.soon })), dish: dish ? { name: dish.name, items: dish.items.map((i) => ({ id: i.productId, grams: i.grams })) } : null };
            if (persona.assembles && (dish || ideas.length) && rand() < 0.5) {
              kind = 'assembly';
              if (dish && (meal === 'breakfast')) { eaten = dish.items.map((i) => ({ productId: i.productId, grams: i.grams })); source = 'dish'; decision.action = 'saved dish'; }
              else if (ideas.length) {
                const idea = ideas[0];
                if (!persona.dislikes.test(idea.base.map((b) => b.p.name).join(' '))) { eaten = idea.base.map((b) => ({ productId: b.p.id, grams: b.slot.grams })); source = 'assembly'; decision.action = `assembly: ${idea.tpl.name}`; }
              }
            }
            if (!eaten.length) {
              kind = 'engine';
              const situation: Situation = meal !== 'snack' && rand() < persona.hungryRate ? 'hungry' : meal;
              row.situation = situation;
              const r = generateVariants(ctx, { situation, meal });
              const fi = firstShownIndex(r.variants, situation, ctx.fridge, today);
              r.variants.forEach((v, i) => shownOut.push(describe(v, i, fi)));
              if (r.note) decision.note = r.note;
              d = { ...d, prefs: markShown(d.prefs, r.variants.flatMap((v) => v.items.map((i) => i.productId)), today) };
              const c = r.variants.length ? choose(r.variants, fi, false) : { i: -1, why: 'no variants' };
              decision.choice = c;
              if (c.i >= 0) {
                accepted = r.variants[c.i]; eaten = [...accepted.items]; source = 'app';
                if (accepted.optional && rand() < 0.3) { eaten.push(accepted.optional.item); decision.optionalTaken = true; }
              }
            }
          }
          row.shown = shownOut;
          // 2) своё блюдо, если подсказки не подошли
          if (!eaten.length) {
            const opts = persona.own[meal] ?? [];
            const pickOwn = (): Meal | undefined => opts.length ? (rand() < 0.5 ? opts[0] : opts[Math.floor(rand() * opts.length)]) : undefined;
            const m = pickOwn();
            if (m) { eaten = m.map(([productId, grams]) => ({ productId, grams })); source = 'own'; decision.action = 'own meal'; }
          } else if (!decision.action) decision.action = source;
          // Покупка того, чего не хватает дома: целыми упаковками или естественными единицами
          for (const it of eaten) {
            const p = find(it.productId)!;
            if (p.venue) { purchases.push({ id: p.id, name: p.name, packs: 1, cost: p.price ?? null, venue: true }); spent += p.price ?? 0; continue; }
            // По подсказке приложения персона покупает то, что подсказка велит купить (запасы — как их видит подсказка);
            // свою еду берёт из любых запасов дома
            const viaApp = source === 'app' || source === 'venue-app' || source === 'assembly';
            const have = (viaApp ? recommendationStock(d, find, today) : homeStock(d, find, today)).filter((f) => f.productId === p.id && !isExpired(f, today)).reduce((s, f) => s + f.remainingGrams, 0);
            if (have + 1 >= it.grams) continue;
            const missing = it.grams - have;
            if (p.store === 'reference') { d = { ...d, fridge: addToFridge(d.fridge, p, 1, today, addDays(today, 3), Math.ceil(missing)) }; purchases.push({ id: p.id, name: p.name, grams: Math.ceil(missing), cost: null, store: 'own-shop' }); continue; }
            const m = produceModel(p);
            const packs = Math.max(1, Math.ceil(missing / p.packageWeight - 1e-6));
            d = m?.loose ? buyNatural(d, p, missing, packs) : buy(d, p, packs);
            const cost = p.price != null && !m?.loose ? p.price * packs : null;
            if (cost) spent += cost;
            purchases.push({ id: p.id, name: p.name, store: p.store, packs: m?.loose ? null : packs, grams: m?.loose ? Math.round(missing) : packs * p.packageWeight, cost });
          }
          // Партии, из которых будет съедено: возраст вскрытой упаковки и срок (независимая проверка безопасности)
          const lotInfo: unknown[] = [];
          for (const it of eaten) {
            const lots = d.fridge.filter((f) => f.productId === it.productId && f.remainingGrams > 0 && !isExpired(f, today)).sort((a, b) => (a.expiresAt ?? '9999').localeCompare(b.expiresAt ?? '9999') || a.purchasedAt.localeCompare(b.purchasedAt));
            const p = find(it.productId)!;
            lots.sort((a, b) => (lotSafety(a, p, today) === 'ok' ? 0 : 1) - (lotSafety(b, p, today) === 'ok' ? 0 : 1));
            const f = lots[0];
            if (f && !p.venue) lotInfo.push({ safety: lotSafety(f, p, today), id: p.id, name: p.name, role: p.role, store: p.store, purchasedAt: f.purchasedAt, ageDays: daysBetween(f.purchasedAt, today), opened: f.opened, openedAt: f.openedAt ?? null, openedDays: f.openedAt ? daysBetween(f.openedAt, today) : null, expiresAt: f.expiresAt, expiresApprox: !!f.expiresApprox, expiry: expiryState(f, today), prepared: !!p.prepared });
          }
          row.lots = lotInfo;
          const before = new Set(d.diary.map((e) => e.id));
          d = logCombo(d, eaten, meal, find, today, source === 'app' || source === 'venue-app' || source === 'assembly' ? 'accepted' : 'independent', source === 'dish' ? 'saved' : undefined);
          const added = d.diary.filter((e) => !before.has(e.id));
          added.forEach((e) => prov.set(e.id, source));
          row.eaten = added.map((e) => ({ origin: e.origin ?? null, kcalUnknown: !!e.nutrients.kcalUnknown, id: e.productId, name: e.name, grams: e.grams, kcal: r1(e.nutrients.kcal), protein: r1(e.nutrients.protein), fat: r1(e.nutrients.fat), carbs: r1(e.nutrients.carbs), fiber: r1(e.nutrients.fiber), source: e.source }));
          if (accepted) decision.acceptedTier = accepted.tier;
        }
        row.kind = kind; row.source = source; row.decision = decision; row.purchases = purchases; row.usualOffer = usualOffer;
        if (usualConsumedMismatch.length) row.usualNotDeducted = usualConsumedMismatch;
        if (source === 'app') historyStats.app++; else if (source === 'own') historyStats.own++; else if (source === 'usual') historyStats.usual++; else if (source === 'venue-app') historyStats.venueApp++; else if (source === 'venue-own') historyStats.venueOwn++; else historyStats.assembly++;
        if (rec) (dayRec.meals as unknown[]).push(row);
      }
      if (rec) {
        dayRec.spent = Math.round(spent);
        dayRec.waste = waste;
        setClock(today, 23, 30);
        dayRec.fridgeEnd = d.fridge.filter((f) => f.remainingGrams > 0).map((f) => ({ id: f.productId, name: find(f.productId)?.name ?? f.name, grams: Math.round(f.remainingGrams), expiresAt: f.expiresAt, approx: !!f.expiresApprox, opened: f.opened, purchasedAt: f.purchasedAt }));
        const es = d.diary.filter((e) => e.date === today && e.source !== 'skip');
        dayRec.totals = { kcalPartial: es.some((e) => e.nutrients.kcalUnknown), kcal: Math.round(es.reduce((s, e) => s + (e.nutrients.kcalUnknown ? 0 : e.nutrients.kcal), 0)), protein: Math.round(es.reduce((s, e) => s + e.nutrients.protein, 0)), fiberKnown: r1(es.reduce((s, e) => s + (e.nutrients.fiber ?? 0), 0)), fiberUnknownEntries: es.filter((e) => e.nutrients.fiber == null).length };
        out.push(dayRec);
      }
      if (day === -1 || (variant === 'new' && day === 0 && false)) { histories.push({ persona: persona.id, variant, stats: historyStats, forgotten, habitsAtStart: comboHabits(d.diary, addDays(START, 0), undefined, undefined, undefined, d.habitsOff).map((h) => ({ keys: h.keys.map((k) => find(k)?.name ?? k), days: h.days, meal: h.meal })), favorites: d.prefs.favorites.map((id) => find(id)?.name), disliked: d.prefs.disliked.map((id) => find(id)?.name), dishes: (d.dishes ?? []).map((x) => x.name) }); historyStats = { app: 0, own: 0, usual: 0, venueApp: 0, venueOwn: 0, assembly: 0, skipped: 0 }; }
      // Рацион на неделю с покупками — один раз в начале недели (как «Рацион → Неделя»)
      if (day === 0) {
        setClock(today, 8, 0);
        const ctx = ctxOf(today, 8);
        const before = Date.now();
        const { plan, problems } = generatePlan(ctx, { startDate: today, days: 7 });
        const list = shoppingList(ctx.products, plan, ctx.fridge, today);
        plans.push({ persona: persona.id, variant, ms: Date.now() - before, problems,
          days: plan.days.map((pd) => ({ date: pd.date, meals: pd.meals.map((m) => ({ meal: m.meal, items: m.items.map((i) => { const p = find(i.productId)!; const n = nutrientsFor(p, i.grams); return { id: p.id, name: p.name, store: p.store, role: p.role, category: p.category, grams: i.grams, portion: portionLabel(p, i.grams), kcal: r1(n.kcal), protein: r1(n.protein), fiber: r1(n.fiber) }; }) })) })),
          shopping: list.map((l) => ({ id: l.productId, name: l.name, neededGrams: Math.round(l.neededGrams), haveGrams: Math.round(l.haveGrams), packs: l.packs, price: l.price, cost: l.price != null ? l.price * l.packs : null, natural: l.natural, store: find(l.productId)?.store })),
        });
      }
    }
    console.log(`${persona.id} ${variant}: done`);
  }
  for (const r of out as Record<string, unknown>[]) r.appVersion = pkg.version;
  writeFileSync(`${OUT}/days-seed${SEED}.json`, JSON.stringify(out));
  writeFileSync(`${OUT}/plans-seed${SEED}.json`, JSON.stringify(plans));
  writeFileSync(`${OUT}/history-seed${SEED}.json`, JSON.stringify(histories, null, 1));
  vi.useRealTimers();
}, 3_600_000);
