// 1.28.x: меню кофеен (Скуратов) для быстрого ввода. Каждая позиция — «продукт кафе» (venue: true): в Магазин,
// холодильник и подсказки не попадает. Напиток — объёмом из меню (маленький / средний / большой) на коровьем молоке
// по умолчанию; КБЖУ на 100 мл — из записи меню. Позиции без КБЖУ не превращаются в ноль: их просто нет в разборе.
import type { Product } from '../domain/types';
import { venues, type Variant } from '../screens/Venue';

export interface CafeSize { size: number; label: string }
const SIZE_NAMES = ['Маленький', 'Средний', 'Большой'];

let cache: { key: unknown; list: Product[]; sizes: Map<string, CafeSize[]> } | null = null;

function build() {
  const vs = venues();
  if (cache && cache.key === vs) return cache;
  const list: Product[] = [];
  const sizes = new Map<string, CafeSize[]>();
  for (const v of vs) {
    const store = v.id.replace(/-msk$/, '');
    for (const it of v.items) {
      // Базовый вариант: коровье молоко (или без молока), с известными КБЖУ и объёмом
      const base = it.variants.filter((x: Variant) => (x.milk == null || x.milk === 'коровье') && x.nutrition && x.size && x.nutrition.kcal != null);
      if (!base.length) continue;
      const sorted = [...base].sort((a, b) => a.size! - b.size!);
      const mid = sorted[Math.floor((sorted.length - 1) / 2)];
      const n = mid.nutrition!;
      const k = 100 / mid.size!;
      const ml = mid.unit !== 'g';
      const exact = mid.status === 'checked' && !mid.review && !mid.kcalMismatch;
      const id = `${it.id}`;
      list.push({
        id, store, name: `${it.name}, ${v.name}`, brand: null, manufacturer: v.name, category: it.group, role: (it.kind === 'drink' ? 'drink' : 'snack') as Product['role'],
        meals: ['breakfast', 'lunch', 'dinner', 'snack'], cuisine: null, serve: 'hot', packageWeight: mid.size!,
        per100: { kcal: n.kcal * k, protein: n.protein == null ? null : n.protein * k, fat: n.fat == null ? null : n.fat * k, carbs: n.carbs == null ? null : n.carbs * k, fiber: null },
        price: null, url: null, allergens: [], allergensKnown: false, heating: 'none', heatingInstructions: null, airfryer: 'no', portionable: false,
        source: v.source, checkedAt: '', reliability: exact ? 'verified' : 'approximate', venue: true, unit: ml ? 'ml' : 'g',
      });
      if (sorted.length > 1) sizes.set(id, sorted.map((x, i) => ({ size: x.size!, label: sorted.length === 3 ? SIZE_NAMES[i] : i === 0 ? 'Маленький' : i === sorted.length - 1 ? 'Большой' : 'Средний' })));
    }
  }
  cache = { key: vs, list, sizes };
  return cache;
}

export const cafeProducts = (): Product[] => build().list;
/** Объёмы напитка из меню: «Маленький 250 мл / Средний 350 мл / Большой 450 мл». */
export const cafeSizes = (id: string): CafeSize[] | undefined => build().sizes.get(id);
