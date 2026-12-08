// Состояние экрана, которое переживает переход на другую вкладку и обратно (до закрытия приложения).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const PREFIX = 'wf-ui:';

function read<T>(key: string, initial: T): T {
  try {
    const raw = sessionStorage.getItem(PREFIX + key);
    return raw == null ? initial : (JSON.parse(raw) as T);
  } catch { return initial; }
}

export function useSessionState<T>(key: string, initial: T): [T, (v: T | ((prev: T) => T)) => void] {
  const [v, setV] = useState<T>(() => read(key, initial));
  useEffect(() => {
    try { sessionStorage.setItem(PREFIX + key, JSON.stringify(v)); } catch { /* приватный режим: просто не запоминаем */ }
  }, [key, v]);
  return [v, setV];
}

/** Запоминает прокрутку страницы для ключа и возвращает её при следующем открытии. */
export function useScrollRestore(key: string, ready = true) {
  const restored = useRef(false);
  useLayoutEffect(() => {
    if (!ready || restored.current) return;
    restored.current = true;
    const y = read<number>('scroll:' + key, 0);
    if (y > 0) requestAnimationFrame(() => window.scrollTo(0, y));
  }, [key, ready]);
  useEffect(() => {
    const save = () => { try { sessionStorage.setItem(PREFIX + 'scroll:' + key, JSON.stringify(window.scrollY)); } catch { /* ignore */ } };
    window.addEventListener('scroll', save, { passive: true });
    return () => { save(); window.removeEventListener('scroll', save); };
  }, [key]);
}
