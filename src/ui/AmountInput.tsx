import { useState } from 'react';
import { eatPieceOf, pieceCountLabel, pieceOf, piecesIn, unitLabel } from '../domain/nutrition';
import type { Product } from '../domain/types';

/**
 * Ввод количества. Для фруктов, овощей и штучных блюд — штуками (или горстями),
 * граммы — по желанию. Источник правды — граммы (строкой, как в обычном поле).
 */
export function AmountInput({ p, grams, setGrams, label = 'Сколько', refPieces = false }: { p?: Product | null; grams: string; setGrams: (g: string) => void; label?: string; /** 1.48.3: штуки и у продуктов справочника (яйцо) — в правке записи */ refPieces?: boolean }) {
  const piece = p ? (refPieces ? eatPieceOf(p) : pieceOf(p)) : null;
  // Вес, который не ложится в целые или половинные штуки (взвешивали), показываем граммами, чтобы не округлить
  const [mode, setMode] = useState<'pieces' | 'grams'>(piece && (!(Number(grams) > 0) || piecesIn(Number(grams), piece) != null) ? 'pieces' : 'grams');
  if (!piece || mode === 'grams') {
    return (
      <div className="stack" style={{ gap: 6 }}>
        <label className="field">{label}, {p ? unitLabel(p) : 'г'}
          <input autoComplete="off" className="input" inputMode="numeric" value={grams} onChange={(e) => setGrams(e.target.value.replace(/\D/g, ''))} />
        </label>
        {piece && <button className="link-btn small" style={{ alignSelf: 'flex-start' }} onClick={() => setMode('pieces')}>Ввести {piece.unit === 'горсть' ? 'горстями' : 'в штуках'}</button>}
      </div>
    );
  }
  const n = Math.max(0.5, Math.round(((Number(grams) || piece.grams) / piece.grams) * 2) / 2);
  const setN = (x: number) => setGrams(String(Math.round(Math.max(0.5, x) * piece.grams)));
  return (
    <div className="stack" style={{ gap: 6 }}>
      <span className="small muted">{label}</span>
      <div className="row" style={{ gap: 12, alignItems: 'center' }}>
        <div className="qty" aria-label="Количество">
          <button aria-label="Меньше" onClick={() => setN(n - (n <= 1 ? 0.5 : 1))}>−</button>
          <span>{pieceCountLabel(n, piece)}</span>
          <button aria-label="Больше" onClick={() => setN(n + 1)}>+</button>
        </div>
        <span className="small muted">≈ {Math.round(n * piece.grams)} г</span>
      </div>
      <button className="link-btn small" style={{ alignSelf: 'flex-start' }} onClick={() => setMode('grams')}>Знаю точный вес в граммах</button>
      <span className="tiny muted">Вес одной {piece.unit === 'горсть' ? 'горсти' : 'штуки'}: примерно {piece.grams} г, без взвешивания.</span>
    </div>
  );
}
