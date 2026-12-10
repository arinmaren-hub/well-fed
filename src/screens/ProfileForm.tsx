import { parseDecimal } from '../domain/input';
import { useEffect } from 'react';
import { ALLERGENS } from '../domain/allergens';
import { ACTIVITY_LABEL, carbsTarget, defaultMilestones, suggestTargets } from '../domain/targets';
import type { Activity, Equipment, Profile } from '../domain/types';

export const DIETS = ['без свинины', 'вегетарианское', 'без алкоголя', 'пост', 'пост, рыба можно'];
const FASTS = ['пост', 'пост, рыба можно'];
const EQUIPMENT_LABEL: Record<keyof Equipment, string> = {
  fridge: 'Холодильник', airfryer: 'Аэрогриль', microwave: 'Микроволновка', stove: 'Плита', oven: 'Духовка', freezer: 'Морозильная камера',
};

export function emptyProfile(): Profile {
  return {
    name: '', sex: 'male', age: 0, heightCm: 0, startWeight: 0, currentWeight: 0, goalWeight: 0, activity: 'high', mode: 'lose',
    calorieTarget: 0, proteinMin: 0, proteinMax: 0, fatTarget: 0, fiberTarget: 30, mealsPerDay: 3, snacks: true,
    allergies: [], dislikes: [], diet: [], milestones: [], whoopAvgKcal: null,
    equipment: { fridge: true, airfryer: true, microwave: false, stove: false, oven: false, freezer: false },
  };
}

const n = (s: string) => parseDecimal(s) ?? 0;

function NumField({ label, value, onChange, step, hint }: { label: string; value: number; onChange: (v: number) => void; step?: string; hint?: string }) {
  return (
    <label className="field">{label}
      <input autoComplete="off" className="input" inputMode={step ? 'decimal' : 'numeric'} value={value ? String(value).replace('.', ',') : ''} onChange={(e) => onChange(n(e.target.value.replace(/[^\d.,]/g, '')))} />
      {hint && <span className="tiny muted">{hint}</span>}
    </label>
  );
}

export function BodyFields({ p, set }: { p: Profile; set: (p: Partial<Profile>) => void }) {
  return (
    <div className="stack">
      <div className="segmented" role="group" aria-label="Пол">
        <button aria-pressed={p.sex === 'male'} onClick={() => set({ sex: 'male' })}>Мужчина</button>
        <button aria-pressed={p.sex === 'female'} onClick={() => set({ sex: 'female' })}>Женщина</button>
      </div>
      <div className="grid2">
        <NumField label="Возраст" value={p.age} onChange={(age) => set({ age })} />
        <NumField label="Рост, см" value={p.heightCm} onChange={(heightCm) => set({ heightCm })} />
        <NumField label="Текущий вес, кг" value={p.currentWeight} step="0.1" onChange={(currentWeight) => set({ currentWeight, startWeight: p.startWeight && p.startWeight !== p.currentWeight ? p.startWeight : currentWeight })} />
        <NumField label="К чему идём, кг" value={p.goalWeight} step="0.1" onChange={(goalWeight) => set({ goalWeight })} />
      </div>
      <label className="field">Активность
        <select className="input" value={p.activity} onChange={(e) => set({ activity: e.target.value as Activity })}>
          {(Object.keys(ACTIVITY_LABEL) as Activity[]).map((a) => <option key={a} value={a}>{ACTIVITY_LABEL[a]}</option>)}
        </select>
      </label>
      <NumField label="Средний расход по WHOOP или другому трекеру, ккал" value={p.whoopAvgKcal ?? 0} onChange={(v) => set({ whoopAvgKcal: v || null })}
        hint="Необязательно. Если пользуешься WHOOP, укажи среднее значение «Calories» за последние 1–2 недели. Нет трекера, оставь пустым." />
    </div>
  );
}

export function TargetFields({ p, set }: { p: Profile; set: (p: Partial<Profile>) => void }) {
  const ready = p.age > 0 && p.heightCm > 0 && p.currentWeight > 0 && p.goalWeight > 0;
  const s = ready ? suggestTargets(p) : null;
  // Рекомендованные значения подставляются сами — разбираться в цифрах не обязательно
  useEffect(() => {
    if (s && !p.calorieTarget) set({ calorieTarget: s.calorieTarget, proteinMin: s.proteinMin, proteinMax: s.proteinMax, fatTarget: s.fatTarget, fiberTarget: s.fiberTarget });
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const differs = s && (p.calorieTarget !== s.calorieTarget || p.proteinMin !== s.proteinMin || p.proteinMax !== s.proteinMax || p.fatTarget !== s.fatTarget);
  return (
    <div className="stack">
      {s && (
        <div className="tip small">
          <b>Значения уже рассчитаны, менять ничего не обязательно.</b> Расчёт по росту, весу, возрасту и активности{p.whoopAvgKcal ? ' с учётом трекера' : ''}: расход около {s.tdee} ккал в сутки, для плавного снижения веса: примерно на 15–20 % меньше.
          Если врач или диетолог уже назвал тебе цифры, просто впиши их.
          {differs && <div style={{ marginTop: 8 }}><button className="btn small secondary" onClick={() => set({ calorieTarget: s.calorieTarget, proteinMin: s.proteinMin, proteinMax: s.proteinMax, fatTarget: s.fatTarget, fiberTarget: s.fiberTarget })}>Вернуть рекомендованные ({s.calorieTarget} ккал)</button></div>}
        </div>
      )}
      <NumField label="Калорийность, ккал в сутки" value={p.calorieTarget} onChange={(calorieTarget) => set({ calorieTarget })}
        hint="Сколько в среднем есть за день. Это ориентир, а не жёсткий потолок: в отдельные дни может быть больше или меньше." />
      <div className="grid2">
        <NumField label="Белок от, г" value={p.proteinMin} onChange={(proteinMin) => set({ proteinMin })} />
        <NumField label="Белок до, г" value={p.proteinMax} onChange={(proteinMax) => set({ proteinMax })} />
      </div>
      <span className="tiny muted" style={{ marginTop: -4 }}>Белок помогает дольше оставаться сытым и сохранять мышцы при снижении веса. Обычно 1,6–1,9 г на кг целевого веса.</span>
      {/* 1.21.1: жиры и клетчатка — необязательные тонкие настройки, заполнены сами; на первом экране не нужны */}
      <details>
        <summary className="small">Жиры и клетчатка (необязательно)</summary>
        <div className="grid2" style={{ marginTop: 8 }}>
          <NumField label="Жиры, г" value={p.fatTarget} onChange={(fatTarget) => set({ fatTarget })} hint="Около 0,8 г на кг." />
          <NumField label="Клетчатка, г" value={p.fiberTarget} onChange={(fiberTarget) => set({ fiberTarget })} hint="Овощи, крупы, хлеб. Обычно 25–35 г." />
        </div>
        <span className="tiny muted">Углеводы считаются сами из остатка калорий: ≈ {p.calorieTarget ? carbsTarget(p) : '—'} г.</span>
      </details>
      {p.calorieTarget > 0 && p.calorieTarget < (p.sex === 'male' ? 1500 : 1200) && (
        <p className="note" style={{ margin: 0 }}>Это очень мало. Без наблюдения врача не стоит опускаться так низко. Well Fed не рекомендует экстремальный дефицит.</p>
      )}
      <p className="tiny muted" style={{ margin: 0 }}>Нормы указаны для человека без медицинских противопоказаний. При заболеваниях почек или других ограничениях согласуй цели с врачом. Всё можно поменять позже в настройках.</p>
    </div>
  );
}

export function HabitFields({ p, set }: { p: Profile; set: (p: Partial<Profile>) => void }) {
  return (
    <div className="stack">
      <div className="row between">
        <span>Основных приёмов пищи в день</span>
        <div className="qty"><button aria-label="Меньше" onClick={() => set({ mealsPerDay: Math.max(2, p.mealsPerDay - 1) })}>−</button><span>{p.mealsPerDay}</span><button aria-label="Больше" onClick={() => set({ mealsPerDay: Math.min(5, p.mealsPerDay + 1) })}>+</button></div>
      </div>
      <label className="check"><input autoComplete="off" type="checkbox" checked={p.snacks} onChange={(e) => set({ snacks: e.target.checked })} />Люблю перекусы</label>
      <div className="small muted">Что есть на кухне</div>
      {(Object.keys(EQUIPMENT_LABEL) as (keyof Equipment)[]).map((k) => (
        <label key={k} className="check"><input autoComplete="off" type="checkbox" checked={p.equipment[k]} onChange={(e) => set({ equipment: { ...p.equipment, [k]: e.target.checked } })} />{EQUIPMENT_LABEL[k]}</label>
      ))}
    </div>
  );
}

export function RestrictionFields({ p, set }: { p: Profile; set: (p: Partial<Profile>) => void }) {
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  return (
    <div className="stack">
      <div className="small muted">Аллергии и непереносимость</div>
      <div className="chips wrap">{ALLERGENS.map((a) => <button key={a} className="chip" aria-pressed={p.allergies.includes(a)} onClick={() => set({ allergies: toggle(p.allergies, a) })}>{a}</button>)}</div>
      <div className="small muted">Особенности питания</div>
      <div className="chips wrap">{DIETS.map((a) => <button key={a} className="chip" aria-pressed={p.diet.includes(a)} onClick={() => set({ diet: FASTS.includes(a) && !p.diet.includes(a) ? [...p.diet.filter((x) => !FASTS.includes(x)), a] : toggle(p.diet, a) })}>{a}</button>)}</div>
      {p.diet.some((d) => FASTS.includes(d)) && (
        <p className="tiny muted" style={{ margin: 0 }}>Пост: убираю мясо, птицу, молочное и яйца{p.diet.includes('пост, рыба можно') ? ' (рыба и морепродукты остаются)' : ', а также рыбу'}. Проверяю по названию и заявленным аллергенам, полный состав в каталоге не хранится: на упаковке лучше проверить. В пост белка обычно меньше, поэтому цель по белку может не набираться. Когда пост закончится, сними отметку.</p>
      )}
      <label className="field">Не люблю (через запятую)
        <input autoComplete="off" className="input" defaultValue={p.dislikes.join(', ')} placeholder="например: творог, грибы, свёкла" onBlur={(e) => set({ dislikes: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
      </label>
      {p.allergies.length > 0 && <p className="tiny muted" style={{ margin: 0 }}>Продукты с заявленными или вероятными аллергенами исключаются. Полный состав в каталоге не хранится, поэтому остальные продукты помечаются «проверь упаковку».</p>}
    </div>
  );
}

export function finalizeProfile(p: Profile): Profile {
  return {
    ...p,
    startWeight: p.startWeight || p.currentWeight,
    mode: p.goalWeight < (p.startWeight || p.currentWeight) ? p.mode : 'maintain',
    milestones: p.milestones.length ? p.milestones : defaultMilestones(p.startWeight || p.currentWeight, p.goalWeight),
  };
}

export function profileErrors(p: Profile, step: 'body' | 'targets'): string | null {
  if (step === 'body') {
    if (!(p.age >= 14 && p.age <= 100)) return 'Укажи возраст.';
    if (!(p.heightCm >= 120 && p.heightCm <= 230)) return 'Укажи рост в сантиметрах.';
    if (!(p.currentWeight >= 35 && p.currentWeight <= 350)) return 'Укажи текущий вес.';
    if (!(p.goalWeight >= 35 && p.goalWeight <= 350)) return 'Укажи целевой вес.';
  }
  if (step === 'targets') {
    if (!(p.calorieTarget >= 1000 && p.calorieTarget <= 6000)) return 'Укажи калорийность или нажми «Подставить».';
    if (!(p.proteinMin > 0 && p.proteinMax >= p.proteinMin)) return 'Проверь диапазон белка.';
  }
  return null;
}
