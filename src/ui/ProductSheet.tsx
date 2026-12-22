import { fiberEstimated } from '../domain/foodGroups';
import { useState } from 'react';
import { buy, buyAndEat, buyNatural, currentMeal, logCombo, logEaten } from '../app/actions';
import { useStore } from '../app/store';
import { addToPantry, inPantry, removeFromPantry } from '../domain/pantry';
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
import { plural, produceModel } from '../domain/naturalUnits';
import { addToShopping } from '../domain/shopping';
import { arinaNote, isSweet, markHint } from '../domain/personal';
import { baseUnits, householdGrams, householdUnits } from '../domain/householdUnits';
import { HouseholdPicker } from './HouseholdPicker';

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

export type SheetMode = 'buy' | 'eat';

export function ProductSheet(props: { p: Product; onClose: () => void; onAddToCart?: (grams: number, packs?: number) => void; mode?: SheetMode }) {
  // 1.21.0: свежие овощи, фрукты, ягоды и зелень — простой лист со штуками и горстями
  const pm = produceModel(props.p);
  if (pm) return <ProduceSheet p={props.p} m={pm} mode={props.mode} onClose={props.onClose} onAddToCart={props.onAddToCart ? (g) => props.onAddToCart!(g) : undefined} />;
  return <PackagedProductSheet {...props} />;
}

/**
 * Упакованный товар и готовое блюдо. Как у свежих продуктов: в магазине — покупка (сколько упаковок, вес, цена),
 * в остальных местах — запись съеденного (порция). Подробности (КБЖУ, клетчатка, аллергены, источник, разогрев,
 * точный вес, приём пищи) и редкие действия — в «Подробнее», чтобы главная кнопка была видна сразу.
 */
function PackagedProductSheet({ p, onClose, onAddToCart, mode: initialMode }: { p: Product; onClose: () => void; onAddToCart?: (grams: number, packs?: number) => void; mode?: SheetMode }) {
  const { data, update, toast, commit } = useStore();
  const piece = pieceOf(p);
  const [mode, setMode] = useState<SheetMode>(initialMode ?? (onAddToCart ? 'buy' : 'eat'));
  const [packs, setPacks] = useState(1);
  // Общий справочник без штук (мёд, фета, укроп): упаковки нет — покупку отмечаем примерным весом
  const ref = !!p.refUnits;
  const [refGrams, setRefGrams] = useState(100);
  // Порция по умолчанию: последняя, которую человек сам записал для этого продукта
  const last = [...data.diary].reverse().find((e) => e.productId === p.id && e.source !== 'skip' && (e.grams ?? 0) > 0)?.grams;
  const lastFrac = last ? FRACTIONS.find((f) => Math.abs(Math.round(p.packageWeight * f.k) - last) <= 1) : undefined;
  const [portion, setPortion] = useState<Portion>(lastFrac ? lastFrac.id : last ? 'custom' : piece ? 'custom' : 'full');
  const [custom, setCustom] = useState(String(last ? Math.round(last) : piece ? piece.grams : ref ? 100 : p.packageWeight));
  const [meal, setMeal] = useState<MealType>(currentMeal());
  const [pair, setPair] = useState<ComboItem[] | null>(null);
  // Мёд, масло, орехи, соусы, хлеб и сыр ломтиками — бытовыми мерами (ложка, горсть, ломтик), а не долей упаковки
  const hu = householdUnits(p);
  const [hAmount, setHAmount] = useState<{ unitId: string; count: number } | null>(hu.length ? { unitId: hu[0].id, count: 1 } : null);
  const hUnit = hAmount ? hu.find((x) => x.id === hAmount.unitId) : undefined;
  const frac = FRACTIONS.find((f) => f.id === portion);
  const grams = hUnit && hAmount ? householdGrams(hUnit, hAmount.count) : ref ? Math.max(1, Number(custom) || 0) : frac ? Math.max(1, Math.round(p.packageWeight * frac.k)) : Math.max(1, Number(custom) || 0);
  const n = nutrientsFor(p, grams);
  const fav = data.prefs.favorites.includes(p.id);
  const al = productAllergens(p);
  const av = allergyVerdict(p, data.profile?.allergies ?? []);
  const unit = unitLabel(p);
  const drink = p.unit === 'ml' || /\d\s*мл/.test(p.name);
  const home = data.fridge.filter((f) => f.productId === p.id && f.remainingGrams > 0);
  const homeGrams = home.reduce((s, f) => s + f.remainingGrams, 0);
  const portionUsed = () => { if (!data.personal?.hints?.portion) update((d) => markHint(d, 'portion')); };
  // Пасхалка от Арины: только когда человек сам записал сладкое (редко, не чаще раза в 14 дней)
  const sweetNote = () => { if (!isSweet(p)) return; const r = arinaNote(data); if (r) { update((d) => ({ ...d, personal: r.next.personal })); } };
  const packWord = (k: number) => plural(k, ['упаковка', 'упаковки', 'упаковок']);

  const eaten = () => {
    // Если продукт записан дома — списываем оттуда (как при записи варианта); в магазине — просто запись
    commit((d) => (onAddToCart ? logEaten(d, p, grams, meal) : logCombo(d, [{ productId: p.id, grams }], meal, (id) => (id === p.id ? p : undefined))), `Записала: ${Math.round(n.kcal)} ккал`, `eat:${p.id}:${grams}:${meal}`);
    sweetNote();
    onClose();
  };
  const boughtRef = () => { commit((d) => buyNatural(d, p, refGrams, 1), `В холодильнике: ≈ ${refGrams} ${unit}. В дневник ничего не записано`, `buy:${p.id}:${refGrams}`); onClose(); };
  const bought = () => { commit((d) => buy(d, p, packs), `В холодильнике: ${packs} ${packWord(packs)}. В дневник ничего не записано`, `buy:${p.id}:${packs}`); onClose(); };

  return (
    <Sheet title={displayName(p)} onClose={onClose}>
      <div className="stack">
        {(av.verdict === 'contains' || av.verdict === 'likely') && <p className="note" role="alert" style={{ margin: 0 }}>{av.verdict === 'contains' ? 'Содержит' : 'Судя по названию, вероятно содержит'}: {av.hits.join(', ')}: не подходит при твоей аллергии.</p>}
        {av.verdict === 'safe-unknown' && <p className="note" style={{ margin: 0 }}>Состав не подтверждён: при аллергии ({data.profile!.allergies.join(', ')}) безопасность не гарантирована: проверь упаковку.</p>}
        {mode === 'buy' && ref ? (
          <>
            <div className="row between">
              <div className="qty" aria-label="Сколько примерно">
                <button aria-label="Меньше" onClick={() => setRefGrams((x) => Math.max(50, x - 50))}>−</button>
                <span>≈ {refGrams} {unit}</span>
                <button aria-label="Больше" onClick={() => setRefGrams((x) => Math.min(5000, x + 50))}>+</button>
              </div>
              <button className={`fav-btn${fav ? ' on' : ''}`} aria-pressed={fav} aria-label={fav ? 'Убрать из любимого' : 'В любимое'} onClick={() => update((d) => ({ ...d, prefs: toggleFavorite(d.prefs, p.id) }))}><Icon name="heart" filled={fav} /></button>
            </div>
            <p className="small muted" style={{ margin: 0 }} data-testid="buy-note">Из общего справочника: не товар магазина, без цены и наличия. Вес примерный{homeGrams > 0 ? ` · дома уже ≈ ${Math.round(homeGrams)} ${unit}` : ''}</p>
            <div className="grid2">
              {onAddToCart && <button className="btn" onClick={() => { onAddToCart(refGrams, 1); onClose(); }}><Icon name="cart" />В корзину</button>}
              <button className={onAddToCart ? 'btn secondary' : 'btn'} onClick={boughtRef}><Icon name="check" />Куплено</button>
            </div>
            <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setMode('eat')}>Уже съедено? Записать</button>
          </>
        ) : mode === 'buy' ? (
          <>
            <div className="row between">
              <div className="qty" aria-label="Сколько упаковок">
                <button aria-label="Меньше" onClick={() => setPacks((x) => Math.max(1, x - 1))}>−</button>
                <span>{packs} {packWord(packs)}</span>
                <button aria-label="Больше" onClick={() => setPacks((x) => Math.min(20, x + 1))}>+</button>
              </div>
              <button className={`fav-btn${fav ? ' on' : ''}`} aria-pressed={fav} aria-label={fav ? 'Убрать из любимого' : 'В любимое'} onClick={() => update((d) => ({ ...d, prefs: toggleFavorite(d.prefs, p.id) }))}><Icon name="heart" filled={fav} /></button>
            </div>
            <p className="small muted" style={{ margin: 0 }} data-testid="buy-note">
              {p.venue ? 'Порция' : 'Упаковка'} {p.packageWeight} {unit}{packs > 1 ? `, всего ${p.packageWeight * packs} ${unit}` : ''}
              {homeGrams > 0 ? ` · дома уже есть ${home.length} ${packWord(home.length)}` : ''}
            </p>
            <div className="grid2">
              {onAddToCart
                ? <button className="btn" onClick={() => { onAddToCart(p.packageWeight * packs, packs); onClose(); }}><Icon name="cart" />В корзину</button>
                : <button className="btn" onClick={bought}><Icon name="check" />Куплено</button>}
              {onAddToCart
                ? <button className="btn secondary" onClick={bought}><Icon name="check" />Куплено</button>
                : <button className="btn secondary" onClick={() => { update((d) => addToShopping(d, [{ productId: p.id, grams: p.packageWeight * packs }])); toast('Добавила в список покупок'); onClose(); }}><Icon name="cart" />В список покупок</button>}
            </div>
            <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setMode('eat')}>Уже съедено? Записать</button>
          </>
        ) : (
          <>
            <div className="row between">
              <span className="small muted">{homeGrams > 0 ? `Дома: ${home.length > 1 && !ref ? `${home.length} ${packWord(home.length)}, ` : ''}${ref ? '≈ ' : ''}${Math.round(homeGrams)} ${unit}` : ref ? 'Из общего справочника, цифры усреднённые' : `${p.venue ? 'Порция' : 'Упаковка'} ${p.packageWeight} ${unit}`}</span>
              <button className={`fav-btn${fav ? ' on' : ''}`} aria-pressed={fav} aria-label={fav ? 'Убрать из любимого' : 'В любимое'} onClick={() => update((d) => ({ ...d, prefs: toggleFavorite(d.prefs, p.id) }))}><Icon name="heart" filled={fav} /></button>
            </div>
            {hUnit && hAmount ? (
              <HouseholdPicker units={hu} value={hAmount} onChange={setHAmount} onOther={() => setHAmount(null)} otherLabel={ref ? 'Граммами' : undefined} p={p} />
            ) : ref ? (
              <>
                {hu.length > 0 && <button className="chip" style={{ alignSelf: 'flex-start' }} onClick={() => setHAmount({ unitId: hu[0].id, count: 1 })}>{`Мерой: ${baseUnits(hu)[0].forms[0].replace(/ \(.*\)$/, '')}`}</button>}
                <AmountInput p={p} grams={custom} setGrams={setCustom} />
              </>
            ) : (
            <div className="chips wrap" role="group" aria-label="Порция">
              {hu.length > 0 && <button className="chip" onClick={() => setHAmount({ unitId: hu[0].id, count: 1 })}>{`Мерой: ${baseUnits(hu)[0].forms[0].replace(/ \(.*\)$/, '')}`}</button>}
              {piece && <button className="chip" aria-pressed={portion === 'custom'} onClick={() => { setPortion('custom'); setCustom(String(piece.grams)); portionUsed(); }}>{piece.unit === 'горсть' ? 'Горстями' : 'Штуками'}</button>}
              {FRACTIONS.map((f) => <button key={f.id} className="chip" aria-pressed={portion === f.id} onClick={() => { setPortion(f.id); portionUsed(); }}>{f.label}</button>)}
            </div>
            )}
            {p.packageWeight >= 150 && <Hint id="portion" />}
            {!ref && portion === 'custom' && piece && <AmountInput p={p} grams={custom} setGrams={setCustom} />}
            <p className="small muted" style={{ margin: 0 }}>{hUnit ? '≈ ' : ''}{grams} {unit} · ≈ {Math.round(n.kcal)} ккал · {Math.round(n.protein)} г белка{hUnit ? ' · вес меры примерный' : ''}</p>
            <button className="btn block" onClick={eaten}><Icon name="check" />{drink ? 'Выпито' : 'Съедено'}{hUnit || ref ? '' : frac?.suffix ?? ''}</button>
            {/* Пришли записать съеденное («+») — покупка здесь лишняя */}
            {initialMode !== 'eat' && <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setMode('buy')}>Купить</button>}
          </>
        )}
        <details>
          <summary>Подробнее</summary>
          <div className="stack" style={{ marginTop: 8 }}>
            <div className="row wrap">
              <ReliabilityBadge r={p.reliability} />
              <span className="badge">{p.category}</span>
              <span className="badge">{storeName(p.store)}</span>
            </div>
            <p className="small" style={{ margin: 0 }}>{p.name}</p>
            {mode === 'eat' && <Macros n={n} />}
            {mode === 'eat' && <FiberLine fiber={n.fiber} estimated={fiberEstimated([p])} />}
            <p className="tiny muted" style={{ margin: 0 }}>
              На 100 г: {p.per100.kcal ?? '—'} ккал · Б {p.per100.protein ?? '—'} · Ж {p.per100.fat ?? 'нет данных'} · У {p.per100.carbs ?? 'нет данных'}
            </p>
            <HeatingInfo p={p} />
            {mode === 'eat' && (
              <>
                <div className="chips wrap" role="group" aria-label="Другой вес">
                  <button className="chip" aria-pressed={portion === 'custom' && Number(custom) > p.packageWeight} onClick={() => { setPortion('custom'); setCustom(String(p.packageWeight * 2)); portionUsed(); }}>Больше одной порции</button>
                  {!piece && <button className="chip" aria-pressed={portion === 'custom' && Number(custom) <= p.packageWeight} onClick={() => { setPortion('custom'); portionUsed(); }}>Свой вес</button>}
                </div>
                {portion === 'custom' && !piece && <AmountInput p={p} grams={custom} setGrams={setCustom} />}
                <label className="field">Приём пищи
                  <select className="input" value={meal} onChange={(e) => setMeal(e.target.value as MealType)}>
                    {(Object.keys(MEAL_LABEL) as MealType[]).map((m) => <option key={m} value={m}>{MEAL_LABEL[m]}</option>)}
                  </select>
                </label>
                {portion !== 'full' && onAddToCart && (
                  <button className="btn ghost small" onClick={() => { commit((d) => buyAndEat(d, p, 1, grams, meal), 'Записала. Остаток в холодильнике', `buyeat:${p.id}:${grams}:${meal}`); onClose(); }}>Куплено, съедена часть</button>
                )}
              </>
            )}
            <p className="small" style={{ margin: 0 }}>
              {al.declared.size ? <>Аллергены на карточке: {[...al.declared].join(', ')}.</> : 'Аллергены на карточке не указаны.'}
              {al.inferred.size > 0 && <> Судя по названию, вероятно содержит: {[...al.inferred].join(', ')}.</>}
              {' '}Полный состав в каталоге не хранится: при аллергии проверь упаковку.
            </p>
            <p className="small muted" style={{ margin: 0 }}>
              Источник: {p.source}. Проверено: {p.checkedAt}.{' '}
              {p.url && /^https:\/\//.test(p.url) && <a href={p.url} target="_blank" rel="noopener noreferrer">Карточка товара</a>}
              {p.reliability === 'verified' && ' Наличие в интернет-каталоге не гарантирует наличие в конкретном магазине.'}
            </p>
            <div className="row wrap">
              {!p.venue && p.role !== 'drink' && <button className="btn ghost small" onClick={() => setPair([{ productId: p.id, grams: portion === 'full' ? Math.min(p.packageWeight, servingOptions(p)[0] ?? p.packageWeight) : grams }])}>А с чем сочетать?</button>}
              {!p.venue && (inPantry(data, p.id)
                ? <button className="btn ghost small" aria-pressed="true" onClick={() => commit((d) => removeFromPantry(d, p.id), 'Убрала из «Всегда дома». В холодильнике ничего не изменилось')}>Всегда держу дома ✓</button>
                : <button className="btn ghost small" onClick={() => commit((d) => addToPantry(d, p.id), 'Добавила во «Всегда дома». Отметь там, есть ли сейчас')}>Всегда держу дома</button>)}
              <button className="btn ghost small" onClick={() => { update((d) => ({ ...d, prefs: dislike(d.prefs, p.id) })); toast('Больше не буду это предлагать. Вернуть можно в настройках.'); onClose(); }}>Не люблю</button>
            </div>
          </div>
        </details>
      </div>
      {pair && <CompleteSheet anchors={pair} onClose={() => setPair(null)} note="Сочетание — подсказка: наличие в магазине прямо сейчас не гарантировано." />}
    </Sheet>
  );
}
