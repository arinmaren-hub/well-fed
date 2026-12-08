// Главный экран: одна адаптивная карточка или нейтральное состояние (сводная спецификация §3).
// Решение детерминированное: зависит от записей, холодильника, часа и локальной истории «Скрыть»/ответов,
// но не от минутного таймера. После еды и в конце дня пищевых подсказок нет.
import { daysWithoutRecords, entriesFor, loggedMeals, unrecordedMeals } from '../domain/day';
import { expiryState } from '../domain/fridge';
import type { HomeState, MealType } from '../domain/types';
import { situationMeal, type Ctx } from './engine';

export type HomeCardKind = 'hungry' | 'back' | 'ask-ate' | 'planned' | 'fridge' | 'soon' | 'unrecorded' | 'repeat' | 'meal' | 'morning';
export interface HomeCard { kind: HomeCardKind; key: string; meal?: MealType }

/** После «Скрыть» та же карточка не возвращается это время. */
export const COOLDOWN_H = 6;
/** Сколько после последней записи считаем, что человек только что поел. */
export const JUST_ATE_MIN = 150;

const toMin = (t?: string) => { const m = /^(\d{1,2}):(\d{2})/.exec(t ?? ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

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
}

/** Не ел до вечера и хочет есть: полноценный приём пищи, а не перекус. Ночью — сытный перекус. */
export const hungryMeal = (h: number): MealType => (h >= 23 || h < 5 ? 'snack' : h < 11 ? 'breakfast' : h < 17 ? 'lunch' : 'dinner');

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
  const night = h >= 23 || h < 5;

  // 1. Человек сам сказал, что ещё не ел: предлагаем нормальную еду, даже если уже сверх плана
  if (home?.notEatenOn === today && !entries.length) {
    const c = pick({ kind: 'hungry', key: `hungry-${today}`, meal: hungryMeal(h) });
    if (c && (i.hasHungryCombo ?? i.hasCombo)) return c;
  }

  // 2. Возвращение после перерыва: без упрёков и без требования что-то навёрстывать
  if (daysWithoutRecords(ctx.diary, today) >= 2) { const c = pick({ kind: 'back', key: `back-${today}` }); if (c) return c; }

  // 3. Только что поел или день закончен: нейтральное состояние, без пищевых подсказок
  const lastMin = entries.reduce<number | null>((m, e) => { const x = toMin(e.time); return x == null ? m : m == null ? x : Math.max(m, x); }, null);
  if (lastMin != null && nowMin >= lastMin && nowMin - lastMin < JUST_ATE_MIN) return null;
  if (logged.has('dinner') && h >= 17) return null;
  if (night) return null;

  // 4. Записей нет, а уже вторая половина дня: спросить, не чаще раза в день
  if (!entries.length && h >= 15 && home?.askedOn !== today) { const c = pick({ kind: 'ask-ate', key: `ask-${today}` }); if (c) return c; }

  // 5. В рационе на этот приём уже есть план: напоминаем его, а не подбираем новое
  if (i.plannedMeals?.includes(slot) && !logged.has(slot)) { const c = pick({ kind: 'planned', key: `planned-${today}-${slot}`, meal: slot }); if (c) return c; }

  // 5б. Подтверждённые продукты дома: конкретный приём пищи без покупок
  if (i.hasFridgeCombo && !logged.has(slot)) { const c = pick({ kind: 'fridge', key: `fridge-${today}-${slot}`, meal: slot }); if (c) return c; }

  // 6. Срок годности подходит к концу
  if (ctx.fridge.some((f) => f.remainingGrams > 0 && expiryState(f, today) === 'soon')) { const c = pick({ kind: 'soon', key: `soon-${today}` }); if (c) return c; }

  // 7. Пропущенная запись: только одна и только если сегодня уже что-то записано
  if (entries.length) {
    const un = unrecordedMeals(ctx.profile, ctx.diary, today, h);
    const m = un[un.length - 1];
    if (m) { const c = pick({ kind: 'unrecorded', key: `unrec-${today}-${m}`, meal: m }); if (c) return c; }
  }

  // 8. «Как вчера»
  if (i.hasRepeat) { const c = pick({ kind: 'repeat', key: `repeat-${today}-${slot}`, meal: slot }); if (c) return c; }

  // 9. Время: утром без записей — спокойная идея, днём — конкретный вариант на текущий приём пищи
  if (!entries.length && h < 11) return pick({ kind: 'morning', key: `morning-${today}`, meal: 'breakfast' });
  if (!logged.has(slot) && i.hasCombo && entries.length) return pick({ kind: 'meal', key: `meal-${today}-${slot}`, meal: slot });
  return null;
}

/** Старые отметки «Скрыть» (раньше вчерашнего дня) больше не нужны. */
export function pruneDismissed(d: Record<string, string> | undefined, today: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(d ?? {})) if (Date.parse(today) - Date.parse(v.slice(0, 10)) < 2 * 86400e3) out[k] = v;
  return out;
}
