// Общая политика намерений: что вообще можно предлагать в данном контексте (до ранжирования).
// Явное намерение важнее привычек и времени суток. Остаток калорий сам по себе не повод что-то добавлять.
import type { Role } from '../domain/types';
import type { Situation } from './engine';

export type Intent =
  | 'browse' | 'log_consumed' | 'purchase' | 'beverage_only' | 'snack' | 'dessert' | 'meal'
  | 'complement' | 'replace_item' | 'plan_day' | 'plan_future' | 'use_inventory' | 'choose_unspecified';

/** В этих контекстах никаких автоматических дополнений: десертов, выпечки, сиропов, комбо, гарниров, увеличения порции. */
const NO_UPSELL: Intent[] = ['browse', 'log_consumed', 'purchase', 'beverage_only'];

export const mayUpsell = (intent: Intent) => !NO_UPSELL.includes(intent);

/** Сладкое и снеки предлагаются только по явной просьбе. */
export const sweetsAllowed = (intent: Intent) => intent === 'dessert';

const SWEET_ROLES: Role[] = ['dessert', 'treat'];

/** Сладкое по названию, даже если роль у товара другая (протеиновый торт, печенье, батончик). */
export const SWEET_NAME = /десерт|торт|пирожн|чизкейк|тирамису|эклер|профитрол|макарон[сc]|мусс(?![а-яё])|панна-?котт|шоколад|конфет|мармелад|зефир|пастил|морожен|пломбир|вафл|печенье|кекс|маффин|пончик|донат|штрудель|медовик|наполеон|брауни|батончик|чипс|сгущ/i;


/** Убирает из шаблонов то, что не подходит под намерение (например, десерт к перекусу без запроса). */
export function gateTemplates(templates: Role[][], intent: Intent): Role[][] {
  if (intent === 'beverage_only') return templates.filter((t) => t.every((r) => r === 'drink'));
  if (sweetsAllowed(intent)) return templates;
  const out = templates.filter((t) => !t.some((r) => SWEET_ROLES.includes(r)));
  return out.length ? out : templates.filter((t) => !t.includes('treat'));
}

/** Намерение по выбранной ситуации в «Что мне поесть?». */
export function situationIntent(s: Situation): Intent {
  if (s === 'sweet') return 'dessert';
  if (s === 'snack') return 'snack';
  if (s === 'fridge') return 'use_inventory';
  if (s === 'surprise') return 'choose_unspecified';
  return 'meal';
}
