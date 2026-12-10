// Быстрый ввод (1.24.0): часть фразы → продукт и количество. Порядок поиска: что есть дома, что уже ел,
// каталог (магазин из фразы — в приоритете), свои продукты, общий справочник. Явное количество из фразы
// важнее привычной порции. Ничего не записывается без подтверждения: это только черновик для экрана проверки.
import { householdUnits, sizeVariants, type HouseholdUnit } from './householdUnits';
import { knownPieces, produceModel, type Forms } from './naturalUnits';
import { parsePart, softSplit, splitParts, type QuickPart, type QuickSize } from './quickParse';
import { norm, wordScore } from './search';
import type { AppData, Product } from './types';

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

/** Меры, подходящие продукту: штуки свежего, бытовые меры, упаковка, граммы. */
export function amountOpts(p: Product): AmountOpt[] {
  const out: AmountOpt[] = [];
  const pm = produceModel(p);
  if (pm) out.push({ id: pm.kind, forms: pm.forms, grams: pm.unitGrams });
  else if (p.piece) out.push({ id: 'piece', forms: (p.piece.forms ?? ['шт.', 'шт.', 'шт.']) as Forms, grams: p.piece.grams });
  else { const kp = knownPieces(p); if (kp && kp.count > 1) out.push({ id: 'piece', forms: ['шт.', 'шт.', 'шт.'], grams: kp.grams }); }
  for (const u of householdUnits(p)) out.push({ id: u.id, forms: u.forms, grams: u.grams, ...(u.sizeLabel ? { sizeLabel: u.sizeLabel } : {}), ...(u.sizeOf ? { sizeOf: u.sizeOf } : {}) });
  if (p.store !== 'reference' && !pm?.loose && p.packageWeight > 0) out.push({ id: 'pack', forms: p.venue ? ['порция', 'порции', 'порций'] : ['упаковка', 'упаковки', 'упаковок'], grams: p.packageWeight });
  out.push(p.unit === 'ml' ? ML : G);
  return out;
}

const SIZE_LABEL: Record<QuickSize, string[]> = {
  thin: ['Тонкий'], thick: ['Толстый'], heaped: ['С горкой'], generous: ['Щедрый'], big: ['Толстый', 'С горкой', 'Щедрый'], small: ['Тонкий'], medium: ['Обычный', 'Без горки'],
};

/** Какую меру и сколько взять по фразе; без количества — привычная порция или одна мера. */
/** Примерный вес меры, когда у продукта своей такой меры нет. */
const UNIT_GUESS: Partial<Record<string, number>> = { slice: 25, tsp: 7, tbsp: 15, spoon: 10, handful: 30, half_handful: 15, glass: 200, cup: 200, sprig: 1, bunch: 30, cube: 10, layer: 8 };

export function pickAmount(p: Product, part: QuickPart, opts: AmountOpt[], lastGrams?: number): { optId: string; count: number; guess?: boolean } {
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
    default: break;
  }
  if (!part.unit || part.unit === 'piece' || part.unit === 'portion') {
    if (part.unit || part.count != null) {
      const o = find(['piece', 'nut', 'cube', 'slice', 'handful', 'portion']);
      if (o) return { optId: withSize(o).id, count };
      const pack = find(['pack']);
      if (pack) return { optId: 'pack', count };
    }
  } else {
    // Такой меры у продукта нет («4 ломтика» готового блюда): примерный вес меры, строка помечается «проверь»
    const g = UNIT_GUESS[part.unit];
    if (g) return { optId: opts[opts.length - 1].id, count: Math.round(g * count), guess: true };
  }
  // Количества нет: привычная порция этого продукта (последняя записанная), иначе одна основная мера
  if (lastGrams) return { optId: opts[opts.length - 1].id, count: Math.round(lastGrams) };
  const first = opts.find((o) => !o.sizeOf && o.id !== 'g' && o.id !== 'ml');
  return first ? { optId: withSize(first).id, count: 1 } : { optId: opts[opts.length - 1].id, count: 100 };
}

export interface ResolveCtx {
  products: Product[];
  reference: Product[];
  data: Pick<AppData, 'fridge' | 'diary'>;
}

/** Кандидаты на запрос: все слова должны найтись (с падежами). Ранжирование: дома → ел раньше → магазин из фразы → каталог → справочник. */
export function candidates(query: string, ctx: ResolveCtx, place?: string): Product[] {
  return rank(norm(query).split(' ').filter((w) => w.length > 1 || /\d/.test(w)), ctx, place);
}

/** Слово запроса совпадает со словом названия целиком (с точностью до окончания): «маслом» = «масло», «мёда» = «мёд». */
const exactWord = (w: string, tokens: string[]) => tokens.some((t) => t === w || (w.length > 3 && (t === w.slice(0, -1) || t === w.slice(0, -2))) || (t.length > 3 && w === t.slice(0, -1)));

function rank(words: string[], ctx: ResolveCtx, place?: string): Product[] {
  if (!words.length) return [];
  const home = new Set(ctx.data.fridge.filter((f) => f.remainingGrams > 0).map((f) => f.productId));
  const eaten = new Map<string, number>();
  for (const e of ctx.data.diary) if (e.productId) eaten.set(e.productId, (eaten.get(e.productId) ?? 0) + 1);
  const scored: { p: Product; s: number }[] = [];
  for (const p of [...ctx.products, ...ctx.reference]) {
    if (p.needsCooking) continue;
    const hay = hayOf(p);
    const tokens = hay.split(' ');
    let s = 0;
    let ok = true;
    for (const w of words) { const x = wordMatch(w, hay, tokens); if (!x) { ok = false; break; } s += x; }
    if (!ok) continue;
    const name = norm(p.name);
    const nameTokens = name.split(' ');
    for (const w of words) if (exactWord(w, nameTokens)) s += 2;
    // Чем больше сказанного занимает название, тем ближе («сливочное масло», а не «гречка с маслом»)
    // (считаются только слова, найденные в самом названии, а не в синонимах)
    const inName = words.filter((w) => wordMatch(w, name, nameTokens) > 0).length;
    s += (4 * inName) / Math.max(1, nameTokens.filter((t) => t.length > 2 && !/^\d/.test(t)).length);
    // Блюда кафе — только если кафе названо; другое кафе при названном месте не подставляем
    if (p.venue && place && p.store !== place) continue;
    if (p.venue && !place) s -= 6;
    if (exactWord(words[0], nameTokens.slice(0, 1))) s += 3;
    if (home.has(p.id)) s += 20;
    s += Math.min(10, (eaten.get(p.id) ?? 0) * 2);
    if (place && p.store === place) s += 8;
    if (p.store === 'reference') s -= 1;
    // Короче название — ближе к сказанному («сыр» — скорее сыр, чем «салат с сыром»)
    s -= name.split(' ').length * 0.15;
    scored.push({ p, s });
  }
  return scored.sort((a, b) => b.s - a.s).map((x) => x.p);
}

let seq = 0;
const key = () => `q${Date.now().toString(36)}${(seq++).toString(36)}`;

function draftFor(part: QuickPart, ctx: ResolveCtx): DraftItem {
  let list = candidates(part.query, ctx, part.place);
  let approx = false;
  // Точного совпадения нет: пробуем без одного из слов («отварного языка» → «языка»), но помечаем «проверь»
  const words = norm(part.query).split(' ').filter(Boolean);
  if (!list.length && words.length > 1) {
    for (let i = 0; i < words.length && !list.length; i++) list = rank(words.filter((_, j) => j !== i), ctx, part.place);
    approx = list.length > 0;
  }
  const p = list[0] ?? null;
  if (!p) return { key: key(), raw: part.raw, product: null, alternatives: [], opts: [G], optId: 'g', count: 0, missing: part.query || part.raw };
  const opts = amountOpts(p);
  const last = [...ctx.data.diary].reverse().find((e) => e.productId === p.id && (e.grams ?? 0) > 0)?.grams ?? undefined;
  const a = pickAmount(p, part, opts, last);
  return { key: key(), raw: part.raw, product: p, alternatives: list.slice(1, 6), opts, optId: a.optId, count: a.count, ...(approx || a.guess ? { approx: true } : {}) };
}

/** Вся фраза → черновик. «с» и «и» делят кусок, если целиком он не находится одним продуктом («творог с изюмом»). */
export function resolveText(text: string, ctx: ResolveCtx): DraftItem[] {
  const out: DraftItem[] = [];
  let place: string | undefined;
  for (const chunk of splitParts(text)) {
    const soft = softSplit(chunk);
    if (soft.length > 1) {
      const whole = parsePart(chunk);
      const hit = candidates(whole.query, ctx, whole.place)[0];
      const hitName = hit ? norm(hit.name) : '';
      const first = whole.query.split(' ')[0] ?? '';
      if (hit && /\s(с|со|и)\s/.test(hitName) && exactWord(first, hitName.split(' ').slice(0, 1))) { place = whole.place ?? place; out.push(draftFor({ ...whole, place: whole.place ?? place }, ctx)); continue; }
    }
    // Магазин из начала фразы («Азбука гречка…, 4 ломтика языка») относится ко всем её частям
    for (const s of soft) {
      const part = parsePart(s);
      place = part.place ?? place;
      if (!part.query) continue;
      out.push(draftFor({ ...part, place: part.place ?? place }, ctx));
    }
  }
  // «Хлеб с маслом» — сливочное масло слоем, а не оливковое ложкой (если сливочное вообще нашлось среди вариантов)
  if (out.some((d) => d.product?.role === 'bread')) {
    return out.map((d) => {
      if (!d.product || !/масл/.test(norm(d.raw)) || /сливочн/.test(norm(d.product.name))) return d;
      if (!/масл/.test(norm(d.product.name))) return d;
      const butter = candidates('сливочное масло', ctx).find((a) => /^сливочн|^масло сливочн/.test(norm(a.name)));
      if (!butter) return d;
      const next = switchProduct(d, butter);
      const layer = next.opts.find((o) => o.id === 'layer' && !o.sizeOf);
      return layer ? { ...next, optId: layer.id, count: 1 } : next;
    });
  }
  return out;
}

/** Выбрать другой продукт для строки черновика: количество переводится через граммы. */
export function switchProduct(item: DraftItem, p: Product): DraftItem {
  const grams = itemGrams(item);
  const opts = amountOpts(p);
  const base = opts.find((o) => o.id === item.optId && o.id !== 'pack') ?? opts.find((o) => o.id !== 'pack' && !o.sizeOf) ?? opts[opts.length - 1];
  const count = grams > 0 ? Math.max(0.5, Math.round((grams / base.grams) * 2) / 2) : 1;
  return { ...item, product: p, alternatives: [item.product, ...item.alternatives].filter((x): x is Product => !!x && x.id !== p.id), opts, optId: base.id, count: base.id === 'g' || base.id === 'ml' ? Math.round(grams || 100) : count, missing: undefined, approx: false };
}

export const itemOpt = (item: DraftItem) => item.opts.find((o) => o.id === item.optId) ?? item.opts[item.opts.length - 1];
export const itemGrams = (item: DraftItem) => (item.product ? Math.max(0, Math.round(itemOpt(item).grams * item.count)) : 0);
