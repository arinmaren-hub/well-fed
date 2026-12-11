import { isVenueProduct } from '../data/catalog';
import { useMemo, useState } from 'react';
import { useScrollRestore, useSessionState } from '../ui/useSessionState';
import { useSwipeBack } from '../ui/SwipeBack';
import { buyAndEatNatural, buyNatural, currentMeal } from '../app/actions';
import { useStore } from '../app/store';
import { uid } from '../domain/dates';
import { nutrientsFor, portionLabel } from '../domain/nutrition';
import { edibleFromGross, naturalPurchase, plural, produceAmount, produceModel } from '../domain/naturalUnits';
import { norm, searchProducts, wordScore } from '../domain/search';
import { referenceProducts } from '../data/reference';
import everydayArt from '../assets/everyday-foods.svg';
import { sortByName } from '../domain/sort';
import { MEAL_LABEL } from '../domain/targets';
import type { CartLine, ComboItem, MealType, Product } from '../domain/types';
import { mealsFromCart, newVisit, unavailableSet } from '../recommend/complete';
import { analyzeCart, SCENARIO_LABEL, type CartScenario } from '../recommend/cart';
import { canHeat, generateCombos } from '../recommend/engine';
import { shortName } from '../ui/common';
import { Icon } from '../ui/Icon';
import { ProductRow, SearchBox } from '../ui/ProductSearch';
import { ProductSheet } from '../ui/ProductSheet';
import { Sheet } from '../ui/Sheet';
import { Hint } from '../ui/Hint';
import { markHint, markPhrase, phraseReady, PHRASES } from '../domain/personal';
import { AddProductSheet } from './AddProduct';
import { BarcodeSheet } from '../ui/BarcodeSheet';
import { CatalogRequestSheet } from '../ui/CatalogRequestSheet';
import { RestaurantSheet } from './Restaurant';
import { ShoppingList, useShoppingList } from '../ui/ShoppingList';

export type Line = CartLine;

type Filter = 'all' | 'fav' | 'recent' | 'frequent' | 'pairs' | 'now' | 'togo' | 'heat' | 'hotmeal';
/** Шаг покупки продуктов общего справочника без штук (мёд, фета, укроп): упаковки нет, отмечаем примерный вес */
const REF_STEP = 50;
const MINE: { id: Filter; label: string }[] = [
  { id: 'fav', label: 'Любимое' },
  { id: 'frequent', label: 'Часто беру' },
  { id: 'recent', label: 'Недавно купленные' },
  { id: 'pairs', label: 'Сочетания' },
];
/** Отделы — как разделы на сайте Азбуки вкуса. */
const DEPTS: { name: string; icon: string; cats: string[] }[] = [
  { name: 'Готовая еда', icon: 'bowl', cats: ['Горячие блюда', 'Готовые комплексные блюда', 'Птица', 'Мясо', 'Рыба', 'Морепродукты', 'Гарниры', 'Омлеты'] },
  { name: 'Салаты и закуски', icon: 'leaf', cats: ['Салаты', 'Закуски', 'Хумус'] },
  { name: 'Супы', icon: 'bowl', cats: ['Супы'] },
  { name: 'Завтраки', icon: 'sparkle', cats: ['Завтраки', 'Сырники', 'Каши'] },
  { name: 'Сэндвичи и хлеб', icon: 'leaf', cats: ['Сэндвичи', 'Хлеб'] },
  { name: 'Выпечка', icon: 'sparkle', cats: ['Выпечка'] },
  { name: 'Молочное и сыры', icon: 'drop', cats: ['Молочные продукты', 'Сыры', 'Протеиновые продукты'] },
  { name: 'Овощи и фрукты', icon: 'leaf', cats: ['Овощи', 'Фрукты и ягоды'] },
  { name: 'Орехи и семечки', icon: 'leaf', cats: ['Орехи'] },
  { name: 'Десерты', icon: 'sparkle', cats: ['Десерты'] },
  { name: 'Чипсы и снеки', icon: 'sparkle', cats: ['Чипсы и снеки'] },
  { name: 'Напитки', icon: 'drop', cats: ['Напитки'] },
];
/** Вход в общий справочник (не ассортимент магазина): плитка «Обычные продукты» рядом с отделами. */
export const REF_DEPT = 'Обычные продукты';
/** Только по названию и синонимам: слово «мёд» в названии отдела не должно находить оливковое масло */
const namedMatch = (q: string) => {
  const words = norm(q).split(' ').filter(Boolean);
  return (p: Product) => { const hay = norm(`${p.name} ${p.synonyms?.join(' ') ?? ''}`); const tokens = hay.split(' '); return words.every((x) => wordScore(x, hay, tokens) > 0); };
};
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'now', label: 'Можно съесть сразу' },
  { id: 'togo', label: 'Можно взять с собой' },
  { id: 'heat', label: 'Разогреть в аэрогриле' },
  { id: 'hotmeal', label: 'Горячий обед или ужин' },
];

export function Shop({ sub, go }: { sub?: string; go: (sub?: string) => void }) {
  const { products: all, data, toast, ctx, product, update } = useStore();
  // Блюда кафе в «Магазине» не показываем: их выбирают в «Я в кафе»
  const products = useMemo(() => all.filter((p) => !isVenueProduct(p) && p.availability !== 'discontinued'), [all]);
  // Поиск, фильтр, раздел и прокрутка сохраняются при переходе на другую вкладку и обратно
  const [q, setQ] = useSessionState('shop.q', '');
  const [filter, setFilter] = useSessionState<Filter>('shop.filter', 'all');
  const [category, setCategory] = useSessionState('shop.category', '');
  const [dept, setDept] = useSessionState<string | null>('shop.dept', null);
  useScrollRestore('shop:' + (dept ?? '') + ':' + category + ':' + filter);
  const fromPlan = sub?.startsWith('cart-') ? (sub.slice(5) as CartScenario) : null;
  // По умолчанию это обычная покупка: без «съесть», порций и калорий. Приём пищи выбирают, только если нужно
  const [scenario, setScenario] = useState<CartScenario>(fromPlan ?? 'single');
  const [meal, setMeal] = useState<MealType>(currentMeal());
  const [days, setDays] = useState(3);
  const lines: Line[] = data.cart ?? [];
  const setLines = (f: (l: Line[]) => Line[]) => update((d) => ({ ...d, cart: f(d.cart ?? []) }));
  const [cartOpenLocal, setCartOpen] = useState(false);
  const cook = sub === 'cook';
  const cartOpen = cartOpenLocal || !!fromPlan || cook;
  const [open, setOpen] = useState<Product | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [barcodeOpen, setBarcodeOpen] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);
  const shopping = useShoppingList().filter((l) => l.packs > 0);
  const shoppingLeft = shopping.filter((l) => !data.shoppingChecked.includes(l.productId)).length;

  const addLine = (p: Product, grams = p.refUnits ? REF_STEP * 2 : p.packageWeight, packs = 1) => {
    setLines((ls) => {
      const ex = ls.find((l) => l.productId === p.id);
      if (ex) return ls.map((l) => (l.key === ex.key ? { ...l, packs: l.packs + packs, grams: l.grams + grams } : l));
      return [...ls, { key: uid(), productId: p.id, packs, grams }];
    });
    toast(`${shortName(p)} в корзине. Когда закончишь, открой корзину внизу`);
  };

  const refMode = dept === REF_DEPT;
  // Разделы справочника в порядке первого появления (овощи, фрукты, зелень…)
  const refCats = useMemo(() => (refMode ? [...new Set(referenceProducts().map((p) => p.category))] : []), [refMode]);

  const list = useMemo(() => {
    if (refMode) {
      // «Обычные продукты»: только общий справочник, отдельно от товаров магазина
      let base = q ? searchProducts(referenceProducts(), q).filter(namedMatch(q)) : referenceProducts();
      if (category) base = base.filter((p) => p.category === category);
      return q ? base : sortByName(base);
    }
    let base = q ? searchProducts(products, q) : products;
    if (category) base = base.filter((p) => p.category === category);
    if (dept && !q) { const d = DEPTS.find((x) => x.name === dept); if (d) base = base.filter((p) => d.cats.includes(p.category) || (d.name === 'Готовая еда' && !DEPTS.some((o) => o.cats.includes(p.category)))); }
    switch (filter) {
      case 'fav': base = base.filter((p) => data.prefs.favorites.includes(p.id)); break;
      case 'recent': {
        const ids = [...new Set([...data.purchases].reverse().map((x) => x.productId))];
        base = ids.map((id) => base.find((p) => p.id === id)).filter(Boolean) as Product[]; break;
      }
      case 'frequent': {
        const cnt = new Map<string, number>();
        for (const e of data.diary) if (e.productId) cnt.set(e.productId, (cnt.get(e.productId) ?? 0) + 1);
        for (const [id, s] of Object.entries(data.prefs.scores)) cnt.set(id, (cnt.get(id) ?? 0) + s);
        base = base.filter((p) => (cnt.get(p.id) ?? 0) > 0).sort((a, b) => (cnt.get(b.id) ?? 0) - (cnt.get(a.id) ?? 0)); break;
      }
      case 'now': base = base.filter((p) => p.heating === 'none'); break;
      case 'togo': base = base.filter((p) => p.heating === 'none' && ['sandwich', 'salad', 'dairy', 'snack', 'fruit', 'breakfast', 'meal'].includes(p.role)); break;
      case 'heat': base = base.filter((p) => p.heating !== 'none'); break;
      case 'hotmeal': base = base.filter((p) => p.serve === 'hot' && ['meal', 'main', 'soup'].includes(p.role)); break;
    }
    // По умолчанию А–Я. При поиске — по релевантности; «Недавно купленные» и «Часто беру» — в своём порядке
    if (q || filter === 'recent' || filter === 'frequent') return base;
    return sortByName(base);
  }, [q, filter, category, dept, refMode, products, data.prefs, data.purchases, data.diary]);

  // Общий справочник — только запасной вариант поиска: если у магазина нет подходящего товара (нет совпадения по началу названия)
  const refHits = useMemo(() => {
    if (!q || filter !== 'all' || category || refMode) return [];
    const w = norm(q).split(' ')[0] ?? '';
    const exact = list.some((p) => norm(p.name).startsWith(w));
    if (exact) return [];
    return searchProducts(referenceProducts(), q).filter(namedMatch(q)).slice(0, list.length ? 2 : 4);
  }, [q, filter, category, list, refMode]);

  const pairs = useMemo(() => {
    if (filter !== 'pairs') return [];
    // Сочетания из истории пользователя (что ел вместе), затем — подобранные алгоритмом
    const byMeal = new Map<string, string[]>();
    for (const e of data.diary) if (e.productId) { const k = `${e.date}|${e.meal}`; byMeal.set(k, [...(byMeal.get(k) ?? []), e.productId]); }
    const cnt = new Map<string, number>();
    for (const ids of byMeal.values()) if (ids.length >= 2) { const k = [...new Set(ids)].sort().join('+'); cnt.set(k, (cnt.get(k) ?? 0) + 1); }
    const fromHistory = [...cnt.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k]) => ({ ids: k.split('+'), mine: true }));
    const generated = generateCombos(ctx(), { situation: meal, meal, limit: 40 }).filter((c) => c.items.length >= 2).slice(0, 6).map((c) => ({ ids: c.items.map((i) => i.productId), mine: false }));
    return [...fromHistory, ...generated];
  }, [filter, data.diary, meal]); // eslint-disable-line react-hooks/exhaustive-deps

  const home = !q && !dept && filter === 'all' && !category;
  // Свайп вправо из отдела или подборки — назад к отделам (как стрелка «Назад»); поиск и корзина сохраняются
  const toDepts = () => { setDept(null); setFilter('all'); setCategory(''); };
  const swipeBack = useSwipeBack(dept || filter !== 'all' || category ? toDepts : null);

  return (
    <div className="stack-l" {...swipeBack}>
      <div className="topbar"><span className="logo">Я в магазине</span>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn ghost small" onClick={() => go('restaurant')}><Icon name="restaurant" />Я в кафе</button>
          <button className="icon-btn" aria-label="Найти по штрихкоду" onClick={() => setBarcodeOpen(true)}><Icon name="barcode" /></button>
        </div>
      </div>
      <button className="card tap row" style={{ border: 0, textAlign: 'left', color: 'inherit', width: '100%' }} onClick={() => go('list')}>
        <Icon name="cart" /><span className="grow"><b>Мой список покупок</b><br /><span className="small muted">{shopping.length ? (shoppingLeft ? `Осталось взять: ${shoppingLeft} из ${shopping.length}` : 'Всё отмечено') : 'Пока пуст'}</span></span><Icon name="chevron" />
      </button>
      <SearchBox value={q} onChange={setQ} placeholder={refMode ? 'Хурма, гречка, укроп…' : 'Сырники, лосось, лазанья…'} />
      {(() => { const n = unavailableSet(data).size; return n > 0 && (
        <div className="row between small muted" style={{ gap: 8 }}>
          <span>Не предлагаю {n} {n % 10 === 1 && n % 100 !== 11 ? 'товар' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'товара' : 'товаров'}, которых сейчас нет в магазине.</span>
          <button className="btn ghost small" onClick={() => { const prev = data.availability; update(newVisit); toast('Новый поход: снова предлагаю всё', () => update((d) => ({ ...d, availability: prev }))); }}>Новый поход</button>
        </div>
      ); })()}
      {home ? (
        <div className="chips">{MINE.map((f) => <button key={f.id} className="chip" onClick={() => setFilter(f.id)}>{f.label}</button>)}</div>
      ) : (
        <>
          {(!q || refMode) && (
            <div className="row" style={{ gap: 8, alignItems: 'center' }}>
              <button className="icon-btn" aria-label="Назад к отделам" onClick={toDepts}><Icon name="back" /></button>
              <h2 style={{ margin: 0 }}>{dept ?? MINE.find((m) => m.id === filter)?.label ?? 'Все товары'}</h2>
            </div>
          )}
          {refMode && (
            <>
              <p className="small muted" style={{ margin: 0 }} data-testid="reference-note">Без привязки к магазину: не товары «Азбуки вкуса», без цен, брендов и наличия. Цифры усреднённые, из открытых баз USDA и CoFID.</p>
              <div className="chips">{refCats.map((c) => <button key={c} className="chip" aria-pressed={category === c} onClick={() => setCategory(category === c ? '' : c)}>{c}</button>)}</div>
            </>
          )}
          {!refMode && filter !== 'pairs' && !MINE.some((m) => m.id === filter) && (
            <div className="chips">{FILTERS.map((f) => <button key={f.id} className="chip" aria-pressed={filter === f.id} onClick={() => setFilter(filter === f.id ? 'all' : f.id)}>{f.label}</button>)}</div>
          )}
        </>
      )}
      {lines.length === 0 && !home && <p className="small muted" style={{ margin: 0 }}>Нажми «+» у того, что берёшь. Потом открой корзину внизу и нажми «Куплено, в холодильник».</p>}
      {home && (
        <div className="dept-grid">
          {DEPTS.map((d) => {
            const n = products.filter((p) => d.cats.includes(p.category)).length;
            if (!n) return null;
            return <button key={d.name} className="dept" onClick={() => setDept(d.name)}><Icon name={d.icon} /><span>{d.name}</span><span className="tiny muted">{n}</span></button>;
          })}
          <button className="dept dept-art" data-testid="reference-tile" onClick={() => setDept(REF_DEPT)}>
            <img src={everydayArt} alt="" aria-hidden="true" draggable={false} />
            <span>{REF_DEPT}</span><span className="tiny muted">Без привязки к магазину</span>
          </button>
        </div>
      )}
      {filter === 'heat' && !canHeat(data.profile!) && <p className="note">В настройках не отмечено оборудование для разогрева. Эти блюда обычно едят тёплыми.</p>}

      {home ? null : filter === 'pairs' ? (
        <div className="stack">
          {pairs.map((pr, k) => {
            const ps = pr.ids.map((id) => product(id)).filter(Boolean) as Product[];
            const kcal = ps.reduce((s, p) => s + nutrientsFor(p, p.packageWeight).kcal, 0);
            return (
              <div key={k} className="card">
                <div className="small muted">{pr.mine ? 'Ты часто берёшь вместе' : 'Хорошо сочетаются'}</div>
                <b>{ps.map(shortName).join(' + ')}</b>
                <div className="small muted">{Math.round(kcal)} ккал за полные упаковки</div>
                <button className="btn small" style={{ marginTop: 10 }} onClick={() => ps.forEach((p) => addLine(p))}>В корзину</button>
              </div>
            );
          })}
          {!pairs.length && <p className="empty">Пока нет сочетаний.</p>}
        </div>
      ) : (
        <div>
          {list.map((p) => (
            <ProductRow key={p.id} p={p} onOpen={() => setOpen(p)} right={
              <button className="icon-btn" style={{ background: 'var(--wf-accent)', color: 'var(--wf-on-accent)' }} aria-label={`Добавить ${shortName(p)} в корзину`} onClick={() => addLine(p)}><Icon name="plus" /></button>
            } />
          ))}
          {refHits.length > 0 && (
            <div className="stack" data-testid="reference-fallback" style={{ marginTop: list.length ? 12 : 0 }}>
              <div className="small muted">Из общего справочника · не товар магазина: без цены и наличия, цифры усреднённые</div>
              {refHits.map((p) => (
                <ProductRow key={p.id} p={p} onOpen={() => setOpen(p)} right={
                  <button className="icon-btn" style={{ background: 'var(--wf-accent)', color: 'var(--wf-on-accent)' }} aria-label={`Добавить ${shortName(p)} в корзину`} onClick={() => addLine(p)}><Icon name="plus" /></button>
                } />
              ))}
              <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setAddOpen(true)}>Не то? Добавить свой продукт с упаковки</button>
            </div>
          )}
          {!list.length && !refHits.length && (
            <div className="empty">
              {filter === 'fav' ? 'В любимом пока пусто. Нажми сердечко в карточке продукта.' : filter === 'recent' ? 'Покупок пока не было.' : filter === 'frequent' ? 'Пока мало истории: список появится со временем.' : 'Ничего не нашлось.'}
              <div className="row wrap" style={{ marginTop: 12, justifyContent: 'center' }}>
                <button className="btn ghost small" onClick={() => setAddOpen(true)}>Добавить свой продукт</button>
                <button className="btn ghost small" onClick={() => setRequestOpen(true)}>Попросить добавить в каталог</button>
              </div>
            </div>
          )}
        </div>
      )}

      {!refMode && <p className="center small muted" style={{ margin: 0 }}>Нужного блюда нет? <button className="link-btn" onClick={() => setRequestOpen(true)}>Попросить добавить в каталог</button></p>}

      {lines.length > 0 && (
        <div className="bottom-bar kb-hide" style={{ position: 'sticky', bottom: 'calc(var(--wf-nav-h) + env(safe-area-inset-bottom) + 10px)', zIndex: 5 }}>
          <button className="btn block" data-testid="basket-button" style={{ boxShadow: 'var(--wf-shadow)' }} onClick={() => setCartOpen(true)}>
            <Icon name="cart" />Корзина · {lines.length} {plural(lines.length, ['товар', 'товара', 'товаров'])}
          </button>
        </div>
      )}

      {open && <ProductSheet p={open} onClose={() => setOpen(null)} onAddToCart={(g, n) => addLine(open, g, n)} />}
      {cartOpen && <CartSheet lines={lines} setLines={setLines} scenario={scenario} setScenario={setScenario} meal={meal} setMeal={setMeal} days={days} setDays={setDays} cook={cook} onClose={() => { setCartOpen(false); if (fromPlan || cook) go(undefined); }} />}
      {requestOpen && <CatalogRequestSheet initial={q} onClose={() => setRequestOpen(false)} />}
      {barcodeOpen && <BarcodeSheet onClose={() => setBarcodeOpen(false)} onAddToCart={(p) => addLine(p)} />}
      {addOpen && <AddProductSheet onClose={() => setAddOpen(false)} onSaved={(p) => addLine(p)} />}
      {sub === 'restaurant' && <RestaurantSheet onClose={() => go(undefined)} />}
      {sub === 'list' && <Sheet title="Список покупок" onClose={() => go(undefined)}><ShoppingList /></Sheet>}
    </div>
  );
}

/** Сколько всего в корзине: разные товары, упаковки, штуки свежих овощей и фруктов. Цены не показываем (Арина, 1.21.6). */
export function basketCounts(lines: Line[], product: (id: string) => Product | undefined) {
  let packs = 0, cost = 0, unpriced = 0;
  for (const l of lines) {
    const p = product(l.productId);
    // Россыпью и из общего справочника упаковок нет: считаем одну позицию
    packs += p && (p.refUnits || produceModel(p)?.loose) ? 1 : l.packs;
    if (p?.price != null) cost += p.price * l.packs; else unpriced++;
  }
  return { distinct: lines.length, packs, cost: Math.round(cost), unpriced };
}

export function basketSummary(c: ReturnType<typeof basketCounts>): string {
  const parts = [`${c.distinct} ${plural(c.distinct, ['товар', 'товара', 'товаров'])}`];
  if (c.packs !== c.distinct) parts.push(`${c.packs} ${plural(c.packs, ['упаковка', 'упаковки', 'упаковок'])}`);
  return parts.join(' · ');
}

/** Для покупки (не для приёма пищи) убираем из итогового текста суммарные калории и белок: купить ≠ съесть. */
const withoutTotals = (text: string) => text.split(/(?<=[.!?])\s+/).filter((t) => !/ккал|белк/i.test(t)).join(' ');

function CartSheet({ lines, setLines, scenario, setScenario, meal, setMeal, days, setDays, onClose, cook }: {
  lines: Line[]; setLines: (f: (l: Line[]) => Line[]) => void; scenario: CartScenario; setScenario: (s: CartScenario) => void;
  meal: MealType; setMeal: (m: MealType) => void; days: number; setDays: (n: number) => void; onClose: () => void; cook?: boolean;
}) {
  const { update, commit, toast, ctx, product, data } = useStore();
  const eating = scenario === 'meal';
  const analysisLines = lines.map((l) => ({ key: l.key, productId: l.productId, grams: scenario === 'meal' || scenario === 'single' ? l.grams : l.packs * product(l.productId)!.packageWeight }));
  const a = analyzeCart(ctx(), analysisLines, scenario, meal, days);
  const summary = eating ? a.summary : withoutTotals(a.summary);
  const setLine = (key: string, f: (l: Line) => Line | null) => setLines((ls) => ls.map((l) => (l.key === key ? f(l) : l)).filter(Boolean) as Line[]);
  const [cooking, setCooking] = useState(!!cook);
  const counts = basketCounts(lines, product);
  // Ключ корзины: повторное нажатие той же кнопки по той же корзине не запишет покупку дважды
  const txKey = (kind: string) => `cart-${kind}:${lines.map((l) => `${l.productId}x${l.packs}`).join(',')}`;
  const bought = () => {
    const stocked = scenario === 'days' && phraseReady(data, 'stocked');
    commit((d) => { const next = lines.reduce((acc, l) => buyNatural(acc, product(l.productId)!, l.grams, l.packs), d); return { ...(stocked ? markPhrase(next, 'stocked') : next), cart: [] }; },
      stocked ? `Покупки в холодильнике. ${PHRASES.stocked}` : 'Покупки в холодильнике. В дневник ничего не записано', txKey('buy'));
    onClose();
  };
  const eaten = () => {
    commit((d) => ({ ...lines.reduce((acc, l) => buyAndEatNatural(acc, product(l.productId)!, l.grams, l.packs, Math.min(l.grams, l.packs * product(l.productId)!.packageWeight), meal), d), cart: [] }),
      'Записала. Остальное в холодильнике', txKey('eat'));
    onClose();
  };

  const footer = lines.length > 0 ? (
    <div className="stack" style={{ gap: 8 }}>
      <button className="btn block" data-testid="basket-bought" onClick={bought}><Icon name="check" />Куплено, в холодильник</button>
      <button className="btn ghost small block" data-testid="basket-eaten" onClick={eaten}>
        {eating ? 'Съедено сейчас: записать в дневник' : 'Съедено сейчас (записать в дневник)'}
      </button>
    </div>
  ) : undefined;

  return (
    <Sheet title="Корзина" onClose={onClose} footer={footer}>
      <div className="stack">
        {lines.length > 0 && <p className="small" style={{ margin: 0 }} data-testid="basket-summary">{basketSummary(counts)}</p>}
        <div className="small muted">Для чего покупка?</div>
        <div className="chips">
          {(Object.keys(SCENARIO_LABEL) as CartScenario[]).map((s) => <button key={s} className="chip" aria-pressed={scenario === s} onClick={() => { setScenario(s); if (s === 'days') update((d) => markHint(d, 'days')); }}>{SCENARIO_LABEL[s]}</button>)}
        </div>
        {lines.length >= 3 && scenario !== 'days' && <Hint id="days" />}
        {eating && (
          <div className="segmented" role="group" aria-label="Приём пищи">
            {(Object.keys(MEAL_LABEL) as MealType[]).map((m) => <button key={m} aria-pressed={meal === m} onClick={() => setMeal(m)}>{MEAL_LABEL[m]}</button>)}
          </div>
        )}
        {scenario === 'days' && (
          <div className="segmented" role="group" aria-label="Сколько дней">
            {[2, 3, 4, 5, 7].map((n) => <button key={n} aria-pressed={days === n} onClick={() => setDays(n)}>{n} дн.</button>)}
          </div>
        )}
        {lines.map((l) => {
          const p = product(l.productId)!;
          const n = nutrientsFor(p, l.grams);
          const half = l.grams === Math.round((l.packs * p.packageWeight) / 2);
          const pm = produceModel(p);
          const loose = pm?.loose ? pm : null;
          const looseStep = loose ? (loose.kind === 'piece' ? loose.unitGrams : 100) : 0;
          // В обычной покупке — сколько берём (упаковки, штуки, цена), без «съесть всю упаковку»
          const pieces = naturalPurchase(p, edibleFromGross(p, l.packs * p.packageWeight));
          const byWeight = !!p.refUnits;
          const u = p.unit === 'ml' ? 'мл' : 'г';
          const meta = eating
            ? `Съесть: ${byWeight ? `≈ ${l.grams} ${u}` : portionLabel(p, l.grams)} · ${Math.round(n.kcal)} ккал · ${Math.round(n.protein)} г белка`
            : byWeight
              // Общий справочник без штук: упаковки нет, только примерный вес покупки
              ? 'Из общего справочника · примерный вес'
              : loose
              // 1.21.0: свежее россыпью — без выдуманной упаковки, только примерный вес покупки
              ? (naturalPurchase(p, l.grams) ?? '').replace(/^[^,]*, /, '')
              : [`${l.packs} × ${p.packageWeight} ${p.unit === 'ml' ? 'мл' : 'г'}`, pieces ? `≈ ${pieces.split(',')[0]}` : ''].filter(Boolean).join(' · ');
          return (
            <div key={l.key} className="product">
              <div className="grow">
                <div className="name">{shortName(p)}</div>
                <div className="meta">{meta}</div>
                <div className="row wrap" style={{ marginTop: 8 }}>
                  {byWeight ? (
                    <div className="qty" aria-label="Количество">
                      <button aria-label="Меньше" onClick={() => setLine(l.key, (x) => (x.grams <= REF_STEP ? null : { ...x, grams: x.grams - REF_STEP, packs: 1 }))}>−</button>
                      <span>≈ {l.grams} {u}</span>
                      <button aria-label="Больше" onClick={() => setLine(l.key, (x) => ({ ...x, grams: x.grams + REF_STEP, packs: 1 }))}>+</button>
                    </div>
                  ) : loose ? (
                    // 1.21.0: свежее россыпью — штуками (или примерно по 100 г), без выдуманных «упаковок»
                    <div className="qty" aria-label="Количество">
                      <button aria-label="Меньше" onClick={() => setLine(l.key, (x) => { const g = x.grams - looseStep; return g < looseStep * 0.5 ? null : { ...x, grams: g, packs: Math.max(1, Math.ceil(g / p.packageWeight)) }; })}>−</button>
                      <span>{produceAmount(p, l.grams, loose)}</span>
                      <button aria-label="Больше" onClick={() => setLine(l.key, (x) => { const g = x.grams + looseStep; return { ...x, grams: g, packs: Math.max(1, Math.ceil(g / p.packageWeight)) }; })}>+</button>
                    </div>
                  ) : (
                  <div className="qty" aria-label="Количество упаковок">
                    <button aria-label="Меньше" onClick={() => setLine(l.key, (x) => (x.packs <= 1 ? null : { ...x, packs: x.packs - 1, grams: Math.min(x.grams, (x.packs - 1) * p.packageWeight) }))}>−</button>
                    <span>{l.packs} уп.</span>
                    <button aria-label="Больше" onClick={() => setLine(l.key, (x) => ({ ...x, packs: x.packs + 1 }))}>+</button>
                  </div>
                  )}
                  {eating && !loose && !byWeight && (
                    <div className="segmented" style={{ padding: 3 }}>
                      <button aria-pressed={!half} onClick={() => setLine(l.key, (x) => ({ ...x, grams: p.packageWeight * Math.max(1, Math.round(x.grams / p.packageWeight) || 1) }))}>Целиком</button>
                      <button aria-pressed={half} onClick={() => setLine(l.key, (x) => ({ ...x, grams: Math.round((x.packs * p.packageWeight) / 2) }))}>Половина</button>
                    </div>
                  )}
                </div>
              </div>
              <button className="icon-btn" aria-label="Убрать" onClick={() => setLine(l.key, () => null)}><Icon name="trash" /></button>
            </div>
          );
        })}
        {!lines.length && <p className="empty">Корзина пуста.</p>}
        {lines.length > 0 && (
          <>
            {summary && <p style={{ margin: 0 }}>{summary}</p>}
            {a.warnings.map((w) => <p key={w} className="note" style={{ margin: 0 }}>{w}</p>)}
            {a.suggestions.length > 0 && <h3 style={{ marginTop: 6 }}>Что можно сделать</h3>}
            {a.suggestions.map((s) => (
              <div key={s.id} className="card">
                <b>{s.title}</b>
                <p className="small muted" style={{ margin: '4px 0 10px' }}>{s.reason}</p>
                {s.kind !== 'info' && <button className="btn small secondary" onClick={() => {
                  if (s.add) for (const it of s.add) { const p = product(it.productId)!; setLines((ls) => [...ls, { key: uid(), productId: p.id, packs: 1, grams: it.grams }]); }
                  if (s.replace) setLines((ls) => ls.map((l) => (l.key === s.replace!.from ? { key: uid(), productId: s.replace!.to.productId, packs: l.packs, grams: s.replace!.to.grams } : l)));
                  if (s.setGrams) setLines((ls) => ls.map((l) => (l.key === s.setGrams!.key ? { ...l, grams: s.setGrams!.grams } : l)));
                }}>{s.kind === 'replace' ? 'Заменить' : s.kind === 'portion' ? 'Взять половину' : 'Добавить'}</button>}
              </div>
            ))}
            {lines.length > 1 && (
              <details open={cook || undefined} onToggle={(e) => setCooking((e.target as HTMLDetailsElement).open)}>
                <summary>Собрать трапезу</summary>
                {cooking && <CartMeals lines={lines.map((l) => ({ productId: l.productId, grams: l.packs * product(l.productId)!.packageWeight }))}
                  onAdd={(items) => { setLines((ls) => [...ls, ...items.filter((it) => !ls.some((l) => l.productId === it.productId)).map((it) => ({ key: uid(), productId: it.productId, packs: 1, grams: it.grams }))]); toast('Добавила недостающее в корзину'); }} />}
              </details>
            )}
            <p className="tiny muted" style={{ margin: 0 }}>«Куплено, в холодильник» только кладёт продукты в холодильник, в дневник ничего не записывается. «Съедено сейчас» записывает в дневник {eating ? 'выбранное («Целиком» или «Половина»)' : 'целые упаковки'}, остальное уходит в холодильник.</p>
          </>
        )}
      </div>
    </Sheet>
  );
}

/** Блюда из выбранного: несколько приёмов пищи, сначала из корзины и того, что дома. Ничего не записывает. */
function CartMeals({ lines, onAdd }: { lines: ComboItem[]; onAdd: (items: ComboItem[]) => void }) {
  const { ctx, product } = useStore();
  const r = useMemo(() => mealsFromCart(ctx(), lines), [ctx, lines.map((l) => l.productId + l.grams).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const FROM = { selected: 'в корзине', home: 'есть дома', buy: 'докупить' } as const;
  return (
    <div className="stack" style={{ marginTop: 8 }}>
      {r.note && <p className="tip" style={{ margin: 0 }}>{r.note}</p>}
      {r.meals.map((m, k) => (
        <div key={k} className="card">
          <b>{MEAL_LABEL[m.meal]}</b> <span className="small muted">≈ {Math.round(m.kcal)} ккал · {Math.round(m.protein)} г белка</span>
          <ul className="small" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {m.items.map((i) => { const p = product(i.productId); return p ? <li key={i.productId}>{shortName(p)} <span className="muted">{portionLabel(p, i.grams)}</span> <span className={`badge${i.from === 'home' ? ' home' : ''}`}>{FROM[i.from]}</span></li> : null; })}
          </ul>
        </div>
      ))}
      {r.leftover.length > 0 && <p className="small muted" style={{ margin: 0 }}>Без пары остались: {r.leftover.join(', ')}.</p>}
      {r.buy.length > 0 ? <button className="btn small secondary" onClick={() => onAdd(r.buy)}>Добавить недостающее в корзину</button>
        : r.meals.length > 0 && <p className="small muted" style={{ margin: 0 }}>Докупать ничего не нужно.</p>}
      <p className="tiny muted" style={{ margin: 0 }}>Это план: в дневник и холодильник ничего не попадёт, пока не отметишь «Куплено» или «Съедено». Наличие в магазине не гарантировано.</p>
    </div>
  );
}
