import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadData, StoreProvider } from './app/store';
import { applyTheme } from './app/theme';
import './theme/app.css';

loadData().then((data) => {
  applyTheme(data.settings.theme);
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <StoreProvider initial={data}>
        <App />
      </StoreProvider>
    </StrictMode>,
  );
});
