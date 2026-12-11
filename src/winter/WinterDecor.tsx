// Декоративные элементы зимнего оформления. Чистые SVG внутри бандла: работают офлайн, без сети и без файлов.
// Все элементы: position: absolute, pointer-events: none, aria-hidden — не влияют на раскладку, касания и экранный диктор.
import { useId, type CSSProperties } from 'react';

type CapSize = 's' | 'm' | 'l';
const CAP_W: Record<CapSize, number> = { s: 120, m: 170, l: 200 };

// Координаты шапки: viewBox 0 0 180 40, верхний край карточки на y = 20.
// Пушистый неровный сугроб утолщается к правому краю и мягко свисает на скруглённый угол (радиус 18–26 px).
const CAP_PATH =
  'M30 21Q40 18.6 50 18A8 6 0 0 1 64 15.6A10 7 0 0 1 82 12.6A9 7 0 0 1 98 11.2A11 8 0 0 1 118 8.6A10 7 0 0 1 136 7.2' +
  'A11 8 0 0 1 156 5.6A12 9 0 0 1 174 7.8Q180 10.6 180.2 18L180.2 28Q180.2 32.4 177.2 31.8Q175 31.2 174.4 28.4' +
  'Q173 25.2 166.6 24.6Q158.6 24 153 25.2Q148.4 26.2 144.4 24.8Q131 23.6 118 24Q104 24.4 92 23.4Q76 22.6 62 22.8Q46 22.6 30 21Z';
// «Гребень» для кнопок-пилюль (корзина): без свисания на угол, верхний край кнопки на y = 14.
const RIDGE_VB = 112;
const RIDGE_PATH =
  'M0 14.5Q8 13 16 12.6A7 5 0 0 1 30 10.6A8 6 0 0 1 46 8.8A9 6 0 0 1 64 8A8 6 0 0 1 80 9A7 5 0 0 1 94 11' +
  'Q104 13 112 14.6Q100 16.6 88 16.2Q70 17 52 16.4Q30 16.4 14 15.8Q6 15.4 0 15.2Z';

const hidden = { 'aria-hidden': true, focusable: false } as const;

export function WinterSnowCap({ size = 'm', variant = 'corner', style }: { size?: CapSize; variant?: 'corner' | 'ridge'; style?: CSSProperties }) {
  const id = useId().replace(/:/g, '');
  const w = variant === 'ridge' ? 76 : CAP_W[size];
  const vbW = variant === 'ridge' ? RIDGE_VB : 180;
  const k = w / vbW;
  return (
    <span className={`wf-winter wf-winter-cap wf-winter-cap-${variant}`} aria-hidden="true"
      style={{ width: w, height: Math.round(40 * k), top: -Math.round((variant === 'ridge' ? 14 : 20) * k * 10) / 10, ...style }}>
      <svg viewBox={`0 0 ${vbW} 40`} width="100%" height="100%" {...hidden}>
        <defs>
          <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0.35" stopColor="var(--wf-snow-top)" />
            <stop offset="1" stopColor="var(--wf-snow-shade)" />
          </linearGradient>
        </defs>
        <path d={variant === 'ridge' ? RIDGE_PATH : CAP_PATH} fill={`url(#g${id})`} />
      </svg>
    </span>
  );
}

/** Шестилучевая снежинка с веточками, линиями (не заливкой) — лёгкая и тонкая. */
export function WinterSnowflake({ size = 14, className = '', style }: { size?: number; className?: string; style?: CSSProperties }) {
  const arms = [0, 60, 120, 180, 240, 300];
  return (
    <span className={`wf-winter wf-winter-flake ${className}`} aria-hidden="true" style={{ width: size, height: size, ...style }}>
      <svg viewBox="-12 -12 24 24" width="100%" height="100%" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" {...hidden}>
        {arms.map((a) => (
          <g key={a} transform={`rotate(${a})`}>
            <path d="M0 0V-10.5" />
            <path d="M0 -6.2L-2.6 -8.6M0 -6.2L2.6 -8.6" />
          </g>
        ))}
      </svg>
    </span>
  );
}

/** Четырёхлучевая звёздочка приглушённого золотого цвета (без красного, без блеска-анимации). */
export function WinterSparkle({ size = 12, className = '', style }: { size?: number; className?: string; style?: CSSProperties }) {
  return (
    <span className={`wf-winter wf-winter-sparkle ${className}`} aria-hidden="true" style={{ width: size, height: size, ...style }}>
      <svg viewBox="0 0 24 24" width="100%" height="100%" {...hidden}>
        <path d="M12 0C12.9 7.2 16.8 11.1 24 12C16.8 12.9 12.9 16.8 12 24C11.1 16.8 7.2 12.9 0 12C7.2 11.1 11.1 7.2 12 0Z" fill="currentColor" />
      </svg>
    </span>
  );
}
