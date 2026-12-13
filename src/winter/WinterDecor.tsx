// Зимнее оформление «Сегодня» (пакет Арины «winter guests», 13.12): еловая ветка и один «гость».
// Картинки — готовые WebP из src/winter/art, не перерисовываются. Слой не зависит от карточки рекомендации:
// он лежит поверх <main className="app">, позиции считаются по настоящей раскладке.
// Правило: ничего не ложится на текст, кнопки, цифры, кнопку «+» и нижнее меню. Ветка ищет самое большое
// свободное место в правом верхнем углу; гость, которому места нет, на этом экране просто не показывается
// (без перевыбора и без сдвига раскладки).
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import branchUrl from './art/fir-branch.webp';
import bullfinchUrl from './art/bullfinch.webp';
import snowmanUrl from './art/snowman.webp';
import squirrelUrl from './art/squirrel.webp';
import { MASKS } from './masks';
import type { WinterGuest } from './winterGuest';

const URLS = { 'fir-branch': branchUrl, bullfinch: bullfinchUrl, snowman: snowmanUrl, squirrel: squirrelUrl } as const;
type Art = keyof typeof URLS;
type Box = { x: number; y: number; w: number; h: number };
type Placed = { art: Art; box: Box };

const PAD = 3; // зазор до текста и кнопок, px

/** Таблица сумм занятых пикселей (текст, значки, кнопки) — быстрый ответ «свободен ли прямоугольник». */
class Occupancy {
  private sat: Int32Array;
  constructor(readonly W: number, readonly H: number, rects: Box[]) {
    const g = new Uint8Array(W * H);
    for (const r of rects) {
      const x0 = Math.max(0, Math.floor(r.x - PAD)), x1 = Math.min(W, Math.ceil(r.x + r.w + PAD));
      const y0 = Math.max(0, Math.floor(r.y - PAD)), y1 = Math.min(H, Math.ceil(r.y + r.h + PAD));
      for (let y = y0; y < y1; y++) g.fill(1, y * W + x0, y * W + x1);
    }
    const s = new Int32Array((W + 1) * (H + 1));
    for (let y = 1; y <= H; y++) {
      let row = 0;
      for (let x = 1; x <= W; x++) { row += g[(y - 1) * W + x - 1]; s[y * (W + 1) + x] = s[(y - 1) * (W + 1) + x] + row; }
    }
    this.sat = s;
  }
  busy(x0: number, y0: number, x1: number, y1: number): boolean {
    const W = this.W;
    const a = Math.max(0, Math.min(W, Math.floor(x0))), b = Math.max(0, Math.min(W, Math.ceil(x1)));
    const c = Math.max(0, Math.min(this.H, Math.floor(y0))), d = Math.max(0, Math.min(this.H, Math.ceil(y1)));
    if (a >= b || c >= d) return false;
    const s = this.sat, k = W + 1;
    return s[d * k + b] - s[c * k + b] - s[d * k + a] + s[c * k + a] > 0;
  }
}

/** Рисунок в рамке box не задевает занятые места (по маске непрозрачности, не по прямоугольнику картинки). */
function fits(occ: Occupancy, art: Art, box: Box): boolean {
  const m = MASKS[art];
  const rows = m.rows.length, cols = m.rows[0].length;
  const cw = box.w / cols, ch = box.h / rows;
  for (let r = 0; r < rows; r++) {
    const line = m.rows[r];
    for (let c = 0; c < cols; c++) {
      if (line.charCodeAt(c) !== 49) continue;
      const x = box.x + c * cw, y = box.y + r * ch;
      if (occ.busy(x, y, x + cw, y + ch)) return false;
    }
  }
  return true;
}

const ratio = (art: Art) => MASKS[art].w / MASKS[art].h;

/** Где можно стоять снегирю: верх снега на ветке (доли ширины/высоты картинки ветки), слева направо. */
const PERCH: [number, number][] = [[0.29, 0.335], [0.33, 0.33], [0.45, 0.32], [0.24, 0.36], [0.57, 0.3], [0.62, 0.29]];
/** Лапки снегиря на его картинке (доли). */
const FEET: [number, number] = [0.3, 0.94];

export function layoutWinter(main: HTMLElement, guest: WinterGuest): Placed[] {
  const mr = main.getBoundingClientRect();
  const W = Math.ceil(document.documentElement.clientWidth - mr.left);
  const H = Math.floor(main.offsetHeight); // не scrollHeight: в него входят сами украшения (снеговик «раздувал» бы страницу)
  if (W < 50 || H < 50) return [];
  const toLocal = (r: DOMRect): Box => ({ x: r.left - mr.left, y: r.top - mr.top, w: r.width, h: r.height });
  const rects: Box[] = [];
  // Текст: каждая строка каждого текстового узла
  const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('.wf-winter-deco') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent?.trim()) continue;
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) if (r.width && r.height) rects.push(toLocal(r));
  }
  // Значки, поля ввода и обычные кнопки целиком; у больших плиток («Что мне поесть?») — только их текст и значок
  main.querySelectorAll('svg, img, input, textarea, select, button, a, [role="button"]').forEach((el) => {
    if (el.closest('.wf-winter-deco')) return;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const big = (el.tagName === 'BUTTON' || el.tagName === 'A' || el.getAttribute('role') === 'button') && r.width * r.height > 200 * 80;
    if (!big) rects.push(toLocal(r));
  });
  // Закреплённые снизу кнопка «+» и меню — в том положении, в каком они будут у конца страницы
  const scrollMax = Math.max(0, document.documentElement.scrollHeight - innerHeight);
  const atEnd = scrollMax - scrollY;
  document.querySelectorAll('.quick-add, nav.nav').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width && getComputedStyle(el).display !== 'none') rects.push({ x: r.left - mr.left, y: r.top - mr.top + atEnd, w: r.width, h: r.height });
  });
  // золотая звёздочка у логотипа (::after, справа от слова)
  const logo = main.querySelector('.topbar .logo')?.getBoundingClientRect();
  if (logo && logo.width) rects.push({ ...toLocal(logo), w: logo.width + 24 });
  const occ = new Occupancy(W, H, rects);
  const out: Placed[] = [];

  const topbar = main.querySelector('.topbar')?.getBoundingClientRect();
  if (!topbar) return [];
  const tb = toLocal(topbar);
  const right = W; // край экрана
  const minTop = Math.max(0, tb.y - 2); // не выше шапки: строка состояния iPhone остаётся чистой

  // Ветка (+ снегирь на ней): от большой к меньшей; ближе к правому верхнему углу — лучше
  const maxW = Math.min(190, Math.max(120, W * 0.47));
  const bird = guest === 'bullfinch';
  let branch: Box | null = null, finch: Box | null = null;
  for (let bw = maxW; bw >= 96; bw -= 6) {
    const bh = bw / ratio('fir-branch');
    let best: { box: Box; bird: Box | null; score: number } | null = null;
    for (let top = minTop; top <= tb.y + tb.h + 40; top += 3) {
      for (let r = right - 2; r >= right - 170; r -= 4) {
        const box = { x: r - bw, y: top, w: bw, h: bh };
        if (box.x < 0) break;
        if (!fits(occ, 'fir-branch', box)) continue;
        let birdBox: Box | null = null;
        if (bird) {
          for (const [fx, fy] of PERCH) {
            for (let h = 55; h >= 45 && !birdBox; h -= 2) {
              const w = h * ratio('bullfinch');
              const b = { x: box.x + fx * bw - FEET[0] * w, y: box.y + fy * bh - FEET[1] * h, w, h };
              if (b.y >= minTop && b.x >= 0 && fits(occ, 'bullfinch', b)) birdBox = b;
            }
            if (birdBox) break;
          }
        }
        // ближе к углу; при снегире предпочитаем место, где он помещается
        const score = (top - minTop) + (right - r) * 0.8 - (birdBox ? 1000 : 0);
        if (!best || score < best.score) best = { box, bird: birdBox, score };
      }
    }
    if (!best) continue;
    // снегирю не нашлось места — пробуем ветку чуть меньше (до 40 px), иначе ветка без снегиря
    if (!branch) { branch = best.box; finch = best.bird; }
    if (finch || !bird || bw < maxW - 40) break;
    if (best.bird) { branch = best.box; finch = best.bird; break; }
  }
  if (branch) out.push({ art: 'fir-branch', box: branch });
  if (finch) out.push({ art: 'bullfinch', box: finch });

  if (guest === 'squirrel') {
    const tile = main.querySelector('.actions > .action.primary')?.getBoundingClientRect();
    if (tile && tile.width) {
      const t = toLocal(tile);
      let placed: Box | null = null;
      for (let h = 75; h >= 62 && !placed; h -= 1) {
        const w = h * ratio('squirrel');
        for (let dx = 10; dx <= 40 && !placed; dx += 4) {
          const b = { x: t.x + t.w - dx - w, y: t.y + t.h - 4 - h, w, h };
          if (b.y >= t.y + 4 && fits(occ, 'squirrel', b)) placed = b;
        }
      }
      if (placed) out.push({ art: 'squirrel', box: placed });
    }
  }

  if (guest === 'snowman' && !document.documentElement.hasAttribute('data-kb')) {
    const nav = document.querySelector('nav.nav')?.getBoundingClientRect();
    const navH = nav && nav.height ? nav.height : 0;
    const bottom = H - navH - 6; // над нижним меню, когда страница докручена до конца
    let placed: Box | null = null;
    for (let h = 72; h >= 58 && !placed; h -= 1) {
      const w = h * ratio('snowman');
      for (let dx = 12; dx <= 60 && !placed; dx += 4) {
        const b = { x: right - dx - w, y: bottom - h, w, h };
        if (fits(occ, 'snowman', b)) placed = b;
      }
    }
    if (placed) out.push({ art: 'snowman', box: placed });
  }
  return out;
}

const key = (p: Placed[]) => p.map((x) => `${x.art}:${Math.round(x.box.x)},${Math.round(x.box.y)},${Math.round(x.box.w)}`).join('|');

/** Слой украшений. Ставится внутрь <main className="app"> только на главном экране «Сегодня» в сезон. */
export function WinterDecor({ guest }: { guest: WinterGuest }) {
  const ref = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<Placed[]>([]);
  const last = useRef('');
  const raf = useRef(0);

  const relayout = useCallback(() => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const main = ref.current?.parentElement;
      if (!main) return;
      let p: Placed[];
      try { p = layoutWinter(main, guest); } catch { p = []; } // украшение никогда не ломает экран
      const k = key(p);
      if (k !== last.current) { last.current = k; setPlaced(p); }
    });
  }, [guest]);

  useLayoutEffect(() => {
    const main = ref.current?.parentElement;
    if (!main) return;
    relayout();
    // старые браузеры (и тестовая среда) без ResizeObserver: хватает MutationObserver и resize
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(relayout);
    ro?.observe(main);
    const mo = new MutationObserver((list) => {
      if (list.some((m) => !(m.target instanceof Node && ref.current?.contains(m.target)))) relayout();
    });
    mo.observe(main, { subtree: true, childList: true, characterData: true });
    const ho = new MutationObserver(relayout);
    ho.observe(document.documentElement, { attributes: true, attributeFilter: ['data-kb', 'data-theme', 'data-sheet'] });
    addEventListener('resize', relayout);
    void document.fonts?.ready.then(relayout);
    return () => { ro?.disconnect(); mo.disconnect(); ho.disconnect(); removeEventListener('resize', relayout); cancelAnimationFrame(raf.current); };
  }, [relayout]);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  return (
    <div ref={ref} className="wf-winter-deco" aria-hidden="true">
      {placed.map((p) => (
        <img key={p.art} src={URLS[p.art]} alt="" draggable={false} data-wf-winter-art={p.art}
          style={{ left: p.box.x, top: p.box.y, width: p.box.w, height: p.box.h }} />
      ))}
    </div>
  );
}
