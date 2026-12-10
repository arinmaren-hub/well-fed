// Естественные единицы (1.20.0): «1 яблоко», «2 мандарина», «около 7 помидоров черри», «1 котлета из упаковки».
// Вес штуки — справочный и примерный: точное взвешивание свежих овощей и фруктов не требуется.
// Точное число штук показываем, только когда известно содержимое упаковки (из названия «4 шт.» или из каталога).
import type { Product } from './types';

/** Формы слова: 1 / 2–4 / 5+ */
export type Forms = [string, string, string];
export const plural = (n: number, f: Forms) => {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return f[0];
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return f[1];
  return f[2];
};

/** Свежие овощи, фрукты и ягоды без масла и соуса: только для них учёт «штуками, без взвешивания». */
export interface ProduceUnit {
  forms: Forms;
  /** Винительный падеж для «можно взять …» (одна штука) */
  acc: string;
  /** Горсть/несколько — когда штуки считать неудобно (черри, ягоды) */
  approx?: 'handful' | 'several';
  /** Съедобная часть от веса покупки (кожура, сердцевина): справочная оценка USDA (refuse), только для перевода веса покупки */
  edibleShare?: number;
}

// Порядок важен: «мини-огурцы» раньше «огурцов», «черри» раньше «помидоров»
const PRODUCE: [RegExp, ProduceUnit][] = [
  [/огурц[а-яё]* мини|мини-огурц|огурчик/i, { forms: ['мини-огурец', 'мини-огурца', 'мини-огурцов'], acc: 'мини-огурец' }],
  [/огурц|огурец/i, { forms: ['огурец', 'огурца', 'огурцов'], acc: 'огурец' }],
  [/черри/i, { forms: ['помидор черри', 'помидора черри', 'помидоров черри'], acc: 'несколько помидоров черри', approx: 'several' }],
  [/помидор|томат/i, { forms: ['помидор', 'помидора', 'помидоров'], acc: 'помидор' }],
  [/перец (мини )?сладк/i, { forms: ['перец', 'перца', 'перцев'], acc: 'сладкий перец' }],
  [/морковь мини/i, { forms: ['мини-морковка', 'мини-морковки', 'мини-морковок'], acc: 'несколько мини-морковок', approx: 'several' }],
  [/банан/i, { forms: ['банан', 'банана', 'бананов'], acc: 'банан', edibleShare: 0.64 }],
  [/яблок/i, { forms: ['яблоко', 'яблока', 'яблок'], acc: 'яблоко', edibleShare: 0.9 }],
  [/мандарин/i, { forms: ['мандарин', 'мандарина', 'мандаринов'], acc: 'мандарин', edibleShare: 0.74 }],
  [/апельсин/i, { forms: ['апельсин', 'апельсина', 'апельсинов'], acc: 'апельсин', edibleShare: 0.73 }],
  [/киви/i, { forms: ['киви', 'киви', 'киви'], acc: 'киви', edibleShare: 0.86 }],
  [/груш/i, { forms: ['груша', 'груши', 'груш'], acc: 'грушу', edibleShare: 0.9 }],
  [/голубик|черник/i, { forms: ['горсть голубики', 'горсти голубики', 'горстей голубики'], acc: 'горсть голубики', approx: 'handful' }],
  [/клубник/i, { forms: ['ягода клубники', 'ягоды клубники', 'ягод клубники'], acc: 'несколько ягод клубники', approx: 'several' }],
  [/малин/i, { forms: ['горсть малины', 'горсти малины', 'горстей малины'], acc: 'горсть малины', approx: 'handful' }],
];

/** Простые свежие овощи и фрукты: роль fruit/veg, без масла, соуса, сыра, жарки. */
export function isPlainProduce(p: Product): boolean {
  if (p.role !== 'fruit' && p.role !== 'veg') return false;
  if (/масл|соус|заправк|сыр|сливк|жарен|гриль|запеч|маринов|по-корейски|салат|рагу|пюре|сушен|вялен|цукат|чипс/i.test(p.name)) return false;
  return PRODUCE.some(([re]) => re.test(p.name));
}

export function produceUnit(p: Product): ProduceUnit | null {
  if (!isPlainProduce(p)) return null;
  return PRODUCE.find(([re]) => re.test(p.name))?.[1] ?? null;
}

// Готовые блюда штуками — только если число штук в упаковке известно
const DISH_NOUNS: [RegExp, Forms][] = [
  [/котлет/i, ['котлета', 'котлеты', 'котлет']], [/тефтел/i, ['тефтеля', 'тефтели', 'тефтелей']], [/фрикадел/i, ['фрикаделька', 'фрикадельки', 'фрикаделек']],
  [/биточ/i, ['биточек', 'биточка', 'биточков']], [/сырник/i, ['сырник', 'сырника', 'сырников']], [/блинчик|блин/i, ['блинчик', 'блинчика', 'блинчиков']],
  [/пирож(о|к)/i, ['пирожок', 'пирожка', 'пирожков']], [/яйц/i, ['яйцо', 'яйца', 'яиц']], [/оладь/i, ['оладья', 'оладьи', 'оладий']], [/ролл/i, ['кусочек', 'кусочка', 'кусочков']],
];

/** Сколько штук в упаковке, если это известно (из названия «2 шт.», «(4 шт. по 75 г)» или из веса порции на карточке). */
export function knownPieces(p: Product): { count: number; grams: number } | null {
  const m = p.name.match(/(\d+)\s*шт/);
  if (m && Number(m[1]) > 1) return { count: Number(m[1]), grams: p.packageWeight / Number(m[1]) };
  if (p.serving && p.serving < p.packageWeight) { const c = Math.round(p.packageWeight / p.serving); if (c > 1 && Math.abs(c * p.serving - p.packageWeight) <= 2) return { count: c, grams: p.serving }; }
  return null;
}

const approxG = (g: number) => `≈${g >= 100 ? Math.round(g / 10) * 10 : Math.round(g / 5) * 5} г`;

/**
 * Естественная подпись порции или null, если для продукта нет естественной единицы.
 * Свежие овощи и фрукты: «1 яблоко», «2 мандарина», «около 7 помидоров черри», «горсть голубики» и примерный вес.
 * Блюда с известным числом штук: «1 котлета из упаковки».
 */
export function naturalPortion(p: Product, grams: number): string | null {
  // 1.21.0: все свежие овощи, фрукты, ягоды и зелень — одной логикой (штуки, половинки, горсти, порции)
  const pm = produceModel(p);
  if (pm) {
    const a = produceAmount(p, grams, pm);
    if (a) return `${pm.kind === 'piece' && produceUnit(p)?.approx === 'several' && !/^половина/.test(a) ? 'около ' : ''}${a}, ${approxG(grams)}`;
  }
  const u = produceUnit(p);
  const piece = p.piece?.grams;
  if (u && piece) {
    const n = grams / piece;
    if (u.approx === 'several') { const k = Math.max(2, Math.round(n)); return `около ${k} ${plural(k, u.forms)}, ${approxG(grams)}`; }
    const k = Math.round(n * 2) / 2;
    if (k >= 0.5 && Math.abs(k * piece - grams) <= piece * 0.15) {
      if (k === 0.5) return `половина: ${u.forms[0]}, ${approxG(grams)}`;
      const whole = Number.isInteger(k) ? k : null;
      if (whole) return `${whole} ${plural(whole, u.forms)}, ${approxG(grams)}`;
    }
  }
  if (u && u.approx === 'handful') { const k = Math.max(1, Math.round(grams / 50)); return `${k} ${plural(k, u.forms)}, ${approxG(grams)}`; }
  const kp = knownPieces(p);
  if (kp && !p.venue) {
    const noun = DISH_NOUNS.find(([re]) => re.test(p.name))?.[1];
    const k = grams / kp.grams;
    const r = Math.round(k);
    if (noun && r >= 1 && r < kp.count && Math.abs(r - k) < 0.1) return `${r} ${plural(r, noun)} из упаковки, ${Math.round(grams)} г`;
  }
  return null;
}

/** Покупка свежих фруктов и овощей: «3 яблока, примерно 600 г» (вес покупки, с кожурой). */
export function naturalPurchase(p: Product, edibleGrams: number): string | null {
  const m = produceModel(p);
  const u = produceUnit(p);
  // Настоящая упаковка (ягоды 300 г, яблоки 4 шт.) — считаем упаковками, как в магазине
  if (!m) return null;
  if (m.kind === 'piece' && m.unitGrams >= 40) {
    const n = Math.max(1, Math.ceil(edibleGrams / m.unitGrams - 0.05));
    const gross = (n * m.unitGrams) / (u?.edibleShare ?? 1);
    return `${n} ${plural(n, m.forms)}, примерно ${Math.round(gross / 50) * 50 || 50} г`;
  }
  // Настоящая упаковка (ягоды 300 г, нарезанный арбуз) — считаем упаковками, как в магазине
  if (!m.loose) return null;
  // Мелкое россыпью (черри, мини-огурцы, ягоды на развес): примерный вес покупки
  const gross = Math.max(100, Math.round(edibleGrams / (u?.edibleShare ?? 1) / 50) * 50);
  return `примерно ${gross} г`;
}

/** Вес покупки (с кожурой и сердцевиной) → съедобная часть. Перевод применяется один раз: введённые съедобные граммы не пересчитываются. */
export function edibleFromGross(p: Product, grossGrams: number): number {
  const s = produceUnit(p)?.edibleShare;
  return s ? Math.round(grossGrams * s) : grossGrams;
}

// ---------- 1.21.0: простой учёт свежих овощей, фруктов, ягод и зелени во всех экранах ----------

/**
 * Как удобнее считать свежий продукт:
 * - piece — штуками (яблоко, банан, мандарин, огурец, помидор, перец), в том числе половинками;
 * - handful — горстями при еде (ягоды, виноград), упаковкой или весом при покупке;
 * - portion — порциями от упаковки (нарезанный арбуз, салатные листья, зелень).
 */
export type ProduceKind = 'piece' | 'handful' | 'portion';

export interface ProduceModel {
  kind: ProduceKind;
  /** Формы слова для единицы при еде */
  forms: Forms;
  /** Съедобные граммы на единицу (штука, горсть или порция) — справочная оценка */
  unitGrams: number;
  /** Россыпью, без настоящей упаковки (общие продукты и весовой товар): покупка штуками, а не «упаковками» */
  loose: boolean;
  /** Сколько штук в настоящей упаковке, если это известно («Яблоки Гала, 4 шт.») */
  packPieces?: number;
  /** Шаг при записи съеденного, в единицах */
  step: number;
}

const FRESH_CATS = new Set(['Фрукты и ягоды', 'Овощи', 'Зелень']);
// Приготовленное, с маслом, соусом, сыром и т. п. — это уже блюдо: считаем упаковкой и порцией, как раньше
const PROCESSED = /масл|соус|заправк|сыр(?!ая|ой|ые|ых)|сливк|жарен|гриль|запеч|маринов|по-корейски|салат(?!ный микс|ные листья)|рагу|пюре|суш[её]н|вялен|цукат|чипс|на пару|туш[её]н|бланшир|фарширов|кревет|с косточк|консерв|квашен|солён|солен/i;
const COOKED_BRAND = /уже готово|бренд-шеф|считаем калории/i;
const HANDFUL = /голубик|черник|малин|ежевик|смородин|виноград|брусник|клюкв|крыжовник/i;
const GREENS = /зелень|укроп|петрушк|кинз|базилик|шпинат|рукол|салатный микс|листья салата|айсберг|романо|микрозелен/i;

/** Простые свежие овощи, фрукты, ягоды и зелень. Классификация по роли, категории и обработке, а не по списку названий. */
export function isFreshProduce(p: Product): boolean {
  if (p.venue || p.unit === 'ml') return false;
  if (p.role !== 'fruit' && p.role !== 'veg' && !FRESH_CATS.has(p.category)) return false;
  if (!FRESH_CATS.has(p.category) && p.store !== 'generic') return false;
  // Общий справочник: свежим считаем только то, что считают штуками (у зелени и прочего — свои меры)
  if (p.refUnits) return false;
  if (PROCESSED.test(p.name)) return false;
  if (p.role === 'veg' && COOKED_BRAND.test(p.name)) return false;
  return true;
}

/** Модель счёта для свежего продукта или null, если продукт не из этой группы. */
export function produceModel(p: Product): ProduceModel | null {
  if (!isFreshProduce(p)) return null;
  const loose = p.store === 'generic' || p.store === 'reference' || p.weightBasis === 'variable';
  // Смеси и миксы («манго, киви, клубника…») считаем порциями: штуки одного фрукта к ним не подходят
  const mixed = /смес|микс|\bи\s|палочки/i.test(p.name);
  const u = mixed ? undefined : PRODUCE.find(([re]) => re.test(p.name))?.[1];
  const kp = knownPieces(p);
  const piece = p.piece?.grams ?? kp?.grams;
  if (!mixed && (HANDFUL.test(p.name) || u?.approx === 'handful')) {
    const forms: Forms = u?.forms ?? ['горсть', 'горсти', 'горстей'];
    return { kind: 'handful', forms, unitGrams: 50, loose, step: 1 };
  }
  if (piece && !GREENS.test(p.name)) {
    const forms: Forms = u?.forms ?? p.piece?.forms ?? ['шт.', 'шт.', 'шт.'];
    // Черри и мини-морковь — мелкие: шаг в одну штуку; крупные — половинками
    const step = piece < 40 ? 1 : 0.5;
    return { kind: 'piece', forms, unitGrams: piece, loose, packPieces: kp?.count ?? (loose ? undefined : Math.round(p.packageWeight / piece) || undefined), step };
  }
  if (u?.approx === 'several') return { kind: 'piece', forms: u.forms, unitGrams: 15, loose, packPieces: loose ? undefined : Math.round(p.packageWeight / 15), step: 1 };
  // Без веса штуки (нарезанный арбуз, салатные листья, зелень): порция = четверть упаковки, но не больше 150 г
  // Маленькая упаковка для перекуса (морковные палочки 80 г) — одна порция целиком; листья салата легче, остальное от 50 г
  const greens = GREENS.test(p.name);
  const unit = !greens && p.packageWeight <= 90 ? p.packageWeight : Math.min(150, Math.max(greens ? 20 : 50, Math.round(p.packageWeight / 4)));
  return { kind: 'portion', forms: ['порция', 'порции', 'порций'], unitGrams: unit, loose, step: 1 };
}

/** «2,5» вместо 2.5; целые без дробной части. */
export const fmtCount = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10).replace('.', ','));

/** Количество свежего продукта словами: «2,5 яблока», «половина яблока», «2 горсти голубики», «около 7 помидоров черри», «1 порция». */
export function produceAmount(p: Product, grams: number, m = produceModel(p)): string | null {
  if (!m || grams <= 0) return null;
  const n = grams / m.unitGrams;
  const k = Math.max(m.step, Math.round(n / m.step) * m.step);
  if (m.kind === 'piece') {
    if (k === 0.5) return `половина: ${m.forms[0]}`;
    // Дробное число штук — родительный падеж единственного числа: «1,5 яблока», «2,5 мандарина»
    return Number.isInteger(k) ? `${k} ${plural(k, m.forms)}` : `${fmtCount(k)} ${m.forms[1]}`;
  }
  if (m.kind === 'handful') { const h = Math.max(1, Math.round(n)); return `${h} ${plural(h, m.forms)}`; }
  const share = grams / p.packageWeight;
  if (!m.loose && Math.abs(share - 1) < 0.05) return 'упаковка';
  if (!m.loose && Math.abs(share - 0.5) < 0.05) return 'половина упаковки';
  const r = Math.max(1, Math.round(n));
  return `${r} ${plural(r, m.forms)}`;
}
