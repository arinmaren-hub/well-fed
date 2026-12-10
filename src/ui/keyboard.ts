import { useEffect } from 'react';

/**
 * Общее состояние «экранная клавиатура открыта» для всего приложения: <html data-kb>.
 *
 * Почему это нужно. Нижнее меню и кнопка корзины прижаты к низу окна (fixed / sticky + отступ под меню).
 * В зависимости от версии iOS и режима (Safari или приложение на экране «Домой») клавиатура либо
 * накрывает низ окна, либо окно укорачивается — и тогда меню и кнопка корзины едут вверх и
 * встают над клавиатурой, отнимая место у результатов поиска. Приложение о клавиатуре не знало.
 *
 * Решение — не двигать каждый fixed-элемент по visualViewport, а знать, что идёт ввод:
 * - общие элементы (меню, кнопка корзины, плавающая «+» и т. п., класс .kb-hide) на время ввода скрываются
 *   и не занимают места;
 * - модальные окна (Sheet) сами встают над клавиатурой, их кнопки подтверждения остаются доступны.
 */

const NOT_TEXT = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color', 'hidden', 'image']);

/** Поле, которое вызывает экранную клавиатуру. */
export function isTextEntry(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA') return !(el as HTMLTextAreaElement).readOnly;
  if (el.tagName !== 'INPUT') return false;
  const i = el as HTMLInputElement;
  return !NOT_TEXT.has(i.type) && !i.readOnly && !i.disabled;
}

export interface KbInput {
  /** Фокус в текстовом поле */
  focused: boolean;
  /** Сенсорный экран без мыши (телефон, планшет) */
  touch: boolean;
  /** Насколько видимая область сейчас ниже своей обычной высоты, px */
  drop: number;
  /** Прошло ли время на появление клавиатуры после фокуса */
  settled: boolean;
}

/** Клавиатура считается открытой: на телефоне — сразу при фокусе (чтобы меню не мелькало над клавиатурой),
 *  но если область так и не уменьшилась (внешняя клавиатура у планшета) — нет. Без сенсора — только по уменьшению. */
export function keyboardOpen({ focused, touch, drop, settled }: KbInput): boolean {
  if (!focused) return false;
  if (drop > 120) return true;
  return touch && !settled;
}

/** Подключается один раз в корне приложения. */
export function useKeyboardLayout() {
  useEffect(() => {
    const root = document.documentElement;
    const vv = window.visualViewport;
    const touch = window.matchMedia?.('(hover: none) and (pointer: coarse)').matches ?? false;
    const height = () => Math.min(vv?.height ?? window.innerHeight, window.innerHeight);
    // Обычная высота без клавиатуры — отдельно для книжной и альбомной ориентации
    const base = new Map<string, number>();
    const orient = () => (window.innerWidth > window.innerHeight + 80 ? 'l' : 'p');
    let settled = true;
    let timer = 0;
    const update = () => {
      const focused = isTextEntry(document.activeElement);
      const h = height();
      const key = orient();
      if (!focused || !base.has(key)) base.set(key, Math.max(base.get(key) ?? 0, h));
      const drop = (base.get(key) ?? h) - h;
      const open = keyboardOpen({ focused, touch, drop, settled });
      if (open) root.dataset.kb = ''; else delete root.dataset.kb;
    };
    const onFocusIn = () => {
      settled = false;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { settled = true; update(); }, 900);
      update();
    };
    // Фокус может перейти в соседнее поле: проверяем после того, как он установится
    const onFocusOut = () => { window.setTimeout(update, 0); };
    const onResize = () => {
      // Поворот экрана меняет обычную высоту: без фокуса запоминаем её заново
      if (!isTextEntry(document.activeElement)) base.set(orient(), height());
      update();
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    vv?.addEventListener('resize', onResize);
    window.addEventListener('resize', onResize);
    update();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      vv?.removeEventListener('resize', onResize);
      window.removeEventListener('resize', onResize);
      delete root.dataset.kb;
    };
  }, []);
}
