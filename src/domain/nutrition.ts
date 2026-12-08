import type { Nutrients, Product } from './types';

export const round = (n: number, d = 0) => {
  const k = 10 ** d;
  return Math.round(n * k) / k;
};

/** Пищевая ценность для заданного веса. Неизвестные значения остаются null. */
export function nutrientsFor(p: Product, grams: number): Nutrients {
  const f = grams / 100;
  const v = (x: number | null) => (x == null ? null : x * f);
  return {
    kcal: (p.per100.kcal ?? 0) * f,
    protein: (p.per100.protein ?? 0) * f,
    fat: v(p.per100.fat),
    carbs: v(p.per100.carbs),
    fiber: v(p.per100.fiber),
  };
}

export function packageNutrients(p: Product): Nutrients {
  return nutrientsFor(p, p.packageWeight);
}

/** Сумма. Если хотя бы у одного слагаемого значение неизвестно, сумма помечается как неполная (null для клетчатки). */
export function sumNutrients(list: Nutrients[]): Nutrients & { fatPartial: boolean; carbsPartial: boolean; fiberPartial: boolean } {
  let kcal = 0, protein = 0, fat = 0, carbs = 0, fiber = 0;
  let fatPartial = false, carbsPartial = false, fiberPartial = false;
  let fatAny = false, carbsAny = false, fiberAny = false;
  for (const n of list) {
    kcal += n.kcal;
    protein += n.protein;
    if (n.fat == null) fatPartial = true; else { fat += n.fat; fatAny = true; }
    if (n.carbs == null) carbsPartial = true; else { carbs += n.carbs; carbsAny = true; }
    if (n.fiber == null) fiberPartial = true; else { fiber += n.fiber; fiberAny = true; }
  }
  return {
    kcal, protein,
    fat: fatAny ? fat : null,
    carbs: carbsAny ? carbs : null,
    fiber: fiberAny ? fiber : null,
    fatPartial, carbsPartial, fiberPartial,
  };
}

export const fmtKcal = (n: number) => `${Math.round(n)} ккал`;
export const fmtG = (n: number | null, unknown = 'нет данных') => (n == null ? unknown : `${round(n, n < 10 ? 1 : 0)} г`);

export function portionLabel(p: Product, grams: number): string {
  const ratio = grams / p.packageWeight;
  if (Math.abs(ratio - 1) < 0.02) return `упаковка, ${p.packageWeight} г`;
  if (Math.abs(ratio - 0.5) < 0.02) return `половина упаковки, ${Math.round(grams)} г`;
  if (Math.abs(ratio - 2) < 0.02) return `2 упаковки, ${Math.round(grams)} г`;
  if (Math.abs(ratio - 1 / 3) < 0.02) return `треть упаковки, ${Math.round(grams)} г`;
  return `${Math.round(grams)} г`;
}
