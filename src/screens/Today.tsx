import { displayName } from '../domain/nutrition';
import { useMemo, useState, type ReactNode } from 'react';
import { currentMeal, logCombo, markSkipped, quickEstimate } from '../app/actions';
import { useStore } from '../app/store';
import { AmountInput } from '../ui/AmountInput';
import { nextTheme, THEME_LABEL } from '../app/theme';
import { dayBudget, entriesFor } from '../domain/day';
import { addDays, dayHour, nowTime, todayISO, uid } from '../domain/dates';
import { backupDue, downloadBackup } from '../domain/backup';
import { fmtG, nutrientsFor, portionLabel, unitLabel } from '../domain/nutrition';
import { MEAL_LABEL, MEAL_SHARE } from '../domain/targets';
import type { DiaryEntry, HomeState, MealType } from '../domain/types';
import { COOLDOWN_H, homeCard, hungryMeal, pruneDismissed } from '../recommend/homeCard';
import { generateCombos, situationMeal, type Situation } from '../recommend/engine';
import { todayInsights } from '../recommend/insights';
import { Bar, shortName } from '../ui/common';
import { Icon } from '../ui/Icon';
import { ProductSearchSheet } from '../ui/ProductSearch';
import { Sheet } from '../ui/Sheet';

export function Today({ openEat, go }: { openEat: (s?: Situation) => void; go: (tab: 'today' | 'shop' | 'fridge' | 'plan' | 'progress', sub?: string) => void }) {
  const { data, update, ctx, product, toast, commit } = useStore();
  const profile = data.profile!;
  const [logOpen, setLogOpen] = useState(false);
  const [edit, setEdit] = useState<DiaryEntry | null>(null);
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
  // «Как вчера»: вчерашний приём пищи, который сегодня ещё не записан
  const yesterday = addDays(today, -1);
  const repeatMeal = (['breakfast', 'lunch', 'dinner', 'snack'] as MealType[]).find((m) =>
    m === nextMeal && data.diary.some((e) => e.date === yesterday && e.meal === m && e.source !== 'skip') && !data.diary.some((e) => e.date === today && e.meal === m));
  const repeatEntries = repeatMeal ? data.diary.filter((e) => e.date === yesterday && e.meal === repeatMeal && e.source !== 'skip') : [];
  const repeatKcal = repeatEntries.reduce((s, e) => s + e.nutrients.kcal, 0);
  const showBackup = backupDue(data, today);
  const fridgeIdea = insights.find((x) => x.id === 'fridge');
  const soonIdea = insights.find((x) => x.id === 'soon');
  const backIdea = insights.find((x) => x.id === 'back');
  const hMeal = hungryMeal(now.getHours());
  const hungryCombo = useMemo(() => (data.home?.notEatenOn === today ? generateCombos(c, { situation: 'hungry', meal: hMeal, limit: 1 })[0] : undefined), [data.home, data.diary, data.fridge, data.prefs, hMeal, today]); // eslint-disable-line react-hooks/exhaustive-deps
  // Рацион на сегодня: запланированный приём на текущее время — контекст для карточки
  const planToday = data.plan?.days.find((d) => d.date === today);
  const plannedMeals = (planToday?.meals ?? []).filter((m) => !m.away && m.items.length).map((m) => m.meal);
  const planned = planToday?.meals.find((m) => m.meal === nextMeal && !m.away && m.items.length);
  const card = useMemo(() => homeCard({
    ctx: c, home: data.home, nowMin: dayHour(now.getHours()) * 60 + now.getMinutes(), nowISO: now.toISOString(),
    hasFridgeCombo: !!fridgeIdea, hasRepeat: !!repeatMeal && repeatEntries.length > 0, hasCombo: !!nextCombo, hasHungryCombo: !!hungryCombo, plannedMeals,
  }), [hungryCombo, data.diary, data.fridge, data.home, data.prefs, data.plan, now.getHours(), today]); // eslint-disable-line react-hooks/exhaustive-deps
  const [why, setWhy] = useState(false);

  const setHome = (fn: (h: HomeState) => HomeState) => update((d) => ({ ...d, home: fn(d.home ?? { dismissed: {} }) }));
  // Все подсказки, скрытые за последние часы: кнопка видна всегда, пока хоть одна скрыта
  const hiddenKeys = Object.entries(data.home?.dismissed ?? {}).filter(([, t]) => now.getTime() - Date.parse(t) < COOLDOWN_H * 3600e3).map(([k]) => k);
  const unhideAll = () => {
    setHome((h) => ({ ...h, dismissed: {} }));
    // Если сейчас подсказке не время (недавно была еда, вечер после ужина, ночь), честно говорим об этом
    const next = homeCard({
      ctx: c, home: { ...(data.home ?? { dismissed: {} }), dismissed: {} }, nowMin: dayHour(now.getHours()) * 60 + now.getMinutes(), nowISO: now.toISOString(),
      hasFridgeCombo: !!fridgeIdea, hasRepeat: !!repeatMeal && repeatEntries.length > 0, hasCombo: !!nextCombo, hasHungryCombo: !!hungryCombo,
    });
    if (!next) toast('Подсказки вернула. Прямо сейчас их нет: после еды я пару часов ничего не предлагаю, а после ужина и ночью молчу. Идею в любой момент даст «Что мне поесть?»');
  };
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
    const logCombo1 = () => { if (nextCombo) commit((d) => (d.diary.some((e) => e.date === todayISO() && e.meal === nextMeal) ? d : logCombo(d, nextCombo.items, nextMeal, product)), undefined, `home-meal:${today}:${nextMeal}`); };
    const logHungry = () => { if (hungryCombo) commit((d) => logCombo(d, hungryCombo.items, hMeal, product), undefined, `home-hungry:${today}:${hMeal}`); };
    let body: ReactNode = null;
    switch (card.kind) {
      case 'hungry':
        body = <>{title(`Тогда стоит нормально поесть. Вот ${MEAL_LABEL[hMeal].toLowerCase()}:`)}{hungryCombo && <ComboList combo={hungryCombo} />}
          <div className="row wrap" style={{ marginTop: 12 }}><button className="btn light small" onClick={logHungry}>Съедено</button><button className="btn light small" onClick={() => openEat('hungry')}>А что ещё?</button><Hide /></div></>;
        break;
      case 'meal':
        body = <>{title(`${MEAL_LABEL[nextMeal]}: есть идея`)}{nextCombo && <ComboList combo={nextCombo} />}
          <div className="row wrap" style={{ marginTop: 12 }}><button className="btn light small" onClick={logCombo1}>Съедено</button><button className="btn light small" onClick={() => openEat(nextMeal)}>А что ещё?</button><Hide /></div></>;
        break;
      case 'back':
        body = <>{title(backIdea?.text ?? 'С возвращением.')}<div className="row wrap" style={{ marginTop: 12 }}><Hide /></div></>;
        break;
      case 'ask-ate':
        body = <>{title('Сегодня уже была еда?')}
          <div className="row wrap" style={{ marginTop: 12 }}>
            <button className="btn light small" onClick={() => { setHome((h) => ({ ...h, askedOn: today })); setLogOpen(true); }}>Да, была</button>
            <button className="btn light small" onClick={() => setHome((h) => ({ ...h, askedOn: today, notEatenOn: today }))}>Ещё нет</button>
            <button className="btn light small" onClick={() => { setHome((h) => ({ ...h, askedOn: today })); openEat(); }}>Помоги выбрать</button>
            <button className="link-btn on-accent" onClick={() => setHome((h) => ({ ...h, askedOn: today }))}>Не сейчас</button>
          </div></>;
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
            <button className="btn light small" onClick={() => commit((d) => (d.diary.some((e) => e.date === todayISO() && e.meal === nextMeal && e.source !== 'skip') ? d : logCombo(d, planned.items, nextMeal, product)), undefined, `planned:${today}:${nextMeal}`)}>Съедено</button>
            <button className="btn light small" onClick={() => openEat(nextMeal)}>Хочу другое</button>
            <button className="btn light small" onClick={() => go('plan')}>Рацион</button>
            <Hide />
          </div></>;
        break;
      }
      case 'fridge':
      case 'soon': {
        const idea = card.kind === 'fridge' ? fridgeIdea : soonIdea;
        body = <>{title(idea?.text ?? '')}<div className="row wrap" style={{ marginTop: 12 }}>
          {idea?.action?.situation && <button className="btn light small" onClick={() => openEat(idea.action!.situation)}>{idea.action.label}</button>}<Hide /></div></>;
        break;
      }
      case 'unrecorded': {
        const m = card.meal!;
        body = <>{title(`${MEAL_LABEL[m]} не записан. Как было?`)}
          <div className="row wrap" style={{ marginTop: 12 }}>
            <button className="btn light small" onClick={() => update((d) => markSkipped(d, m))}>Пропущено</button>
            <button className="btn light small" onClick={() => { commit((d) => quickEstimate(d, m, Math.round(profile.calorieTarget * MEAL_SHARE[m]), `${MEAL_LABEL[m]} (примерно)`), 'Записала примерно'); }}>Было, но без записи</button>
            <button className="btn light small" onClick={() => setLogOpen(true)}>Записать точно</button>
          </div></>;
        break;
      }
      case 'repeat':
        body = <>{title(`${MEAL_LABEL[repeatMeal!]} как вчера?`)}
          <p className="small muted" style={{ margin: '6px 0 0' }}>{repeatEntries.map((e) => entryName(e)).join(', ')} · {Math.round(repeatKcal)} ккал</p>
          <div className="row wrap" style={{ marginTop: 12 }}>
            <button className="btn light small" onClick={() => {
              commit((d) => ({ ...d, diary: [...d.diary, ...repeatEntries.map((e) => ({ ...e, id: uid(), date: today, time: nowTime(), txId: undefined, source: e.source === 'fridge' ? 'catalog' as const : e.source }))] }), undefined, `repeat:${today}:${repeatMeal}`);
            }}>Записать так же</button><Hide /></div></>;
        break;
      case 'morning':
        body = <>{title('Доброе утро. Если хочешь, подберу завтрак.')}
          <div className="row wrap" style={{ marginTop: 12 }}><button className="btn light small" onClick={() => openEat('breakfast')}>Подобрать завтрак</button><Hide /></div></>;
        break;
    }
    return <section className="hero" aria-live="polite" data-card={card.kind}>{body}</section>;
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
      {hiddenKeys.length > 0 && <button className="link-btn small" style={{ alignSelf: 'flex-start' }} onClick={unhideAll}>{hiddenKeys.length > 1 ? 'Вернуть скрытые подсказки' : 'Вернуть скрытую подсказку'}</button>}

      <section className="card">
        <div className="row between">
          {b.eaten.kcal > profile.calorieTarget
            ? <div className="stat"><b>+{Math.round(b.eaten.kcal - profile.calorieTarget)}</b><span>ккал сверх плана {profile.calorieTarget}</span></div>
            : <div className="stat"><b>{Math.round(b.kcalLeft)}</b><span>ккал осталось из {profile.calorieTarget}</span></div>}
          {b.eaten.protein > profile.proteinMax
            ? <div className="stat" style={{ textAlign: 'right' }}><b>+{Math.round(b.eaten.protein - profile.proteinMax)} г</b><span>белка сверх {profile.proteinMax} г</span></div>
            : b.eaten.protein >= profile.proteinMin
              ? <div className="stat" style={{ textAlign: 'right' }}><b>✓</b><span>белок в норме</span></div>
              : <div className="stat" style={{ textAlign: 'right' }}><b>{Math.round(b.proteinLeft)} г</b><span>белка ещё нужно</span></div>}
        </div>
        <div className="stack" style={{ marginTop: 10, gap: 6 }}>
          <div className="bar-row"><span className="tiny muted">Калории</span><Bar value={b.eaten.kcal} max={profile.calorieTarget} label="Калорийность за день" /><span className="tiny muted">{Math.round(b.eaten.kcal)} / {profile.calorieTarget}</span></div>
          <div className="bar-row"><span className="tiny muted">Белок</span><Bar value={b.eaten.protein} max={proteinMid} label="Белок за день" /><span className="tiny muted">{b.eaten.proteinPartial ? 'не менее ' : ''}{Math.round(b.eaten.protein)} / {Math.round(proteinMid)} г</span></div>
        </div>
        {b.over && <p className="small muted" style={{ marginBottom: 0 }}>Сегодня на {Math.round(b.eaten.kcal - profile.calorieTarget)} ккал больше плана{b.eaten.kcal > profile.calorieTarget * 1.3 ? ` (это примерно +${Math.round((b.eaten.kcal / profile.calorieTarget - 1) * 100)} %)` : ''}. Один такой день на результат почти не влияет: завтра просто едим как обычно, урезать ничего не нужно.</p>}
        {b.incomplete && !b.over && <p className="small muted" style={{ marginBottom: 0 }}>Не все приёмы пищи записаны, поэтому цифры ориентировочные.</p>}
      </section>

      {showBackup && (
        <section className="card alt">
          <p style={{ margin: '0 0 4px' }}><b>Пора сохранить резервную копию</b></p>
          <p className="small muted" style={{ margin: '0 0 10px' }}>Все записи хранятся только в этом телефоне. Копия займёт пару секунд и спасёт историю, если что-то случится с браузером.</p>
          <div className="row wrap">
            <button className="btn small" onClick={() => { downloadBackup(data, today); update((d) => ({ ...d, settings: { ...d.settings, lastBackupAt: today } })); toast('Копия сохранена в «Файлы»'); }}>Сохранить копию</button>
            <button className="btn ghost small" onClick={() => update((d) => ({ ...d, settings: { ...d.settings, backupSnoozedAt: today } }))}>Позже</button>
          </div>
        </section>
      )}

      <nav className="actions" aria-label="Основные действия">
        <button className="action primary" onClick={() => openEat()}><Icon name="sparkle" />Что мне поесть?</button>
        <button className="action" onClick={() => go('shop')}><Icon name="shop" />Я в магазине</button>
        <button className="action" onClick={() => go('fridge')}><Icon name="fridge" />Что есть дома?</button>
        <button className="action" onClick={() => go('plan')}><Icon name="plan" />Мой рацион</button>
        <button className="action" onClick={() => go('progress')}><Icon name="progress" />Мой прогресс</button>
        <button className="action wide" onClick={() => go('today', 'restaurant')}><Icon name="restaurant" />Я в кафе</button>
      </nav>

      <section>
        <div className="row between"><h2>Сегодня съедено</h2><button className="btn small" onClick={() => setLogOpen(true)}><Icon name="plus" />Отметить</button></div>
        {!entries.length ? <p className="empty card">Пока ничего не записано. Отметить съеденное можно в два касания.</p> : (
          <div className="card" style={{ padding: '4px 16px' }}>
            {(['breakfast', 'lunch', 'snack', 'dinner'] as MealType[]).flatMap((m) => entries.filter((e) => e.meal === m)).map((e) => (
              <div key={e.id} className="list-row">
                <div className="grow">
                  <div style={{ fontWeight: 600, fontSize: 15 }}>{entryName(e)}</div>
                  <div className="small muted">{MEAL_LABEL[e.meal]} · {e.grams ? `${Math.round(e.grams)} ${unitLabel(e)} · ` : ''}{Math.round(e.nutrients.kcal)} ккал · {e.nutrients.proteinUnknown ? 'белок неизвестен' : `${fmtG(e.nutrients.protein)} белка`}{e.approximate ? ' · примерно' : ''}</div>
                </div>
                <button className="icon-btn" aria-label="Изменить" onClick={() => setEdit(e)}><Icon name="edit" /></button>
                <button className="icon-btn" aria-label="Удалить" onClick={() => removeEntry(e)}><Icon name="trash" /></button>
              </div>
            ))}
          </div>
        )}
      </section>

      {logOpen && (
        <ProductSearchSheet title="Отметить съеденное" onClose={() => setLogOpen(false)} extra={
          <div className="stack">
            <button className="btn ghost block" onClick={() => { setLogOpen(false); go('today', 'restaurant'); }}><Icon name="restaurant" />Еда в ресторане</button>
            <div className="small muted">Не помнишь точно? Отметь примерно:</div>
            <div className="row wrap">
              {[['Лёгкий', 0.7], ['Обычный', 1], ['Плотный', 1.4]].map(([l, k]) => (
                <button key={l as string} className="chip" onClick={() => {
                  const m = currentMeal();
                  commit((d) => quickEstimate(d, m, Math.round(profile.calorieTarget * MEAL_SHARE[m] * (k as number)), `${l} ${MEAL_LABEL[m].toLowerCase()} (примерно)`), 'Записала примерно'); setLogOpen(false);
                }}>{l as string}</button>
              ))}
            </div>
          </div>
        } />
      )}
      {edit && <EditEntrySheet entry={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

/** Изменить запись: количество, приём пищи, дата (можно перенести на вчера) и время. Сохранение с точной отменой. */
export function EditEntrySheet({ entry, onClose }: { entry: DiaryEntry; onClose: () => void }) {
  const { commit, product } = useStore();
  const [grams, setGrams] = useState(String(entry.grams ?? ''));
  const [kcal, setKcal] = useState(String(Math.round(entry.nutrients.kcal)));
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
        if (entry.grams && Number(grams) > 0) {
          const f = Number(grams) / entry.grams;
          const sc = (x: number | null) => (x == null ? null : x * f);
          return { ...base, grams: Number(grams), nutrients: { ...e.nutrients, kcal: e.nutrients.kcal * f, protein: e.nutrients.protein * f, fat: sc(e.nutrients.fat), carbs: sc(e.nutrients.carbs), fiber: sc(e.nutrients.fiber) } };
        }
        return { ...base, nutrients: { ...e.nutrients, kcal: Number(kcal) || 0 } };
      }),
    }), date !== entry.date ? `Перенесла на ${date === yesterday ? 'вчера' : date === today ? 'сегодня' : date.split('-').reverse().join('.')}` : 'Сохранила');
    onClose();
  };
  return (
    <Sheet title="Изменить запись" onClose={onClose}>
      <div className="stack">
        <p style={{ margin: 0 }}>{entry.name}</p>
        {entry.grams ? (
          <AmountInput p={entry.productId ? product(entry.productId) : null} grams={grams} setGrams={setGrams} />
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
