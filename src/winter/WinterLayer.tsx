// Зимний слой: один компонент в App.tsx, экраны не меняются.
// Находит нужные карточки на текущей вкладке и через портал кладёт в них декоративные элементы.
// Если разметка экрана поменяется и цель не найдётся, украшение просто не появится — ничего не сломается.
// Удаление: убрать <WinterLayer/> и импорт из App.tsx и папку src/winter (см. README.md).
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Tab } from '../app/router';
import { useWinterTheme } from './useWinterTheme';
import { WinterSnowCap, WinterSnowflake, WinterSparkle } from './WinterDecor';
import './winter.css';

type Find = (root: Element) => Element | null | undefined;
type Placement = { key: string; find: Find; node: ReactNode };

const HOST_ATTR = 'data-wf-winter-host';

const logo: Find = (r) => r.querySelector('.topbar .logo');
const cardWith = (inner: string): Find => (r) => r.querySelector(inner)?.closest('.card');
const cardTitled = (title: string): Find => (r) =>
  [...r.querySelectorAll('.card h3, .card h2')].find((h) => h.textContent?.trim() === title)?.closest('.card');
const nth = (sel: string, i: number): Find => (r) => r.querySelectorAll(sel)[i];
/** Карточка холодильника, у которой внизу только кнопки (без списка партий) — снежинку кладём в её нижний правый угол, подальше от сроков. */
const fridgeCard = (i: number): Find => (r) =>
  [...r.querySelectorAll('[data-testid="fridge-card"]')].filter((c) => c.querySelector('.grow')?.lastElementChild?.querySelector('.btn'))[i];

const star = <WinterSparkle className="wf-winter-title-mark" />;
const flakeMark = <WinterSnowflake size={15} className="wf-winter-title-mark wf-winter-title-flake" />;

const PLACEMENTS: Record<Tab, Placement[]> = {
  today: [
    { key: 'logo', find: logo, node: star },
    { key: 'hero', find: (r) => r.querySelector('.hero'), node: <><WinterSnowCap size="l" /><WinterSnowflake className="wf-winter-hero-flake" /></> },
    { key: 'stats', find: cardWith('.bar-row'), node: <WinterSnowCap size="s" /> },
    { key: 'eat', find: (r) => r.querySelector('.actions .action.primary'), node: <WinterSnowCap size="m" /> },
  ],
  shop: [
    { key: 'logo', find: logo, node: star },
    { key: 'list', find: (r) => r.querySelector('.topbar ~ .card.tap'), node: <WinterSnowCap size="m" /> },
    { key: 'dept3', find: nth('.dept-grid .dept', 3), node: <WinterSnowflake size={13} className="wf-winter-tile-flake" /> },
    { key: 'dept6', find: nth('.dept-grid .dept', 6), node: <WinterSnowflake size={11} className="wf-winter-tile-flake" /> },
    { key: 'basket', find: (r) => r.querySelector('[data-testid="basket-button"]'), node: <><WinterSnowCap variant="ridge" /><WinterSparkle size={10} className="wf-winter-basket-sparkle" /></> },
  ],
  fridge: [
    { key: 'logo', find: logo, node: flakeMark },
    { key: 'pantry', find: (r) => r.querySelector('[data-testid="pantry"]'), node: <WinterSnowCap size="m" /> },
    { key: 'card0', find: fridgeCard(0), node: <WinterSnowflake size={14} className="wf-winter-card-flake" /> },
    { key: 'card2', find: fridgeCard(2), node: <WinterSnowflake size={12} className="wf-winter-card-flake" /> },
  ],
  plan: [
    { key: 'logo', find: logo, node: star },
    { key: 'card0', find: nth('.stack-l > .card', 0), node: <WinterSnowCap size="m" /> },
    { key: 'card1', find: nth('.stack-l .card', 1), node: <WinterSnowCap size="s" /> },
  ],
  progress: [
    { key: 'logo', find: logo, node: star },
    { key: 'weight', find: cardWith('input[inputmode="decimal"]'), node: <WinterSnowCap size="m" /> },
    { key: 'week', find: cardTitled('Итоги недели'), node: <WinterSnowCap size="m" /> },
  ],
};

type Found = { key: string; el: Element; node: ReactNode };
const same = (a: Found[], b: Found[]) => a.length === b.length && a.every((x, i) => x.key === b[i].key && x.el === b[i].el);

export function WinterLayer({ tab, sub }: { tab: Tab; sub?: string }) {
  const winter = useWinterTheme();
  const [found, setFound] = useState<Found[]>([]);
  // Настройки живут во вкладке «Прогресс», но это не главный экран — там украшений нет.
  const list = winter && !(tab === 'progress' && sub === 'settings') ? PLACEMENTS[tab] : null;

  useLayoutEffect(() => {
    const root = document.querySelector('main.app');
    if (!list || !root) { setFound((f) => (f.length ? [] : f)); return; }
    let raf = 0;
    const scan = () => {
      raf = 0;
      const next: Found[] = [];
      for (const p of list) { const el = p.find(root); if (el) next.push({ key: p.key, el, node: p.node }); }
      setFound((prev) => (same(prev, next) ? prev : next));
    };
    scan();
    const mo = new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(scan); });
    mo.observe(root, { childList: true, subtree: true });
    return () => { mo.disconnect(); if (raf) cancelAnimationFrame(raf); };
  }, [list]);

  // Хозяину украшения нужен position: relative (через атрибут, className экрана не трогаем).
  useEffect(() => {
    for (const f of found) f.el.setAttribute(HOST_ATTR, '');
    return () => { for (const f of found) f.el.removeAttribute(HOST_ATTR); };
  }, [found]);

  if (!list) return null;
  return <>{found.map((f) => createPortal(f.node, f.el, `wf-winter-${tab}-${f.key}`))}</>;
}
