// 1.27.0: «Настройки → Память» — что приложение запомнило о твоих продуктах. Всё можно забыть по одному.
import { useStore } from '../app/store';
import { displayName } from '../domain/nutrition';
import { amountOpts } from '../domain/quickResolve';
import { householdLabel } from '../domain/householdUnits';
import { PantryList } from './Pantry';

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
  return (
    <details className="card" data-testid="memory"><summary>Память</summary>
      <div className="stack" style={{ marginTop: 10 }}>
        <h3 style={{ margin: 0 }}>Всегда дома</h3>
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
