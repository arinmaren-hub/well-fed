// Естественные единицы (1.20.0): «1 яблоко», «2 мандарина», «около 7 помидоров черри», «1 котлета из упаковки».
// Вес штуки — справочный и примерный: точное взвешивание свежих овощей и фруктов не требуется.
// Точное число штук показываем, только когда известно содержимое упаковки (из названия «4 шт.» или из каталога).
import type { Product } from './types';

/** Формы слова: 1 / 2–4 / 5+ */
type Forms = [string, string, string];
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
  [/перец сладк/i, { forms: ['перец', 'перца', 'перцев'], acc: 'сладкий перец' }],
  [/морковь мини/i, { forms: ['мини-морковка', 'мини-морковки', 'мини-морковок'], acc: 'несколько мини-морковок', approx: 'several' }],
  [/банан/i, { forms: ['банан', 'банана', 'бананов'], acc: 'банан', edibleShare: 0.64 }],
  [/яблок/i, { forms: ['яблоко', 'яблока', 'яблок'], acc: 'яблоко', edibleShare: 0.9 }],
  [/мандарин/i, { forms: ['мандарин', 'мандарина', 'мандаринов'], acc: 'мандарин', edibleShare: 0.74 }],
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
  const u = produceUnit(p);
  const piece = p.piece?.grams;
  if (!u || !piece || u.approx) return null;
  const n = Math.max(1, Math.ceil(edibleGrams / piece - 0.05));
  const gross = (n * piece) / (u.edibleShare ?? 1);
  return `${n} ${plural(n, u.forms)}, примерно ${Math.round(gross / 50) * 50 || 50} г`;
}

/** Вес покупки (с кожурой и сердцевиной) → съедобная часть. Перевод применяется один раз: введённые съедобные граммы не пересчитываются. */
export function edibleFromGross(p: Product, grossGrams: number): number {
  const s = produceUnit(p)?.edibleShare;
  return s ? Math.round(grossGrams * s) : grossGrams;
}
