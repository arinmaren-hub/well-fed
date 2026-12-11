// 1.27.0: «Настройки → Память» — что приложение запомнило о твоих продуктах. Всё можно забыть по одному.
import { useStore } from '../app/store';
import { displayName } from '../domain/nutrition';
import { amountOpts } from '../domain/quickResolve';
import { householdLabel } from '../domain/householdUnits';
import { PantryList } from './Pantry';
import { deleteDish, renameDish } from '../domain/dishes';
import { useState } from 'react';
import { ASSEMBLIES } from '../recommend/assembly';

export function MemorySettings() {
  const { data, product, commit } = useStore();
  const name = (id: string) => { const p = product(id); return p ? displayName(p).replace(/[«»"]/g, '') : 'продукт удалён'; };
  const words = Object.entries(data.quickMap ?? {});
  const portions = Object.entries(data.portionPrefs ?? {});
  const packs = Object.entries(data.packCounts ?? {});
  const forget = <K extends 'quickMap' | 'portionPrefs' | 'packCounts'>(field: K, key: string, text: string) =>
    commit((d) => { const m = { ...(d[field] ?? {}) } as Record<string, unknown>; delete m[key]; return { ...d, [field]: m }; }, text);
  const portionText = (id: string, v: { optId: string; count: number }) => {
    const p = product(id);
    const o = p ? amountOpts(p, { data }).find((x) => x.id === v.optId) : undefined;
    return o ? householdLabel(o, v.count) : '';
  };
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const dishes = data.dishes ?? [];
  const tastes = Object.entries(data.tastePairs ?? {});
  const short = (id: string) => name(id).split(',')[0];
  return (
    <details className="card" data-testid="memory"><summary>Память</summary>
      <div className="stack" style={{ marginTop: 10 }}>
        <h3 style={{ margin: 0 }}>Твои блюда</h3>
        {!dishes.length && <p className="small muted" style={{ margin: 0 }}>Пока нет. В «Что съедено?» можно дать название сочетанию: «Мой бутерброд» — и дальше писать только его.</p>}
        {dishes.length > 0 && <p className="tiny muted" style={{ margin: 0 }}>Чтобы поменять состав, напиши название в «Что съедено?», поправь и отметь «Сохранить изменения». Прошлые записи не меняются.</p>}
        {dishes.map((x) => (
          <div key={x.id} className="list-row" data-testid="memory-dish">
            {renaming?.id === x.id ? (
              <>
                <input className="input grow" aria-label="Новое название" value={renaming.name} maxLength={60} onChange={(e) => setRenaming({ id: x.id, name: e.target.value })} />
                <button className="btn ghost small" disabled={!renaming.name.trim()} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={() => { commit((d) => renameDish(d, x.id, renaming.name), 'Переименовала'); setRenaming(null); }}>Готово</button>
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

        {tastes.length > 0 && <h3 style={{ margin: '8px 0 0' }}>Твои вкусы</h3>}
        {tastes.map(([k, v]) => {
          const [tid, aid] = k.split('|');
          const t = ASSEMBLIES.find((x) => x.id === tid);
          const a = t?.adds.find((x) => x.id === aid);
          return (
            <div key={k} className="list-row" data-testid="memory-taste"><span className="grow">{t?.name ?? tid}: {a?.label ?? aid}<br /><span className="small muted">выбрано {v.n} {v.n % 10 === 1 && v.n % 100 !== 11 ? 'раз' : v.n % 10 >= 2 && v.n % 10 <= 4 && (v.n % 100 < 10 || v.n % 100 >= 20) ? 'раза' : 'раз'}</span></span>
              <button className="btn ghost small" onClick={() => commit((d) => { const m = { ...(d.tastePairs ?? {}) }; delete m[k]; return { ...d, tastePairs: m }; }, 'Забыла')}>Забыть</button></div>
          );
        })}

        <h3 style={{ margin: '8px 0 0' }}>Всегда дома</h3>
        <p className="tiny muted" style={{ margin: 0 }}>Тот же список, что в «Холодильнике». Убрать отсюда — не значит убрать продукт из холодильника.</p>
        <PantryList />

        <h3 style={{ margin: '8px 0 0' }}>Как ты называешь продукты</h3>
        {!words.length && <p className="small muted" style={{ margin: 0 }}>Пока ничего. Когда в «Что съедено?» выберешь, какой именно хлеб или сыр, я запомню.</p>}
        {words.map(([w, id]) => (
          <div key={w} className="list-row"><span className="grow">«{w}» → {name(id)}</span>
            <button className="btn ghost small" onClick={() => forget('quickMap', w, `Забыла: «${w}»`)}>Забыть</button></div>
        ))}

        <h3 style={{ margin: '8px 0 0' }}>Привычные порции</h3>
        {!portions.length && <p className="small muted" style={{ margin: 0 }}>Пока ничего.</p>}
        {portions.map(([id, v]) => (
          <div key={id} className="list-row"><span className="grow">{name(id)}<br /><span className="small muted">{portionText(id, v)}</span></span>
            <button className="btn ghost small" onClick={() => forget('portionPrefs', id, 'Порцию забыла')}>Забыть</button></div>
        ))}

        {packs.length > 0 && <h3 style={{ margin: '8px 0 0' }}>Ломтиков в упаковке</h3>}
        {packs.map(([id, n]) => (
          <div key={id} className="list-row"><span className="grow">{name(id)}<br /><span className="small muted">{n} в упаковке</span></span>
            <button className="btn ghost small" onClick={() => forget('packCounts', id, 'Забыла, сколько ломтиков')}>Забыть</button></div>
        ))}
      </div>
    </details>
  );
}
