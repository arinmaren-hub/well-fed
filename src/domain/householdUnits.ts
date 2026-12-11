// Бытовые меры для того, что не взвешивают: ложка мёда, горсть орехов, ломтик хлеба (тонкий/обычный/толстый),
// слой масла, веточка укропа, стакан молока. Граммы на меру — справочные оценки для каждого вида продукта
// отдельно (одной «ложки на всё» нет). Источники: меры USDA FoodData Central (household measures) и таблицы
// мер и весов; там, где это оценка, так и написано. Точный вес всегда можно ввести вручную, весы не нужны.
// Свежие фрукты, овощи и ягоды считаются в naturalUnits.ts (штуки, горсти); здесь — всё остальное.
import { plural, type Forms } from './naturalUnits';
import type { Product, ReferenceUnit } from './types';

export interface HouseholdUnit {
  id: string;
  forms: Forms;
  /** Граммы (или мл) на одну меру */
  grams: number;
  /** Вариант размера другой меры: «тонкий» ломтик — вариант «ломтика», «с горкой» — вариант «ложки» */
  sizeOf?: string;
  /** Подпись размера в переключателе: «Тонкий», «Обычный», «Толстый», «Без горки», «С горкой», «Щедрый» */
  sizeLabel?: string;
}

const F = {
  tsp: ['чайная ложка', 'чайные ложки', 'чайных ложек'] as Forms,
  tbsp: ['столовая ложка', 'столовые ложки', 'столовых ложек'] as Forms,
  handful: ['горсть', 'горсти', 'горстей'] as Forms,
  half: ['половина горсти', 'половины горсти', 'половин горсти'] as Forms,
  slice: ['ломтик', 'ломтика', 'ломтиков'] as Forms,
  layer: ['слой', 'слоя', 'слоёв'] as Forms,
  glass: ['стакан (200 мл)', 'стакана (200 мл)', 'стаканов (200 мл)'] as Forms,
  cube: ['кубик', 'кубика', 'кубиков'] as Forms,
  piece: ['кусочек', 'кусочка', 'кусочков'] as Forms,
  sprig: ['веточка', 'веточки', 'веточек'] as Forms,
  pinch: ['щепотка', 'щепотки', 'щепоток'] as Forms,
  bunch: ['пучок', 'пучка', 'пучков'] as Forms,
  nut: ['орех', 'ореха', 'орехов'] as Forms,
  few: ['небольшая порция', 'небольшие порции', 'небольших порций'] as Forms,
  portion40: ['порция (40 г)', 'порции (40 г)', 'порций (40 г)'] as Forms,
};
const u = (id: string, forms: Forms, grams: number, sizeOf?: string, sizeLabel?: string): HouseholdUnit => ({ id, forms, grams, ...(sizeOf ? { sizeOf } : {}), ...(sizeLabel ? { sizeLabel } : {}) });

/** Ломтик хлеба с выбором толщины (USDA: ломтик пшеничного ≈ 25–32 г; ржаного ≈ 32 г). */
const BREAD_SLICES = [u('slice', F.slice, 30, undefined, 'Обычный'), u('slice_thin', F.slice, 20, 'slice', 'Тонкий'), u('slice_thick', F.slice, 45, 'slice', 'Толстый')];
/** Ломтик сыра от куска с выбором толщины (USDA: ломтик сыра ≈ 21–28 г; тонкий ≈ 10–14 г — оценка). */
const CHEESE_SLICES = [u('slice', F.slice, 20, undefined, 'Обычный'), u('slice_thin', F.slice, 12, 'slice', 'Тонкий'), u('slice_thick', F.slice, 30, 'slice', 'Толстый')];
/** Слой масла на ломтик (оценка: тонкий ≈ 5 г, обычный ≈ 8 г, щедрый ≈ 12 г; USDA pat ≈ 5 г). */
const LAYERS = [u('layer', F.layer, 8, undefined, 'Обычный'), u('layer_thin', F.layer, 5, 'layer', 'Тонкий'), u('layer_generous', F.layer, 12, 'layer', 'Щедрый')];
const spoons = (tsp: number, tbsp: number) => [u('tsp', F.tsp, tsp), u('tbsp', F.tbsp, tbsp)];
/** Сыпучее: заметная разница «без горки» / «с горкой» */
const heapedTbsp = (level: number, heaped: number) => [u('tbsp', F.tbsp, level, undefined, 'Без горки'), u('tbsp_heaped', F.tbsp, heaped, 'tbsp', 'С горкой')];

// Правила — по началу названия (что это за продукт), а не по слову где-то внутри: «Курица в соусе манго-чили» — блюдо, а не соус.
// Порядок важен: более узкие правила раньше («масло сливочное» раньше любых «масел», «сыр творожный» раньше «сыра»).
const any = () => true;
const cats = (...c: string[]) => (p: Product) => c.includes(p.category);
const RULES: [RegExp, (p: Product) => boolean, HouseholdUnit[]][] = [
  // Мёд: жидкий, без горки; USDA honey: 1 tsp 7,1 г, 1 tbsp 21 г
  [/^м[её]д(?![а-яё])/i, any, spoons(7, 21)],
  // Джем, варенье, конфитюр: USDA jams and preserves: 1 tbsp 20 г
  [/^(джем|варенье|конфитюр|повидло)/i, any, spoons(7, 20)],
  // Сливочное масло: слой на хлеб, ложки
  [/^(масло сливочн|сливочное масло|масло топл|гхи|спред)/i, any, [...LAYERS, ...spoons(5, 14)]],
  // Растительное масло: USDA oil: 1 tbsp 13,6 г, 1 tsp 4,5 г
  [/^(масло (оливков|подсолнечн|растительн|кунжутн|льнян|кокосов|рапсов|авокадо)|(оливковое|подсолнечное|растительное) масло)/i, any, spoons(4.5, 13.5)],
  // Паштеты, хумус, шоколадная и ореховая паста: слоем или ложкой (слой пасты толще масла — оценка ×2)
  [/^(паштет|хумус|паста (шоколадн|арахисов|орехов)|урбеч)/i, any, [...LAYERS.map((x) => ({ ...x, grams: x.grams * 2 })), ...spoons(6, 16)]],
  // Соусы: соевый жидкий (ст. л. ≈ 16 г), кетчуп ≈ 17 г, майонез ≈ 14 г, сметана ≈ 18 г, прочие ≈ 15 г
  [/^соус соев|^соев[а-я]* соус/i, any, spoons(5.5, 16)],
  [/^кетчуп/i, any, spoons(6, 17)],
  [/^майонез/i, any, spoons(5, 14)],
  [/^сметана/i, cats('Молочные продукты', 'Бакалея'), spoons(6, 18)],
  [/^(соус|горчица|ткемали|хрен|аджика|песто|сальса|заправка)/i, any, spoons(5, 15)],
  // Сахар: ч. л. без горки ≈ 4 г, с горкой ≈ 7 г
  [/^сахар/i, any, [u('tsp', F.tsp, 4, undefined, 'Без горки'), u('tsp_heaped', F.tsp, 7, 'tsp', 'С горкой'), u('tbsp', F.tbsp, 12)]],
  // Семена и семечки: ст. л. без горки ≈ 9 г, с горкой ≈ 14 г; горсть очищенных ≈ 25 г
  [/^(семечки|семена|кунжут|чиа|л[её]н(?![а-яё]))/i, cats('Орехи', 'Бакалея'), [...heapedTbsp(9, 14), u('handful', F.handful, 25)]],
  // Орехи: горсть ≈ 28 г (1 унция), половина горсти ≈ 14 г, штуки — по виду (USDA: ядро грецкого ≈ 4 г, миндаль ≈ 1,2 г, кешью ≈ 1,6 г, фундук ≈ 1,4 г)
  [/^(орехи )?грецк/i, cats('Орехи'), [u('half_handful', F.half, 14), u('handful', F.handful, 28), u('few', F.few, 8), u('nut', F.nut, 4)]],
  [/^миндал/i, cats('Орехи'), [u('half_handful', F.half, 14), u('handful', F.handful, 28), u('few', F.few, 8), u('nut', F.nut, 1.2)]],
  [/^кешью/i, cats('Орехи'), [u('half_handful', F.half, 14), u('handful', F.handful, 28), u('few', F.few, 8), u('nut', F.nut, 1.6)]],
  [/^(орехи )?фундук/i, cats('Орехи'), [u('half_handful', F.half, 14), u('handful', F.handful, 28), u('few', F.few, 8), u('nut', F.nut, 1.4)]],
  [/^(орех|фисташ|пекан|макадам|арахис|смесь орех)/i, cats('Орехи'), [u('half_handful', F.half, 14), u('handful', F.handful, 28), u('few', F.few, 8)]],
  // Сухие хлопья, мюсли, гранола (не готовая каша): порция ≈ 40 г; ст. л. без горки ≈ 6 г, с горкой ≈ 10 г
  [/^(хлопья|овсяные хлопья|мюсли|гранола|отруби)/i, cats('Завтраки', 'Каши', 'Бакалея'), [u('portion40', F.portion40, 40), ...heapedTbsp(6, 10)]],
  // Молоко и кисломолочные напитки: стакан 200 мл, ст. л. ≈ 15 мл
  [/^(молоко|кефир|ряженка|айран|тан(?![а-яё])|простокваша)/i, cats('Молочные продукты', 'Напитки', 'Бакалея'), [u('glass', F.glass, 200), u('tbsp', F.tbsp, 15)]],
  // Свежая зелень: веточка ≈ 1 г, щепотка рубленой ≈ 1 г, пучок ≈ 40 г (оценка)
  [/^(укроп|петрушка|кинза|кориандр|базилик|мята|розмарин|тимьян|эстрагон|зелень)/i, cats('Овощи', 'Зелень'), [u('sprig', F.sprig, 1), u('pinch', F.pinch, 1), u('bunch', F.bunch, 40)]],
  // Хлеб: заводская нарезка — обычные ломтики; целый — тонкий/обычный/толстый
  [/нарезк|нарезан|тостов/i, cats('Хлеб'), [u('slice', F.slice, 30)]],
  [/^(хлеб|батон|багет|чиабатт|бородинск|буханк)/i, cats('Хлеб'), BREAD_SLICES],
  // Творожный и мягкий сыр — ложками
  [/^(сыр творожн|творожный сыр|сыр сливочн|крем-сыр|рикотт|маскарпоне)/i, cats('Сыры', 'Молочные продукты'), [...spoons(8, 25), u('piece', F.piece, 30)]],
  // Твёрдый и полутвёрдый сыр: нарезка — ломтики; кусок — ломтик по толщине, кубики, кусочек, тёртый
  [/^сыр.*(нарезк|ломтик)/i, cats('Сыры'), [u('slice', F.slice, 20)]],
  [/^(сыр[а-я ]*)?(пармезан|грана падано|пекорино)/i, cats('Сыры'), [u('grated', ['ст. л. тёртого', 'ст. л. тёртого', 'ст. л. тёртого'], 5), u('piece', F.piece, 15), ...CHEESE_SLICES]],
  [/^(сыр|моцарелл|фета|брынз|сулугуни|халлуми)/i, (p) => p.category === 'Сыры' && !/ с (томат|соус|овощ)/i.test(p.name), [...CHEESE_SLICES, u('cube', F.cube, 7), u('piece', F.piece, 30), u('grated', ['ст. л. тёртого', 'ст. л. тёртого', 'ст. л. тёртого'], 7)]],
];

/** Бытовые меры продукта или пустой список, если они не нужны (готовые блюда, штучное, свежие фрукты и овощи). */
export function householdUnits(p: Product): HouseholdUnit[] {
  if (p.venue) return [];
  // Общий справочник: меры и их вес — из самой записи справочника (у каждой меры свой источник)
  if (p.refUnits) {
    const hu = referenceHousehold(p.refUnits);
    // Орехи: кроме горсти и половины — «небольшая порция» (≈ четверть горсти, оценка, не из справочника)
    const hand = hu.find((x) => x.id === 'handful');
    // Густое (мёд, варенье, паста, майонез, сметана…): ложка без горки и с горкой — оценка ×1,5
    if (/^(м[её]д|варень|джем|конфитюр|повидл|арахисов|паст|майонез|горчиц|сметан|сахар|кетчуп|соус томат)/i.test(p.name)) {
      for (const b of ['tsp', 'tbsp']) {
        const x = hu.find((y) => y.id === b);
        if (x && !hu.some((y) => y.id === `${b}_heaped`)) { x.sizeLabel = 'Без горки'; hu.push(u(`${b}_heaped`, x.forms, Math.round(x.grams * 1.5), b, 'С горкой')); }
      }
    }
    if (hand && !hu.some((x) => x.id === 'few') && /орех|миндал|кешью|фундук|фисташ|арахис|пекан|макадам/i.test(p.name)) hu.push(u('few', F.few, Math.round(hand.grams / 4)));
    return hu;
  }
  // Заводская нарезка: толщину ломтика выбрал производитель — «тонкий/толстый» не предлагаем, вес ломтика — из числа ломтиков в упаковке
  const factorySliced = /нарезк|ломтик|слайс/i.test(p.name);
  for (const [re, ok, units] of RULES) if (re.test(p.name) && ok(p)) return factorySliced ? units.filter((x) => !(x.sizeOf === 'slice')).map((x) => (x.id === 'slice' ? { ...x, sizeLabel: undefined } : x)) : units;
  return [];
}

/** Основные меры (без вариантов размера) — для переключателя «ломтик / кубик / тёртый». */
export const baseUnits = (units: HouseholdUnit[]) => units.filter((x) => !x.sizeOf);
/** Варианты размера меры, включая её саму: [Тонкий, Обычный, Толстый]. Пусто, если размер не важен. */
export function sizeVariants(units: HouseholdUnit[], base: string): HouseholdUnit[] {
  const vs = units.filter((x) => x.sizeOf === base);
  if (!vs.length) return [];
  const b = units.find((x) => x.id === base)!;
  const order = ['Тонкий', 'Без горки', 'Обычный', 'Толстый', 'С горкой', 'Щедрый'];
  return [b, ...vs].sort((a, c) => order.indexOf(a.sizeLabel ?? '') - order.indexOf(c.sizeLabel ?? ''));
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10).replace('.', ','));

/** «1 чайная ложка», «2 толстых ломтика», «половина горсти», «1 слой (щедрый)». */
export function householdLabel(unit: HouseholdUnit, count: number): string {
  if (unit.id === 'half_handful') return count === 1 ? 'половина горсти' : `${fmt(count)} × половина горсти`;
  const raw = unit.sizeLabel && unit.sizeOf ? unit.sizeLabel.toLowerCase() : '';
  // «толстый ломтик» из справочника уже называет размер — не повторяем «(толстый)»
  const size = raw && !unit.forms[0].toLowerCase().includes(raw.slice(0, 4)) ? raw : '';
  // Дробное — как «полтора ломтика»: родительный падеж единственного («1,5 ломтика»)
  const k = Number.isInteger(count) ? count : 2;
  if (size && unit.forms[0] === 'ломтик') {
    const adj = size === 'тонкий' ? ['тонкий', 'тонких', 'тонких'] : ['толстый', 'толстых', 'толстых'];
    return `${fmt(count)} ${plural(k, adj as Forms)} ${plural(k, unit.forms)}`;
  }
  return `${fmt(count)} ${plural(k, unit.forms)}${size ? ` (${size})` : ''}`;
}

/** Граммы для количества мер, округлённо до грамма. */
export const householdGrams = (unit: HouseholdUnit, count: number) => Math.max(1, Math.round(unit.grams * count));

/** Шаг количества: половину горсти и вариант «половина» считаем целыми, остальное — по половинке. */
export const householdStep = (unit: HouseholdUnit) => (unit.id === 'half_handful' || unit.id === 'few' || unit.id === 'nut' || unit.id === 'sprig' || unit.id === 'cube' ? 1 : 0.5);

// Варианты размера в мерах справочника: код меры → [основная мера, подпись]
const REF_SIZES: Record<string, [string, string]> = {
  slice_thin: ['slice', 'Тонкий'], slice_thick: ['slice', 'Толстый'],
  tsp_heaped: ['tsp', 'С горкой'], tbsp_heaped: ['tbsp', 'С горкой'],
  layer_thin: ['layer', 'Тонкий'], layer_generous: ['layer', 'Щедрый'],
};
const REF_BASE_LABEL: Record<string, string> = { slice: 'Обычный', tsp: 'Без горки', tbsp: 'Без горки', layer: 'Обычный' };

/** Меры записи общего справочника в виде бытовых мер (штуки и горсти свежего считаются в naturalUnits). */
export function referenceHousehold(units: ReferenceUnit[]): HouseholdUnit[] {
  const ids = new Set(units.map((x) => x.id));
  const sorted = [...units].sort((a, b) => Number(!!b.default) - Number(!!a.default));
  return sorted.map((x) => {
    const sz = REF_SIZES[x.id];
    if (sz && ids.has(sz[0])) return u(x.id, x.forms, x.grams, sz[0], sz[1]);
    const hasVariants = Object.entries(REF_SIZES).some(([k, [b]]) => b === x.id && ids.has(k));
    return u(x.id, x.forms, x.grams, undefined, hasVariants ? REF_BASE_LABEL[x.id] : undefined);
  });
}
