import { useEffect, useState } from 'react';

export function isWinterSeason(date = new Date()): boolean {
  const month = date.getMonth();
  return month === 11 || (month === 0 && date.getDate() <= 15);
}

export function useWinterTheme(): boolean {
  const [active, setActive] = useState(() => isWinterSeason());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function sync() {
      clearTimeout(timer);
      setActive(isWinterSeason());
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(sync, Math.max(100, midnight.getTime() - now.getTime() + 100));
    }
    function visible() { if (document.visibilityState === 'visible') sync(); }
    sync();
    const tick = setInterval(sync, 60_000);
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearTimeout(timer);
      clearInterval(tick);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);
  return active;
}
