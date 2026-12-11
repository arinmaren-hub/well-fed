import { useEffect, useState } from 'react';
import { isWinterSeason, msToNextLocalMidnight } from './season';

const ATTR = 'data-winter';

/**
 * Включено ли зимнее оформление прямо сейчас. Перепроверяет дату в полночь, раз в минуту
 * (на случай сна устройства или смены часового пояса) и при возвращении в приложение,
 * поэтому 16 января оформление пропадёт само, даже если приложение не закрывали.
 * Ставит <html data-winter> для стилей; ничего не сохраняет.
 */
export function useWinterTheme(): boolean {
  const [on, setOn] = useState(() => isWinterSeason());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const check = () => setOn(isWinterSeason());
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => { check(); arm(); }, msToNextLocalMidnight() + 500); };
    const tick = setInterval(check, 60_000);
    const vis = () => { if (document.visibilityState === 'visible') { check(); arm(); } };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('focus', vis);
    arm();
    return () => { clearTimeout(timer); clearInterval(tick); document.removeEventListener('visibilitychange', vis); window.removeEventListener('focus', vis); };
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    if (on) root.setAttribute(ATTR, ''); else root.removeAttribute(ATTR);
    return () => root.removeAttribute(ATTR);
  }, [on]);
  return on;
}
