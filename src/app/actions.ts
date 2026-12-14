import { restorePantry } from '../domain/pantry';
// Общие действия с данными: съел, купил, оставил на потом и т. д.
import { addProduce, addToFridge, consumeFromFridge, diaryEntryFor, lotSafety } from '../domain/fridge';
import { produceModel } from '../domain/naturalUnits';
import { addDays, expiryRef, nowTime, todayISO, uid } from '../domain/dates';
import { hotLearning, learnEaten, type LearnSource } from '../domain/prefs';
import { mealByTime } from '../domain/targets';
import type { AppData, ComboItem, DiaryEntry, EntryOrigin, MealType, Product } from '../domain/types';

export const currentMeal = (): MealType => mealByTime(new Date().getHours());

/**
 * 1.44.0: чем вызвана запись. 'usual' — повтор «Как обычно»: не новое наблюдение, вкус и привычки не обучает.
 * Остальное — как раньше (сам выбрал / принял предложенное приложением).
 */
export type LogSource = LearnSource | 'usual';
export const originOf = (s: LogSource): EntryOrigin => (s === 'accepted' ? 'recommended' : s === 'usual' ? 'usual' : 'independent');
const learn = (prefs: AppData['prefs'], id: string, s: LogSource, date: string) => (s === 'usual' ? prefs : learnEaten(prefs, [id], s, date));

/** Пометить происхождение у новых записей дневника (тех, которых не было в before). Уже помеченные не трогаем. */
export function tagOrigin(before: AppData, after: AppData, origin: EntryOrigin): AppData {
  const had = new Set(before.diary.map((e) => e.id));
  if (after.diary.every((e) => had.has(e.id) || e.origin)) return after;
  return { ...after, diary: after.diary.map((e) => (had.has(e.id) || e.origin ? e : { ...e, origin })) };
}

export function logEaten(d: AppData, p: Product, grams: number, meal: MealType, date = todayISO(), source: LogSource = 'independent', origin: EntryOrigin = originOf(source)): AppData {
  const entry: DiaryEntry = { ...diaryEntryFor(p, grams, date, meal), origin };
  return { ...d, diary: [...d.diary, entry], prefs: source === 'usual' ? d.prefs : hotLearning(learnEaten(d.prefs, [p.id], source, date), p.serve === 'hot') };
}

/**
 * Партия для списания: непросроченная, с ближайшим сроком (FIFO по сроку годности).
 * 1.44.0: если известен продукт — сначала партии, которые можно предлагать (lotSafety 'ok'): записанное «по подсказке»
 * не списывается со скоропортящегося, срок которого после вскрытия не подтверждён, пока есть другая партия.
 */
export function pickLot(fridge: AppData['fridge'], productId: string, today: string, p?: Product) {
  const ref = expiryRef(today);
  const rank = (x: AppData['fridge'][number]) => (p && lotSafety(x, p, today) !== 'ok' ? 1 : 0);
  return fridge
    .filter((x) => x.productId === productId && x.remainingGrams > 0 && !(x.expiresAt && x.expiresAt < ref))
    .sort((a, b) => rank(a) - rank(b) || (a.expiresAt ?? '9999').localeCompare(b.expiresAt ?? '9999') || a.purchasedAt.localeCompare(b.purchasedAt))[0];
}

/** source: откуда выбор (сам выбрал / предложило приложение); доедание открытой упаковки учится слабее в любом случае */
export function logCombo(d: AppData, items: ComboItem[], meal: MealType, find: (id: string) => Product | undefined, today = todayISO(), source: LogSource = 'independent', origin: EntryOrigin = originOf(source)): AppData {
  let next = d;
  for (const i of items) {
    const p = find(i.productId);
    if (!p) continue;
    // Если продукт есть дома — списываем из холодильника, начиная с партии с ближайшим сроком
    let rest = i.grams;
    // 1.21.7: объединённая карточка холодильника — списываем по её партиям (по сроку), каждая со своим продуктом
    if (i.lots?.length) {
      const ref = expiryRef(today);
      for (const lotId of i.lots) {
        if (rest <= 1) break;
        const f = next.fridge.find((x) => x.id === lotId);
        const lp = f && find(f.productId);
        if (!f || !lp || f.remainingGrams <= 0 || (f.expiresAt && f.expiresAt < ref)) continue;
        const r = consumeFromFridge(next.fridge, f.id, rest, lp, today, meal);
        next = { ...next, fridge: r.fridge, diary: [...next.diary, r.entry], prefs: learn(next.prefs, lp.id, source !== 'usual' && f.opened ? 'leftover' : source, today) };
        rest -= r.entry.grams ?? rest;
      }
    }
    for (let guard = 0; rest > 1 && guard < 20; guard++) {
      const f = pickLot(next.fridge, p.id, today, p);
      if (!f) break;
      const r = consumeFromFridge(next.fridge, f.id, rest, p, today, meal);
      next = { ...next, fridge: r.fridge, diary: [...next.diary, r.entry], prefs: learn(next.prefs, p.id, source !== 'usual' && f.opened ? 'leftover' : source, today) };
      rest -= r.entry.grams ?? rest;
    }
    if (rest > 1) next = logEaten(next, p, rest, meal, today, source, origin);
  }
  return tagOrigin(d, next, origin);
}

/**
 * 1.44.0: «Как обычно» — повторить записи привычного приёма одним действием (одна «Отменить»).
 * Продукты каталога записываются как обычно: если они есть дома, списываются из запасов (с ближайшим сроком),
 * а не копируются. Оценки без продукта (кафе, «своё блюдо») копируются как есть. Вкус и привычки повтор не обучает.
 */
export function logUsual(d: AppData, entries: DiaryEntry[], meal: MealType, find: (id: string) => Product | undefined, today = todayISO()): AppData {
  let next = d;
  const items: ComboItem[] = [];
  for (const e of entries) {
    const p = e.productId ? find(e.productId) : undefined;
    if (p && e.grams && e.grams > 0 && (e.source === 'catalog' || e.source === 'fridge' || e.source === 'user')) items.push({ productId: p.id, grams: e.grams });
    else next = { ...next, diary: [...next.diary, { ...e, id: uid(), date: today, time: nowTime(), meal, txId: undefined, origin: 'usual', source: e.source === 'fridge' ? 'catalog' : e.source }] };
  }
  return items.length ? logCombo(next, items, meal, find, today, 'usual') : next;
}

export function recordPurchase(d: AppData, p: Product, packs: number): AppData {
  // Купили — значит, продукт есть: отметки «не было в прошлые визиты» сбрасываются
  let missingHistory = d.missingHistory;
  if (missingHistory?.[p.id]) { missingHistory = { ...missingHistory }; delete missingHistory[p.id]; }
  // «Всегда дома»: купили — снова «Есть»
  return restorePantry({ ...d, missingHistory, purchases: [...d.purchases, { id: uid(), date: todayISO(), productId: p.id, packs }] }, p.id);
}

/** Купил: в холодильник, в дневник ничего не пишем. */
export function buy(d: AppData, p: Product, packs: number): AppData {
  return recordPurchase({ ...d, fridge: addToFridge(d.fridge, p, packs, todayISO()) }, p, packs);
}

/**
 * 1.21.0: покупка в естественных единицах. Свежие овощи и фрукты россыпью (общие продукты, весовой товар) — штуками
 * или примерным весом, без выдуманной «упаковки»: 4 мандарина и съеденный один дают около 3 мандаринов дома, а не остаток пачки.
 * Остальное — упаковками, как раньше.
 */
export function buyNatural(d: AppData, p: Product, edibleGrams: number, packs: number): AppData {
  // Общий справочник (мёд, фета, укроп): упаковки нет — дома лежит столько, сколько отметили при покупке
  if (p.refUnits) return recordPurchase({ ...d, fridge: addToFridge(d.fridge, p, 1, todayISO(), null, Math.max(1, Math.round(edibleGrams))) }, p, 1);
  const m = produceModel(p);
  if (!m || !m.loose) return buy(d, p, packs);
  const amount = m.kind === 'piece' ? { pieces: Math.max(1, Math.ceil(edibleGrams / m.unitGrams - 0.05)) } : { grossGrams: Math.max(50, Math.round(edibleGrams / 50) * 50) };
  return recordPurchase({ ...d, fridge: addProduce(d.fridge, p, todayISO(), amount) }, p, 1);
}

/** Купил и съел часть сейчас — с учётом свежих продуктов россыпью. */
export function buyAndEatNatural(d: AppData, p: Product, edibleGrams: number, packs: number, eatGrams: number, meal: MealType): AppData {
  const m = produceModel(p);
  if (p.refUnits) return logCombo(buyNatural(d, p, Math.max(edibleGrams, eatGrams), packs), [{ productId: p.id, grams: eatGrams }], meal, (id) => (id === p.id ? p : undefined));
  if (!m || !m.loose) return buyAndEat(d, p, packs, eatGrams, meal);
  return logCombo(buyNatural(d, p, Math.max(edibleGrams, eatGrams), packs), [{ productId: p.id, grams: eatGrams }], meal, (id) => (id === p.id ? p : undefined));
}

/**
 * Купил и съел часть сейчас: съеденное — в дневник, остаток упаковок — в холодильник.
 * eatGrams может быть меньше упаковки («съел половину») — тогда открытая упаковка с остатком уходит в холодильник.
 */
export function buyAndEat(d: AppData, p: Product, packs: number, eatGrams: number, meal: MealType): AppData {
  let next = recordPurchase(logEaten(d, p, eatGrams, meal), p, packs);
  const total = packs * p.packageWeight;
  let left = total - eatGrams;
  const fullPacks = Math.floor(left / p.packageWeight + 1e-6);
  const partial = left - fullPacks * p.packageWeight;
  if (fullPacks > 0) next = { ...next, fridge: addToFridge(next.fridge, p, fullPacks, todayISO()) };
  if (partial > 1) next = { ...next, fridge: addToFridge(next.fridge, p, 1, todayISO(), null, Math.round(partial)) };
  left = 0;
  return next;
}

export function quickEstimate(d: AppData, meal: MealType, kcal: number, label: string): AppData {
  const entry: DiaryEntry = {
    id: uid(), date: todayISO(), time: nowTime(), meal, productId: null, name: label, grams: null,
    nutrients: { kcal, protein: Math.round(kcal * 0.05), fat: null, carbs: null, fiber: null },
    approximate: true, source: 'estimate', origin: 'independent',
  };
  return { ...d, diary: [...d.diary, entry] };
}

export function markSkipped(d: AppData, meal: MealType, date = todayISO()): AppData {
  const entry: DiaryEntry = {
    id: uid(), date, time: nowTime(), meal, productId: null, name: 'Пропущено', grams: null,
    nutrients: { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: null }, approximate: false, source: 'skip',
  };
  return { ...d, diary: [...d.diary, entry] };
}

// ---------- 1.21.2: «Остальное дома?» ----------

export interface LeftoverAsk { productId: string; name: string; grams: number }
const LEFTOVER_ASK_DAYS = 30;

/**
 * Съедена часть упаковки, которой не было в холодильнике: остаток неизвестен. Можно один раз предложить
 * «Остальное дома?» — сами ничего не добавляем (без выдуманных запасов). Не спрашиваем: про еду в кафе и ресторанах,
 * про свежие овощи и фрукты россыпью, про небольшой остаток, если продукт уже есть дома, и про продукт,
 * о котором спрашивали за последние 30 дней.
 */
export function leftoverAsk(before: AppData, after: AppData, find: (id: string) => Product | undefined, today = todayISO()): LeftoverAsk | null {
  const had = new Set(before.diary.map((e) => e.id));
  const added = after.diary.filter((e) => !had.has(e.id));
  const fromFridge = new Set(added.filter((e) => e.source === 'fridge').map((e) => e.productId));
  for (const e of added) {
    if (e.source !== 'catalog' || !e.productId || e.grams == null || fromFridge.has(e.productId)) continue;
    const p = find(e.productId);
    if (!p || p.venue || p.store === 'user' || produceModel(p)?.loose) continue;
    const rest = p.packageWeight - e.grams;
    if (rest < Math.max(50, p.packageWeight * 0.25)) continue;
    if (after.fridge.some((f) => f.productId === p.id && f.remainingGrams > 0)) continue;
    const asked = after.leftoverAsked?.[p.id];
    if (asked && asked > addDays(today, -LEFTOVER_ASK_DAYS)) continue;
    return { productId: p.id, name: p.name, grams: Math.round(rest) };
  }
  return null;
}

export function markLeftoverAsked(d: AppData, productId: string, today = todayISO()): AppData {
  return { ...d, leftoverAsked: { ...d.leftoverAsked, [productId]: today } };
}

/** «Да, остальное дома»: открытая упаковка с известным остатком, срок как у открытой. */
export function keepLeftover(d: AppData, p: Product, grams: number, today = todayISO()): AppData {
  if (d.fridge.some((f) => f.productId === p.id && f.remainingGrams > 0)) return d;
  return { ...d, fridge: addToFridge(d.fridge, p, 1, today, null, Math.min(grams, p.packageWeight)) };
}
