import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadData, StoreProvider } from './app/store';
import { downloadEmergencyCopy, ErrorBoundary } from './ui/ErrorBoundary';
import { applyTheme } from './app/theme';
import './theme/app.css';

function showLoadError() {
  // Данные не удалены: показываем понятное сообщение и не запускаем приложение «с нуля», чтобы ничего не затереть
  const root = document.getElementById('root')!;
  root.innerHTML = '';
  const box = document.createElement('div');
  box.style.cssText = 'padding:32px 24px;font-family:-apple-system,system-ui,sans-serif;max-width:420px;margin:0 auto;line-height:1.45';
  const h = document.createElement('h2'); h.textContent = 'Не получилось открыть данные';
  const p = document.createElement('p'); p.textContent = 'Записи не удалены. Закрой приложение и открой снова. Если не поможет — сохрани аварийную копию: из неё можно будет восстановить данные в разделе «Настройки → Резервная копия».';
  const retry = document.createElement('button'); retry.textContent = 'Попробовать ещё раз'; retry.onclick = () => location.reload();
  const dl = document.createElement('button'); dl.textContent = 'Сохранить аварийную копию';
  dl.onclick = () => void downloadEmergencyCopy();
  for (const b of [retry, dl]) b.style.cssText = 'display:block;width:100%;min-height:48px;margin-top:12px;border-radius:999px;border:0;font-size:16px';
  box.append(h, p, retry, dl);
  root.append(box);
}

loadData().catch((e) => { console.error(e); showLoadError(); return null; }).then((data) => {
  if (!data) return;
  applyTheme(data.settings.theme);
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <StoreProvider initial={data}>
        <ErrorBoundary>
          <App />
        </ErrorBoundary>
      </StoreProvider>
    </StrictMode>,
  );
});
