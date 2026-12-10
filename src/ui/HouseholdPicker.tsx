// Количество в бытовых мерах: «1 ломтик» с толщиной, «2 ч. л.», «половина горсти». Одна мера по умолчанию,
// остальные — короткими кнопками; размер (тонкий/обычный/толстый, без горки/с горкой) — только где он важен.
import { baseUnits, householdLabel, householdStep, sizeVariants, type HouseholdUnit } from '../domain/householdUnits';

export interface HouseholdAmount { unitId: string; count: number }

export function HouseholdPicker({ units, value, onChange, onOther, otherLabel = 'Долей упаковки' }: { units: HouseholdUnit[]; value: HouseholdAmount; onChange: (v: HouseholdAmount) => void; onOther?: () => void; otherLabel?: string }) {
  const unit = units.find((x) => x.id === value.unitId) ?? units[0];
  const base = unit.sizeOf ?? unit.id;
  const sizes = sizeVariants(units, base);
  const step = householdStep(unit);
  const bases = baseUnits(units);
  return (
    <div className="stack" style={{ gap: 8 }} data-testid="household">
      <div className="row wrap" style={{ gap: 6 }}>
        <div className="qty" aria-label="Сколько">
          <button aria-label="Меньше" onClick={() => onChange({ ...value, count: Math.max(step, value.count - step) })}>−</button>
          <span>{householdLabel(unit, value.count)}</span>
          <button aria-label="Больше" onClick={() => onChange({ ...value, count: Math.min(30, value.count + step) })}>+</button>
        </div>
      </div>
      {sizes.length > 0 && (
        <div className="segmented" role="group" aria-label="Размер">
          {sizes.map((x) => <button key={x.id} aria-pressed={x.id === unit.id} onClick={() => onChange({ ...value, unitId: x.id })}>{x.sizeLabel}</button>)}
        </div>
      )}
      {(bases.length > 1 || onOther) && (
        <div className="chips wrap" role="group" aria-label="Мера">
          {bases.length > 1 && bases.map((x) => <button key={x.id} className="chip" aria-pressed={base === x.id} onClick={() => onChange({ unitId: x.id, count: 1 })}>{x.forms[0].replace(/ \(.*\)$/, '')}</button>)}
          {onOther && <button className="chip" onClick={onOther}>{otherLabel}</button>}
        </div>
      )}
    </div>
  );
}
