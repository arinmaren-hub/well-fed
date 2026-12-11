// 1.27.0: «Всегда дома» — в «Холодильнике» под поиском и в «Настройки → Память». Один список (AppData.pantry),
// отдельно от запасов холодильника: убрать отсюда — не значит выбросить продукт.
import { useMemo, useState } from 'react';
import { useStore } from '../app/store';
import { referenceProducts } from '../data/reference';
import { addToPantry, PANTRY_LABEL, removeFromPantry, setPantryStatus } from '../domain/pantry';
import { searchProducts } from '../domain/search';
import { displayName } from '../domain/nutrition';
import type { PantryStatus, Product } from '../domain/types';
import { Icon } from './Icon';
import { SearchBox } from './ProductSearch';
import { Sheet } from './Sheet';
import { useSessionState } from './useSessionState';

const STATUSES: PantryStatus[] = ['have', 'low', 'out'];
// Коротко: «Кофе чёрный», «Йогурт питьевой Active 2% · Teos» — марку не прячем
const nameOf = (p: Product | undefined, _id: string) => {
  if (!p) return 'продукт больше не в каталоге';
  const head = displayName(p).split(/,\s+/)[0].replace(/[«»"]/g, '');
  const b = p.brand?.replace(/[«»"]/g, '');
  return b && !head.toLowerCase().includes(b.toLowerCase()) ? `${head} · ${b}` : head;
};

export function PantryList({ compact = false }: { compact?: boolean }) {
  const { data, product, commit } = useStore();
  const [adding, setAdding] = useState(false);
  const items = data.pantry ?? [];
  const inCart = new Set((data.cart ?? []).map((l) => l.productId));
  const setStatus = (id: string, s: PantryStatus) => {
    const name = nameOf(product(id), id);
    const willAdd = s !== 'have' && !inCart.has(id);
    commit((d) => setPantryStatus(d, id, s, product), s === 'have' ? `${name}: есть` : willAdd ? `${name}: ${PANTRY_LABEL[s].toLowerCase()}. Добавила в корзину` : `${name}: ${PANTRY_LABEL[s].toLowerCase()}. Уже в корзине`);
  };
  const remove = (id: string) => commit((d) => removeFromPantry(d, id), `Убрала из «Всегда дома». В холодильнике ничего не изменилось`);
  return (
    <div className="stack" style={{ gap: 8 }} data-testid="pantry-list">
      {!items.length && (
        <p className="small muted" style={{ margin: 0 }}>Пока пусто. Добавь то, что дома должно быть всегда: масло, соль, мёд, кофе. Отметишь «На исходе» или «Закончилось» — положу в корзину.</p>
      )}
      {items.some((x) => x.status === 'unknown') && (
        <p className="tiny muted" style={{ margin: 0 }}>Отметь, что сейчас есть дома: пока не отмечено, я не считаю, что продукт есть.</p>
      )}
      {items.map((it) => {
        const p = product(it.productId);
        const name = nameOf(p, it.productId);
        return (
          <div key={it.productId} className="pantry-row" data-testid="pantry-item">
            <div className="row" style={{ gap: 8, alignItems: 'center' }}>
              <span className="grow pantry-name">{name}{inCart.has(it.productId) && (it.status === 'low' || it.status === 'out') && <span className="small muted"> · в корзине</span>}</span>
              <button className="icon-btn" aria-label={`Убрать из «Всегда дома»: ${name}`} onClick={() => remove(it.productId)}><Icon name="close" /></button>
            </div>
            <div className="segmented pantry-status" role="group" aria-label={`Есть ли дома: ${name}`}>
              {STATUSES.map((s) => (
                <button key={s} aria-pressed={it.status === s} data-status={s} onClick={() => it.status !== s && setStatus(it.productId, s)}>{PANTRY_LABEL[s]}</button>
              ))}
            </div>
          </div>
        );
      })}
      <div><button className={`btn ${compact ? 'ghost small' : 'secondary small'}`} data-testid="pantry-add" onClick={() => setAdding(true)}><Icon name="plus" />Добавить</button></div>
      {adding && <PantryAddSheet onClose={() => setAdding(false)} />}
    </div>
  );
}

/** Сворачиваемый блок для «Холодильника»: виден всегда, даже пустой. */
export function PantrySection() {
  const { data } = useStore();
  const [open, setOpen] = useSessionState('fridge.pantryOpen', true);
  const items = data.pantry ?? [];
  const low = items.filter((x) => x.status === 'low' || x.status === 'out').length;
  return (
    <section className="card stack pantry" aria-label="Всегда дома" data-testid="pantry">
      <button className="pantry-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="grow"><b>Всегда дома</b>{items.length > 0 && <span className="small muted"> · {items.length}{low ? `, заканчивается ${low}` : ''}</span>}</span>
        <span className="pantry-chev" aria-hidden="true"><Icon name="chevron" /></span>
      </button>
      {open && <PantryList compact />}
    </section>
  );
}

/** Выбор продукта: каталог магазина и общий справочник вместе. */
function PantryAddSheet({ onClose }: { onClose: () => void }) {
  const { data, products, commit } = useStore();
  const [q, setQ] = useState('');
  const all = useMemo(() => [...new Map([...products.filter((p) => !p.venue), ...referenceProducts()].map((p) => [p.id, p])).values()], [products]);
  const list = useMemo(() => (q.trim() ? searchProducts(all, q) : []).slice(0, 30), [all, q]);
  const has = new Set((data.pantry ?? []).map((x) => x.productId));
  // Нажатие при открытой клавиатуре не должно теряться (клавиатура закрывается и список сдвигается)
  const keep = (e: { preventDefault: () => void }) => e.preventDefault();
  return (
    <Sheet title="Добавить во «Всегда дома»" onClose={onClose}>
      <div className="stack">
        <SearchBox value={q} onChange={setQ} placeholder="Масло, соль, мёд, кофе…" ariaLabel="Найти продукт для «Всегда дома»" />
        {!q.trim() && <p className="small muted" style={{ margin: 0 }}>Можно обычный продукт («мёд», «соль») или конкретный товар с маркой.</p>}
        {q.trim() && !list.length && <p className="small muted" style={{ margin: 0 }}>Ничего не нашлось. Попробуй короче: «масло», «рис».</p>}
        <div>
          {list.map((p) => (
            <div key={p.id} className="list-row">
              <span className="grow">{displayName(p).replace(/[«»"]/g, '')}{p.store === 'reference' && <span className="small muted"> · из общего справочника</span>}</span>
              {has.has(p.id)
                ? <span className="small muted">Добавлено</span>
                : <button className="btn ghost small" aria-label={`Добавить во «Всегда дома»: ${displayName(p)}`} onPointerDown={keep} onMouseDown={keep} onClick={() => commit((d) => addToPantry(d, p.id), `${displayName(p).replace(/[«»"]/g, '')} — во «Всегда дома»`)}>Добавить</button>}
            </div>
          ))}
        </div>
      </div>
    </Sheet>
  );
}
