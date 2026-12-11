// Картинки порций (1.25.1): в одном сравнении — один масштаб, один ракурс, один стиль.
// Нарисованы в коде (SVG): работают без сети, не весят как фотографии и одинаково выглядят в светлой и тёмной теме.
// Хлеб: тонкий / обычный / толстый ломтик. Сыр от куска: ломтики разной толщины. Масло: тонкий / обычный / щедрый слой.
// Мёд и соусы: чайная и столовая ложка, без горки и с горкой. Орехи: несколько, половина горсти, горсть.
// Фрукты: маленький / средний / крупный.
import type { Product } from '../domain/types';

export type ArtKind = 'bread' | 'cheese' | 'butter' | 'spoon' | 'nuts' | 'fruit';

const C = {
  crust: '#B9793F', crumb: '#F1DDB4', crumbDark: '#E2C48E',
  cheese: '#F4C542', cheeseSide: '#D9A81F', hole: '#E3AE24',
  butter: '#F7E38A', butterSide: '#E9CB57',
  spoon: '#A7B1AC', spoonDark: '#7E8984', honey: '#E3A42B', honeyLight: '#F2C25B',
  nut: '#B07A45', nutDark: '#8A5A2E', hand: '#E9D2BF',
  fruit: '#E8893A', fruitDark: '#C96F26', leaf: '#5E8C4A',
};

/** Ломтик хлеба в одном ракурсе; depth — толщина в пикселях (одинаковый масштаб для всех вариантов). */
function Slice({ depth, butter = 0 }: { depth: number; butter?: number }) {
  const face = 'M14 40 L14 20 C14 9 22 5 30 5 C36 5 38 8 40 9 C42 8 44 5 50 5 C58 5 62 11 60 20 L60 40 Z';
  return (
    <g>
      {/* толщина: смещённая задняя грань и боковина */}
      <path d={face} transform={`translate(${depth} ${-depth * 0.5})`} fill={C.crust} />
      <path d={`M60 40 L${60 + depth} ${40 - depth * 0.5} L${60 + depth} ${20 - depth * 0.5} L60 20 Z`} fill={C.crust} opacity={0.85} />
      <path d={face} fill={C.crumb} stroke={C.crust} strokeWidth={2.4} />
      <circle cx={28} cy={22} r={1.2} fill={C.crumbDark} /><circle cx={42} cy={28} r={1.4} fill={C.crumbDark} /><circle cx={34} cy={33} r={1} fill={C.crumbDark} />
      {butter > 0 && (
        <g>
          <path d={`M18 ${22} C24 ${17 - butter} 50 ${17 - butter} 56 ${22} L56 ${22 + butter * 0.6} C48 ${19} 26 ${19} 18 ${22 + butter * 0.6} Z`} fill={C.butter} stroke={C.butterSide} strokeWidth={1} />
          <path d="M20 26 C30 23 44 23 54 26" fill="none" stroke={C.butter} strokeWidth={butter * 1.6} strokeLinecap="round" opacity={0.95} />
        </g>
      )}
    </g>
  );
}

function CheeseSlice({ depth }: { depth: number }) {
  return (
    <g>
      <path d={`M12 38 L58 38 L58 16 L12 16 Z`} transform={`translate(${depth} ${-depth * 0.6})`} fill={C.cheeseSide} />
      <path d={`M58 38 L${58 + depth} ${38 - depth * 0.6} L${58 + depth} ${16 - depth * 0.6} L58 16 Z`} fill={C.cheeseSide} />
      <path d="M12 38 L58 38 L58 16 L12 16 Z" fill={C.cheese} stroke={C.cheeseSide} strokeWidth={1.6} />
      <circle cx={24} cy={25} r={3} fill={C.hole} /><circle cx={41} cy={31} r={2.2} fill={C.hole} /><circle cx={49} cy={22} r={1.6} fill={C.hole} />
    </g>
  );
}

function Spoon({ big, heaped }: { big: boolean; heaped: boolean }) {
  const k = big ? 1.35 : 0.95;
  const cx = 26, cy = 28, rx = 12 * k, ry = 8 * k;
  return (
    <g>
      <rect x={cx + rx - 2} y={cy - 2} width={big ? 30 : 24} height={4} rx={2} fill={C.spoon} />
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={C.spoon} stroke={C.spoonDark} strokeWidth={1.2} />
      <ellipse cx={cx} cy={cy} rx={rx - 2.5} ry={ry - 2.2} fill={C.honey} />
      {heaped && <path d={`M${cx - rx + 3} ${cy} C${cx - rx + 4} ${cy - ry - 6} ${cx + rx - 4} ${cy - ry - 6} ${cx + rx - 3} ${cy} Z`} fill={C.honey} />}
      <ellipse cx={cx - 3} cy={cy - (heaped ? ry : 1)} rx={3} ry={1.4} fill={C.honeyLight} />
    </g>
  );
}

const NUT_POS: [number, number][] = [[30, 30], [38, 28], [34, 34], [26, 34], [42, 33], [30, 24], [38, 22], [22, 28], [46, 27], [34, 18], [26, 20], [44, 20], [18, 34], [50, 32]];
function Nuts({ n, hand }: { n: number; hand: boolean }) {
  return (
    <g>
      {hand && <path d="M8 34 C8 44 62 46 64 34 C64 30 60 29 56 31 C46 36 26 36 14 31 C10 29 8 30 8 34 Z" fill={C.hand} />}
      {NUT_POS.slice(0, n).map(([x, y], i) => <ellipse key={i} cx={x} cy={y} rx={4.2} ry={3} transform={`rotate(${(i * 37) % 80 - 40} ${x} ${y})`} fill={i % 3 ? C.nut : C.nutDark} />)}
    </g>
  );
}

function Fruit({ scale }: { scale: number }) {
  const r = 13 * scale;
  return (
    <g>
      <circle cx={36} cy={44 - r} r={r} fill={C.fruit} />
      <path d={`M${36 - r * 0.5} ${44 - r * 1.5} A ${r} ${r} 0 0 1 ${36 + r * 0.6} ${44 - r * 1.4}`} fill="none" stroke={C.fruitDark} strokeWidth={1.2} opacity={0.5} />
      <path d={`M36 ${44 - 2 * r} q 6 -6 10 -2 q -5 3 -10 2 Z`} fill={C.leaf} />
    </g>
  );
}

/** Картинка одной порции. level: 0 — меньше, 1 — обычная, 2 — больше (для ложек: 0 ч. л., 1 ч. л. с горкой, 2 ст. л., 3 ст. л. с горкой). */
export function PortionArt({ kind, level }: { kind: ArtKind; level: number }) {
  let body;
  switch (kind) {
    case 'bread': body = <Slice depth={[2, 4.5, 8][level] ?? 4.5} />; break;
    case 'butter': body = <Slice depth={4} butter={[1.2, 2.4, 4.2][level] ?? 2.4} />; break;
    case 'cheese': body = <CheeseSlice depth={[1.5, 3.5, 7][level] ?? 3.5} />; break;
    case 'spoon': body = <Spoon big={level >= 2} heaped={level % 2 === 1} />; break;
    case 'nuts': body = <Nuts n={[4, 8, 14][level] ?? 8} hand={level > 0} />; break;
    case 'fruit': body = <Fruit scale={[0.8, 1, 1.22][level] ?? 1} />; break;
  }
  return <svg className="portion-art" viewBox="0 0 72 48" width={72} height={48} aria-hidden="true" focusable="false">{body}</svg>;
}

/** Какая картинка подходит мере: по коду меры и виду продукта. null — картинка не нужна. */
export function artFor(p: Product, optId: string): { kind: ArtKind; level: number } | null {
  const bread = p.role === 'bread' || /хлеб|батон|багет/i.test(p.name);
  const cheese = /сыр/i.test(p.name) && !/сырник|сырок/i.test(p.name);
  const sliceLevel: Record<string, number> = { slice_thin: 0, slice: 1, slice_thick: 2 };
  if (optId in sliceLevel && bread) return { kind: 'bread', level: sliceLevel[optId] };
  if (optId in sliceLevel && cheese) return { kind: 'cheese', level: sliceLevel[optId] };
  const layer: Record<string, number> = { layer_thin: 0, layer: 1, layer_generous: 2 };
  if (optId in layer) return { kind: 'butter', level: layer[optId] };
  const spoon: Record<string, number> = { tsp: 0, tsp_heaped: 1, tbsp: 2, tbsp_heaped: 3 };
  if (optId in spoon) return { kind: 'spoon', level: spoon[optId] };
  const nuts: Record<string, number> = { few: 0, half_handful: 1, handful: 2 };
  if (optId in nuts && (p.role === 'snack' || /орех|миндал|кешью|фундук|фисташ|арахис|пекан|макадам/i.test(p.name))) return { kind: 'nuts', level: nuts[optId] };
  const fruit: Record<string, number> = { piece_small: 0, piece: 1, piece_large: 2 };
  if (optId in fruit && (p.role === 'fruit' || p.role === 'veg')) return { kind: 'fruit', level: fruit[optId] };
  return null;
}

export interface VisualOpt { id: string; label: string; grams: number }

/** Выбор порции картинками: только там, где размер заметно меняет оценку. */
export function VisualChoice({ p, opts, value, onPick, unit = 'г' }: { p: Product; opts: VisualOpt[]; value: string; onPick: (id: string) => void; unit?: string }) {
  const arts = opts.map((o) => ({ o, art: artFor(p, o.id) }));
  if (arts.length < 2 || arts.some((x) => !x.art)) return null;
  return (
    <div className={`portion-visual${arts.length === 4 ? ' n4' : ''}`} role="radiogroup" aria-label="Размер порции" data-testid="portion-visual">
      {arts.map(({ o, art }) => (
        <button key={o.id} role="radio" aria-checked={o.id === value} aria-label={`${o.label}, около ${Math.round(o.grams)} ${unit}`} onClick={() => onPick(o.id)}>
          <PortionArt kind={art!.kind} level={art!.level} />
          <span className="pv-label">{o.label}</span>
          <span className="pv-grams">≈ {Math.round(o.grams)} {unit}</span>
        </button>
      ))}
    </div>
  );
}
