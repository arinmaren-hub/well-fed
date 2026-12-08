import { useMemo, useState } from 'react';
import { currentMeal, logEaten } from '../app/actions';
import { useStore } from '../app/store';
import { nowTime, todayISO, uid } from '../domain/dates';
import { chosen } from '../domain/prefs';
import { MEAL_LABEL } from '../domain/targets';
import type { MealType } from '../domain/types';
import {
  comboTips, lineInfo, venueAllergyNote, mealTarget, productFor, suggestOrders, totals, variantLabel, variantNut,
  type ChainItem, type ChainVenue, type Line, type LineInfo,
} from '../recommend/venueCombo';

/** Меню сетевого заведения: подбор готового заказа или своё комбо с подсказками. Данные — из сторонних источников. */

const r0 = (n: number) => Math.round(n);
const kcalText = (kmin: number, kmax: number) => (Math.abs(kmax - kmin) >= 5 ? `≈ ${r0(kmin)}–${r0(kmax)} ккал` : `≈ ${r0((kmin + kmax) / 2)} ккал`);
const MEALS: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];

const STATUS_NOTE: Record<string, string> = {
  conflict: 'Источники расходятся — показан диапазон, в дневник запишется середина.',
  estimate: 'Оценка: пересчитано из данных на 100 г, вес порции не подтверждён.',
  review: 'Цифры похожи на ошибку в источнике, уточняется. Записать пока нельзя.',
  missing: 'КБЖУ для этой позиции нет — записать не получится.',
};

export function ChainMenu({ venue, onDone }: { venue: ChainVenue; onDone: () => void }) {
  const { update, toast, ctx, products, data } = useStore();
  const allergies = data.profile?.allergies ?? [];
  const isVit = venue.id === 'vkusnoitochka';
  const [mode, setMode] = useState<'pick' | 'menu'>('pick');
  const [meal, setMeal] = useState<MealType>(currentMeal());
  const [seed, setSeed] = useState(0);
  const [lines, setLines] = useState<Line[]>([]);
  const groups = useMemo(() => [...new Set(venue.items.map((i) => i.group))], [venue]);
  const [group, setGroup] = useState(groups[0]);
  const [item, setItem] = useState<ChainItem | null>(null);
  const [vi, setVi] = useState(0);

  const c = ctx();
  const target = mealTarget(c, meal);
  const suggestions = useMemo(() => (mode === 'pick' ? suggestOrders(c, venue, meal, seed) : null), [mode, meal, seed, venue]); // eslint-disable-line react-hooks/exhaustive-deps
  const infos = lines.map((l) => lineInfo(venue, l)).filter(Boolean) as LineInfo[];
  const sum = totals(infos);
  const tips = comboTips(venue, infos, target.kcal, target.protein, meal);
  const loggable = infos.filter((l) => l.known && l.variant.status !== 'review');

  const addLine = (l: Line) => setLines((x) => [...x, l]);
  const removeLine = (i: number) => setLines((x) => x.filter((_, k) => k !== i));

  const logAll = (src: LineInfo[]) => {
    const list = src.filter((l) => l.known && l.variant.status !== 'review');
    if (!list.length) return;
    update((d) => {
      let next = d;
      for (const l of list) {
        const p = productFor(products, l.variant);
        // Позиция есть в каталоге — записываем через него (учитываются предпочтения); иначе — оценкой из меню
        if (p && l.variant.status !== 'conflict') next = logEaten(next, p, p.packageWeight, meal);
        else next = { ...next, diary: [...next.diary, {
          id: uid(), date: todayISO(), time: nowTime(), meal, productId: p?.id ?? null,
          name: `${l.item.name}${l.variant.label ? `, ${l.variant.label}` : ''} (${venue.name})`, grams: l.variant.size,
          nutrients: { kcal: r0(l.kcal), protein: l.protein ?? 0, ...(l.protein == null ? { proteinUnknown: true } : {}), fat: l.fat, carbs: l.carbs, fiber: null },
          approximate: true, source: 'restaurant' as const }], prefs: p ? chosen(next.prefs, [p.id]) : next.prefs };
      }
      return next;
    });
    toast(`${MEAL_LABEL[meal]} записан как приблизительная оценка`);
    onDone();
  };

  const variant = item?.variants[vi] ?? null;
  const vn = variant ? variantNut(variant) : null;

  return (
    <div className="stack">
      <div className="tip" style={{ margin: 0 }}>
        {venue.name}, {venue.city}. КБЖУ — со сторонних сайтов, не от сети, поэтому всё записывается как приблизительная оценка. Наличие лучше проверить на месте.
      </div>

      <div className="segmented" role="group" aria-label="Как выбрать">
        <button aria-pressed={mode === 'pick'} onClick={() => setMode('pick')}>{isVit ? 'Подобрать комбо' : 'Подобрать еду'}</button>
        <button aria-pressed={mode === 'menu'} onClick={() => setMode('menu')}>{isVit ? 'Собрать своё' : 'Выбрать из меню'}{lines.length ? ` · ${lines.length}` : ''}</button>
      </div>

      <div className="chips" role="group" aria-label="Приём пищи">
        {MEALS.map((m) => <button key={m} className="chip" aria-pressed={meal === m} onClick={() => setMeal(m)}>{MEAL_LABEL[m]}</button>)}
      </div>
      <p className="tiny muted" style={{ margin: 0 }}>По плану на {MEAL_LABEL[meal].toLowerCase()} сейчас ≈ {r0(target.kcal)} ккал и {r0(target.protein)} г белка.</p>

      {mode === 'pick' && suggestions && (
        <>
          {allergies.length > 0 && <p className="note" style={{ margin: 0 }}>Блюда с аллергенами по названию исключены, но полный состав блюд заведения неизвестен: при аллергии ({allergies.join(', ')}) безопасность не гарантирована — уточни у персонала.</p>}
          {suggestions.orders.map(({ lines: ls, variant: v }) => {
            const li = ls.map((l) => lineInfo(venue, l)!);
            const t = totals(li);
            return (
              <article key={v.key} className="card stack" style={{ gap: 8 }}>
                <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                  {li.map((l) => <li key={l.item.id + l.variant.productId}>{l.item.name}{variantLabel(l.variant) ? <span className="muted"> · {variantLabel(l.variant)}</span> : null}</li>)}
                </ul>
                <div className="row between"><b>{kcalText(t.kmin, t.kmax)}</b><span className="small muted">белок ≈ {r0(t.protein)} г</span></div>
                {v.reasons[0] && <div className="tiny muted">{v.reasons.filter((x) => !x.startsWith('Можно взять'))[0] ?? ''}</div>}
                <div className="grid2">
                  <button className="btn" onClick={() => logAll(li)}>Съел</button>
                  <button className="btn secondary" onClick={() => { setLines(ls); setMode('menu'); }}>Изменить</button>
                </div>
              </article>
            );
          })}
          {suggestions.note && <p className="tip" style={{ margin: 0 }}>{suggestions.note}</p>}
          {suggestions.orders.length > 0 && <button className="btn ghost small" onClick={() => setSeed((s) => s + 1)}>Другие варианты</button>}
        </>
      )}

      {mode === 'menu' && (
        <>
          {lines.length > 0 && (
            <section className="card stack" style={{ gap: 8 }} aria-live="polite">
              <b>{isVit ? 'Моё комбо' : 'Мой заказ'}</b>
              {infos.map((l, i) => (
                <div key={i} className="list-row">
                  <span className="grow small">{l.item.name}{variantLabel(l.variant) ? <span className="muted"> · {variantLabel(l.variant)}</span> : null}
                    <br /><span className="tiny muted">{l.known ? kcalText(l.kmin, l.kmax) : 'нет данных'}</span></span>
                  <button className="icon-btn" aria-label={`Убрать «${l.item.name}»`} onClick={() => removeLine(i)}>×</button>
                </div>
              ))}
              <div className="row between"><span>Итого</span><b>{kcalText(sum.kmin, sum.kmax)}</b></div>
              <div className="tiny muted">Белок {sum.proteinPartial ? 'не менее ' : '≈ '}{r0(sum.protein)} г · Ж ≈ {r0(sum.fat)} · У ≈ {r0(sum.carbs)} г</div>
              {tips.map((t) => (
                <div key={t.text} className="tip" style={{ margin: 0 }}>
                  {t.text}
                  {t.add && <div className="chips wrap" style={{ marginTop: 6 }}>
                    {t.add.map((a) => { const x = lineInfo(venue, a)!; return <button key={a.itemId + a.v} className="chip" onClick={() => addLine(a)}>+ {x.item.name}{x.variant.label ? ` (${x.variant.label})` : ''} · {r0(x.kcal)} ккал</button>; })}
                  </div>}
                </div>
              ))}
              <button className="btn block" disabled={!loggable.length} onClick={() => logAll(infos)}>Записать в дневник</button>
            </section>
          )}

          <div className="chips" role="group" aria-label="Раздел меню">
            {groups.map((g) => <button key={g} className="chip" aria-pressed={group === g} onClick={() => { setGroup(g); setItem(null); }}>{g}</button>)}
          </div>
          <div className="chips wrap">
            {venue.items.filter((i) => i.group === group).map((i) => (
              <button key={i.id} className="chip" aria-pressed={item?.id === i.id} onClick={() => { setItem(i); setVi(0); }}>{i.name}</button>
            ))}
          </div>
          {item && variant && vn && (
            <div className="card stack" style={{ gap: 8 }}>
              <b>{item.name}</b>
              {item.variants.length > 1 && (
                <div className="chips wrap" role="group" aria-label="Вариант">
                  {item.variants.map((v, i) => <button key={i} className="chip" aria-pressed={vi === i} onClick={() => setVi(i)}>{variantLabel(v) || `вариант ${i + 1}`}</button>)}
                </div>
              )}
              {item.variants.length === 1 && variantLabel(variant) && <div className="small muted">{variantLabel(variant)}</div>}
              <div className="row between" aria-live="polite"><span className="small">Калорийность</span><b>{vn.known ? kcalText(vn.kmin, vn.kmax) : 'нет данных'}</b></div>
              {vn.known && <div className="tiny muted">Б {vn.protein == null ? '—' : r0(vn.protein)} · Ж {vn.fat == null ? '—' : r0(vn.fat)} · У {vn.carbs == null ? '—' : r0(vn.carbs)} г</div>}
              {STATUS_NOTE[variant.status] && <p className="tip" style={{ margin: 0 }}>{STATUS_NOTE[variant.status]}</p>}
              {venueAllergyNote(item.name, item.group, allergies) && <p className="note" style={{ margin: 0 }}>{venueAllergyNote(item.name, item.group, allergies)}</p>}
              <button className="btn" disabled={!vn.known || variant.status === 'review'} onClick={() => { addLine({ itemId: item.id, v: vi }); toast(`Добавлено: ${item.name}`); }}>
                {isVit ? 'Добавить в комбо' : 'Добавить в заказ'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
