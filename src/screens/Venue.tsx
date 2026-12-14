import { useMemo, useState } from 'react';
import { currentMeal } from '../app/actions';
import { useStore } from '../app/store';
import { venueData } from '../data/venueRegistry';
import { nowTime, todayISO, uid } from '../domain/dates';
import { MEAL_LABEL } from '../domain/targets';
import { venueAllergyNote } from '../recommend/venueCombo';
import type { DrinkConfig, MealType } from '../domain/types';

/** Меню конкретного заведения. Раздел в разработке: часть данных ещё уточняется. */

export interface Nut { kcal: number; protein: number | null; fat: number | null; carbs: number | null; kcalRange?: number[] }
type Status = 'checked' | 'approx' | 'missing';
export interface Variant { milk: string | null; size: number | null; unit: string | null; price: number | null; status: Status; review: boolean; kcalMismatch: boolean; nutrition: Nut | null }
interface Item { id: string; name: string; group: string; kind: 'food' | 'drink'; seasonal: boolean; note: string | null; variants: Variant[] }
export interface Addon { id: string; name: string; status: Status; nutrition: Nut | null; ml?: number }
interface VenueData { id: string; name: string; city: string; menu: string; source: string; inDevelopment: boolean; items: Item[]; addons: Addon[]; extraMilk: Addon[] }

/** Меню кофеен; пусто, пока отдельный файл с меню не загружен. */
export const venues = (): VenueData[] => (venueData()?.cafes ?? []) as VenueData[];

const MILK_ORDER = ['коровье', 'низколактозное', 'овсяное', 'миндальное', 'кокосовое'];
const GROUP_ORDER = ['Кофе с молоком', 'Авторские', 'Зимнее меню', 'Не кофе', 'Чёрный кофе', 'Холодное и чай', 'Выпечка', 'Сытная еда', 'Завтраки', 'Десерты'];
const groupRank = (g: string) => { const i = GROUP_ORDER.indexOf(g); return i < 0 ? 99 : i; };
const r0 = (n: number) => Math.round(n);
const sizeLabel = (v: Variant) => (v.size == null ? 'объём не указан' : `${v.size} ${v.unit === 'g' ? 'г' : 'мл'}`);

/** Итог напитка или блюда кофейни с добавками. Добавки без КБЖУ не превращаются в ноль: их показываем отдельно. */
export function cafeTotal(variant: Variant, chosen: Addon[]): (Nut & { kmin: number; kmax: number; unknownAddons: number }) | null {
  if (!variant.nutrition) return null;
  const t = { ...variant.nutrition };
  let kmin = t.kcalRange?.[0] ?? t.kcal, kmax = t.kcalRange?.[1] ?? t.kcal;
  for (const a of chosen) {
    if (!a.nutrition) continue;
    t.kcal += a.nutrition.kcal; kmin += a.nutrition.kcal; kmax += a.nutrition.kcal;
    t.protein = t.protein == null || a.nutrition.protein == null ? null : t.protein + a.nutrition.protein;
    t.fat = t.fat == null || a.nutrition.fat == null ? null : t.fat + a.nutrition.fat;
    t.carbs = t.carbs == null || a.nutrition.carbs == null ? null : t.carbs + a.nutrition.carbs;
  }
  return { ...t, kmin, kmax, unknownAddons: chosen.filter((a) => !a.nutrition).length };
}

export function VenueMenu({ venue, onDone }: { venue: VenueData; onDone: () => void }) {
  const { data, commit } = useStore();
  const allergies = data.profile?.allergies ?? [];
  const groups = useMemo(() => [...new Set(venue.items.map((i) => i.group))].sort((a, b) => groupRank(a) - groupRank(b)), [venue]);
  const [group, setGroup] = useState(groups[0]);
  const [item, setItem] = useState<Item | null>(null);
  const [size, setSize] = useState<number | null>(null);
  const [milk, setMilk] = useState<string | null>(null);
  const [addons, setAddons] = useState<string[]>([]);
  const [meal, setMeal] = useState<MealType>(currentMeal());

  const cfgKey = (it: Item) => `${venue.id}:${it.id}`;
  /** Открыть позицию. Для напитка подставляется прошлая настройка (объём, молоко, добавки), если она ещё есть в меню. */
  const pick = (it: Item) => {
    setItem(it);
    const milks = [...new Set(it.variants.map((v) => v.milk).filter(Boolean))] as string[];
    const sizes = [...new Set(it.variants.map((v) => v.size))];
    const last = it.kind === 'drink' ? data.drinkConfigs?.[cfgKey(it)] : undefined;
    const lastOk = last && it.variants.some((v) => v.milk === last.milk && v.size === last.size);
    setMilk(lastOk ? last!.milk : milks.length ? (milks.includes('коровье') ? 'коровье' : milks[0]) : null);
    setSize(lastOk ? last!.size : sizes.includes(350) ? 350 : sizes[0] ?? null);
    const known = new Set([...venue.addons.map((a) => a.id), ...venue.extraMilk.map((m) => m.id)]);
    setAddons(lastOk ? last!.addons.filter((a) => known.has(a)) : []);
  };
  // «Как в прошлый раз»: последние настройки напитков в этом заведении
  const recentDrinks = Object.entries(data.drinkConfigs ?? {})
    .filter(([k]) => k.startsWith(venue.id + ':'))
    .sort((a, b) => b[1].at.localeCompare(a[1].at))
    .map(([k, c]) => ({ it: venue.items.find((i) => `${venue.id}:${i.id}` === k), c }))
    .filter((x): x is { it: Item; c: DrinkConfig } => !!x.it && x.it.variants.some((v) => v.milk === x.c.milk && v.size === x.c.size))
    .slice(0, 2);

  const milks = item ? (([...new Set(item.variants.map((v) => v.milk).filter(Boolean))] as string[]).sort((a, b) => MILK_ORDER.indexOf(a) - MILK_ORDER.indexOf(b))) : [];
  const sizes = item ? [...new Set(item.variants.filter((v) => !milk || v.milk === milk).map((v) => v.size))].sort((a, b) => (a ?? 0) - (b ?? 0)) : [];
  const variant = item ? (item.variants.find((v) => v.milk === milk && v.size === size) ?? item.variants.find((v) => v.milk === milk) ?? item.variants[0]) : null;

  const allAddons = [...venue.addons, ...venue.extraMilk.map((m) => ({ ...m, name: `${m.name}, ${m.ml} мл` }))];
  const chosen = allAddons.filter((a) => addons.includes(a.id));
  const unknownAddons = chosen.filter((a) => !a.nutrition);

  const total = variant ? cafeTotal(variant, chosen) : null;
  const exact = variant?.status === 'checked' && !variant.review && !variant.kcalMismatch && chosen.every((a) => a.status === 'checked');

  const add = () => {
    if (!item || !variant || !total) return;
    const parts = [item.name];
    if (item.kind === 'drink' && variant.size != null) parts.push(sizeLabel(variant));
    if (variant.milk) parts.push(`${variant.milk} молоко`);
    const extra = chosen.length ? ` + ${chosen.map((a) => a.name.toLowerCase() + (a.nutrition ? '' : ' (без КБЖУ)')).join(', ')}` : '';
    const name = `${parts.join(', ')}${extra} (${venue.name})`;
    const cfg: DrinkConfig | null = item.kind === 'drink' ? { size: variant.size ?? null, milk: variant.milk ?? null, addons: [...addons], at: new Date().toISOString() } : null;
    commit((d) => ({
      ...d,
      ...(cfg ? { drinkConfigs: { ...(d.drinkConfigs ?? {}), [cfgKey(item)]: cfg } } : {}),
      diary: [...d.diary, { id: uid(), date: todayISO(), time: nowTime(), meal, productId: null, name, grams: null,
        nutrients: { kcal: r0(total.kcal), protein: total.protein == null ? 0 : r0(total.protein), ...(total.protein == null ? { proteinUnknown: true } : {}), fat: total.fat == null ? null : r0(total.fat), carbs: total.carbs == null ? null : r0(total.carbs), fiber: null },
        approximate: !exact, source: 'restaurant', origin: 'independent' }],
    }), exact ? 'Записала по данным кофейни' : 'Записала как примерную оценку', `venue:${venue.id}:${name}:${meal}`);
    onDone();
  };

  return (
    <div className="stack">
      <div className="tip" style={{ margin: 0 }}>
        <span className="badge soon">в разработке</span>{' '}
        {venue.menu}, {venue.city}. Данные взяты с сайта кофейни, часть значений ещё уточняется. Наличие и цены лучше проверить на месте.
      </div>
      {recentDrinks.length > 0 && !item && (
        <section className="card stack" style={{ gap: 6 }} aria-label="Как в прошлый раз">
          <b>Как в прошлый раз</b>
          {recentDrinks.map(({ it, c }) => (
            <button key={it.id} className="list-row" style={{ border: 0, background: 'transparent', textAlign: 'left', width: '100%', cursor: 'pointer' }} onClick={() => { setGroup(it.group); pick(it); }}>
              <span className="small">{[it.name, c.size != null ? `${c.size} мл` : null, c.milk && c.milk !== 'коровье' ? `${c.milk} молоко` : null, c.addons.length ? `+ ${c.addons.length} доб.` : null].filter(Boolean).join(', ')}</span>
            </button>
          ))}
        </section>
      )}
      <div className="chips">
        {groups.map((g) => <button key={g} className="chip" aria-pressed={group === g} onClick={() => { setGroup(g); setItem(null); }}>{g}</button>)}
      </div>
      <div className="chips wrap">
        {venue.items.filter((i) => i.group === group).map((i) => (
          <button key={i.id} className="chip" aria-pressed={item?.id === i.id} onClick={() => pick(i)}>{i.name}</button>
        ))}
      </div>
      {item && variant && (
        <>
          <div className="card">
            <b>{item.name}</b>
            <div className="small muted">
              {item.kind === 'food' ? (variant.size != null ? sizeLabel(variant) : '') : (sizes.length === 1 ? sizeLabel(variant) : '')}
              {variant.price != null ? ` · ${variant.price} ₽` : ''}
            </div>
            {item.note && <div className="tiny muted" style={{ marginTop: 4 }}>{item.note}</div>}
            {venueAllergyNote(item.name, item.group, allergies) && <p className="note" style={{ margin: '8px 0 0' }}>{venueAllergyNote(item.name, item.group, allergies)}</p>}
            {item.kind === 'drink' && sizes.length > 1 && (
              <div className="segmented" style={{ marginTop: 10 }}>
                {sizes.map((s) => <button key={String(s)} aria-pressed={size === s} onClick={() => setSize(s)}>{s == null ? '—' : `${s} мл`}</button>)}
              </div>
            )}
            {milks.length > 0 && (
              <>
                <div className="small muted" style={{ marginTop: 10 }}>Молоко</div>
                <div className="chips wrap" style={{ marginTop: 6 }}>
                  {milks.map((m) => <button key={m} className="chip" aria-pressed={milk === m} onClick={() => setMilk(m)}>{m}</button>)}
                </div>
              </>
            )}
            <div className="row between" style={{ marginTop: 10 }} aria-live="polite">
              <span className="small">Итого</span>
              <b>{total ? (total.kmin !== total.kmax ? `≈ ${r0(total.kmin)}–${r0(total.kmax)} ккал` : `${exact ? '' : '≈ '}${r0(total.kcal)} ккал`) : 'нет данных'}</b>
            </div>
            {total && (
              <div className="tiny muted">
                Б {total.protein == null ? '—' : r0(total.protein)} · Ж {total.fat == null ? '—' : r0(total.fat)} · У {total.carbs == null ? '—' : r0(total.carbs)} г
              </div>
            )}
          </div>

          {item.kind === 'drink' && (
            <>
              <div className="small muted">Добавки</div>
              <div className="chips wrap">
                {allAddons.map((a) => (
                  <button key={a.id} className="chip" aria-pressed={addons.includes(a.id)}
                    onClick={() => setAddons((x) => (x.includes(a.id) ? x.filter((y) => y !== a.id) : [...x, a.id]))}>{a.name}</button>
                ))}
              </div>
            </>
          )}

          {variant.status === 'missing' && <p className="tip" style={{ margin: 0 }}>Для этого варианта на сайте пока нет читаемых КБЖУ, поэтому записать его не получится. Уточняю.</p>}
          {variant.status === 'approx' && !variant.review && <p className="tip" style={{ margin: 0 }}>Цифры с сайта кофейни, но к какому объёму и молоку они относятся, ещё уточняется. Запишу как примерную оценку.</p>}
          {variant.review && <p className="tip" style={{ margin: 0 }}>Эти цифры похожи на ошибку в данных, уточняю. Пока запишу как примерную оценку.</p>}
          {variant.status === 'checked' && variant.kcalMismatch && <p className="tip" style={{ margin: 0 }}>Калорийность указана так, как на сайте кофейни, хотя она не сходится с суммой БЖУ.</p>}
          {unknownAddons.length > 0 && <p className="tip" style={{ margin: 0 }}>КБЖУ для «{unknownAddons.map((a) => a.name.toLowerCase()).join('», «')}» пока не подтверждено, в сумму не вошло.</p>}

          <label className="field">Приём пищи
            <select className="input" value={meal} onChange={(e) => setMeal(e.target.value as MealType)}>
              {(Object.keys(MEAL_LABEL) as MealType[]).map((m) => <option key={m} value={m}>{MEAL_LABEL[m]}</option>)}
            </select>
          </label>
          <button className="btn block" onClick={add} disabled={!total}>{item.kind === 'drink' ? 'Выпито' : 'Съедено'}</button>
        </>
      )}
    </div>
  );
}
