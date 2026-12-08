import type { Product } from './types';

/** Список аллергенов, которые можно выбрать в настройках. */
export const ALLERGENS = [
  'глютен', 'молоко', 'яйцо', 'рыба', 'ракообразные', 'моллюски', 'орехи', 'арахис', 'соя', 'кунжут', 'горчица', 'сельдерей',
];

const KEYWORDS: Record<string, RegExp> = {
  молоко: /молоч|молок|сыр|сметан|сливочн|творог|творож|йогурт|кефир|сливк|латте|панна|чизкейк|тирамису|моцарелл|фета|сырник|пюре|кисломолоч/i,
  рыба: /рыб|тун[ец]|лосос|сёмг|семг|треск|трески|судак|сельд|печень трески/i,
  ракообразные: /кревет|краб/i,
  моллюски: /кальмар|мидии|осьмин|моллюск/i,
  орехи: /орех|миндал|кешью|фундук|пекан|грецк/i,
  арахис: /арахис/i,
  глютен: /хлеб|сэндвич|лазань|паст|лингвини|лапш|пельмен|блинч|бородин|спельт|полба|сырник|каша овсян|гурьевск|тирамису|чизкейк|батончик/i,
  яйцо: /яйц|омлет|фритатт|майонез|айоли/i,
  кунжут: /кунжут/i,
  соя: /соев|тофу/i,
};

const normalize = (s: string) =>
  s.toLowerCase()
    .replace('молоко коровье', 'молоко')
    .replace('овечье молоко', 'молоко')
    .replace('яйцо куриное', 'яйцо')
    .replace('яйцо перепелиное', 'яйцо')
    .replace('орехи в ассортименте', 'орехи')
    .trim();

/** Заявленные аллергены (с карточки) и предполагаемые (по названию/категории). */
export function productAllergens(p: Product): { declared: Set<string>; inferred: Set<string> } {
  const declared = new Set(p.allergens.map(normalize));
  const inferred = new Set<string>();
  const text = `${p.name} ${p.category}`;
  for (const [a, re] of Object.entries(KEYWORDS)) if (!declared.has(a) && re.test(text)) inferred.add(a);
  if (p.category === 'Молочные продукты' || p.category === 'Сыры') inferred.add('молоко');
  return { declared, inferred };
}

export type AllergyVerdict = 'safe-unknown' | 'contains' | 'likely' | 'none';

/**
 * Проверка продукта на аллергены пользователя.
 * - contains — аллерген заявлен: продукт исключается;
 * - likely — аллерген вероятен по названию: продукт исключается;
 * - safe-unknown — аллерген не заявлен, но полный состав не подтверждён: показываем с предупреждением;
 * - none — у пользователя нет аллергий.
 */
export function allergyVerdict(p: Product, userAllergies: string[]): { verdict: AllergyVerdict; hits: string[] } {
  if (!userAllergies.length) return { verdict: 'none', hits: [] };
  const { declared, inferred } = productAllergens(p);
  const ua = userAllergies.map(normalize);
  const hitsD = ua.filter((a) => declared.has(a));
  if (hitsD.length) return { verdict: 'contains', hits: hitsD };
  const hitsI = ua.filter((a) => inferred.has(a));
  if (hitsI.length) return { verdict: 'likely', hits: hitsI };
  if (!p.allergensKnown) return { verdict: 'safe-unknown', hits: [] };
  return { verdict: 'none', hits: [] };
}
