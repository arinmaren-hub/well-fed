import { useState } from 'react';
import { addToShopping } from '../domain/shopping';
import { logCombo } from '../app/actions';
import { useStore } from '../app/store';
import { nutrientsFor, portionLabel } from '../domain/nutrition';
import { dislike, notToday, toggleFavorite } from '../domain/prefs';
import { todayISO } from '../domain/dates';
import type { ComboItem, MealType } from '../domain/types';
import { TIER_LABEL, type Combo, type Tier } from '../recommend/engine';
import { alternativesFor } from '../recommend/planner';
import { markUnavailable, portionChoices, replaceComponent } from '../recommend/complete';
import { FiberLine, Macros, shortName } from './common';
import { fiberEstimated } from '../domain/foodGroups';
import { Icon } from './Icon';
import { HeatingInfo } from './ProductSheet';
import { Sheet } from './Sheet';
import { Hint } from './Hint';
import { arinaNote, isSweet, markHint, markPhrase, phraseReady, PHRASES } from '../domain/personal';

export function VariantCard({ combo, tier, meal, onAnother, onChange }: {
  combo: Combo; tier?: Tier; meal: MealType; onAnother?: () => void; onChange?: (items: ComboItem[]) => void;
}) {
  const { product, update, toast, ctx, data, commit } = useStore();
  const [details, setDetails] = useState(false);
  const [replaceIdx, setReplaceIdx] = useState<number | null>(null);
  const [dislikeMode, setDislikeMode] = useState<false | 'today' | 'never'>(false);
  const [more, setMore] = useState(false);
  const [itemMenu, setItemMenu] = useState<string | null>(null);
  const [portionFor, setPortionFor] = useState<string | null>(null);
  const [rejected, setRejected] = useState<Set<string>>(new Set()); // «Хочу другое» — только в этом варианте, не вкус
  const replaceAt = (k: number, extra: Set<string>, unavailable?: Set<string>) => {
    if (!onChange) return;
    const c = ctx();
    const r = replaceComponent({ ...c, unavailable: new Set([...(c.unavailable ?? []), ...(unavailable ?? [])]) }, combo.items, k, meal, new Set([...rejected, ...extra]));
    onChange(r.items);
    if (r.note) toast(r.note);
  };

  const items = combo.items.map((i) => ({ i, p: product(i.productId)! })).filter((x) => x.p);
  const ids = combo.items.map((i) => i.productId);
  const menuItem = items.find(({ p }) => p.id === itemMenu);
  const portionItem = items.find(({ p }) => p.id === portionFor);
  const allFav = ids.every((id) => data.prefs.favorites.includes(id));
  const [logged, setLogged] = useState(false); // защита от двойного нажатия: один вариант записывается один раз
  const logIt = () => {
    if (logged) return;
    setLogged(true);
    // Тёплая фраза только по факту: всё из дома или всё из любимого. Каждая не чаще раза в 3 дня.
    const fromHome = items.length >= 2 && items.every(({ p }) => combo.fromFridge.includes(p.id));
    const phrase = fromHome && phraseReady(data, 'fromHome') ? 'fromHome' as const : allFav && phraseReady(data, 'loved') ? 'loved' as const : null;
    // 1.21.3: съеденное по подсказке учится слабее, чем выбранное самим человеком (logCombo, источник 'accepted'), и один раз
    if (phrase) update((d) => markPhrase(d, phrase));
    commit((d) => logCombo(d, combo.items, meal, product, todayISO(), 'accepted'), phrase ? `Записала. ${PHRASES[phrase]}` : undefined, `combo:${todayISO()}:${meal}:${combo.key}`);
    // Пасхалка от Арины: только когда человек сам выбрал сладкое
    if (items.some(({ p }) => isSweet(p))) { const r = arinaNote(data); if (r) { update((d) => ({ ...d, personal: r.next.personal })); } }
  };
  const toShopping = () => { update((d) => addToShopping(d, combo.items.filter((i) => !combo.fromFridge.includes(i.productId)))); toast('Добавлено в список покупок'); };
  const toggleFav = () => { update((d) => ({ ...d, prefs: ids.reduce((pr, id) => (allFav || !pr.favorites.includes(id) ? toggleFavorite(pr, id) : pr), d.prefs) })); toast(allFav ? 'Убрала из любимого' : 'Запомнила на будущее'); };
  const hot = items.filter((x) => x.p.heating !== 'none');

  return (
    <article className="variant">
      {tier && <div className="tier">{TIER_LABEL[tier]}</div>}
      <div className="row between" style={{ alignItems: 'baseline' }}>
        <h3 style={{ fontSize: 17 }}>{Math.round(combo.kcal)} ккал · {Math.round(combo.protein)} г белка</h3>
        <div className="row" style={{ gap: 6, alignItems: 'center' }}>
          {combo.approximate && <span className="badge approximate">приблизительно</span>}
          <button className={`fav-btn${allFav ? ' on' : ''}`} aria-pressed={allFav} aria-label={allFav ? 'Убрать из любимого' : 'Добавить в любимое'} title={allFav ? 'В избранном: буду предлагать чаще' : 'В избранное: буду предлагать чаще'}
            onClick={toggleFav}><Icon name="heart" filled={allFav} /></button>
        </div>
      </div>
      <ul>
        {items.map(({ i, p }) => (
          <li key={p.id} className="variant-item">
            {onChange && (
              <button className="remove-item" aria-label={`Действия с «${shortName(p)}»`} title="Нет в наличии, другое, порция"
                onClick={() => setItemMenu(p.id)}>⋯</button>
            )}
            <span>
              {shortName(p)} <span className="muted small">{portionLabel(p, i.grams)}</span>
              {combo.fromFridge.includes(p.id) && <> <span className="badge home">есть дома</span></>}
            </span>
          </li>
        ))}
      </ul>
      {combo.optional && onChange && product(combo.optional.item.productId) && !ids.includes(combo.optional.item.productId) && (
        <p className="optional small muted" style={{ margin: '6px 0 0', display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="grow">{combo.optional.text}</span>
          <button className="btn ghost small" aria-label={`Добавить: ${shortName(product(combo.optional.item.productId)!)}`}
            onClick={() => onChange([...combo.items, combo.optional!.item])}>＋</button>
        </p>
      )}
      {onChange && items.length > 1 && <Hint id="swap" />}
      <ul className="reasons">{combo.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      {combo.warnings.map((w) => <p key={w} className="note" style={{ marginTop: 8 }}>{w}</p>)}

      {details && (
        <div className="stack" style={{ marginTop: 10 }}>
          <Macros n={{ kcal: combo.kcal, protein: combo.protein, fat: combo.fat, carbs: combo.carbs, fiber: combo.fiber }} />
          <FiberLine fiber={combo.fiber} partial={combo.fiberPartial} estimated={fiberEstimated(items.map((x) => x.p))} />
          {hot.map(({ p }) => <HeatingInfo key={p.id} p={p} />)}
        </div>
      )}

      <div className="stack" style={{ marginTop: 12 }}>
        <div className="grid2">
          <button className="btn" onClick={logIt} disabled={logged}><Icon name="check" />{logged ? 'Записала' : 'Съедено'}</button>
          {!items.some(({ p }) => p.venue) && <button className="btn secondary" onClick={toShopping}>В список покупок</button>}
        </div>
        <div className="row wrap">
          {onAnother && <button className="btn ghost small" onClick={onAnother}><Icon name="swap" />А что ещё?</button>}
          {/* 1.21.1: «КБЖУ подробно» — в меню «Ещё…»; на карточке видно, только пока раскрыто (чтобы было чем свернуть) */}
          {details && <button className="btn ghost small" onClick={() => setDetails(false)}>Скрыть КБЖУ</button>}
          <button className="btn ghost small" onClick={() => setMore(true)}>Ещё…</button>
        </div>
      </div>

      {more && (
        <Sheet title="Что сделать с вариантом" onClose={() => setMore(false)}>
          <div className="stack">
            <Action title="КБЖУ подробно" hint="Белки, жиры, углеводы и источник данных по каждому продукту."
              onClick={() => { setMore(false); setDetails(true); }} />
            {onChange && (
              <Action title="Хочу другое" hint={items.length > 1 ? `Например, заменить «${shortName(items[items.length - 1].p)}» на похожее. Остальное в варианте останется.` : 'Подберу похожий продукт с близкой калорийностью.'}
                onClick={() => { setMore(false); setReplaceIdx(0); }} />
            )}
            <Action title="Сегодня не хочется" hint="Сегодня не буду предлагать этот продукт. Завтра он снова может появиться, на обучение это не влияет."
              onClick={() => { setMore(false); setDislikeMode('today'); }} />
            <Action title="Не предлагать это" hint="Уберу продукт из рекомендаций насовсем. Вернуть можно в настройках."
              onClick={() => { setMore(false); setDislikeMode('never'); }} />
            <Action title="Добавить в список покупок" hint="Продукты, которых нет дома, попадут в список покупок (он есть в «Магазине»)."
              onClick={() => { setMore(false); toShopping(); }} />
          </div>
        </Sheet>
      )}

      {menuItem && onChange && (() => {
        const { p } = menuItem;
        const k = combo.items.findIndex((x) => x.productId === p.id);
        const home = combo.fromFridge.includes(p.id);
        return (
          <Sheet title={shortName(p)} onClose={() => setItemMenu(null)}>
            <div className="stack">
              {!home && (
                <Action title={p.venue ? 'Нет в наличии' : 'Нет в магазине'} hint="Заменю только это. До конца визита не буду это предлагать; на вкусы не влияет."
                  onClick={() => {
                    const prev = data.availability;
                    update((d) => markHint(markUnavailable(d, p.store, p.id), 'swap'));
                    setItemMenu(null);
                    replaceAt(k, new Set(), new Set([p.id]));
                    toast('Отметила: сейчас нет в наличии', () => update((d) => ({ ...d, availability: prev })));
                  }} />
              )}
              <Action title="Хочу другое" hint="Заменю только это на подходящее к остальному. Остальное в варианте не изменится."
                onClick={() => { setItemMenu(null); setRejected((s) => new Set([...s, p.id])); update((d) => markHint(d, 'swap')); replaceAt(k, new Set([p.id])); }} />
              <Action title="Изменить порцию" hint={`Сейчас ${portionLabel(p, combo.items[k].grams)}. Пересчитаю КБЖУ.`}
                onClick={() => { setItemMenu(null); setPortionFor(p.id); }} />
              {items.length > 1 && (
                <button className="product" style={{ border: 0, textAlign: 'left', cursor: 'pointer', width: '100%' }} aria-label={`Убрать «${shortName(p)}» из варианта`}
                  onClick={() => { setItemMenu(null); onChange(combo.items.filter((x) => x.productId !== p.id)); toast(`Без «${shortName(p)}»`); }}>
                  <div className="grow"><div className="name">Убрать</div><div className="meta">Без этого продукта; остальное останется.</div></div>
                </button>
              )}
            </div>
          </Sheet>
        );
      })()}

      {portionItem && onChange && (
        <Sheet title={`Порция: ${shortName(portionItem.p)}`} onClose={() => setPortionFor(null)}>
          <div className="chips wrap" role="group" aria-label="Порция">
            {portionChoices(portionItem.p).map((g) => {
              const cur = combo.items.find((x) => x.productId === portionItem.p.id)!.grams;
              return <button key={g} className="chip" aria-pressed={cur === g} onClick={() => { onChange(combo.items.map((x) => (x.productId === portionItem.p.id ? { ...x, grams: g } : x))); setPortionFor(null); }}>
                {portionLabel(portionItem.p, g)} · {Math.round(nutrientsFor(portionItem.p, g).kcal)} ккал
              </button>;
            })}
          </div>
        </Sheet>
      )}

      {replaceIdx != null && onChange && (
        <Sheet title="Какой продукт поменять?" onClose={() => setReplaceIdx(null)}>
          <div className="segmented" role="group" aria-label="Что заменить">
            {items.map(({ p }, k) => <button key={p.id} aria-pressed={replaceIdx === k} onClick={() => setReplaceIdx(k)}>{shortName(p).slice(0, 18)}</button>)}
          </div>
          <div className="stack" style={{ marginTop: 12 }}>
            <p className="small muted" style={{ margin: 0 }}>Выбери замену: остальное в варианте не изменится.</p>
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
        <Sheet title={dislikeMode === 'today' ? 'Что сегодня не хочется?' : 'Что не предлагать?'} onClose={() => setDislikeMode(false)}>
          <p className="small muted">{dislikeMode === 'today' ? 'До конца дня не буду это предлагать.' : 'Этот продукт больше не появится в рекомендациях. Вернуть можно в настройках.'}</p>
          <div className="stack">
            {items.map(({ p }) => (
              <button key={p.id} className="btn ghost block" onClick={() => {
                const mode = dislikeMode;
                const prev = data.prefs;
                update((d) => ({ ...d, prefs: mode === 'today' ? notToday(d.prefs, p.id, todayISO()) : dislike(d.prefs, p.id) }));
                setDislikeMode(false);
                toast(mode === 'today' ? 'Поняла, сегодня не предлагаю' : 'Поняла, больше не предлагаю', () => update((d) => ({ ...d, prefs: { ...d.prefs, disliked: prev.disliked, notToday: prev.notToday, favorites: prev.favorites } })));
                onAnother?.();
              }}>{shortName(p)}</button>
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
