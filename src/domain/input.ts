// Разбор чисел, введённых пользователем.

/** «72,5» и «72.5» → 72.5; пусто, мусор, два разделителя, бесконечность → null. */
export function parseDecimal(s: string): number | null {
  const t = s.trim().replace(/\s+/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(t) && !/^\d+\.$/.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

