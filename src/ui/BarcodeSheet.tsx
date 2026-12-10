import { useMemo, useState } from 'react';
import { useStore } from '../app/store';
import { bundledBarcodes } from '../data/barcodes';
import { isVenueProduct } from '../data/catalog';
import { checkCode, confirmMapping, resolveCode, SOURCE_LABEL, type Resolution } from '../domain/barcodes';
import { unitLabel } from '../domain/nutrition';
import { searchProducts } from '../domain/search';
import type { Product } from '../domain/types';
import { shortName } from './common';
import { ProductRow, SearchBox } from './ProductSearch';
import { Sheet } from './Sheet';

/**
 * Найти товар по штрихкоду. Пока без камеры: код вводят цифрами (это запасной путь и инструмент мейнтейнера,
 * следующим шагом будет сканер). Незнакомый код связывается с товаром только после явного выбора товара
 * и подтверждения веса упаковки. Дальше этот код находится сразу и без интернета.
 */
export function BarcodeSheet({ onClose, onAddToCart, initialCode = '' }: { onClose: () => void; onAddToCart?: (p: Product) => void; initialCode?: string }) {
  const { data, products, product, commit } = useStore();
  const [input, setInput] = useState(initialCode);
  const [code, setCode] = useState<string | null>(() => { const c = checkCode(initialCode); return c.ok ? c.code : null; });
  const [error, setError] = useState('');
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<Product | null>(null);
  const shop = useMemo(() => products.filter((p) => !isVenueProduct(p) && p.availability !== 'discontinued'), [products]);
  const res: Resolution | null = useMemo(() => (code ? resolveCode(code, data.barcodes, bundledBarcodes(product), product) : null), [code, data.barcodes, product]);
  const cc = code ? checkCode(code) : null;
  const restricted = !!cc && cc.ok && cc.restricted;
  const found = useMemo(() => (q ? searchProducts(shop, q).slice(0, 30) : []), [q, shop]);

  const lookup = () => {
    const c = checkCode(input);
    setPicking(false); setChosen(null); setQ('');
    if (!c.ok) { setError(c.error); setCode(null); return; }
    setError(''); setCode(c.code);
  };
  const save = (p: Product, toCart: boolean) => {
    if (!code) return;
    commit((d) => confirmMapping(d, code, p, new Date().toISOString()), `Запомнила: этот код — ${shortName(p)}`, `barcode:${code}:${p.id}`);
    if (toCart && onAddToCart) onAddToCart(p);
    onClose();
  };

  const match = res?.kind === 'match' ? res : null;
  const showPicker = !!code && (picking || res?.kind !== 'match') && !chosen;

  return (
    <Sheet title="Найти по штрихкоду" onClose={onClose}>
      <div className="stack">
        <form className="row" style={{ gap: 8, alignItems: 'flex-end' }} onSubmit={(e) => { e.preventDefault(); lookup(); }}>
          <label className="field grow">Цифры под штрихкодом
            <input autoComplete="off" className="input" inputMode="numeric" enterKeyHint="search" value={input} onChange={(e) => setInput(e.target.value)} placeholder="4600000000000" aria-describedby="barcode-help" />
          </label>
          <button className="btn" type="submit">Найти</button>
        </form>
        {!code && !error && <p id="barcode-help" className="small muted" style={{ margin: 0 }}>Обычно 13 цифр. Если код незнакомый, выбери товар один раз, и дальше он будет находиться сразу, даже без интернета.</p>}
        {error && <p className="note" role="alert" style={{ margin: 0 }}>{error}</p>}
        {restricted && <p className="small muted" style={{ margin: 0 }}>Это внутренний код магазина. Запомню именно этот код. Если в нём зашит вес, у другой упаковки код будет другим.</p>}

        {match && !picking && (
          <div className="card stack" data-testid="barcode-match">
            <div className="small muted">{SOURCE_LABEL[match.mapping.source]}</div>
            <b>{shortName(match.product)}</b>
            <div className="small">Упаковка {match.product.packageWeight} {unitLabel(match.product)}</div>
            <div className="row wrap" style={{ gap: 8 }}>
              {onAddToCart && <button className="btn" onClick={() => { onAddToCart(match.product); onClose(); }}>В корзину</button>}
              <button className="btn ghost" onClick={() => setPicking(true)}>Это другой товар</button>
            </div>
          </div>
        )}

        {res?.kind === 'stale' && !chosen && (
          <p className="note" style={{ margin: 0 }}>{res.reason} Выбери товар заново.</p>
        )}

        {showPicker && (
          <div className="stack">
            {res?.kind === 'unknown' && res.suggestions.length > 0 && (
              <>
                <div className="small muted">Возможно, это (не проверено):</div>
                {res.suggestions.map(({ product: p }) => <ProductRow key={p.id} p={p} onOpen={() => setChosen(p)} />)}
              </>
            )}
            {res?.kind === 'unknown' && <p className="small muted" style={{ margin: 0 }}>Код пока незнаком. Найди этот товар, и я его запомню.</p>}
            <SearchBox value={q} onChange={setQ} placeholder="Название с упаковки" />
            <div>{found.map((p) => <ProductRow key={p.id} p={p} onOpen={() => setChosen(p)} />)}</div>
            {q && !found.length && <p className="empty">Ничего не нашлось.</p>}
          </div>
        )}

        {chosen && code && (
          <div className="card stack" data-testid="barcode-confirm">
            <div className="small muted">Код {code}</div>
            <b>{shortName(chosen)}</b>
            <div>Упаковка <b>{chosen.packageWeight} {unitLabel(chosen)}</b></div>
            <p className="small muted" style={{ margin: 0 }}>Сверь вес с упаковкой. Если он другой, это другой вариант товара: выбери его.</p>
            <div className="row wrap" style={{ gap: 8 }}>
              {onAddToCart && <button className="btn" onClick={() => save(chosen, true)}>Запомнить и в корзину</button>}
              <button className={onAddToCart ? 'btn ghost' : 'btn'} onClick={() => save(chosen, false)}>Запомнить</button>
              <button className="btn ghost" onClick={() => setChosen(null)}>Назад</button>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
