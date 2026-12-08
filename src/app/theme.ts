import { useEffect } from 'react';
import type { ThemeMode } from '../domain/types';
import { THEME_KEY } from '../db/storage';

export function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'system') return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  return mode;
}

export function applyTheme(mode: ThemeMode) {
  const t = resolveTheme(mode);
  document.documentElement.setAttribute('data-theme', t);
  const color = t === 'dark' ? '#17221D' : '#F4F0E6';
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => { m.removeAttribute('media'); m.setAttribute('content', color); });
  try { localStorage.setItem(THEME_KEY, mode); } catch { /* */ }
}

/** Следит за выбранной темой и за системной темой (режим «Как в системе»). */
export function useTheme(mode: ThemeMode) {
  useEffect(() => {
    applyTheme(mode);
    if (mode !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const h = () => applyTheme('system');
    mq.addEventListener?.('change', h);
    return () => mq.removeEventListener?.('change', h);
  }, [mode]);
}

export const THEME_LABEL: Record<ThemeMode, string> = { light: 'Светлая', dark: 'Тёмная', system: 'Как в системе' };
export const nextTheme = (m: ThemeMode): ThemeMode => (m === 'system' ? (resolveTheme('system') === 'dark' ? 'light' : 'dark') : m === 'dark' ? 'light' : 'dark');
