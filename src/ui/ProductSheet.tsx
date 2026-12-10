import { useState } from 'react';
import { buy, buyAndEat, currentMeal, logCombo, logEaten } from '../app/actions';
import { useStore } from '../app/store';
import { allergyVerdict, productAllergens } from '../domain/allergens';
import { displayName, nutrientsFor, pieceOf, unitLabel } from '../domain/nutrition';
import { AmountInput } from './AmountInput';
import { dislike, toggleFavorite } from '../domain/prefs';
import { MEAL_LABEL } from '../domain/targets';
import type { ComboItem, MealType, Product } from '../domain/types';
import { CompleteSheet } from './CompleteSheet';
import { servingOptions } from '../recommend/courses';
import { storeName } from '../data/catalog';
import { FiberLine, Macros, ReliabilityBadge } from './common';
import { Icon } from './Icon';
import { Sheet } from './Sheet';
import { Hint } from './Hint';
import { ProduceSheet } from './ProduceSheet';
import { produceModel } from '../domain/naturalUnits';
import { arinaNote, isSweet, markHint } from '../domain/personal';

export function HeatingInfo({ p }: { p: Product }) {
  if (p.heating === 'none') return <p className="small muted">Можно есть сразу, без разогрева.</p>;
  return (
    <div className="tip small">
      <b>Разогрев.</b> {p.heatingInstructions ?? 'Блюдо обычно едят тёплым. Производитель на сайте не указал способ разогрева, поэтому точные время и температуру смотри на упаковке.'}
      {' '}В аэрогриле разогревай в подходящей жаропрочной посуде: пластиковую упаковку туда не ставь, если на ней это прямо не разрешено.
    </div>
  );
}

type Portion = 'quarter' | 'half' | 'most' | 'full' | 'custom';
/** Доли порции: так быстрее, чем взвешивать. «Почти всё» = 80%. */
export const FRACTIONS: { id: Exclude<Portion, 'custom'>; label: string; k: number; suffix: string }[] = [
  { id: 'quarter', label: 'Четверть', k: 0.25, suffix: ' четверть' },
  { id: 'half', label: 'Половина', k: 0.5, suffix: ' половину' },
  { id: 'most', label: 'Почти всё', k: 0.8, suffix: ' почти всё' },
  { id: 'full', label: 'Всё', k: 1, suffix: '' },
];

export function ProductSheet(props: { p: Product; onClose: () => void; onAddToCart?: (grams: number) => void }) {
  // 1.21.0: свежие овощи, фрукты, ягоды и зелень — простой лист со штуками и горстями
  const pm = produceModel(props.p);
  if (pm) return <ProduceSheet {...props} m={pm} />;
  return <PackagedProductSheet {...props} />;
}

function PackagedProductSheet({ p, onClose, onAddToCart }: { p: Product; onClose: () => void; onAddToCart?: (grams: number) => void }) {
  const { data, update, toast, commit } = useStore();
  const piece = pieceOf(p);
  // Порция по умолчанию: последняя, которую человек сам записал для этого продукта
  const last = [...data.diary].reverse().find((e) => e.productId === p.id && e.source !== 'skip' && (e.grams ?? 0) > 0)?.grams;
  const lastFrac = last ? FRACTIONS.find((f) => Math.abs(Math.round(p.packageWeight * f.k) - last) <= 1) : undefined;
  const [portion, setPortion] = useState<Portion>(lastFrac ? lastFrac.id : last ? 'custom' : piece ? 'custom' : 'full');
  const [custom, setCustom] = useState(String(last ? Math.round(last) : piece ? piece.grams : p.packageWeight));
  const [meal, setMeal] = useState<MealType>(currentMeal());
  const [pair, setPair] = useState<ComboItem[] | null>(null);
  const frac = FRACTIONS.find((f) => f.id === portion);
  const grams = frac ? Math.max(1, Math.round(p.packageWeight * frac.k)) : Math.max(1, Number(custom) || 0);
  const n = nutrientsFor(p, grams);
  const fav = data.prefs.favorites.includes(p.id);
  const al = productAllergens(p);
  const av = allergyVerdict(p, data.profile?.allergies ?? []);
  const portionUsed = () => { if (!data.personal?.hints?.portion) update((d) => markHint(d, 'portion')); };
  // Пасхалка от Арины: только когда человек сам записал сладкое (редко, не чаще раза в 14 дней)
  const sweetNote = () => { if (!isSweet(p)) return; const r = arinaNote(data); if (r) { update((d) => ({ ...d, personal: r.next.personal })); } };

  return (
    <Sheet title={displayName(p)} onClose={onClose}>
      <div className="stack">
        <div className="row wrap">
          <ReliabilityBadge r={p.reliability} />
          <span className="badge">{p.category}</span>
          <span className="badge">{storeName(p.store)}</span>
        </div>
        <p className="small" style={{ margin: 0 }}>{p.name}</p>
        <div className="small muted">{p.venue ? 'Порция' : 'Упаковка'} {p.packageWeight} {unitLabel(p)}. Сколько из неё?</div>
        <div className="chips wrap" role="group" aria-label="Порция">
          {piece && <button className="chip" aria-pressed={portion === 'custom'} onClick={() => { setPortion('custom'); setCustom(String(piece.grams)); portionUsed(); }}>{piece.unit === 'горсть' ? 'Горстями' : 'Штуками'}</button>}
          {FRACTIONS.map((f) => <button key={f.id} className="chip" aria-pressed={portion === f.id} onClick={() => { setPortion(f.id); portionUsed(); }}>{f.label}</button>)}
          <button className="chip" aria-pressed={portion === 'custom' && !piece && Number(custom) > p.packageWeight} onClick={() => { setPortion('custom'); setCustom(String(p.packageWeight * 2)); portionUsed(); }}>Больше одной порции</button>
          {!piece && <button className="chip" aria-pressed={portion === 'custom' && Number(custom) <= p.packageWeight} onClick={() => { setPortion('custom'); portionUsed(); }}>Свой вес</button>}
        </div>
        {p.packageWeight >= 150 && <Hint id="portion" />}
        {portion === 'custom' && (
          <AmountInput p={p} grams={custom} setGrams={setCustom} />
        )}
        <Macros n={n} />
        <FiberLine fiber={n.fiber} />
        <p className="tiny muted" style={{ margin: 0 }}>
          На 100 г: {p.per100.kcal ?? '—'} ккал · Б {p.per100.protein ?? '—'} · Ж {p.per100.fat ?? 'нет данных'} · У {p.per100.carbs ?? 'нет данных'}
          {p.price != null && <> · Цена на дату проверки: {p.price} ₽</>}
        </p>
        <HeatingInfo p={p} />
        {(av.verdict === 'contains' || av.verdict === 'likely') && <p className="note" role="alert" style={{ margin: 0 }}>{av.verdict === 'contains' ? 'Содержит' : 'Судя по названию, вероятно содержит'}: {av.hits.join(', ')}: не подходит при твоей аллергии.</p>}
        {av.verdict === 'safe-unknown' && <p className="note" style={{ margin: 0 }}>Состав не подтверждён: при аллергии ({data.profile!.allergies.join(', ')}) безопасность не гарантирована: проверь упаковку.</p>}
        <details>
          <summary>Аллергены и источник данных</summary>
          <p className="small">
            {al.declared.size ? <>Заявлены на карточке: {[...al.declared].join(', ')}.</> : 'Аллергены на карточке не указаны.'}
            {al.inferred.size > 0 && <> Судя по названию, вероятно содержит: {[...al.inferred].join(', ')}.</>}
            {' '}Полный состав в каталоге не хранится: при аллергии проверь упаковку.
          </p>
          <p className="small muted">
            Источник: {p.source}. Проверено: {p.checkedAt}.{' '}
            {p.url && /^https:\/\//.test(p.url) && <a href={p.url} target="_blank" rel="noopener noreferrer">Карточка товара</a>}
            {p.reliability === 'verified' && ' Наличие в интернет-каталоге не гарантирует наличие в конкретном магазине.'}
          </p>
        </details>
        <label className="field">Приём пищи
          <select className="input" value={meal} onChange={(e) => setMeal(e.target.value as MealType)}>
            {(Object.keys(MEAL_LABEL) as MealType[]).map((m) => <option key={m} value={m}>{MEAL_LABEL[m]}</option>)}
          </select>
        </label>
        <div className="grid2">
          {onAddToCart && <button className="btn" onClick={() => { onAddToCart(grams); onClose(); }}><Icon name="cart" />В корзину</button>}
          <button className={onAddToCart ? 'btn secondary' : 'btn'} onClick={() => {
            // Если продукт записан дома — списываем оттуда (как при записи варианта); в магазине — просто запись
            commit((d) => (onAddToCart ? logEaten(d, p, grams, meal) : logCombo(d, [{ productId: p.id, grams }], meal, (id) => (id === p.id ? p : undefined))), `Записала: ${Math.round(n.kcal)} ккал`, `eat:${p.id}:${grams}:${meal}`);
            sweetNote();
            onClose();
          }}><Icon name="check" />{p.unit === 'ml' || /\d\s*мл/.test(p.name) ? 'Выпито' : 'Съедено'}{frac?.suffix ?? ''}</button>
          <button className="btn ghost" onClick={() => { update((d) => buy(d, p, 1)); toast('Добавлено в холодильник'); onClose(); }}>Куплено, на потом</button>
          {portion !== 'full' && (
            <button className="btn ghost" onClick={() => { commit((d) => buyAndEat(d, p, 1, grams, meal), 'Записала. Остаток в холодильнике', `buyeat:${p.id}:${grams}:${meal}`); onClose(); }}>Куплено, съедена часть</button>
          )}
        </div>
        <div className="row wrap">
          {!p.venue && p.role !== 'drink' && <button className="btn ghost small" onClick={() => setPair([{ productId: p.id, grams: portion === 'full' ? Math.min(p.packageWeight, servingOptions(p)[0] ?? p.packageWeight) : grams }])}>А с чем сочетать?</button>}
          <button className="btn ghost small" onClick={() => update((d) => ({ ...d, prefs: toggleFavorite(d.prefs, p.id) }))}><Icon name="heart" filled={fav} />{fav ? 'В любимом' : 'В любимое'}</button>
          <button className="btn ghost small" onClick={() => { update((d) => ({ ...d, prefs: dislike(d.prefs, p.id) })); toast('Больше не буду это предлагать. Вернуть можно в настройках.'); onClose(); }}>Не люблю</button>
        </div>
      </div>
      {pair && <CompleteSheet anchors={pair} onClose={() => setPair(null)} note="Сочетание — подсказка: наличие в магазине прямо сейчас не гарантировано." />}
    </Sheet>
  );
}
