import { productIndex } from './engine';
// Персональные сообщения на главном экране. Генерируются только из реальных данных пользователя.
import { dayBudget } from '../domain/day';
import { freshStock } from '../domain/fridge';
import { expiryState } from '../domain/fridge';
import { MEAL_LABEL } from '../domain/targets';
import { fridgeMap, generateCombos, situationMeal, type Ctx, type Situation } from './engine';

export interface Insight {
  id: string;
  text: string;
  action?: { label: string; situation?: Situation; tab?: 'fridge' | 'shop' | 'plan' };
}

const short = (s: string) => s.split(',')[0].replace(/[«»"]/g, '');

export function todayInsights(ctx: Ctx): Insight[] {
  const out: Insight[] = [];
  const b = dayBudget(ctx.profile, ctx.diary, ctx.today, ctx.hour);
  const meal = situationMeal('surprise', ctx.hour);

  // Холодильник: что съесть в первую очередь
  const soon = ctx.fridge.filter((f) => f.remainingGrams > 0 && expiryState(f, ctx.today) === 'soon');
  if (soon.length)
    out.push({ id: 'soon', text: `${short(soon[0].name)} стоит съесть в ближайшие дни: срок годности подходит к концу.`, action: { label: 'Что собрать из этого', situation: 'fridge' } });

  // «Ничего докупать не нужно» говорим только про недавно купленное или подтверждённое: старые записи
  // не удаляем и не считаем съеденными, просто не утверждаем, что они точно дома.
  const fresh = freshStock(ctx.fridge, ctx.today);
  if (fridgeMap(fresh, ctx.today).size >= 2 && b.remainingSlots.length) {
    const combos = generateCombos({ ...ctx, fridge: fresh }, { situation: meal, meal, fridgeOnly: true, limit: 1 });
    if (combos[0] && combos[0].items.length >= 2) {
      const names = combos[0].items.map((i) => short(productIndex(ctx.products).get(i.productId)?.name ?? '').toLowerCase());
      out.push({ id: 'fridge', text: `В холодильнике есть ${names.join(' и ')}. Из них получится хороший ${MEAL_LABEL[meal].toLowerCase()}. Ничего докупать не нужно.`, action: { label: 'Посмотреть', situation: 'fridge' } });
    }
  }

  if (b.over) {
    out.push({ id: 'over', text: `Сегодня вышло на ${Math.round(b.eaten.kcal - ctx.profile.calorieTarget)} ккал больше плана. Так бывает. Ничего компенсировать не нужно: дальше просто едим как обычно.` });
  }
  // Белок и десерт на главном экране сами не предлагаются: остаток калорий или белка не повод есть.
  // Про белок подсказывает «Что мне поесть?», когда человек сам выбирает еду.

  if (!out.length || out.length < 2) {
    const h = ctx.hour;
    const night = h >= 23 || h < 5;
    const m = night ? 'snack' : situationMeal('surprise', h);
    const hello = night ? 'Доброй ночи' : h < 11 ? 'Доброе утро' : h < 17 ? 'Добрый день' : 'Добрый вечер';
    const text = night ? `${hello}. Если не спится и хочется есть, подберу что-нибудь лёгкое.`
      : m === 'breakfast' ? `${hello}. Есть пара идей для завтрака.`
      : m === 'lunch' ? `${hello}. Что сегодня на обед? У меня есть несколько идей.`
      : m === 'dinner' ? `${hello}. Есть идеи для ужина.`
      : `${hello}. Хочется перекусить? Подберу что-нибудь сытное.`;
    out.push({ id: 'meal', text, action: { label: 'Подобрать', situation: m } });
  }
  return out;
}
