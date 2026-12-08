// Сводная спецификация, этап 1: политика намерений (без навязанных дополнений) и запись с точной отменой.
import { describe, expect, it } from 'vitest';
import { catalogProducts } from '../data/catalog';
import { generateVariants, productIndex } from '../recommend/engine';
import { gateTemplates } from '../recommend/intent';
import { todayInsights } from '../recommend/insights';
import { analyzeCart } from '../recommend/cart';
import { chains, comboTips, lineInfo, mealTarget, type LineInfo } from '../recommend/venueCombo';
import { transaction } from '../app/transaction';
import { buy, logCombo, logEaten } from '../app/actions';
import { consumeFromFridge, diaryEntryFor } from '../domain/fridge';
import { testCtx, testData, TODAY } from './fixtures';
import type { Role } from '../domain/types';

const products = catalogProducts();
const idx = productIndex(products);
const roleOf = (id: string) => idx.get(id)!.role;
const find = (id: string) => idx.get(id)!;
const food = products.find((p) => p.id === 'av-308704')!;

describe('Политика намерений: ничего не навязываем', () => {
  it('без просьбы о сладком в шаблонах нет десертов и вредностей', () => {
    const t: Role[][] = [['dairy'], ['dessert'], ['snack', 'fruit'], ['treat']];
    expect(gateTemplates(t, 'snack')).toEqual([['dairy'], ['snack', 'fruit']]);
    expect(gateTemplates(t, 'dessert')).toEqual(t);
    expect(gateTemplates([['drink'], ['drink', 'dessert']], 'beverage_only')).toEqual([['drink']]);
  });

  it('перекус и приёмы пищи: десерт не появляется сам, даже при большом остатке калорий', () => {
    for (const situation of ['snack', 'lunch', 'dinner', 'breakfast', 'surprise'] as const)
      for (const hour of [10, 13, 16, 20]) {
        const r = generateVariants(testCtx(testData(), hour), { situation });
        for (const v of r.variants) for (const i of v.items) expect(['dessert', 'treat'], `${situation} ${hour}: ${i.productId}`).not.toContain(roleOf(i.productId));
      }
  });

  it('по просьбе «Хочу сладкого» десерты есть', () => {
    const r = generateVariants(testCtx(testData(), 16), { situation: 'sweet' });
    expect(r.variants.some((v) => v.items.some((i) => roleOf(i.productId) === 'dessert'))).toBe(true);
  });

  it('главный экран не предлагает десерт или белок «для добора»', () => {
    for (const hour of [9, 13, 15, 18, 21]) {
      const ids = todayInsights(testCtx(testData(), hour)).map((i) => i.id);
      expect(ids).not.toContain('dessert');
      expect(ids).not.toContain('protein');
    }
  });

  it('корзина в магазине не добавляет десерт сама', () => {
    for (const scenario of ['meal', 'single', 'day'] as const) {
      const a = analyzeCart(testCtx(testData(), 13), [{ key: 'a', productId: food.id, grams: food.packageWeight }], scenario, 'lunch');
      expect(a.suggestions.map((s) => s.kind)).not.toContain('dessert');
    }
  });

  it('«Вкусно — и точка»: один бургер без гарнира, напитка и соуса не превращается в комбо', () => {
    const vit = chains().find((c) => c.id === 'vkusnoitochka')!;
    const ctx = testCtx(testData(), 13);
    const burger = vit.items.find((i) => i.group === 'Бургеры' && i.variants[0].nutrition && i.variants[0].nutrition.kcal < 450)!;
    const lines = [lineInfo(vit, { itemId: burger.id, v: 0 })!] as LineInfo[];
    const mb = mealTarget(ctx, 'lunch');
    const tips = comboTips(vit, lines, mb.kcal, mb.protein, 'lunch');
    for (const t of tips) for (const a of t.add ?? []) {
      const role = vit.items.find((i) => i.id === a.itemId)!.role;
      expect(['side', 'drink', 'dessert'], t.text).not.toContain(role);
    }
  });
});

describe('Запись с отменой', () => {
  it('«Отменить» убирает ровно эту запись и не трогает более поздние', () => {
    const d0 = testData();
    const t = transaction(d0, logEaten(d0, food, 200, 'lunch'), 'tx1');
    expect(t.next.diary).toHaveLength(1);
    const later = logEaten(t.next, find('av-308704'), 100, 'dinner'); // другое действие после
    const back = t.undo(later);
    expect(back.diary).toHaveLength(1);
    expect(back.diary[0].meal).toBe('dinner');
  });

  it('отмена возвращает списанное из холодильника и обучение предпочтений', () => {
    const d0 = buy(testData(), food, 1);
    const f = d0.fridge[0];
    const t = transaction(d0, logCombo(d0, [{ productId: food.id, grams: food.packageWeight }], 'lunch', find), 'tx2');
    expect(t.next.fridge.find((x) => x.id === f.id)?.remainingGrams ?? 0).toBeLessThan(f.remainingGrams);
    const back = t.undo(t.next);
    expect(back.fridge.find((x) => x.id === f.id)).toEqual(f);
    expect(back.diary).toHaveLength(0);
    expect(back.prefs.scores[food.id]).toBe(d0.prefs.scores[food.id]);
    expect(back.prefs.hotPreference).toBe(d0.prefs.hotPreference);
  });

  it('повторный вызов действия (как в строгом режиме React) даёт ту же отмену', () => {
    const d0 = testData();
    const a = transaction(d0, logEaten(d0, food, 200, 'lunch'), 'tx3');
    const b = transaction(d0, logEaten(d0, food, 200, 'lunch'), 'tx3');
    // в данные попал результат второго вызова, а отмена взята от первого
    expect(a.undo(b.next).diary).toHaveLength(0);
  });

  it('частичное съедание из холодильника и отмена: остаток не уходит в минус и восстанавливается', () => {
    const d0 = buy(testData(), food, 2);
    const id = d0.fridge[0].id;
    const r = consumeFromFridge(d0.fridge, id, food.packageWeight / 2, food, TODAY, 'lunch');
    const t = transaction(d0, { ...d0, fridge: r.fridge, diary: [...d0.diary, r.entry] }, 'tx4');
    expect(t.next.fridge.every((x) => x.remainingGrams >= 0)).toBe(true);
    expect(t.undo(t.next).fridge).toEqual(d0.fridge);
    void diaryEntryFor;
  });
});
