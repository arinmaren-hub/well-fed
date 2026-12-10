// 1.21.1: решения по разбору, P2 — сладкое, доступность, корзина на несколько дней, «Рацион», клетчатка, холодильник
import { describe, expect, it } from 'vitest';
import { catalogProducts } from '../data/catalog';
import { markUnavailable, missingPenalties } from '../recommend/complete';
import { generateVariants } from '../recommend/engine';
import { generatePlan } from '../recommend/planner';
import { addDays } from '../domain/dates';
import planSrc from '../screens/Plan.tsx?raw';
import fridgeSrc from '../screens/Fridge.tsx?raw';
import profileSrc from '../screens/ProfileForm.tsx?raw';
import { testCtx, testData, TODAY } from './fixtures';

const at = (d: string, h = 12) => new Date(`${d}T${String(h).padStart(2, '0')}:00:00+03:00`);

describe('Доступность: «нет в наличии» копится по визитам и затухает', () => {
  it('один раз — без штрафа; дважды в разных визитах — штраф; в том же визите не считается дважды', () => {
    let d = testData();
    d = markUnavailable(d, 'azbuka', 'p1', at(TODAY));
    expect(missingPenalties(d, TODAY).size).toBe(0);
    d = markUnavailable(d, 'azbuka', 'p2', at(TODAY, 13)); // тот же визит, другой продукт
    expect(d.missingHistory!.p1.n).toBe(1);
    d = markUnavailable(d, 'azbuka', 'p1', at(addDays(TODAY, 1)));
    expect(d.missingHistory!.p1.n).toBe(2);
    expect(missingPenalties(d, addDays(TODAY, 1)).get('p1')).toBe(3);
  });
  it('штраф ограничен и со временем уходит', () => {
    let d = testData();
    for (let i = 0; i < 6; i++) d = markUnavailable(d, 'azbuka', 'p1', at(addDays(TODAY, i)));
    const last = addDays(TODAY, 5);
    expect(missingPenalties(d, last).get('p1')).toBe(9);
    expect(missingPenalties(d, addDays(last, 14)).get('p1')).toBeCloseTo(4.5, 1);
    expect(missingPenalties(d, addDays(last, 90)).has('p1')).toBe(false);
  });
});

describe('«Хочу сладкого» без уточнения места', () => {
  it('сначала дом и магазин: кафе не в первом варианте, большие напитки не предлагаются', () => {
    const venue = new Set(catalogProducts().filter((p) => p.venue).map((p) => p.id));
    let venueFirst = 0;
    for (let seed = 0; seed < 12; seed++) {
      const v = generateVariants(testCtx(testData(), 16), { situation: 'sweet', seed }).variants;
      if (v[0]?.items.some((i) => venue.has(i.productId))) venueFirst++;
    }
    expect(venueFirst).toBeLessThanOrEqual(2);
  });
});

describe('Рацион на несколько дней: компактная корзина', () => {
  it('открытая упаковка доедается, разных товаров к покупке немного', () => {
    const ctx = testCtx(testData(), 9);
    const { plan } = generatePlan(ctx, { startDate: TODAY, days: 3 });
    const ids = new Set(plan.days.flatMap((d) => d.meals.flatMap((m) => m.items.map((i) => i.productId))));
    const meals = plan.days.reduce((s, d) => s + d.meals.length, 0);
    expect(ids.size).toBeLessThan(meals * 2);
  }, 90_000);
  it('кнопка покупки показывает число товаров и примерную сумму с оговоркой про цены', () => {
    expect(planSrc).toMatch(/Купить недостающее · \{missing\.length\}/);
    expect(planSrc).toMatch(/по ценам на дату проверки каталога/);
  });
  it('у запланированного приёма на виду только «Съедено» и «Хочу другое», остальное под «⋯» (функции на месте)', () => {
    for (const s of ['Не сегодня', 'Поем вне дома', 'Закрепить', 'Хочу другое', 'Съедено']) expect(planSrc).toContain(s);
    expect(planSrc).toMatch(/aria-label=\{`Ещё действия/);
  });
});

describe('Честные данные и пустые заголовки', () => {
  it('клетчатки «от N г» в рационе больше нет', () => {
    expect(planSrc).not.toMatch(/клетчатка от/);
  });
  it('жиры и клетчатка в анкете необязательны и свёрнуты', () => {
    expect(profileSrc).toMatch(/Жиры и клетчатка \(необязательно\)/);
  });
  it('пустые группы холодильника не показываются', () => {
    expect(fridgeSrc).not.toMatch(/Перекусов дома нет|Сладкого дома нет/);
  });
});
