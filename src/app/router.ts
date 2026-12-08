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
    window.addEventListener('popstate', h);
    return () => { window.removeEventListener('hashchange', h); window.removeEventListener('popstate', h); };
  }, []);
  /**
   * Переходы между вкладками не копятся в истории: свайп «назад» на iPhone закрывает окна и подразделы,
   * а не листает вкладки. Подраздел (окно, «Что мне поесть?») — отдельная запись, закрытие возвращает назад.
   */
  const go = (n: Route) => {
    const cur = parse();
    const url = `#/${n.tab}${n.sub ? '/' + n.sub : ''}`;
    const pushedHere = (history.state as { wf?: number } | null)?.wf === 1;
    if (n.tab === cur.tab && !n.sub && cur.sub && pushedHere) { history.back(); return; }
    if (n.sub) history.pushState({ wf: 1 }, '', url);
    else history.replaceState(null, '', url);
    setR(parse());
    window.scrollTo(0, 0);
  };
  return [r, go];
}
