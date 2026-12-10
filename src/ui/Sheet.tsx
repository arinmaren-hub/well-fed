import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent, type ReactNode } from 'react';

/** Сколько окон открыто: вложенное окно выше предыдущего, прокрутка страницы закрыта, пока открыто хоть одно. */
let openSheets = 0;
import { Icon } from './Icon';
import { shouldCommit } from './gestures';

/** Сколько нужно протянуть вниз, чтобы закрыть: четверть высоты окна, но не меньше 90 px. Или быстрый рывок. */
export const shouldDismiss = (dy: number, ms: number, height: number) => shouldCommit(dy, ms, height, 0.25, 90);

/**
 * Модальное окно в виде нижнего листа. Закрывается по фону, крестику, Escape и свайпом вниз
 * за «ручку» или заголовок. Шапка закреплена, содержимое прокручивается отдельно, footer всегда виден внизу.
 * Свайп начинается только с шапки: прокрутка списка внутри окна его никогда не закрывает.
 */
export function Sheet({ title, onClose, children, footer }: { title?: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [depth] = useState(() => openSheets);
  // onClose часто создаётся заново при каждой отрисовке: держим его в ref, чтобы фокус не прыгал при вводе текста
  const close = useRef(onClose);
  close.current = onClose;
  const [dragY, setDragY] = useState(0);
  const [phase, setPhase] = useState<'idle' | 'drag' | 'snap' | 'out'>('idle');
  const drag = useRef<{ id: number; y0: number; t0: number; dy: number } | null>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape' && depth === openSheets - 1) close.current(); };
    document.addEventListener('keydown', h);
    openSheets++;
    document.body.style.overflow = 'hidden';
    // <html data-sheet>: открыто хотя бы одно окно — плавающие кнопки поверх экрана (.sheet-hide) прячутся
    document.documentElement.dataset.sheet = '';
    // Окно вписывается в видимую область (visual viewport), а не только по высоте.
    // В iOS клавиатура не уменьшает layout viewport: position: fixed; bottom: 0 остаётся ПОД клавиатурой.
    // Раньше (1.21.3) окно лишь укорачивали до высоты видимой области, и оно опускалось за клавиатуру
    // вместе с результатами поиска. Теперь низ окна поднимается до верхнего края клавиатуры (--wf-kb).
    const vv = window.visualViewport;
    const probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.dataset.wfProbe = '';
    probe.style.cssText = 'position:fixed;left:0;bottom:0;width:0;height:0;visibility:hidden;pointer-events:none';
    document.body.appendChild(probe);
    const fit = () => {
      const el = ref.current;
      if (!vv || !el) return;
      const layoutBottom = probe.getBoundingClientRect().bottom || window.innerHeight;
      const kb = Math.max(0, Math.round(layoutBottom - vv.offsetTop - vv.height));
      el.style.setProperty('--wf-vvh', `${Math.round(vv.height)}px`);
      el.style.setProperty('--wf-kb', `${kb}px`);
      // Клавиатура открыта: высота окна фиксируется, чтобы при вводе окно не прыгало вместе с числом результатов
      if (kb > 80) el.dataset.kb = ''; else delete el.dataset.kb;
    };
    fit();
    vv?.addEventListener('resize', fit);
    vv?.addEventListener('scroll', fit);
    return () => {
      document.removeEventListener('keydown', h);
      vv?.removeEventListener('resize', fit);
      vv?.removeEventListener('scroll', fit);
      probe.remove();
      openSheets = Math.max(0, openSheets - 1);
      if (!openSheets) { document.body.style.overflow = ''; delete document.documentElement.dataset.sheet; }
      prev?.focus?.();
    };
  }, []);

  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (phase === 'out' || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if ((e.target as HTMLElement).closest('button, a, input, select, textarea')) return;
    drag.current = { id: e.pointerId, y0: e.clientY, t0: e.timeStamp, dy: 0 };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setPhase('drag');
  };
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    d.dy = Math.max(0, e.clientY - d.y0);
    setDragY(d.dy);
  };
  const onUp = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    const h = ref.current?.getBoundingClientRect().height ?? 600;
    if (e.type === 'pointerup' && shouldDismiss(d.dy, e.timeStamp - d.t0, h)) {
      setPhase('out');
      setDragY(h + 40);
      window.setTimeout(() => close.current(), 200);
    } else {
      setPhase('snap');
      setDragY(0);
    }
  };

  const style: CSSProperties = {
    ...(depth ? { zIndex: 41 + depth * 2 } : {}),
    ...(phase !== 'idle' ? { transform: `translateY(${dragY}px)`, transition: phase === 'drag' ? 'none' : 'transform 200ms var(--wf-ease)', animation: 'none' } : {}),
  };
  return (
    <>
      <div className="scrim" style={{ ...(depth ? { zIndex: 40 + depth * 2 } : {}), ...(phase !== 'idle' ? { opacity: phase === 'out' ? 0 : 1 - Math.min(0.6, dragY / 600), transition: 'opacity 200ms' } : {}) }} onClick={onClose} />
      <div className="sheet" style={style} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}
        onTransitionEnd={() => { if (phase === 'snap') setPhase('idle'); }}>
        <div className="sheet-head" data-testid="sheet-handle" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <div className="grip" aria-hidden="true" />
          <div className="row between">
            <h2 style={{ margin: '4px 0 8px' }}>{title}</h2>
            <button className="icon-btn" onClick={onClose} aria-label="Закрыть"><Icon name="close" /></button>
          </div>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </>
  );
}
