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
  const restored = useRef<string | null>(null);
  // Какой раздел сейчас на экране: обновляется сразу при смене (до событий прокрутки), чтобы «обрезанная»
  // при смене раздела прокрутка не записалась в старый раздел
  const shown = useRef(key);
  useLayoutEffect(() => { shown.current = key; }, [key]);
  useLayoutEffect(() => {
    if (!ready || restored.current === key) return;
    // Первый показ — только если есть что восстановить; смена раздела (в отдел и назад, в том числе свайпом) —
    // всегда на сохранённое место этого раздела или в начало
    const first = restored.current === null;
    restored.current = key;
    const y = read<number>('scroll:' + key, 0);
    if (y > 0 || !first) requestAnimationFrame(() => window.scrollTo(0, y));
  }, [key, ready]);
  useEffect(() => {
    const save = () => { if (shown.current !== key) return; try { sessionStorage.setItem(PREFIX + 'scroll:' + key, JSON.stringify(window.scrollY)); } catch { /* ignore */ } };
    window.addEventListener('scroll', save, { passive: true });
    // При уходе не сохраняем: к этому моменту на экране уже другой раздел, и браузер мог «обрезать» прокрутку
    // под его высоту. Последнее положение уже записано обработчиком прокрутки.
    return () => window.removeEventListener('scroll', save);
  }, [key]);
}
