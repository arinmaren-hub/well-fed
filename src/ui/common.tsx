import type { Nutrients, Product, Reliability } from '../domain/types';
import { fmtG } from '../domain/nutrition';
import { categoryIcon, Icon } from './Icon';

export const RELIABILITY_LABEL: Record<Reliability, string> = {
  verified: 'Проверено',
  approximate: 'Приблизительно',
  user: 'Мой продукт',
  demo: 'Демо',
};

export function ReliabilityBadge({ r }: { r: Reliability }) {
  return <span className={`badge ${r}`}>{RELIABILITY_LABEL[r]}</span>;
}

export function Thumb({ p }: { p: Product }) {
  return <div className="thumb" aria-hidden="true"><Icon name={categoryIcon(p.category)} /></div>;
}

export function Macros({ n, partial }: { n: Nutrients; partial?: { fat?: boolean; carbs?: boolean; fiber?: boolean } }) {
  const star = (b?: boolean) => (b ? '*' : '');
  return (
    <div className="macros" aria-label="Пищевая ценность">
      <div className="macro"><b>{Math.round(n.kcal)}</b><span>ккал</span></div>
      <div className="macro"><b>{Math.round(n.protein)}</b><span>белки, г</span></div>
      <div className="macro"><b>{n.fat == null ? '—' : Math.round(n.fat) + star(partial?.fat)}</b><span>жиры, г</span></div>
      <div className="macro"><b>{n.carbs == null ? '—' : Math.round(n.carbs) + star(partial?.carbs)}</b><span>углев., г</span></div>
    </div>
  );
}

export function FiberLine({ fiber, partial }: { fiber: number | null; partial?: boolean }) {
  return (
    <p className="tiny muted" style={{ margin: '6px 0 0' }}>
      Клетчатка: {fiber == null ? 'нет данных' : fmtG(fiber) + (partial ? ' (известна не для всех продуктов)' : '')}
    </p>
  );
}

export const shortName = (p: Product) => p.name.split(',')[0].replace(/[«»"]/g, '');

export function Bar({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return <div className="bar" role="progressbar" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={Math.round(max)}><i style={{ width: `${pct}%` }} /></div>;
}
