import { useState } from 'react';
import { logCombo } from '../app/actions';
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
  const [more, setMore] = useState(false);
  const items = combo.items.map((i) => ({ i, p: product(i.productId)! })).filter((x) => x.p);
  const ids = combo.items.map((i) => i.productId);
  const allFav = ids.every((id) => data.prefs.favorites.includes(id));
  const [logged, setLogged] = useState(false); // защита от двойного нажатия: один вариант записывается один раз
  const logIt = () => { if (logged) return; setLogged(true); update((d) => logCombo(d, combo.items, meal, product)); toast(`${MEAL_LABEL[meal]} записан`); };
  const toShopping = () => { update((d) => ({ ...d, shoppingExtra: [...d.shoppingExtra, ...combo.items.filter((i) => !combo.fromFridge.includes(i.productId))] })); toast('Добавлено в список покупок'); };
  const toggleFav = () => { update((d) => ({ ...d, prefs: ids.reduce((pr, id) => (allFav || !pr.favorites.includes(id) ? toggleFavorite(pr, id) : pr), d.prefs) })); toast(allFav ? 'Убрано из избранного' : 'В избранном — буду предлагать чаще'); };
  const hot = items.filter((x) => x.p.heating !== 'none');

  return (
    <article className="variant">
      {tier && <div className="tier">{TIER_LABEL[tier]}</div>}
      <div className="row between" style={{ alignItems: 'baseline' }}>
        <h3 style={{ fontSize: 17 }}>{Math.round(combo.kcal)} ккал · {Math.round(combo.protein)} г белка</h3>
        <div className="row" style={{ gap: 6, alignItems: 'center' }}>
          {combo.approximate && <span className="badge approximate">приблизительно</span>}
          <button className={`fav-btn${allFav ? ' on' : ''}`} aria-pressed={allFav} aria-label={allFav ? 'Убрать из избранного' : 'Добавить в избранное'} title={allFav ? 'В избранном — буду предлагать чаще' : 'В избранное — буду предлагать чаще'}
            onClick={toggleFav}><Icon name="heart" filled={allFav} /></button>
        </div>
      </div>
      <ul>
        {items.map(({ i, p }) => (
          <li key={p.id} className="variant-item">
            {onChange && items.length > 1 && (
              <button className="remove-item" aria-label={`Убрать «${shortName(p)}» из варианта`} title="Не хочу это сейчас"
                onClick={() => { onChange(combo.items.filter((x) => x.productId !== p.id)); toast(`Без «${shortName(p)}»`); }}>×</button>
            )}
            <span>
              {shortName(p)} <span className="muted small">— {portionLabel(p, i.grams)}</span>
              {combo.fromFridge.includes(p.id) && <> <span className="badge home">есть дома</span></>}
            </span>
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
            <button className="btn" onClick={logIt} disabled={logged}><Icon name="check" />{logged ? 'Записано' : 'Съел'}</button>
            {!items.some(({ p }) => p.venue) && <button className="btn secondary" onClick={toShopping}>В список покупок</button>}
          </div>
        )}
        <div className="row wrap">
          {onAnother && <button className="btn ghost small" onClick={onAnother}><Icon name="swap" />Другой вариант</button>}
          <button className="btn ghost small" onClick={() => setDetails((v) => !v)}>{details ? 'Скрыть КБЖУ' : 'Подробнее о КБЖУ'}</button>
          <button className="btn ghost small" onClick={() => setMore(true)}>Ещё…</button>
        </div>
      </div>

      {more && (
        <Sheet title="Что сделать с вариантом" onClose={() => setMore(false)}>
          <div className="stack">
            {onChange && (
              <Action title="Поменять один продукт" hint={items.length > 1 ? `Например, заменить «${shortName(items[items.length - 1].p)}» на похожее. Остальное в варианте останется.` : 'Подберу похожий продукт с близкой калорийностью.'}
                onClick={() => { setMore(false); setReplaceIdx(0); }} />
            )}
            <Action title="Не нравится продукт" hint="Уберу его из рекомендаций и больше не буду предлагать. Вернуть можно в настройках."
              onClick={() => { setMore(false); setDislikeMode(true); }} />
            <Action title="Добавить в список покупок" hint="Продукты, которых нет дома, попадут в список покупок (он есть в «Магазине»)."
              onClick={() => { setMore(false); toShopping(); }} />
            {!chosenState && (
              <Action title="Я это уже съел" hint="Запишу в дневник на сегодня."
                onClick={() => { setMore(false); logIt(); }} />
            )}
          </div>
        </Sheet>
      )}

      {replaceIdx != null && onChange && (
        <Sheet title="Какой продукт поменять?" onClose={() => setReplaceIdx(null)}>
          <div className="segmented" role="group" aria-label="Что заменить">
            {items.map(({ p }, k) => <button key={p.id} aria-pressed={replaceIdx === k} onClick={() => setReplaceIdx(k)}>{shortName(p).slice(0, 18)}</button>)}
          </div>
          <div className="stack" style={{ marginTop: 12 }}>
            <p className="small muted" style={{ margin: 0 }}>Выбери замену — остальное в варианте не изменится.</p>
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

function Action({ title, hint, onClick }: { title: string; hint: string; onClick: () => void }) {
  return (
    <button className="product" style={{ border: 0, textAlign: 'left', cursor: 'pointer', width: '100%' }} onClick={onClick}>
      <div className="grow"><div className="name">{title}</div><div className="meta">{hint}</div></div>
    </button>
  );
}
