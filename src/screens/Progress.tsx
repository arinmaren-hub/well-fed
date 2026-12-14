import { parseDecimal } from '../domain/input';
import { useState } from 'react';
import { useStore } from '../app/store';
import { humanDate, todayISO, uid } from '../domain/dates';
import { goalReview, movingAverage, progressSummary, sortedWaist, sortedWeights, WAIST_MAX, WAIST_MIN, waistSummary, weekSummary } from '../domain/progress';
import { LOSE_BLOCK_TEXT, loseBlock, suggestForProfile } from '../domain/targets';
import type { WeightEntry } from '../domain/types';
import { Bar } from '../ui/common';
import { Icon } from '../ui/Icon';
import { Sheet } from '../ui/Sheet';

const fmt = (n: number | null, unit = 'кг') => (n == null ? '—' : `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1).replace('.', ',')} ${unit}`);

const num = (n: number) => n.toString().replace('.', ',');

function WeightChart({ weights, goal }: { weights: WeightEntry[]; goal: number }) {
  const s = sortedWeights(weights).slice(-90);
  if (s.length < 2) return <p className="small muted">График появится после двух взвешиваний.</p>;
  const ma = movingAverage(s);
  const W = 340, H = 170, pl = 30, pr = 8, pt = 10, pb = 22;
  const vals = [...s.map((x) => x.kg), goal];
  const min = Math.floor(Math.min(...vals) - 1), max = Math.ceil(Math.max(...vals) + 1);
  const t0 = new Date(s[0].date).getTime(), t1 = new Date(s[s.length - 1].date).getTime() || t0 + 1;
  const x = (d: string) => pl + ((new Date(d).getTime() - t0) / Math.max(1, t1 - t0)) * (W - pl - pr);
  const y = (v: number) => pt + (1 - (v - min) / (max - min)) * (H - pt - pb);
  const ticks = [min, Math.round((min + max) / 2), max];
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="График веса и скользящего среднего за 7 дней">
      {ticks.map((t) => <g key={t}><line x1={pl} x2={W - pr} y1={y(t)} y2={y(t)} stroke="var(--wf-chart-grid)" /><text x={2} y={y(t) + 3}>{t}</text></g>)}
      {goal >= min && goal <= max && <><line x1={pl} x2={W - pr} y1={y(goal)} y2={y(goal)} stroke="var(--wf-chart-avg)" strokeDasharray="4 4" /><text x={W - pr - 28} y={y(goal) - 4}>цель</text></>}
      <polyline fill="none" stroke="var(--wf-chart-grid)" strokeWidth={1} points={s.map((p) => `${x(p.date)},${y(p.kg)}`).join(' ')} />
      {s.map((p) => <circle key={p.id} cx={x(p.date)} cy={y(p.kg)} r={2.6} fill="var(--wf-chart-line)" opacity={0.55} />)}
      <polyline fill="none" stroke="var(--wf-chart-line)" strokeWidth={2.4} strokeLinejoin="round" points={ma.map((p) => `${x(p.date)},${y(p.avg)}`).join(' ')} />
      <text x={pl} y={H - 6}>{humanDate(s[0].date)}</text>
      <text x={W - pr - 50} y={H - 6}>{humanDate(s[s.length - 1].date)}</text>
    </svg>
  );
}

export function Progress({ openSettings }: { openSettings: () => void }) {
  const { data, update, toast } = useStore();
  const profile = data.profile!;
  const today = todayISO();
  const [kg, setKg] = useState('');
  const [whoop, setWhoop] = useState('');
  const [history, setHistory] = useState(false);
  const [cm, setCm] = useState('');
  const [waistHistory, setWaistHistory] = useState(false);
  const waist = waistSummary(data.waist);
  const sum = progressSummary(profile, data.weights, today);
  const review = goalReview(profile, data.weights, data.settings, today);
  const closeReview = (apply: boolean) => {
    if (!review) return;
    update((d) => ({
      ...d,
      profile: apply ? { ...d.profile!, calorieTarget: review.suggested.calorieTarget, proteinMin: review.suggested.proteinMin, proteinMax: review.suggested.proteinMax, fatTarget: review.suggested.fatTarget } : d.profile,
      settings: { ...d.settings, targetsReview: { date: today, weight: Math.round(review.weight * 10) / 10 } },
    }));
    toast(apply ? `Цели обновлены: ${review.suggested.calorieTarget} ккал в день` : 'Цели оставлены без изменений');
  };

  const addWeight = () => {
    const v = parseDecimal(kg) ?? NaN;
    if (!(v >= 30 && v <= 400)) return toast('Проверь значение веса');
    update((d) => {
      const weights = [...d.weights.filter((w) => w.date !== today), { id: uid(), date: today, kg: v }];
      return { ...d, weights, profile: d.profile && { ...d.profile, currentWeight: v } };
    });
    setKg('');
    toast('Вес записан');
  };

  const addWaist = () => {
    const v = parseDecimal(cm) ?? NaN;
    if (!(v >= WAIST_MIN && v <= WAIST_MAX)) return toast('Проверь значение талии');
    update((d) => ({ ...d, waist: [...(d.waist ?? []).filter((w) => w.date !== today), { id: uid(), date: today, cm: Math.round(v * 10) / 10 }] }));
    setCm('');
    toast('Талия записана');
  };

  const switchMode = (mode: 'lose' | 'maintain') => {
    // 1.45: цель снижения не подставляется автоматически, если расчёт её не предлагает (недовес, 65+ без лишнего веса и т. п.)
    // или автоматические цифры отключены; калорийность тогда остаётся прежней
    const p0 = data.profile!;
    const blocked = mode === 'lose' ? loseBlock(p0) : null;
    const goalWeight = mode === 'maintain' ? Math.round((sum.avg7 ?? p0.currentWeight) * 10) / 10 : p0.goalWeight;
    const t = blocked ? null : suggestForProfile({ ...p0, mode, goalWeight });
    const auto = !!t && t.mode === mode;
    update((d) => ({ ...d, profile: { ...d.profile!, mode, goalWeight, ...(auto ? { calorieTarget: t!.calorieTarget } : {}) } }));
    toast(mode === 'maintain'
      ? 'Режим поддержания веса включён. Калорийность можно поправить в настройках.'
      : blocked ? `Режим снижения включён, калорийность не менялась. ${LOSE_BLOCK_TEXT[blocked]}`
      : auto ? 'Режим снижения веса включён' : 'Режим снижения включён, калорийность не менялась: её можно задать в настройках.');
  };

  return (
    <div className="stack-l">
      <div className="topbar"><span className="logo">Мой прогресс</span>
        <button className="icon-btn" aria-label="Настройки" onClick={openSettings}><Icon name="settings" /></button>
      </div>

      <section className="card">
        <label className="field">Вес сегодня, кг
          <div className="row">
            <input autoComplete="off" className="input" inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} placeholder={sum.current ? String(sum.current) : 'например, 98,4'} />
            <button className="btn" onClick={addWeight}>Записать</button>
          </div>
        </label>
        <p className="tiny muted" style={{ margin: '8px 0 0' }}>Лучше взвешиваться утром, до еды, в похожих условиях. Ежедневно не обязательно.</p>
      </section>

      <section className="card" data-testid="waist-card">
        <label className="field">Талия сегодня, см
          <div className="row">
            <input autoComplete="off" className="input" inputMode="decimal" value={cm} onChange={(e) => setCm(e.target.value)} placeholder={waist.last ? String(waist.last.cm).replace('.', ',') : 'например, 102'} />
            <button className="btn" onClick={addWaist}>Записать</button>
          </div>
        </label>
        {waist.last && (
          <p className="small" style={{ margin: '8px 0 0' }}>
            Последний замер: <b>{num(waist.last.cm)} см</b>, {humanDate(waist.last.date, today)}
            {waist.sincePrev != null && <>. С прошлого замера: {fmt(waist.sincePrev, 'см')}</>}
            {waist.sinceFirst != null && waist.first && <>, с {humanDate(waist.first.date, today)}: {fmt(waist.sinceFirst, 'см')}</>}
          </p>
        )}
        <p className="tiny muted" style={{ margin: '8px 0 0' }}>Мерить лентой на уровне пупка, стоя, на спокойном выдохе. Достаточно раза в одну-две недели.</p>
      </section>

      {review && !sum.goalReached && (
        <section className="card stack" style={{ gap: 8 }} role="status">
          <h3>Пересмотреть цели питания?</h3>
          <p className="small" style={{ margin: 0 }}>{review.text}</p>
          <p className="tiny muted" style={{ margin: 0 }}>Сама калорийность не меняется, решать тебе. Изменить цели можно и позже в настройках.</p>
          <div className="grid2">
            {review.suggested.calorieTarget !== profile.calorieTarget
              ? <button className="btn" onClick={() => closeReview(true)}>Обновить цели</button>
              : <span aria-hidden="true" />}
            <button className="btn ghost" onClick={() => closeReview(false)}>Оставить как есть</button>
          </div>
        </section>
      )}

      {sum.goalReached && profile.mode === 'lose' && (
        <section className="hero">
          <p style={{ margin: 0, fontSize: 18, fontFamily: 'var(--wf-font-display)' }}>Цель достигнута. Можно перейти в режим поддержания. Well Fed продолжит помогать с выбором еды.</p>
          <button className="btn light small" style={{ marginTop: 12 }} onClick={() => switchMode('maintain')}>Перейти к поддержанию</button>
        </section>
      )}

      <section className="card">
        <div className="row between">
          <div className="stat"><b>{sum.avg7 ? sum.avg7.toFixed(1).replace('.', ',') : '—'}</b><span>среднее за 7 дней, кг</span></div>
          <div className="stat" style={{ textAlign: 'right' }}><b>{profile.mode === 'maintain' ? 'Поддержание' : `${Math.round(sum.percent)}%`}</b><span>{profile.mode === 'maintain' ? `цель ≈ ${profile.goalWeight} кг` : `пути к ${profile.goalWeight} кг`}</span></div>
        </div>
        {profile.mode === 'lose' && <div style={{ marginTop: 10 }}><Bar value={sum.percent} max={100} label="Процент достижения цели" /></div>}
        <div className="grid2" style={{ marginTop: 14, gridTemplateColumns: '1fr 1fr 1fr' }}>
          <div className="stat"><b style={{ fontSize: 17 }}>{fmt(sum.week)}</b><span>за неделю</span></div>
          <div className="stat"><b style={{ fontSize: 17 }}>{fmt(sum.month)}</b><span>за месяц</span></div>
          <div className="stat"><b style={{ fontSize: 17 }}>{fmt(sum.total)}</b><span>за всё время</span></div>
        </div>
        {sum.pace != null && <p className="small muted" style={{ marginBottom: 0 }}>Темп: {fmt(sum.pace)} в неделю (оценка по последним 4 неделям).</p>}
      </section>

      {(() => {
        const w = weekSummary(profile, data.diary, todayISO());
        if (w.daysLogged < 2) return null;
        return (
          <section className="card">
            <h3>Итоги недели</h3>
            <div className="grid2" style={{ marginTop: 8 }}>
              <div className="stat"><b style={{ fontSize: 20 }}>{w.daysKcalKnown ? Math.round(w.avgKcal) : '—'}</b><span>ккал в среднем за день (план {profile.calorieTarget})</span></div>
              <div className="stat"><b style={{ fontSize: 20 }}>{Math.round(w.avgProtein)} г</b><span>белка в среднем (цель от {profile.proteinMin} г)</span></div>
            </div>
            <p className="tiny muted" style={{ margin: '4px 0 0' }}>Считаются последние 7 дней без сегодняшнего и только дни с записями{w.daysKcalKnown != null && w.daysKcalKnown < w.daysLogged ? `; калории — по ${w.daysKcalKnown} из ${w.daysLogged} дней, где калорийность всех записей известна` : ''}. Отдельный день на картину почти не влияет: важнее среднее.</p>
          </section>
        );
      })()}

      <section className="card"><WeightChart weights={data.weights} goal={profile.goalWeight} />
        <p className="tiny muted" style={{ margin: '4px 0 0' }}>Точки показывают взвешивания, линия показывает скользящее среднее за 7 дней.</p>
      </section>

      {sum.notes.map((n) => <p key={n} className="tip" style={{ margin: 0 }}>{n}</p>)}

      {profile.mode === 'lose' && (
        <section>
          <h2>Промежуточные цели</h2>
          <div className="chips wrap">
            {profile.milestones.map((m) => (
              <span key={m} className={`badge ${sum.reachedMilestones.includes(m) ? 'verified' : ''}`} style={{ fontSize: 14, padding: '6px 12px' }}>
                {sum.reachedMilestones.includes(m) && <Icon name="check" />}{m} кг
              </span>
            ))}
          </div>
          {sum.nextMilestone && sum.avg7 && <p className="small muted">До {sum.nextMilestone} кг осталось около {(sum.avg7 - sum.nextMilestone).toFixed(1).replace('.', ',')} кг.</p>}
        </section>
      )}

      <section className="card">
        <h3>Расход энергии по WHOOP</h3>
        <p className="small muted" style={{ marginTop: 0 }}>Показания трекеров приблизительны. Целевая калорийность автоматически не меняется, это ориентир для тебя.</p>
        <div className="row">
          <input autoComplete="off" className="input" inputMode="numeric" value={whoop} onChange={(e) => setWhoop(e.target.value.replace(/\D/g, ''))} placeholder="ккал за вчера" />
          <button className="btn secondary" onClick={() => {
            const v = Number(whoop);
            if (!(v > 800 && v < 8000)) return toast('Проверь значение');
            update((d) => {
              const list = [...d.whoop, { id: uid(), date: today, kcal: v }].slice(-60);
              const last14 = list.slice(-14);
              const avg = Math.round(last14.reduce((s, x) => s + x.kcal, 0) / last14.length);
              return { ...d, whoop: list, profile: d.profile && { ...d.profile, whoopAvgKcal: avg } };
            });
            setWhoop(''); toast('Записано');
          }}>Добавить</button>
        </div>
        {profile.whoopAvgKcal && <p className="small muted" style={{ marginBottom: 0 }}>Среднее за последние записи: {profile.whoopAvgKcal} ккал в сутки. Текущая цель питания: {profile.calorieTarget} ккал.</p>}
      </section>

      <section className="stack">
        <button className="btn ghost block" onClick={() => setHistory(true)}>История взвешиваний</button>
        {!!data.waist?.length && <button className="btn ghost block" onClick={() => setWaistHistory(true)}>История замеров талии</button>}
        <button className="btn ghost block" onClick={openSettings}>Изменить цель и калорийность</button>
        {profile.mode === 'maintain'
          ? <button className="btn ghost block" onClick={() => switchMode('lose')}>Вернуться к снижению веса</button>
          : <button className="btn ghost block" onClick={() => switchMode('maintain')}>Перейти к поддержанию веса</button>}
      </section>

      <p className="tiny muted">Well Fed не ставит диагнозов. Если вес снижается очень быстро, появилось плохое самочувствие или есть медицинские противопоказания, обратись к врачу.</p>

      {history && (
        <Sheet title="История взвешиваний" onClose={() => setHistory(false)}>
          {!data.weights.length && <p className="empty">Пока нет записей.</p>}
          {[...sortedWeights(data.weights)].reverse().map((w) => (
            <div key={w.id} className="list-row">
              <span className="grow">{humanDate(w.date, today)} · <b>{w.kg.toString().replace('.', ',')} кг</b></span>
              <button className="icon-btn" aria-label="Удалить" onClick={() => { update((d) => ({ ...d, weights: d.weights.filter((x) => x.id !== w.id) })); toast('Удалено', () => update((d) => ({ ...d, weights: [...d.weights, w] }))); }}><Icon name="trash" /></button>
            </div>
          ))}
        </Sheet>
      )}
      {waistHistory && (
        <Sheet title="История замеров талии" onClose={() => setWaistHistory(false)}>
          {!data.waist?.length && <p className="empty">Пока нет записей.</p>}
          {[...sortedWaist(data.waist)].reverse().map((w) => (
            <div key={w.id} className="list-row">
              <span className="grow">{humanDate(w.date, today)} · <b>{num(w.cm)} см</b></span>
              <button className="icon-btn" aria-label="Удалить" onClick={() => { update((d) => ({ ...d, waist: (d.waist ?? []).filter((x) => x.id !== w.id) })); toast('Удалено', () => update((d) => ({ ...d, waist: [...(d.waist ?? []), w] }))); }}><Icon name="trash" /></button>
            </div>
          ))}
        </Sheet>
      )}
    </div>
  );
}
