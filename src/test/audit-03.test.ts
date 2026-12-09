// Аудит 03: сверка выгрузки и точечные исправления (диеты, обходы фильтров, FIFO после полуночи, главная после 5:00, порции перекусов).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { catalogProducts } from '../data/catalog';
import { pickLot } from '../app/actions';
import { setDayStartHour } from '../domain/dates';
import { emptyPrefs } from '../domain/prefs';
import type { DiaryEntry, FridgeItem, Product } from '../domain/types';
import { servingOptions } from '../recommend/courses';
import { generateCombos, safety } from '../recommend/engine';
import { homeCard } from '../recommend/homeCard';
import { chains, comboTips, itemAllowed, lineInfo } from '../recommend/venueCombo';
import { TODAY, testCtx, testData, testProfile } from './fixtures';

afterEach(() => { vi.useRealTimers(); setDayStartHour(undefined); });
const P = (re: RegExp) => { const p = catalogProducts().find((x) => re.test(x.name)); if (!p) throw new Error(String(re)); return p; };
const ok = (p: Product, diet: string[], allergies: string[] = []) => safety(p, testProfile({ diet, allergies }), emptyPrefs()).ok;

describe('P0: строки выгрузки, где диета была нарушена', () => {
  const veg = ['вегетарианское'];
  it.each([
    [/^Корюшка запечённая/], [/^Клопсы с отварным/], [/^Окунь жареный/], [/^Чахохбили/], [/^Лакедра/], [/^Камбала жареная/],
    [/^Суп Том Пха Кай/], [/^Говяжьи щёчки/], [/^Бульон говяжий/], [/^Сэндвич крок-месье/], [/^Онигири «Филадельфия»/], [/^Паста с митболами/],
    [/^Голубцы тушёные в томатном соусе/], [/^Салат Цезарь классический/], [/^Клаб сэндвич с овощами гриль/],
  ])('вегетарианцу не предлагаем %s', (re) => expect(ok(P(re), veg)).toBe(false));
  it('вегетарианцу остаются явно овощные блюда', () => {
    for (const re of [/^Голубцы постные с полбой/, /^Перловка с шампиньонами/, /^Салат по-гречески/, /^Суп-пюре грибной постный/, /^Перец, фаршированный овощами, в томатном соусе/, /^Борщ овощной/]) expect(ok(P(re), veg), String(re)).toBe(true);
  });
  it('пост с рыбой: брецель с маслом, круассан, блины — нет; рыба — да', () => {
    expect(ok(P(/^Брецел по-швабски/), ['пост, рыба можно'])).toBe(false);
    expect(ok(P(/^Круассан «Премиум»/), ['пост, рыба можно'])).toBe(false);
    expect(ok(P(/^Окунь жареный/), ['пост, рыба можно'])).toBe(true);
    expect(ok(P(/^Окунь жареный/), ['пост'])).toBe(false);
  });
  it('без свинины: крок-месье и круассан с пармой исключены', () => {
    expect(ok(P(/^Сэндвич крок-месье/), ['без свинины'])).toBe(false);
    expect(ok(P(/^Круассан с пармой/), ['без свинины'])).toBe(false);
  });
  it('вегетарианский подбор обеда за 10 запусков не даёт мяса или рыбы по категориям каталога', () => {
    const d = testData({ profile: testProfile({ diet: ['вегетарианское'] }) });
    for (let seed = 0; seed < 10; seed++) for (const c of generateCombos(testCtx(d, 13), { situation: 'lunch', meal: 'lunch', seed, limit: 5 })) {
      for (const i of c.items) { const p = catalogProducts().find((x) => x.id === i.productId)!; expect(['Мясо', 'Птица', 'Рыба'], p.name).not.toContain(p.category); }
    }
  });
});

describe('P0: подсказки в кафе проходят фильтр', () => {
  it('«Больше белка» и «салат» не предлагают вегетарианцу мясо', () => {
    const vit = chains().find((c) => c.id === 'vkusnoitochka')!;
    const salad = vit.items.find((i) => i.role === 'salad' || i.role === 'veg')!;
    const lines = [lineInfo(vit, { itemId: vit.items.find((i) => /картофель фри/i.test(i.name))!.id, v: 0 })!];
    const ctx = testCtx(testData({ profile: testProfile({ diet: ['вегетарианское'] }) }), 13);
    const tips = comboTips(vit, lines, 700, 45, 'lunch', (i) => itemAllowed(ctx, i));
    for (const t of tips) for (const l of t.add ?? []) {
      const item = vit.items.find((i) => i.id === l.itemId)!;
      expect(itemAllowed(ctx, item), item.name).toBe(true);
    }
    expect(salad).toBeTruthy();
  });
});

describe('P1: FIFO после полуночи (сутки с 5:00)', () => {
  it('в 2:06 8-го партия «до 7-го» уже просрочена — списываем партию «до 10-го»', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2027, 4, 8, 2, 6));
    const lot = (id: string, exp: string): FridgeItem => ({ id, productId: 'x', name: 'x', packageWeight: 100, remainingGrams: 100, purchasedAt: '2027-05-01', expiresAt: exp, opened: false });
    expect(pickLot([lot('a', '2027-05-07'), lot('b', '2027-05-10')], 'x', '2027-05-07')!.id).toBe('b');
  });
});

describe('P1: главная после еды через границу 5:00', () => {
  it('еда в 4:30 (вчерашние сутки) — в 5:38 карточки «пора есть» нет', () => {
    const e: DiaryEntry = { id: 'e1', date: '2026-03-09', time: '04:30', meal: 'snack', productId: null, name: 'Еда', grams: 300, nutrients: { kcal: 500, protein: 30, fat: 20, carbs: 40, fiber: 0 }, approximate: false, source: 'user' } as DiaryEntry;
    const ctx = testCtx(testData({ diary: [e] }), 5);
    const c = homeCard({ ctx, home: undefined, nowMin: 5 * 60 + 38, nowISO: `${TODAY}T05:38:00`, hasFridgeCombo: true, hasRepeat: false, hasCombo: true });
    expect(c).toBeNull();
  });
});

describe('P1: порции перекуса для больших упаковок', () => {
  it('нэмы 160 г и творог 300 г на перекус — часть упаковки, не больше ~300 ккал', () => {
    for (const re of [/^Нэмы с креветками/, /^Творог 9%, «Вкуснотеево», 300 г/, /^Тартар из лосося \(сёмги\), «Азбука вкуса», 160 г/]) {
      const p = P(re);
      const g = servingOptions(p, undefined, false, true);
      expect(g.length, p.name).toBeGreaterThan(0);
      for (const x of g) expect((p.per100.kcal! * x) / 100, `${p.name} ${x} г`).toBeLessThanOrEqual(330);
      // Для обеда порция не урезается
      expect(Math.max(...servingOptions(p))).toBeGreaterThanOrEqual(Math.max(...g));
    }
  });
  it('тартар и карпаччо на перекус — не больше 120 г', () => {
    for (const p of catalogProducts().filter((x) => /тартар|карпаччо|севиче/i.test(x.name) && !x.venue)) {
      for (const g of servingOptions(p, undefined, false, true)) expect(g, p.name).toBeLessThanOrEqual(120);
    }
  });
});
