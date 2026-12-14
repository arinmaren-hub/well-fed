import { dayHour, isLateNight } from './dates';
import { mealAt } from './mealTiming';
import type { Activity, MealType, Profile } from './types';

const ACTIVITY_FACTOR: Record<Activity, number> = { low: 1.2, moderate: 1.375, high: 1.55, very_high: 1.725 };
export const ACTIVITY_LABEL: Record<Activity, string> = {
  low: 'Мало двигаюсь',
  moderate: 'Умеренно',
  high: 'Много хожу',
  very_high: 'Очень активно',
};
/**
 * 1.46: пояснения к уровням активности. Уровни соответствуют категориям NASEM 2023
 * (inactive / low active / active / very active, PAL 1,0–1,53 / 1,53–1,68 / 1,68–1,85 / 1,85–2,5).
 * Описания словами приблизительные: человеку проще узнать себя по образу жизни, чем по коэффициенту.
 */
export const ACTIVITY_HINT: Record<Activity, string> = {
  low: 'Сидячая работа, по дому и по делам хожу немного, специально почти не двигаюсь.',
  moderate: 'Сидячая работа, но каждый день примерно 30–60 минут хожу пешком или двигаюсь в спокойном темпе.',
  high: 'Больше часа в день на ногах или пешком, либо работа в движении, либо регулярные тренировки.',
  very_high: 'Физический труд или ежедневные интенсивные тренировки (или 2+ часа активного движения в день).',
};

/** Версия формулы целей: 1 — до 1.46 (Миффлин × коэффициент), 2 — NASEM 2023 и новые нормы белка и клетчатки. */
export type TargetsFormula = 1 | 2;
export const TARGETS_FORMULA: TargetsFormula = 2;
/** Профиль без поля — цели настроены до 1.46 (или вручную) и остаются как есть. */
export const formulaOf = (p: Pick<Profile, 'targetsFormula'>): TargetsFormula => (p.targetsFormula === 2 ? 2 : 1);

/** Основной обмен по формуле Миффлина — Сан Жеора. В v2 нужен только для нижнего порога калорий. */
export function bmr(p: Pick<Profile, 'sex' | 'age' | 'heightCm' | 'currentWeight'>): number {
  const base = 10 * p.currentWeight + 6.25 * p.heightCm - 5 * p.age;
  return p.sex === 'male' ? base + 5 : base - 161;
}

/**
 * Уравнения расхода энергии NASEM 2023 для взрослых 19+ (Dietary Reference Intakes for Energy, табл. S-3 / 5-16;
 * сверено с Health Canada, «Equations to estimate energy requirement»). [константа, возраст, рост см, вес кг].
 */
export const NASEM_EER: Record<Profile['sex'], Record<Activity, [number, number, number, number]>> = {
  male: {
    low: [753.07, -10.83, 6.50, 14.10],
    moderate: [581.47, -10.83, 8.30, 14.94],
    high: [1004.82, -10.83, 6.52, 15.91],
    very_high: [-517.88, -10.83, 15.61, 19.11],
  },
  female: {
    low: [584.90, -7.01, 5.72, 11.71],
    moderate: [575.77, -7.01, 6.60, 12.14],
    high: [710.25, -7.01, 6.54, 12.34],
    very_high: [511.83, -7.01, 9.07, 12.56],
  },
};
/** Стандартная ошибка оценки NASEM: мужчины 339 ккал, женщины 246 ккал. */
export const EER_SEE: Record<Profile['sex'], number> = { male: 339, female: 246 };

export function eer(p: Pick<Profile, 'sex' | 'age' | 'heightCm' | 'currentWeight' | 'activity'>): number {
  const [c, a, h, w] = NASEM_EER[p.sex][p.activity] ?? NASEM_EER[p.sex].moderate;
  return c + a * p.age + h * p.heightCm + w * p.currentWeight;
}

/**
 * Оценка суточного расхода — только по формуле. 1.46 (решение Арины): данные трекера не усредняются с формулой
 * автоматически, их показываем отдельно.
 */
export function estimateTdee(p: Pick<Profile, 'sex' | 'age' | 'heightCm' | 'currentWeight' | 'activity'>): number {
  return eer(p);
}

export const bmiOf = (weight: number, heightCm: number) => weight / ((heightCm / 100) ** 2);

/**
 * Расчётный вес для белка и жиров. При ИМТ ≤ 25 — текущий вес; выше — вес при ИМТ 25 плюс 40 % избытка.
 * Это клиническое соглашение, а не стандарт с прямыми исследованиями исходов. Модельная проверка (docs/TARGETS-V2.md):
 * при такой поправке белок на кг оценочной безжировой массы при ИМТ 25–50 остаётся в пределах ≈ ±7 % от нормального веса;
 * по фактическому весу он завышен до +50 %, по весу при ИМТ 25 занижен до −25 %.
 */
export function referenceWeight(p: Pick<Profile, 'heightCm' | 'currentWeight'>): number {
  const w25 = 25 * (p.heightCm / 100) ** 2;
  return p.currentWeight <= w25 ? p.currentWeight : w25 + 0.4 * (p.currentWeight - w25);
}

/** Почему расчёт не предлагает цели (или цель снижения веса). Тексты для экрана. */
export type TargetsBlock = 'age' | 'special';
export type LoseBlock = 'underweight' | 'goalUnderweight' | 'olderNormal' | 'olderObese' | 'age75' | 'noRoom';

export const BLOCK_TEXT: Record<TargetsBlock, string> = {
  age: 'Расчёт Well Fed рассчитан на взрослых от 19 лет. Цифры сам не подставляю: впиши те, что назвал врач или диетолог.',
  special: 'Отмечено, что нужно особое питание. Цифры сам не подставляю: впиши те, что назвал врач или диетолог.',
};
export const LOSE_BLOCK_TEXT: Record<LoseBlock, string> = {
  underweight: 'При таком весе снижать его не стоит, поэтому рассчитано поддержание.',
  goalUnderweight: 'Целевой вес ниже здорового диапазона (ИМТ меньше 18,5), поэтому цель снижения не рассчитываю, только поддержание.',
  olderNormal: 'После 65 лет при обычном весе снижать вес обычно не нужно, поэтому рассчитано поддержание. Если снижение советовал врач, впиши его цифры.',
  olderObese: 'После 65 лет снижать вес лучше вместе с врачом: так проще сохранить мышцы. Рассчитано поддержание; если врач назвал цифры для снижения, впиши их.',
  age75: 'После 75 лет цель снижения веса сам не рассчитываю, только поддержание. Если снижение советовал врач, впиши его цифры.',
  noRoom: 'При таком расходе для снижения пришлось бы есть меньше безопасного минимума, поэтому рассчитано поддержание. Лучше обсудить снижение с врачом.',
};

/** Можно ли вообще подставлять цифры автоматически. */
export function targetsBlock(p: Pick<Profile, 'age' | 'specialNutrition'>): TargetsBlock | null {
  if (p.specialNutrition) return 'special';
  if (!(p.age >= 19)) return 'age';
  return null;
}

/** Нижний порог калорий при снижении: не ниже основного обмена и не ниже 1500 (м) / 1200 (ж). Защита продукта, а не физиологическая граница. */
export function calorieFloor(p: Pick<Profile, 'sex' | 'age' | 'heightCm' | 'currentWeight'>): number {
  return Math.max(p.sex === 'male' ? 1500 : 1200, bmr(p));
}
/** Наибольший дефицит: до 65 лет — меньшее из 20 % и 500 ккал, с 65 — меньшее из 10 % и 300 ккал. */
export function maxDeficit(age: number, tdee: number): number {
  return age >= 65 ? Math.min(0.1 * tdee, 300) : Math.min(0.2 * tdee, 500);
}

/** Почему цель снижения не рассчитывается (null — можно). */
export function loseBlock(p: Pick<Profile, 'sex' | 'age' | 'heightCm' | 'currentWeight' | 'goalWeight' | 'activity'>): LoseBlock | null {
  const bmi = bmiOf(p.currentWeight, p.heightCm);
  if (bmi < 18.5) return 'underweight';
  if (p.goalWeight > 0 && bmiOf(p.goalWeight, p.heightCm) < 18.5) return 'goalUnderweight';
  if (p.age >= 75) return 'age75';
  if (p.age >= 65 && bmi < 25) return 'olderNormal';
  if (p.age >= 65 && bmi >= 30) return 'olderObese';
  const tdee = estimateTdee(p);
  if (tdee - Math.ceil(calorieFloor(p) / 50) * 50 < 150) return 'noRoom';
  return null;
}

/** Белок, г на кг расчётного веса. Стартовые диапазоны продукта, не медицинское назначение. */
export function proteinPerKg(p: Pick<Profile, 'age' | 'activity'>, mode: Profile['mode']): [number, number] {
  if (mode === 'lose') return [1.2, 1.6];
  if (p.age >= 65) return [1.0, 1.2];
  if (p.activity === 'high' || p.activity === 'very_high') return [1.2, 1.6];
  return [1.0, 1.2];
}

export interface TargetSuggestion {
  calorieTarget: number;
  proteinMin: number;
  proteinMax: number;
  fatTarget: number;
  fiberTarget: number;
  tdee: number;
  /** Режим, для которого рассчитаны цифры (снижение может быть заменено поддержанием) */
  mode: Profile['mode'];
  formula: TargetsFormula;
  /** Почему вместо снижения рассчитано поддержание */
  loseBlocked?: LoseBlock;
  /** ИМТ ≥ 40: цифры есть, но рядом совет обсудить цель с врачом */
  adviseDoctor?: boolean;
}

type TargetInput = Pick<Profile, 'sex' | 'age' | 'heightCm' | 'currentWeight' | 'goalWeight' | 'activity' | 'mode'> & Partial<Pick<Profile, 'specialNutrition' | 'whoopAvgKcal'>>;

/**
 * Предложение стартовых целей (формула v2, 1.46). null — автоматически цифры не подставляются (младше 19 лет,
 * отмечено особое питание). Пользователь всегда может вписать свои.
 * Округление: калории при снижении — вверх до 50, поэтому дефицит никогда не больше допустимого, а цель не ниже порога.
 */
export function suggestTargets(p: TargetInput): TargetSuggestion | null {
  if (targetsBlock(p)) return null;
  const tdee = estimateTdee(p);
  let mode = p.mode;
  let blocked: LoseBlock | undefined;
  if (mode === 'lose') {
    const b = loseBlock(p);
    if (b) { mode = 'maintain'; blocked = b; }
  }
  const calorieTarget = mode === 'maintain'
    ? Math.round(tdee / 50) * 50
    : Math.max(Math.ceil(calorieFloor(p) / 50) * 50, Math.ceil((tdee - maxDeficit(p.age, tdee)) / 50) * 50);
  const ref = referenceWeight(p);
  const [lo, hi] = proteinPerKg(p, mode);
  const proteinMin = Math.round((ref * lo) / 5) * 5;
  const proteinMax = Math.max(proteinMin, Math.round((ref * hi) / 5) * 5);
  const fat = Math.min(calorieTarget * 0.35 / 9, Math.max(calorieTarget * 0.2 / 9, ref * 0.8));
  const fatTarget = Math.round(fat / 5) * 5;
  const fiberTarget = Math.min(35, Math.max(25, Math.round((14 * calorieTarget) / 1000)));
  return {
    calorieTarget, proteinMin, proteinMax, fatTarget, fiberTarget, tdee: Math.round(tdee), mode, formula: 2,
    ...(blocked ? { loseBlocked: blocked } : {}),
    ...(bmiOf(p.currentWeight, p.heightCm) >= 40 ? { adviseDoctor: true } : {}),
  };
}

/**
 * Формула до 1.46 — без изменений. Нужна, чтобы пересмотр целей по весу у тех, кто настроил цели раньше,
 * сравнивал цифры по той же формуле, по которой они были рассчитаны (без скачка из-за смены формулы).
 */
export function suggestTargetsV1(p: Pick<Profile, 'sex' | 'age' | 'heightCm' | 'currentWeight' | 'goalWeight' | 'activity' | 'mode'>) {
  // 1.46: без усреднения с трекером (решение Арины), остальное — как было
  const tdee = bmr(p) * ACTIVITY_FACTOR[p.activity];
  const floor = p.sex === 'male' ? 1600 : 1300;
  const calorieTarget = p.mode === 'maintain'
    ? Math.round(tdee / 50) * 50
    : Math.max(floor, Math.round((tdee * 0.82) / 50) * 50);
  const refWeight = Math.min(p.currentWeight, Math.max(p.goalWeight, p.currentWeight * 0.8));
  const proteinMin = Math.round((refWeight * 1.6) / 5) * 5;
  const proteinMax = Math.round((refWeight * 1.9) / 5) * 5;
  const fatTarget = Math.round((refWeight * 0.8) / 5) * 5;
  const fiberTarget = 30;
  return { calorieTarget, proteinMin, proteinMax, fatTarget, fiberTarget, tdee: Math.round(tdee), mode: p.mode, formula: 1 as TargetsFormula };
}

/** Предложение по формуле, по которой настроен профиль. */
export function suggestForProfile(p: Profile): TargetSuggestion | ReturnType<typeof suggestTargetsV1> | null {
  if (targetsBlock(p)) return null;
  return formulaOf(p) === 2 ? suggestTargets(p) : suggestTargetsV1(p);
}

export function carbsTarget(p: Pick<Profile, 'calorieTarget' | 'proteinMin' | 'proteinMax' | 'fatTarget'>): number {
  const prot = (p.proteinMin + p.proteinMax) / 2;
  return Math.max(0, Math.round((p.calorieTarget - prot * 4 - p.fatTarget * 9) / 4));
}

/** Промежуточные цели: каждые 5 кг от старта к цели (включая цель). */
export function defaultMilestones(start: number, goal: number): number[] {
  if (!(start > goal)) return [goal];
  const out: number[] = [];
  let m = Math.floor(start / 5) * 5;
  if (m >= start) m -= 5;
  for (; m > goal; m -= 5) out.push(m);
  out.push(goal);
  return out;
}

export const MEAL_LABEL: Record<MealType, string> = {
  breakfast: 'Завтрак',
  lunch: 'Обед',
  dinner: 'Ужин',
  snack: 'Перекус',
};

export const MEAL_SHARE: Record<MealType, number> = { breakfast: 0.25, lunch: 0.35, dinner: 0.3, snack: 0.1 };

/** Приёмы пищи на день с учётом выбранного количества. */
export function mealSlots(mealsPerDay: number, snacks: boolean): MealType[] {
  const base: MealType[] =
    mealsPerDay <= 1 ? ['dinner'] : mealsPerDay === 2 ? ['lunch', 'dinner'] : ['breakfast', 'lunch', 'dinner'];
  const out = [...base];
  if (snacks || mealsPerDay >= 4) out.splice(out.length - 1, 0, 'snack');
  if (mealsPerDay >= 5) out.splice(1, 0, 'snack');
  return out;
}

/** Какой приём пищи логичен сейчас. */
export function mealByTime(hour: number): MealType {
  // 1.21.1: если привычное время приёмов уже выучено по записям — по нему (поздний завтрак, ужин после полуночи)
  const learned = mealAt(dayHour(hour));
  if (learned) return learned;
  // После полуночи, но до начала новых суток — поздний перекус, а не завтрак
  if (isLateNight(hour)) return 'snack';
  if (hour < 11) return 'breakfast';
  if (hour < 16) return 'lunch';
  if (hour < 18) return 'snack';
  return 'dinner';
}
