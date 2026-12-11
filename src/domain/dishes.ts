// 1.29.0: твои блюда — сочетание продуктов с личным названием («Мой бутерброд»).
// Блюдо — явный шаблон: его не «выучивают» молча. Название даёт человек; правка в «Что съедено?» меняет только
// текущую запись, а сохранённое блюдо — только по явному «Сохранить изменения». Прошлые записи дневника не трогаются.
import { parsePart } from './quickParse';
import { amountOpts, itemGrams, itemOpt, lemmaEq, type DraftItem, type ResolveCtx } from './quickResolve';
import { norm } from './search';
import type { AppData, DiaryEntry, Product, SavedDish, SavedDishItem } from './types';
import { uid } from './dates';

/** Слова названия, по которым блюдо узнаётся во фразе: «Мой бутерброд» → «бутерброд». */
export const dishWords = (name: string) => parsePart(name).query.split(' ').filter(Boolean);

/** Блюдо, названное этими словами (с точностью до окончаний: «моего бутерброда» = «Мой бутерброд»). */
export function findDish(query: string, dishes: SavedDish[] | undefined): SavedDish | undefined {
  const ws = norm(query).split(' ').filter(Boolean);
  if (!ws.length || !dishes?.length) return undefined;
  return dishes.find((d) => { const k = dishWords(d.name); return k.length === ws.length && k.every((w, i) => lemmaEq(w, ws[i])); });
}

/** Блюдо → строки черновика. «без масла» убирает ингредиент только из этой записи; «два бутерброда» — всё ×2. */
export function expandDish(dish: SavedDish, find: (id: string) => Product | undefined, ctx: Pick<ResolveCtx, 'data'>, opt: { without?: string[]; times?: number; raw?: string } = {}): DraftItem[] {
  const times = opt.times && opt.times > 0 ? opt.times : 1;
  const out: DraftItem[] = [];
  dish.items.forEach((it, n) => {
    const p = find(it.productId);
    const key = `d${Date.now().toString(36)}${n}${Math.random().toString(36).slice(2, 6)}`;
    if (!p) { out.push({ key, raw: dish.name, product: null, alternatives: [], opts: [{ id: 'g', forms: ['г', 'г', 'г'], grams: 1 }], optId: 'g', count: 0, missing: `продукт из «${dish.name}» больше не найден`, dish: dish.id }); return; }
    if (opt.without?.some((w) => norm(p.name).split(' ').some((t) => lemmaEq(w, t)))) return;
    const opts = amountOpts(p, ctx);
    const o = opts.find((x) => x.id === it.optId);
    const g = opts.find((x) => x.id === 'g' || x.id === 'ml') ?? opts[opts.length - 1];
    out.push({ key, raw: opt.raw ?? dish.name, product: p, alternatives: [], opts, optId: o ? o.id : g.id, count: (o ? it.count : it.grams) * times, dish: dish.id });
  });
  return out;
}

/** Строки черновика → ингредиенты блюда (только найденные продукты). */
export const dishItemsOf = (items: DraftItem[]): SavedDishItem[] =>
  items.filter((i) => i.product && itemGrams(i) > 0).map((i) => ({ productId: i.product!.id, optId: itemOpt(i).id, count: i.count, grams: itemGrams(i) }));

/** Подпись сочетания: какие продукты, без количеств. */
export const comboSig = (ids: string[]) => [...new Set(ids)].sort().join('+');

/** Сохранённое блюдо и черновик совпадают (те же продукты, те же меры и количества)? */
export function sameAsDish(dish: SavedDish, items: DraftItem[]): boolean {
  const a = dishItemsOf(items);
  if (a.length !== dish.items.length) return false;
  return dish.items.every((x, i) => a[i] && a[i].productId === x.productId && a[i].optId === x.optId && Math.abs(a[i].count - x.count) < 1e-6);
}

/**
 * Похожее сочетание уже было и записано отдельно — в другой день: тогда можно предложить дать ему название.
 * «Похожее» — общих продуктов не меньше трёх четвертей (по Жаккару), от двух продуктов.
 */
export function repeatedCombo(diary: DiaryEntry[], ids: string[], today: string): boolean {
  const cur = new Set(ids);
  if (cur.size < 2) return false;
  const meals = new Map<string, Set<string>>();
  for (const e of diary) {
    if (!e.productId || e.date === today) continue;
    const k = `${e.date}|${e.meal}`;
    (meals.get(k) ?? meals.set(k, new Set()).get(k)!).add(e.productId);
  }
  for (const m of meals.values()) {
    let both = 0;
    for (const x of cur) if (m.has(x)) both++;
    if (both / (cur.size + m.size - both) >= 0.75) return true;
  }
  return false;
}

/** Предложить «Дать название?»: от двух продуктов, не из блюда, похожее уже было, отказа не было, такого блюда ещё нет. */
export function shouldOfferName(d: Pick<AppData, 'diary' | 'dishes' | 'dishPromptOff'> & { settings?: AppData['settings'] }, items: DraftItem[], today: string): boolean {
  if (d.settings?.memoryLearning === false) return false;
  if (items.some((i) => i.dish)) return false;
  const ids = items.filter((i) => i.product).map((i) => i.product!.id);
  const sig = comboSig(ids);
  if (new Set(ids).size < 2 || d.dishPromptOff?.includes(sig)) return false;
  if (d.dishes?.some((x) => comboSig(x.items.map((i) => i.productId)) === sig)) return false;
  return repeatedCombo(d.diary, ids, today);
}

export const cleanDishName = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 60);

/** Сохранить новое блюдо (или заменить одноимённое — человек явно назвал так же). */
export function saveDish(d: AppData, name: string, items: SavedDishItem[], now = new Date().toISOString()): AppData {
  const n = cleanDishName(name);
  if (!n || !items.length) return d;
  const list = d.dishes ?? [];
  const same = list.find((x) => norm(x.name) === norm(n));
  const dish: SavedDish = same ? { ...same, name: n, items, updatedAt: now } : { id: `dish-${uid()}`, name: n, items, createdAt: now, updatedAt: now };
  return { ...d, dishes: same ? list.map((x) => (x.id === same.id ? dish : x)) : [...list, dish] };
}
export const updateDishItems = (d: AppData, id: string, items: SavedDishItem[], now = new Date().toISOString()): AppData =>
  ({ ...d, dishes: (d.dishes ?? []).map((x) => (x.id === id && items.length ? { ...x, items, updatedAt: now } : x)) });
export const renameDish = (d: AppData, id: string, name: string, now = new Date().toISOString()): AppData =>
  cleanDishName(name) ? { ...d, dishes: (d.dishes ?? []).map((x) => (x.id === id ? { ...x, name: cleanDishName(name), updatedAt: now } : x)) } : d;
export const deleteDish = (d: AppData, id: string): AppData => ({ ...d, dishes: (d.dishes ?? []).filter((x) => x.id !== id) });
export const declineName = (d: AppData, ids: string[]): AppData => ({ ...d, dishPromptOff: [...new Set([...(d.dishPromptOff ?? []), comboSig(ids)])].slice(-200) });
