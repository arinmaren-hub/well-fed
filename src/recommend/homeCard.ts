import { addDays, dayMinutes, dayStartHour, isLateNight } from '../domain/dates';
// Главный экран: одна адаптивная карточка или нейтральное состояние (сводная спецификация §3).
// Решение детерминированное: зависит от записей, холодильника, часа и локальной истории «Скрыть»/ответов,
// но не от минутного таймера. После еды и в конце дня пищевых подсказок нет.
// Записи человека принимаются как есть: по времени суток, частоте еды или малому числу калорий
// приложение не делает вывод, что что-то не записано, и не спрашивает об этом (1.17.2).
import { entriesFor, loggedMeals } from '../domain/day';
import { verifiedSoon } from '../domain/fridge';
import type { HomeState, MealType } from '../domain/types';
import { situationMeal, type Ctx } from './engine';

export type HomeCardKind = 'hungry' | 'planned' | 'fridge' | 'soon' | 'repeat' | 'cart' | 'meal';
export interface HomeCard { kind: HomeCardKind; key: string; meal?: MealType }

/** После «Скрыть» та же карточка не возвращается это время. */
export const COOLDOWN_H = 6;
/** Сколько после последней записи считаем, что человек только что поел. */
export const JUST_ATE_MIN = 150;

const toMin = dayMinutes;

export interface HomeInput {
  ctx: Ctx;
  home: HomeState | undefined;
  /** Текущее время, минуты от полуночи */
  nowMin: number;
  /** Сейчас, ISO: для периодов тишины */
  nowISO: string;
  hasFridgeCombo: boolean;
  hasRepeat: boolean;
  hasCombo: boolean;
  /** Есть ли полноценный вариант для голодного (по умолчанию как hasCombo) */
  hasHungryCombo?: boolean;
  /** Приёмы пищи, запланированные в рационе на сегодня (не «вне дома») */
  plannedMeals?: MealType[];
  /** В корзине магазина уже есть выбранные продукты (2+) */
  hasCart?: boolean;
}

/** Не ел до вечера и хочет есть: полноценный приём пищи, а не перекус. Ночью — сытный перекус. */
export const hungryMeal = (h: number): MealType => (h >= 23 || h < 5 || isLateNight(h) ? 'snack' : h < 11 ? 'breakfast' : h < 17 ? 'lunch' : 'dinner');

export function homeCard(i: HomeInput): HomeCard | null {
  const { ctx, home, nowMin, nowISO } = i;
  const today = ctx.today;
  const h = ctx.hour;
  const entries = entriesFor(ctx.diary, today).filter((e) => e.source !== 'skip');
  const logged = loggedMeals(ctx.diary, today);
  const cool = (key: string) => {
    const t = home?.dismissed?.[key];
    return !!t && Date.parse(nowISO) - Date.parse(t) < COOLDOWN_H * 3600e3;
  };
  const pick = (c: HomeCard) => (cool(c.key) ? null : c);
  const slot = situationMeal('surprise', h) as MealType;
  const night = h >= 23 || h < 5 || isLateNight(h);

  // 1. Человек сам сказал, что ещё не ел (отметка из прежних версий): предлагаем нормальную еду, даже если уже сверх плана
  if (home?.notEatenOn === today && !entries.length) {
    const c = pick({ kind: 'hungry', key: `hungry-${today}`, meal: hungryMeal(h) });
    if (c && (i.hasHungryCombo ?? i.hasCombo)) return c;
  }

  // 2. После перерыва отдельной карточки нет: сразу обычная идея еды (обзор для занятого пользователя)

  // 3. Только что поел или день закончен: нейтральное состояние, без пищевых подсказок
  // Аудит 03: считаем по прошедшему времени, а не по суткам приложения. Еда в 4:30 относится к вчерашним суткам
  // (сутки с 5:00), но в 5:38 человек поел час назад — карточку «пора есть» не показываем.
  const yesterday = addDays(today, -1);
  const lastMin = ctx.diary.filter((e) => e.source !== 'skip' && (e.date === today || e.date === yesterday))
    .reduce<number | null>((m, e) => { const x0 = toMin(e.time); if (x0 == null) return m; const x = e.date === today ? x0 : x0 - 1440; return m == null ? x : Math.max(m, x); }, null);
  const now = nowMin < dayStartHour() * 60 ? nowMin + 1440 : nowMin;
  if (lastMin != null && now >= lastMin && now - lastMin < JUST_ATE_MIN) return null;
  if (logged.has('dinner') && h >= 17) return null;
  if (night) return null;

  // 5. В рационе на этот приём уже есть план: напоминаем его, а не подбираем новое
  if (i.plannedMeals?.includes(slot) && !logged.has(slot)) { const c = pick({ kind: 'planned', key: `planned-${today}-${slot}`, meal: slot }); if (c) return c; }

  // 5б. Подтверждённые продукты дома: конкретный приём пищи без покупок
  if (i.hasFridgeCombo && !logged.has(slot)) { const c = pick({ kind: 'fridge', key: `fridge-${today}-${slot}`, meal: slot }); if (c) return c; }

  // 6. Срок годности подходит к концу
  if (ctx.fridge.some((f) => verifiedSoon(f, today))) { const c = pick({ kind: 'soon', key: `soon-${today}` }); if (c) return c; }

  // 8. «Как вчера»
  if (i.hasRepeat) { const c = pick({ kind: 'repeat', key: `repeat-${today}-${slot}`, meal: slot }); if (c) return c; }

  // 8б. В корзине уже выбраны продукты: собрать из них трапезу
  if (i.hasCart && !logged.has(slot)) { const c = pick({ kind: 'cart', key: `cart-${today}-${slot}`, meal: slot }); if (c) return c; }

  // 9. Один конкретный вариант на текущий приём пищи. Есть ли записи сегодня, не важно: пропуски ничего не значат.
  // Перекус «по расписанию» на главной не предлагаем (без навязывания): только основной приём пищи
  if (!logged.has(slot) && i.hasCombo && slot !== 'snack') return pick({ kind: 'meal', key: `meal-${today}-${slot}`, meal: slot });
  return null;
}

/** Старые отметки «Скрыть» (раньше вчерашнего дня) больше не нужны. */
export function pruneDismissed(d: Record<string, string> | undefined, today: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(d ?? {})) if (Date.parse(today) - Date.parse(v.slice(0, 10)) < 2 * 86400e3) out[k] = v;
  return out;
}
