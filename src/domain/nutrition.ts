import { naturalPortion } from './naturalUnits';
import type { Nutrients, Product } from './types';

export const round = (n: number, d = 0) => {
  const k = 10 ** d;
  return Math.round(n * k) / k;
};

/** Пищевая ценность для заданного веса. Неизвестные значения остаются null. */
/** Правдоподобные данные о калорийности: конечное число 0–900 ккал на 100 г и положительный вес упаковки. */
export function plausibleNutrition(p: Product): boolean {
  const k = p.per100.kcal;
  return k != null && Number.isFinite(k) && k >= 0 && k <= 900 && Number.isFinite(p.packageWeight) && p.packageWeight > 0;
}

const safeNum = (x: number) => (Number.isFinite(x) && x > 0 ? x : 0);

export function nutrientsFor(p: Product, grams: number): Nutrients {
  // 1.44.0: вес с костью (брутто) → КБЖУ по съедобной части; калорийность неизвестна — не ноль, а «неизвестно»
  const edible = p.weightBasis === 'bone_in' && p.edibleShare && p.edibleShare.share > 0 && p.edibleShare.share <= 1 ? p.edibleShare.share : 1;
  const f = (safeNum(grams) * edible) / 100;
  const v = (x: number | null) => (x == null ? null : safeNum(x) * f);
  const n: Nutrients = {
    kcal: safeNum(p.per100.kcal ?? 0) * f,
    protein: safeNum(p.per100.protein ?? 0) * f,
    fat: v(p.per100.fat),
    carbs: v(p.per100.carbs),
    fiber: v(p.per100.fiber),
  };
  if (p.per100.protein == null) n.proteinUnknown = true;
  if (p.per100.kcal == null) n.kcalUnknown = true;
  return n;
}

export function packageNutrients(p: Product): Nutrients {
  return nutrientsFor(p, p.packageWeight);
}

/** Сумма. Если хотя бы у одного слагаемого значение неизвестно, сумма помечается как неполная (null для клетчатки). */
export function sumNutrients(list: Nutrients[]): Nutrients & { kcalPartial: boolean; proteinPartial: boolean; fatPartial: boolean; carbsPartial: boolean; fiberPartial: boolean } {
  let kcal = 0, protein = 0, fat = 0, carbs = 0, fiber = 0;
  let fatPartial = false, carbsPartial = false, fiberPartial = false, proteinPartial = false, kcalPartial = false;
  let fatAny = false, carbsAny = false, fiberAny = false;
  for (const n of list) {
    kcal += n.kcal;
    protein += n.protein;
    if (n.proteinUnknown) proteinPartial = true;
    if (n.kcalUnknown) kcalPartial = true;
    if (n.fat == null) fatPartial = true; else { fat += n.fat; fatAny = true; }
    if (n.carbs == null) carbsPartial = true; else { carbs += n.carbs; carbsAny = true; }
    if (n.fiber == null) fiberPartial = true; else { fiber += n.fiber; fiberAny = true; }
  }
  return {
    kcal, protein,
    fat: fatAny ? fat : null,
    carbs: carbsAny ? carbs : null,
    fiber: fiberAny ? fiber : null,
    kcalPartial, proteinPartial, fatPartial, carbsPartial, fiberPartial,
  };
}

export const fmtKcal = (n: number) => `${Math.round(n)} ккал`;
export const fmtG = (n: number | null, unknown = 'нет данных') => (n == null ? unknown : `${round(n, n < 10 ? 1 : 0)} г`);

/** Единица количества товара: миллилитры для напитков (явно или «… 300 мл» в названии), иначе граммы. */
export function unitOf(p: Pick<Product, 'name'> & { unit?: 'g' | 'ml' }): 'g' | 'ml' {
  if (p.unit) return p.unit;
  return /\d\s*мл(?![а-яё])/i.test(p.name) ? 'ml' : 'g';
}
export const unitLabel = (p: Pick<Product, 'name'> & { unit?: 'g' | 'ml' }) => (unitOf(p) === 'ml' ? 'мл' : 'г');
/** «250 г» / «300 мл» */
export const amountLabel = (p: Pick<Product, 'name'> & { unit?: 'g' | 'ml' }, amount: number) => `${Math.round(amount)} ${unitLabel(p)}`;

export function portionLabel(p: Product, grams: number): string {
  const u = unitLabel(p);
  const amt = `${Math.round(grams)} ${u}`;
  const ratio = grams / p.packageWeight;
  const whole = p.venue ? 'порция' : 'упаковка';
  // 1.20.0: естественные единицы — «1 яблоко», «около 7 помидоров черри», «1 котлета из упаковки»
  const nat = naturalPortion(p, grams);
  if (nat) return nat;
  // Обычные продукты без упаковки (огурцы, помидоры, банан) — штуками, а не «упаковка»
  const pc0 = p.store === 'generic' ? pieceOf(p) : null;
  if (pc0) { const n = Math.round((grams / pc0.grams) * 2) / 2; if (n > 0 && Math.abs(n * pc0.grams - grams) <= pc0.grams * 0.1) return `${piecesLabel(n, pc0.unit)}, ${amt}`; }
  // 1.46.0: продукт общего справочника — без выдуманной упаковки: «3 голубца», «2 порции», иначе просто вес
  if (p.store === 'reference') {
    const units = p.refUnits ?? [];
    for (const ru of [units.find((x) => x.id === 'piece'), units.find((x) => x.default)]) {
      if (!ru || ru.grams <= 0) continue;
      const n = grams / ru.grams, k = Math.round(n);
      if (k >= 1 && Math.abs(n - k) <= 0.1) return `${k} ${ruForm(k, ru.forms)}, ${amt}`;
    }
    return amt;
  }
  if (Math.abs(ratio - 1) < 0.02) return `${whole}, ${p.packageWeight} ${u}`;
  if (Math.abs(ratio - 0.5) < 0.02) return `${p.venue ? 'половина порции' : 'половина упаковки'}, ${amt}`;
  if (Math.abs(ratio - 2) < 0.02) return `${p.venue ? '2 порции' : '2 упаковки'}, ${amt}`;
  if (Math.abs(ratio - 1 / 3) < 0.02) return `${p.venue ? 'треть порции' : 'треть упаковки'}, ${amt}`;
  const pc = pieceOf(p);
  if (pc) { const n = Math.round((grams / pc.grams) * 2) / 2; if (n > 0 && Math.abs(n * pc.grams - grams) <= pc.grams * 0.1) return `${piecesLabel(n, pc.unit)}, ${amt}`; }
  return amt;
}

function ruForm(n: number, forms: string[]): string {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? forms[0] : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? (forms[1] ?? forms[0]) : (forms[2] ?? forms[1] ?? forms[0]);
}

/** Сколько весит одна штука: из каталога или из названия («4 шт в наборе, 300 г»). Ягоды — горстями. */
export function pieceOf(p: Product): { unit: string; grams: number } | null {
  if (p.piece) return p.piece;
  const m = p.name.match(/(\d+)\s*шт/);
  if (m && Number(m[1]) > 1) return { unit: 'шт', grams: Math.round(p.packageWeight / Number(m[1])) };
  if (/голубик|черник|малин|клубник|ягод/i.test(p.name)) return { unit: 'горсть', grams: 50 };
  if (/орех|миндал|кешью|фундук|семечк/i.test(p.name)) return { unit: 'горсть', grams: 30 };
  return null;
}

/**
 * 1.48.3: штучная мера для записи и правки съеденного: как pieceOf, плюс «штука» общего справочника
 * (яйцо, котлета, голубец — у них штука лежит в refUnits). Граммы остаются источником правды.
 */
export function eatPieceOf(p: Product): { unit: string; grams: number; forms?: [string, string, string] } | null {
  const pc = pieceOf(p);
  if (pc) return pc;
  const ru = p.refUnits?.find((x) => x.id === 'piece');
  return ru && ru.grams > 0 ? { unit: ru.forms[0], grams: ru.grams, forms: ru.forms } : null;
}

/** «2 яйца», «1 котлета»; дробное — «1,5 шт.» (формы слова для дробей не нужны). */
export function pieceCountLabel(n: number, pc: { unit: string; forms?: [string, string, string] }): string {
  return pc.forms && Number.isInteger(n) ? `${n} ${ruForm(n, pc.forms)}` : piecesLabel(n, pc.unit);
}

/** Сколько штук в этих граммах, если вес близок к целой или половинной штуке (±10 %); иначе null. */
export function piecesIn(grams: number, pc: { grams: number }): number | null {
  const n = Math.round((grams / pc.grams) * 2) / 2;
  return n > 0 && Math.abs(n * pc.grams - grams) <= pc.grams * 0.1 ? n : null;
}

/** Количество в строке дневника: «2 яйца · 100 г» для штучного, иначе «100 г». */
export function entryAmountLabel(e: { name: string; grams: number | null; unit?: 'g' | 'ml' }, p?: Product | null): string {
  if (!e.grams) return '';
  const amt = `${Math.round(e.grams)} ${unitLabel(e)}`;
  const pc = p ? eatPieceOf(p) : null;
  const n = pc ? piecesIn(e.grams, pc) : null;
  return pc && n ? `${pieceCountLabel(n, pc)} · ${amt}` : amt;
}

export function piecesLabel(n: number, unit: string): string {
  const v = Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ',');
  return unit === 'горсть' ? `${v} ${n === 1 ? 'горсть' : n > 1 && n < 5 ? 'горсти' : 'горстей'}` : `${v} шт.`;
}

/** Короткое название для списков: без веса и страны, но с брендом, если это не кулинария. */
export function displayName(p: { name: string; brand?: string | null }): string {
  // Делим только по «запятая + пробел», чтобы не резать «8,2%»; отбрасываем бренд, вес, страну
  const segs = p.name.split(/,\s+/);
  const keep: string[] = [segs[0]];
  for (const s of segs.slice(1)) {
    const t = s.trim();
    if (/^[\d≈~]/.test(t) || /^«[^«»]*»$/.test(t) || /^[A-Za-z0-9'&.\s-]+(«.*»)?$/.test(t) || /уже готово|считаем калории|taste of|порция|россия|бельгия|великобритания|беларусь|италия|турция|сербия|греция|франция|швейцария|бзмж/i.test(t)) break;
    if (p.brand && t.replace(/[«»"]/g, '').includes(p.brand.replace(/[«»"]/g, ''))) break;
    keep.push(t);
  }
  const base = keep.join(', ').replace(/\s*(TASTE OF\s*)?«?(Уже Готово|Считаем калории)»?.*$/i, '').replace(/\s+\d+([.,]\d+)?\s*(г|кг|мл|л)\b.*$/i, '').replace(/[«»"]/g, '').trim();
  if (!p.brand) return base;
  const b = p.brand.replace(/[«»"]/g, '');
  return base.toLowerCase().includes(b.toLowerCase()) ? base : `${base}, ${b}`;
}
