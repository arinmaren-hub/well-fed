import { describe, expect, it } from 'vitest';
import { chains, comboTips, lineInfo, suggestOrders, totals, variantNut, mealTarget, type LineInfo } from '../recommend/venueCombo';
import { catalogProducts, isVenueProduct } from '../data/catalog';
import { nutrientsFor } from '../domain/nutrition';
import { shoppingList } from '../recommend/planner';
import { generatePlan } from '../recommend/planner';
import { testCtx, testData, testProfile } from './fixtures';
import type { MealType } from '../domain/types';

const vit = chains().find((c) => c.id === 'vkusnoitochka')!;
const kar = chains().find((c) => c.id === 'karavaevy')!;
const m2 = chains().find((c) => c.id === 'm2')!;
const sm = chains().find((c) => c.id === 'sentimenti')!;

describe('Заведения: данные', () => {
  it('все категории и варианты сохранены', () => {
    expect(vit.items.length).toBe(113);
    expect(kar.items.length).toBe(180);
    expect(new Set(vit.items.map((i) => i.group)).size).toBe(11);
    expect(new Set(kar.items.map((i) => i.group)).size).toBe(12);
  });

  it('продукт каталога совпадает с вариантом меню по калориям', () => {
    const products = catalogProducts();
    for (const c of chains()) for (const it of c.items) for (const v of it.variants) {
      if (!v.productId) continue;
      const p = products.find((x) => x.id === v.productId)!;
      expect(p, v.productId).toBeTruthy();
      expect(p.reliability).toBe('approximate');
      expect(isVenueProduct(p)).toBe(true);
      expect(Math.abs(nutrientsFor(p, p.packageWeight).kcal - v.nutrition!.kcal)).toBeLessThan(2);
    }
  });

  it('без данных — не выдаём ноль за значение', () => {
    const missing = vit.items.flatMap((i) => i.variants).filter((v) => v.status === 'missing');
    expect(missing.length).toBeGreaterThan(0);
    for (const v of missing) expect(variantNut(v).known).toBe(false);
  });

  it('расхождение источников показывается диапазоном', () => {
    const v = vit.items.find((i) => i.name === 'Биг Спешиал')!.variants[0];
    const n = variantNut(v);
    expect(n.kmin).toBe(756);
    expect(n.kmax).toBe(800);
  });
});

describe('Заведения: подбор и подсказки', () => {
  for (const [venue, meals] of [[vit, ['breakfast', 'lunch', 'dinner', 'snack']], [kar, ['breakfast', 'lunch', 'dinner']], [m2, ['breakfast', 'lunch', 'dinner']], [sm, ['lunch', 'dinner']]] as const) {
    for (const meal of meals as readonly MealType[]) {
      it(`${venue.name}: подбор на «${meal}» только из этого заведения`, () => {
        const ctx = testCtx(testData(), meal === 'breakfast' ? 9 : 14);
        const r = suggestOrders(ctx, venue, meal);
        expect(r.orders.length).toBeGreaterThan(0);
        for (const o of r.orders) for (const i of o.variant.items) expect(i.productId.startsWith(venue.id === 'vkusnoitochka' ? 'vit-' : venue.id === 'm2' ? 'm2-' : venue.id === 'sentimenti' ? 'sm-' : 'kar-')).toBe(true);
      });
    }
  }

  it('Караваевы: обед из нескольких блюд', () => {
    const ctx = testCtx(testData(), 13);
    const r = suggestOrders(ctx, kar, 'lunch');
    expect(r.orders.some((o) => o.lines.length >= 2)).toBe(true);
  });

  it('аллергия на молоко соблюдается и в заведении', () => {
    const ctx = testCtx(testData({ profile: testProfile({ allergies: ['молоко'] }) }), 13);
    const r = suggestOrders(ctx, vit, 'lunch');
    for (const o of r.orders) for (const i of o.variant.items) {
      const p = ctx.products.find((x) => x.id === i.productId)!;
      expect(/сыр|молок|сливоч/i.test(p.name), p.name).toBe(false);
    }
  });

  it('ВИТ: подсказки — заменить сладкий напиток, добавить овощи, уменьшить картофель', () => {
    const ctx = testCtx(testData(), 13);
    const find = (name: string, label?: string) => { const it = vit.items.find((i) => i.name === name)!; return { itemId: it.id, v: label ? it.variants.findIndex((v) => v.label === label) : 0 }; };
    const burger = vit.items.find((i) => i.group === 'Бургеры' && i.variants[0].nutrition)!;
    const cola = vit.items.find((i) => isFinite(variantNut(i.variants[0]).kcal) && i.role === 'drink' && variantNut(i.variants[0]).kcal > 150)!;
    const lines = [{ itemId: burger.id, v: 0 }, find('Картофель фри', 'двойной'), { itemId: cola.id, v: 0 }].map((l) => lineInfo(vit, l)!) as LineInfo[];
    const mb = mealTarget(ctx, 'lunch');
    const tips = comboTips(vit, lines, mb.kcal, mb.protein, 'lunch');
    const text = tips.map((t) => t.text).join('\n');
    expect(text).toMatch(/Больше плана/);
    expect(text).toMatch(/будет на \d+ ккал меньше/);
    // 1.21.0: одна подсказка за раз — при переборе не советуем одновременно добавить салат или поменять напиток
    expect(text).not.toMatch(/ещё салат/);
    expect(tips.filter((t) => t.add?.length || /^Больше плана/.test(t.text)).length).toBe(1);
    // Без перебора — следующая по важности подсказка (напиток без сахара)
    const light = comboTips(vit, [lineInfo(vit, { itemId: cola.id, v: 0 })!, lineInfo(vit, { itemId: burger.id, v: 0 })!] as LineInfo[], 5000, mb.protein, 'lunch');
    expect(light.map((t) => t.text).join('\n')).toMatch(/без сахара/);
    for (const t of tips) for (const a of t.add ?? []) expect(lineInfo(vit, a)?.known).toBe(true);
    expect(totals(lines).kmin).toBeGreaterThan(mb.kcal);
  });

  it('рацион может включать заведения, но они не попадают в список покупок', () => {
    const ctx = testCtx(testData());
    const { plan } = generatePlan(ctx, { startDate: ctx.today, days: 7 });
    const list = shoppingList(ctx.products, plan, [], ctx.today);
    for (const l of list) expect(isVenueProduct(ctx.products.find((p) => p.id === l.productId)!)).toBe(false);
  });
});

describe('М2 Органик Клуб', () => {
  it('28 блюд, без цен, все с примерными КБЖУ (оценка веса порции)', () => {
    expect(m2.items.length).toBe(28);
    for (const i of m2.items) for (const v of i.variants) {
      expect(v.price).toBeNull();
      expect(v.status).toBe('estimate');
      expect(variantNut(v).known).toBe(true);
    }
  });
  it('блюда есть в каталоге как продукты заведения', () => {
    const ps = catalogProducts().filter((p) => p.store === 'm2');
    expect(ps.length).toBe(28);
    expect(ps.every((p) => isVenueProduct(p) && p.price == null)).toBe(true);
  });
});

describe('Senti Menti', () => {
  it('32 блюда, без цен, все — оценка по рецепту, КБЖУ сходятся с калориями', () => {
    expect(sm.items.length).toBe(32);
    for (const i of sm.items) for (const v of i.variants) {
      expect(v.price).toBeNull();
      expect(v.status).toBe('guess');
      const n = v.nutrition!;
      expect(Math.abs(4 * n.protein! + 9 * n.fat! + 4 * n.carbs! - n.kcal)).toBeLessThan(15);
    }
  });
});
