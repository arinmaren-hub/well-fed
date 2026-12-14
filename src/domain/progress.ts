import { addDays, daysBetween } from './dates';
import type { DiaryEntry, Profile, Settings, WaistEntry, WeightEntry } from './types';
import { suggestForProfile, type TargetSuggestion } from './targets';

/** 1.39.0: допустимые замеры талии, см */
export const WAIST_MIN = 40;
export const WAIST_MAX = 250;

export function sortedWaist(w: WaistEntry[] | undefined) {
  return [...(w ?? [])].sort((a, b) => a.date.localeCompare(b.date));
}

/** Последний замер талии и изменения: с прошлого замера и с первого. */
export function waistSummary(w: WaistEntry[] | undefined) {
  const s = sortedWaist(w);
  const last = s.at(-1) ?? null;
  const prev = s.length > 1 ? s[s.length - 2] : null;
  const first = s.length > 1 ? s[0] : null;
  const r = (n: number) => Math.round(n * 10) / 10;
  return { last, sincePrev: last && prev ? r(last.cm - prev.cm) : null, sinceFirst: last && first ? r(last.cm - first.cm) : null, first };
}

export function sortedWeights(w: WeightEntry[]) {
  return [...w].sort((a, b) => a.date.localeCompare(b.date));
}

/** Скользящее среднее за 7 календарных дней (по всем взвешиваниям в окне). */
export function movingAverage(w: WeightEntry[]): { date: string; avg: number }[] {
  const s = sortedWeights(w);
  return s.map((e) => {
    const from = addDays(e.date, -6);
    const win = s.filter((x) => x.date >= from && x.date <= e.date);
    return { date: e.date, avg: win.reduce((t, x) => t + x.kg, 0) / win.length };
  });
}

function avgAt(ma: { date: string; avg: number }[], date: string): number | null {
  const before = ma.filter((m) => m.date <= date);
  return before.length ? before[before.length - 1].avg : null;
}

export function changeOver(w: WeightEntry[], days: number, today: string): number | null {
  const ma = movingAverage(w);
  if (ma.length < 2) return null;
  const now = ma[ma.length - 1].avg;
  const past = avgAt(ma, addDays(today, -days));
  if (past == null) return null;
  return now - past;
}

/**
 * Устойчивый темп, кг/нед: медиана наклонов между всеми парами взвешиваний (оценка Тейла — Сена).
 * Одно взвешивание «после бани» или «после праздника» почти не сдвигает медиану, в отличие от регрессии.
 */
export function robustPacePerWeek(w: WeightEntry[], today: string, windowDays = 28): number | null {
  const from = addDays(today, -windowDays);
  const pts = sortedWeights(w).filter((x) => x.date >= from && x.date <= today);
  if (pts.length < 4 || daysBetween(pts[0].date, pts[pts.length - 1].date) < 14) return null;
  const slopes: number[] = [];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    const dx = daysBetween(pts[i].date, pts[j].date);
    if (dx >= 3) slopes.push((pts[j].kg - pts[i].kg) / dx);
  }
  if (!slopes.length) return null;
  slopes.sort((a, b) => a - b);
  const m = slopes.length >> 1;
  const med = slopes.length % 2 ? slopes[m] : (slopes[m - 1] + slopes[m]) / 2;
  return med * 7;
}

/** Темп снижения, кг/нед: линейная регрессия за последние 28 дней. Нужны ≥4 взвешивания на протяжении ≥14 дней. */
export function pacePerWeek(w: WeightEntry[], today: string): number | null {
  const from = addDays(today, -28);
  const pts = sortedWeights(w).filter((x) => x.date >= from);
  if (pts.length < 4 || daysBetween(pts[0].date, pts[pts.length - 1].date) < 14) return null;
  const xs = pts.map((p) => daysBetween(pts[0].date, p.date));
  const ys = pts.map((p) => p.kg);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const num = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0);
  const den = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  if (!den) return null;
  return (num / den) * 7;
}

export interface ProgressSummary {
  current: number | null;
  avg7: number | null;
  week: number | null;
  month: number | null;
  total: number | null;
  percent: number;
  pace: number | null;
  nextMilestone: number | null;
  reachedMilestones: number[];
  goalReached: boolean;
  notes: string[];
}

export function progressSummary(profile: Profile, w: WeightEntry[], today: string): ProgressSummary {
  const s = sortedWeights(w);
  const ma = movingAverage(w);
  const avg7 = ma.length ? ma[ma.length - 1].avg : null;
  const current = s.length ? s[s.length - 1].kg : null;
  const ref = avg7 ?? profile.currentWeight;
  const start = profile.startWeight;
  const span = start - profile.goalWeight;
  const percent = span > 0 ? Math.max(0, Math.min(100, ((start - ref) / span) * 100)) : 100;
  const pace = pacePerWeek(w, today);
  const reached = profile.milestones.filter((m) => ref <= m);
  const next = profile.milestones.filter((m) => ref > m).sort((a, b) => b - a)[0] ?? null;
  const notes: string[] = [];
  const goalReached = profile.mode === 'lose' && ref <= profile.goalWeight;
  if (pace != null && profile.mode === 'lose') {
    const robust = robustPacePerWeek(w, today);
    if (-pace > ref * 0.01 && robust != null && -robust > ref * 0.01)
      notes.push('Вес снижается быстрее 1 % в неделю. Если есть слабость, головокружение или плохое самочувствие, стоит обсудить питание с врачом. Возможно, имеет смысл есть немного больше.');
    if (Math.abs(pace) < 0.1 && s.length >= 6)
      notes.push('Последние недели вес почти не меняется. Так бывает: колебания воды могут на время скрывать прогресс. Удобнее всего сравнивать взвешивания в похожих условиях, например утром до еды.');
  }
  if (s.length && s.length < 4) notes.push('Пока данных мало: динамику лучше оценивать по нескольким неделям, вес естественно колеблется на 0,5–1,5 кг из‑за воды.');
  return {
    current, avg7,
    week: changeOver(w, 7, today),
    month: changeOver(w, 30, today),
    total: avg7 != null ? avg7 - start : null,
    percent, pace, nextMilestone: next, reachedMilestones: reached, goalReached, notes,
  };
}

export interface WeekSummary {
  daysLogged: number;
  avgKcal: number;
  avgProtein: number;
  daysOnPlan: number;
  daysProteinOk: number;
  /** 1.44.0: дней с известной калорийностью (среднее — по ним) */
  daysKcalKnown?: number;
}

/** Итоги последних 7 дней (не считая сегодняшнего, он ещё не закончился). Учитываются только дни с записями. */
export function weekSummary(profile: Profile, diary: DiaryEntry[], today: string): WeekSummary {
  const days: { kcal: number; protein: number; kcalKnown: boolean; proteinKnown: boolean }[] = [];
  for (let i = 1; i <= 7; i++) {
    const d = addDays(today, -i);
    const es = diary.filter((e) => e.date === d && e.source !== 'skip');
    if (!es.length) continue;
    days.push({
      kcal: es.reduce((s, e) => s + (e.nutrients.kcalUnknown ? 0 : e.nutrients.kcal), 0), protein: es.reduce((s, e) => s + e.nutrients.protein, 0),
      kcalKnown: !es.some((e) => e.nutrients.kcalUnknown), proteinKnown: !es.some((e) => e.nutrients.proteinUnknown),
    });
  }
  // 1.44.0: день с неизвестной калорийностью — не «низкий»: в среднее и в «в рамках плана» идут только дни с известным итогом
  const kd = days.filter((d) => d.kcalKnown);
  const pd = days.filter((d) => d.proteinKnown);
  return {
    daysLogged: days.length,
    avgKcal: kd.reduce((s, d) => s + d.kcal, 0) / (kd.length || 1),
    avgProtein: pd.reduce((s, d) => s + d.protein, 0) / (pd.length || 1),
    daysOnPlan: kd.filter((d) => d.kcal <= profile.calorieTarget * 1.1).length,
    // неизвестный белок — нижняя граница: если и так хватает, день засчитывается
    daysProteinOk: days.filter((d) => d.protein >= profile.proteinMin * 0.9).length,
    daysKcalKnown: kd.length,
  };
}

export interface GoalReview {
  reason: 'kg5' | 'plateau' | 'fast' | 'maintainDrop';
  text: string;
  weight: number;
  suggested: Pick<TargetSuggestion, 'calorieTarget' | 'proteinMin' | 'proteinMax' | 'fatTarget' | 'fiberTarget' | 'tdee'>;
}

/**
 * Пора ли предложить пересмотреть цели питания. Калорийность сама не меняется: человек решает сам.
 * Поводы: вес снизился на 5 кг с прошлой настройки; 3+ недели вес стоит; 3+ недели снижается быстрее 1 % в неделю.
 */
export function goalReview(profile: Profile, w: WeightEntry[], settings: Settings, today: string): GoalReview | null {
  const ma = movingAverage(w);
  if (!ma.length) return null;
  const avg = ma[ma.length - 1].avg;
  const base = settings.targetsReview ?? { date: settings.startedAt ?? sortedWeights(w)[0].date, weight: profile.startWeight };
  const since = daysBetween(base.date, today);
  // Режим «поддерживать»: заметное снижение веса без такой цели — мягкий вопрос, а не молчание
  if (profile.mode === 'maintain') {
    const drop = base.weight - avg;
    if (since < 14 || drop < Math.max(2, base.weight * 0.03)) return null;
    // 1.45: сравниваем по той формуле, по которой настроены цели; без автоматических цифр — без подсказки
    const keep = suggestForProfile({ ...profile, currentWeight: base.weight });
    if (!keep) return null;
    return { reason: 'maintainDrop', weight: avg, suggested: keep, text: `Цель сейчас — поддерживать вес, а он снизился примерно на ${drop.toFixed(1).replace('.', ',')} кг. Если снижение не задумано, можно есть немного больше: для веса ${base.weight} кг рекомендуется ${keep.calorieTarget} ккал, сейчас ${profile.calorieTarget} ккал. Если вес уходит без понятной причины, стоит обсудить это с врачом.` };
  }
  if (profile.mode !== 'lose') return null;
  const suggested = suggestForProfile({ ...profile, currentWeight: Math.round(avg * 10) / 10 });
  // Нет автоматических цифр или снижение по расчёту не предлагается — подсказку с цифрами не показываем
  if (!suggested || suggested.mode !== 'lose') return null;
  const diff = suggested.calorieTarget - profile.calorieTarget;
  const tail = diff !== 0
    ? ` По текущему весу (≈ ${avg.toFixed(1).replace('.', ',')} кг) рекомендуется ${suggested.calorieTarget} ккал и ${suggested.proteinMin}–${suggested.proteinMax} г белка, сейчас ${profile.calorieTarget} ккал.`
    : ' По текущему весу рекомендованная калорийность та же, что сейчас.';
  if (base.weight - avg >= 5)
    return { reason: 'kg5', weight: avg, suggested, text: `С прошлой настройки целей вес снизился на ${Math.floor(base.weight - avg)} кг. С меньшим весом расход энергии тоже меньше.${tail}` };
  if (since < 21) return null;
  const recent = sortedWeights(w).filter((x) => x.date >= addDays(today, -21));
  if (recent.length < 4 || daysBetween(recent[0].date, recent[recent.length - 1].date) < 14) return null;
  const ch = changeOver(w, 21, today);
  if (ch == null) return null;
  // «Слишком быстро» — только по устойчивому тренду: и по средним, и по медиане наклонов, и без последнего взвешивания
  const robust = robustPacePerWeek(w, today);
  const lastDate = sortedWeights(w)[sortedWeights(w).length - 1].date;
  const withoutLast = robustPacePerWeek(w.filter((x) => x.date !== lastDate), today);
  if (-ch > avg * 0.03 && robust != null && -robust > avg * 0.01 && (withoutLast == null || -withoutLast > avg * 0.008))
    return { reason: 'fast', weight: avg, suggested, text: `Три недели вес снижается быстрее 1 % в неделю. Это может быть слишком быстро. Стоит подумать, не есть ли немного больше.${tail}` };
  if (Math.abs(ch) < 0.3)
    return { reason: 'plateau', weight: avg, suggested, text: `Три недели вес почти не меняется. Если хочешь, цели можно пересмотреть.${tail}` };
  return null;
}
