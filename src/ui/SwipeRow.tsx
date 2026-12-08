// Строка со свайпом слева направо: частичный свайп открывает «Убрать», полный — убирает.
// Вертикальная прокрутка не превращается в свайп (направление фиксируется по первым пикселям движения),
// а касания у самого левого края экрана игнорируются: там жест «назад» в iOS.
// Без жеста: кнопка «Убрать» доступна с клавиатуры и экранному диктору, при фокусе строка открывается.
import { useRef, useState, type ReactNode } from 'react';

/** Ширина открытой кнопки «Убрать». */
export const REVEAL_PX = 96;
/** Касания ближе к левому краю экрана отдаём системе (жест «назад» в Safari). */
export const EDGE_PX = 28;
/** Пока палец сдвинулся меньше — направление ещё не ясно. */
export const SLOP_PX = 10;
/** Доля ширины строки, после которой свайп убирает сразу. */
export const FULL_RATIO = 0.6;

/** Чей это жест: горизонтальный свайп, прокрутка или ещё не ясно. */
export function lockAxis(dx: number, dy: number): 'h' | 'v' | null {
  if (Math.abs(dx) < SLOP_PX && Math.abs(dy) < SLOP_PX) return null;
  // горизонталь только при явном перевесе: диагональ уходит прокрутке
  return Math.abs(dx) > Math.abs(dy) * 1.5 ? 'h' : 'v';
}

/** Чем закончится свайп при отпускании. */
export function releaseAction(offset: number, width: number): 'remove' | 'open' | 'close' {
  if (width > 0 && offset >= width * FULL_RATIO) return 'remove';
  if (offset >= REVEAL_PX / 2) return 'open';
  return 'close';
}

function isKeyboardFocus(el: Element): boolean {
  try { return el.matches(':focus-visible'); } catch { return false; }
}

interface Props {
  children: ReactNode;
  /** Текст для диктора: «Убрать «Творог» из списка» */
  actionLabel: string;
  onRemove: () => void;
}

export function SwipeRow({ children, actionLabel, onRemove }: Props) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const g = useRef<{ x: number; y: number; base: number; axis: 'h' | 'v' | null; id: number } | null>(null);
  /** После перетаскивания «клик» не должен ставить галочку */
  const swallowClick = useRef(false);
  const open = offset > 0 && !dragging;

  const finish = (dx: number) => {
    const width = row.current?.offsetWidth ?? 0;
    const a = releaseAction(dx, width);
    setDragging(false);
    if (a === 'remove') { setOffset(width); onRemove(); return; }
    setOffset(a === 'open' ? REVEAL_PX : 0);
  };

  return (
    <div
      ref={row}
      className={`swipe-row${dragging ? ' dragging' : ''}${open ? ' open' : ''}`}
      data-testid="swipe-row"
      onPointerDown={(e) => {
        // Новое касание: если прошлый свайп не закончился «кликом» (касание пальцем), не глотаем этот
        swallowClick.current = false;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.clientX < EDGE_PX) return;
        g.current = { x: e.clientX, y: e.clientY, base: offset, axis: null, id: e.pointerId };
      }}
      onPointerMove={(e) => {
        const s = g.current;
        if (!s || s.id !== e.pointerId) return;
        const dx = e.clientX - s.x;
        const dy = e.clientY - s.y;
        if (!s.axis) {
          s.axis = lockAxis(dx, dy);
          if (s.axis === 'v' || (s.axis === 'h' && dx < 0 && s.base === 0)) { g.current = null; return; }
          if (s.axis === 'h') { setDragging(true); try { row.current?.setPointerCapture(e.pointerId); } catch { /* jsdom */ } }
        }
        if (s.axis !== 'h') return;
        swallowClick.current = true;
        const width = row.current?.offsetWidth ?? 0;
        setOffset(Math.max(0, Math.min(width || Infinity, s.base + dx)));
      }}
      onPointerUp={(e) => {
        const s = g.current;
        g.current = null;
        if (!s || s.axis !== 'h') return;
        finish(s.base + (e.clientX - s.x));
      }}
      onPointerCancel={() => {
        const s = g.current;
        g.current = null;
        if (s?.axis === 'h') { setDragging(false); setOffset(s.base); }
      }}
      onClickCapture={(e) => {
        if (swallowClick.current) { swallowClick.current = false; e.preventDefault(); e.stopPropagation(); return; }
        // Нажатие по открытой строке закрывает её, а не отмечает товар
        if (open && !(e.target as HTMLElement).closest('.swipe-action')) { e.preventDefault(); e.stopPropagation(); setOffset(0); }
      }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null) && !dragging) setOffset(0); }}
    >
      <button
        type="button"
        className="swipe-action"
        aria-label={actionLabel}
        onFocus={() => { if (!dragging) setOffset(REVEAL_PX); }}
        onClick={onRemove}
      >Убрать</button>
      <div className="swipe-content" onFocus={(e) => { if (!dragging && isKeyboardFocus(e.target)) setOffset(0); }} style={{ transform: offset ? `translateX(${offset}px)` : undefined }}>{children}</div>
    </div>
  );
}
