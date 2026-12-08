import { useState } from 'react';
import { buy, logCombo } from '../app/actions';
import { useStore } from '../app/store';
import { nutrientsFor, portionLabel } from '../domain/nutrition';
import { chosen, dislike, toggleFavorite } from '../domain/prefs';
import { MEAL_LABEL } from '../domain/targets';
import type { ComboItem, MealType } from '../domain/types';
import { TIER_LABEL, type Combo, type Tier } from '../recommend/engine';
import { alternativesFor } from '../recommend/planner';
import { FiberLine, Macros, shortName } from './common';
import { Icon } from './Icon';
import { HeatingInfo } from './ProductSheet';
import { Sheet } from './Sheet';

export function VariantCard({ combo, tier, meal, onAnother, onChange }: {
  combo: Combo; tier?: Tier; meal: MealType; onAnother?: () => void; onChange?: (items: ComboItem[]) => void;
}) {
  const { product, update, toast, ctx, data } = useStore();
  const [details, setDetails] = useState(false);
  const [replaceIdx, setReplaceIdx] = useState<number | null>(null);
  const [dislikeMode, setDislikeMode] = useState(false);
  const [chosenState, setChosen] = useState(false);
  const items = combo.items.map((i) => ({ i, p: product(i.productId)! })).filter((x) => x.p);
  const ids = combo.items.map((i) => i.productId);
  const allFav = ids.every((id) => data.prefs.favorites.includes(id));
  const hot = items.filter((x) => x.p.heating !== 'none');

  return (
    <article className="variant">
      {tier && <div className="tier">{TIER_LABEL[tier]}</div>}
      <div className="row between" style={{ alignItems: 'baseline' }}>
        <h3 style={{ fontSize: 17 }}>{Math.round(combo.kcal)} ккал · {Math.round(combo.protein)} г белка</h3>
        {combo.approximate && <span className="badge approximate">приблизительно</span>}
      </div>
      <ul>
        {items.map(({ i, p }) => (
          <li key={p.id}>
            {shortName(p)} <span className="muted small">— {portionLabel(p, i.grams)}</span>
            {combo.fromFridge.includes(p.id) && <> <span className="badge home">есть дома</span></>}
          </li>
        ))}
      </ul>
      <ul className="reasons">{combo.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      {combo.warnings.map((w) => <p key={w} className="note" style={{ marginTop: 8 }}>{w}</p>)}

      {details && (
        <div className="stack" style={{ marginTop: 10 }}>
          <Macros n={{ kcal: combo.kcal, protein: combo.protein, fat: combo.fat, carbs: combo.carbs, fiber: combo.fiber }} />
          <FiberLine fiber={combo.fiber} partial={combo.fiberPartial} />
          {hot.map(({ p }) => <HeatingInfo key={p.id} p={p} />)}
        </div>
      )}

      <div className="stack" style={{ marginTop: 12 }}>
        {!chosenState ? (
          <button className="btn block" onClick={() => { setChosen(true); update((d) => ({ ...d, prefs: chosen(d.prefs, ids) })); }}>Выбрать этот вариант</button>
        ) : (
          <div className="grid2">
            <button className="btn" onClick={() => { update((d) => logCombo(d, combo.items, meal, product)); toast(`${MEAL_LABEL[meal]} записан`); }}><Icon name="check" />Съел</button>
            <button className="btn secondary" onClick={() => { update((d) => ({ ...d, shoppingExtra: [...d.shoppingExtra, ...combo.items.filter((i) => !combo.fromFridge.includes(i.productId))] })); toast('Добавлено в список покупок'); }}>В список покупок</button>
          </div>
        )}
        <div className="row wrap">
          {onAnother && <button className="btn ghost small" onClick={onAnother}><Icon name="swap" />Показать другой</button>}
          <button className="btn ghost small" onClick={() => setDetails((v) => !v)}>{details ? 'Скрыть КБЖУ' : 'Полное КБЖУ'}</button>
          {onChange && <button className="btn ghost small" onClick={() => setReplaceIdx(0)}>Заменить продукт</button>}
          <button className="btn ghost small" onClick={() => setDislikeMode(true)}>Не люблю продукт</button>
          <button className="btn ghost small" onClick={() => { update((d) => ({ ...d, prefs: ids.reduce((pr, id) => (allFav || !pr.favorites.includes(id) ? toggleFavorite(pr, id) : pr), d.prefs) })); toast(allFav ? 'Убрано из избранного' : 'Добавлено в избранное'); }}><Icon name="heart" />{allFav ? 'В избранном' : 'В избранное'}</button>
          <button className="btn ghost small" onClick={() => { update((d) => items.reduce((acc, { p }) => buy(acc, p, 1), d)); toast('Отмечено как купленное — продукты в холодильнике'); }}>Купить на потом</button>
          {!chosenState && <button className="btn ghost small" onClick={() => { update((d) => logCombo(d, combo.items, meal, product)); toast(`${MEAL_LABEL[meal]} записан`); }}>Отметить как съеденное</button>}
        </div>
      </div>

      {replaceIdx != null && onChange && (
        <Sheet title="Заменить продукт" onClose={() => setReplaceIdx(null)}>
          <div className="segmented" role="group" aria-label="Что заменить">
            {items.map(({ p }, k) => <button key={p.id} aria-pressed={replaceIdx === k} onClick={() => setReplaceIdx(k)}>{shortName(p).slice(0, 18)}</button>)}
          </div>
          <div className="stack" style={{ marginTop: 12 }}>
            {alternativesFor(ctx(), combo.items[replaceIdx], new Set(ids)).map((alt) => {
              const ap = product(alt.productId)!;
              const n = nutrientsFor(ap, alt.grams);
              return (
                <button key={alt.productId} className="product" style={{ border: 0, textAlign: 'left', cursor: 'pointer', width: '100%' }}
                  onClick={() => { onChange(combo.items.map((x, k) => (k === replaceIdx ? alt : x))); setReplaceIdx(null); }}>
                  <div className="grow"><div className="name">{shortName(ap)}</div><div className="meta">{portionLabel(ap, alt.grams)} · {Math.round(n.kcal)} ккал · {Math.round(n.protein)} г белка</div></div>
                </button>
              );
            })}
          </div>
        </Sheet>
      )}

      {dislikeMode && (
        <Sheet title="Что не нравится?" onClose={() => setDislikeMode(false)}>
          <p className="small muted">Этот продукт больше не появится в рекомендациях. Вернуть можно в настройках.</p>
          <div className="stack">
            {items.map(({ p }) => (
              <button key={p.id} className="btn ghost block" onClick={() => { update((d) => ({ ...d, prefs: dislike(d.prefs, p.id) })); setDislikeMode(false); toast('Понял, больше не предлагаю'); onAnother?.(); }}>{shortName(p)}</button>
            ))}
          </div>
        </Sheet>
      )}
    </article>
  );
}
