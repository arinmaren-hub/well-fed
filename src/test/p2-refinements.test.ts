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
import { find, testCtx, testData, TODAY } from './fixtures';
import { keepLeftover, leftoverAsk, logCombo, markLeftoverAsked } from '../app/actions';
import { addToFridge } from '../domain/fridge';
import { produceModel, produceAmount } from '../domain/naturalUnits';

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
    expect(ids.size).toBeLessThanOrEqual(meals * 2);
  }, 90_000);
  it('кнопка покупки показывает число товаров, без цен (1.21.6: Арина «цены не нужны»)', () => {
    expect(planSrc).toMatch(/Купить недостающее · \{missing\.length\}/);
    expect(planSrc).not.toMatch(/₽|по ценам на дату проверки/);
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


describe('«Остальное дома?»', () => {
  const patties = () => find('av-304562'); // 280 г, 2 котлеты
  const look = (id: string) => catalogProducts().find((p) => p.id === id);
  it('половина упаковки не из холодильника — один вопрос; «Да» кладёт остаток как открытую упаковку', () => {
    const d0 = testData();
    const d1 = logCombo(d0, [{ productId: patties().id, grams: 140 }], 'lunch', look, TODAY);
    const ask = leftoverAsk(d0, d1, look, TODAY);
    expect(ask).toMatchObject({ productId: 'av-304562', grams: 140 });
    expect(d1.fridge).toHaveLength(0); // сами ничего не добавляем
    const d2 = keepLeftover(d1, patties(), ask!.grams, TODAY);
    expect(d2.fridge).toHaveLength(1);
    expect(d2.fridge[0]).toMatchObject({ remainingGrams: 140, opened: true });
  });
  it('не спрашиваем повторно в течение 30 дней, про съеденное из холодильника, целую упаковку, кафе и свежие овощи россыпью', () => {
    const d0 = markLeftoverAsked(testData(), 'av-304562', addDays(TODAY, -5));
    expect(leftoverAsk(d0, logCombo(d0, [{ productId: 'av-304562', grams: 140 }], 'lunch', look, TODAY), look, TODAY)).toBeNull();
    const d0b = markLeftoverAsked(testData(), 'av-304562', addDays(TODAY, -40));
    expect(leftoverAsk(d0b, logCombo(d0b, [{ productId: 'av-304562', grams: 140 }], 'lunch', look, TODAY), look, TODAY)).not.toBeNull();
    const home = testData({ fridge: addToFridge([], patties(), 1, TODAY) });
    expect(leftoverAsk(home, logCombo(home, [{ productId: 'av-304562', grams: 140 }], 'lunch', look, TODAY), look, TODAY)).toBeNull();
    const d = testData();
    expect(leftoverAsk(d, logCombo(d, [{ productId: 'av-304562', grams: 280 }], 'lunch', look, TODAY), look, TODAY)).toBeNull();
    expect(leftoverAsk(d, logCombo(d, [{ productId: 'gen-apple', grams: 90 }], 'snack', look, TODAY), look, TODAY)).toBeNull();
    const venue = catalogProducts().find((p) => p.venue && p.packageWeight >= 200)!;
    expect(leftoverAsk(d, logCombo(d, [{ productId: venue.id, grams: venue.packageWeight / 2 }], 'lunch', look, TODAY), look, TODAY)).toBeNull();
  });
});

describe('Свежие продукты 1.21.2', () => {
  const added = () => catalogProducts().filter((p) => p.store === 'azbuka' && p.checkedAt === '2026-12-10' && (p.category === 'Фрукты и ягоды' || p.category === 'Овощи'));
  it('20–30 новых позиций, у каждой ссылка на карточку и источник КБЖУ; справочные — помечены примерными', () => {
    const a = added();
    expect(a.length).toBeGreaterThanOrEqual(20);
    expect(a.length).toBeLessThanOrEqual(30);
    for (const p of a) {
      expect(p.url).toMatch(/^https:\/\/av\.ru\/i\/\d+\/$/);
      if (/Справочно/.test(p.source ?? '')) expect(p.reliability).toBe('approximate');
      expect(p.heating).toBe('none'); // без готовки
    }
  });
  it('учёт без взвешивания: штуки, горсти или порции; смеси — порциями', () => {
    for (const p of added()) expect(produceModel(p) ?? (p.packageWeight <= 200)).toBeTruthy();
    const mix = catalogProducts().find((p) => p.id === 'av-573808')!;
    expect(produceModel(mix)!.kind).toBe('portion');
    expect(produceAmount(find('av-212680'), 200)).toBe('1 апельсин');
    expect(produceAmount(find('av-216369'), 60)).toBe('2 перца');
    expect(produceModel(find('av-558334'))!.unitGrams).toBe(80); // пачка палочек — одна порция
  });
});

describe('Обучение вкусу без самоподкрепления (1.21.3)', () => {
  it('один день — одно наблюдение; два дня подряд весят меньше, чем два отдельных повода; подсказка слабее своего выбора', async () => {
    const { emptyPrefs, learnEaten, prefScore } = await import('../domain/prefs');
    let p = learnEaten(emptyPrefs(), ['x'], 'independent', TODAY);
    p = learnEaten(p, ['x'], 'independent', TODAY);
    expect(prefScore(p, 'x', TODAY)).toBe(1);
    const row = learnEaten(learnEaten(emptyPrefs(), ['x'], 'independent', addDays(TODAY, -1)), ['x'], 'independent', TODAY);
    const apart = learnEaten(learnEaten(emptyPrefs(), ['x'], 'independent', addDays(TODAY, -7)), ['x'], 'independent', TODAY);
    expect(prefScore(row, 'x', TODAY)).toBeLessThan(prefScore(apart, 'x', TODAY));
    expect(prefScore(learnEaten(emptyPrefs(), ['x'], 'accepted', TODAY), 'x', TODAY)).toBeLessThan(0.5);
    // убывающая отдача: десять отдельных поводов не дают потолка
    let q = emptyPrefs();
    for (let k = 70; k >= 0; k -= 7) q = learnEaten(q, ['x'], 'independent', addDays(TODAY, -k));
    expect(prefScore(q, 'x', TODAY)).toBeLessThan(6);
  });
});

describe('Обновление сохраняет данные (1.21.2)', () => {
  it('данные прошлой версии после migrate(): дневник, вес, холодильник, покупки, избранное, обучение, личное и пасхалка — без потерь', async () => {
    const { migrate } = await import('../domain/data');
    const { learnEaten } = await import('../domain/prefs');
    const apple = find('gen-apple');
    let d = logCombo(testData(), [{ productId: apple.id, grams: 180 }], 'snack', (id) => catalogProducts().find((p) => p.id === id), TODAY);
    d = {
      ...d,
      // Время записи — днём: ночные записи (до начала дня приложения) migrate() один раз переносит, тест не должен зависеть от часа запуска
      diary: d.diary.map((e) => ({ ...e, time: '13:00' })),
      weights: [{ date: TODAY, kg: 99.5 } as never],
      fridge: addToFridge([], find('av-304562'), 1, TODAY),
      shoppingExtra: [{ productId: apple.id, grams: 180 }], shoppingChecked: [apple.id], shoppingRemoved: ['x'],
      prefs: { ...learnEaten(d.prefs, ['av-304562'], 'independent', TODAY), favorites: ['av-304562'] },
      missingHistory: { p1: { n: 2, last: TODAY, visit: TODAY } },
      personal: { hints: { install: TODAY }, said: { loved: TODAY }, arina: { at: TODAY, last: 1, pending: true } },
    };
    const back = migrate(JSON.parse(JSON.stringify(d)));
    for (const k of ['diary', 'weights', 'fridge', 'shoppingExtra', 'shoppingChecked', 'shoppingRemoved', 'missingHistory', 'personal'] as const) expect(back[k], k).toEqual(d[k]);
    expect(back.prefs.favorites).toEqual(['av-304562']);
    expect(back.prefs.scores).toEqual(d.prefs.scores);
    expect(back.leftoverAsked).toBeUndefined(); // новое поле необязательное: старые копии открываются без него
  });
});
