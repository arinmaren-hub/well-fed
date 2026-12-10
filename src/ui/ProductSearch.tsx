import { useMemo, useState, type ReactNode } from 'react';
import { useStore } from '../app/store';
import { packageNutrients, unitLabel } from '../domain/nutrition';
import { searchProducts } from '../domain/search';
import type { Product } from '../domain/types';
import { ReliabilityBadge, shortName, Thumb } from './common';
import { Icon } from './Icon';
import { ProductSheet } from './ProductSheet';
import { Sheet } from './Sheet';

export function ProductRow({ p, onOpen, right }: { p: Product; onOpen: () => void; right?: ReactNode }) {
  const n = packageNutrients(p);
  return (
    <div className="product">
      <Thumb p={p} />
      <button className="grow" style={{ background: 'none', border: 0, textAlign: 'left', padding: 0, cursor: 'pointer', color: 'inherit' }} onClick={onOpen}>
        <div className="name">{shortName(p)}</div>
        <div className="meta">{p.store === 'reference'
          // Справочник: упаковки нет — показываем одну штуку или 100 г
          ? (p.piece ? `1 ${p.piece.unit} ≈ ${p.piece.grams} г · ${Math.round(n.kcal)} ккал` : `100 ${unitLabel(p)} · ${Math.round(p.per100.kcal ?? 0)} ккал · ${p.per100.protein == null ? 'белок неизвестен' : `${Math.round(p.per100.protein)} г белка`}`)
          : `${p.packageWeight} ${unitLabel(p)} · ${Math.round(n.kcal)} ккал · ${Math.round(n.protein)} г белка`}</div>
        <div style={{ marginTop: 6 }}><ReliabilityBadge r={p.reliability} /></div>
      </button>
      {right}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder = 'Поиск по названию' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="search">
      <Icon name="search" />
      <input autoComplete="off" className="input" type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} enterKeyHint="search" />
    </div>
  );
}

/** Лист «найти продукт и отметить съеденным». */
export function ProductSearchSheet({ title, onClose, extra, mode }: { title: string; onClose: () => void; extra?: ReactNode; mode?: 'buy' | 'eat' }) {
  const { products, data } = useStore();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Product | null>(null);
  const list = useMemo(() => {
    const base = q ? searchProducts(products, q) : [
      ...data.prefs.favorites.map((id) => products.find((p) => p.id === id)).filter(Boolean) as Product[],
      ...[...new Set([...data.diary].reverse().map((e) => e.productId).filter(Boolean) as string[])].map((id) => products.find((p) => p.id === id)).filter(Boolean) as Product[],
    ];
    return [...new Map(base.map((p) => [p.id, p])).values()].slice(0, 30);
  }, [q, products, data.prefs.favorites, data.diary]);
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="stack">
        <div className="sheet-sticky"><SearchBox value={q} onChange={setQ} /></div>
        {/* Пока идёт поиск, прочие кнопки скрыты: больше места для результатов над клавиатурой */}
        {!q && extra}
        {!q && list.length > 0 && <div className="small muted">Любимое и недавние</div>}
        <div>{list.map((p) => <ProductRow key={p.id} p={p} onOpen={() => setOpen(p)} />)}</div>
        {q && !list.length && <p className="empty">Ничего не нашлось. Продукт можно добавить в разделе «Магазин».</p>}
      </div>
      {open && <ProductSheet p={open} mode={mode} onClose={() => setOpen(null)} />}
    </Sheet>
  );
}
