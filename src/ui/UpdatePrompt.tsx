import { useEffect, useState } from 'react';

/**
 * Обновление PWA: новая версия скачивается в фоне, пользователь видит ненавязчивое предложение обновиться.
 * Данные хранятся в IndexedDB и при обновлении не затрагиваются.
 */
export function UpdatePrompt() {
  const [update, setUpdate] = useState<null | (() => void)>(null);
  useEffect(() => {
    if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
    let cancelled = false;
    import('virtual:pwa-register').then(({ registerSW }) => {
      const updateSW = registerSW({
        onNeedRefresh() { if (!cancelled) setUpdate(() => () => updateSW(true)); },
        onRegisteredSW(_url, reg) { if (reg) setInterval(() => reg.update().catch(() => undefined), 60 * 60 * 1000); },
      });
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);
  if (!update) return null;
  return (
    <div className="toasts" style={{ bottom: 'calc(var(--wf-nav-h) + env(safe-area-inset-bottom) + 70px)' }}>
      <div className="toast"><span className="grow">Доступна новая версия Well Fed.</span><button onClick={update}>Обновить</button></div>
    </div>
  );
}
