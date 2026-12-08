// Составные готовые блюда: что уже внутри (белок, гарнир, овощи, соус) и мягкая оценка связности.
import { describe, expect, it } from 'vitest';
import { addDays } from '../domain/dates';
import type { FridgeItem, Product } from '../domain/types';
import { catalogProducts } from '../data/catalog';
import { completeMeal, selectionSufficient } from '../recommend/complete';
import { coherencePenalty, compositionOf, culinaryException, mealCompatibility } from '../recommend/courses';
import { generateCombos } from '../recommend/engine';
import { testCtx, testData, TODAY } from './fixtures';

const shop = () => catalogProducts().filter((p) => !p.venue && p.store === 'azbuka');
const byName = (re: RegExp) => { const p = shop().find((x) => re.test(x.name)); if (!p) throw new Error(`нет в каталоге: ${re}`); return p; };
const fridgeOf = (p: Product): FridgeItem => ({ id: 'f-' + p.id, productId: p.id, name: p.name, packageWeight: p.packageWeight, remainingGrams: p.packageWeight, purchasedAt: TODAY, expiresAt: addDays(TODAY, 1), opened: false });

const chickenRice = () => byName(/^Филе куриное отварное с грибным соусом и рисом/);
const stuffedPepper = () => byName(/^Перец, фаршированный овощами/);

describe('Состав готового блюда', () => {
  it('курица с рисом — белок, гарнир и соус внутри; самостоятельное блюдо', () => {
    const c = compositionOf(chickenRice());
    expect(c).toMatchObject({ protein: true, starch: true, standalone: true, sauce: 'mushroom' });
  });
  it('фаршированный перец — сложное овощное блюдо, а не простой гарнир', () => {
    const c = compositionOf(stuffedPepper());
    expect(c.composedVeg).toBe(true);
    expect(c.simple).toBe(false);
  });
  it('простые овощи и зелёный салат — простая добавка', () => {
    expect(compositionOf(byName(/^Овощи на пару натуральные/)).simple).toBe(true);
    expect(compositionOf(byName(/^Салат из свежей капусты/)).simple).toBe(true);
  });
  it('плов, лазанья, бефстроганов с пюре — гарнир уже внутри', () => {
    for (const re of [/^Плов узбекский/, /^Лазанья Болоньезе/, /^Бефстроганов из говядины с картофельным пюре/]) {
      expect(compositionOf(byName(re)).starch, String(re)).toBe(true);
      expect(compositionOf(byName(re)).standalone, String(re)).toBe(true);
    }
  });
});

describe('Связность: примеры из аудита', () => {
  const pen = (a: Product, b: Product) => coherencePenalty([a, b]).penalty;
  it('курица с рисом + фаршированный перец — штраф', () => expect(pen(chickenRice(), stuffedPepper())).toBeGreaterThanOrEqual(25));
  it('лазанья + паста — штраф', () => expect(pen(byName(/^Лазанья Болоньезе/), byName(/^Фарфалле с сырным соусом/))).toBeGreaterThanOrEqual(35));
  it('бефстроганов с пюре + гречка — штраф', () => expect(pen(byName(/^Бефстроганов/), byName(/^Гречка отварная/))).toBeGreaterThanOrEqual(35));
  it('плов + ещё один сытный гарнир — штраф', () => expect(pen(byName(/^Плов узбекский/), byName(/^Картофель по-деревенски/))).toBeGreaterThanOrEqual(35));
  it('рыба с овощами + простой зелёный салат — без штрафа (небольшой плюс)', () => expect(pen(byName(/^Треска на пару с овощами/), byName(/^Салат из свежей капусты/))).toBeLessThanOrEqual(0));
  it('котлета + пюре — обычная пара без штрафа', () => expect(pen(byName(/^Котлеты из говядины паровые/), byName(/^Пюре картофельное «Уже готово»/))).toBe(0));
  it('при сильном голоде штраф мягче, выбор человека не штрафуется', () => {
    const a = chickenRice(), b = stuffedPepper();
    expect(coherencePenalty([a, b], { hungry: true }).penalty).toBeLessThan(pen(a, b));
    expect(coherencePenalty([a, b], { fixed: new Set([a.id, b.id]) }).penalty).toBeLessThanOrEqual(0);
  });
});

describe('Подбор с составными блюдами', () => {
  it('курица с рисом дома и перец дома: запасы не перевешивают связность', () => {
    const d = { ...testData(), fridge: [fridgeOf(chickenRice()), fridgeOf(stuffedPepper())] };
    const ctx = testCtx(d, 19);
    const top = generateCombos(ctx, { situation: 'dinner', meal: 'dinner', limit: 20 });
    const both = (ids: string[]) => ids.includes(chickenRice().id) && ids.includes(stuffedPepper().id);
    expect(top.length).toBeGreaterThan(0);
    expect(both(top[0].items.map((i) => i.productId))).toBe(false);
  });
  it('«А с чем сочетать?» к курице с рисом: без второго гарнира и второго сложного блюда', () => {
    const ctx = testCtx(testData(), 19);
    const a = chickenRice();
    const r = completeMeal(ctx, [{ productId: a.id, grams: a.packageWeight }], { meal: 'dinner' });
    for (const c of r.combos.slice(0, 3)) {
      const added = c.items.filter((i) => i.productId !== a.id).map((i) => shop().find((p) => p.id === i.productId)!);
      for (const p of added) {
        expect(compositionOf(p).starch, p.name).toBe(false);
        expect(compositionOf(p).standalone, p.name).toBe(false);
      }
    }
  });
  it('одно самостоятельное блюдо может быть достаточным приёмом', () => {
    const ctx = testCtx(testData(), 13);
    const p = byName(/^Котлеты домашние из телятины и свинины жареные с картофельным пюре/);
    expect(selectionSufficient(ctx, [{ productId: p.id, grams: p.packageWeight }], 'lunch')).toBe(true);
  });
  it('выбор человека: два основных или сладкое к солёному не запрещаются, если выбраны им самим', () => {
    const a = byName(/^Котлеты из говядины паровые/), b = byName(/^Биточки из индейки запеченные/);
    expect(mealCompatibility([a, b], 'lunch').ok).toBe(false);
    expect(mealCompatibility([a, b], 'lunch', { fixed: new Set([a.id, b.id]) }).ok).toBe(true);
  });
});

describe('Кулинарные исключения вместо общих запретов', () => {
  const mk = (name: string, role: Product['role']): Product => ({ ...shop()[0], id: 'x-' + name, name, role, venue: undefined });
  it('утка с яблоком, рыба с лимоном, борщ со сметаной, шашлык с айраном', () => {
    expect(culinaryException(mk('Утка запечённая', 'main'), mk('Яблоко', 'fruit'))).toBe(true);
    expect(culinaryException(mk('Лосось на гриле', 'main'), mk('Лимон', 'fruit'))).toBe(true);
    expect(culinaryException(mk('Суп борщ', 'soup'), mk('Сметана 15%', 'dairy'))).toBe(true);
    expect(culinaryException(mk('Шашлык из свинины', 'main'), mk('Айран', 'dairy'))).toBe(true);
  });
  it('но не курица с йогуртом и не котлета с бананом', () => {
    expect(culinaryException(mk('Котлеты из курицы', 'main'), mk('Йогурт питьевой клубничный', 'dairy'))).toBe(false);
    expect(culinaryException(mk('Котлеты из говядины', 'main'), mk('Банан', 'fruit'))).toBe(false);
    expect(mealCompatibility([mk('Котлеты из говядины', 'main'), mk('Банан', 'fruit')], 'lunch').ok).toBe(false);
    expect(mealCompatibility([mk('Утка запечённая', 'main'), mk('Яблоко печёное', 'fruit')], 'dinner').ok).toBe(true);
  });
});

describe('Выпечка, десерты и напитки', () => {
  const cat = () => catalogProducts().filter((p) => !p.venue);
  it('сладкая и солёная выпечка различаются', async () => {
    const { flavorOf } = await import('../recommend/courses');
    const sweet = cat().filter((p) => /^Пирожок домашний с (вишней|яблоками)|^Штрудель|^Круассан миндальный/.test(p.name));
    const savory = cat().filter((p) => /^Пирожок домашний с (мясом|капустой|картофелем)|^Самса|^Хачапури|^Слойка с сосиской/.test(p.name));
    expect(sweet.length).toBeGreaterThan(2);
    expect(savory.length).toBeGreaterThan(2);
    for (const p of sweet) expect(flavorOf(p), p.name).toBe('sweet');
    for (const p of savory) expect(flavorOf(p), p.name).toBe('savory');
  });
  it('целый торт и пирог — кусок, а не вся упаковка', async () => {
    const { servingOptions } = await import('../recommend/courses');
    for (const p of cat().filter((x) => /^Торт|^Пирог /.test(x.name) && x.packageWeight > 300)) {
      expect(Math.max(...servingOptions(p)), p.name).toBeLessThanOrEqual(200);
    }
  });
  it('к напитку еда не добавляется; к пирожному, выбранному человеком, — напиток, а не ещё еда', () => {
    const ctx = testCtx(testData(), 16);
    const drink = cat().find((p) => p.role === 'drink')!;
    expect(completeMeal(ctx, [{ productId: drink.id, grams: drink.packageWeight }]).combos).toHaveLength(0);
    const cake = cat().find((p) => /^Пирожное «Прага»/.test(p.name))!;
    const r = completeMeal(ctx, [{ productId: cake.id, grams: cake.packageWeight }]);
    for (const c of r.combos) for (const i of c.items) if (i.productId !== cake.id) expect(cat().find((p) => p.id === i.productId)!.role).toBe('drink');
  });
  it('выбранные человеком кофе и пирожное вместе — допустимо', () => {
    const drink = cat().find((p) => p.role === 'drink')!;
    const cake = cat().find((p) => /^Пирожное «Прага»/.test(p.name))!;
    expect(mealCompatibility([drink, cake], 'snack', { fixed: new Set([drink.id, cake.id]) }).ok).toBe(true);
  });
  it('порция заведения «на компанию» не попадает в подбор без просьбы', async () => {
    const { venueOversized } = await import('../recommend/courses');
    const all = catalogProducts();
    expect(all.filter(venueOversized).some((p) => /18 шт/.test(p.name))).toBe(true);
    expect(all.filter(venueOversized).some((p) => /^Двойной Чизбургер/.test(p.name))).toBe(false);
  });
});
