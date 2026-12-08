import { useState } from 'react';
import { currentMeal } from '../app/actions';
import { useStore } from '../app/store';
import restaurant from '../data/restaurant.json';
import { dayBudget } from '../domain/day';
import { nowTime, todayISO, uid } from '../domain/dates';
import { MEAL_LABEL } from '../domain/targets';
import type { MealType } from '../domain/types';
import { Sheet } from '../ui/Sheet';
import { venues, VenueMenu } from './Venue';
import { ChainMenu } from './ChainVenue';
import { chains } from '../recommend/venueCombo';

interface Dish { id: string; name: string; portion: string; kcal: number[]; protein: number[]; meals: string[]; hot: boolean; alcohol?: boolean }
const DISHES = restaurant.dishes as Dish[];
const ADDONS = restaurant.addons as { id: string; name: string; kcal: number[]; protein: number[] }[];
const SIZES = [{ id: 's', label: 'Небольшая', k: 0.8 }, { id: 'm', label: 'Обычная', k: 1 }, { id: 'l', label: 'Большая', k: 1.25 }];

/** Простые подсказки по сочетаниям для ресторана. */
function pairingTips(d: Dish, addons: string[]): string[] {
  const tips: string[] = [];
  if (['r-steak', 'r-shashlik', 'r-shashlik-chicken', 'r-fish'].includes(d.id) && !addons.includes('a-grill-veg') && !addons.includes('a-green-salad'))
    tips.push('К мясу или рыбе хорошо подойдут овощи гриль или салат — сытно и без лишних калорий.');
  if (addons.includes('a-fries')) tips.push('Если хочется картофеля, можно взять половину порции фри или поделиться.');
  if (['r-pasta', 'r-pizza', 'r-burger'].includes(d.id)) tips.push('Салат или суп перед основным блюдом помогут наесться меньшей порцией.');
  if (d.id === 'r-dessert') tips.push('Десерт вполне можно вписать — остаток дня просто подберём полегче.');
  if (d.alcohol) tips.push('Алкоголь добавляет калории и усиливает аппетит — вода между бокалами помогает.');
  if (addons.includes('a-sauce')) tips.push('Соус можно попросить отдельно и добавлять по вкусу.');
  return tips;
}

export function RestaurantSheet({ onClose }: { onClose: () => void }) {
  const { update, toast, data, ctx, venues: venuesState, retryVenues } = useStore();
  const [dish, setDish] = useState<Dish | null>(null);
  const [addons, setAddons] = useState<string[]>([]);
  const [size, setSize] = useState(SIZES[1]);
  const [meal, setMeal] = useState<MealType>(currentMeal());
  const [venueId, setVenueId] = useState<string | null>(null);
  const venue = venues().find((v) => v.id === venueId) ?? null;
  const chain = chains().find((v) => v.id === venueId) ?? null;

  const range = (() => {
    if (!dish) return null;
    let kmin = dish.kcal[0] * size.k, kmax = dish.kcal[1] * size.k, pmin = dish.protein[0] * size.k, pmax = dish.protein[1] * size.k;
    for (const id of addons) { const a = ADDONS.find((x) => x.id === id)!; kmin += a.kcal[0]; kmax += a.kcal[1]; pmin += a.protein[0]; pmax += a.protein[1]; }
    return { kmin, kmax, pmin, pmax, kmid: (kmin + kmax) / 2, pmid: (pmin + pmax) / 2 };
  })();
  const c = ctx();
  const b = dayBudget(data.profile!, data.diary, c.today, c.hour);

  const add = () => {
    if (!dish || !range) return;
    const name = `${dish.name}${addons.length ? ' + ' + addons.map((id) => ADDONS.find((a) => a.id === id)!.name.toLowerCase()).join(', ') : ''} (ресторан, оценка)`;
    update((d) => ({
      ...d,
      diary: [...d.diary, { id: uid(), date: todayISO(), time: nowTime(), meal, productId: null, name, grams: null, nutrients: { kcal: Math.round(range.kmid), protein: Math.round(range.pmid), fat: null, carbs: null, fiber: null }, approximate: true, source: 'restaurant' }],
    }));
    toast('Записано как приблизительная оценка');
    onClose();
  };

  return (
    <Sheet title="В кафе или ресторане" onClose={onClose}>
      <div className="stack">
        {/* Выбор заведения: «Любое кафе» — прежняя оценка по типу блюда, ниже — меню конкретных мест (в разработке) */}
        <div className="chips">
          <button className="chip" aria-pressed={!venueId} onClick={() => setVenueId(null)}>Любое кафе</button>
          {chains().map((v) => <button key={v.id} className="chip" aria-pressed={venueId === v.id} onClick={() => setVenueId(v.id)}>{v.name}</button>)}
          {venues().map((v) => <button key={v.id} className="chip" aria-pressed={venueId === v.id} onClick={() => setVenueId(v.id)}>{v.name}{v.inDevelopment ? ' · в разработке' : ''}</button>)}
        </div>
        {venuesState === 'loading' && <p className="small muted" style={{ margin: 0 }}>Загружаю меню заведений…</p>}
        {venuesState === 'error' && <p className="note" style={{ margin: 0 }}>Меню заведений не загрузилось (нет сети?). <button className="link-btn" onClick={retryVenues}>Повторить</button></p>}
        {chain ? <ChainMenu key={chain.id} venue={chain} onDone={onClose} /> : venue ? <VenueMenu key={venue.id} venue={venue} onDone={onClose} /> : (
        <>
        <p className="small muted" style={{ margin: 0 }}>{restaurant.note}</p>
        <div className="chips wrap">
          {DISHES.map((d) => <button key={d.id} className="chip" aria-pressed={dish?.id === d.id} onClick={() => { setDish(d); setAddons([]); }}>{d.name}</button>)}
        </div>
        {dish && range && (
          <>
            <div className="card">
              <b>{dish.name}</b>
              <div className="small muted">Обычная порция: {dish.portion}{size.k !== 1 && <> · {size.k < 1 ? 'небольшая — примерно на 20% меньше' : 'большая — примерно на 25% больше'}</>}</div>
              <div className="segmented" style={{ marginTop: 10 }}>
                {SIZES.map((s) => <button key={s.id} aria-pressed={size.id === s.id} onClick={() => setSize(s)}>{s.label}</button>)}
              </div>
              {/* Итог сразу под переключателем, чтобы было видно, что порция меняет цифры */}
              <div className="row between" style={{ marginTop: 10 }} aria-live="polite">
                <span className="small">{size.label} порция{addons.length ? ' с гарниром' : ''}</span>
                <b>≈ {Math.round(range.kmin / 10) * 10}–{Math.round(range.kmax / 10) * 10} ккал</b>
              </div>
            </div>
            <div className="small muted">Гарнир и соус</div>
            <div className="chips wrap">
              {ADDONS.map((a) => (
                <button key={a.id} className="chip" aria-pressed={addons.includes(a.id)} onClick={() => setAddons((x) => (x.includes(a.id) ? x.filter((y) => y !== a.id) : [...x, a.id]))}>{a.name}</button>
              ))}
            </div>
            <div className="card alt">
              <div className="row between"><span>Калорийность</span><b>≈ {Math.round(range.kmin / 10) * 10}–{Math.round(range.kmax / 10) * 10} ккал</b></div>
              <div className="row between"><span>Белок</span><b>≈ {Math.round(range.pmin)}–{Math.round(range.pmax)} г</b></div>
              <p className="tiny muted" style={{ margin: '6px 0 0' }}>Это приблизительная оценка, в дневник запишется середина диапазона.</p>
            </div>
            {pairingTips(dish, addons).map((t) => <p key={t} className="tip" style={{ margin: 0 }}>{t}</p>)}
            <p className="small" style={{ margin: 0 }}>
              {b.kcalLeft - range.kmid > 300
                ? `После этого на день останется около ${Math.round(b.kcalLeft - range.kmid)} ккал — хватит на обычный приём пищи.`
                : 'После этого остаток дня лучше сделать лёгким, но полноценным — без пропусков еды. Подберу варианты на главном экране.'}
            </p>
            <label className="field">Приём пищи
              <select className="input" value={meal} onChange={(e) => setMeal(e.target.value as MealType)}>
                {(Object.keys(MEAL_LABEL) as MealType[]).map((m) => <option key={m} value={m}>{MEAL_LABEL[m]}</option>)}
              </select>
            </label>
            <button className="btn block" onClick={add}>Записать в дневник</button>
          </>
        )}
        </>
        )}
      </div>
    </Sheet>
  );
}
