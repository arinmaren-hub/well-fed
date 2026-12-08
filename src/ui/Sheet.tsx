import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icon';

/** Модальное окно в виде нижнего листа. Закрывается по фону, крестику и Escape. */
export function Sheet({ title, onClose, children }: { title?: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // onClose часто создаётся заново при каждой отрисовке: держим его в ref, чтобы фокус не прыгал при вводе текста
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const h = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    document.addEventListener('keydown', h);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', h); document.body.style.overflow = ''; prev?.focus?.(); };
  }, []);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <div className="grip" />
        <div className="row between">
          <h2 style={{ margin: '4px 0 8px' }}>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть"><Icon name="close" /></button>
        </div>
        {children}
      </div>
    </>
  );
}
