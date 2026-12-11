// Количество в бытовых мерах: «1 ломтик» с толщиной, «2 ч. л.», «половина горсти». Одна мера по умолчанию,
// остальные — короткими кнопками; размер (тонкий/обычный/толстый, без горки/с горкой) — только где он важен.
import type { Product } from '../domain/types';
import { artFor, VisualChoice } from './PortionArt';
import { baseUnits, householdLabel, householdStep, sizeVariants, type HouseholdUnit } from '../domain/householdUnits';

export interface HouseholdAmount { unitId: string; count: number }

export function HouseholdPicker({ units, value, onChange, onOther, otherLabel = 'Долей упаковки', p }: { units: HouseholdUnit[]; value: HouseholdAmount; onChange: (v: HouseholdAmount) => void; onOther?: () => void; otherLabel?: string; p?: Product }) {
  const unit = units.find((x) => x.id === value.unitId) ?? units[0];
  const base = unit.sizeOf ?? unit.id;
  const sizes = sizeVariants(units, base);
  const step = householdStep(unit);
  const allBases = baseUnits(units);
  // Орехи: «немного / полгорсти / горсть» — картинками, остальные меры (штуки) — кнопками
  const NUT_LABEL: Record<string, string> = { few: 'Немного', half_handful: 'Полгорсти', handful: 'Горсть' };
  const nutVis = p ? allBases.filter((x) => x.id in NUT_LABEL && artFor(p, x.id)).sort((a, b) => a.grams - b.grams) : [];
  const showNuts = nutVis.length > 1 && sizes.length === 0;
  const bases = showNuts ? allBases.filter((x) => !nutVis.includes(x)) : allBases;
  return (
    <div className="stack" style={{ gap: 8 }} data-testid="household">
      <div className="row wrap" style={{ gap: 6 }}>
        <div className="qty" aria-label="Сколько">
          <button aria-label="Меньше" onClick={() => onChange({ ...value, count: Math.max(step, value.count - step) })}>−</button>
          <span>{householdLabel(unit, value.count)}</span>
          <button aria-label="Больше" onClick={() => onChange({ ...value, count: Math.min(30, value.count + step) })}>+</button>
        </div>
      </div>
      {/* 1.25.1: размер — картинками (хлеб, сыр, масло, ложки), если для продукта есть рисунок; иначе подписями */}
      {sizes.length > 0 && p && sizes.every((x) => artFor(p, x.id)) ? (
        <VisualChoice p={p} opts={sizes.map((x) => ({ id: x.id, label: x.sizeLabel ?? 'Обычный', grams: x.grams }))} value={unit.id} onPick={(id) => onChange({ ...value, unitId: id })} unit={p.unit === 'ml' ? 'мл' : 'г'} />
      ) : sizes.length > 0 && (
        <div className="segmented" role="group" aria-label="Размер">
          {sizes.map((x) => <button key={x.id} aria-pressed={x.id === unit.id} onClick={() => onChange({ ...value, unitId: x.id })}>{x.sizeLabel}</button>)}
        </div>
      )}
      {showNuts && p && (
        <VisualChoice p={p} opts={nutVis.map((x) => ({ id: x.id, label: NUT_LABEL[x.id], grams: x.grams }))} value={nutVis.some((x) => x.id === unit.id) ? unit.id : ''} onPick={(id) => onChange({ unitId: id, count: 1 })} unit="г" />
      )}
      {((showNuts ? bases.length > 0 : bases.length > 1) || onOther) && (
        <div className="chips wrap" role="group" aria-label="Мера">
          {(showNuts ? bases.length > 0 : bases.length > 1) && bases.map((x) => <button key={x.id} className="chip" aria-pressed={base === x.id} onClick={() => onChange({ unitId: x.id, count: 1 })}>{x.forms[0].replace(/ \(.*\)$/, '')}</button>)}
          {onOther && <button className="chip" onClick={onOther}>{otherLabel}</button>}
        </div>
      )}
    </div>
  );
}
