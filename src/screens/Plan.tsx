import { isExpired } from '../domain/fridge';
import { useMemo, useState } from 'react';
import { logCombo } from '../app/actions';
import { useStore } from '../app/store';
import { moveToNextDay, spoilsBy, toggleAway } from '../recommend/flexPlan';
import { addDays, humanDate, todayISO, uid } from '../domain/dates';
import { nutrientsFor, portionLabel, sumNutrients } from '../domain/nutrition';
import { MEAL_LABEL } from '../domain/targets';
import type { Plan as PlanT } from '../domain/types';
import { alternativesFor, generatePlan, planDayTotals, replaceMeal, swapAndRebalance } from '../recommend/planner';
import { ShoppingList, useMissingFromPlan, useShoppingList } from '../ui/ShoppingList';
import { plural } from '../domain/naturalUnits';
import { restoreToShopping } from '../domain/shopping';
import { addMissingToCart, planCartScenario, type CartScenario } from '../recommend/cart';
import { generateVariants, situationMeal } from '../recommend/engine';
import { shortName } from '../ui/common';
import { Icon } from '../ui/Icon';
import { Sheet } from '../ui/Sheet';
import { VariantCard } from '../ui/VariantCard';

type Mode = 'meal' | 'today' | 'tomorrow' | '3' | '7';
const MODES: { id: Mode; label: string }[] = [
  { id: 'meal', label: 'Один приём' },
  { id: 'today', label: 'Сегодня' },
  { id: 'tomorrow', label: 'Завтра' },
  { id: '3', label: '3 дня' },
  { id: '7', label: 'Неделя' },
];

export function Plan({ goCart }: { goCart?: (scenario: CartScenario) => void }) {
  const { data, update, ctx, product, toast, commit } = useStore();
  const [mode, setMode] = useState<Mode>('today');
  const [mealMenu, setMealMenu] = useState<string | null>(null);
  const [meals, setMeals] = useState(data.profile!.mealsPerDay);
  const [problems, setProblems] = useState<string[]>([]);
  const [swap, setSwap] = useState<{ d: number; m: number; i: number } | null>(null);
  const [tab, setTab] = useState<'plan' | 'list' | 'saved'>('plan');
  const [seed, setSeed] = useState(1);
  const plan = data.plan;
  const today = todayISO();

  const oneMeal = useMemo(() => (mode === 'meal' ? generateVariants(ctx(), { situation: situationMeal('surprise', new Date().getHours()) }) : null), [mode, data.diary]); // eslint-disable-line react-hooks/exhaustive-deps

  const build = () => {
    const start = mode === 'tomorrow' ? addDays(today, 1) : today;
    const days = mode === '3' ? 3 : mode === '7' ? 7 : 1;
    const r = generatePlan(ctx(), { startDate: start, days, mealsPerDay: meals, snacks: data.profile!.snacks, respectEaten: mode !== 'tomorrow' });
    setProblems(r.problems);
    update((d) => ({ ...d, plan: r.plan, shoppingChecked: [] }));
    setTab('plan');
  };

  const setPlan = (p: PlanT) => update((d) => ({ ...d, plan: p }));
  const eatenHere = (date: string, meal: string) => data.diary.some((e) => e.date === date && e.meal === meal && e.source !== 'skip');
  /** «Пересобрать остаток дня»: с первого ещё не съеденного приёма, закреплённые и «вне дома» не трогаем. */
  const rebuildRest = (di: number) => {
    if (!plan) return;
    const day = plan.days[di];
    const mi = day.meals.findIndex((m) => !m.away && !m.locked && !eatenHere(day.date, m.meal));
    if (mi < 0) { toast('Пересобирать нечего: всё уже съедено или закреплено'); return; }
    setSeed((s) => s + 11);
    const next = replaceMeal(ctx(), plan, di, mi, seed + 11, false);
    // приёмы «вне дома» оставляем как были
    const away = new Map(day.meals.map((m, k) => [k, m] as const).filter(([, m]) => m.away));
    setPlan({ ...next, days: next.days.map((d, k) => k !== di ? d : { ...d, meals: d.meals.map((m, j) => away.get(j) ?? m) }) });
    toast('Пересобрала остаток дня');
  };
  const list = useShoppingList();
  const notBuying = useMissingFromPlan();
  const missing = list.filter((l) => l.packs > 0);
  // 1.21.1: перед покупкой — сколько товаров и примерно сколько это стоит (цены каталога, не живые)
  const missingCost = missing.reduce((s, l) => s + (l.price ?? 0) * l.packs, 0);
  const missingNoPrice = missing.filter((l) => l.price == null).length;
  const buyMissing = () => {
    if (!plan) return;
    const r = addMissingToCart(data.cart ?? [], missing, (id) => product(id)?.packageWeight ?? 100, uid);
    if (r.added) commit((d) => ({ ...d, cart: addMissingToCart(d.cart ?? [], missing, (id) => product(id)?.packageWeight ?? 100, uid).lines }), `Положила в корзину: ${r.added} поз.`);
    else toast('Всё недостающее уже в корзине');
    goCart?.(planCartScenario(plan.days, today));
  };

  return (
    <div className="stack-l">
      <div className="topbar"><span className="logo">Мой рацион</span></div>
      <div className="segmented" role="group" aria-label="Раздел рациона">
        <button aria-pressed={tab === 'plan'} onClick={() => setTab('plan')}>Меню</button>
        <button aria-pressed={tab === 'list'} onClick={() => setTab('list')}>Покупки{list.filter((l) => l.packs > 0).length ? ` · ${list.filter((l) => l.packs > 0).length}` : ''}</button>
        <button aria-pressed={tab === 'saved'} onClick={() => setTab('saved')}>Любимые дни</button>
      </div>

      {tab === 'plan' && (
        <>
          <div className="chips">{MODES.map((m) => <button key={m.id} className="chip" aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>{m.label}</button>)}</div>
          {mode !== 'meal' && (
            <div className="card">
              <div className="row between">
                <span>Приёмов пищи в день</span>
                <div className="qty"><button aria-label="Меньше" onClick={() => setMeals((x) => Math.max(2, x - 1))}>−</button><span>{meals}</span><button aria-label="Больше" onClick={() => setMeals((x) => Math.min(5, x + 1))}>+</button></div>
              </div>
              <p className="small muted">Строго по часам есть не нужно, это просто ориентир. Цель: около {data.profile!.calorieTarget} ккал и {data.profile!.proteinMin}–{data.profile!.proteinMax} г белка в среднем.</p>
              <button className="btn block" onClick={build}><Icon name="sparkle" />{plan ? 'Составить заново' : 'Составить рацион'}</button>
            </div>
          )}
          {mode === 'meal' && oneMeal && (
            <div className="stack">
              {oneMeal.variants.map((v) => <VariantCard key={v.key} combo={v} tier={v.tier} meal={situationMeal('surprise', new Date().getHours())} />)}
              {oneMeal.note && <p className="tip">{oneMeal.note}</p>}
            </div>
          )}
          {problems.map((p) => <p key={p} className="note">{p}</p>)}
          {mode !== 'meal' && plan && plan.days.map((day, di) => {
            const t = planDayTotals(ctx(), day);
            return (
              <section key={day.date} className="stack">
                <div className="row between">
                  <h2 style={{ margin: '12px 0 0' }}>{humanDate(day.date, today).replace(/^./, (c) => c.toUpperCase())}</h2>
                  <button className="btn ghost small" onClick={() => { update((d) => ({ ...d, savedDays: [...d.savedDays, { id: uid(), title: `День ${d.savedDays.length + 1}: ${Math.round(t.kcal)} ккал`, meals: day.meals.map(({ away: _a, ...m }) => m) }] })); toast('День сохранён в любимые'); }}><Icon name="heart" />Сохранить</button>
                </div>
                {day.date === today && <button className="btn ghost small" style={{ alignSelf: 'flex-start' }} onClick={() => rebuildRest(di)}>Пересобрать остаток дня</button>}
                <div className="small muted">{Math.round(t.kcal)} ккал · {Math.round(t.protein)} г белка</div>
                {day.meals.map((m, mi) => {
                  const mt = sumNutrients(m.items.map((i) => nutrientsFor(product(i.productId)!, i.grams)));
                  return (
                    <div key={mi} className="card">
                      <div className="row between"><b>{MEAL_LABEL[m.meal]}{m.away ? ' · вне дома' : ''}</b><span className="small muted">{m.away ? 'покупать не нужно' : `${Math.round(mt.kcal)} ккал · ${Math.round(mt.protein)} г белка`}</span></div>
                      {!m.away && m.items.map((it, ii) => {
                        const p = product(it.productId)!;
                        return (
                          <div key={ii} className="list-row">
                            <div className="grow"><div style={{ fontSize: 15 }}>{shortName(p)}</div><div className="small muted">{portionLabel(p, it.grams)}{data.fridge.some((f) => f.productId === p.id && f.remainingGrams > 0 && !isExpired(f, today)) && !notBuying.has(p.id) ? ' · есть дома' : ''}</div>
                              {notBuying.has(p.id) && <div className="small planned-missing">Нет: убрано из покупок · <button className="link-btn" style={{ fontSize: "inherit", color: "inherit", padding: 0 }} onClick={() => update((d) => restoreToShopping(d, p.id))}>Вернуть в покупки</button> или замени</div>}</div>
                            <button className="icon-btn" aria-label={`Заменить ${shortName(p)}`} onClick={() => setSwap({ d: di, m: mi, i: ii })}><Icon name="swap" /></button>
                          </div>
                        );
                      })}
                      {/* 1.21.1: на виду «Съедено» и «Хочу другое»; перенос, «вне дома» и «закрепить» — под «⋯», функции те же */}
                      <div className="row wrap" style={{ marginTop: 10 }}>
                        {day.date === today && (data.diary.some((e) => e.date === today && e.meal === m.meal)
                          ? <span className="small muted">Записано</span>
                          : <button className="btn small" onClick={() => { commit((d) => (d.diary.some((e) => e.date === today && e.meal === m.meal) ? d : logCombo(d, m.items, m.meal, product, today, 'accepted'))); }}>Съедено</button>)}
                        {m.away ? (
                          <button className="btn ghost small" onClick={() => setPlan(toggleAway(plan, di, mi))}>Всё же поем дома</button>
                        ) : <>
                        <button className="btn ghost small" onClick={() => { setSeed((s) => s + 7); setPlan(replaceMeal(ctx(), plan, di, mi, seed + 7)); toast('Заменила и пересобрала остаток дня'); }}>Хочу другое</button>
                        <button className="btn ghost small" aria-expanded={mealMenu === `${di}:${mi}`} aria-label={`Ещё действия: ${MEAL_LABEL[m.meal]}`} onClick={() => setMealMenu((x) => (x === `${di}:${mi}` ? null : `${di}:${mi}`))}>⋯</button>
                        </>}
                      </div>
                      {!m.away && mealMenu === `${di}:${mi}` && (
                        <div className="row wrap" style={{ marginTop: 6 }}>
                          {day.date >= today && !eatenHere(day.date, m.meal) && <button className="btn ghost small" onClick={() => {
                            const spoil = spoilsBy(plan, di, mi, data.fridge);
                            setMealMenu(null);
                            commit((d) => ({ ...d, plan: d.plan && moveToNextDay(d.plan, di, mi) }), spoil.length ? `Перенесла на завтра. Проверь срок: ${spoil.join(', ')}` : 'Перенесла на завтра');
                          }}>Не сегодня</button>}
                          {day.date === today && !eatenHere(day.date, m.meal) && <button className="btn ghost small" onClick={() => { setMealMenu(null); setPlan(toggleAway(plan, di, mi)); }}>Поем вне дома</button>}
                          <button className="btn ghost small" onClick={() => { setMealMenu(null); update((d) => ({ ...d, plan: d.plan && { ...d.plan, days: d.plan.days.map((x, xi) => xi !== di ? x : { ...x, meals: x.meals.map((y, yi) => yi !== mi ? y : { ...y, locked: !y.locked }) }) } })); }}>{m.locked ? 'Открепить' : 'Закрепить'}</button>
                        </div>
                      )}
                      {m.locked && <span className="tiny muted">Закреплён: при «Составить заново» не меняется</span>}
                    </div>
                  );
                })}
              </section>
            );
          })}
          {mode !== 'meal' && plan && (missing.length > 0
            ? <>
                <button className="btn block" onClick={buyMissing}><Icon name="cart" />Купить недостающее · {missing.length} {plural(missing.length, ['товар', 'товара', 'товаров'])}{missingCost > 0 ? ` ≈ ${Math.round(missingCost / 10) * 10} ₽` : ''}</button>
                {missingCost > 0 && <p className="tiny muted" style={{ margin: 0 }}>Сумма по ценам на дату проверки каталога{missingNoPrice ? `, без ${missingNoPrice} ${plural(missingNoPrice, ['товара', 'товаров', 'товаров'])} без цены` : ''}: в магазине может отличаться.</p>}
              </>
            : <p className="small muted center">Всё для этого рациона уже есть дома</p>)}
          {mode !== 'meal' && !plan && <p className="empty">Нажми «Составить рацион», и я подберу меню из готовой еды с учётом холодильника и твоих предпочтений.</p>}
        </>
      )}

      {tab === 'list' && <ShoppingList />}

      {tab === 'saved' && (
        <section className="stack">
          {!data.savedDays.length && <p className="empty">Сохраняй удачные дни кнопкой «Сохранить», их можно будет повторить одним нажатием.</p>}
          {data.savedDays.map((s) => (
            <div key={s.id} className="card">
              <b>{s.title}</b>
              <p className="small muted">{s.meals.map((m) => `${MEAL_LABEL[m.meal]}: ${m.items.map((i) => shortName(product(i.productId)!)).join(', ')}`).join(' · ')}</p>
              <div className="row wrap">
                <button className="btn small" onClick={() => { update((d) => ({ ...d, plan: { createdAt: new Date().toISOString(), days: [{ date: today, meals: s.meals }] } })); setMode('today'); setTab('plan'); toast('День применён на сегодня'); }}>Повторить сегодня</button>
                <button className="btn ghost small" onClick={() => { update((d) => ({ ...d, plan: { createdAt: new Date().toISOString(), days: [{ date: addDays(today, 1), meals: s.meals }] } })); setMode('tomorrow'); setTab('plan'); toast('День применён на завтра'); }}>На завтра</button>
                <button className="icon-btn" aria-label="Удалить" onClick={() => update((d) => ({ ...d, savedDays: d.savedDays.filter((x) => x.id !== s.id) }))}><Icon name="trash" /></button>
              </div>
            </div>
          ))}
        </section>
      )}

      {swap && plan && (
        <Sheet title="Заменить блюдо" onClose={() => setSwap(null)}>
          <div className="stack">
            {alternativesFor(ctx(), plan.days[swap.d].meals[swap.m].items[swap.i], new Set(plan.days[swap.d].meals[swap.m].items.map((i) => i.productId)), 6).map((alt) => {
              const p = product(alt.productId)!;
              const n = nutrientsFor(p, alt.grams);
              return (
                <button key={alt.productId} className="product" style={{ border: 0, textAlign: 'left', width: '100%', cursor: 'pointer' }}
                  onClick={() => { setPlan(swapAndRebalance(ctx(), plan, swap.d, swap.m, swap.i, alt, seed)); setSwap(null); toast('Заменено, остаток дня перестроен'); }}>
                  <div className="grow"><div className="name">{shortName(p)}</div><div className="meta">{portionLabel(p, alt.grams)} · {Math.round(n.kcal)} ккал · {Math.round(n.protein)} г белка</div></div>
                </button>
              );
            })}
          </div>
        </Sheet>
      )}
    </div>
  );
}
