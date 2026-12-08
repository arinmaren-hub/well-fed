import { useMemo, useState } from 'react';
import { addToShopping } from '../domain/shopping';
import { currentMeal } from '../app/actions';
import { useStore } from '../app/store';
import { humanDate, todayISO } from '../domain/dates';
import { consumeFromFridge, expiryState, removeFromFridge, setRemaining, sortFridge, stockReviewCandidates } from '../domain/fridge';
import { nutrientsFor, portionLabel, unitLabel } from '../domain/nutrition';
import { MEAL_LABEL } from '../domain/targets';
import type { ComboItem, FridgeItem, MealType } from '../domain/types';
import { portionChoices } from '../recommend/complete';
import { CompleteSheet } from '../ui/CompleteSheet';
import { complementIdeas, generateCombos, situationMeal } from '../recommend/engine';
import { shortName } from '../ui/common';
import { Icon } from '../ui/Icon';
import { ProductSearchSheet } from '../ui/ProductSearch';
import { Sheet } from '../ui/Sheet';
import { VariantCard } from '../ui/VariantCard';
import { AmountInput } from '../ui/AmountInput';

export function Fridge({ goShop }: { goShop: () => void }) {
  const { data, update, product, toast, ctx } = useStore();
  const today = todayISO();
  const [reviewOpen, setReviewOpen] = useState(false);
  const toReview = stockReviewCandidates(data.fridge, today);
  const [eat, setEat] = useState<FridgeItem | null>(null);
  const [editItem, setEditItem] = useState<FridgeItem | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const items = sortFridge(data.fridge, today);
  const meal = situationMeal('surprise', new Date().getHours());

  const ideas = useMemo(() => {
    const c = ctx();
    const full = generateCombos(c, { situation: meal, meal, fridgeOnly: true, limit: 3 });
    // К тому, что есть дома, — понятное дополнение (язык + огурцы = ужин)
    const partial = complementIdeas(c, 3);
    return { full, partial };
  }, [data.fridge, data.diary]); // eslint-disable-line react-hooks/exhaustive-deps


  const renderItem = (f: FridgeItem) => {
            const p = product(f.productId);
            const st = expiryState(f, today);
            return (
              <div key={f.id} className="product" style={st === 'expired' ? { opacity: 0.7 } : undefined}>
                <div className="grow">
                  <div className="name">{p ? shortName(p) : f.name}</div>
                  <div className="meta">
                    {f.opened ? `Открыто, осталось ${Math.round(f.remainingGrams)} из ${f.packageWeight} ${unitLabel(f)}` : `${f.packageWeight} ${unitLabel(f)}`} · куплено {humanDate(f.purchasedAt, today)}
                  </div>
                  <div className="row wrap" style={{ marginTop: 6, gap: 6 }}>
                    {st === 'unknown' && <span className="badge">срок не указан</span>}
                    {st === 'ok' && <span className="badge">{f.expiresApprox ? 'примерно до' : 'годен до'} {humanDate(f.expiresAt!, today)}</span>}
                    {st === 'soon' && <span className="badge soon">съесть до {humanDate(f.expiresAt!, today)}{f.expiresApprox ? ' (примерно)' : ''}</span>}
                    {st === 'expired' && <span className="badge soon">срок истёк, не рекомендую</span>}
                    {p?.heating === 'none' ? <span className="badge">без разогрева</span> : <span className="badge">лучше тёплым</span>}
                  </div>
                  <div className="row wrap" style={{ marginTop: 10, gap: 6 }}>
                    {st !== 'expired' && <button className="btn small" onClick={() => setEat(f)}>Съедено</button>}
                    <button className="btn ghost small" aria-label={`Ещё действия: ${p ? shortName(p) : f.name}`} onClick={() => setEditItem(f)}>Ещё…</button>
                  </div>
                </div>
              </div>
            );
  };
  const kindOf = (f: FridgeItem): 'main' | 'snacks' | 'treats' => {
    const r = product(f.productId)?.role;
    if (r === 'treat' || r === 'dessert') return 'treats';
    if (r === 'fruit' || r === 'snack') return 'snacks';
    return 'main';
  };
  const groups = { main: items.filter((f) => kindOf(f) === 'main'), snacks: items.filter((f) => kindOf(f) === 'snacks'), treats: items.filter((f) => kindOf(f) === 'treats') };
  return (
    <div className="stack-l">
      <div className="topbar"><span className="logo">Что есть дома</span>
        <button className="icon-btn" aria-label="Добавить продукт в холодильник" onClick={() => setAddOpen(true)}><Icon name="plus" /></button>
      </div>

      {!items.length && (
        <div className="card empty">
          <p style={{ marginTop: 0 }}>Холодильник пуст. Когда отметишь покупку как «Куплено, на потом», продукты появятся здесь.</p>
          <button className="btn small" onClick={goShop}>Перейти в магазин</button>
        </div>
      )}

      {toReview.length > 0 && (
        <section className="card alt row between">
          <span className="small grow">Что ещё осталось дома? Давно не проверяли: {toReview.length} {toReview.length === 1 ? 'продукт' : toReview.length < 5 ? 'продукта' : 'продуктов'}.</span>
          <button className="btn small secondary" onClick={() => setReviewOpen(true)}>Проверить</button>
        </section>
      )}

      {groups.main.length > 0 && <section>{groups.main.map(renderItem)}</section>}
      <FridgeGroup title="Перекусы" hint="Фрукты, орехи, батончики, хумус" items={groups.snacks} render={renderItem} />
      <FridgeGroup title="Чипсы и сладкое" hint="Отдельно, чтобы не мешали основным продуктам" items={groups.treats} render={renderItem} />

      {ideas.full.length > 0 && (
        <section className="stack">
          <h2>Можно собрать из того, что есть</h2>
          <p className="small muted" style={{ margin: 0 }}>Ничего дополнительно покупать не нужно.</p>
          {ideas.full.slice(0, 2).map((c) => <VariantCard key={c.key} combo={c} meal={meal} />)}
        </section>
      )}
      {ideas.partial.length > 0 && (
        <section className="stack">
          <h2>Достаточно докупить</h2>
          <p className="small muted" style={{ margin: 0 }}>К тому, что уже лежит дома, одна-две покупки, и получится полноценная еда.</p>
          {ideas.partial.map(({ anchor, meal: m, combo: c }) => {
            const buyNames = c.toBuy.map((id) => { const p = product(id)!; const it = c.items.find((i) => i.productId === id)!; return `${shortName(p).toLowerCase()} (${portionLabel(p, it.grams)})`; }).join(' и ');
            const mealText = m === 'breakfast' ? 'завтрак' : 'обед или ужин';
            return (
              <div key={c.key} className="card">
                <p style={{ margin: 0 }}>Есть <b>{shortName(anchor).toLowerCase()}</b>. Докупи {buyNames}, и получится полноценный {mealText}.</p>
                <p className="small muted" style={{ margin: '6px 0 10px' }}>Вместе: {Math.round(c.kcal)} ккал · {Math.round(c.protein)} г белка</p>
                <button className="btn small secondary" onClick={() => { update((d) => addToShopping(d, c.items.filter((i) => c.toBuy.includes(i.productId)))); toast('Добавлено в список покупок'); }}>В список покупок</button>
              </div>
            );
          })}
        </section>
      )}

      {eat && <EatFromFridge item={eat} onClose={() => setEat(null)} />}
      {editItem && <StockSheet item={editItem} onClose={() => setEditItem(null)} />}
      {reviewOpen && <StockReview items={toReview} onClose={() => setReviewOpen(false)} />}
      {addOpen && <ProductSearchSheet title="Добавить в холодильник" onClose={() => setAddOpen(false)} extra={<p className="small muted" style={{ margin: 0 }}>Выбери продукт и нажми «Куплено, на потом».</p>} />}
    </div>
  );
}

function EatFromFridge({ item, onClose }: { item: FridgeItem; onClose: () => void }) {
  const { product, commit } = useStore();
  const p = product(item.productId);
  const [grams, setGrams] = useState(String(Math.round(item.remainingGrams)));
  const [m, setM] = useState<MealType>(currentMeal());
  if (!p) return null;
  const g = Math.min(item.remainingGrams, Math.max(1, Number(grams) || 0));
  const n = nutrientsFor(p, g);
  const half = Math.round(item.packageWeight / 2);
  const doEat = (gr: number) => {
    commit((d) => {
      const r = consumeFromFridge(d.fridge, item.id, gr, p, todayISO(), m);
      return { ...d, fridge: r.fridge, diary: [...d.diary, r.entry] };
    }, `Записала: ${Math.round(nutrientsFor(p, gr).kcal)} ккал`);
    onClose();
  };
  return (
    <Sheet title={shortName(p)} onClose={onClose}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>Осталось {Math.round(item.remainingGrams)} {unitLabel(p)}.</p>
        <div className="grid2">
          <button className="btn" onClick={() => doEat(item.remainingGrams)}>{item.opened ? 'Остаток съеден' : 'Съедено всё'}</button>
          {item.remainingGrams > half + 5 && <button className="btn secondary" onClick={() => doEat(half)}>Съедена половина</button>}
        </div>
        <AmountInput p={p} grams={grams} setGrams={setGrams} label="Или укажи, сколько съедено" />
        <label className="field">Приём пищи
          <select className="input" value={m} onChange={(e) => setM(e.target.value as MealType)}>
            {(Object.keys(MEAL_LABEL) as MealType[]).map((x) => <option key={x} value={x}>{MEAL_LABEL[x]}</option>)}
          </select>
        </label>
        <button className="btn ghost block" onClick={() => doEat(g)}>Записать {g} {unitLabel(p)} · {Math.round(n.kcal)} ккал</button>
      </div>
    </Sheet>
  );
}

const LEFT = [{ k: 1, label: 'Всё' }, { k: 0.8, label: 'Почти всё' }, { k: 0.5, label: 'Половина' }, { k: 0.25, label: 'Четверть' }];

/** Действия с продуктом: изменить количество, «Выбросил», «Этого уже нет дома», срок. Всё с «Отменить». */
function StockSheet({ item, onClose }: { item: FridgeItem; onClose: () => void }) {
  const { commit, product } = useStore();
  const p = product(item.productId);
  const today = todayISO();
  const [date, setDate] = useState(item.expiresAt ?? '');
  const [grams, setGrams] = useState(String(Math.round(item.remainingGrams)));
  const [pair, setPair] = useState<ComboItem[] | null>(null);
  const name = p ? shortName(p) : item.name;
  const unit = unitLabel(p ?? item);
  const gone = (text: string) => { commit((d) => ({ ...d, fridge: removeFromFridge(d.fridge, item.id) }), text); onClose(); };
  const setLeft = (g: number) => { commit((d) => ({ ...d, fridge: setRemaining(d.fridge, item.id, g, today) }), g > 0 ? `Отметила: осталось ${Math.round(g)} ${unit}` : 'Убрала из холодильника'); onClose(); };
  return (
    <Sheet title={name} onClose={onClose}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>Сейчас записано: {Math.round(item.remainingGrams)} из {item.packageWeight} {unit}.</p>
        <div className="small muted">Сколько осталось от упаковки</div>
        <div className="chips wrap" role="group" aria-label="Сколько осталось">
          {LEFT.map((x) => <button key={x.k} className="chip" onClick={() => setLeft(item.packageWeight * x.k)}>{x.label}</button>)}
        </div>
        {p && <AmountInput p={p} grams={grams} setGrams={setGrams} label="Или точное количество" />}
        {p && <button className="btn ghost block" onClick={() => setLeft(Number(grams) || 0)}>Сохранить количество</button>}
        <div className="grid2">
          <button className="btn secondary" onClick={() => gone('Отметила: выброшено')}>Выброшено</button>
          <button className="btn secondary" onClick={() => gone('Убрала: этого уже нет дома')}>Этого уже нет дома</button>
        </div>
        <p className="tiny muted" style={{ margin: 0 }}>Выброшенное не считается съеденным и не попадает в дневник.</p>
        {p && p.role !== 'drink' && item.remainingGrams > 0 && <button className="btn ghost block" onClick={() => setPair([{ productId: p.id, grams: Math.min(Math.round(item.remainingGrams), portionChoices(p)[0] ?? Math.round(item.remainingGrams)) }])}>А с чем сочетать?</button>}
        <label className="field">Годен до
          <input autoComplete="off" className="input" type="date" name="wf-expiry" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <p className="tiny muted" style={{ margin: 0 }}>Посмотри дату на упаковке. Если не знаешь, оставь пустым, я ничего не буду выдумывать.</p>
        <button className="btn block" onClick={() => { commit((d) => ({ ...d, fridge: d.fridge.map((f) => (f.id === item.id ? { ...f, expiresAt: date || null, expiresApprox: false } : f)) }), 'Сохранила срок'); onClose(); }}>Сохранить срок</button>
      </div>
      {pair && <CompleteSheet anchors={pair} onClose={() => setPair(null)} />}
    </Sheet>
  );
}

type Answer = { kind: 'yes' } | { kind: 'part'; k: number } | { kind: 'no' };

/** «Что ещё осталось дома?»: только давно не проверенные продукты, одним сохранением и с «Отменить». */
function StockReview({ items, onClose }: { items: FridgeItem[]; onClose: () => void }) {
  const { commit, product } = useStore();
  const today = todayISO();
  const [ans, setAns] = useState<Record<string, Answer>>({});
  const set = (id: string, a: Answer) => setAns((x) => ({ ...x, [id]: a }));
  const apply = () => {
    commit((d) => {
      let fridge = d.fridge;
      for (const f of items) {
        const a = ans[f.id];
        if (!a) continue;
        if (a.kind === 'no') fridge = removeFromFridge(fridge, f.id);
        else if (a.kind === 'yes') fridge = setRemaining(fridge, f.id, f.remainingGrams, today);
        else fridge = setRemaining(fridge, f.id, f.remainingGrams * a.k, today);
      }
      return { ...d, fridge };
    }, 'Обновила запасы');
    onClose();
  };
  return (
    <Sheet title="Что ещё осталось дома?" onClose={onClose}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>Отметь, что знаешь. Пропущенные продукты останутся как есть.</p>
        {items.map((f) => {
          const p = product(f.productId);
          const a = ans[f.id];
          return (
            <div key={f.id} className="list-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
              <span><b>{p ? shortName(p) : f.name}</b> <span className="small muted">· {Math.round(f.remainingGrams)} {unitLabel(p ?? f)}</span></span>
              <div className="chips wrap" role="group" aria-label={`Осталось ли: ${p ? shortName(p) : f.name}`}>
                <button className="chip" aria-pressed={a?.kind === 'yes'} onClick={() => set(f.id, { kind: 'yes' })}>Есть</button>
                <button className="chip" aria-pressed={a?.kind === 'part'} onClick={() => set(f.id, { kind: 'part', k: 0.5 })}>Осталась часть</button>
                <button className="chip" aria-pressed={a?.kind === 'no'} onClick={() => set(f.id, { kind: 'no' })}>Нет</button>
              </div>
              {a?.kind === 'part' && (
                <div className="chips wrap" role="group" aria-label="Какая часть">
                  {LEFT.slice(1).map((x) => <button key={x.k} className="chip" aria-pressed={a.k === x.k} onClick={() => set(f.id, { kind: 'part', k: x.k })}>{x.label}</button>)}
                </div>
              )}
            </div>
          );
        })}
        <button className="btn block" disabled={!Object.keys(ans).length} onClick={apply}>Готово</button>
      </div>
    </Sheet>
  );
}

function FridgeGroup({ title, hint, items, render }: { title: string; hint: string; items: FridgeItem[]; render: (f: FridgeItem) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="card" style={{ padding: 0 }}>
      <button className="group-head" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="grow" style={{ textAlign: 'left' }}><b>{title}</b> <span className="muted">· {items.length}</span><br /><span className="small muted">{hint}</span></span>
        <Icon name="chevron" className={open ? 'chev open' : 'chev'} />
      </button>
      {open && <div style={{ padding: '0 8px 8px' }}>{items.length ? items.map(render) : <p className="small muted" style={{ margin: '0 8px 8px' }}>Пока пусто. Купленное из этой группы появится здесь.</p>}</div>}
    </section>
  );
}
