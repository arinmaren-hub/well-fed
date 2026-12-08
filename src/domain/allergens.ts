import type { Product } from './types';

/** Список аллергенов, которые можно выбрать в настройках. */
export const ALLERGENS = [
  'глютен', 'молоко', 'яйцо', 'рыба', 'ракообразные', 'моллюски', 'орехи', 'арахис', 'соя', 'кунжут', 'горчица', 'сельдерей',
];

const KEYWORDS: Record<string, RegExp> = {
  молоко: /молоч|молок|сыр|сметан|сливочн|творог|творож|йогурт|кефир|сливк|латте|капучино|флэт|флет|раф\b|какао|пломбир|морожен|сгущ|ряженк|панна|чизкейк|тирамису|моцарелл|рикотт|маскарпоне|фета|сырник|пюре|кисломолоч|велюте|альфредо|карбонар/i,
  рыба: /рыб|тун[ец]|лосос|сёмг|семг|форел|треск|трески|судак|сельд|сибас|дорад|угор|унадзю|скумбри|минта|горбуш|икр|эсколар/i,
  ракообразные: /кревет|краб|лангуст|рак[иа]\b/i,
  моллюски: /кальмар|мидии|осьмин|каракатиц|гребеш|моллюск|морепродукт/i,
  орехи: /орех|миндал|кешью|фундук|пекан|грецк|фисташ|пралине|нутелл|макадами|бразильск|кедров|марципан|нуга/i,
  арахис: /арахис/i,
  глютен: /хлеб|сэндвич|бургер|булк|бейгл|круассан|брецель|брускетт|лепёшк|лепешк|тортиль|кесадиль|ролл|лазань|паст[аы]|спагетти|фарфалле|фузилли|пенне|лингвини|лапш|пельмен|вареник|блин|оладь|панкейк|пицц|пирож|печенье|торт|кекс|маффин|наггетс|панир|бородин|спельт|полба|перловк|кус-?кус|булгур|манн|сырник|запеканк|каша овсян|овсянк|гурьевск|тирамису|чизкейк|батончик/i,
  яйцо: /яйц|яичн|омлет|фритатт|фриттат|скрембл|пашот|майонез|айоли|оливье|запеканк|сырник|блин|оладь|панкейк|тирамису|меренг|безе|эклер|профитрол|карбонар|бенедикт|шакшук|цезарь|вафл|бисквит|кекс|маффин|торт|пирожн/i,
  кунжут: /кунжут|тахини|тахин|хумус|халв|урбеч/i,
  соя: /соев|тофу|эдамам|терияки/i,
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
