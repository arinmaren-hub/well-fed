import { useMemo, useState } from 'react';
import { useStore } from '../app/store';
import { currentMeal } from '../app/actions';
import { MEAL_LABEL } from '../domain/targets';
import type { ComboItem, MealType } from '../domain/types';
import { completeMeal, rescore } from '../recommend/complete';
import type { Combo } from '../recommend/engine';
import { shortName } from './common';
import { Sheet } from './Sheet';
import { VariantCard } from './VariantCard';

const MEALS: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];

/** «А с чем сочетать?»: одно лучшее сочетание с выбранным, остальные — через «А что ещё?». */
export function CompleteSheet({ anchors, onClose, onlyStore, note }: { anchors: ComboItem[]; onClose: () => void; onlyStore?: string; note?: string }) {
  const { ctx, product } = useStore();
  const [meal, setMeal] = useState<MealType>(() => { const m = currentMeal(); return m; });
  const [seed, setSeed] = useState(0);
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [edited, setEdited] = useState<Combo | null>(null);
  const r = useMemo(() => {
    const c = ctx();
    const scoped = onlyStore ? { ...c, products: c.products.filter((p) => p.store === onlyStore || anchors.some((a) => a.productId === p.id)) } : c;
    return completeMeal(scoped, anchors, { meal, seed, excludeKeys: seen });
  }, [ctx, anchors, meal, seed, seen, onlyStore]);
  const best = edited ?? r.combos[0];
  const names = anchors.map((a) => product(a.productId)).filter(Boolean).map((p) => shortName(p!)).join(', ');

  return (
    <Sheet title="А с чем сочетать?" onClose={onClose}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>Выбрано: {names}. Порцию выбранного не меняю.</p>
        <div className="chips" role="group" aria-label="Приём пищи">
          {MEALS.map((m) => <button key={m} className="chip" aria-pressed={meal === m} onClick={() => { setMeal(m); setEdited(null); setSeen(new Set()); }}>{MEAL_LABEL[m]}</button>)}
        </div>
        {r.dropped.length > 0 && <p className="note" style={{ margin: 0 }}>Не включила (не подходит под твои ограничения): {r.dropped.join(', ')}.</p>}
        {r.note && <p className="tip" style={{ margin: 0 }}>{r.note}</p>}
        {best && (
          <VariantCard key={best.key} combo={best} meal={meal}
            onAnother={() => { setEdited(null); setSeen((s) => new Set([...s, best.key])); setSeed((x) => x + 1); }}
            onChange={(items) => setEdited(rescore(ctx(), items, meal))} />
        )}
        {note && <p className="tiny muted" style={{ margin: 0 }}>{note}</p>}
      </div>
    </Sheet>
  );
}
