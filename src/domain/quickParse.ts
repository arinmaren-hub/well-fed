// Быстрый ввод «Что ты съел?» (1.25.0): офлайн-разбор русской фразы на части с количеством.
// Без внешних сервисов и без «понимания всего»: только числа, меры, доли упаковки, размеры и разделители.
// Пример: «Полпачки творога Савушкин с ложкой мёда и горстью орехов» →
//   [творога савушкин · 0,5 упаковки] [мёда · 1 ложка] [орехов · 1 горсть].
// Что не разобрано — остаётся в названии части и ищется как есть; записывается только после подтверждения.
import { norm } from './search';

export type QuickUnit = 'piece' | 'slice' | 'tsp' | 'tbsp' | 'spoon' | 'handful' | 'half_handful' | 'g' | 'ml' | 'pack' | 'glass' | 'cup' | 'sprig' | 'bunch' | 'cube' | 'layer' | 'portion' | 'leaf';
export type QuickSize = 'thin' | 'thick' | 'heaped' | 'big' | 'small' | 'medium' | 'generous';

export interface QuickPart {
  /** Исходный кусок фразы (для показа «не нашла: …») */
  raw: string;
  /** Что искать: слова без количеств и мер */
  query: string;
  count?: number;
  unit?: QuickUnit;
  size?: QuickSize;
  /** Доля упаковки: 0,5 — «полпачки», 1 — «вся упаковка» */
  packShare?: number;
  /** Слова после «без»: «бутерброд без масла» */
  without?: string[];
  /** Магазин или заведение из фразы: «Азбука», «Скуратов» */
  place?: string;
  /** «на молоке», «на воде»: на чём приготовлено */
  base?: string;
}

const NUM: Record<string, number> = {
  ноль: 0, один: 1, одна: 1, одно: 1, одну: 1, одной: 1, одним: 1, одного: 1,
  два: 2, две: 2, двух: 2, двумя: 2, три: 3, трех: 3, тремя: 3, четыре: 4, четырех: 4, пять: 5, пяти: 5, шесть: 6, шести: 6,
  семь: 7, восемь: 8, девять: 9, десять: 10, пара: 2, пару: 2, пары: 2, парой: 2, несколько: 3,
  пол: 0.5, половина: 0.5, половину: 0.5, половинка: 0.5, половинку: 0.5, половинкой: 0.5, полтора: 1.5, полторы: 1.5,
  треть: 1 / 3, четверть: 0.25,
};

// Меры: корень слова → единица. Порядок важен (длинные раньше)
const UNITS: [RegExp, QuickUnit][] = [
  [/^(шт|штук[а-я]*)$/, 'piece'],
  [/^(ломтик|ломт|кусоч|кусок|куска|куском|слайс)[а-я]*$/, 'slice'],
  [/^(чайн|ч)$|^чайн[а-я]*$/, 'tsp'],
  [/^(столов|ст)$|^столов[а-я]*$/, 'tbsp'],
  [/^(ложк|ложеч|ложек|ложка)[а-я]*$/, 'spoon'],
  [/^(горст|горсточ)[а-я]*$/, 'handful'],
  [/^(г|гр|грамм[а-я]*)$/, 'g'],
  [/^(мл|миллилитр[а-я]*)$/, 'ml'],
  [/^(упаковк|упаковку|упак|уп|пачк|пачку|банк|баночк|коробк|пакет|бутылк)[а-я]*$/, 'pack'],
  [/^(стакан)[а-я]*$/, 'glass'],
  [/^(чашк|чашеч|кружк)[а-я]*$/, 'cup'],
  [/^(веточ|веток)[а-я]*$/, 'sprig'],
  [/^(пуч)[а-я]*$/, 'bunch'],
  [/^(кубик)[а-я]*$/, 'cube'],
  [/^(сло)(й|я|ем|ев|ёв)$/, 'layer'],
  [/^(порци)[а-я]*$/, 'portion'],
  // «лист салата», «два листика» — мера, а не лавровый лист
  [/^(лист|листик|листок|листа|листьев|листья)$/, 'leaf'],
];

const SIZES: [RegExp, QuickSize][] = [
  [/^тонк[а-я]*$/, 'thin'], [/^толст[а-я]*$/, 'thick'], [/^(с горкой|горкой)$/, 'heaped'],
  [/^(больш|крупн)[а-я]*$/, 'big'], [/^(маленьк|небольш|мелк)[а-я]*$/, 'small'], [/^(средн|обычн)[а-я]*$/, 'medium'], [/^щедр[а-я]*$/, 'generous'],
];

/** «Полпачки», «полбанки», «пол-упаковки», «полстакана» → доля и мера одним словом. */
const HALF_WORD = /^пол-?(пачк|упаковк|банк|бутылк|коробк|пакет|стакан|чашк|порци|ложк|горст)[а-я]*$/;
const WHOLE = /^(вс[яюеё]|весь|всю|целиком|целая|целую|целый)$/;
const FILLER = new Set(['я', 'съел', 'съела', 'съели', 'поел', 'поела', 'выпил', 'выпила', 'ел', 'ела', 'пил', 'пила', 'еще', 'ещё', 'немного', 'чуть', 'примерно', 'около', 'где-то', 'штуки', 'штука', 'штук', 'шт', 'на', 'из', 'в', 'л', 'мой', 'моя', 'моё', 'мое', 'мои', 'моих', 'моего', 'моей', 'мою', 'моим', 'моими']);
/** Известные места: в запросе их не ищем, а учитываем как контекст. */
const PLACES: [RegExp, string][] = [
  [/^азбук[а-я]*$/, 'azbuka'], [/^скуратов[а-я]*$/, 'skuratov'],
  [/^(вкусно|точка)$/, 'vkusnoitochka'], [/^караваев[а-я]*$/, 'karavaevy'],
  [/^(м2|m2)$/, 'm2'], [/^(сентименти|sentimenti)$/, 'sentimenti'],
];

/** Разделители частей. «и», «с», «со» делят фразу, если после них есть что искать (см. splitJoiners). */
const HARD_SPLIT = /\s*(?:[,;+]|\bплюс\b|\n)\s*/u;

export function splitParts(text: string): string[] {
  // Запятая между цифрами — дробь («1,5 яблока»), а не разделитель
  return text.replace(/(\d),(\d)/g, '$1·$2').split(HARD_SPLIT).map((s) => s.replace(/·/g, ',').trim()).filter(Boolean);
}

/** Мягкие разделители «и», «с», «со», «а также»: возвращает варианты разбиения куска. */
export function softSplit(chunk: string): string[] {
  return chunk.split(/\s+(?:и|с|со|а также|вместе с)\s+/u).map((s) => s.trim()).filter(Boolean);
}

/** Разобрать один кусок: количество, мера, размер, доля упаковки, «без …», место. */
export function parsePart(raw: string): QuickPart {
  const n = norm(raw.replace(/(\d)[,.](\d)/g, '$1·$2')).replace(/·/g, '.');
  let words = n.split(' ').filter(Boolean);
  const part: QuickPart = { raw: raw.trim(), query: '' };
  // «без масла и сыра» — до конца куска
  const bez = words.indexOf('без');
  if (bez >= 0) { part.without = words.slice(bez + 1).filter((w) => w !== 'и'); words = words.slice(0, bez); }
  const rest: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    // «на пару» — способ приготовления, а не «пара» (2 штуки)
    if (w === 'на' && words[i + 1] === 'пару') { rest.push('пар'); i++; continue; }
    // «овсянка на молоке» — каша, приготовленная на молоке; молоко добавим отдельной строкой
    if (w === 'на' && /^(молок|сливк|вод)/.test(words[i + 1] ?? '')) { part.base = words[i + 1]; i++; continue; }
    const num = /^\d+(\.\d+)?$/.test(w) ? Number(w) : /^\d+(\.\d+)?(г|гр|мл|шт)$/.test(w) ? Number(w.replace(/[^\d.]/g, '')) : NUM[w];
    if (/^\d+(\.\d+)?(г|гр)$/.test(w)) { part.count = Number(w.replace(/[^\d.]/g, '')); part.unit = 'g'; continue; }
    if (/^\d+(\.\d+)?мл$/.test(w)) { part.count = Number(w.replace(/[^\d.]/g, '')); part.unit = 'ml'; continue; }
    if (/^\d+(\.\d+)?шт$/.test(w)) { part.count = Number(w.replace(/[^\d.]/g, '')); part.unit = 'piece'; continue; }
    if (num != null && part.count == null) { part.count = num; continue; }
    if (num != null && part.count != null && num < 1) { part.count += num; continue; } // «два с половиной» — редкость, но не ломаемся
    const hw = HALF_WORD.exec(w);
    if (hw) {
      const u = UNITS.find(([re]) => re.test(hw[1]))?.[1] ?? 'pack';
      if (u === 'pack') part.packShare = 0.5; else { part.count = 0.5; part.unit = u; }
      continue;
    }
    if (WHOLE.test(w)) { part.packShare = 1; continue; }
    const two = i + 1 < words.length ? `${w} ${words[i + 1]}` : '';
    if (two === 'с горкой') { part.size = 'heaped'; i++; continue; }
    const size = SIZES.find(([re]) => re.test(w));
    if (size) { part.size = size[1]; continue; }
    const unit = UNITS.find(([re]) => re.test(w));
    if (unit) {
      // «120 гр упаковка»: вес уже назван, «упаковка» только поясняет — не умножаем 120 упаковок
      if (unit[1] === 'pack' && (part.unit === 'g' || part.unit === 'ml')) continue;
      if (unit[1] === 'pack' && (part.packShare != null || part.count == null)) { part.packShare = part.packShare ?? 1; continue; }
      // «чайная ложка» / «столовая ложка»: уточнение ложки
      if (unit[1] === 'spoon' && (part.unit === 'tsp' || part.unit === 'tbsp')) continue;
      if (unit[1] === 'pack') { part.packShare = part.count; part.count = undefined; continue; }
      part.unit = unit[1];
      continue;
    }
    const place = PLACES.find(([re]) => re.test(w));
    if (place) { part.place = place[1]; continue; }
    if (FILLER.has(w)) continue;
    rest.push(w);
  }
  // «упаковка 120 г», «вся пачка 200 г»: названный вес точнее доли упаковки
  if ((part.unit === 'g' || part.unit === 'ml') && part.count != null && part.packShare === 1) part.packShare = undefined;
  part.query = rest.join(' ');
  return part;
}
