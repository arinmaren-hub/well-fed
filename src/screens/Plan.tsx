import { useMemo, useState } from 'react';
import { buy, logCombo } from '../app/actions';
import { useStore } from '../app/store';
import { addDays, humanDate, todayISO, uid } from '../domain/dates';
import { nutrientsFor, portionLabel, sumNutrients } from '../domain/nutrition';
import { MEAL_LABEL } from '../domain/targets';
import type { Plan as PlanT } from '../domain/types';
import { alternativesFor, generatePlan, planDayTotals, replaceMeal, shoppingList, swapAndRebalance } from '../recommend/planner';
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

export function Plan() {
  const { data, update, ctx, product, toast } = useStore();
  const [mode, setMode] = useState<Mode>('today');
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
  const list = plan ? shoppingList([...data.userProducts, ...ctx().products], { ...plan, days: [...plan.days, { date: '', meals: [{ meal: 'snack', items: data.shoppingExtra }] }] }, data.fridge, today) : shoppingList(ctx().products, { createdAt: '', days: [{ date: '', meals: [{ meal: 'snack', items: data.shoppingExtra }] }] }, data.fridge, today);

  return (
    <div className="stack-l">
      <div className="topbar"><span className="logo">Мой рацион</span></div>
      <div className="segmented" role="tablist">
        <button role="tab" aria-pressed={tab === 'plan'} onClick={() => setTab('plan')}>Меню</button>
        <button role="tab" aria-pressed={tab === 'list'} onClick={() => setTab('list')}>Покупки{list.filter((l) => l.packs > 0).length ? ` · ${list.filter((l) => l.packs > 0).length}` : ''}</button>
        <button role="tab" aria-pressed={tab === 'saved'} onClick={() => setTab('saved')}>Любимые дни</button>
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
              <p className="small muted">Строго по часам есть не нужно — это просто ориентир. Цель: около {data.profile!.calorieTarget} ккал и {data.profile!.proteinMin}–{data.profile!.proteinMax} г белка в среднем.</p>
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
                  <button className="btn ghost small" onClick={() => { update((d) => ({ ...d, savedDays: [...d.savedDays, { id: uid(), title: `День ${d.savedDays.length + 1}: ${Math.round(t.kcal)} ккал`, meals: day.meals }] })); toast('День сохранён в любимые'); }}><Icon name="heart" />Сохранить</button>
                </div>
                <div className="small muted">{Math.round(t.kcal)} ккал · {Math.round(t.protein)} г белка{t.fiber != null ? ` · клетчатка от ${Math.round(t.fiber)} г (известна не для всех продуктов)` : ''}</div>
                {day.meals.map((m, mi) => {
                  const mt = sumNutrients(m.items.map((i) => nutrientsFor(product(i.productId)!, i.grams)));
                  return (
                    <div key={mi} className="card">
                      <div className="row between"><b>{MEAL_LABEL[m.meal]}</b><span className="small muted">{Math.round(mt.kcal)} ккал · {Math.round(mt.protein)} г белка</span></div>
                      {m.items.map((it, ii) => {
                        const p = product(it.productId)!;
                        return (
                          <div key={ii} className="list-row">
                            <div className="grow"><div style={{ fontSize: 15 }}>{shortName(p)}</div><div className="small muted">{portionLabel(p, it.grams)}{data.fridge.some((f) => f.productId === p.id) ? ' · есть дома' : ''}</div></div>
                            <button className="icon-btn" aria-label={`Заменить ${shortName(p)}`} onClick={() => setSwap({ d: di, m: mi, i: ii })}><Icon name="swap" /></button>
                          </div>
                        );
                      })}
                      <div className="row wrap" style={{ marginTop: 10 }}>
                        <button className="btn ghost small" onClick={() => { setSeed((s) => s + 7); setPlan(replaceMeal(ctx(), plan, di, mi, seed + 7)); toast('Заменил и перестроил остаток дня'); }}>Заменить приём</button>
                        {day.date === today && <button className="btn small" onClick={() => { update((d) => logCombo(d, m.items, m.meal, product)); toast(`${MEAL_LABEL[m.meal]} записан`); }}>Съел</button>}
                        <button className="btn ghost small" onClick={() => { update((d) => ({ ...d, plan: d.plan && { ...d.plan, days: d.plan.days.map((x, xi) => xi !== di ? x : { ...x, meals: x.meals.map((y, yi) => yi !== mi ? y : { ...y, locked: !y.locked }) }) } })); }}>{m.locked ? 'Закреплён' : 'Закрепить'}</button>
                      </div>
                    </div>
                  );
                })}
              </section>
            );
          })}
          {mode !== 'meal' && !plan && <p className="empty">Нажми «Составить рацион» — подберу меню из готовой еды с учётом холодильника и твоих предпочтений.</p>}
        </>
      )}

      {tab === 'list' && (
        <section className="stack">
          {!list.length && <p className="empty">Список пуст. Составь рацион или добавь варианты из рекомендаций.</p>}
          {list.map((l) => {
            const checked = data.shoppingChecked.includes(l.productId);
            return (
              <label key={l.productId} className="card check" style={{ alignItems: 'flex-start' }}>
                <input type="checkbox" checked={checked || l.packs === 0} disabled={l.packs === 0} onChange={() => update((d) => ({ ...d, shoppingChecked: checked ? d.shoppingChecked.filter((x) => x !== l.productId) : [...d.shoppingChecked, l.productId] }))} />
                <span className="grow">
                  <span style={{ textDecoration: checked ? 'line-through' : undefined }}>{l.name.split(',')[0]}</span><br />
                  <span className="small muted">{l.packs > 0 ? `${l.packs} уп.` : 'Уже есть дома'}{l.haveGrams > 0 && l.packs > 0 ? ` · дома есть ${Math.round(l.haveGrams)} г` : ''}{l.price && l.packs ? ` · ≈ ${l.price * l.packs} ₽` : ''}</span>
                </span>
              </label>
            );
          })}
          {list.some((l) => l.packs > 0) && (
            <div className="grid2">
              <button className="btn" onClick={() => {
                update((d) => {
                  let nd = d;
                  for (const l of list) if (l.packs > 0 && (d.shoppingChecked.includes(l.productId))) nd = buy(nd, product(l.productId)!, l.packs);
                  return { ...nd, shoppingChecked: [], shoppingExtra: nd.shoppingExtra.filter((x) => !d.shoppingChecked.includes(x.productId)) };
                });
                toast('Отмеченные покупки — в холодильнике');
              }}>Купил отмеченное</button>
              <button className="btn ghost" onClick={() => update((d) => ({ ...d, shoppingExtra: [], shoppingChecked: [] }))}>Очистить доп. позиции</button>
            </div>
          )}
          {list.some((l) => l.price == null && l.packs > 0) && <p className="tiny muted">Цены указаны только там, где они известны по карточке товара на дату проверки.</p>}
        </section>
      )}

      {tab === 'saved' && (
        <section className="stack">
          {!data.savedDays.length && <p className="empty">Сохраняй удачные дни кнопкой «Сохранить» — их можно будет повторить одним нажатием.</p>}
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
