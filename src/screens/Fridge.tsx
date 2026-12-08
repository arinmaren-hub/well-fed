import { useMemo, useState } from 'react';
import { currentMeal } from '../app/actions';
import { useStore } from '../app/store';
import { humanDate, todayISO } from '../domain/dates';
import { consumeFromFridge, expiryState, sortFridge } from '../domain/fridge';
import { nutrientsFor, portionLabel, unitLabel } from '../domain/nutrition';
import { MEAL_LABEL } from '../domain/targets';
import type { FridgeItem, MealType } from '../domain/types';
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

  const remove = (f: FridgeItem) => {
    update((d) => ({ ...d, fridge: d.fridge.filter((x) => x.id !== f.id) }));
    toast('Убрано из холодильника', () => update((d) => ({ ...d, fridge: [...d.fridge, f] })));
  };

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
                    {st === 'expired' && <span className="badge soon">срок истёк — не рекомендую</span>}
                    {p?.heating === 'none' ? <span className="badge">без разогрева</span> : <span className="badge">лучше тёплым</span>}
                  </div>
                  <div className="row wrap" style={{ marginTop: 10, gap: 6 }}>
                    {st !== 'expired' && <button className="btn small" onClick={() => setEat(f)}>Съел</button>}
                    <button className="btn ghost small" onClick={() => setEditItem(f)}>Срок</button>
                    <button className="icon-btn" aria-label="Убрать" onClick={() => remove(f)}><Icon name="trash" /></button>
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
          <p style={{ marginTop: 0 }}>Холодильник пуст. Когда отметишь покупку как «Купил» или «Оставил на потом», продукты появятся здесь.</p>
          <button className="btn small" onClick={goShop}>Перейти в магазин</button>
        </div>
      )}

      {groups.main.length > 0 && <section>{groups.main.map(renderItem)}</section>}
      <FridgeGroup title="Перекусы" hint="Фрукты, орехи, батончики, хумус" items={groups.snacks} render={renderItem} />
      <FridgeGroup title="Вредности" hint="Чипсы и сладкое — без осуждения, просто отдельно" items={groups.treats} render={renderItem} />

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
          <p className="small muted" style={{ margin: 0 }}>К тому, что уже лежит дома, — одна-две покупки, и получится полноценная еда.</p>
          {ideas.partial.map(({ anchor, meal: m, combo: c }) => {
            const buyNames = c.toBuy.map((id) => { const p = product(id)!; const it = c.items.find((i) => i.productId === id)!; return `${shortName(p).toLowerCase()} (${portionLabel(p, it.grams)})`; }).join(' и ');
            const mealText = m === 'breakfast' ? 'завтрак' : 'обед или ужин';
            return (
              <div key={c.key} className="card">
                <p style={{ margin: 0 }}>Есть <b>{shortName(anchor).toLowerCase()}</b>. Докупи {buyNames} — и получится полноценный {mealText}.</p>
                <p className="small muted" style={{ margin: '6px 0 10px' }}>Вместе: {Math.round(c.kcal)} ккал · {Math.round(c.protein)} г белка</p>
                <button className="btn small secondary" onClick={() => { update((d) => ({ ...d, shoppingExtra: [...d.shoppingExtra, ...c.items.filter((i) => c.toBuy.includes(i.productId))] })); toast('Добавлено в список покупок'); }}>В список покупок</button>
              </div>
            );
          })}
        </section>
      )}

      {eat && <EatFromFridge item={eat} onClose={() => setEat(null)} />}
      {editItem && <ExpirySheet item={editItem} onClose={() => setEditItem(null)} />}
      {addOpen && <ProductSearchSheet title="Добавить в холодильник" onClose={() => setAddOpen(false)} extra={<p className="small muted" style={{ margin: 0 }}>Выбери продукт и нажми «Купил на потом».</p>} />}
    </div>
  );
}

function EatFromFridge({ item, onClose }: { item: FridgeItem; onClose: () => void }) {
  const { update, product, toast } = useStore();
  const p = product(item.productId);
  const [grams, setGrams] = useState(String(Math.round(item.remainingGrams)));
  const [m, setM] = useState<MealType>(currentMeal());
  if (!p) return null;
  const g = Math.min(item.remainingGrams, Math.max(1, Number(grams) || 0));
  const n = nutrientsFor(p, g);
  const half = Math.round(item.packageWeight / 2);
  const doEat = (gr: number) => {
    update((d) => {
      const r = consumeFromFridge(d.fridge, item.id, gr, p, todayISO(), m);
      return { ...d, fridge: r.fridge, diary: [...d.diary, r.entry] };
    });
    toast(`Записано: ${Math.round(nutrientsFor(p, gr).kcal)} ккал`);
    onClose();
  };
  return (
    <Sheet title={shortName(p)} onClose={onClose}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>Осталось {Math.round(item.remainingGrams)} {unitLabel(p)}.</p>
        <div className="grid2">
          <button className="btn" onClick={() => doEat(item.remainingGrams)}>{item.opened ? 'Доел остаток' : 'Съел всё'}</button>
          {item.remainingGrams > half + 5 && <button className="btn secondary" onClick={() => doEat(half)}>Съел половину</button>}
        </div>
        <AmountInput p={p} grams={grams} setGrams={setGrams} label="Или укажи, сколько съел" />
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

function ExpirySheet({ item, onClose }: { item: FridgeItem; onClose: () => void }) {
  const { update } = useStore();
  const [date, setDate] = useState(item.expiresAt ?? '');
  return (
    <Sheet title="Срок годности" onClose={onClose}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>Посмотри дату на упаковке. Если не знаешь — оставь пустым, я ничего не буду выдумывать.</p>
        <input autoComplete="off" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Годен до" />
        <button className="btn block" onClick={() => { update((d) => ({ ...d, fridge: d.fridge.map((f) => (f.id === item.id ? { ...f, expiresAt: date || null, expiresApprox: false } : f)) })); onClose(); }}>Сохранить</button>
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
