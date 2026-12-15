// Intelligence Audit 02: аллергии при неизвестном составе, кулинарная совместимость, порции, корзина, поддержание веса.
import { describe, expect, it } from 'vitest';
import { compositionKnown, isWholeProduce } from '../domain/allergens';
import { addDays } from '../domain/dates';
import { goalReview } from '../domain/progress';
import type { DiaryEntry, FridgeItem, Product, WeightEntry } from '../domain/types';
import { analyzeCart } from '../recommend/cart';
import { courseOf, flavorOf, learnedPortions, mealCompatible, servingOptions } from '../recommend/courses';
import { generateCombos, generateVariants, safety } from '../recommend/engine';
import { catalogProducts } from '../data/catalog';
import { find, testCtx, testData, testProfile, TODAY } from './fixtures';

const prod = (over: Partial<Product>): Product => ({ ...find('av-308704'), id: 'x', venue: undefined, ...over } as Product);

describe('P0: аллергия и неизвестный состав', () => {
  it('цельный свежий фрукт или овощ — состав известен; готовое блюдо без списка аллергенов — нет', () => {
    expect(isWholeProduce(prod({ name: 'Банан, 1 шт. (около 120 г)', category: 'Фрукты и ягоды', allergensKnown: false }))).toBe(true);
    expect(isWholeProduce(prod({ name: 'Помидоры черри медовые в шейкере, 200 г', category: 'Овощи', allergensKnown: false }))).toBe(true);
    expect(isWholeProduce(prod({ name: 'Овощи запеченные «Уже готово», 400 г', category: 'Овощи', allergensKnown: false }))).toBe(false);
    expect(isWholeProduce(prod({ name: 'Баклажаны с перцем гриль и сыром моцарелла, 350 г', category: 'Овощи', allergensKnown: false }))).toBe(false);
  });
  it('при аллергии продукт с неподтверждённым составом не проходит safety(), без аллергии проходит', () => {
    const p = catalogProducts().find((x) => !compositionKnown(x) && !x.venue && !x.needsCooking)!;
    const allergic = testProfile({ allergies: ['кунжут'] });
    const d = testData();
    expect(safety(p, allergic, d.prefs)).toMatchObject({ ok: false, unknownComposition: true });
    expect(safety(p, testProfile({ allergies: [] }), d.prefs).ok).toBe(true);
  });
  it('в подборах при аллергии только продукты с подтверждённым составом', () => {
    const d = testData({ profile: testProfile({ allergies: ['молоко'] }) });
    for (const situation of ['breakfast', 'lunch', 'dinner', 'snack'] as const) {
      const ctx = testCtx(d, situation === 'breakfast' ? 9 : situation === 'dinner' ? 19 : 13);
      for (const c of generateCombos(ctx, { situation, meal: situation })) for (const i of c.items) expect(compositionKnown(find(i.productId))).toBe(true);
    }
  });
  it('если подобрать нечего, объясняет почему, а не молчит', () => {
    const allergies = ['глютен', 'молоко', 'яйцо', 'рыба', 'ракообразные', 'моллюски', 'орехи', 'арахис', 'соя', 'кунжут', 'горчица', 'сельдерей'];
    const r = generateVariants(testCtx(testData({ profile: testProfile({ allergies, diet: ['вегетарианское'] }) })), { situation: 'dinner' });
    if (!r.variants.length) expect(r.note).toMatch(/подтверждённым составом/);
  });
});

describe('P1: кулинарная совместимость', () => {
  const main = prod({ name: 'Котлеты из говядины паровые, 280 г', role: 'main', category: 'Горячие блюда' });
  const side = prod({ name: 'Гречка отварная, 200 г', role: 'side', category: 'Гарниры' });
  const yog = prod({ name: 'Йогурт черника-малина, 160 г', role: 'dairy', category: 'Молочные продукты' });
  const fruit = prod({ name: 'Банан, 1 шт.', role: 'fruit', category: 'Фрукты и ягоды' });
  const cake = prod({ name: 'Пирожное «Картошка», 100 г', role: 'dessert', category: 'Десерты' });
  const herring = prod({ name: 'Сельдь слабосолёная, филе, 200 г', role: 'snack', category: 'Рыба' });
  const sandwich = prod({ name: 'Сэндвич с индейкой, 220 г', role: 'sandwich', category: 'Сэндвичи' });
  it('основное + гарнир — обед; основное + йогурт или фрукт — нет', () => {
    expect(mealCompatible([main, side], 'lunch')).toBe(true);
    expect(mealCompatible([main, yog], 'dinner')).toBe(false);
    expect(mealCompatible([main, fruit], 'lunch')).toBe(false);
  });
  it('десерт не идёт с солёным ни в какой приём; на завтрак сэндвич с фруктовым йогуртом — можно', () => {
    expect(mealCompatible([sandwich, cake], 'breakfast')).toBe(false);
    expect(mealCompatible([sandwich, yog], 'breakfast')).toBe(true);
  });
  it('обед из одних закусок — не обед; два основных — нет', () => {
    expect(courseOf(herring)).toBe('starter');
    expect(mealCompatible([herring, side], 'lunch')).toBe(false);
    expect(mealCompatible([main, { ...main, id: 'y', name: 'Плов, 300 г', role: 'meal' }], 'dinner')).toBe(false);
  });
  it('сладость определяется блюдом, а не сортом: черри «медовые» — овощ, чипсы — солёное', () => {
    expect(flavorOf(prod({ name: 'Помидоры черри медовые, 200 г', role: 'veg' }))).toBe('savory');
    expect(flavorOf(prod({ name: 'Чипсы картофельные со сметаной, 150 г', role: 'treat' }))).toBe('sweet'); // роль treat — лакомство
    expect(flavorOf(prod({ name: 'Блинчики с яблоком, 250 г', role: 'breakfast' }))).toBe('sweet');
    expect(flavorOf(prod({ name: 'Блинчики с ветчиной и сыром, 250 г', role: 'breakfast' }))).toBe('savory');
  });
  it('в обед и ужин движок не предлагает фрукт или йогурт к основному и сладкое к солёному', () => {
    for (const [meal, hour] of [['lunch', 13], ['dinner', 19]] as const) {
      for (const c of generateCombos(testCtx(testData(), hour), { situation: meal, meal, limit: 200 })) {
        expect(mealCompatible(c.items.map((i) => find(i.productId)), meal)).toBe(true);
      }
    }
  });
});

describe('P1: реалистичные порции независимо от упаковки', () => {
  it('орехи — горсть, балык — закуска, сыр — 40 г', () => {
    expect(servingOptions(prod({ name: 'Миндаль жареный, 500 г', role: 'snack', packageWeight: 500 }))).toEqual([30]);
    expect(servingOptions(prod({ name: 'Горбуша балык холодного копчения, 500 г', role: 'snack', packageWeight: 500 }))).toEqual([80]);
    expect(servingOptions(prod({ name: 'Сыр гауда, нарезка, 150 г', role: 'snack', packageWeight: 150 }))).toEqual([40]);
  });
  it('большая упаковка основного — порция, а не вся пачка; при «очень голоден» больше, но не вся пачка (1.47.0)', () => {
    const big = prod({ name: 'Курица в соусе, 700 г', role: 'main', packageWeight: 700, portionable: true });
    // 1.21.0: курица без гарнира — «чистый» белок, порция 120–200 г, а не половина пачки 350 г
    expect(servingOptions(big)).toEqual([200, 120]);
    // 1.47.0 (Pre-Beta Remediation, этап 3): голод увеличивает порцию до верхней границы обычной (400 г), а не 700 г целиком
    expect(servingOptions(big, undefined, true)).toContain(400);
    expect(Math.max(...servingOptions(big, undefined, true))).toBeLessThan(700);
  });
  it('«очень голоден»: гарнир и салат — до 300 г, а не вся пачка 500 г', () => {
    expect(servingOptions(prod({ name: 'Винегрет, 500 г', role: 'salad', packageWeight: 500 }), undefined, true)).toEqual([250, 150, 300]);
  });
  it('на «Хочу сладкого» не попадают солёные блинчики с икрой', () => {
    for (const c of generateCombos(testCtx(testData(), 16), { situation: 'sweet', meal: 'snack', limit: 200 }))
      for (const i of c.items) expect(flavorOf(find(i.productId))).not.toBe('savory');
  });
  it('кефир 900 г — стакан около 250 г, а не вся бутылка', () => {
    expect(servingOptions(prod({ name: 'Кефир термостатный 3,2%, 900 г', role: 'dairy', packageWeight: 900 }))).toEqual([250]);
  });
  it('глазунья и скрэмбл распознаются как блюда с яйцом (пост, аллергия)', () => {
    const d = testData();
    for (const name of ['Глазунья', 'Скрэмбл из 3 яиц']) {
      const p = prod({ name, role: 'breakfast', allergens: [], allergensKnown: false });
      expect(safety(p, testProfile({ diet: ['пост, рыба можно'] }), d.prefs).ok).toBe(false);
    }
  });
  it('порция заведения фиксирована меню', () => {
    expect(servingOptions(prod({ name: 'Салат Сельдь под шубой', role: 'salad', packageWeight: 350, venue: true } as Partial<Product>))).toEqual([350]);
  });
  it('выученная порция используется, но не неправдоподобная (500 г балыка)', () => {
    expect(servingOptions(prod({ name: 'Котлеты, 300 г', role: 'main', packageWeight: 300 }), 180)).toContain(180);
    expect(servingOptions(prod({ name: 'Горбуша балык холодного копчения, 500 г', role: 'snack', packageWeight: 500 }), 500)).toEqual([80]);
  });
  it('выученная порция — медиана не меньше трёх записей за 60 дней', () => {
    const e = (date: string, grams: number): DiaryEntry => ({ id: date + grams, date, time: '13:00', meal: 'lunch', productId: 'p1', name: 'x', grams, nutrients: { kcal: 1, protein: 0, fat: 0, carbs: 0 }, approximate: false, source: 'catalog' } as DiaryEntry);
    expect(learnedPortions([e(addDays(TODAY, -1), 150), e(addDays(TODAY, -2), 160)], TODAY).has('p1')).toBe(false);
    expect(learnedPortions([e(addDays(TODAY, -1), 150), e(addDays(TODAY, -2), 160), e(addDays(TODAY, -3), 300)], TODAY).get('p1')).toBe(160);
    expect(learnedPortions([e(addDays(TODAY, -90), 150), e(addDays(TODAY, -91), 160), e(addDays(TODAY, -92), 300)], TODAY).has('p1')).toBe(false);
  });
});

describe('P1: корзина при достаточных запасах', () => {
  it('если дома хватает калорий и белка, ничего докупить не предлагает', () => {
    const rich = catalogProducts().filter((p) => !p.venue && ['main', 'meal'].includes(p.role) && (p.per100.protein ?? 0) >= 12).slice(0, 6);
    const fridge: FridgeItem[] = rich.map((p, k) => ({ id: 'f' + k, productId: p.id, name: p.name, packageWeight: p.packageWeight, remainingGrams: p.packageWeight * 3, purchasedAt: TODAY, expiresAt: addDays(TODAY, 3), opened: false }));
    const a = analyzeCart(testCtx(testData({ fridge }), 9), [], 'day', 'lunch');
    expect(a.summary).toMatch(/ничего не докупать/);
    expect(a.suggestions).toEqual([]);
  });
});

describe('P0: незапланированное снижение веса в режиме поддержания', () => {
  const series = (pts: [number, number][]): WeightEntry[] => pts.map(([dayAgo, kg], i) => ({ id: 'w' + i, date: addDays(TODAY, -dayAgo), kg }));
  const settings = { theme: 'system' as const, onboarded: true, startedAt: addDays(TODAY, -70) };
  it('медленное снижение на 3 кг за 2 месяца без прошлого пересмотра — замечено', () => {
    const p = testProfile({ mode: 'maintain', startWeight: 80, currentWeight: 77 });
    const w = series([[70, 80], [56, 79.6], [42, 79], [28, 78.4], [14, 77.8], [7, 77.3], [3, 77.1], [0, 77]]);
    expect(goalReview(p, w, settings, TODAY)?.reason).toBe('maintainDrop');
  });
  it('колебания ±1 кг и один ложный выброс — без вопроса', () => {
    const p = testProfile({ mode: 'maintain', startWeight: 80, currentWeight: 80 });
    const w = series([[70, 80], [56, 80.8], [42, 79.4], [28, 80.5], [14, 79.6], [7, 80.2], [3, 77], [0, 80.1]]);
    expect(goalReview(p, w, settings, TODAY)).toBeNull();
  });
});
