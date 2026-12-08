import { useEffect, useState } from 'react';

export type Tab = 'today' | 'shop' | 'fridge' | 'plan' | 'progress';
export type Route = { tab: Tab; sub?: string };

function parse(): Route {
  const h = location.hash.replace(/^#\/?/, '');
  const [tab, sub] = h.split('/');
  const tabs: Tab[] = ['today', 'shop', 'fridge', 'plan', 'progress'];
  return { tab: tabs.includes(tab as Tab) ? (tab as Tab) : 'today', sub: sub || undefined };
}

export function useRoute(): [Route, (r: Route) => void] {
  const [r, setR] = useState(parse);
  useEffect(() => {
    const h = () => { setR(parse()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, []);
  const go = (n: Route) => { location.hash = `/${n.tab}${n.sub ? '/' + n.sub : ''}`; };
  return [r, go];
}
