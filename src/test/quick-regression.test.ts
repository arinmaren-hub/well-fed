// Регрессия быстрого ввода на фразах, которых не было среди примеров разработки 1.25–1.27.
// Набор A (30 фраз) написан до правок 1.28.0 и по нему правились ошибки; набор B (20 фраз) написан
// с ожиданиями до первого прогона: 17 из 20 прошли сразу, «на пару» и «картошка пюре» исправлены, 1 ожидание было неверным.
import { describe, expect, it } from 'vitest';
import { catalogProducts } from '../data/catalog';
import { referenceProducts } from '../data/reference';
import { cafeProducts } from '../data/cafeProducts';
import { resolveText, itemOpt, itemGrams, type DraftItem } from '../domain/quickResolve';

const ctx = () => ({ products: [...catalogProducts(), ...cafeProducts()], reference: referenceProducts(), data: { fridge: [], diary: [] } });
type Exp = [RegExp, { count?: number; approx?: boolean; grams?: [number, number]; store?: string }?];
const check = (text: string, exp: Exp[]) => {
  const r: DraftItem[] = resolveText(text, ctx());
  expect(r.map((i) => i.product?.name ?? null), text).toHaveLength(exp.length);
  exp.forEach(([re, o], i) => {
    expect(r[i].product?.name, text).toMatch(re);
    if (o?.count != null) expect(r[i].count, text).toBe(o.count);
    if (o?.approx != null) expect(!!r[i].approx, `${text}: проверь`).toBe(o.approx);
    if (o?.store) expect(r[i].product?.store, text).toBe(o.store);
    if (o?.grams) { const g = itemGrams(r[i]); expect(g, `${text}: ${g} г`).toBeGreaterThanOrEqual(o.grams[0]); expect(g, `${text}: ${g} г`).toBeLessThanOrEqual(o.grams[1]); }
  });
  return r;
};

const A: [string, Exp[]][] = [
  ['творок с изюмом', [[/^Творог/, { approx: true }], [/^Изюм/]]],
  ['яблако', [[/^Яблоко/, { approx: true }]]],
  ['кофе с молоком', [[/^Кофе чёрный/], [/^Молоко/, { approx: true, grams: [30, 80] }]]],
  ['банан и стакан кефира', [[/^Банан/], [/^Кефир/, { grams: [200, 260] }]]],
  ['овсянка на молоке', [[/^Овсяная каша/], [/^Молоко/, { approx: true, grams: [50, 150] }]]],
  ['пол авокадо', [[/^Авокадо/, { count: 0.5 }]]],
  ['три яйца', [[/^Яйцо/, { count: 3 }]]],
  ['большой капучино в скуратове', [[/^Капучино, Skuratov/, { store: 'skuratov', grams: [400, 500] }]]],
  ['латте скуратов', [[/^Латте, Skuratov/, { store: 'skuratov' }]]],
  ['греческий йогурт Teos', [[/Teos/]]],
  ['две котлеты', [[/^Котлета/, { count: 2 }]]],
  ['пельмени 10 штук', [[/^Пельмени/, { approx: true, grams: [100, 300] }]]],
  ['стакан молока', [[/^Молоко/, { grams: [200, 260] }]]],
  ['чай с сахаром две ложки', [[/^Чай/], [/^Сахар/, { count: 2 }]]],
  ['шоколадка', [[/^Шоколад/, { grams: [40, 110] }]]],
  ['мандарины 3', [[/^Мандарин/, { count: 3 }]]],
  ['салат цезарь', [[/цезарь/i]]],
  ['чизбургер вкусно и точка', [[/^Чизбургер/, { store: 'vkusnoitochka' }]]],
  ['борщ караваевы', [[/борщ/i, { store: 'karavaevy' }]]],
  ['сырники м2', [[/^Сырники/, { store: 'm2' }]]],
  ['тирамису сентименти', [[/^Тирамису/, { store: 'sentimenti' }]]],
  ['рис с курицей', [[/^Рис .*варён/], [/^Курица запечённая/]]],
  ['огурцы помидоры', [[/^Огурец/], [/^Помидор/]]],
  ['сырники со сметаной', [[/^Сырники/], [/^Сметана/]]],
  ['макароны по флотски', [[/^Макароны варёные/, { approx: true }]]],
  ['сыр фета 50 г', [[/^Фета/, { grams: [50, 50] }]]],
  ['гранола с йогуртом', [[/^Гранола$|^Гранола,/], [/^Йогурт/]]],
  ['кефир 1%', [[/^Кефир 1%/]]],
  ['пицца маргарита', [[/маргарита/i]]],
];
const B: [string, Exp[]][] = [
  ['груша', [[/^Груш/]]],
  ['два киви', [[/^Киви/, { count: 2 }]]],
  ['стакан апельсинового сока', [[/^Сок апельсин/]]],
  ['горсть миндаля', [[/^Миндал/]]],
  ['ложка арахисовой пасты', [[/^Арахисов.*паст/]]],
  ['кусок сыра гауда', [[/гауда/i]]],
  ['творог 5%', [[/^Творог/]]],
  ['бананн', [[/^Банан/, { approx: true }]]],
  ['морковка', [[/^Морков/]]],
  ['тарелка гречки', [[/^Греч/]]],
  ['куриная грудка', [[/^Кур.*груд/]]],
  ['лосось на пару', [[/^Лосос/, { count: 1, approx: true }]]],
  ['два мандарина и чай', [[/^Мандарин/, { count: 2 }], [/^Чай/]]],
  ['половина грейпфрута', [[/^Грейпфрут/, { count: 0.5 }]]],
  ['капучино скуратов', [[/^Капучино, Skuratov/]]],
  ['йогурт натуральный', [[/^Йогурт/]]],
  ['хлебец', [[/^Хлебц/]]],
  ['кусочек тёмного шоколада', [[/^Шоколад (тёмный|горький)/, { grams: [3, 15] }]]],
  ['стакан ряженки', [[/^Ряженк/]]],
  ['картошка пюре', [[/^Картофельное пюре/]]],
];

describe('Быстрый ввод: набор A (по нему правились ошибки 1.28.0)', () => {
  for (const [t, e] of A) it(t, () => { check(t, e); });
});
describe('Быстрый ввод: набор B (ожидания написаны до прогона)', () => {
  for (const [t, e] of B) it(t, () => { check(t, e); });
});
describe('Меню кафе в быстром вводе', () => {
  it('размеры напитка Скуратова — маленький, средний, большой', () => {
    const [d] = resolveText('капучино скуратов', ctx());
    const sizes = d.opts.filter((o) => o.id.startsWith('piece')).map((o) => itemOpt({ ...d, optId: o.id }).grams);
    expect(sizes.length).toBeGreaterThanOrEqual(2);
    expect([...sizes].sort((a, b) => a - b)).toEqual([...new Set(sizes)].sort((a, b) => a - b));
  });
  it('«круассан» в Скуратове, где есть только круассаны с начинкой, — спрашивает какой, а не выбирает молча', () => {
    const [d] = resolveText('большой капучино в скуратове и круассан', ctx()).slice(1);
    expect(d.product?.store).toBe('skuratov');
    expect(d.approx).toBe(true);
    expect(d.choose?.length).toBeGreaterThanOrEqual(2);
  });
  it('кафе без названия места не подставляется вместо обычного продукта', () => {
    const [d] = resolveText('капучино', ctx());
    expect(d.product?.store).not.toBe('skuratov');
  });
});
