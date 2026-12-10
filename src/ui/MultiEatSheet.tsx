// Несколько продуктов из холодильника — одним приёмом пищи: йогурт и мандарин записываются вместе.
// Списание — как везде (logCombo): из холодильника, по сроку, с точной отменой. Сам выбор ничего не записывает.
import { useState } from 'react';
import { currentMeal, logCombo } from '../app/actions';
import { useStore } from '../app/store';
import { produceAmount, produceModel } from '../domain/naturalUnits';
import { nutrientsFor, unitLabel } from '../domain/nutrition';
import { MEAL_LABEL } from '../domain/targets';
import type { ComboItem, FridgeItem, MealType, Product } from '../domain/types';
import { shortName } from './common';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

const PARTS = [{ k: 1, label: 'Всё' }, { k: 0.5, label: 'Половина' }, { k: 0.25, label: 'Четверть' }];

/** Сколько съесть по умолчанию: свежее — одну штуку (порцию), упаковку — целиком (что осталось). */
export function defaultPortion(f: FridgeItem, p: Product): { units?: number; part?: number } {
  const m = produceModel(p);
  if (m) return { units: Math.max(m.step, Math.min(1, f.remainingGrams / m.unitGrams)) };
  return { part: 1 };
}

export function portionGrams(f: FridgeItem, p: Product, v: { units?: number; part?: number }): number {
  const m = produceModel(p);
  if (m && v.units != null) return Math.max(1, Math.min(f.remainingGrams, Math.round(v.units * m.unitGrams)));
  return Math.max(1, Math.round(f.remainingGrams * (v.part ?? 1)));
}

export function MultiEatSheet({ itemIds, onClose, onDone, onRemove }: { itemIds: string[]; onClose: () => void; onDone: () => void; onRemove: (id: string) => void }) {
  const { data, product, commit } = useStore();
  const rows = itemIds.map((id) => data.fridge.find((f) => f.id === id)).filter((f): f is FridgeItem => !!f && !!product(f.productId));
  const [portions, setPortions] = useState<Record<string, { units?: number; part?: number }>>({});
  const [meal, setMeal] = useState<MealType>(currentMeal());
  const get = (f: FridgeItem) => portions[f.id] ?? defaultPortion(f, product(f.productId)!);
  const set = (f: FridgeItem, v: { units?: number; part?: number }) => setPortions((s) => ({ ...s, [f.id]: v }));
  const items: ComboItem[] = rows.map((f) => ({ productId: f.productId, grams: portionGrams(f, product(f.productId)!, get(f)) }));
  const kcal = items.reduce((s, i) => s + nutrientsFor(product(i.productId)!, i.grams).kcal, 0);

  const record = () => {
    const names = rows.map((f) => shortName(product(f.productId)!).toLowerCase()).join(', ');
    commit((d) => logCombo(d, items, meal, product), `Записала вместе: ${names}`, `multi:${items.map((i) => `${i.productId}x${i.grams}`).join(',')}:${meal}`);
    onDone();
  };

  const footer = rows.length > 0 ? (
    <div className="stack" style={{ gap: 8 }}>
      <div className="segmented" role="group" aria-label="Приём пищи">
        {(Object.keys(MEAL_LABEL) as MealType[]).map((m) => <button key={m} aria-pressed={meal === m} onClick={() => setMeal(m)}>{MEAL_LABEL[m]}</button>)}
      </div>
      <button className="btn block" data-testid="multi-eat-record" onClick={record}><Icon name="check" />Записать вместе · ≈ {Math.round(kcal)} ккал</button>
    </div>
  ) : undefined;

  return (
    <Sheet title="Один приём" onClose={onClose} footer={footer}>
      <div className="stack">
        {!rows.length && <p className="empty">Ничего не выбрано.</p>}
        {rows.map((f) => {
          const p = product(f.productId)!;
          const m = produceModel(p);
          const v = get(f);
          const g = portionGrams(f, p, v);
          const label = m ? produceAmount(p, g, m) ?? `${g} г` : `${g} ${unitLabel(p)}`;
          const maxUnits = m ? Math.max(m.step, Math.floor((f.remainingGrams / m.unitGrams) / m.step) * m.step) : 0;
          return (
            <div key={f.id} className="product" data-testid="multi-eat-row">
              <div className="grow">
                <div className="name">{shortName(p)}</div>
                <div className="meta">{m ? `Дома: ${produceAmount(p, f.remainingGrams, m)}` : `Осталось ${Math.round(f.remainingGrams)} ${unitLabel(p)}`} · {Math.round(nutrientsFor(p, g).kcal)} ккал</div>
                <div className="row wrap" style={{ marginTop: 8 }}>
                  {m ? (
                    <div className="qty" aria-label="Сколько съедено">
                      <button aria-label="Меньше" onClick={() => set(f, { units: Math.max(m.step, (v.units ?? 1) - m.step) })}>−</button>
                      <span>{label}</span>
                      <button aria-label="Больше" onClick={() => set(f, { units: Math.min(maxUnits, (v.units ?? 1) + m.step) })}>+</button>
                    </div>
                  ) : (
                    <div className="segmented" role="group" aria-label={`Сколько съедено: ${shortName(p)}`} style={{ padding: 3 }}>
                      {PARTS.filter((x) => x.k === 1 || f.remainingGrams * x.k >= 20).map((x) => <button key={x.k} aria-pressed={(v.part ?? 1) === x.k} onClick={() => set(f, { part: x.k })}>{x.label}</button>)}
                    </div>
                  )}
                </div>
              </div>
              <button className="icon-btn" aria-label={`Не включать «${shortName(p)}»`} onClick={() => onRemove(f.id)}><Icon name="close" /></button>
            </div>
          );
        })}
        <p className="tiny muted" style={{ margin: 0 }}>Запишу всё одним приёмом и спишу из холодильника. Остаток упаковок останется дома.</p>
      </div>
    </Sheet>
  );
}
