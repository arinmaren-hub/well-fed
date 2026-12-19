import { displayName } from '../domain/nutrition';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { logCombo, logUsual } from '../app/actions';
import { useStore } from '../app/store';
import { AmountInput } from '../ui/AmountInput';
import { nextTheme, THEME_LABEL } from '../app/theme';
import { dayBudget, entriesFor } from '../domain/day';
import { addDays, daysBetween, dayHour, todayISO } from '../domain/dates';
import { PHRASES } from '../domain/personal';
import { usualMeal } from '../domain/usualMeal';
import { backupDue, backupOutcomeText, backupSaved, isIOS, isStandalone, saveBackup } from '../domain/backup';
import { entryAmountLabel, fmtG, nutrientsFor, portionLabel } from '../domain/nutrition';
import { candidates } from '../domain/quickResolve';
import { referenceProducts } from '../data/reference';
import { diaryEntryFor } from '../domain/fridge';
import { MEAL_LABEL } from '../domain/targets';
import type { DiaryEntry, HomeState, MealType, Product } from '../domain/types';
import { homeCard, hungryMeal, pruneDismissed } from '../recommend/homeCard';
import { generateCombos, productIndex, safety, situationMeal, type Situation } from '../recommend/engine';
import { todayInsights } from '../recommend/insights';
import { Bar, shortName } from '../ui/common';
import { Icon } from '../ui/Icon';
import { Hint } from '../ui/Hint';
import { Sheet } from '../ui/Sheet';
import { SearchBox } from '../ui/ProductSearch';

/** Винительный падеж для «Посмотреть …» */
const plural = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? 'запись' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'записи' : 'записей');
const MEAL_ACC: Record<MealType, string> = { breakfast: 'завтрак', lunch: 'обед', dinner: 'ужин', snack: 'перекус' };

export function Today({ openEat, go }: { openEat: (s?: Situation) => void; go: (tab: 'today' | 'shop' | 'fridge' | 'plan' | 'progress', sub?: string) => void }) {
  const { data, update, ctx, product, toast, commit } = useStore();
  const profile = data.profile!;
  const [edit, setEdit] = useState<DiaryEntry | null>(null);
  // 1.25.0: значки «изменить/удалить» — только в режиме «Исправить»; записывать новое — через «+» внизу
  const [fixing, setFixing] = useState(false);
  const now = new Date();
  const today = todayISO(now);
  const c = ctx();
  const entryName = (e: { productId: string | null; name: string }) => { const p = e.productId ? product(e.productId) : undefined; return p ? displayName(p) : e.name.split(',')[0]; };
  const b = dayBudget(profile, data.diary, today, now.getHours());
  const insights = useMemo(() => todayInsights(c), [data.diary, data.fridge, data.prefs]); // eslint-disable-line react-hooks/exhaustive-deps
  const nextMeal = situationMeal('surprise', now.getHours());
  const nextCombo = useMemo(() => generateCombos(c, { situation: nextMeal, meal: nextMeal, limit: 1 })[0], [data.diary, data.fridge, data.prefs]); // eslint-disable-line react-hooks/exhaustive-deps
  const entries = entriesFor(data.diary, today).filter((e) => e.source !== 'skip');
  const proteinMid = (profile.proteinMin + profile.proteinMax) / 2;
  // «Как обычно» (1.44.0): привычный приём — свой выбор не меньше 3 разных дней за 30, не «забытый»; сегодня его ещё нет
  const usual = usualMeal(data.diary, nextMeal, today, profile.calorieTarget, data.habitsOff);
  const repeatAll = usual?.entries ?? [];
  const repeatMeal: MealType | undefined = repeatAll.length ? nextMeal : undefined;
  // Аудит 03 (P0): повтор тоже проходит фильтры (если с тех пор добавили аллергию или ограничение)
  const repeatEntries = repeatAll.every((e) => { const p = e.productId ? productIndex(c.products).get(e.productId) : undefined; return !e.productId || (p && safety(p, c.profile, c.prefs).ok); }) ? repeatAll : [];
  const repeatKcal = repeatEntries.reduce((s, e) => s + (e.nutrients.kcalUnknown ? 0 : e.nutrients.kcal), 0);
  const repeatKcalText = usual?.kcalUnknown ? (repeatKcal > 0 ? `не менее ${Math.round(repeatKcal)} ккал, у части калорийность неизвестна` : 'калорийность неизвестна') : `${Math.round(repeatKcal)} ккал`;
  const showBackup = backupDue(data, today);
  const fridgeIdea = insights.find((x) => x.id === 'fridge');
  const soonIdea = insights.find((x) => x.id === 'soon');
  const hMeal = hungryMeal(now.getHours());
  const hungryCombo = useMemo(() => (data.home?.notEatenOn === today ? generateCombos(c, { situation: 'hungry', meal: hMeal, limit: 1 })[0] : undefined), [data.home, data.diary, data.fridge, data.prefs, hMeal, today]); // eslint-disable-line react-hooks/exhaustive-deps
  // Рацион на сегодня: запланированный приём на текущее время — контекст для карточки
  const planToday = data.plan?.days.find((d) => d.date === today);
  const plannedMeals = (planToday?.meals ?? []).filter((m) => !m.away && m.items.length).map((m) => m.meal);
  const planned = planToday?.meals.find((m) => m.meal === nextMeal && !m.away && m.items.length);
  // «Рада тебя видеть»: только если приложение не открывали 2+ дня (по факту открытия, а не по записям)
  const [prevSeen] = useState(() => data.personal?.seenAt);
  const welcome = !!prevSeen && daysBetween(prevSeen, today) >= 3;
  useEffect(() => { if (data.personal?.seenAt !== today) update((d) => ({ ...d, personal: { ...(d.personal ?? {}), seenAt: today } })); }, [today]); // eslint-disable-line react-hooks/exhaustive-deps
  const hasCart = (data.cart?.length ?? 0) >= 2;
  const plannedUnavailable = !!planned?.items.some((i) => c.unavailable?.has(i.productId));
  const card = useMemo(() => homeCard({
    ctx: c, home: data.home, nowMin: dayHour(now.getHours()) * 60 + now.getMinutes(), nowISO: now.toISOString(),
    hasFridgeCombo: !!fridgeIdea, hasRepeat: !!repeatMeal && repeatEntries.length > 0, hasCombo: !!nextCombo, hasHungryCombo: !!hungryCombo, plannedMeals, hasCart,
  }), [hungryCombo, data.diary, data.fridge, data.home, data.prefs, data.plan, data.cart, now.getHours(), today]); // eslint-disable-line react-hooks/exhaustive-deps
  const [why, setWhy] = useState(false);

  const setHome = (fn: (h: HomeState) => HomeState) => update((d) => ({ ...d, home: fn(d.home ?? { dismissed: {} }) }));
  const unhide = (key: string) => setHome((h) => { const dismissed = { ...h.dismissed }; delete dismissed[key]; return { ...h, dismissed }; });
  const hide = () => {
    if (!card) return;
    const key = card.key;
    setHome((h) => ({ ...h, dismissed: { ...pruneDismissed(h.dismissed, today), [key]: new Date().toISOString() } }));
    toast('Подсказку скрыла', () => unhide(key));
  };
  const Hide = () => <button className="link-btn on-accent" onClick={hide}>Скрыть</button>;

  const ComboList = ({ combo }: { combo: NonNullable<typeof nextCombo> }) => (
    <>
      <ul style={{ margin: '8px 0 6px', paddingLeft: 18 }}>
        {combo.items.map((i) => { const p = product(i.productId)!; return <li key={i.productId}>{shortName(p)} <span className="muted small">{portionLabel(p, i.grams)}{combo.fromFridge.includes(p.id) ? ', есть дома' : ''}</span></li>; })}
      </ul>
      <p className="small muted" style={{ margin: 0 }}>≈ {Math.round(combo.kcal)} ккал · {Math.round(combo.protein)} г белка</p>
      {combo.reasons.length > 0 && (
        <>
          <button className="link-btn on-accent small" aria-expanded={why} onClick={() => setWhy((w) => !w)}>Почему именно это?</button>
          {why && <ul className="small" style={{ margin: '4px 0 0', paddingLeft: 18 }}>{combo.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
        </>
      )}
    </>
  );

  /** Одна карточка сверху. Нет полезного действия — карточки нет, цифры и кнопки остаются. */
  const HomeCardView = () => {
    if (!card) return null;
    const title = (t: string) => <p style={{ margin: 0, fontSize: 18, fontFamily: 'var(--wf-font-display)' }}>{t}</p>;
    const logCombo1 = () => { if (nextCombo) commit((d) => (d.diary.some((e) => e.date === todayISO() && e.meal === nextMeal) ? d : logCombo(d, nextCombo.items, nextMeal, product, todayISO(), 'accepted')), undefined, `home-meal:${today}:${nextMeal}`); };
    const logHungry = () => { if (hungryCombo) commit((d) => logCombo(d, hungryCombo.items, hMeal, product, todayISO(), 'accepted'), undefined, `home-hungry:${today}:${hMeal}`); };
    let body: ReactNode = null;
    switch (card.kind) {
      case 'hungry':
        body = <>{title(`Тогда стоит нормально поесть. Вот ${MEAL_LABEL[hMeal].toLowerCase()}:`)}{hungryCombo && <ComboList combo={hungryCombo} />}
          <div className="row wrap" style={{ marginTop: 12 }}><button className="btn light small" onClick={logHungry}>Съедено</button><button className="btn light small" onClick={() => openEat('hungry')}>А что ещё?</button><Hide /></div></>;
        break;
      case 'meal':
        body = <>{title(welcome ? PHRASES.welcome : `${MEAL_LABEL[nextMeal]}: есть идея`)}{welcome && <p className="small" style={{ margin: '6px 0 0' }}>{MEAL_LABEL[nextMeal]} на сейчас:</p>}{nextCombo && <ComboList combo={nextCombo} />}
          <div className="row wrap" style={{ marginTop: 12 }}><button className="btn light small" onClick={logCombo1}>Съедено</button><button className="btn light small" onClick={() => openEat(nextMeal)}>А что ещё?</button><Hide /></div></>;
        break;
      case 'planned': {
        if (!planned) return null;
        const kcal = planned.items.reduce((sum, i) => { const p = product(i.productId); return p ? sum + nutrientsFor(p, i.grams).kcal : sum; }, 0);
        body = <>{title(`По рациону ${MEAL_LABEL[nextMeal].toLowerCase()}`)}
          <ul style={{ margin: '8px 0 6px', paddingLeft: 18 }}>
            {planned.items.map((i) => { const p = product(i.productId); return p && <li key={i.productId}>{shortName(p)} <span className="muted small">{portionLabel(p, i.grams)}</span></li>; })}
          </ul>
          <p className="small muted" style={{ margin: 0 }}>≈ {Math.round(kcal)} ккал</p>
          <div className="row wrap" style={{ marginTop: 12 }}>
            <button className="btn light small" onClick={() => commit((d) => (d.diary.some((e) => e.date === todayISO() && e.meal === nextMeal && e.source !== 'skip') ? d : logCombo(d, planned.items, nextMeal, product, todayISO(), 'accepted')), undefined, `planned:${today}:${nextMeal}`)}>Съедено</button>
            <button className="btn light small" onClick={() => openEat(nextMeal)}>{plannedUnavailable ? 'Найти замену' : 'Хочу другое'}</button>
            <button className="btn light small" onClick={() => go('plan')}>Посмотреть {MEAL_ACC[nextMeal]}</button>
            <Hide />
          </div></>;
        break;
      }
      case 'fridge':
      case 'soon': {
        const idea = card.kind === 'fridge' ? fridgeIdea : soonIdea;
        body = <>{title(idea?.text ?? '')}<div className="row wrap" style={{ marginTop: 12 }}>
          {idea?.action?.situation && <button className="btn light small" onClick={() => openEat(idea.action!.situation)}>{card.kind === 'fridge' ? 'Что поесть дома' : idea.action.label}</button>}<Hide /></div></>;
        break;
      }
      case 'repeat':
        body = <>{title(`${MEAL_LABEL[repeatMeal!]} как обычно?`)}
          <p className="small muted" style={{ margin: '6px 0 0' }}>{repeatEntries.map((e) => entryName(e)).join(', ')} · {repeatKcalText}</p>
          <div className="row wrap" style={{ marginTop: 12 }}>
            <button className="btn light small" onClick={() => {
              commit((d) => (d.diary.some((e) => e.date === today && e.meal === repeatMeal) ? d : logUsual(d, repeatEntries, repeatMeal!, product, today)), PHRASES.usual, `repeat:${today}:${repeatMeal}`);
            }}>Как обычно</button><Hide /></div></>;
        break;
      case 'cart': {
        const names = (data.cart ?? []).map((l) => product(l.productId)).filter(Boolean).map((p) => shortName(p!).toLowerCase());
        body = <>{title('В корзине уже кое-что есть')}
          <p className="small" style={{ margin: '6px 0 0' }}>{names.slice(0, 3).join(', ')}{names.length > 3 ? ` и ещё ${names.length - 3}` : ''}</p>
          <div className="row wrap" style={{ marginTop: 12 }}><button className="btn light small" onClick={() => go('shop', 'cook')}>Собрать трапезу</button><Hide /></div></>;
        break;
      }
    }
    return <section className="hero" aria-live="polite" data-card={card.kind}>{body}</section>;
  };

  /** Убрать все записи одного приёма за сегодня. Только дневник: холодильник, покупки и другие дни не трогаем. Есть «Отменить». */
  const removeMeal = (m: MealType) => {
    commit((d) => ({ ...d, diary: d.diary.filter((x) => !(x.date === today && x.meal === m)) }), `${MEAL_LABEL[m]} убран`);
  };
  const removeEntry = (e: DiaryEntry) => {
    update((d) => ({ ...d, diary: d.diary.filter((x) => x.id !== e.id) }));
    toast('Запись удалена', () => update((d) => ({ ...d, diary: [...d.diary, e] })));
  };

  return (
    <div className="stack-l">
      <div className="topbar">
        <span className="logo">well fed</span>
        <div className="row" style={{ gap: 0 }}>
          <button className="icon-btn" aria-label={`Тема: ${THEME_LABEL[data.settings.theme]}. Переключить`} title="Переключить тему"
            onClick={() => update((d) => ({ ...d, settings: { ...d.settings, theme: nextTheme(d.settings.theme) } }))}>
            <Icon name={document.documentElement.getAttribute('data-theme') === 'dark' ? 'sun' : 'moon'} />
          </button>
          <button className="icon-btn" aria-label="Настройки" onClick={() => go('progress', 'settings')}><Icon name="settings" /></button>
        </div>
      </div>

      {HomeCardView()}
      {/* 1.21.0: один раз, только на iPhone во вкладке Safari (не в установленном приложении) */}
      <Hint id="install" show={isIOS() && !isStandalone()} />

      <section className="card">
        <div className="row between">
          {b.eaten.kcal > profile.calorieTarget
            ? <div className="stat"><b>+{Math.round(b.eaten.kcal - profile.calorieTarget)}</b><span>ккал сверх плана {profile.calorieTarget}</span></div>
            : <div className="stat"><b>{b.kcalUncertain ? '≈ ' : ''}{Math.max(0, Math.round(b.kcalLeft))}</b><span>ккал осталось из {profile.calorieTarget}</span></div>}
          {/* 1.21.0: белок — нейтрально, без «ещё нужно» и без «сверх»: сколько записано и примерный ориентир */}
          <div className="stat" style={{ textAlign: 'right' }}><b>{b.eaten.proteinPartial ? 'от ' : ''}{Math.round(b.eaten.protein)} г</b><span>белок сегодня, ориентир ~{Math.round(proteinMid)} г</span></div>
        </div>
        <div className="stack" style={{ marginTop: 10, gap: 6 }}>
          <div className="bar-row"><span className="tiny muted">Калории</span><Bar value={b.eaten.kcal} max={profile.calorieTarget} label="Калорийность за день" /><span className="tiny muted">{b.eaten.kcalPartial ? 'не менее ' : ''}{Math.round(b.eaten.kcal)} / {profile.calorieTarget}</span></div>
          <div className="bar-row"><span className="tiny muted">Белок</span><Bar value={b.eaten.protein} max={proteinMid} label="Белок за день" /><span className="tiny muted">{b.eaten.proteinPartial ? 'не менее ' : ''}{Math.round(b.eaten.protein)} / {Math.round(proteinMid)} г</span></div>
        </div>
        {/* 1.44.0: неизвестное — не ноль. Без упрёков и без «доешь»: просто честно, что остаток примерный */}
        {b.kcalUncertain && !b.over && <p className="tiny muted" style={{ margin: '8px 0 0' }}>У части записей калорийность неизвестна, поэтому остаток примерный: считаю такой приём обычным по размеру.</p>}
        {b.over && <p className="small muted" style={{ marginBottom: 0 }}>Сегодня на {Math.round(b.eaten.kcal - profile.calorieTarget)} ккал больше плана{b.eaten.kcal > profile.calorieTarget * 1.3 ? ` (это примерно +${Math.round((b.eaten.kcal / profile.calorieTarget - 1) * 100)} %)` : ''}. Один такой день на результат почти не влияет: завтра просто едим как обычно, урезать ничего не нужно.</p>}
      </section>

      {showBackup && (
        <section className="card alt">
          <p style={{ margin: '0 0 4px' }}><b>Можно сохранить копию в файл</b></p>
          <p className="small muted" style={{ margin: '0 0 10px' }}>Раз в месяц, на всякий случай. Автокопии на телефоне делаются сами, а файл пригодится, если что-то случится с самим телефоном или браузером.</p>
          <div className="row wrap">
            <button className="btn small" onClick={() => void saveBackup(data, today).then((o) => { if (backupSaved(o)) update((d) => ({ ...d, settings: { ...d.settings, lastBackupAt: today } })); if (o === 'cancelled') update((d) => ({ ...d, settings: { ...d.settings, backupSnoozedAt: today } })); toast(backupOutcomeText(o)); })}>Сохранить</button>
            <button className="btn ghost small" onClick={() => update((d) => ({ ...d, settings: { ...d.settings, backupSnoozedAt: today } }))}>Не сейчас</button>
          </div>
        </section>
      )}

      <nav className="actions" aria-label="Основные действия">
        <button className="action primary" onClick={() => openEat()}><Icon name="sparkle" />Что мне поесть?</button>
        <button className="action" onClick={() => go('shop')}><Icon name="shop" />Я в магазине</button>
        <button className="action" onClick={() => go('fridge')}><Icon name="fridge" />Что есть дома?</button>
        <button className="action wide" onClick={() => go('today', 'restaurant')}><Icon name="restaurant" />Я в кафе</button>
      </nav>

      <section>
        <div className="row between"><h2>Сегодня съедено</h2>{entries.length > 0 && (fixing
          ? <button className="btn small" onClick={() => setFixing(false)}><Icon name="check" />Готово</button>
          : <button className="btn ghost small" onClick={() => setFixing(true)}><Icon name="edit" />Исправить</button>)}</div>
        {!entries.length ? <p className="empty card">Пока ничего не записано. Нажми «+» внизу и напиши, что съедено.</p> : (
          <div className="card" style={{ padding: '4px 16px' }}>
            {(['breakfast', 'lunch', 'snack', 'dinner'] as MealType[]).flatMap((m) => {
              const list = entries.filter((e) => e.meal === m);
              // 1.41.1: в режиме «Исправить» — убрать весь приём одним нажатием (с отменой), если записей несколько
              const all = fixing && list.length >= 2 ? [{ meal: m, list }] : [];
              return [...all, ...list];
            }).map((e) => ('list' in e ? (
              <div key={`all-${e.meal}`} className="list-row">
                <div className="grow small muted">{MEAL_LABEL[e.meal]}: {e.list.length} {plural(e.list.length)} · {e.list.some((x) => x.nutrients.kcalUnknown) ? 'не менее ' : ''}{Math.round(e.list.reduce((s, x) => s + (x.nutrients.kcalUnknown ? 0 : x.nutrients.kcal), 0))} ккал</div>
                <button className="btn ghost small" onClick={() => removeMeal(e.meal)}><Icon name="trash" />Убрать весь {MEAL_ACC[e.meal]}</button>
              </div>
            ) : (
              <div key={e.id} className="list-row">
                <div className="grow">
                  <div style={{ fontWeight: 600, fontSize: 15 }}>{entryName(e)}</div>
                  <div className="small muted">{MEAL_LABEL[e.meal]}{fixing && e.time ? ` · ${e.time}` : ''} · {e.grams ? `${entryAmountLabel(e, e.productId ? product(e.productId) : null)} · ` : ''}{e.nutrients.kcalUnknown ? 'калорийность неизвестна' : `${Math.round(e.nutrients.kcal)} ккал · ${e.nutrients.proteinUnknown ? 'белок неизвестен' : `${fmtG(e.nutrients.protein)} белка`}`}{e.approximate && !e.nutrients.kcalUnknown ? ' · примерно' : ''}</div>
                </div>
                {fixing && <button className="icon-btn" aria-label="Изменить" onClick={() => setEdit(e)}><Icon name="edit" /></button>}
                {fixing && <button className="icon-btn" aria-label="Удалить" onClick={() => removeEntry(e)}><Icon name="trash" /></button>}
              </div>
            )))}
          </div>
        )}
      </section>

      {edit && <EditEntrySheet entry={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

/** Изменить запись: количество, приём пищи, дата (можно перенести на вчера) и время. Сохранение с точной отменой. */
export function EditEntrySheet({ entry, onClose }: { entry: DiaryEntry; onClose: () => void }) {
  const { commit, product, products } = useStore();
  // 1.25.0: можно заменить продукт (записала «творог», а был другой): КБЖУ пересчитываются по новому продукту
  const [swap, setSwap] = useState<Product | null>(null);
  const [swapQ, setSwapQ] = useState<string | null>(null);
  const swapList = useMemo(() => (swapQ && swapQ.trim() ? candidates(swapQ, { products, reference: referenceProducts(), data: { fridge: [], diary: [] } }).slice(0, 6) : []), [swapQ, products]);
  const [grams, setGrams] = useState(String(entry.grams ?? ''));
  const [kcal, setKcal] = useState(entry.nutrients.kcalUnknown ? '' : String(Math.round(entry.nutrients.kcal)));
  const [meal, setMeal] = useState<MealType>(entry.meal);
  const [date, setDate] = useState(entry.date);
  const [time, setTime] = useState(entry.time ?? '');
  const today = todayISO();
  const yesterday = addDays(today, -1);
  // В будущее записывать нельзя: дату позже сегодняшней не принимаем
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today;
  const validTime = time === '' || /^\d{2}:\d{2}$/.test(time);
  const save = () => {
    if (!validDate || !validTime) return;
    commit((d) => ({
      ...d,
      diary: d.diary.map((e) => {
        if (e.id !== entry.id) return e;
        const base = { ...e, meal, date, time: time || e.time };
        if (swap) {
          const g = Number(grams) > 0 ? Number(grams) : swap.packageWeight;
          const fresh = diaryEntryFor(swap, g, date, meal);
          return { ...base, productId: swap.id, name: swap.name, grams: g, ...(fresh.unit ? { unit: fresh.unit } : { unit: undefined }), nutrients: fresh.nutrients, approximate: fresh.approximate, source: e.source === 'estimate' ? 'catalog' : e.source };
        }
        if (entry.grams && Number(grams) > 0) {
          const f = Number(grams) / entry.grams;
          const sc = (x: number | null) => (x == null ? null : x * f);
          return { ...base, grams: Number(grams), nutrients: { ...e.nutrients, kcal: e.nutrients.kcal * f, protein: e.nutrients.protein * f, fat: sc(e.nutrients.fat), carbs: sc(e.nutrients.carbs), fiber: sc(e.nutrients.fiber) } };
        }
        // 1.44.0: введённая калорийность делает её известной; пустое поле у неизвестной — остаётся неизвестной (не ноль)
        const k = Number(kcal);
        if (e.nutrients.kcalUnknown && !(k > 0)) return base;
        const { kcalUnknown: _u, ...known } = e.nutrients;
        void _u;
        return { ...base, nutrients: { ...known, kcal: k || 0 } };
      }),
    }), date !== entry.date ? `Перенесла на ${date === yesterday ? 'вчера' : date === today ? 'сегодня' : date.split('-').reverse().join('.')}` : 'Сохранила');
    onClose();
  };
  return (
    <Sheet title="Изменить запись" onClose={onClose}>
      <div className="stack">
        <div className="row between" style={{ gap: 8 }}>
          <p style={{ margin: 0 }}>{swap ? displayName(swap) : entry.name}</p>
          <button className="link-btn" onClick={() => setSwapQ(swapQ == null ? '' : null)}>Другой продукт</button>
        </div>
        {swapQ != null && (
          <div className="stack">
            <SearchBox placeholder="Найти продукт" value={swapQ} onChange={setSwapQ} />
            {swapList.map((p) => <button key={p.id} className="chip" style={{ textAlign: 'left', whiteSpace: 'normal', height: 'auto', padding: '8px 14px' }} onClick={() => { setSwap(p); setSwapQ(null); if (!(Number(grams) > 0)) setGrams(String(p.packageWeight)); }}>{displayName(p)}</button>)}
          </div>
        )}
        {entry.grams || swap ? (
          <AmountInput p={swap ?? (entry.productId ? product(entry.productId) : null)} grams={grams} setGrams={setGrams} refPieces />
        ) : (
          <label className="field">Калорийность, ккал<input autoComplete="off" className="input" inputMode="numeric" value={kcal} onChange={(e) => setKcal(e.target.value.replace(/\D/g, ''))} /></label>
        )}
        <label className="field">Приём пищи
          <select className="input" value={meal} onChange={(e) => setMeal(e.target.value as MealType)}>
            {(Object.keys(MEAL_LABEL) as MealType[]).map((m) => <option key={m} value={m}>{MEAL_LABEL[m]}</option>)}
          </select>
        </label>
        <div className="chips" role="group" aria-label="Когда">
          <button className="chip" aria-pressed={date === today} onClick={() => setDate(today)}>Сегодня</button>
          <button className="chip" aria-pressed={date === yesterday} onClick={() => setDate(yesterday)}>Вчера</button>
        </div>
        <div className="grid2">
          <label className="field">Дата
            <input className="input" type="date" name="wf-entry-date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="field">Время
            <input className="input" type="time" name="wf-entry-time" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
        </div>
        {!validDate && <p className="note" role="alert" style={{ margin: 0 }}>Дата должна быть не позже сегодняшней.</p>}
        <button className="btn block" disabled={!validDate || !validTime} onClick={save}>Сохранить</button>
      </div>
    </Sheet>
  );
}
