// Общие правила жестов, одинаковые для всего приложения:
// • вправо — «назад» (useSwipeBack), • влево по строке — «Убрать» (SwipeRow), • вниз за шапку окна — закрыть (Sheet).
// Направление фиксируется по первым пикселям движения: диагональ и вертикаль уходят прокрутке.

/** Пока палец сдвинулся меньше — направление ещё не ясно. */
export const SLOP_PX = 10;

/** Чей это жест: горизонтальный свайп, прокрутка или ещё не ясно. */
export function lockAxis(dx: number, dy: number): 'h' | 'v' | null {
  if (Math.abs(dx) < SLOP_PX && Math.abs(dy) < SLOP_PX) return null;
  // горизонталь только при явном перевесе: диагональ уходит прокрутке
  return Math.abs(dx) > Math.abs(dy) * 1.5 ? 'h' : 'v';
}

/**
 * Довести ли жест до конца при отпускании: протянули дальше доли размера (но не меньше minPx)
 * или сделали быстрый рывок. Иначе — плавно вернуть на место.
 */
export function shouldCommit(dist: number, ms: number, size: number, ratio: number, minPx: number): boolean {
  if (dist <= 0) return false;
  const flick = ms > 0 && dist / ms > 0.6 && dist > 40;
  return flick || dist > Math.max(minPx, size * ratio);
}

/** Установленное приложение (с экрана «Домой»): у Safari там нет своего свайпа «назад». */
export function isStandalone(): boolean {
  try {
    return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  } catch { return false; }
}

/** В обычном Safari край экрана занят его собственным жестом «назад»: там свой не начинаем, чтобы не было двойного перехода. */
export const BROWSER_EDGE_PX = 24;
