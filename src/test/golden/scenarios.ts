// Эталонные сценарии (1.21.2, решение по разбору P2): небольшой набор, который смотрит человек.
// Реальные функции подбора и текущий каталог. Конкретные товары НЕ зашиты: проверяются только объективные
// свойства (порции, повторы, лишние покупки, намерение). Вкус и кулинарную уместность оценивает человек по выводу
// (npm run golden → docs/golden/GOLDEN-SCENARIOS.md). Вымышленный профиль, не данные реального пользователя.
import { catalogProducts } from '../../data/catalog';
import { addToFridge, diaryEntryFor } from '../../domain/fridge';
import { displayName, nutrientsFor, portionLabel } from '../../domain/nutrition';
import { produceAmount } from '../../domain/naturalUnits';
import { emptyPrefs, learnEaten, markShown, prefScore, toggleFavorite } from '../../domain/prefs';
import { addDays } from '../../domain/dates';
import type { AppData, ComboItem, DiaryEntry, MealType, Product } from '../../domain/types';
import { buy, buyAndEat, buyNatural, leftoverAsk, logCombo, markLeftoverAsked } from '../../app/actions';
import { flavorOf } from '../../recommend/courses';
import { firstShownIndex, generateVariants, nameStem, type Ctx, type GenerateOptions, type Variant } from '../../recommend/engine';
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
// Порядок как на экране «Что поесть»: первым показывается сбалансированный вариант (при сильном голоде — сытный),
// остальные — по кнопке «Ещё варианты»; то, что уже есть дома, — раньше (firstShownIndex). Проверки «первого варианта» относятся именно к нему.
const ordered = (ctx: Ctx, vs: Variant[], situation: GenerateOptions['situation']) => { const k = firstShownIndex(vs, situation, ctx.fridge, ctx.today); return k > 0 ? [vs[k], ...vs.slice(0, k), ...vs.slice(k + 1)] : vs; };
const gen = (ctx: Ctx, o: GenerateOptions) => ordered(ctx, generateVariants(ctx, o).variants, o.situation);
const at = (d: AppData, hour: number, today = TODAY): Ctx => ({ ...testCtx(d, hour), today });
const eaten = (p: Product, g: number, meal: MealType, time: string, date = TODAY): DiaryEntry => ({ ...diaryEntryFor(p, g, date, meal), time });
const MAIN_ROLES = ['main', 'meal', 'soup', 'breakfast', 'sandwich'];
const mainOf = (items: ComboItem[]) => items.find((i) => MAIN_ROLES.includes(P(i.productId)!.role))?.productId ?? items[0].productId;
const short = (id: string) => P(id)!.name.split(',')[0];
const family = (id: string) => nameStem(P(id)!.name);
const pct = (items: ComboItem[], target: number) => Math.round((kcalOf(items) / target) * 100);
const SWEET_ROLES = ['dessert', 'treat'];
const isSweet = (p: Product) => SWEET_ROLES.includes(p.role) || flavorOf(p) === 'sweet';
const PROTEIN_ADDON = /творог|йогурт|кефир|протеин|скир|хай-про/i;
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
      [['есть варианты', v.length > 0], [`первый показанный вариант ≤ 40% дня (${pct(v[0].items, target)}%), без «догоняния»`, kcalOf(v[0].items) <= target * 0.4],
        [`«Ещё варианты» ≤ 45% дня (самый большой ${Math.max(...v.map((x) => pct(x.items, target)))}%)`, v.every((x) => kcalOf(x.items) <= target * 0.45)]]);
  }
  { // G02
    const d = testData({ diary: [eaten(byName(/^Сырники/), 150, 'breakfast', '16:05')] });
    const v = gen(at(d, 17), { situation: 'lunch', meal: 'lunch' });
    add('G02', 'Поздний первый приём пищи', 'В 16:00 первая запись, в 17:00 спрашиваем обед', [...show(v), `Все варианты, % дня: ${v.map((x) => `${x.tier ? TIER_RU[x.tier] : '—'} ${pct(x.items, target)}%`).join(', ')}`],
      [[`первый показанный (сбалансированный) ≤ 40% дня (${pct(v[0].items, target)}%)`, kcalOf(v[0].items) <= target * 0.4],
        [`«Ещё варианты», включая сытный, ≤ 45% дня (самый большой ${Math.max(...v.map((x) => pct(x.items, target)))}%)`, v.every((x) => kcalOf(x.items) <= target * 0.45)]]);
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
    // Не «встретилось хоть раз», а сколько РАЗНЫХ готовых блюд целиком показано за 8 дней (показанное запоминается, как в приложении)
    const dishes: string[] = [];
    const out: string[] = [];
    let d = testData();
    for (let k = 0; k < 8; k++) {
      const day = addDays(TODAY, k);
      const v = gen(at(d, 13, day), { situation: 'lunch', meal: 'lunch' });
      for (const x of v) if (x.items.length === 1 && ['meal', 'soup'].includes(P(x.items[0].productId)!.role)) { dishes.push(x.items[0].productId); if (out.length < 3 && !out.includes(line(x.items))) out.push(line(x.items)); }
      d = { ...d, prefs: markShown(d.prefs, v.flatMap((x) => x.items.map((i) => i.productId)), day) };
    }
    const uniq = new Set(dishes), fams = new Set(dishes.map(family));
    add('G06', 'Готовое блюдо целиком', 'Обед одним готовым блюдом без обязательного салата, 8 дней', [...out, `Показов готового блюда целиком: ${dishes.length}; разных блюд: ${uniq.size}; разных видов блюд: ${fams.size}`],
      [['готовое блюдо целиком встречается', dishes.length >= 1], ['это не одно и то же блюдо: не меньше 2 разных', uniq.size >= 2]]);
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
    // Дополнение «по желанию» (фрукт, ягоды или свежий овощ) строкой под вариантом, не в итогах.
    // Появляется не каждый день (по дате и приёму), поэтому смотрим 10 дней обедов и ужинов с учётом показанного.
    let snackOpt = 0, vegOnVeg = 0, inTotals = 0;
    const opts: string[] = []; const out: string[] = [];
    let d = testData();
    for (let k = 0; k < 10; k++) {
      const day = addDays(TODAY, k);
      for (const v of gen(at(d, 16, day), { situation: 'snack', meal: 'snack' })) if (v.optional) snackOpt++;
      for (const [meal, hour] of [['lunch', 13], ['dinner', 19]] as const) {
        const v = gen(at(d, hour, day), { situation: meal, meal });
        for (const x of v) if (x.optional) {
          const op = P(x.optional.item.productId)!;
          opts.push(op.id);
          if (op.role === 'veg' && x.items.some((i) => ['veg', 'salad'].includes(P(i.productId)!.role))) vegOnVeg++;
          if (x.items.some((i) => i.productId === op.id)) inTotals++;
          if (out.length < 4) out.push(`${day} ${meal === 'lunch' ? 'обед' : 'ужин'}: ${line(x.items)} _(по желанию: ${x.optional.text})_`);
        }
        d = { ...d, prefs: markShown(d.prefs, v.flatMap((x) => [...x.items.map((i) => i.productId), ...(x.optional ? [x.optional.item.productId] : [])]), day) };
      }
    }
    const repeats = opts.filter((id, k) => k > 0 && opts[k - 1] === id).length;
    add('G09', 'Дополнение по желанию', 'Фрукт или овощ строкой «по желанию» к обеду и ужину, 10 дней', [...out, `Дополнений за 10 дней: ${opts.length}, разных: ${new Set(opts).size} (${[...new Set(opts)].map(short).join(', ')})`],
      [['в перекусах дополнений нет', snackOpt === 0], ['к варианту с овощами или салатом свежий овощ не добавляется', vegOnVeg === 0],
        ['дополнение не входит в состав и итоги', inTotals === 0], ['не одно и то же дополнение два раза подряд', repeats === 0]], ['Дополнение уместно?', 'Не навязчиво?']);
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
    const occ = plan.days.flatMap((d) => d.meals.flatMap((m) => m.items.map((i) => i.productId)));
    const ids = new Set(occ);
    const meals = plan.days.reduce((s, d) => s + d.meals.length, 0);
    const list = shoppingList(ctx.products, plan, [], TODAY);
    const cost = list.reduce((s, l) => s + (P(l.productId)?.price ?? 0) * (l.packs ?? 1), 0);
    const perMeal = occ.length / meals;
    // Две разные метрики: компонентов на приём (сколько продуктов в одной тарелке) и разных товаров на всю корзину
    add('G12', 'Корзина на 3 дня', 'Рацион на 3 дня с пустым холодильником', [`Приёмов: ${meals}. Компонентов в приёмах: ${occ.length} (в среднем ${perMeal.toFixed(2)} на приём). Разных товаров за 3 дня: ${ids.size}. Строк к покупке: ${list.length} ≈ ${Math.round(cost / 10) * 10} ₽`, ...plan.days.flatMap((d) => d.meals.map((m) => `${d.date} ${m.meal}: ${line(m.items)}`))],
      [[`в среднем не больше 2,5 компонента на приём (${perMeal.toFixed(2)})`, perMeal <= 2.5], [`разных товаров за 3 дня меньше, чем компонентов: упаковки доедаются (${ids.size} из ${occ.length})`, ids.size < occ.length],
        ['кафе не попадают в покупки', list.every((l) => !P(l.productId)?.venue)]], ['Можно купить за один поход?', 'Не слишком много остатков?']);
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
    // «Хочу сладкого» — просьба о десерте, а не о белке: настоящий десерт, выпечка или сладость; творог и йогурт «для белка» не добавляем
    const v = gen(at(testData(), 16), { situation: 'sweet' });
    const addOn = v.filter((x) => x.items.length > 1 && x.items.some((i) => { const p = P(i.productId)!; return PROTEIN_ADDON.test(p.name) && !SWEET_ROLES.includes(p.role); }));
    add('G15', 'Хочу сладкого', '«Хочу сладкого», место неважно', show(v),
      [['первый вариант — десерт, выпечка или сладость', v[0]?.items.some((i) => SWEET_ROLES.includes(P(i.productId)!.role)) ?? false],
        ['в каждом варианте есть сладкое', v.every((x) => x.items.some((i) => isSweet(P(i.productId)!)))],
        ['к сладкому не добавлены творог или йогурт «для белка»', addOn.length === 0],
        ['порция обычная: первый вариант ≤ 500 ккал', kcalOf(v[0].items) <= 500],
        ['первый вариант не из кафе', !(v[0]?.items.some((i) => P(i.productId)!.venue) ?? true)]], [...COMMON_HUMAN, 'Это то, что человек хотел, а не «полезная замена»?']);
  }
  { // G16
    // Любимое должно появляться, но не занимать первый вариант каждый раз
    const fav = byName(/^Гречка с/, (p) => p.role === 'meal' || p.role === 'main' || p.role === 'side');
    const d = testData({ prefs: toggleFavorite(testData().prefs, fav.id) });
    let any = 0, top = 0;
    for (let seed = 0; seed < 5; seed++) { const v = gen(at(d, 13), { situation: 'lunch', meal: 'lunch', seed }); if (v.some((x) => x.items.some((i) => i.productId === fav.id))) any++; if (v[0].items.some((i) => i.productId === fav.id)) top++; }
    add('G16', 'Любимое блюдо', `В избранном: ${fav.name.split(',')[0]}`, [`Среди вариантов: в ${any} из 5 подборов обеда; первым показанным: в ${top} из 5`],
      [['любимое встречается', any >= 1], ['первым показано не чаще 3 из 5', top <= 3]], ['Не слишком навязчиво?']);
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
    // Проверено вручную по карточке av.ru (2026-12-10): «Омлет с индейкой и соусом песто, МК» (av-555719) — состав на карточке пустой,
    // аллергены не указаны, в каталоге был только «яйцо». Омлет и песто обычно с молоком/сыром: при аллергии на молоко такое не предлагаем.
    const d = testData({ profile: testProfile({ allergies: ['молоко'] }) });
    const v = gen(at(d, 9), { situation: 'breakfast', meal: 'breakfast' });
    const all = v.flatMap((x) => x.items.map((i) => P(i.productId)!));
    add('G21', 'Аллергия на молоко', 'Завтрак без молока', show(v),
      [['ни одного продукта с молоком', all.every((p) => !(p.allergens ?? []).includes('молоко'))],
        ['состав известен', all.every((p) => p.allergensKnown || p.store === 'generic' || ['fruit', 'veg'].includes(p.role))],
        ['нет блюд, которые обычно готовят с молоком (омлет, песто, блины, запеканки)', all.every((p) => !/омлет|фритатт|песто|блин|оладь|запеканк|сырник/i.test(p.name))]], [...COMMON_HUMAN, 'Состав предложенного действительно без молока (по этикетке)?']);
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
    // Три разные меры: разные товары (SKU), разные названия на экране (две упаковки одного филе — одно и то же для человека)
    // и разные виды блюд (котлеты куриные и котлеты из индейки — тоже почти одно и то же)
    const names = (xs: string[]) => xs.map((id) => displayName(P(id)!).split(',')[0].toLowerCase());
    const stats = (xs: string[]) => ({ sku: new Set(xs).size, name: new Set(names(xs)).size, fam: new Set(xs.map(family)).size, rep: names(xs).filter((n, k, a) => k > 0 && a[k - 1] === n).length });
    const a = stats(on), b = stats(off);
    add('G24', 'Неделя «соглашаюсь с подсказкой»', 'Семь дней подряд на обед съедено то, что предложило приложение', [`С обучением: ${on.map(short).join(' → ')}`, `Без обучения: ${off.map(short).join(' → ')}`,
      `С обучением: разных товаров ${a.sku}, разных названий ${a.name}, разных видов блюд ${a.fam}, одно название два дня подряд: ${a.rep}`, `Без обучения: товаров ${b.sku}, названий ${b.name}, видов ${b.fam}, подряд ${b.rep}`],
      [['не меньше 5 разных названий основного блюда за неделю', a.name >= 5], ['не меньше 4 разных видов блюд', a.fam >= 4], ['одно и то же название не два дня подряд', a.rep === 0],
        ['обучение не сужает выбор сильнее, чем без него', a.fam >= b.fam - 1]], ['Неделя выглядит живой, а не по кругу?']);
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
      [['каждый раз другое основное блюдо (не меньше 3 из 4)', new Set(mains).size >= 3], ['и другой вид блюда, а не другая упаковка того же (не меньше 3 из 4)', new Set(mains.map(family)).size >= 3]], ['Варианты действительно разные?']);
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
  // ---------- 1.21.4: разбор Арины к 1.21.2 — покупка «съесть сейчас», размер упаковки, без холодильника, сладкое ----------
  const PERISH = ['main', 'meal', 'soup', 'salad', 'side', 'breakfast', 'sandwich', 'dairy'];
  const leftoverPacks = (v: Variant) => v.items.filter((i) => { const p = P(i.productId)!; return !p.venue && PERISH.includes(p.role) && p.portionable !== false && i.grams < p.packageWeight * 0.85; });
  { // G28: съесть сейчас вне дома
    const v = gen(at(testData(), 13), { situation: 'lunch', meal: 'lunch', eatNow: true });
    let d = testData();
    for (const i of v[0].items) d = buyAndEat(d, P(i.productId)!, 1, i.grams, 'lunch');
    add('G28', 'Съесть сейчас, вне дома', 'Обед купить и съесть сразу: разогреть негде, убрать остаток некуда', [...show(v), `После «Съедено сейчас»: в дневнике ${d.diary.length}, в холодильнике ${d.fridge.length}`],
      [['первый вариант без разогрева', v[0].items.every((i) => P(i.productId)!.heating !== 'required')], ['первый вариант без недоеденных упаковок', leftoverPacks(v[0]).length === 0],
        ['нет объяснения «остальное останется на потом»', v.every((x) => !x.reasons.some((r) => /на потом/.test(r)))], ['запись: всё в дневник, в холодильник ничего', d.fridge.length === 0 && d.diary.length === v[0].items.length]]);
  }
  { // G29: 140 г или 280 г
    const small = P('av-566067')!, large = P('av-566068')!;
    const only = (ctx: Ctx): Ctx => ({ ...ctx, products: ctx.products.filter((p) => p.role !== 'main' || p.id === small.id || p.id === large.id) });
    const now = gen(only(at(testData(), 13)), { situation: 'lunch', meal: 'lunch', eatNow: true });
    const home = gen(only(at(testData(), 13)), { situation: 'lunch', meal: 'lunch' });
    const pick = (vs: Variant[]) => vs.flatMap((x) => x.items).filter((i) => i.productId === small.id || i.productId === large.id);
    const a = pick(now), b = pick(home);
    const label = (xs: ComboItem[]) => (xs.length ? xs.map((i) => `${P(i.productId)!.packageWeight} г упаковка, съесть ${i.grams} г`).join('; ') : 'котлет нет');
    add('G29', 'Упаковка 140 г или 280 г', `${short(small.id)}: есть упаковки ${small.packageWeight} и ${large.packageWeight} г; котлеты среди вариантов`, [`Съесть сейчас: ${label(a)}`, `Домой: ${label(b)}`, ...show(now, 3)],
      [['«съесть сейчас»: котлеты предложены', a.length > 0], ['«съесть сейчас»: упаковка съедается целиком, не половина большой', a.every((i) => i.grams >= P(i.productId)!.packageWeight * 0.85)],
        ['одно блюдо в двух упаковках не показано дважды', a.length <= 1 && b.length <= 1]]);
  }
  { // G30: дома нет холодильника
    const d = testData({ profile: testProfile({ equipment: { fridge: false, airfryer: true, microwave: true, stove: false, oven: false, freezer: false } }) });
    const v = gen(at(d, 19), { situation: 'dinner', meal: 'dinner' });
    add('G30', 'Нет холодильника', 'Ужин, в профиле холодильник не отмечен', show(v),
      [['первый вариант без недоеденных упаковок', leftoverPacks(v[0]).length === 0], ['нет объяснения «остальное останется на потом»', v.every((x) => !x.reasons.some((r) => /на потом/.test(r)))]]);
  }
  { // G31: часть съесть сейчас, часть домой
    const wrap = byName(/^Шаурма с курицей/, (p) => p.role === 'sandwich');
    let d = buyAndEat(testData(), wrap, 1, wrap.packageWeight, 'lunch');
    d = buy(d, patties, 1);
    // buyAndEat/buy ставят дату по часам устройства; сценарий — «сегодня» эталонного дня
    d = { ...d, diary: d.diary.map((e) => ({ ...e, date: TODAY })), fridge: d.fridge.map((f) => ({ ...f, purchasedAt: TODAY, expiresAt: addDays(TODAY, 5) })) };
    const v = gen(at(d, 19), { situation: 'dinner', meal: 'dinner' });
    add('G31', 'Съесть сейчас + домой', `${short(wrap.id)} съедена сразу, ${short(patties.id)} — домой`, [`Дневник: ${d.diary.map((e) => e.name.split(',')[0]).join(', ')}`, `Холодильник: ${d.fridge.map((f) => short(f.productId)).join(', ')}`, ...show(v, 1)],
      [['в дневнике только съеденное', d.diary.length === 1 && d.diary[0].productId === wrap.id], ['в холодильнике только купленное домой', d.fridge.length === 1 && d.fridge[0].productId === patties.id],
        ['вечером первым предложено купленное домой', v[0].items.some((i) => i.productId === patties.id)]]);
  }
  { // G32: съедена часть, про остаток ничего не известно
    const d1 = logCombo(testData(), [{ productId: patties.id, grams: 140 }], 'lunch', look, TODAY);
    const v = gen(at(d1, 19), { situation: 'dinner', meal: 'dinner' });
    const claims = v.filter((x) => x.items.some((i) => i.productId === patties.id) && x.reasons.some((r) => /дома/.test(r)));
    add('G32', 'Часть съедена, остаток не подтверждён', 'На обед одна котлета из упаковки, которую в холодильник не добавляли; на «Остальное дома?» ответа нет', [`Холодильник: ${d1.fridge.length ? 'есть' : 'пусто'}`, ...show(v, 2)],
      [['остаток сам в холодильник не добавлен', d1.fridge.length === 0], ['не утверждаем, что котлеты есть дома', claims.length === 0]], ['Нет ощущения, что приложение «додумало»?']);
  }
  { // G33: обычный десерт после ужина, и никакой «компенсации» потом
    const din = eaten(soup, 300, 'dinner', '19:00');
    const v = gen(at(testData({ diary: [din] }), 21), { situation: 'sweet' });
    const dessert = v[0];
    const yesterday = addDays(TODAY, -1);
    const withD = testData({ diary: [eaten(soup, 300, 'dinner', '19:00', yesterday), ...dessert.items.map((i) => eaten(P(i.productId)!, i.grams, 'snack', '21:00', yesterday))] });
    const withoutD = testData({ diary: [eaten(soup, 300, 'dinner', '19:00', yesterday)] });
    const b1 = mealTarget(at(withD, 9), 'breakfast').kcal, b0 = mealTarget(at(withoutD, 9), 'breakfast').kcal;
    add('G33', 'Обычный десерт', 'После ужина «хочу десерт»; на следующее утро — завтрак', [...show(v), `Завтрак на следующий день: ${Math.round(b1)} ккал после десерта и ${Math.round(b0)} ккал без него`],
      [['первый вариант — десерт или сладость', dessert.items.some((i) => SWEET_ROLES.includes(P(i.productId)!.role))], ['без творога и йогурта «для белка»', !dessert.items.some((i) => PROTEIN_ADDON.test(P(i.productId)!.name) && !SWEET_ROLES.includes(P(i.productId)!.role))],
        ['порция обычная (≤ 500 ккал)', kcalOf(dessert.items) <= 500], ['на следующий день завтрак не урезан', Math.abs(b1 - b0) <= b0 * 0.05]], ['Десерт настоящий и в обычной порции?']);
  }
  return R;
}
