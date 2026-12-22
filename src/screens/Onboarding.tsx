import { useState } from 'react';
import { useStore } from '../app/store';
import { THEME_LABEL } from '../app/theme';
import { todayISO, uid } from '../domain/dates';
import type { Profile, ThemeMode } from '../domain/types';
import { requestPersistence } from '../db/storage';
import { suggestTargets, targetsBlock } from '../domain/targets';
import { applyValues, BodyFields, emptyProfile, finalizeProfile, HabitFields, profileErrors, RestrictionFields, TargetFields } from './ProfileForm';

const STEPS = ['Привет', 'О тебе', 'Цели', 'Быт', 'Ограничения'];

export function Onboarding() {
  const { data, update } = useStore();
  const [step, setStep] = useState(0);
  const [p, setP] = useState<Profile>(data.profile ?? emptyProfile());
  const [error, setError] = useState<string | null>(null);
  // 1.48.4: где человек покупает — сразу при настройке (раньше только в «Настройках», и всем по умолчанию предлагалась «Азбука вкуса»)
  const [azbuka, setAzbuka] = useState(!data.settings.shopStores || data.settings.shopStores.includes('azbuka'));
  const set = (x: Partial<Profile>) => setP((o) => ({ ...o, ...x }));

  const next = () => {
    const e = step === 1 ? profileErrors(p, 'body') : step === 2 ? profileErrors(p, 'targets') : null;
    if (e) return setError(e);
    setError(null);
    // 1.45: если после автоматического расчёта отмечено особое питание или возраст младше 19 — подставленные цифры убираем
    if (step === 1 && targetsBlock(p) && p.targetsFormula === 2) set({ calorieTarget: 0, proteinMin: 0, proteinMax: 0, targetsFormula: undefined });
    // Рассчитанные цели подставляем сразу при переходе на шаг «Ориентиры», а не эффектом после показа шага:
    // иначе ввод в первые миллисекунды склеивался с подстановкой («29002000») и «Дальше» не срабатывало
    else if (step === 1 && !targetsBlock(p) && !p.calorieTarget) { const s = suggestTargets(p); if (s) set(applyValues(s)); }
    if (step < STEPS.length - 1) { setStep(step + 1); window.scrollTo(0, 0); return; }
    const fp = finalizeProfile(p);
    update((d) => ({
      ...d,
      profile: fp,
      weights: d.weights.length ? d.weights : [{ id: uid(), date: todayISO(), kg: fp.currentWeight }],
      settings: { ...d.settings, shopStores: azbuka ? ['azbuka'] : [], onboarded: true, startedAt: d.settings.startedAt ?? todayISO(), targetsReview: { date: todayISO(), weight: fp.currentWeight } },
    }));
    void requestPersistence();
  };

  return (
    <div className="app" style={{ paddingBottom: 40 }}>
      <div className="stack-l">
        <div className="row between" style={{ minHeight: 48 }}>
          <span className="logo">well fed</span>
          <span className="small muted">{step + 1} из {STEPS.length}</span>
        </div>
        {step === 0 && (
          <>
            <h1>Хорошая еда без лишних забот</h1>
            <p className="muted" style={{ margin: 0 }}>Good food. Less thinking.</p>
            <p>Well Fed помогает заранее решить, что поесть и что купить из готовой еды, без дневника на каждый кусок и без строгих диет. Настройка займёт пару минут.</p>
            <div className="card small">
              <b>Твои данные остаются на этом телефоне.</b> Регистрации нет, на серверы ничего не отправляется. Важно: при очистке данных браузера, удалении приложения или потере телефона история может пропасть: время от времени сохраняй резервную копию в настройках.
            </div>
            <div className="small muted">Оформление</div>
            <div className="segmented" role="group" aria-label="Тема">
              {(['light', 'dark', 'system'] as ThemeMode[]).map((t) => (
                <button key={t} aria-pressed={data.settings.theme === t} onClick={() => update((d) => ({ ...d, settings: { ...d.settings, theme: t } }))}>{THEME_LABEL[t]}</button>
              ))}
            </div>
          </>
        )}
        {step === 1 && (<><h1>Расскажи о себе</h1><p className="muted" style={{ margin: 0 }}>Нужно, чтобы оценить расход энергии. Всё можно поменять позже.</p><BodyFields p={p} set={set} /></>)}
        {step === 2 && (<><h1>Ориентиры</h1><p className="muted" style={{ margin: 0 }}>{targetsBlock(p) ? 'Впиши цифры, которые назвал врач или диетолог.' : 'Я рассчитала их по твоим данным. Если всё устраивает, просто нажми «Дальше».'}</p><TargetFields p={p} set={set} /></>)}
        {step === 3 && (<><h1>Как ты ешь</h1><p className="muted" style={{ margin: 0 }}>Есть строго по часам не нужно, это просто помогает распределить день.</p><HabitFields p={p} set={set} />
          <div className="stack">
            <div className="small muted">Где обычно покупаешь еду?</div>
            <div className="segmented" role="group" aria-label="Где покупаешь">
              <button aria-pressed={azbuka} onClick={() => setAzbuka(true)}>Бываю в «Азбуке вкуса»</button>
              <button aria-pressed={!azbuka} onClick={() => setAzbuka(false)}>В других магазинах</button>
            </div>
            <span className="tiny muted">Готовую еду из «Азбуки вкуса» я знаю по составу и упаковкам. Если покупаешь в другом месте, буду предлагать обычную еду из любого магазина и то, что уже есть дома. Можно поменять в настройках.</span>
          </div></>)}
        {step === 4 && (<><h1>Что учесть</h1><p className="muted" style={{ margin: 0 }}>Если ничего, просто нажми «Готово».</p><RestrictionFields p={p} set={set} /></>)}
        {error && <p className="note" role="alert" style={{ margin: 0 }}>{error}</p>}
        <div className="row">
          {step > 0 && <button className="btn ghost" onClick={() => setStep(step - 1)}>Назад</button>}
          <button className="btn grow" onClick={next}>{step === STEPS.length - 1 ? 'Готово' : 'Дальше'}</button>
        </div>
      </div>
    </div>
  );
}
