// Свайп вправо — «назад» на один уровень внутри приложения (раздел магазина → отделы, меню кафе → заведения,
// «Что мне поесть?» → «Сегодня», «Настройки» → «Прогресс»). Экран едет за пальцем; если протянули мало — возвращается.
// Один общий обработчик на всё приложение: экран только сообщает, куда «назад», и отдаёт свой корневой элемент.
import { useCallback, useEffect, useRef } from 'react';
import { BROWSER_EDGE_PX, isStandalone, lockAxis, shouldCommit } from './gestures';

/** Сколько протянуть, чтобы вернуться: треть ширины экрана, но не меньше 80 px. Или быстрый рывок. */
export const shouldGoBack = (dx: number, ms: number, width: number) => shouldCommit(dx, ms, width, 0.33, 80);

/** Где свайп «назад» не начинаем: поля ввода, счётчики, открытая строка «Убрать», горизонтальные ленты. */
const BLOCK = 'input, textarea, select, [contenteditable="true"], .qty, .segmented, .swipe-row.open, [data-no-swipe-back], .scrim';

/** Можно ли начать свайп «назад» с этой точки внутри экрана scope. */
export function canStartBack(target: Element, scope: Element, clientX: number, standalone = isStandalone()): boolean {
  // Вложенный экран со своим «назад» (меню кафе внутри окна) — его жест, не наш
  if (target.closest('[data-swipe-back]') !== scope) return false;
  // Окно поверх экрана: свайп по нему не уводит экран под ним
  const sheet = target.closest('.sheet');
  if (sheet && !sheet.contains(scope)) return false;
  if (target.closest(BLOCK)) return false;
  if (!standalone && clientX < BROWSER_EDGE_PX) return false;
  // Горизонтально прокручиваемые ленты (отделы, фильтры) прокручиваются, а не уводят назад
  for (let el: Element | null = target; el && el !== scope; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1) {
      const ox = getComputedStyle(el).overflowX;
      if (ox === 'auto' || ox === 'scroll') return false;
    }
  }
  return true;
}

/**
 * Подключить свайп «назад» к экрану. onBack = null — экран верхнего уровня, жест выключен.
 * Возвращает ref и атрибут для корневого элемента экрана.
 */
export function useSwipeBack<T extends HTMLElement = HTMLDivElement>(onBack: (() => void) | null) {
  const ref = useRef<T | null>(null);
  const back = useRef(onBack);
  back.current = onBack;

  useEffect(() => {
    const el = ref.current;
    if (!el || !onBack) return;
    let g: { id: number; x: number; y: number; t: number; axis: 'h' | 'v' | null; dx: number; lastX: number; lastT: number; v: number } | null = null;
    let busy = false;
    let swallow = false;

    const reset = (animate: boolean) => {
      el.style.transition = animate ? 'transform 200ms var(--wf-ease)' : '';
      el.style.transform = '';
      if (animate) window.setTimeout(() => { el.style.transition = ''; el.style.willChange = ''; }, 220);
      else el.style.willChange = '';
    };

    const down = (e: PointerEvent) => {
      swallow = false;
      if (busy || g || e.pointerType === 'mouse' || !back.current) return;
      if (!(e.target instanceof Element) || !canStartBack(e.target, el, e.clientX)) return;
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, axis: null, dx: 0, lastX: e.clientX, lastT: e.timeStamp, v: 0 };
    };
    const move = (e: PointerEvent) => {
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.axis) {
        g.axis = lockAxis(dx, dy);
        if (!g.axis) return;
        // Вертикаль — это прокрутка; влево — это «Убрать» у строк
        if (g.axis === 'v' || dx <= 0) { g = null; return; }
        el.style.willChange = 'transform';
        el.style.transition = 'none';
      }
      const dt = e.timeStamp - g.lastT;
      if (dt > 0) g.v = (e.clientX - g.lastX) / dt;
      g.lastX = e.clientX; g.lastT = e.timeStamp;
      g.dx = Math.max(0, dx);
      swallow = g.dx > 0;
      el.style.transform = `translateX(${g.dx}px)`;
      if (e.cancelable) e.preventDefault();
    };
    const end = (e: PointerEvent) => {
      if (!g || e.pointerId !== g.id) return;
      const s = g; g = null;
      if (s.axis !== 'h') return;
      const width = el.getBoundingClientRect().width || window.innerWidth;
      // Рывок считаем по последней скорости, а не по средней: медленно протянул и отпустил — это не рывок
      const ms = s.v > 0.6 ? s.dx / s.v : e.timeStamp - s.t;
      if (e.type === 'pointerup' && shouldGoBack(s.dx, ms, width)) {
        busy = true;
        el.style.transition = 'transform 180ms var(--wf-ease)';
        el.style.transform = `translateX(${width}px)`;
        window.setTimeout(() => {
          back.current?.();
          reset(false);
          busy = false;
        }, 180);
      } else reset(true);
    };
    // После свайпа палец отпускают над кнопкой товара: это не нажатие
    const click = (e: MouseEvent) => { if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); } };

    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('click', click, true);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      el.removeEventListener('click', click, true);
      reset(false);
    };
  }, [!!onBack]); // eslint-disable-line react-hooks/exhaustive-deps

  const setRef = useCallback((node: T | null) => { ref.current = node; }, []);
  return { ref: setRef, 'data-swipe-back': '' } as const;
}
