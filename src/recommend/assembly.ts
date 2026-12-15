// 1.32.0 (11 сборок с 1.35.0): простые блюда «собрать самому» за 3–10 минут из того, что подтверждённо есть дома (раздел 15–16 спецификации).
// Не поваренная книга: небольшой набор понятных сборок без готовки (салат, бутерброд, творог с добавкой, йогурт с фруктами,
// тарелка закусок, боул). Предлагаем только то, где ВСЕ обязательные продукты есть дома (холодильник или «Всегда дома: Есть»).
// Добавки (мёд, заправка, сыр, орехи) — по желанию: не входят в калории, списание и покупки, пока их не выбрали.
// Наличие ≠ вкус: добавка не появляется только потому, что лежит дома; запоминаем выбранное в контексте сборки,
// а не «любит горчицу вообще».
import { amountOpts, type DraftItem, type ResolveCtx } from '../domain/quickResolve';
import { norm } from '../domain/search';
import { expiryState, isExpired } from '../domain/fridge';
import type { AppData, DiaryEntry, FridgeItem, MealType, Preferences, Product, SavedDish } from '../domain/types';
import { exposurePenalty } from './engine';

type Match = (p: Product, n: string) => boolean;
export interface Slot { match: Match; units: string[]; count: number; grams: number }
export interface Addition { id: string; label: string; slots: Slot[] }
export interface AssemblyTemplate { id: string; name: string; meals: MealType[]; base: Slot[]; adds: Addition[]; howto: string }

const head = (n: string) => n.split(/[,(]/)[0];
const re = (r: RegExp): Match => (p, n) => r.test(head(n)) && !p.needsCooking && !p.venue;
const any = (...ms: Match[]): Match => (p, n) => ms.some((m) => m(p, n));

// Продукты по смыслу (названия нормализованы: ё → е)
const CHICKEN = re(/^(курица|куриная грудка|грудка куриная|филе куриное|филе грудки|цыпленок)(?!.*(сыр(ая|ое|ой)|охлажд|заморож))/);
const VEG = re(/^(помидор|томат|огур|салат (листовой|айсберг|романо)|айсберг|романо|перец сладкий|редис)(?!.*(паст|соус|сок|кетчуп|пюре))/);
const TOMATO = re(/^(помидор|томат)(?!.*(паст|соус|сок|кетчуп|пюре|вялен|сушен))/);
const MOZZ = re(/^(моцарелл|буррат|страчателл)/);
// Холодное готовое мясо: нарезать и съесть (язык, буженина, ростбиф)
const COLD_MEAT = re(/^(язык|буженина|ростбиф|карбонад|телятина (отварн|запеч)|говядина (отварн|запеч)|индейка (запеч|отварн))/);
// Готовое горячее из кулинарии: только разогреть (котлеты, тефтели, мясо, рыба); салаты и супы — не сюда
// Из справочника (курица, язык, рыба) — у них свои сборки; здесь только готовые блюда из каталога магазина
const READY_MAIN = (p: Product, n: string) => p.role === 'main' && p.store !== 'reference' && !/^(язык заливн|холодец|студень)/.test(head(n)) && !p.needsCooking && !p.venue;
const HORSERADISH = re(/^хрен/);
const LEMON = re(/^лимон(?!.*(сок|напит|лимонад))/);
const CHEESE = re(/^(сыр |сыр$|пармезан|гауда|эдам|чеддер|моцарелла|фета|брынза|маасдам|российский сыр)/);
const PARMESAN = re(/^(пармезан|грана падано)/);
// Сухарики и хлебцы — не хлеб для бутерброда (у них тоже роль «хлеб»)
const BREAD = (p: Product, n: string) => (p.role === 'bread' || /^(хлеб|батон|багет|чиабатта)/.test(head(n))) && !/^(сухар|гренк|хлебц|крекер|сушк|баранк)/.test(head(n)) && !p.needsCooking && !p.venue;
const CRISPBREAD = re(/^хлебц/);
const HAM = re(/^(ветчина|колбаса|буженина|карбонад|грудинка|индейка копч)/);
const FISH = re(/^(лосось|семга|форель|кета|нерка)(?=.*(слабосол|копч|малосол))/);
const EGG = re(/^яйц.*(варен|вкрутую|всмятку)/);
const TVOROG = re(/^творог/);
const YOGURT = re(/^йогурт(?!.*питьев)/);
const FRUIT = (p: Product, n: string) => (p.role === 'fruit' || /^(банан|яблок|груша|киви|мандарин|апельсин|хурма|персик|нектарин|слива|виноград)/.test(head(n))) && !/(сушен|вялен|чипс|пюре|сок)/.test(n) && !p.venue;
const BERRY = re(/^(клубник|черник|голубик|малин|ежевик|брусник|смородин)(?!.*(сушен|варень|джем))/);
const GRANOLA = re(/^(гранола|мюсли)/);
const NUTS = re(/^(грецк|миндал|кешью|фундук|орехи|орех |фисташ)/);
const HONEY = re(/^мед( |$)/);
const OLIVE = re(/^(оливковое масло|масло оливковое)/);
const MUSTARD = re(/^горчиц/);
const SOUR_CREAM = re(/^сметан/);
const SOY = re(/^(соевый соус|соус соевый)/);
const CROUTONS = re(/^(сухарик|гренк)/);
const BUTTER = re(/^(сливочное масло|масло сливочное)/);
const GRAIN = (p: Product, n: string) => /^(рис|греч|киноа|булгур|кускус|перловк)/.test(head(n)) && /(варен|отварн|готов)/.test(n) && !/(сух|хлопь)/.test(n) && !p.needsCooking && !p.venue;

const s = (match: Match, units: string[], count: number, grams: number): Slot => ({ match, units, count, grams });

export const ASSEMBLIES: AssemblyTemplate[] = [
  {
    id: 'chicken-salad', name: 'Салат с курицей', meals: ['lunch', 'dinner'],
    base: [s(CHICKEN, [], 1, 120), s(VEG, ['piece'], 1, 120)],
    adds: [
      { id: 'parmesan', label: 'пармезан', slots: [s(PARMESAN, [], 1, 15)] },
      { id: 'croutons', label: 'сухарики', slots: [s(CROUTONS, [], 1, 15)] },
      { id: 'mustard-oil', label: 'заправка: горчица и масло', slots: [s(MUSTARD, ['tsp'], 1, 5), s(OLIVE, ['tbsp'], 1, 10)] },
      { id: 'oil', label: 'оливковое масло', slots: [s(OLIVE, ['tbsp'], 1, 10)] },
      { id: 'sour-cream', label: 'сметана', slots: [s(SOUR_CREAM, ['tbsp'], 2, 30)] },
    ],
    howto: 'Нарежь курицу и овощи, перемешай. Сыр, сухарики и заправка — по вкусу.',
  },
  {
    id: 'sandwich', name: 'Бутерброд', meals: ['breakfast', 'lunch', 'snack'],
    base: [s(BREAD, ['slice'], 2, 60), s(any(CHEESE, HAM, FISH), ['slice'], 2, 40)],
    adds: [
      { id: 'veg', label: 'овощ', slots: [s(VEG, ['slice', 'piece'], 1, 40)] },
      { id: 'butter', label: 'сливочное масло', slots: [s(BUTTER, ['layer'], 1, 8)] },
    ],
    howto: 'Положи начинку на хлеб. Овощ и масло — если хочется.',
  },
  {
    id: 'tvorog', name: 'Творог с добавкой', meals: ['breakfast', 'snack'],
    base: [s(TVOROG, ['portion'], 1, 150)],
    adds: [
      { id: 'honey', label: 'мёд', slots: [s(HONEY, ['tsp'], 1, 7)] },
      { id: 'berries', label: 'ягоды', slots: [s(BERRY, ['handful'], 1, 50)] },
      { id: 'fruit', label: 'фрукт', slots: [s(FRUIT, ['piece'], 1, 120)] },
      { id: 'nuts', label: 'орехи', slots: [s(NUTS, ['few', 'half_handful'], 1, 10)] },
      { id: 'sour-cream', label: 'сметана', slots: [s(SOUR_CREAM, ['tbsp'], 1, 15)] },
    ],
    howto: 'Творог хорош и сам по себе. Добавки — по желанию.',
  },
  {
    id: 'yogurt-bowl', name: 'Йогурт с фруктами', meals: ['breakfast', 'snack'],
    base: [s(YOGURT, ['portion'], 1, 150), s(any(FRUIT, BERRY), ['piece', 'handful'], 1, 100)],
    adds: [
      { id: 'granola', label: 'гранола', slots: [s(GRANOLA, ['portion'], 1, 30)] },
      { id: 'nuts', label: 'орехи', slots: [s(NUTS, ['few', 'half_handful'], 1, 10)] },
      { id: 'honey', label: 'мёд', slots: [s(HONEY, ['tsp'], 1, 7)] },
    ],
    howto: 'Нарежь фрукт в йогурт. Гранола и орехи — для хруста, по желанию.',
  },
  {
    id: 'snack-plate', name: 'Тарелка закусок', meals: ['snack', 'dinner'],
    base: [s(CHEESE, ['slice', 'cube'], 2, 40), s(VEG, ['piece'], 1, 120)],
    adds: [
      { id: 'bread', label: 'хлеб', slots: [s(any(BREAD, CRISPBREAD), ['slice', 'piece'], 1, 30)] },
      { id: 'nuts', label: 'орехи', slots: [s(NUTS, ['few', 'half_handful'], 1, 10)] },
    ],
    howto: 'Нарежь сыр и овощи на тарелку.',
  },
  {
    id: 'bowl', name: 'Боул', meals: ['lunch', 'dinner'],
    base: [s(GRAIN, ['portion'], 1, 150), s(any(CHICKEN, FISH, EGG), ['piece'], 1, 100), s(VEG, ['piece'], 1, 100)],
    adds: [
      { id: 'soy', label: 'соевый соус', slots: [s(SOY, ['tsp', 'tbsp'], 1, 10)] },
      { id: 'oil', label: 'оливковое масло', slots: [s(OLIVE, ['tbsp'], 1, 10)] },
    ],
    howto: 'Разложи крупу, белок и нарезанные овощи в миску. Соус — по вкусу.',
  },
  {
    id: 'cold-meat', name: 'Мясо с овощами', meals: ['lunch', 'dinner'],
    base: [s(COLD_MEAT, ['slice'], 3, 100), s(VEG, ['piece'], 1, 120)],
    adds: [
      { id: 'mustard', label: 'горчица', slots: [s(MUSTARD, ['tsp'], 1, 5)] },
      { id: 'horseradish', label: 'хрен', slots: [s(HORSERADISH, ['tsp'], 1, 5)] },
    ],
    howto: 'Нарежь мясо и огурец или помидор. Горчица или хрен — по вкусу.',
  },
  {
    id: 'ready-main', name: 'Горячее со свежими овощами', meals: ['lunch', 'dinner'],
    base: [s(READY_MAIN, ['portion', 'piece'], 1, 150), s(VEG, ['piece'], 1, 120)],
    adds: [
      { id: 'sour-cream', label: 'сметана', slots: [s(SOUR_CREAM, ['tbsp'], 1, 15)] },
    ],
    howto: 'Разогрей готовое горячее, к нему — нарезанные овощи.',
  },
  {
    id: 'fish-veg', name: 'Рыба с овощами', meals: ['breakfast', 'lunch', 'dinner'],
    base: [s(FISH, ['slice'], 3, 60), s(VEG, ['piece'], 1, 120)],
    adds: [
      { id: 'lemon', label: 'лимон', slots: [s(LEMON, ['slice'], 1, 10)] },
      { id: 'crispbread', label: 'хлебцы', slots: [s(CRISPBREAD, ['piece'], 2, 20)] },
      { id: 'oil', label: 'оливковое масло', slots: [s(OLIVE, ['tbsp'], 1, 10)] },
    ],
    howto: 'Нарежь рыбу и овощи. Лимон и хлебцы — по желанию.',
  },
  {
    id: 'egg-veg', name: 'Яйца с овощами', meals: ['breakfast', 'lunch', 'snack'],
    base: [s(EGG, ['piece'], 2, 100), s(VEG, ['piece'], 1, 120)],
    adds: [
      { id: 'cheese', label: 'сыр', slots: [s(CHEESE, ['slice'], 1, 20)] },
      { id: 'sour-cream', label: 'сметана', slots: [s(SOUR_CREAM, ['tbsp'], 1, 15)] },
      { id: 'oil', label: 'оливковое масло', slots: [s(OLIVE, ['tbsp'], 1, 10)] },
    ],
    howto: 'Разрежь яйца, нарежь овощи. Сыр и заправка — по желанию.',
  },
  {
    id: 'caprese', name: 'Моцарелла с помидорами', meals: ['lunch', 'dinner', 'snack'],
    base: [s(MOZZ, ['portion', 'piece'], 1, 100), s(TOMATO, ['piece'], 1, 120)],
    adds: [
      { id: 'oil', label: 'оливковое масло', slots: [s(OLIVE, ['tbsp'], 1, 10)] },
    ],
    howto: 'Нарежь моцареллу и помидор кружками, чередуй. Масло — по вкусу.',
  },
];

export interface SlotPick { slot: Slot; p: Product; lot: FridgeItem }
export interface AssemblyIdea { tpl: AssemblyTemplate; base: SlotPick[]; adds: { add: Addition; picks: SlotPick[] }[]; soon: boolean }
export interface DishIdea { dish: SavedDish }

/** Дома и годно: непросроченная партия с остатком или отметка «Всегда дома». */
function homeLots(stock: FridgeItem[], today: string): FridgeItem[] {
  return stock.filter((f) => f.remainingGrams > 0 && !isExpired(f, today));
}

function pickFor(slot: Slot, lots: FridgeItem[], find: (id: string) => Product | undefined, used: Set<string>, today: string): SlotPick | null {
  const cands: SlotPick[] = [];
  for (const lot of lots) {
    if (used.has(lot.productId)) continue;
    const p = find(lot.productId);
    if (p && slot.match(p, norm(p.name))) cands.push({ slot, p, lot });
  }
  // Сначала то, что скоро испортится, потом открытое, потом настоящие партии раньше отметок «Всегда дома»
  const rank = (x: SlotPick) => (expiryState(x.lot, today) === 'soon' ? 0 : 1) * 4 + (x.lot.opened ? 0 : 1) * 2 + (x.lot.pantry ? 1 : 0);
  cands.sort((a, b) => rank(a) - rank(b) || (a.lot.expiresAt ?? '9').localeCompare(b.lot.expiresAt ?? '9'));
  return cands[0] ?? null;
}

const hash = (x: string) => { let h = 0; for (const c of x) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

/**
 * Что можно собрать сейчас: шаблоны для этого приёма пищи, где все обязательные продукты есть дома.
 * Порядок: скоро испортится → выбранное раньше в этом контексте → ежедневная ротация. Добавки — только те, что есть дома.
 */
export interface AssemblyExposure { diary: DiaryEntry[]; prefs: Preferences }

export function assemblyIdeas(stock: FridgeItem[], find: (id: string) => Product | undefined, meal: MealType, today: string, taste: AppData['tastePairs'] = {}, max = 2, exposure?: AssemblyExposure): AssemblyIdea[] {
  const lots = homeLots(stock, today);
  const out: (AssemblyIdea & { r: number })[] = [];
  for (const tpl of ASSEMBLIES) {
    if (!tpl.meals.includes(meal)) continue;
    const used = new Set<string>();
    const base: SlotPick[] = [];
    for (const slot of tpl.base) {
      const pk = pickFor(slot, lots, find, used, today);
      if (!pk) break;
      used.add(pk.p.id); base.push(pk);
    }
    if (base.length !== tpl.base.length) continue;
    // Хотя бы один настоящий продукт из холодильника: из одних отметок «Всегда дома» блюдо не предлагаем
    if (base.every((b) => b.lot.pantry)) continue;
    const adds: AssemblyIdea['adds'] = [];
    for (const add of tpl.adds) {
      const u = new Set(used);
      const picks: SlotPick[] = [];
      for (const slot of add.slots) { const pk = pickFor(slot, lots, find, u, today); if (!pk) break; u.add(pk.p.id); picks.push(pk); }
      if (picks.length === add.slots.length) adds.push({ add, picks });
    }
    // Выбранное раньше в этой сборке — первым в списке добавок (но всё равно не выбрано заранее)
    adds.sort((a, b) => (taste[`${tpl.id}|${b.add.id}`]?.n ?? 0) - (taste[`${tpl.id}|${a.add.id}`]?.n ?? 0));
    const soon = base.some((b) => expiryState(b.lot, today) === 'soon');
    const liked = Object.keys(taste).some((k) => k.startsWith(`${tpl.id}|`));
    // Разбор CSV перед бетой: та же логика недавнего, что в основном подборе. Сборка, которую сегодня уже ели
    // (все обязательные продукты были сегодня), не повторяется в другом приёме: бутерброд с гаудой не на завтрак, обед и перекус.
    let pen = 0;
    if (exposure) {
      const ps = base.map((b) => b.p);
      const eatenToday = new Set(exposure.diary.filter((e) => e.date === today && e.productId && e.source !== 'skip').map((e) => e.productId!));
      if (ps.every((p) => eatenToday.has(p.id)) && !soon) continue;
      pen = exposurePenalty(ps, { diary: exposure.diary, prefs: exposure.prefs, today, opened: (id) => base.some((b) => b.p.id === id && b.lot.opened) });
    }
    out.push({ tpl, base, adds, soon, r: (soon ? 100 : 0) + (liked ? 10 : 0) + (hash(tpl.id + today) % 10) - pen });
  }
  return out.sort((a, b) => b.r - a.r).slice(0, max).map(({ r: _r, ...x }) => x);
}

/** Твоё блюдо, все продукты которого есть дома: одно, по очереди по дням (не захватывает подсказки). */
export function dishIdea(stock: FridgeItem[], dishes: SavedDish[] | undefined, today: string): SavedDish | null {
  const lots = homeLots(stock, today);
  const ids = new Set(lots.map((f) => f.productId));
  const real = new Set(lots.filter((f) => !f.pantry).map((f) => f.productId));
  // Все продукты дома и хотя бы один — настоящий из холодильника (не только отметки «Всегда дома»)
  const ok = (dishes ?? []).filter((d) => d.items.length && d.items.every((i) => ids.has(i.productId)) && d.items.some((i) => real.has(i.productId)));
  if (!ok.length) return null;
  return ok[hash(today) % ok.length];
}

/** Строки черновика «Что съедено?» из сборки: обязательное + выбранные добавки; привычная порция важнее шаблона. */
export function assemblyDraft(idea: AssemblyIdea, chosen: string[], ctx: Pick<ResolveCtx, 'data'>): DraftItem[] {
  const picks = [...idea.base, ...idea.adds.filter((a) => chosen.includes(a.add.id)).flatMap((a) => a.picks)];
  return picks.map((pk, n) => {
    const opts = amountOpts(pk.p, ctx);
    const pref = ctx.data.portionPrefs?.[pk.p.id];
    const po = pref && opts.find((o) => o.id === pref.optId);
    const o = opts.find((x) => pk.slot.units.includes(x.id) && !x.sizeOf);
    const g = opts.find((x) => x.id === 'g' || x.id === 'ml') ?? opts[opts.length - 1];
    const [optId, count] = po ? [po.id, pref!.count] : o ? [o.id, pk.slot.count] : [g.id, pk.slot.grams];
    return { key: `a${Date.now().toString(36)}${n}`, raw: pk.p.name, product: pk.p, alternatives: [], opts, optId, count };
  });
}
