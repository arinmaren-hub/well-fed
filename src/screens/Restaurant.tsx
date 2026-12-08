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

const OTHER = 'other';
const EATEN = [{ k: 1, label: 'Всё' }, { k: 0.8, label: 'Почти всё' }, { k: 0.5, label: 'Половину' }, { k: 0.25, label: 'Четверть' }];

/** Просьба добавить заведение: текст уходит через «Поделиться» или копируется. Личных данных в нём нет. */
function VenueRequest({ onDone }: { onDone: () => void }) {
  const { toast } = useStore();
  const [name, setName] = useState('');
  const [link, setLink] = useState('');
  const text = `Well Fed: добавь, пожалуйста, заведение в «Я в кафе».\nНазвание и адрес: ${name.trim()}${link.trim() ? `\nМеню: ${link.trim()}` : ''}`;
  const send = async () => {
    try { if (navigator.share) { await navigator.share({ title: 'Well Fed: новое заведение', text }); onDone(); return; } }
    catch (e) { if ((e as Error).name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text); toast('Текст скопирован. Вставь его в сообщение'); onDone(); }
    catch { toast('Не удалось скопировать. Выдели текст вручную'); }
  };
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <b>Попросить добавить заведение</b>
      <label className="field">Название и район
        <input className="input" name="wf-venue-name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} placeholder="Например, кафе у дома, район" />
      </label>
      <label className="field">Ссылка на меню, если есть
        <input className="input" name="wf-venue-link" type="url" autoComplete="off" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} />
      </label>
      <div className="grid2">
        <button className="btn" disabled={!name.trim()} onClick={send}>Отправить</button>
        <button className="btn ghost" onClick={onDone}>Отмена</button>
      </div>
    </div>
  );
}

/** Простые подсказки по сочетаниям для ресторана. */
function pairingTips(d: Dish, addons: string[]): string[] {
  const tips: string[] = [];
  if (['r-steak', 'r-shashlik', 'r-shashlik-chicken', 'r-fish'].includes(d.id) && !addons.includes('a-grill-veg') && !addons.includes('a-green-salad'))
    tips.push('К мясу или рыбе хорошо подойдут овощи гриль или салат, так сытно и без лишних калорий.');
  if (addons.includes('a-fries')) tips.push('Если хочется картофеля, можно взять половину порции фри или поделиться.');
  if (['r-pasta', 'r-pizza', 'r-burger'].includes(d.id)) tips.push('Салат или суп перед основным блюдом помогут наесться меньшей порцией.');
  if (d.id === 'r-dessert') tips.push('Десерт вполне можно вписать в день.');
  if (d.alcohol) tips.push('Алкоголь добавляет калории и усиливает аппетит. Вода между бокалами помогает.');
  if (addons.includes('a-sauce')) tips.push('Соус можно попросить отдельно и добавлять по вкусу.');
  return tips;
}

export function RestaurantSheet({ onClose }: { onClose: () => void }) {
  const { data, ctx, commit, venues: venuesState, retryVenues } = useStore();
  const [dish, setDish] = useState<Dish | null>(null);
  const [addons, setAddons] = useState<string[]>([]);
  const [size, setSize] = useState(SIZES[1]);
  const [ate, setAte] = useState(1);
  const [meal, setMeal] = useState<MealType>(currentMeal());
  const [venueId, setVenueId] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const draftCount = (id: string) => data.mealDrafts?.[id]?.lines.length ?? 0;
  const venue = venues().find((v) => v.id === venueId) ?? null;
  const chain = chains().find((v) => v.id === venueId) ?? null;

  const range = (() => {
    if (!dish) return null;
    let kmin = dish.kcal[0] * size.k, kmax = dish.kcal[1] * size.k, pmin = dish.protein[0] * size.k, pmax = dish.protein[1] * size.k;
    for (const id of addons) { const a = ADDONS.find((x) => x.id === id)!; kmin += a.kcal[0]; kmax += a.kcal[1]; pmin += a.protein[0]; pmax += a.protein[1]; }
    kmin *= ate; kmax *= ate; pmin *= ate; pmax *= ate;
    return { kmin, kmax, pmin, pmax, kmid: (kmin + kmax) / 2, pmid: (pmin + pmax) / 2 };
  })();
  const c = ctx();
  const b = dayBudget(data.profile!, data.diary, c.today, c.hour);

  const add = () => {
    if (!dish || !range) return;
    const part = EATEN.find((e) => e.k === ate && e.k !== 1);
    const name = `${dish.name}${addons.length ? ' + ' + addons.map((id) => ADDONS.find((a) => a.id === id)!.name.toLowerCase()).join(', ') : ''}${part ? `, ${part.label.toLowerCase()}` : ''} (ресторан, оценка)`;
    commit((d) => ({
      ...d,
      diary: [...d.diary, { id: uid(), date: todayISO(), time: nowTime(), meal, productId: null, name, grams: null, nutrients: { kcal: Math.round(range.kmid), protein: Math.round(range.pmid), fat: null, carbs: null, fiber: null }, approximate: true, source: 'restaurant' }],
    }), 'Записала как примерную оценку');
    onClose();
  };

  return (
    <Sheet title="В кафе или ресторане" onClose={onClose}>
      <div className="stack">
        {/* Я в кафе → заведение → меню. Список заведений вертикальный; «Другое заведение» — оценка по типу блюда. */}
        {venueId === null ? (
          <>
            <div role="list" aria-label="Заведения" className="stack" style={{ gap: 8 }}>
              {chains().map((v) => (
                <div key={v.id} role="listitem"><button className="card venue-row" onClick={() => setVenueId(v.id)}>
                  <b>{v.name}</b>{draftCount(v.id) ? <span className="small muted"> · в трапезе {draftCount(v.id)}</span> : null}
                  <div className="tiny muted">{v.city} · меню и примерные КБЖУ</div>
                </button></div>
              ))}
              {venues().map((v) => (
                <div key={v.id} role="listitem"><button className="card venue-row" onClick={() => setVenueId(v.id)}>
                  <b>{v.name}</b>
                  <div className="tiny muted">{v.city}{v.inDevelopment ? ' · в разработке' : ''}</div>
                </button></div>
              ))}
              <div role="listitem"><button className="card venue-row" onClick={() => setVenueId(OTHER)}>
                <b>Другое заведение</b>
                <div className="tiny muted">Примерная оценка по типу блюда</div>
              </button></div>
            </div>
            {venuesState === 'loading' && <p className="small muted" style={{ margin: 0 }}>Загружаю меню заведений…</p>}
            {venuesState === 'error' && <p className="note" style={{ margin: 0 }}>Меню заведений не загрузилось (нет сети?). <button className="link-btn" onClick={retryVenues}>Повторить</button></p>}
            {requesting ? <VenueRequest onDone={() => setRequesting(false)} /> : (
              <button className="btn ghost small" onClick={() => setRequesting(true)}>Попросить добавить заведение</button>
            )}
          </>
        ) : (
          <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => { setVenueId(null); setDish(null); }}>← Все заведения</button>
        )}
        {venueId === null ? null : chain ? <ChainMenu key={chain.id} venue={chain} onDone={onClose} /> : venue ? <VenueMenu key={venue.id} venue={venue} onDone={onClose} /> : (
        <>
        <p className="small muted" style={{ margin: 0 }}>{restaurant.note}</p>
        <div className="chips wrap">
          {DISHES.map((d) => <button key={d.id} className="chip" aria-pressed={dish?.id === d.id} onClick={() => { setDish(d); setAddons([]); }}>{d.name}</button>)}
        </div>
        {dish && range && (
          <>
            <div className="card">
              <b>{dish.name}</b>
              <div className="small muted">Обычная порция: {dish.portion}{size.k !== 1 && <> · {size.k < 1 ? 'небольшая, примерно на 20% меньше' : 'большая, примерно на 25% больше'}</>}</div>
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
            <div className="small muted">Сколько съедено</div>
            <div className="chips" role="group" aria-label="Сколько съедено">
              {EATEN.map((e) => <button key={e.k} className="chip" aria-pressed={ate === e.k} onClick={() => setAte(e.k)}>{e.label}</button>)}
            </div>
            <div className="card alt">
              <div className="row between"><span>Калорийность</span><b>≈ {Math.round(range.kmin / 10) * 10}–{Math.round(range.kmax / 10) * 10} ккал</b></div>
              <div className="row between"><span>Белок</span><b>≈ {Math.round(range.pmin)}–{Math.round(range.pmax)} г</b></div>
              <p className="tiny muted" style={{ margin: '6px 0 0' }}>Это приблизительная оценка, в дневник запишется середина диапазона.</p>
            </div>
            {pairingTips(dish, addons).map((t) => <p key={t} className="tip" style={{ margin: 0 }}>{t}</p>)}
            <p className="small" style={{ margin: 0 }}>
              {b.kcalLeft - range.kmid > 300
                ? `После этого на день останется около ${Math.round(b.kcalLeft - range.kmid)} ккал, этого хватит на обычный приём пищи.`
                : 'После этого остаток дня лучше сделать полноценным, без пропусков еды.'}
            </p>
            <label className="field">Приём пищи
              <select className="input" value={meal} onChange={(e) => setMeal(e.target.value as MealType)}>
                {(Object.keys(MEAL_LABEL) as MealType[]).map((m) => <option key={m} value={m}>{MEAL_LABEL[m]}</option>)}
              </select>
            </label>
            <button className="btn block" onClick={add}>Съедено</button>
          </>
        )}
        </>
        )}
      </div>
    </Sheet>
  );
}
