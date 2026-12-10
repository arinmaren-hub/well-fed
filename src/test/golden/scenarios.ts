// Эталонные сценарии (1.21.2, решение по разбору P2): небольшой набор, который смотрит человек.
// Реальные функции подбора и текущий каталог. Конкретные товары НЕ зашиты: проверяются только объективные
// свойства (порции, повторы, лишние покупки, намерение). Вкус и кулинарную уместность оценивает человек по выводу
// (npm run golden → docs/golden/GOLDEN-SCENARIOS.md). Вымышленный профиль, не данные реального пользователя.
import { catalogProducts } from '../../data/catalog';
import { addToFridge, diaryEntryFor } from '../../domain/fridge';
import { nutrientsFor, portionLabel } from '../../domain/nutrition';
import { produceAmount } from '../../domain/naturalUnits';
import { emptyPrefs, learnEaten, markShown, prefScore, toggleFavorite } from '../../domain/prefs';
import { addDays } from '../../domain/dates';
import type { AppData, ComboItem, DiaryEntry, MealType, Product } from '../../domain/types';
import { buyNatural, leftoverAsk, logCombo, markLeftoverAsked } from '../../app/actions';
import { flavorOf } from '../../recommend/courses';
import { generateVariants, type Ctx, type GenerateOptions, type Variant } from '../../recommend/engine';
import { generatePlan, shoppingList } from '../../recommend/planner';
import { chains, comboTips, lineInfo, mealTarget, variantNut, type LineInfo } from '../../recommend/venueCombo';
import { testCtx, testData, testProfile, TODAY } from '../fixtures';

export interface GoldenResult { id: string; title: string; ask: string; output: string[]; checks: [string, boolean][]; human: string[] }

const products = () => catalogProducts();
const P = (id: string) => products().find((p) => p.id === id);
const byName = (re: RegExp, pred: (p: Product) => boolean = () => true) => products().find((p) => !p.venue && re.test(p.name) && pred(p))!;
const look = (id: string) => P(id);
const kcalOf = (items: ComboItem[]) => items.reduce((s, i) => s + nutrientsFor(P(i.productId)!, i.grams).kcal, 0);
const protOf = (items: ComboItem[]) => items.reduce((s, i) => s + nutrientsFor(P(i.productId)!, i.grams).protein, 0);
const line = (items: ComboItem[]) => `${items.map((i) => { const p = P(i.productId)!; return `${p.name.split(',')[0]} — ${portionLabel(p, i.grams)}`; }).join(' + ')} · ${Math.round(kcalOf(items))} ккал, ${Math.round(protOf(items))} г белка`;
const TIER_RU: Record<string, string> = { light: 'лёгкий', balanced: 'сбалансированный', hearty: 'сытный' };
const show = (vs: Variant[], n = 3) => vs.slice(0, n).map((v, i) => `${i + 1}. ${v.tier ? `(${TIER_RU[v.tier]}) ` : ''}${line(v.items)}${v.optional ? ` _(по желанию: ${v.optional.text})_` : ''}${v.reasons.length ? `\n   Почему: ${v.reasons.slice(0, 3).join('; ')}` : ''}`);
const gen = (ctx: Ctx, o: GenerateOptions) => generateVariants(ctx, o).variants;
const at = (d: AppData, hour: number, today = TODAY): Ctx => ({ ...testCtx(d, hour), today });
const eaten = (p: Product, g: number, meal: MealType, time: string, date = TODAY): DiaryEntry => ({ ...diaryEntryFor(p, g, date, meal), time });
const MAIN_ROLES = ['main', 'meal', 'soup', 'breakfast', 'sandwich'];
const mainOf = (items: ComboItem[]) => items.find((i) => MAIN_ROLES.includes(P(i.productId)!.role))?.productId ?? items[0].productId;
const short = (id: string) => P(id)!.name.split(',')[0];
const COMMON_HUMAN = ['Кулинарно уместно?', 'Практично (без готовки, без лишних покупок)?', 'Порции обычные?', 'Понятно, что делать?'];

export function goldenScenarios(): GoldenResult[] {
  const R: GoldenResult[] = [];
  const add = (id: string, title: string, ask: string, output: string[], checks: [string, boolean][], human: string[] = COMMON_HUMAN) => R.push({ id, title, ask, output, checks, human });
  const target = testProfile().calorieTarget!;
  const patties = byName(/^Котлеты из говядины паровые/, (p) => p.packageWeight >= 250);
  const soup = byName(/^Суп/, (p) => p.role === 'soup' || p.category === 'Супы');

  { // G01
    const v = gen(at(testData(), 19), { situation: 'dinner', meal: 'dinner' });
    add('G01', 'Записей нет, 19:00', 'Что поесть на ужин, если за день ничего не записано', show(v),
      [['есть варианты', v.length > 0], ['ужин обычного размера (≤ 40% дня), без «догоняния»', kcalOf(v[0].items) <= target * 0.4]]);
  }
  { // G02
    const d = testData({ diary: [eaten(byName(/^Сырники/), 150, 'breakfast', '16:05')] });
    const v = gen(at(d, 17), { situation: 'lunch', meal: 'lunch' });
    add('G02', 'Поздний первый приём пищи', 'В 16:00 первая запись, в 17:00 спрашиваем обед', show(v),
      [['обед не раздут (≤ 40% дня)', kcalOf(v[0].items) <= target * 0.4]]);
  }
  { // G03
    const chicken = byName(/^Филе куриное/, (p) => p.role === 'main');
    const d = testData({ diary: [eaten(chicken, 400, 'lunch', '13:00'), eaten(byName(/^Творог/), 300, 'breakfast', '09:00')] });
    const pr = d.diary.reduce((s, e) => s + e.nutrients.protein, 0);
    const v = gen(at(d, 19), { situation: 'dinner', meal: 'dinner' });
    add('G03', 'Белок уже в основном набран', `За день уже ${Math.round(pr)} г белка, ужин`, show(v),
      [['ужин без гонки за белком (≤ 50 г)', protOf(v[0].items) <= 50], ['чистый белок не больше 200 г', v[0].items.every((i) => !(P(i.productId)!.role === 'main' && i.grams > 200 && (P(i.productId)!.per100.protein ?? 0) > 15))]]);
  }
  { // G04
    const d = testData({ diary: [eaten(patties, 140, 'lunch', '13:00')] });
    const v = gen(at(d, 19), { situation: 'dinner', meal: 'dinner' });
    add('G04', 'Котлеты уже были', 'На обед были котлеты, что на ужин', show(v),
      [['первый вариант без котлет', !v[0].items.some((i) => /котлет/i.test(P(i.productId)!.name))]]);
  }
  { // G05
    let mech = 0, n = 0;
    const out: string[] = [];
    for (let seed = 0; seed < 8; seed++) for (const v of gen(at(testData(), 13), { situation: 'lunch', meal: 'lunch', seed }).slice(0, 2)) {
      n++;
      const names = v.items.map((i) => P(i.productId)!.name);
      const fresh = names.filter((x) => /^(Огурц|Помидор|Томат)/.test(x)).length;
      const vegDish = v.items.some((i) => /овощ|салат|винегрет/i.test(P(i.productId)!.name) && !/^(Огурц|Помидор|Томат)/.test(P(i.productId)!.name));
      if (fresh && vegDish) mech++;
      if (seed < 2) out.push(line(v.items));
    }
    add('G05', 'Огурец и помидор «для галочки»', 'Обед: не добавлять свежие огурцы и помидоры к блюду, где овощи уже есть', [...out, `Механических добавок: ${mech} из ${n}`],
      [['механические огурцы/помидоры не чаще 1 из 5', mech / n <= 0.2]]);
  }
  { // G06
    let shown = 0;
    const out: string[] = [];
    for (let seed = 0; seed < 8; seed++) {
      const v = gen(at(testData(), 13), { situation: 'lunch', meal: 'lunch', seed });
      const s = v.find((x) => x.items.length === 1 && ['meal', 'soup'].includes(P(x.items[0].productId)!.role));
      if (s) { shown++; if (out.length < 2) out.push(line(s.items)); }
    }
    add('G06', 'Готовое блюдо целиком', 'Обед одним готовым блюдом без обязательного салата', [...out, `Показано в ${shown} из 8 подборов`],
      [['готовое блюдо целиком встречается', shown >= 1]]);
  }
  { // G07
    const d = testData({ fridge: addToFridge([], soup, 1, TODAY) });
    const v = gen(at(d, 13), { situation: 'fridge', meal: 'lunch', fridgeOnly: false });
    const withSoup = v.find((x) => x.items.some((i) => i.productId === soup.id));
    add('G07', 'Суп и что к нему', `Дома ${soup.name.split(',')[0]}`, show(v),
      [['суп из дома предложен', !!withSoup], ['не два супа и не больше двух дополнений', !withSoup || (withSoup.items.filter((i) => P(i.productId)!.role === 'soup').length <= 1 && withSoup.items.length <= 3)]]);
  }
  { // G08
    const d = testData({ fridge: addToFridge([], patties, 1, TODAY) });
    const v = gen(at(d, 13), { situation: 'fridge', meal: 'lunch' });
    const pv = v.find((x) => x.items.some((i) => i.productId === patties.id));
    const g = pv?.items.find((i) => i.productId === patties.id)?.grams ?? 0;
    add('G08', 'Одна котлета из упаковки', `Дома ${patties.name}`, show(v),
      [['котлеты из дома предложены', !!pv], ['порция — часть упаковки, не вся', g > 0 && g < patties.packageWeight]]);
  }
  { // G09
    let snackOpt = 0, mealOpt = 0, multi = 0;
    for (let seed = 0; seed < 6; seed++) {
      for (const v of gen(at(testData(), 16), { situation: 'snack', meal: 'snack', seed })) if (v.optional) snackOpt++;
      for (const v of gen(at(testData(), 13), { situation: 'lunch', meal: 'lunch', seed })) { if (v.optional) mealOpt++; if (v.items.filter((i) => /мандарин/i.test(P(i.productId)!.name)).length > 1) multi++; }
    }
    const ex = gen(at(testData(), 13), { situation: 'lunch', meal: 'lunch', seed: 1 });
    add('G09', 'Мандарин по желанию', 'Дополнение к обеду — строкой «по желанию», не в итогах', show(ex),
      [['в перекусах дополнений нет', snackOpt === 0], ['мандарины не дублируются в одном варианте', multi === 0]], ['Дополнение уместно?', 'Не навязчиво?']);
    void mealOpt;
  }
  { // G10
    const mand = P('gen-mandarin')!;
    let d = buyNatural(testData(), mand, 4 * (mand.piece?.grams ?? 80), 1);
    d = logCombo(d, [{ productId: mand.id, grams: mand.piece?.grams ?? 80 }], 'snack', look, TODAY);
    const left = d.fridge.filter((f) => f.productId === mand.id).reduce((s, f) => s + f.remainingGrams, 0);
    const apple = P('gen-apple')!;
    add('G10', 'Фрукты штуками, без весов', 'Купили 4 мандарина, съели 1; съели полтора яблока', [`Дома: ${produceAmount(mand, left)}`, `Записано: ${produceAmount(apple, apple.piece!.grams * 1.5)}`],
      [['осталось 3 мандарина', produceAmount(mand, left) === '3 мандарина'], ['«1,5 яблока»', produceAmount(apple, apple.piece!.grams * 1.5) === '1,5 яблока']], ['Понятно без взвешивания?']);
  }
  { // G11
    const opened = addToFridge([], patties, 1, addDays(TODAY, -1), null, 140);
    const v = gen(at(testData({ fridge: opened }), 19), { situation: 'fridge', meal: 'dinner' });
    add('G11', 'Остатки в холодильнике', 'Со вчера осталась одна котлета', show(v),
      [['остаток предложен в первом варианте', v[0]?.items.some((i) => i.productId === patties.id) ?? false]]);
  }
  { // G12
    const ctx = at(testData(), 9);
    const { plan } = generatePlan(ctx, { startDate: TODAY, days: 3 });
    const ids = new Set(plan.days.flatMap((d) => d.meals.flatMap((m) => m.items.map((i) => i.productId))));
    const meals = plan.days.reduce((s, d) => s + d.meals.length, 0);
    const list = shoppingList(ctx.products, plan, [], TODAY);
    const cost = list.reduce((s, l) => s + (P(l.productId)?.price ?? 0) * (l.packs ?? 1), 0);
    add('G12', 'Корзина на 3 дня', 'Рацион на 3 дня с пустым холодильником', [`Приёмов: ${meals}, разных товаров: ${ids.size}, к покупке: ${list.length} ≈ ${Math.round(cost / 10) * 10} ₽`, ...plan.days.flatMap((d) => d.meals.map((m) => `${d.date} ${m.meal}: ${line(m.items)}`))],
      [['разных товаров не больше двух на приём', ids.size <= meals * 2], ['кафе не попадают в покупки', list.every((l) => !P(l.productId)?.venue)]], ['Можно купить за один поход?', 'Не слишком много остатков?']);
  }
  const vit = chains().find((c) => c.id === 'vkusnoitochka')!;
  { // G13
    const burger = vit.items.find((i) => i.group === 'Бургеры' && i.variants[0].nutrition)!;
    const fries = vit.items.find((i) => i.name === 'Картофель фри')!;
    const cola = vit.items.find((i) => isFinite(variantNut(i.variants[0]).kcal) && i.role === 'drink' && variantNut(i.variants[0]).kcal > 150)!;
    const lines = [{ itemId: burger.id, v: 0 }, { itemId: fries.id, v: fries.variants.length - 1 }, { itemId: cola.id, v: 0 }].map((l) => lineInfo(vit, l)!) as LineInfo[];
    const mb = mealTarget(at(testData(), 13), 'lunch');
    const tips = comboTips(vit, lines, mb.kcal, mb.protein, 'lunch');
    const actions = tips.filter((t) => t.add?.length || /^Больше плана/.test(t.text));
    add('G13', 'Кафе: без противоречий', `${burger.name} + большая фри + ${cola.name}`, tips.map((t) => `Подсказка: ${t.text}`),
      [['не больше одной подсказки-действия', actions.length <= 1], ['нет «добавь белка»', !tips.some((t) => /белк/i.test(t.text))]], ['Подсказка полезна и не давит?']);
  }
  { // G14
    const drink = vit.items.find((i) => (i.role === 'drink' || i.kind === 'drink') && variantNut(i.variants[0]).known)!;
    const tips = comboTips(vit, [lineInfo(vit, { itemId: drink.id, v: 0 })!] as LineInfo[], 600, 30, 'snack');
    add('G14', 'Только напиток', drink.name, tips.length ? tips.map((t) => `Подсказка: ${t.text}`) : ['Подсказок нет'],
      [['к напитку еда не добавляется', !tips.some((t) => t.add?.length)]], ['Тихо и уместно?']);
  }
  { // G15
    const v = gen(at(testData(), 16), { situation: 'sweet' });
    add('G15', 'Хочу сладкого', '«Хочу сладкого», место неважно', show(v),
      [['первый вариант сладкий', v[0]?.items.some((i) => flavorOf(P(i.productId)!) === 'sweet' || P(i.productId)!.role === 'dessert') ?? false], ['первый вариант не из кафе', !(v[0]?.items.some((i) => P(i.productId)!.venue) ?? true)]]);
  }
  { // G16
    const fav = byName(/^Гречка с/, (p) => p.role === 'meal' || p.role === 'main' || p.role === 'side');
    const d = testData({ prefs: toggleFavorite(testData().prefs, fav.id) });
    let hit = 0;
    for (let seed = 0; seed < 5; seed++) if (gen(at(d, 13), { situation: 'lunch', meal: 'lunch', seed }).some((v) => v.items.some((i) => i.productId === fav.id))) hit++;
    add('G16', 'Любимое блюдо', `В избранном: ${fav.name.split(',')[0]}`, [`Встречается в ${hit} из 5 подборов обеда`],
      [['любимое встречается', hit >= 1]], ['Не слишком навязчиво?']);
  }
  { // G17
    const first = gen(at(testData(), 13), { situation: 'lunch', meal: 'lunch' });
    const gone = first[0].items[0].productId;
    const v = gen({ ...at(testData(), 13), unavailable: new Set([gone]) }, { situation: 'lunch', meal: 'lunch' });
    add('G17', 'Товара нет в магазине', `Нет: ${P(gone)!.name.split(',')[0]}`, show(v),
      [['отсутствующее не предлагается', !v.some((x) => x.items.some((i) => i.productId === gone))]]);
  }
  { // G18
    const v = gen(at(testData(), 13), { situation: 'hungry' });
    const normal = gen(at(testData(), 13), { situation: 'lunch', meal: 'lunch' });
    add('G18', 'Очень голоден', 'Сильный голод днём', show(v),
      [['больше обычного обеда', kcalOf(v[0].items) >= kcalOf(normal[0].items) * 0.9], ['но не больше 55% дня', kcalOf(v[0].items) <= target * 0.55]]);
  }
  { // G19
    const v = gen(at(testData(), 1), { situation: 'snack', meal: 'snack' });
    add('G19', 'После полуночи', 'Перекус в час ночи', show(v),
      [['лёгкий перекус (≤ 350 ккал)', kcalOf(v[0].items) <= 350]]);
  }
  { // G20
    const d = testData({ profile: testProfile({ diet: ['вегетарианское'] }) });
    const v = gen(at(d, 13), { situation: 'lunch', meal: 'lunch' });
    add('G20', 'Вегетарианец', 'Обед без мяса и рыбы', show(v),
      [['нет мяса, птицы и рыбы', v.every((x) => x.items.every((i) => !['Мясо', 'Птица', 'Рыба', 'Морепродукты'].includes(P(i.productId)!.category)))]]);
  }
  { // G21
    const d = testData({ profile: testProfile({ allergies: ['молоко'] }) });
    const v = gen(at(d, 9), { situation: 'breakfast', meal: 'breakfast' });
    add('G21', 'Аллергия на молоко', 'Завтрак без молока', show(v),
      [['ни одного продукта с молоком', v.every((x) => x.items.every((i) => !(P(i.productId)!.allergens ?? []).includes('молоко')))], ['состав известен', v.every((x) => x.items.every((i) => P(i.productId)!.allergensKnown || P(i.productId)!.store === 'generic' || ['fruit', 'veg'].includes(P(i.productId)!.role)))]]);
  }
  { // G22
    const d0 = testData();
    const d1 = logCombo(d0, [{ productId: patties.id, grams: 140 }], 'lunch', look, TODAY);
    const ask = leftoverAsk(d0, d1, look, TODAY);
    const d2 = markLeftoverAsked(d1, patties.id, TODAY);
    const again = leftoverAsk(d2, logCombo(d2, [{ productId: patties.id, grams: 140 }], 'dinner', look, TODAY), look, TODAY);
    add('G22', '«Остальное дома?»', 'Съели одну котлету из упаковки, которой не было в холодильнике', [ask ? `Вопрос: «Остальное дома? около ${ask.grams} г» · кнопка «Да, дома»` : 'Вопроса нет'],
      [['спрашиваем один раз', !!ask && !again], ['сами в холодильник не добавляем', d1.fridge.length === 0]], ['Вопрос уместен и не раздражает?']);
  }

  // ---------- 1.21.3: обучение без самоподкрепления (сценарии Арины 1–6; сравнение «с обучением» и «без») ----------
  const noLearn = (d: AppData): AppData => ({ ...d, prefs: { ...emptyPrefs(), favorites: d.prefs.favorites, disliked: d.prefs.disliked } });
  { // G23: одно и то же два дня подряд
    const first = gen(at(testData(), 13), { situation: 'lunch', meal: 'lunch' });
    const meal = first.find((v) => v.tier === 'balanced') ?? first[0];
    let d = testData();
    for (const k of [2, 1]) d = logCombo(d, meal.items, 'lunch', look, addDays(TODAY, -k), 'independent');
    const ids = new Set(meal.items.map((i) => i.productId));
    const overlap = (dd: AppData) => { let n = 0; for (let seed = 0; seed < 4; seed++) { const v = gen(at(dd, 13), { situation: 'lunch', meal: 'lunch', seed }); if (v.some((x) => ids.has(mainOf(x.items)))) n++; } return n; };
    const on = overlap(d), off = overlap(noLearn(d));
    const v = gen(at(d, 13), { situation: 'lunch', meal: 'lunch' });
    add('G23', 'Два дня подряд одно и то же', `Позавчера и вчера на обед: ${line(meal.items)}`, [...show(v), `Основное блюдо тех дней среди вариантов: в ${on} из 4 подборов (без обучения — ${off} из 4)`],
      [['основное блюдо тех дней не в первом варианте', !ids.has(mainOf(v[0].items))], ['обучение не хуже, чем без него', on <= off]], ['Варианты разнообразны?']);
  }
  { // G24: каждый день соглашается с подсказкой
    const run = (learn: boolean) => {
      let d = testData(); const mains: string[] = [];
      for (let k = 0; k < 7; k++) {
        const day = addDays(TODAY, k);
        const dd = learn ? d : noLearn(d);
        const v = gen(at(dd, 13, day), { situation: 'lunch', meal: 'lunch' });
        const pick = v.find((x) => x.tier === 'balanced') ?? v[0];
        mains.push(mainOf(pick.items));
        d = { ...d, prefs: markShown(d.prefs, v.flatMap((x) => x.items.map((i) => i.productId)), day) };
        d = logCombo(d, pick.items, 'lunch', look, day, 'accepted');
      }
      return mains;
    };
    const on = run(true), off = run(false);
    add('G24', 'Неделя «соглашаюсь с подсказкой»', 'Семь дней подряд на обед съедено то, что предложило приложение', [`С обучением: ${on.map(short).join(' → ')}`, `Без обучения: ${off.map(short).join(' → ')}`, `Разных основных блюд: ${new Set(on).size} (без обучения ${new Set(off).size})`],
      [['не меньше 4 разных основных блюд за неделю', new Set(on).size >= 4], ['обучение не сужает выбор сильнее, чем без него', new Set(on).size >= new Set(off).size - 1]], ['Неделя выглядит живой, а не по кругу?']);
  }
  { // G25: доедание открытой упаковки (продукт без короткого срока после вскрытия, чтобы упаковку можно было доедать три дня)
    const big = products().find((p) => !p.venue && p.role === 'main' && p.packageWeight >= 400 && !p.shelfLife?.openedHours)!;
    const part = Math.round(big.packageWeight / 3);
    let d = testData({ fridge: addToFridge([], big, 1, addDays(TODAY, -3), addDays(TODAY, 3)) });
    for (const k of [3, 2, 1]) d = logCombo(d, [{ productId: big.id, grams: part }], 'dinner', look, addDays(TODAY, -k), 'independent');
    const sc = prefScore(d.prefs, big.id, TODAY);
    let d2 = testData();
    for (const k of [20, 12, 5]) d2 = logCombo(d2, [{ productId: big.id, grams: part }], 'dinner', look, addDays(TODAY, -k), 'independent');
    const sc2 = prefScore(d2.prefs, big.id, TODAY);
    add('G25', 'Доедание одной упаковки', `${short(big.id)}: одна упаковка за три вечера подряд против трёх отдельных покупок за 3 недели`, [`Оценка вкуса после доедания: ${sc.toFixed(2)}; после трёх отдельных раз: ${sc2.toFixed(2)}`],
      [['доедание — слабый сигнал (< 1,5)', sc < 1.5], ['отдельные поводы весят больше', sc2 > sc]], ['—']);
  }
  { // G26: «А что ещё?» несколько раз подряд
    let d = testData(); const mains: string[] = []; const keys = new Set<string>(); const out: string[] = [];
    for (let seed = 0; seed < 4; seed++) {
      const v = gen(at(d, 13), { situation: 'lunch', meal: 'lunch', seed, excludeKeys: keys });
      const best = v.find((x) => x.tier === 'balanced') ?? v[0];
      mains.push(mainOf(best.items)); out.push(`${seed + 1}. ${line(best.items)}`);
      v.forEach((x) => keys.add(x.key));
      d = { ...d, prefs: markShown(d.prefs, v.flatMap((x) => x.items.map((i) => i.productId)), TODAY) };
    }
    add('G26', '«А что ещё?» подряд', 'Четыре раза подряд попросить другой обед', out,
      [['каждый раз другое основное блюдо (не меньше 3 из 4)', new Set(mains).size >= 3]], ['Варианты действительно разные?']);
  }
  { // G27: вкус поменялся
    let p = testData().prefs;
    const x = patties.id, y = soup.id;
    for (const k of [30, 26, 22, 18]) p = learnEaten(p, [x], 'independent', addDays(TODAY, -k));
    for (const k of [9, 6, 3, 1]) p = learnEaten(p, [y], 'independent', addDays(TODAY, -k));
    const sx = prefScore(p, x, TODAY), sy = prefScore(p, y, TODAY);
    add('G27', 'Вкус поменялся', `Месяц назад часто ${short(x)}, последние 10 дней — ${short(y)}`, [`Оценка сейчас: ${short(x)} ${sx.toFixed(2)}, ${short(y)} ${sy.toFixed(2)}`],
      [['новое предпочтение уже выше старого без сброса обучения', sy > sx]], ['—']);
  }
  return R;
}
