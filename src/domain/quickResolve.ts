import { cafeSizes } from '../data/cafeProducts';
// Быстрый ввод (1.25.0): часть фразы → продукт и количество. Порядок поиска: что есть дома, что уже ел,
// каталог (магазин из фразы — в приоритете), свои продукты, общий справочник. Явное количество из фразы
// важнее привычной порции. Ничего не записывается без подтверждения: это только черновик для экрана проверки.
import { householdUnits, sizeVariants, type HouseholdUnit } from './householdUnits';
import { knownPieces, produceModel, type Forms } from './naturalUnits';
import { parsePart, softSplit, splitParts, type QuickPart, type QuickSize } from './quickParse';
import { norm, wordScore } from './search';
import { expandDish, findDish } from './dishes';
import type { QuickDraft, QuickDraftItem, AppData, Product, SavedDish } from './types';

/** Мера количества в черновике: штука, ломтик, ложка, упаковка, граммы. */
export interface AmountOpt { id: string; forms: Forms; grams: number; sizeLabel?: string; sizeOf?: string }

export interface DraftItem {
  key: string;
  raw: string;
  product: Product | null;
  /** Другие подходящие продукты (если выбор неочевиден) */
  alternatives: Product[];
  opts: AmountOpt[];
  optId: string;
  count: number;
  /** Слова, которые не нашлись ни в одном продукте */
  missing?: string;
  /** Нашлось не всё сказанное (без одного слова): показать «проверь» */
  approx?: boolean;
  /** Что искали (для запоминания «хлеб» → твой хлеб) */
  query?: string;
  /** Несколько равноценных продуктов и своего выбора ещё нет: короткое «Уточни» */
  choose?: Product[];
  /** Строка пришла из твоего блюда (id блюда): правка здесь не меняет сохранённое блюдо */
  dish?: string;
}

const G: AmountOpt = { id: 'g', forms: ['г', 'г', 'г'], grams: 1 };
const ML: AmountOpt = { id: 'ml', forms: ['мл', 'мл', 'мл'], grams: 1 };

/** Совпадение слова с учётом падежных окончаний: «мёда» → «мёд», «бородинского» → «бородинский». */
export function wordMatch(w: string, hay: string, tokens: string[]): number {
  const s = wordScore(w, hay, tokens);
  if (s) return s;
  for (let cut = 1; cut <= 5; cut++) {
    // Длинные прилагательные теряют больше («бородинского» → «бородин»), короткие слова — не больше трёх букв
    if (w.length - cut < (cut > 3 ? 6 : 3)) break;
    const stem = w.slice(0, w.length - cut);
    if (tokens.some((t) => t.startsWith(stem))) return 1;
  }
  return 0;
}

const hayOf = (p: Product) => norm(`${p.name} ${p.brand ?? ''} ${p.manufacturer ?? ''} ${p.synonyms?.join(' ') ?? ''}`);

/** Нарезка с неизвестным числом ломтиков: один раз спросить «сколько ломтиков в упаковке?» */
export const isSliced = (p: Product) => p.store !== 'reference' && !p.venue && /нарезк|ломтик|слайс/i.test(p.name);
export function needsPackCount(p: Product, ctx?: Pick<ResolveCtx, 'data'>): boolean {
  return isSliced(p) && !ctx?.data.packCounts?.[p.id] && !knownPieces(p);
}

/** Меры, подходящие продукту: штуки свежего (маленький / средний / крупный), бытовые меры, упаковка, граммы. */
export function amountOpts(p: Product, ctx?: Pick<ResolveCtx, 'data'>): AmountOpt[] {
  const out: AmountOpt[] = [];
  // Напиток или блюдо кофейни: объёмы из меню (маленький / средний / большой)
  const cs = p.venue ? cafeSizes(p.id) : undefined;
  if (cs && cs.length > 1) {
    const forms: Forms = ['порция', 'порции', 'порций'];
    const mid = cs.find((x) => x.label === 'Средний') ?? cs[0];
    const idOf = (x: typeof cs[number]) => (x === mid ? 'piece' : x.label === 'Маленький' ? 'piece_small' : 'piece_large');
    out.push({ id: 'piece', forms, grams: mid.size, sizeLabel: mid.label });
    for (const x of cs) if (x !== mid) out.push({ id: idOf(x), forms, grams: x.size, sizeOf: 'piece', sizeLabel: x.label });
    out.push(p.unit === 'ml' ? ML : G);
    return out;
  }
  const pm = produceModel(p);
  if (pm) {
    out.push({ id: pm.kind, forms: pm.forms, grams: pm.unitGrams, ...(pm.kind === 'piece' && pm.unitGrams >= 40 ? { sizeLabel: 'Средний' } : {}) });
    // Фрукт или овощ штукой: размер заметно меняет вес (оценка ±25–30% от среднего веса штуки)
    if (pm.kind === 'piece' && pm.unitGrams >= 40) {
      out.push({ id: 'piece_small', forms: pm.forms, grams: Math.round(pm.unitGrams * 0.75), sizeOf: pm.kind, sizeLabel: 'Маленький' });
      out.push({ id: 'piece_large', forms: pm.forms, grams: Math.round(pm.unitGrams * 1.3), sizeOf: pm.kind, sizeLabel: 'Крупный' });
    }
  } else if (p.piece) out.push({ id: 'piece', forms: (p.piece.forms ?? ['шт.', 'шт.', 'шт.']) as Forms, grams: p.piece.grams });
  else { const kp = knownPieces(p); if (kp && kp.count > 1) out.push({ id: 'piece', forms: ['шт.', 'шт.', 'шт.'], grams: kp.grams }); }
  // Заводская нарезка: вес ломтика — из числа ломтиков, которое человек один раз подсказал
  const n = ctx?.data.packCounts?.[p.id];
  const hu = householdUnits(p).filter((u) => !(n && u.id.startsWith('slice')));
  if (n && isSliced(p)) out.push({ id: 'slice', forms: ['ломтик', 'ломтика', 'ломтиков'], grams: Math.round((p.packageWeight / n) * 10) / 10 });
  for (const u of hu) out.push({ id: u.id, forms: u.forms, grams: u.grams, ...(u.sizeLabel ? { sizeLabel: u.sizeLabel } : {}), ...(u.sizeOf ? { sizeOf: u.sizeOf } : {}) });
  if (p.store !== 'reference' && !pm?.loose && p.packageWeight > 0) out.push({ id: 'pack', forms: p.venue ? ['порция', 'порции', 'порций'] : ['упаковка', 'упаковки', 'упаковок'], grams: p.packageWeight });
  out.push(p.unit === 'ml' ? ML : G);
  return out;
}

const SIZE_LABEL: Record<QuickSize, string[]> = {
  thin: ['Тонкий'], thick: ['Толстый'], heaped: ['С горкой'], generous: ['Щедрый'], big: ['Толстый', 'С горкой', 'Щедрый', 'Крупный', 'Большой'], small: ['Тонкий', 'Маленький'], medium: ['Обычный', 'Без горки', 'Средний'],
};

/** Какую меру и сколько взять по фразе; без количества — привычная порция или одна мера. */
/** Примерный вес меры, когда у продукта своей такой меры нет. */
const UNIT_GUESS: Partial<Record<string, number>> = { slice: 25, tsp: 7, tbsp: 15, spoon: 10, handful: 30, half_handful: 15, glass: 200, cup: 200, sprig: 1, bunch: 30, cube: 10, layer: 8, leaf: 10 };

export function pickAmount(p: Product, part: QuickPart, opts: AmountOpt[], lastGrams?: number, pref?: { optId: string; count: number }): { optId: string; count: number; guess?: boolean } {
  const find = (ids: string[]) => opts.find((o) => ids.includes(o.id) && !o.sizeOf);
  const withSize = (o: AmountOpt): AmountOpt => {
    if (!part.size) return o;
    const vs = sizeVariants(opts as HouseholdUnit[], o.id) as AmountOpt[];
    return vs.find((v) => SIZE_LABEL[part.size!].includes(v.sizeLabel ?? '')) ?? o;
  };
  if (part.packShare != null) { const pack = find(['pack']); if (pack) return { optId: 'pack', count: part.packShare }; }
  const count = part.count ?? 1;
  switch (part.unit) {
    case 'g': case 'ml': return { optId: opts[opts.length - 1].id, count: part.count ?? 100 };
    case 'pack': { const pack = find(['pack']); if (pack) return { optId: 'pack', count }; break; }
    case 'slice': { const o = find(['slice', 'piece']); if (o) return { optId: withSize(o).id, count }; break; }
    case 'tsp': case 'tbsp': case 'spoon': {
      const o = find(part.unit === 'spoon' ? ['tsp', 'tbsp'] : [part.unit]) ?? find(['tsp', 'tbsp']);
      if (o) return { optId: withSize(o).id, count };
      break;
    }
    case 'handful': case 'half_handful': { const o = find([part.unit, 'handful']); if (o) return { optId: o.id, count }; break; }
    case 'glass': case 'cup': { const o = find(['glass', 'cup']); if (o) return { optId: o.id, count }; if (p.unit === 'ml') return { optId: 'ml', count: 200 * count }; break; }
    case 'layer': { const o = find(['layer']); if (o) return { optId: withSize(o).id, count }; break; }
    case 'leaf': { const o = find(['leaf']); if (o) return { optId: o.id, count }; break; }
    default: break;
  }
  if (!part.unit || part.unit === 'piece' || part.unit === 'portion') {
    if (part.unit || part.count != null) {
      const o = find(['piece', 'nut', 'cube', 'slice', 'handful', 'portion']);
      if (o) return { optId: withSize(o).id, count };
      const pack = find(['pack']);
      if (pack) {
        // «Пельмени 10 штук» — это штуки в пачке, а не 10 пачек: делим на число штук в упаковке, если оно известно
        const inPack = Number(/(\d+)\s*шт/.exec(p.name)?.[1] ?? 0);
        if (part.unit === 'piece' && inPack > 1) return { optId: 'pack', count: Math.round((count / inPack) * 100) / 100 };
        if (count >= 5) return { optId: 'pack', count: 1, guess: true };
        return { optId: 'pack', count };
      }
    }
    // «Шоколадка», «батончик» — целая плитка, а не долька
    if (!part.unit && part.count == null && /шоколадк|батончик/.test(part.query)) {
      const bar = find(['pack', 'portion']);
      if (bar) return { optId: bar.id, count: 1 };
    }
  } else {
    // Такой меры у продукта нет («4 ломтика» готового блюда): примерный вес меры, строка помечается «проверь»
    const g = UNIT_GUESS[part.unit];
    if (g) return { optId: opts[opts.length - 1].id, count: Math.round(g * count), guess: true };
  }
  // Количества нет: подтверждённая раньше порция (мера и сколько), иначе последний вес, иначе одна основная мера
  if (pref && opts.some((o) => o.id === pref.optId)) return { optId: pref.optId, count: pref.count };
  if (lastGrams) return { optId: opts[opts.length - 1].id, count: Math.round(lastGrams) };
  const first = opts.find((o) => !o.sizeOf && o.id !== 'g' && o.id !== 'ml');
  return first ? { optId: withSize(first).id, count: 1 } : { optId: opts[opts.length - 1].id, count: 100 };
}

export interface ResolveCtx {
  products: Product[];
  reference: Product[];
  data: Pick<AppData, 'fridge' | 'diary'> & Partial<Pick<AppData, 'quickMap' | 'portionPrefs' | 'packCounts' | 'dishes'>>;
}

/** Кандидаты на запрос (лучшие первыми). */
export function candidates(query: string, ctx: ResolveCtx, place?: string): Product[] {
  return rankTiered(words(query), ctx, place).list;
}
const STOP = new Set(['по', 'под', 'для', 'со', 'на', 'из']);
const words = (q: string) => norm(q).split(' ').filter((w) => (w.length > 1 || /\d/.test(w)) && !STOP.has(w));

/** Основа слова без падежного окончания: «сыра» → «сыр», «маслом» → «масл», «бородинского» → «бородинск». */
export function stem(x: string): string {
  // «сырой» (не варёный) — не «сыр»
  if (/^сыр(ой|ая|ое|ые|ых|ым|ую|ого|ыми)$/.test(x)) return 'сырой';
  if (x.length <= 3) return x;
  const m = x.replace(/(ами|ями|ого|его|ому|ему|ыми|ими|ой|ей|ом|ем|ам|ям|ах|ях|ов|ев|ую|юю|ая|яя|ое|ее|ые|ие|ый|ий|а|я|ы|и|у|ю|о|е|ь)$/, '');
  return m.length >= 3 ? m : x;
}
/** То же слово с точностью до окончания: «сыра» = «сыр», но «сырники» ≠ «сыр»; длинные основы — по началу («бородинский» = «бородино»). */
export function lemmaEq(w: string, t: string): boolean {
  if (w === t) return true;
  const a = stem(w), b = stem(t);
  if (a === b) return true;
  const [s1, s2] = a.length <= b.length ? [a, b] : [b, a];
  return s1.length >= 6 && s2.startsWith(s1.slice(0, Math.max(6, s1.length - 1)));
}
/** Слово запроса совпадает со словом названия целиком (с точностью до окончания). */
const exactWord = (w: string, tokens: string[]) => tokens.some((t) => lemmaEq(w, t));
/** Расстояние Левенштейна не больше max (короткая проверка). */
function within(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...cur) > max) return false;
    prev = cur;
  }
  return prev[b.length] <= max;
}
/** Опечатка в слове («творок», «яблако»): одна ошибка в слове от 5 букв, две — от 9; сравниваем основы. */
export function typoEq(w: string, t: string): boolean {
  if (w.length < 5 || t.length < 4) return false;
  const a = stem(w), b = stem(t);
  const max = Math.max(a.length, b.length) >= 9 ? 2 : 1;
  return within(a, b, max) || within(w, t, max);
}
const typoWord = (w: string, tokens: string[]) => tokens.some((t) => typoEq(w, t));
/** Слова названия до «без …»: «Кофе чёрный, без сахара и молока» — молока в нём нет. */
const withoutNegated = (name: string) => norm(name.toLowerCase().replace(/ё/g, 'е').split(/\sбез\s/)[0]).split(' ').filter(Boolean);

/**
 * «Голова» названия — сам продукт, до первого «с», «и», «в», «на», «из», двоеточия, запятой или скобки:
 * «Английский завтрак: яичница, …, адыгейский сыр» → «английский завтрак»; «Хлеб «Бородино» в нарезке» → «хлеб бородино».
 * Слово, найденное только после этой границы, — упоминание ингредиента в блюде, а не сам продукт.
 */
export function headOf(name: string): string[] {
  const low = name.toLowerCase().replace(/ё/g, 'е');
  const cut = low.split(/[:,(;]|\s(?:с|со|и|в|во|на|из|под|по|для|без)\s/)[0];
  return norm(cut).split(' ').filter(Boolean);
}

type Tier = 0 | 1 | 2; // 0 — сам продукт, 1 — упоминание в составе блюда, 2 — только похоже (начало слова, опечатка)

/** Ранжирование с уровнями. ident — кандидаты, у которых все слова запроса в «голове» названия. */
export function rankTiered(ws: string[], ctx: ResolveCtx, place?: string, allTiers = false): { list: Product[]; mine?: Set<string>; tiers?: Map<string, Tier>; tier: Tier | null; ident: Product[]; personal: boolean; typo?: boolean; placeMiss?: boolean } {
  if (!ws.length) return { list: [], tier: null, ident: [], personal: false };
  const home = new Set(ctx.data.fridge.filter((f) => f.remainingGrams > 0).map((f) => f.productId));
  const eaten = new Map<string, number>();
  for (const e of ctx.data.diary) if (e.productId) eaten.set(e.productId, (eaten.get(e.productId) ?? 0) + 1);
  const mapped = ctx.data.quickMap?.[ws.join(' ')];
  // Бренд, магазин или кафе в запросе — человек назвал конкретное: общий справочник не подставляем вперёд
  const scored: { p: Product; s: number; tier: Tier; mine: boolean; typo: boolean; brandOnly: boolean }[] = [];
  for (const p of [...ctx.products, ...ctx.reference]) {
    if (p.needsCooking) continue;
    if (p.venue && place && p.store !== place) continue;
    const hay = hayOf(p);
    const tokens = hay.split(' ');
    let s = 0;
    let ok = true;
    for (const w of ws) { const x = wordMatch(w, hay, tokens); if (!x) { ok = false; break; } s += x; }
    if (!ok) continue;
    const name = norm(p.name);
    // «… без соли», «… без сахара и молока» — уточнение, а не лишние слова названия
    const nameTokens = withoutNegated(p.name);
    const head = headOf(p.name);
    // Синоним считается, только если с запроса он и начинается («сыр фета» для «сыр», но не «миндаль сырой»), и без «без …»
    const syn = (p.synonyms ?? []).filter((x) => !/\sбез\s/.test(x)).map((x) => headOf(x)).filter((h) => h.length && (lemmaEq(ws[0], h[0]) || typoEq(ws[0], h[0]))).flat();
    const brand = norm(`${p.brand ?? ''} ${p.manufacturer ?? ''}`).split(' ').filter(Boolean);
    const inHead = ws.every((w) => exactWord(w, head) || exactWord(w, brand) || (p.store === 'reference' && exactWord(w, syn)));
    const named = withoutNegated(p.name);
    const inName = ws.every((w) => exactWord(w, named) || exactWord(w, brand) || exactWord(w, syn));
    // Опечатка в названии продукта («творок») — тоже сам продукт, но с пометкой «проверь»
    const typoHead = !inHead && ws.every((w) => exactWord(w, head) || exactWord(w, brand) || typoWord(w, head) || (p.store === 'reference' && (exactWord(w, syn) || typoWord(w, syn))));
    const tier: Tier = inHead || typoHead ? 0 : inName ? 1 : 2;
    // Совпало только с маркой («молока» в «Фабрика молока»), а сам продукт другой — слабее настоящего совпадения
    const brandOnly = inHead && !ws.some((w) => exactWord(w, head) || (p.store === 'reference' && exactWord(w, syn)));
    const branded = ws.some((w) => exactWord(w, brand) && !exactWord(w, head));
    const mine = mapped === p.id || home.has(p.id) || (eaten.get(p.id) ?? 0) > 0;
    if (mapped === p.id) s += 40;
    if (home.has(p.id)) s += 20;
    s += Math.min(10, (eaten.get(p.id) ?? 0) * 2);
    if (place && p.store === place) s += 8;
    if (branded) s += 6;
    // Общее слово без бренда и места («хлеб», «сыр») — сначала общий справочник, а не случайный товар магазина
    if (p.store === 'reference' && !place && !ws.some((w) => ctx.products.some((q) => exactWord(w, norm(`${q.brand ?? ''}`).split(' ').filter(Boolean))))) s += 6;
    if (p.venue && !place) s -= 6;
    // Сушёное, вяленое, солёное, консервы — только если так и сказано («хурма» — свежая)
    const processed = /суш[её]н|вялен|консерв|сол[её]н|маринов|копч[её]н|порош/;
    if (processed.test(name) && !ws.some((w) => processed.test(w))) s -= 8;
    // Чем плотнее сказанное заполняет «голову» названия, тем ближе («сыр полутвёрдый», а не «сыр полутвёрдый … нарезка, …»)
    s += (4 * ws.length) / Math.max(1, nameTokens.filter((t) => t.length > 2 && !/^\d/.test(t)).length);
    if (exactWord(ws[0], head.slice(0, 1))) s += 3;
    s -= nameTokens.length * 0.1;
    // Сухое и сырое (крупа, хлопья, сырое мясо) — только если так и сказано: «рис» съеден варёным
    const dry = /(^| )(сух(ой|ая|ое|ие)|сыр(ой|ая|ое|ые))( |$)|хлопья/.test(hay) && /рис|греч|круп|макарон|паст|овсян|хлопь|пшен|булгур|киноа|чечевиц|фасол|нут|горох|кур|говяд|свин|индейк|мяс|фарш/.test(name);
    if (dry && !ws.some((w) => /сух|сыр[оа]|хлопь/.test(w))) s -= 8;
    // Готовое блюдо справочника («Курица карри») — только если названы и остальные его слова, иначе «курица» — сама курица
    if (p.id.startsWith('ref-dish-') && !head.every((h) => ws.some((w) => lemmaEq(w, h)))) s -= 5;
    if (typoHead) s -= 2;
    scored.push({ p, s, tier, mine, typo: typoHead, brandOnly });
  }
  // Есть настоящее совпадение с названием — совпадения только по марке или с опечаткой отходят на второй план
  if (scored.some((x) => x.tier === 0 && !x.brandOnly && !x.typo)) for (const x of scored) if (x.tier === 0 && (x.brandOnly || x.typo)) x.tier = 1;
  const best = Math.min(...scored.map((x) => x.tier)) as Tier;
  if (!scored.length) return { list: [], tier: null, ident: [], personal: false };
  // Есть сам продукт — блюда, где он лишь упомянут, не предлагаем вовсе
  // allTiers (подсказки при наборе): блюда с этим продуктом не прячем, а ставим после самого продукта
  // (только похожее — «похлёбка» на «хлеб» — не показываем, если есть сам продукт или блюдо с ним)
  let pool = allTiers ? scored.filter((x) => x.tier <= Math.max(1, best)) : scored.filter((x) => x.tier === best);
  if (place && pool.some((x) => x.p.store === place)) pool = pool.filter((x) => x.p.store === place);
  pool.sort((a, b) => a.tier - b.tier || b.s - a.s);
  const placeMiss = !!place && !pool.some((x) => x.p.store === place);
  return { list: pool.map((x) => x.p), mine: new Set(pool.filter((x) => x.mine || x.p.store === 'user').map((x) => x.p.id)), tiers: new Map(pool.map((x) => [x.p.id, x.tier])), tier: best, ident: best <= 1 ? pool.map((x) => x.p) : [], personal: pool[0]?.mine ?? false, typo: !!pool[0]?.typo, placeMiss };
}

/** Каждое слово похоже на слово «головы» названия: «картошка пюре» ≈ «Картофельное пюре». */
/** «Салат огурец капуста» → «Салат из капусты с огурцом»: первое слово — блюдо и начало названия, остальные слова тоже в названии. */
const allWordsOfDish = (p: Product, ws: string[]) => ws.length >= 2 && /^(салат|суп|каш|рагу|омлет|запеканк|рулет|плов)/.test(ws[0]) && exactWord(ws[0], headOf(p.name).slice(0, 1)) && ws.every((w) => words(p.name).some((t) => lemmaEq(w, t) || typoEq(w, t)));  // «огурец» = «огурцом» (беглая гласная)
const fuzzyHead = (p: Product, ws: string[]) => ws.every((w) => headOf(p.name).some((h) => lemmaEq(w, h) || (w.length >= 5 && h.slice(0, 5) === w.slice(0, 5))));

let seq = 0;
const key = () => `q${Date.now().toString(36)}${(seq++).toString(36)}`;

function draftFor(part: QuickPart, ctx: ResolveCtx): DraftItem {
  const ws = words(part.query);
  let r = rankTiered(ws, ctx, part.place);
  let approx = r.tier !== 0;
  // Самого продукта нет: пробуем без одного из слов («лёгкого сыра» → «сыра»), но помечаем «проверь»
  // Все слова нашлись в названии (пусть и не в начале) — это лучше, чем выбросить слово («сыр … нарезка», а не «ветчина нарезка»)
  if (r.tier === 1 && r.list[0] && exactWord(ws[0], headOf(r.list[0].name))) approx = false;
  if (r.tier !== 0 && r.tier !== 1 && ws.length > 1 && !(r.list[0] && (fuzzyHead(r.list[0], ws) || allWordsOfDish(r.list[0], ws)))) {
    // Сначала выбрасываем последние слова: первое обычно и есть сам продукт («овсянка на молоке» → «овсянка»)
    // …а прилагательные («лёгкого сыра» → «сыра») — раньше всего: само слово продукта важнее признака
    const adj = (w: string) => /(ого|его|ый|ий|ой|ая|яя|ое|ее|ые|ие|ых|их|ую|юю)$/.test(w) && w.length > 4;
    const order = ws.map((_, i) => i).reverse().sort((a, b) => Number(adj(ws[b])) - Number(adj(ws[a])));
    for (const i of order) {
      const alt = rankTiered(ws.filter((_, j) => j !== i), ctx, part.place);
      // Без названного места не подменяем продукт блюдом заведения («тарелка гречки» ≠ «Сырная тарелка»)
      if (alt.tier === 0 && !(alt.list[0]?.venue && !part.place)) { r = alt; approx = true; break; }
    }
  }
  // Опечатка или названное место без такой позиции — показываем, но с пометкой «проверь»
  if (r.typo || r.placeMiss) approx = true;
  const list = r.list;
  const p = list[0] ?? null;
  if (!p) return { key: key(), raw: part.raw, query: part.query, product: null, alternatives: [], opts: [G], optId: 'g', count: 0, missing: part.query || part.raw };
  const opts = amountOpts(p, ctx);
  const pref = ctx.data.portionPrefs?.[p.id];
  const last = [...ctx.data.diary].reverse().find((e) => e.productId === p.id && (e.grams ?? 0) > 0)?.grams ?? undefined;
  const a = pickAmount(p, part, opts, last, pref);
  // Не выбираем молча между разными продуктами: если подходящих несколько и своего выбора ещё не было — «Уточни»
  const processed = /суш[её]н|вялен|консерв|сол[её]н|маринов|копч[её]н/;
  // В «Какой?» — только варианты того же продукта, не блюда с ним («салат с тунцом», «язык с лисичками»)
  const composite = (c: Product) => c.id !== p.id && /\s(с|со|из|под|по|в|во|без)\s/.test(` ${norm(c.name.split(/[,(]/)[0])} `) && !ws.some((w) => w.length > 3 && norm(c.name).includes(w.slice(0, 4)) && !headOf(c.name).some((h) => lemmaEq(w, h)));
  const pool = r.ident.filter((c) => (!processed.test(norm(c.name)) || ws.some((w) => processed.test(w))) && !composite(c));
  // Общее слово, решённое справочником: уточняем среди обычных продуктов, не среди товаров магазина
  if (p.store === 'reference') for (let i = pool.length - 1; i >= 0; i--) if (pool[i].store !== 'reference') pool.splice(i, 1);
  // В кафе обычного варианта может не быть («круассан» в Скуратове — только с начинками): выбираем из меню этого кафе, не молча
  if (p.venue && pool.length < 2) {
    const menu = r.ident.filter((c) => c.venue && c.store === p.store);
    if (menu.length > 1) { pool.splice(0, pool.length, ...menu); approx = true; }
  }
  const choose = !r.personal && pool.length > 1 ? pool.slice(0, 5) : undefined;
  return { key: key(), raw: part.raw, query: part.query, product: p, alternatives: list.slice(1, 6), opts, optId: a.optId, count: a.count, ...(approx || a.guess ? { approx: true } : {}), ...(choose ? { choose } : {}) };
}

const finders = new WeakMap<object, (id: string) => Product | undefined>();
/** Продукт по id среди того, что видит быстрый ввод (каталог, свои, кафе, справочник). */
function finder(ctx: ResolveCtx): (id: string) => Product | undefined {
  let f = finders.get(ctx);
  if (!f) { const m = new Map([...ctx.reference, ...ctx.products].map((p) => [p.id, p])); f = (id) => m.get(id); finders.set(ctx, f); }
  return f;
}

/** Вся фраза → черновик. «с» и «и» делят кусок, если целиком он не находится одним продуктом («творог с изюмом»). */
export function resolveText(text: string, ctx: ResolveCtx): DraftItem[] {
  const out: DraftItem[] = [];
  let place: string | undefined;
  for (const chunk of splitParts(text)) {
    // Магазин из фразы относится только к своей части («Азбука гречка…, 4 ломтика языка» — язык любой)
    place = undefined;
    // Твоё блюдо по названию — раньше всего («Мой бутерброд без масла», «два моих бутерброда»)
    const named = parsePart(chunk);
    const dish = findDish(named.query, ctx.data.dishes);
    if (dish) { out.push(...expandDish(dish, finder(ctx), ctx, { without: named.without, times: named.count, raw: chunk })); continue; }
    const soft = softSplit(chunk);
    if (soft.length > 1) {
      const whole = parsePart(chunk);
      const hit = candidates(whole.query, ctx, whole.place)[0];
      const hitName = hit ? withoutNegated(hit.name).join(' ') : '';
      const first = whole.query.split(' ')[0] ?? '';
      if (hit && !(hit.venue && !whole.place) && /\s(с|со|и)\s/.test(hitName) && exactWord(first, headOf(hit.name).slice(0, 1)) && words(whole.query).every((w) => exactWord(w, hitName.split(' ')))) { place = whole.place ?? place; out.push(draftFor({ ...whole, place: whole.place ?? place }, ctx)); continue; }
    }
    const start = out.length;
    // Магазин из начала фразы («Азбука гречка…, 4 ломтика языка») относится ко всем её частям
    for (const s of soft) {
      const part = parsePart(s);
      place = part.place ?? place;
      if (!part.query) continue;
      const own = findDish(part.query, ctx.data.dishes);
      if (own) { out.push(...expandDish(own, finder(ctx), ctx, { without: part.without, times: part.count, raw: s })); continue; }
      const d = draftFor({ ...part, place: part.place ?? place }, ctx);
      // «огурцы помидоры» без запятой: целиком не нашлось, а каждое слово — отдельный продукт → две строки
      const ws = words(part.query);
      // …но не если найденное целиком и есть оно («картошка пюре» → «Картофельное пюре»)
      const whole = d.product && fuzzyHead(d.product, ws);
      // «салат огурец капуста» — это одно блюдо «Салат из капусты с огурцом», если в его названии есть все слова
      const dishAll = !!d.product && allWordsOfDish(d.product, ws);
      if (!whole && !dishAll && (d.approx || !d.product) && ws.length >= 2 && ws.length <= 4 && part.count == null && part.packShare == null && !part.unit) {
        const each = ws.map((w) => draftFor({ ...part, raw: w, query: w, place: part.place ?? place }, ctx));
        // Блюдо заведения по одному слову («тарелка» → «Сырная тарелка») без названного места — не отдельная строка
        if (each.every((x) => x.product && !x.approx && !(x.product.venue && !(part.place ?? place)))) { out.push(...each); continue; }
      }
      out.push(d);
      if (part.base && /^(молок|сливк)/.test(part.base)) {
        const m = draftFor({ raw: part.base, query: part.base }, ctx);
        const ml = m.opts.find((o) => (o.id === 'ml' || o.id === 'g') && !o.sizeOf);
        if (m.product && ml) out.push({ ...m, optId: ml.id, count: 100, approx: true });
      }
    }
    // «Кофе с молоком»: молоко здесь — добавка, а не стакан молока
    const low = norm(chunk);
    const add = /(^| )(с|со) (молок|сливк)/.test(low) ? 50 : 0;
    if (add) {
      for (let i = start + 1; i < out.length; i++) {
        const m = out[i];
        if (!m.product || !/^(молок|сливк)/.test(norm(m.product.name)) || /\d/.test(m.raw)) continue;
        const ml = m.opts.find((o) => (o.id === 'ml' || o.id === 'g') && !o.sizeOf);
        if (ml) out[i] = { ...m, optId: ml.id, count: add, approx: true };
      }
    }
  }
  // «Хлеб с маслом» — сливочное масло слоем, а не оливковое ложкой (если сливочное вообще нашлось среди вариантов)
  if (out.some((d) => d.product?.role === 'bread')) {
    return out.map((d) => {
      if (!d.product || !/масл/.test(norm(d.raw)) || /сливочн/.test(norm(d.product.name))) return d;
      if (!/масл/.test(norm(d.product.name))) return d;
      const butter = candidates('сливочное масло', ctx).find((a) => /^сливочн|^масло сливочн/.test(norm(a.name)));
      if (!butter) return d;
      const next = { ...switchProduct(d, butter, ctx), choose: undefined };
      const layer = next.opts.find((o) => o.id === 'layer' && !o.sizeOf);
      return layer ? { ...next, optId: layer.id, count: 1 } : next;
    });
  }
  return out;
}

/** Выбрать другой продукт для строки черновика: количество переводится через граммы. */
export function switchProduct(item: DraftItem, p: Product, ctx?: Pick<ResolveCtx, 'data'>): DraftItem {
  const grams = itemGrams(item);
  const opts = amountOpts(p, ctx);
  const base = opts.find((o) => o.id === item.optId && o.id !== 'pack') ?? opts.find((o) => o.id !== 'pack' && !o.sizeOf) ?? opts[opts.length - 1];
  const count = grams > 0 ? Math.max(0.5, Math.round((grams / base.grams) * 2) / 2) : 1;
  return { ...item, product: p, alternatives: [item.product, ...item.alternatives].filter((x): x is Product => !!x && x.id !== p.id), opts, optId: base.id, count: base.id === 'g' || base.id === 'ml' ? Math.round(grams || 100) : count, missing: undefined, approx: false, choose: item.choose };
}

export const itemOpt = (item: DraftItem) => item.opts.find((o) => o.id === item.optId) ?? item.opts[item.opts.length - 1];
export const itemGrams = (item: DraftItem) => (item.product ? Math.max(0, Math.round(itemOpt(item).grams * item.count)) : 0);

// ---------- 1.28.0: черновик быстрого ввода ----------
/** Строки разбора → компактная запись для хранения (только id продуктов, без самих карточек). */
export function draftToStored(items: DraftItem[]): QuickDraftItem[] {
  return items.map((i) => ({ raw: i.raw, ...(i.query ? { query: i.query } : {}), productId: i.product?.id ?? null, optId: i.optId, count: i.count,
    ...(i.missing ? { missing: i.missing } : {}), ...(i.approx ? { approx: true } : {}), ...(i.choose?.length ? { chooseIds: i.choose.map((c) => c.id) } : {}), ...(i.dish ? { dish: i.dish } : {}) }));
}
/** Обратно: продукт по id, меры заново; пропавший из каталога продукт становится «не нашлось», а не исчезает. */
export function draftFromStored(items: QuickDraftItem[], find: (id: string) => Product | undefined, ctx?: Pick<ResolveCtx, 'data'>): DraftItem[] {
  return items.map((s, n) => {
    const p = s.productId ? find(s.productId) : undefined;
    const k = `r${Date.now().toString(36)}${n}`;
    if (!p) return { key: k, raw: s.raw, query: s.query, product: null, alternatives: [], opts: [{ id: 'g', forms: ['г', 'г', 'г'], grams: 1 }], optId: 'g', count: 0, missing: s.missing ?? s.query ?? s.raw };
    const opts = amountOpts(p, ctx);
    const ok = opts.some((o) => o.id === s.optId);
    const choose = (s.chooseIds ?? []).map(find).filter((x): x is Product => !!x);
    return { key: k, raw: s.raw, query: s.query, product: p, alternatives: [], opts, optId: ok ? s.optId : opts[0].id, count: ok ? s.count : 1,
      ...(s.approx ? { approx: true } : {}), ...(choose.length > 1 ? { choose } : {}), ...(s.dish ? { dish: s.dish } : {}) };
  });
}
export const DRAFT_TTL_MS = 12 * 3600 * 1000;
export const draftAlive = (d: QuickDraft | undefined, now = Date.now()): d is QuickDraft => !!d && (d.text.trim() !== '' || !!d.items?.length) && now - Date.parse(d.at) < DRAFT_TTL_MS;

// ---------- 1.40.0: подсказки продуктов прямо под полем быстрого ввода ----------
export interface QuickSuggest { dishes: SavedDish[]; products: Product[] }

/**
 * Пока человек печатает одно название («хлеб», «скуратов капуч», «мой бутерб»), под полем — подходящие продукты:
 * сначала твои блюда, затем сам продукт (общий справочник для общего слова, свои и уже съеденные — выше),
 * блюда, где он только упомянут, — ниже. Фраза из нескольких продуктов или с количеством («2 хурмы, творог») —
 * null: её, как и раньше, разбирает «Дальше». Ничего не записывается — это только список для выбора.
 */
export function suggest(text: string, ctx: ResolveCtx, limit = 7): QuickSuggest | null {
  const chunks = splitParts(text);
  if (chunks.length !== 1) return null;
  const part = parsePart(chunks[0]);
  if (part.count != null || part.unit || part.packShare != null || part.without?.length || part.base) return null;
  const ws = words(part.query);
  if (!ws.length || ws.join('').length < 2) return null;
  const hayD = (n: string) => norm(n);
  const dishes = (ctx.data.dishes ?? []).filter((d) => { const h = hayD(d.name); const t = h.split(' '); return ws.filter((w) => !['мой', 'моя', 'мое', 'мои', 'моих', 'моего'].includes(w)).every((w) => wordMatch(w, h, t)); }).slice(0, 3);
  const r = rankTiered(ws, ctx, part.place, true);
  // «Творог с изюмом»: если такого продукта целиком нет, это фраза из нескольких продуктов — решает «Дальше»
  // …кроме блюда, где есть все слова («салат из огурца и капусты» → «Салат из капусты с огурцом»)
  if (softSplit(chunks[0]).length > 1 && (r.tier == null || r.tier > 0) && !dishes.length && !(r.list[0] && allWordsOfDish(r.list[0], ws))) return null;
  // Общий справочник — не больше трёх строк: под ним должны быть видны и товары магазина, и свои продукты
  // Своё (свои продукты, что дома, что уже ел) — выше на своём уровне: сам продукт всё равно выше блюд с ним
  const t = (p: Product) => (r.tiers?.get(p.id) ?? 2) * 2 + (r.mine?.has(p.id) ? 0 : 1);
  const ordered = [...r.list].sort((a, b) => t(a) - t(b));
  let refs = 0;
  const products = ordered.filter((p) => p.store !== 'reference' || ++refs <= 3).slice(0, limit);
  if (!products.length && !dishes.length) return null;
  return { dishes, products };
}
