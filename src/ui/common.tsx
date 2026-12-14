import type { Nutrients, Product, Reliability } from '../domain/types';
import { displayName, fmtG } from '../domain/nutrition';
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

/**
 * Клетчатка — только если есть надёжные данные (упаковка или справочник для простого продукта). Неизвестное не показываем
 * и не считаем нулём; если известна не для всех продуктов набора — «не менее».
 */
/**
 * 1.21.1: клетчатку показываем только когда она известна для всего, что в сумме. Неполная сумма («не менее 1 г»)
 * выглядит как нехватка, хотя у части продуктов клетчатка просто не указана: такую не показываем вовсе.
 */
export function FiberLine({ fiber, partial, estimated }: { fiber: number | null; partial?: boolean; estimated?: boolean }) {
  if (fiber == null || partial) return null;
  // 1.45: подпись различает данные производителя и справочную оценку; неизвестная или неполная — не показывается вовсе
  return (
    <p className="tiny muted" style={{ margin: '6px 0 0' }}>
      {estimated ? <>Клетчатка: около {fmtG(fiber)} (оценка по справочным таблицам)</> : <>Клетчатка: {fmtG(fiber)} (по данным производителя)</>}
    </p>
  );
}

export const shortName = (p: Product) => displayName(p);

export function Bar({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return <div className="bar" role="progressbar" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={Math.round(max)}><i style={{ width: `${pct}%` }} /></div>;
}
