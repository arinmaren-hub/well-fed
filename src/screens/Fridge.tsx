import { useMemo, useState } from 'react';
import { addToShopping } from '../domain/shopping';
import { currentMeal } from '../app/actions';
import { useStore } from '../app/store';
import { humanDate, todayISO } from '../domain/dates';
import { consumeFromFridge, expiryState, isExpired, needsExpiryCheck, removeExpired, removeFromFridge, setRemaining, sortFridge } from '../domain/fridge';
import { SwipeRow } from '../ui/SwipeRow';
import { nutrientsFor, portionLabel, unitLabel } from '../domain/nutrition';
import { produceAmount, produceModel } from '../domain/naturalUnits';
import { ProduceSheet } from '../ui/ProduceSheet';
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
import { Hint } from '../ui/Hint';
import { SearchBox } from '../ui/ProductSearch';
import { useScrollRestore, useSessionState } from '../ui/useSessionState';
import { useSwipeBack } from '../ui/SwipeBack';
import { fridgeCategories, fridgeCategoryOf, orderItems, searchFridge, showCategories } from '../domain/fridgeView';
import { MultiEatSheet } from '../ui/MultiEatSheet';
import { plural } from '../domain/naturalUnits';
import { markHint } from '../domain/personal';

export function Fridge({ goShop }: { goShop: () => void }) {
  const { data, update, product, toast, ctx, commit } = useStore();
  const today = todayISO();
  const [eat, setEat] = useState<FridgeItem | null>(null);
  const [editItem, setEditItem] = useState<FridgeItem | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const items = sortFridge(data.fridge, today);
  // Поиск, категория и выбранное для одного приёма переживают переход на другую вкладку и окна продукта
  const [q, setQ] = useSessionState('fridge.q', '');
  const [cat, setCat] = useSessionState('fridge.cat', '');
  const [selRaw, setSel] = useSessionState<string[]>('fridge.sel', []);
  const sel = selRaw.filter((id) => data.fridge.some((f) => f.id === id));
  const [multiOpen, setMultiOpen] = useState(false);
  const toggleSel = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const cats = fridgeCategories(items, product, today);
  const withCats = showCategories(items, product, today);
  const activeCat = withCats && cats.some((c) => c.name === cat) ? cat : '';
  // Свайп вправо из категории — ко всему холодильнику (поиск и выбранное сохраняются)
  const swipeBack = useSwipeBack(activeCat && !q ? () => setCat('') : null);
  useScrollRestore('fridge:' + activeCat);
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
            const check = needsExpiryCheck(f, today);
            const label = p ? shortName(p) : f.name;
            return (
              <SwipeRow key={f.id} actionLabel={`Убрать «${label}»: этого уже нет дома`} onRemove={() => commit((d) => ({ ...d, fridge: removeFromFridge(d.fridge, f.id) }), `Убрала «${label}». В дневник не записано`)}>
              <div className="product" style={st === 'expired' ? { opacity: 0.7 } : undefined}>
                <input type="checkbox" checked={sel.includes(f.id)} onChange={() => toggleSel(f.id)} aria-label={`Выбрать «${label}» для одного приёма`} style={{ marginTop: 2 }} disabled={st === 'expired'} hidden={st === 'expired'} />
                <div className="grow">
                  <div className="name">{p ? shortName(p) : f.name}</div>
                  <div className="meta">
                    {p && produceModel(p) ? `Дома: ${produceAmount(p, f.remainingGrams)}` : f.opened ? `Открыто, осталось ${Math.round(f.remainingGrams)} из ${f.packageWeight} ${unitLabel(f)}` : `${f.packageWeight} ${unitLabel(f)}`} · куплено {humanDate(f.purchasedAt, today)}
                  </div>
                  <div className="row wrap" style={{ marginTop: 6, gap: 6 }}>
                    {st === 'ok' && <span className="badge">{f.expiresApprox ? 'примерно до' : 'годен до'} {humanDate(f.expiresAt!, today)}</span>}
                    {st === 'soon' && <span className="badge soon">съесть до {humanDate(f.expiresAt!, today)}{f.expiresApprox ? ' (примерно)' : ''}</span>}
                    {st === 'expired' && <span className="badge soon">{f.expiresApprox ? 'примерный срок прошёл, не рекомендую' : 'срок истёк, не рекомендую'}</span>}
                    {check && <span className="badge">Проверь срок годности</span>}
                    {p?.heating === 'none' ? <span className="badge">без разогрева</span> : <span className="badge">лучше тёплым</span>}
                  </div>
                  <div className="row wrap" style={{ marginTop: 10, gap: 6 }}>
                    {st !== 'expired' && <button className="btn small" onClick={() => setEat(f)}>Съедено</button>}
                    <button className="btn ghost small" aria-label={`Ещё действия: ${p ? shortName(p) : f.name}`} onClick={() => setEditItem(f)}>Ещё…</button>
                  </div>
                </div>
              </div>
              </SwipeRow>
            );
  };
  const isTreat = (f: FridgeItem) => { const r = product(f.productId)?.role; return r === 'treat' || r === 'dessert'; };
  const inCat = (f: FridgeItem) => !activeCat || fridgeCategoryOf(product(f.productId)) === activeCat;
  const active = items.filter((f) => !isExpired(f, today) && inCat(f));
  const expired = items.filter((f) => isExpired(f, today) && inCat(f));
  // «Все»: сладкое и чипсы отдельной свёрнутой группой, чтобы не мешали; в категории — всё подряд
  const main = orderItems(activeCat ? active : active.filter((f) => !isTreat(f)), product, today);
  const treats = activeCat ? [] : orderItems(active.filter(isTreat), product, today);
  const found = q.trim() ? searchFridge(items, q, product) : null;
  const clearExpired = () => commit((d) => ({ ...d, fridge: removeExpired(d.fridge, todayISO()) }), `Убрала просроченное: ${expired.length}. В дневник не записано`);
  return (
    <div className="stack-l" {...swipeBack}>
      <div className="topbar"><span className="logo">Что есть дома</span>
        <button className="icon-btn" aria-label="Добавить продукт в холодильник" onClick={() => setAddOpen(true)}><Icon name="plus" /></button>
      </div>

      {!items.length && (
        <div className="card empty">
          <p style={{ marginTop: 0 }}>Здесь пока нет продуктов. Когда отметишь покупку как «Куплено», они появятся здесь.</p>
          <button className="btn small" onClick={goShop}>Перейти в магазин</button>
        </div>
      )}


      {items.length > 0 && <SearchBox value={q} onChange={setQ} placeholder="Найти дома: йогурт, мандарин…" />}
      {!found && withCats && (
        <div className="chips" role="group" aria-label="Категории">
          <button className="chip" aria-pressed={!activeCat} onClick={() => setCat('')}>Все · {items.filter((f) => !isExpired(f, today)).length}</button>
          {cats.map((c) => <button key={c.name} className="chip" aria-pressed={activeCat === c.name} onClick={() => setCat(activeCat === c.name ? '' : c.name)}>{c.name} · {c.count}</button>)}
        </div>
      )}

      {found ? (
        <section aria-label="Найдено дома">
          {found.length ? found.map(renderItem) : <p className="empty">Дома такого нет. Если купил, добавь через «+» вверху.</p>}
        </section>
      ) : (
      <>
      {main.length > 0 && <section>{main.map(renderItem)}</section>}
      {/* 1.21.1: пустые группы не показываем — пустой цифровой холодильник не значит, что дома ничего нет, а заголовки без продуктов только мешают */}
      {treats.length > 0 && <FridgeGroup title="Чипсы и сладкое" hint="Отдельно, чтобы не мешали основным продуктам" items={treats} render={renderItem} />}
      {expired.length > 0 && (
        <section className="stack" aria-label="Срок истёк">
          <div className="row between">
            <h2 style={{ margin: 0 }}>Срок истёк</h2>
            {expired.length > 1 && <button className="btn ghost small" onClick={clearExpired}>Убрать просроченное</button>}
          </div>
          <p className="small muted" style={{ margin: 0 }}>Это я не предлагаю. Убранное не считается съеденным. Лишнее можно смахнуть влево.</p>
          <div>{expired.map(renderItem)}</div>
        </section>
      )}
      </>
      )}

      {sel.length > 0 && (
        <div style={{ position: 'sticky', bottom: 'calc(var(--wf-nav-h) + env(safe-area-inset-bottom) + 10px)', zIndex: 5 }}>
          <button className="btn block" data-testid="multi-eat-button" style={{ boxShadow: 'var(--wf-shadow)' }} onClick={() => setMultiOpen(true)}>
            <Icon name="check" />Выбрано {sel.length} {plural(sel.length, ['продукт', 'продукта', 'продуктов'])} · записать вместе
          </button>
        </div>
      )}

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

      {multiOpen && <MultiEatSheet itemIds={sel} onClose={() => setMultiOpen(false)} onDone={() => { setSel([]); setMultiOpen(false); }} onRemove={(id) => setSel((s) => s.filter((x) => x !== id))} />}
      {eat && <EatFromFridge item={eat} onClose={() => setEat(null)} />}
      {editItem && <StockSheet item={editItem} onClose={() => setEditItem(null)} />}
      {addOpen && <ProductSearchSheet title="Добавить в холодильник" mode="buy" onClose={() => setAddOpen(false)} extra={<p className="small muted" style={{ margin: 0 }}>Выбери продукт и нажми «Куплено».</p>} />}
    </div>
  );
}

function EatFromFridge({ item, onClose }: { item: FridgeItem; onClose: () => void }) {
  const { product } = useStore();
  const p = product(item.productId);
  // 1.21.0: свежее — тем же простым листом: штуки, половинки, горсти
  const pm = p ? produceModel(p) : null;
  if (p && pm) return <ProduceSheet p={p} m={pm} onClose={onClose} />;
  return <EatPackage item={item} onClose={onClose} />;
}

function EatPackage({ item, onClose }: { item: FridgeItem; onClose: () => void }) {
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
      const next = { ...d, fridge: r.fridge, diary: [...d.diary, r.entry] };
      return gr < item.remainingGrams ? markHint(next, 'split') : next;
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
        {item.remainingGrams > half + 5 && <Hint id="split" />}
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
