// «Настройки → Память» (1.27.0, разделы по спецификации с 1.33.0): что приложение запомнило. Каждое можно поправить
// или забыть, по одному или разделом целиком. Прошлые записи дневника при этом не меняются. Подтверждённое человеком
// (блюда, запасы, ломтики в упаковке) отделено от выученного само (слова, порции, вкусы).
import { useMemo, useRef, useState } from 'react';
import { useStore } from '../app/store';
import { displayName } from '../domain/nutrition';
import { amountOpts, candidates } from '../domain/quickResolve';
import { householdLabel } from '../domain/householdUnits';
import { referenceProducts } from '../data/reference';
import { PantryList } from './Pantry';
import { deleteDish, renameDish } from '../domain/dishes';
import { ASSEMBLIES } from '../recommend/assembly';
import type { AppData } from '../domain/types';
import { comboHabits, comboOffKey, entryKey, habits, singleOffKey, HABIT_WINDOW_DAYS } from '../recommend/habits';
import { todayISO } from '../domain/dates';
import { MEAL_LABEL } from '../domain/targets';

type MapField = 'quickMap' | 'portionPrefs' | 'packCounts' | 'tastePairs';
const keep = (e: { preventDefault: () => void }) => e.preventDefault();
const dayWord = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? 'день' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'дня' : 'дней');
const times = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? 'раз' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'раза' : 'раз');

export function MemorySettings() {
  const { data, product, products, commit } = useStore();
  const name = (id: string) => { const p = product(id); return p ? displayName(p).replace(/[«»"]/g, '') : 'продукт удалён'; };
  const short = (id: string) => name(id).split(',')[0];
  const words = Object.entries(data.quickMap ?? {});
  const portions = Object.entries(data.portionPrefs ?? {});
  const packs = Object.entries(data.packCounts ?? {});
  const tastes = Object.entries(data.tastePairs ?? {});
  const dishes = data.dishes ?? [];
  const learning = data.settings.memoryLearning !== false;
  const allKeys = useRef<string[]>([]);
  // 1.36.0: привычки складываются из дневника (не меньше 3 разных дней за 30), их можно только забыть
  const habitRows = useMemo(() => {
    const today = todayISO();
    const allCombos = comboHabits(data.diary, today, undefined, undefined, undefined, data.habitsOff);
    const allSingles = habits(data.diary, today, undefined, undefined, undefined, data.habitsOff);
    allKeys.current = [...allCombos.map((c) => comboOffKey(c.keys)), ...allSingles.map((h) => singleOffKey(h.key))];
    const combos = allCombos.slice(0, 5);
    const inCombo = new Set(combos.flatMap((c) => c.keys));
    const label = (k: string, es: { productId: string | null; name: string }[]) => {
      const e = es.find((x) => entryKey(x) === k);
      return (e?.productId && product(e.productId) ? short(e.productId) : (e?.name ?? k.replace(/^name:/, '')).split(',')[0]).trim();
    };
    return [
      ...combos.map((c) => ({ off: comboOffKey(c.keys), text: c.keys.map((k) => label(k, c.entries)).join(' + '), meta: `${MEAL_LABEL[c.meal].toLowerCase()} · ${c.days} ${dayWord(c.days)} из ${HABIT_WINDOW_DAYS}` })),
      ...allSingles.filter((h) => !inCombo.has(h.key)).slice(0, 8)
        .map((h) => ({ off: singleOffKey(h.key), text: label(h.key, [h.last]), meta: `${h.days} ${dayWord(h.days)} из ${HABIT_WINDOW_DAYS}` })),
    ];
  }, [data.diary, data.habitsOff, product]); // eslint-disable-line react-hooks/exhaustive-deps
  const forgetHabits = (keys: string[], text: string) => {
    const today = todayISO();
    commit((d) => ({ ...d, habitsOff: { ...(d.habitsOff ?? {}), ...Object.fromEntries(keys.map((k) => [k, today])) } }), text);
  };
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [wordEdit, setWordEdit] = useState<string | null>(null);
  const ctx = useMemo(() => ({ products, reference: referenceProducts(), data }), [products, data]);

  const forget = (field: MapField, key: string, text: string) =>
    commit((d) => { const m = { ...(d[field] ?? {}) } as Record<string, unknown>; delete m[key]; return { ...d, [field]: m }; }, text);
  const forgetAll = (field: MapField, text: string) => commit((d) => ({ ...d, [field]: {} }), text);
  const setIn = <K extends MapField>(field: K, key: string, v: NonNullable<AppData[K]>[string]) =>
    commit((d) => ({ ...d, [field]: { ...(d[field] ?? {}), [key]: v } }), 'Поправила');
  const portionText = (id: string, v: { optId: string; count: number }) => {
    const p = product(id);
    const o = p ? amountOpts(p, { data }).find((x) => x.id === v.optId) : undefined;
    return o ? householdLabel(o, v.count) : '';
  };
  const all = (field: MapField, n: number, text: string) => n > 1 && (
    <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => forgetAll(field, text)}>Забыть всё в этом разделе</button>
  );

  return (
    <details className="card" data-testid="memory"><summary>Память</summary>
      <div className="stack" style={{ marginTop: 10 }}>
        <label className="row small" style={{ gap: 8, alignItems: 'flex-start' }}>
          <input type="checkbox" checked={learning} data-testid="memory-learning" onChange={(e) => { const on = e.target.checked; commit((d) => ({ ...d, settings: { ...d.settings, memoryLearning: on } }), on ? 'Снова запоминаю' : 'Больше не запоминаю сама. Запомненное осталось'); }} />
          <span>Запоминать из «Что съедено?» слова, порции и вкусы<br /><span className="tiny muted">Если выключить, запомненное останется, а свои блюда и запасы можно сохранять как раньше.</span></span>
        </label>
        <p className="tiny muted" style={{ margin: 0 }}>Правка и «Забыть» здесь не меняют прошлые записи дневника.</p>

        <h3 style={{ margin: '8px 0 0' }}>Твои блюда</h3>
        {!dishes.length && <p className="small muted" style={{ margin: 0 }}>Пока нет. В «Что съедено?» можно дать название сочетанию: «Мой бутерброд» — и дальше писать только его.</p>}
        {dishes.length > 0 && <p className="tiny muted" style={{ margin: 0 }}>Чтобы поменять состав, напиши название в «Что съедено?», поправь и отметь «Сохранить изменения».</p>}
        {dishes.map((x) => (
          <div key={x.id} className="list-row" data-testid="memory-dish">
            {renaming?.id === x.id ? (
              <>
                <input className="input grow" aria-label="Новое название" value={renaming.name} maxLength={60} onChange={(e) => setRenaming({ id: x.id, name: e.target.value })} />
                <button className="btn ghost small" disabled={!renaming.name.trim()} onPointerDown={keep} onMouseDown={keep} onClick={() => { commit((d) => renameDish(d, x.id, renaming.name), 'Переименовала'); setRenaming(null); }}>Готово</button>
              </>
            ) : (
              <div className="grow stack" style={{ gap: 6 }}>
                <span>{x.name}<br /><span className="small muted">{x.items.map((i) => short(i.productId)).join(', ')}</span></span>
                <div className="row" style={{ gap: 8 }}>
                  <button className="btn ghost small" onClick={() => setRenaming({ id: x.id, name: x.name })}>Название</button>
                  <button className="btn ghost small" onClick={() => commit((d) => deleteDish(d, x.id), `Удалила «${x.name}»`)}>Удалить</button>
                </div>
              </div>
            )}
          </div>
        ))}

        <h3 style={{ margin: '8px 0 0' }}>Твои привычки</h3>
        <p className="tiny muted" style={{ margin: 0 }}>Что записывалось не меньше 3 разных дней за последние 30. Отсюда «Как обычно» в заведениях и небольшой плюс привычным сочетаниям в подборе. Привычки складываются из дневника, поэтому их можно только забыть: записи останутся, а привычка начнёт считаться заново с завтрашних записей.</p>
        {!habitRows.length && <p className="small muted" style={{ margin: 0 }}>Пока нет.</p>}
        {habitRows.map((h) => (
          <div key={h.off} className="list-row" data-testid="memory-habit"><span className="grow">{h.text}<br /><span className="small muted">{h.meta}</span></span>
            <button className="btn ghost small" aria-label={`Забыть привычку: ${h.text}`} onClick={() => forgetHabits([h.off], 'Привычку забыла')}>Забыть</button></div>
        ))}
        {habitRows.length > 1 && <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => forgetHabits(allKeys.current, 'Привычки забыла')}>Забыть всё в этом разделе</button>}

        <h3 style={{ margin: '8px 0 0' }}>Твои вкусы</h3>
        <p className="tiny muted" style={{ margin: 0 }}>Что выбиралось по желанию к блюдам из «Собрать самому». Это порядок подсказок, заранее ничего не добавляется. Любимое и «Не предлагать» — ниже, в «Вкусах».</p>
        {!tastes.length && <p className="small muted" style={{ margin: 0 }}>Пока ничего.</p>}
        {tastes.map(([k, v]) => {
          const [tid, aid] = k.split('|');
          const t = ASSEMBLIES.find((x) => x.id === tid);
          const a = t?.adds.find((x) => x.id === aid);
          return (
            <div key={k} className="list-row" data-testid="memory-taste"><span className="grow">{t?.name ?? tid}: {a?.label ?? aid}<br /><span className="small muted">выбрано {v.n} {times(v.n)}</span></span>
              <button className="btn ghost small" onClick={() => forget('tastePairs', k, 'Забыла')}>Забыть</button></div>
          );
        })}
        {all('tastePairs', tastes.length, 'Вкусы забыла')}

        <h3 style={{ margin: '8px 0 0' }}>Твои порции</h3>
        <p className="tiny muted" style={{ margin: 0 }}>Подставляются по умолчанию. Привычная порция — не повод предлагать продукт чаще.</p>
        {!portions.length && <p className="small muted" style={{ margin: 0 }}>Пока ничего.</p>}
        {portions.map(([id, v]) => {
          const pieceLike = v.optId !== 'g' && v.optId !== 'ml';
          const step = pieceLike ? 0.5 : 10;
          return (
            <div key={id} className="list-row" data-testid="memory-portion"><span className="grow">{name(id)}<br /><span className="small muted">{portionText(id, v)}</span></span>
              <button className="icon-btn" aria-label={`Меньше: ${short(id)}`} disabled={v.count - step <= 0} onClick={() => setIn('portionPrefs', id, { ...v, count: Math.round((v.count - step) * 10) / 10 })}>−</button>
              <button className="icon-btn" aria-label={`Больше: ${short(id)}`} onClick={() => setIn('portionPrefs', id, { ...v, count: Math.round((v.count + step) * 10) / 10 })}>+</button>
              <button className="btn ghost small" onClick={() => forget('portionPrefs', id, 'Порцию забыла')}>Забыть</button></div>
          );
        })}
        {all('portionPrefs', portions.length, 'Порции забыла')}

        <h3 style={{ margin: '8px 0 0' }}>Твой словарь</h3>
        <p className="tiny muted" style={{ margin: 0 }}>Как ты называешь продукты в «Что съедено?». Если напишешь иначе, новое слово заменит старое.</p>
        {!words.length && <p className="small muted" style={{ margin: 0 }}>Пока ничего. Когда в «Что съедено?» выберешь, какой именно хлеб или сыр, я запомню.</p>}
        {words.map(([w, id]) => (
          <div key={w} className="stack" style={{ gap: 6 }} data-testid="memory-word">
            <div className="list-row"><span className="grow">«{w}» → {name(id)}</span>
              <button className="btn ghost small" aria-expanded={wordEdit === w} onClick={() => setWordEdit(wordEdit === w ? null : w)}>Изменить</button>
              <button className="btn ghost small" onClick={() => forget('quickMap', w, `Забыла: «${w}»`)}>Забыть</button></div>
            {wordEdit === w && (
              <div className="chips wrap" role="group" aria-label={`Что значит «${w}»`}>
                {[id, ...candidates(w, ctx).map((p) => p.id).filter((x) => x !== id)].slice(0, 5).map((pid) => (
                  <button key={pid} className="chip" aria-pressed={pid === id} onClick={() => { setIn('quickMap', w, pid); setWordEdit(null); }}>{short(pid)}</button>
                ))}
              </div>
            )}
          </div>
        ))}
        {all('quickMap', words.length, 'Словарь забыла')}

        <h3 style={{ margin: '8px 0 0' }}>Знания о продуктах</h3>
        <p className="tiny muted" style={{ margin: 0 }}>Сколько ломтиков в упаковке — подтверждено при вводе. Штрихкоды — ниже, в «Штрихкодах».</p>
        {!packs.length && <p className="small muted" style={{ margin: 0 }}>Пока ничего.</p>}
        {packs.map(([id, n]) => (
          <div key={id} className="list-row" data-testid="memory-pack"><span className="grow">{name(id)}<br /><span className="small muted">{n} в упаковке</span></span>
            <button className="icon-btn" aria-label={`Меньше ломтиков: ${short(id)}`} disabled={n <= 1} onClick={() => setIn('packCounts', id, n - 1)}>−</button>
            <button className="icon-btn" aria-label={`Больше ломтиков: ${short(id)}`} onClick={() => setIn('packCounts', id, n + 1)}>+</button>
            <button className="btn ghost small" onClick={() => forget('packCounts', id, 'Забыла, сколько ломтиков')}>Забыть</button></div>
        ))}

        <h3 style={{ margin: '8px 0 0' }}>Постоянные запасы</h3>
        <p className="tiny muted" style={{ margin: 0 }}>Тот же список «Всегда дома», что в «Холодильнике». Убрать отсюда — не значит убрать продукт из холодильника.</p>
        <PantryList />
      </div>
    </details>
  );
}
