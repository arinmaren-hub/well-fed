import { Component, type ReactNode } from 'react';
import { loadRaw } from '../db/storage';

/** Аварийная выгрузка сохранённых данных как есть (если приложение не может их показать). */
export async function downloadEmergencyCopy() {
  const raw = await loadRaw().catch(() => null);
  const blob = new Blob([JSON.stringify({ app: 'well-fed', exportedAt: new Date().toISOString(), schemaVersion: (raw as { schemaVersion?: number } | null)?.schemaVersion ?? 0, data: raw })], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'well-fed-emergency.json';
  a.click();
}

/** Если экран упал с ошибкой — показываем понятное сообщение вместо белого экрана. Данные не трогаем. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { console.error(e); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="screen stack" style={{ padding: '32px 20px', maxWidth: 480, margin: '0 auto' }} role="alert">
        <h2>Что-то пошло не так</h2>
        <p className="muted">Записи сохранены на телефоне и не удалены. Попробуй открыть приложение заново.</p>
        <button className="btn block" onClick={() => { location.hash = ''; location.reload(); }}>Открыть заново</button>
        <button className="btn ghost block" onClick={() => void downloadEmergencyCopy()}>Сохранить аварийную копию данных</button>
      </div>
    );
  }
}
