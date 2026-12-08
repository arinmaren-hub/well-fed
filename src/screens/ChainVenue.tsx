import { useMemo, useState } from 'react';
import { currentMeal, logEaten } from '../app/actions';
import { useStore } from '../app/store';
import { nowTime, todayISO, uid } from '../domain/dates';
import { chosen } from '../domain/prefs';
import { entryKey, habits } from '../recommend/habits';
import { wordScore } from '../domain/search';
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
  conflict: 'Источники расходятся, поэтому показан диапазон, в дневник запишется середина.',
  estimate: 'Оценка: пересчитано из данных на 100 г, вес порции не подтверждён.',
  review: 'Цифры похожи на ошибку в источнике, уточняется. Записать пока нельзя.',
  missing: 'КБЖУ для этой позиции нет, записать не получится.',
};

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
/** Поиск по меню: все слова запроса должны найтись в названии или разделе (с опечатками и синонимами), лучшие совпадения выше. */
export function searchMenu(items: ChainItem[], q: string): ChainItem[] {
  const words = norm(q).split(' ').filter(Boolean);
  if (!words.length) return items;
  const out: { i: ChainItem; s: number }[] = [];
  for (const i of items) {
    const h = norm(`${i.name} ${i.group}`);
    const tokens = h.split(' ');
    let s = 0;
    for (const w of words) { const x = h.includes(w) ? 2 : wordScore(w, h, tokens); if (!x) { s = -1; break; } s += x; }
    if (s > 0) out.push({ i, s });
  }
  return out.sort((a, b) => b.s - a.s).map((x) => x.i);
}
const ateLabel = (i: ChainItem) => (i.kind === 'drink' || i.role === 'drink' ? 'Уже выпил' : 'Уже съел');
const itemKcal = (i: ChainItem) => {
  const ks = i.variants.map(variantNut).filter((n) => n.known);
  if (!ks.length) return 'нет данных';
  const lo = Math.min(...ks.map((n) => n.kmin)), hi = Math.max(...ks.map((n) => n.kmax));
  return kcalText(lo, hi);
};

export function ChainMenu({ venue, onDone }: { venue: ChainVenue; onDone: () => void }) {
  const { ctx, products, data, update, commit } = useStore();
  const allergies = data.profile?.allergies ?? [];
  const draft = data.mealDrafts?.[venue.id];
  const [help, setHelp] = useState(false);
  const [trayOpen, setTrayOpen] = useState(false);
  const [meal, setMealState] = useState<MealType>(draft?.meal ?? currentMeal());
  const [seed, setSeed] = useState(0);
  const lines: Line[] = useMemo(() => (draft?.lines ?? []).filter((l) => lineInfo(venue, l)), [draft, venue]);
  const groups = useMemo(() => [...new Set(venue.items.map((i) => i.group))], [venue]);
  const [group, setGroup] = useState(groups[0]);
  const [q, setQ] = useState('');
  const [item, setItem] = useState<ChainItem | null>(null);
  const [vi, setVi] = useState(0);

  const c = ctx();
  const target = mealTarget(c, meal);
  const suggestions = useMemo(() => (help ? suggestOrders(c, venue, meal, seed) : null), [help, meal, seed, venue]); // eslint-disable-line react-hooks/exhaustive-deps
  const infos = lines.map((l) => lineInfo(venue, l)).filter(Boolean) as LineInfo[];
  const sum = totals(infos);
  const tips = comboTips(venue, infos, target.kcal, target.protein, meal);
  const loggable = infos.filter((l) => l.known && l.variant.status !== 'review');
  const shown = q.trim() ? searchMenu(venue.items, q) : venue.items.filter((i) => i.group === group);

  // «Как обычно»: позиции этого заведения, подтверждённые записью не меньше 3 разных дней за 30 дней
  const usual = useMemo(() => {
    const keyToLine = new Map<string, Line>();
    venue.items.forEach((it) => it.variants.forEach((v, k) => {
      const p = productFor(products, v);
      keyToLine.set(p ? p.id : entryKey({ productId: null, name: `${it.name}${v.label ? `, ${v.label}` : ''} (${venue.name})` }), { itemId: it.id, v: k });
    }));
    return habits(data.diary, todayISO(), (e) => keyToLine.has(entryKey(e)))
      .slice(0, 4)
      .map((h) => lineInfo(venue, keyToLine.get(h.key)!))
      .filter((l): l is LineInfo => !!l && l.known && l.variant.status !== 'review');
  }, [data.diary, venue, products]);

  /** Черновик хранится локально и не меняет дневник, пока не нажали «Уже съел». */
  const saveDraft = (next: Line[], m: MealType = meal) => update((d) => {
    const drafts = { ...(d.mealDrafts ?? {}) };
    if (next.length) drafts[venue.id] = { lines: next, meal: m, updatedAt: new Date().toISOString() };
    else delete drafts[venue.id];
    return { ...d, mealDrafts: drafts };
  });
  const setMeal = (m: MealType) => { setMealState(m); if (lines.length) saveDraft(lines, m); };
  const addLine = (l: Line) => saveDraft([...lines, l]);
  const removeLine = (i: number) => saveDraft(lines.filter((_, k) => k !== i));

  const logAll = (src: LineInfo[], clearDraft: boolean) => {
    const list = src.filter((l) => l.known && l.variant.status !== 'review');
    if (!list.length) return;
    commit((d) => {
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
      if (clearDraft && next.mealDrafts?.[venue.id]) {
        const drafts = { ...next.mealDrafts };
        delete drafts[venue.id];
        next = { ...next, mealDrafts: drafts };
      }
      return next;
    }, 'Записала как примерную оценку');
    onDone();
  };

  const variant = item?.variants[vi] ?? null;
  const vn = variant ? variantNut(variant) : null;
  const canLog = !!vn?.known && variant?.status !== 'review';

  return (
    <div className="stack">
      <div className="tip" style={{ margin: 0 }}>
        {venue.name}, {venue.city}. КБЖУ взяты со сторонних сайтов, не от сети, поэтому всё записывается как приблизительная оценка. Наличие лучше проверить на месте.
      </div>

      <button className="btn secondary block" aria-expanded={help} onClick={() => setHelp((h) => !h)}>{help ? 'Скрыть подборку' : 'Помоги выбрать'}</button>

      <div className="chips" role="group" aria-label="Приём пищи">
        {MEALS.map((m) => <button key={m} className="chip" aria-pressed={meal === m} onClick={() => setMeal(m)}>{MEAL_LABEL[m]}</button>)}
      </div>

      {help && suggestions && (
        <>
          <p className="tiny muted" style={{ margin: 0 }}>По плану на {MEAL_LABEL[meal].toLowerCase()} сейчас ≈ {r0(target.kcal)} ккал и {r0(target.protein)} г белка.</p>
          {allergies.length > 0 && <p className="note" style={{ margin: 0 }}>Блюда с аллергенами по названию исключены, но полный состав блюд заведения неизвестен: при аллергии ({allergies.join(', ')}) безопасность не гарантирована. Уточни у персонала.</p>}
          {suggestions.orders.map(({ lines: ls, variant: v }, idx) => {
            const li = ls.map((l) => lineInfo(venue, l)!);
            const t = totals(li);
            return (
              <article key={v.key} className="card stack" style={{ gap: 8 }}>
                {idx === 0 && <span className="tiny muted">Лучший вариант</span>}
                <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                  {li.map((l) => <li key={l.item.id + l.variant.productId}>{l.item.name}{variantLabel(l.variant) ? <span className="muted"> · {variantLabel(l.variant)}</span> : null}</li>)}
                </ul>
                <div className="row between"><b>{kcalText(t.kmin, t.kmax)}</b><span className="small muted">белок ≈ {r0(t.protein)} г</span></div>
                {v.reasons[0] && <div className="tiny muted">{v.reasons.filter((x) => !x.startsWith('Можно взять'))[0] ?? ''}</div>}
                <div className="grid2">
                  <button className="btn" onClick={() => logAll(li, false)}>Уже съел</button>
                  <button className="btn secondary" onClick={() => { saveDraft(ls); setHelp(false); setTrayOpen(true); }}>Изменить</button>
                </div>
              </article>
            );
          })}
          {suggestions.note && <p className="tip" style={{ margin: 0 }}>{suggestions.note}</p>}
          {suggestions.orders.length > 0 && <button className="btn ghost small" onClick={() => setSeed((s) => s + 1)}>А что ещё?</button>}
        </>
      )}

      {usual.length > 0 && !help && (
        <section className="card stack" style={{ gap: 6 }} aria-label="Как обычно">
          <b>Как обычно</b>
          {usual.map((l) => (
            <div key={l.item.id + l.variant.productId} className="list-row" style={{ padding: '6px 0' }}>
              <span className="grow small">{l.item.name}{variantLabel(l.variant) ? <span className="muted"> · {variantLabel(l.variant)}</span> : null}<br /><span className="tiny muted">{kcalText(l.kmin, l.kmax)}</span></span>
              <button className="btn small" onClick={() => logAll([l], false)}>{ateLabel(l.item)}</button>
              <button className="btn ghost small" aria-label={`В трапезу: ${l.item.name}`} onClick={() => addLine({ itemId: l.item.id, v: l.item.variants.indexOf(l.variant) })}>+</button>
            </div>
          ))}
        </section>
      )}

      <label className="field">
        <span className="visually-hidden">Поиск по меню</span>
        <input className="input" type="search" name="wf-menu-search" autoComplete="off" enterKeyHint="search" placeholder={`Найти в меню «${venue.name}»`} value={q} onChange={(e) => { setQ(e.target.value); setItem(null); }} />
      </label>
      {!q.trim() && (
        <div className="chips" role="group" aria-label="Раздел меню">
          {groups.map((g) => <button key={g} className="chip" aria-pressed={group === g} onClick={() => { setGroup(g); setItem(null); }}>{g}</button>)}
        </div>
      )}

      <div role="list" aria-label="Позиции меню">
        {shown.length === 0 && <p className="small muted">Ничего не нашла. Попробуй другое слово.</p>}
        {shown.map((i) => (
          <div key={i.id} role="listitem">
            <button className="list-row item-row" aria-expanded={item?.id === i.id} onClick={() => { setItem(item?.id === i.id ? null : i); setVi(0); }}>
              <span className="grow">{i.name}{q.trim() ? <span className="tiny muted"> · {i.group}</span> : null}</span>
              <span className="small muted">{itemKcal(i)}</span>
            </button>
            {item?.id === i.id && variant && vn && (
              <div className="card stack" style={{ gap: 8, margin: '8px 0' }}>
                {item.variants.length > 1 && (
                  <div className="chips wrap" role="group" aria-label="Вариант">
                    {item.variants.map((v, k) => <button key={k} className="chip" aria-pressed={vi === k} onClick={() => setVi(k)}>{variantLabel(v) || `вариант ${k + 1}`}</button>)}
                  </div>
                )}
                {item.variants.length === 1 && variantLabel(variant) && <div className="small muted">{variantLabel(variant)}</div>}
                <div className="row between" aria-live="polite"><span className="small">Калорийность</span><b>{vn.known ? kcalText(vn.kmin, vn.kmax) : 'нет данных'}</b></div>
                {vn.known && <div className="tiny muted">Б {vn.protein == null ? '—' : r0(vn.protein)} · Ж {vn.fat == null ? '—' : r0(vn.fat)} · У {vn.carbs == null ? '—' : r0(vn.carbs)} г</div>}
                {STATUS_NOTE[variant.status] && <p className="tip" style={{ margin: 0 }}>{STATUS_NOTE[variant.status]}</p>}
                {venueAllergyNote(item.name, item.group, allergies) && <p className="note" style={{ margin: 0 }}>{venueAllergyNote(item.name, item.group, allergies)}</p>}
                <div className="grid2">
                  <button className="btn" disabled={!canLog} onClick={() => { const li = lineInfo(venue, { itemId: item.id, v: vi }); if (li) logAll([li], false); }}>{ateLabel(item)}</button>
                  <button className="btn secondary" disabled={!canLog} onClick={() => { addLine({ itemId: item.id, v: vi }); setItem(null); }}>В трапезу</button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      {lines.length > 0 && (
        <section className="sticky-summary stack" style={{ gap: 8 }} aria-live="polite">
          <button className="btn secondary block" aria-expanded={trayOpen} onClick={() => setTrayOpen((o) => !o)}>
            Собрать трапезу · {lines.length} · {kcalText(sum.kmin, sum.kmax)}
          </button>
          {trayOpen && (
            <>
              {infos.map((l, i) => (
                <div key={i} className="list-row">
                  <span className="grow small">{l.item.name}{variantLabel(l.variant) ? <span className="muted"> · {variantLabel(l.variant)}</span> : null}
                    <br /><span className="tiny muted">{l.known ? kcalText(l.kmin, l.kmax) : 'нет данных'}</span></span>
                  <button className="icon-btn" aria-label={`Убрать «${l.item.name}»`} onClick={() => removeLine(i)}>×</button>
                </div>
              ))}
              <div className="tiny muted">Белок {sum.proteinPartial ? 'не менее ' : '≈ '}{r0(sum.protein)} г · Ж ≈ {r0(sum.fat)} · У ≈ {r0(sum.carbs)} г</div>
              {tips.map((t) => (
                <div key={t.text} className="tip" style={{ margin: 0 }}>
                  {t.text}
                  {t.add && <div className="chips wrap" style={{ marginTop: 6 }}>
                    {t.add.map((a) => { const x = lineInfo(venue, a)!; return <button key={a.itemId + a.v} className="chip" onClick={() => addLine(a)}>+ {x.item.name}{x.variant.label ? ` (${x.variant.label})` : ''} · {r0(x.kcal)} ккал</button>; })}
                  </div>}
                </div>
              ))}
              <div className="grid2">
                <button className="btn" disabled={!loggable.length} onClick={() => logAll(infos, true)}>Уже съел</button>
                <button className="btn ghost" onClick={() => { saveDraft([]); setTrayOpen(false); }}>Очистить</button>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
