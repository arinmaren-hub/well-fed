// Несколько продуктов из холодильника — одним приёмом пищи: йогурт и мандарин записываются вместе.
// Списание — как везде (logCombo): из холодильника, по сроку, с точной отменой. Сам выбор ничего не записывает.
import { useState } from 'react';
import { currentMeal, logCombo } from '../app/actions';
import { useStore } from '../app/store';
import { produceAmount, produceModel } from '../domain/naturalUnits';
import { nutrientsFor, unitLabel } from '../domain/nutrition';
import { MEAL_LABEL } from '../domain/targets';
import type { ComboItem, FridgeItem, MealType, Product } from '../domain/types';
import { groupUnits, type StockGroup } from '../domain/fridgeView';
import { shortName } from './common';
import { Icon } from './Icon';
import { Sheet } from './Sheet';
import { amountOpts, type DraftItem, type ResolveCtx } from '../domain/quickResolve';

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

/** 1.35.0: выбранное в холодильнике → быстрый ввод как одно блюдо (название, доля, остаток). Порции — граммами из выбора. */
export function multiDraft(items: ComboItem[], product: (id: string) => Product | undefined, data: ResolveCtx['data']): DraftItem[] {
  return items.flatMap((i, n) => {
    const p = product(i.productId);
    if (!p) return [];
    const opts = amountOpts(p, { data });
    const g = opts.find((o) => o.id === 'g' || o.id === 'ml') ?? opts[opts.length - 1];
    return [{ key: `m${Date.now().toString(36)}${n}`, raw: p.name, product: p, alternatives: [], opts, optId: g.id, count: g.id === 'g' || g.id === 'ml' ? i.grams : Math.max(0.5, Math.round((i.grams / g.grams) * 2) / 2) }];
  });
}

export function MultiEatSheet({ groups, onClose, onDone, onRemove, onAsDish }: { groups: StockGroup[]; onClose: () => void; onDone: () => void; onRemove: (key: string) => void; onAsDish?: (items: DraftItem[], meal: MealType) => void }) {
  const { product, commit, data } = useStore();
  // 1.21.7: строка — карточка холодильника (все партии продукта); остаток — сумма партий в единицах первой
  const rows = groups.filter((g) => !!product(g.lead.productId)).map((g) => {
    const p = product(g.lead.productId)!;
    const m = produceModel(p);
    const units = m ? groupUnits(g, product) : null;
    const f: FridgeItem = { ...g.lead, id: g.key, remainingGrams: m && units != null ? units * m.unitGrams : g.remainingGrams };
    return { f, g };
  });
  const [portions, setPortions] = useState<Record<string, { units?: number; part?: number }>>({});
  const [meal, setMeal] = useState<MealType>(currentMeal());
  const get = (f: FridgeItem) => portions[f.id] ?? defaultPortion(f, product(f.productId)!);
  const set = (f: FridgeItem, v: { units?: number; part?: number }) => setPortions((s) => ({ ...s, [f.id]: v }));
  const items: ComboItem[] = rows.map(({ f, g }) => ({ productId: f.productId, grams: portionGrams(f, product(f.productId)!, get(f)), lots: g.items.map((x) => x.id) }));
  const kcal = items.reduce((s, i) => s + nutrientsFor(product(i.productId)!, i.grams).kcal, 0);

  const record = () => {
    const names = rows.map(({ f }) => shortName(product(f.productId)!).toLowerCase()).join(', ');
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
        {rows.map(({ f }) => {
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
        {onAsDish && rows.length >= 2 && (
          <button className="link-btn" style={{ alignSelf: 'flex-start' }} data-testid="multi-as-dish" onClick={() => onAsDish(multiDraft(items, product, data), meal)}>Это одно блюдо: дать название, отметить, сколько съедено</button>
        )}
      </div>
    </Sheet>
  );
}
