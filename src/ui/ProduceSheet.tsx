import { fiberEstimated } from '../domain/foodGroups';
import { useState } from 'react';
import { buy, currentMeal, logCombo } from '../app/actions';
import { useStore } from '../app/store';
import { expiryRef, todayISO } from '../domain/dates';
import { addProduce } from '../domain/fridge';
import { edibleFromGross, fmtCount, plural, produceAmount, produceModel, produceUnit, type ProduceModel } from '../domain/naturalUnits';
import { displayName, nutrientsFor } from '../domain/nutrition';
import { dislike, toggleFavorite } from '../domain/prefs';
import { addToShopping } from '../domain/shopping';
import { MEAL_LABEL } from '../domain/targets';
import type { ComboItem, FridgeItem, MealType, Product } from '../domain/types';
import { allergyVerdict, productAllergens } from '../domain/allergens';
import { storeName } from '../data/catalog';
import { CompleteSheet } from './CompleteSheet';
import { FiberLine, Macros } from './common';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

/**
 * 1.21.0: свежие овощи, фрукты, ягоды и зелень — самое простое действие в приложении.
 * Покупка: название, количество в естественных единицах, примерный вес, «Куплено» и «В корзину» / «В список покупок».
 * Еда: название, сколько есть дома, порция (можно половинку), «Съедено». Остальное — в «Подробнее».
 * Взвешивать ничего не нужно: вес штуки справочный, небольшая разница в размере не важна.
 */
export function ProduceSheet({ p, m, onClose, onAddToCart, mode: initialMode, lots }: { p: Product; m: ProduceModel; onClose: () => void; onAddToCart?: (grams: number) => void; mode?: 'buy' | 'eat'; lots?: FridgeItem[] }) {
  const { data, update, commit, toast, product } = useStore();
  const today = todayISO();
  const ref = expiryRef(today);
  // 1.21.7: из карточки холодильника — все её партии (в т. ч. другие варианты того же фрукта), в штуках этого продукта
  const lotIds = lots?.map((f) => f.id);
  const home = lots
    ? lots.reduce((s, f) => { const fresh = data.fridge.find((x) => x.id === f.id); const lp = fresh && product(fresh.productId); const lm = lp && produceModel(lp); return fresh && !(fresh.expiresAt && fresh.expiresAt < ref) ? s + (lm ? (fresh.remainingGrams / lm.unitGrams) * m.unitGrams : fresh.remainingGrams) : s; }, 0)
    : data.fridge.filter((f) => f.productId === p.id && f.remainingGrams > 0 && !(f.expiresAt && f.expiresAt < ref)).reduce((s, f) => s + f.remainingGrams, 0);
  // В магазине — сначала покупка; в остальных местах — запись съеденного
  const [mode, setMode] = useState<'buy' | 'eat'>(initialMode ?? (onAddToCart ? 'buy' : 'eat'));
  const last = [...data.diary].reverse().find((e) => e.productId === p.id && e.source !== 'skip' && (e.grams ?? 0) > 0)?.grams;
  const [eatUnits, setEatUnits] = useState(() => (last ? Math.max(m.step, Math.round(last / m.unitGrams / m.step) * m.step) : 1));
  // Покупка россыпью — штуками (по умолчанию 3) или примерно по 100 г; упаковками — по 1
  const looseByPiece = m.loose && m.kind === 'piece' && m.unitGrams >= 40;
  const [buyN, setBuyN] = useState(looseByPiece ? 3 : m.loose ? 2 : 1);
  const [exact, setExact] = useState<string | null>(null);
  const [meal, setMeal] = useState<MealType>(currentMeal());
  const [pair, setPair] = useState<ComboItem[] | null>(null);
  const edibleShare = produceUnit(p)?.edibleShare ?? 1;

  // ---- покупка
  const buyEdible = looseByPiece ? buyN * m.unitGrams : m.loose ? edibleFromGross(p, buyN * 100) : buyN * p.packageWeight;
  const buyGross = looseByPiece ? Math.round((buyN * m.unitGrams) / edibleShare) : m.loose ? buyN * 100 : buyN * p.packageWeight;
  const buyLabel = looseByPiece
    ? `${buyN} ${plural(buyN, m.forms)}`
    : m.loose
      ? `≈ ${buyN * 100} г`
      : `${buyN} ${plural(buyN, ['упаковка', 'упаковки', 'упаковок'])}`;
  const buyNote = looseByPiece || m.loose
    ? `примерно ${Math.round(buyGross / 10) * 10} г${m.loose && !looseByPiece ? `, ${produceAmount(p, buyEdible, m)}` : ''}`
    : `${p.packageWeight * buyN} г${m.packPieces && m.kind === 'piece' ? `, около ${m.packPieces * buyN} ${plural(m.packPieces * buyN, m.forms)}` : ''}`;
  const bought = () => {
    commit((d) => (m.loose
      ? { ...d, fridge: addProduce(d.fridge, p, today, looseByPiece ? { pieces: buyN } : { grossGrams: buyN * 100 }) }
      : buy(d, p, buyN)), `Дома: ${looseByPiece ? buyLabel : produceAmount(p, buyEdible, m) ?? buyLabel}`, `buyproduce:${p.id}:${buyN}`);
    onClose();
  };

  // ---- еда
  const eatGrams = exact != null ? Math.max(1, Number(exact) || 0) : Math.max(1, Math.round(eatUnits * m.unitGrams));
  const n = nutrientsFor(p, eatGrams);
  const eaten = () => {
    // Что есть дома — списывается оттуда (по сроку), иначе просто запись
    commit((d) => logCombo(d, [{ productId: p.id, grams: eatGrams, ...(lotIds ? { lots: lotIds } : {}) }], meal, (id) => (id === p.id ? p : product(id))), `Записала: ${produceAmount(p, eatGrams, m) ?? `${eatGrams} г`}`, `eat:${p.id}:${eatGrams}:${meal}`);
    onClose();
  };
  const eatLabel = produceAmount(p, eatGrams, m) ?? `${eatGrams} г`;
  const fav = data.prefs.favorites.includes(p.id);
  const al = productAllergens(p);
  const av = allergyVerdict(p, data.profile?.allergies ?? []);

  return (
    <Sheet title={displayName(p)} onClose={onClose}>
      <div className="stack">
        {mode === 'buy' ? (
          <>
            <div className="row between">
              <div className="qty"><button aria-label="Меньше" onClick={() => setBuyN((x) => Math.max(1, x - 1))}>−</button><span>{buyLabel}</span><button aria-label="Больше" onClick={() => setBuyN((x) => Math.min(40, x + 1))}>+</button></div>
            </div>
            <p className="small muted" style={{ margin: 0 }}>{buyNote}. Взвешивать не нужно.</p>
            <div className="grid2">
              <button className="btn" onClick={bought}><Icon name="check" />Куплено</button>
              {onAddToCart
                ? <button className="btn secondary" onClick={() => { onAddToCart(buyEdible); onClose(); }}><Icon name="cart" />В корзину</button>
                : <button className="btn secondary" onClick={() => { update((d) => addToShopping(d, [{ productId: p.id, grams: buyEdible }])); toast('Добавила в список покупок'); onClose(); }}><Icon name="cart" />В список покупок</button>}
            </div>
            <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setMode('eat')}>Уже съедено? Записать</button>
          </>
        ) : (
          <>
            {home > 0 && <p className="small muted" style={{ margin: 0 }}>Дома: {produceAmount(p, home, m)}</p>}
            <div className="row between">
              <div className="qty"><button aria-label="Меньше" onClick={() => { setExact(null); setEatUnits((x) => Math.max(m.step, x - m.step)); }}>−</button><span>{eatLabel}</span><button aria-label="Больше" onClick={() => { setExact(null); setEatUnits((x) => Math.min(40, x + m.step)); }}>+</button></div>
            </div>
            {m.kind === 'piece' && m.step < 1 && <p className="tiny muted" style={{ margin: 0 }}>Можно половинку: остаток останется дома.</p>}
            <button className="btn block" onClick={eaten}><Icon name="check" />Съедено</button>
            {/* Пришли записать съеденное («+») — покупка здесь лишняя */}
            {initialMode !== 'eat' && <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setMode('buy')}>Купить</button>}
          </>
        )}
        <details>
          <summary>Подробнее</summary>
          <div className="stack" style={{ marginTop: 8 }}>
            {mode === 'eat' && <Macros n={n} />}
            {mode === 'eat' && <FiberLine fiber={n.fiber} estimated={fiberEstimated([p])} />}
            <p className="tiny muted" style={{ margin: 0 }}>
              На 100 г: {p.per100.kcal ?? '—'} ккал · Б {p.per100.protein ?? '—'} · Ж {p.per100.fat ?? 'нет данных'} · У {p.per100.carbs ?? 'нет данных'}
            </p>
            {mode === 'eat' && (
              <label className="field">Точный вес, если хочется, г
                <input autoComplete="off" className="input" inputMode="numeric" value={exact ?? String(eatGrams)} onChange={(e) => setExact(e.target.value.replace(/\D/g, ''))} />
              </label>
            )}
            {mode === 'eat' && (
              <label className="field">Приём пищи
                <select className="input" value={meal} onChange={(e) => setMeal(e.target.value as MealType)}>
                  {(Object.keys(MEAL_LABEL) as MealType[]).map((x) => <option key={x} value={x}>{MEAL_LABEL[x]}</option>)}
                </select>
              </label>
            )}
            {(av.verdict === 'contains' || av.verdict === 'likely') && <p className="note" role="alert" style={{ margin: 0 }}>{av.verdict === 'contains' ? 'Содержит' : 'Судя по названию, вероятно содержит'}: {av.hits.join(', ')}: не подходит при твоей аллергии.</p>}
            <p className="small muted" style={{ margin: 0 }}>
              {al.declared.size ? <>Аллергены на карточке: {[...al.declared].join(', ')}. </> : null}
              Источник: {storeName(p.store)}{p.source ? `, ${p.source}` : ''}. Вес штуки и горсти — справочная оценка{m.kind === 'piece' ? ` (около ${fmtCount(m.unitGrams)} г)` : ''}.
            </p>
            <div className="row wrap">
              <button className="btn ghost small" onClick={() => setPair([{ productId: p.id, grams: Math.round(m.unitGrams) }])}>А с чем сочетать?</button>
              <button className="btn ghost small" onClick={() => update((d) => ({ ...d, prefs: toggleFavorite(d.prefs, p.id) }))}><Icon name="heart" filled={fav} />{fav ? 'В любимом' : 'В любимое'}</button>
              <button className="btn ghost small" onClick={() => { update((d) => ({ ...d, prefs: dislike(d.prefs, p.id) })); toast('Больше не буду это предлагать. Вернуть можно в настройках.'); onClose(); }}>Не люблю</button>
            </div>
          </div>
        </details>
      </div>
      {pair && <CompleteSheet anchors={pair} onClose={() => setPair(null)} />}
    </Sheet>
  );
}
