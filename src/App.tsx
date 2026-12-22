import { useEffect, useState } from 'react';
import { todayISO } from './domain/dates';
import { useRoute, type Tab } from './app/router';
import { useStore } from './app/store';
import { useTheme } from './app/theme';
import type { Situation } from './recommend/engine';
import { Fridge } from './screens/Fridge';
import { Onboarding } from './screens/Onboarding';
import { Plan } from './screens/Plan';
import { Progress } from './screens/Progress';
import { Settings } from './screens/Settings';
import { Shop } from './screens/Shop';
import { Today } from './screens/Today';
import { RestaurantSheet } from './screens/Restaurant';
import { WhatToEat } from './screens/WhatToEat';
import { Icon } from './ui/Icon';
import { UpdatePrompt } from './ui/UpdatePrompt';
import { QuickAddButton, QuickEntrySheet } from './ui/QuickEntry';
import { ProductSearchSheet } from './ui/ProductSearch';
import { useKeyboardLayout } from './ui/keyboard';
import { arinaPending, arinaScheduled, thankArina } from './domain/personal';
import { useWinterTheme } from './winter/useWinterTheme';
import { chooseWinterGuest } from './winter/winterGuest';
import './winter/winter.css';

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'today', label: 'Сегодня', icon: 'today' },
  { id: 'shop', label: 'Магазин', icon: 'shop' },
  { id: 'fridge', label: 'Холодильник', icon: 'fridge' },
  { id: 'plan', label: 'Рацион', icon: 'plan' },
  { id: 'progress', label: 'Прогресс', icon: 'progress' },
];

/** Перерисовка при смене часа/дня и при возвращении в приложение: «Сегодня» не должен показывать вчерашний день после полуночи. */
function useClockTick() {
  const stamp = () => `${todayISO()} ${new Date().getHours()}`;
  const [, setStamp] = useState(stamp);
  useEffect(() => {
    const check = () => setStamp((s) => (s === stamp() ? s : stamp()));
    const t = setInterval(check, 60_000);
    const vis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('focus', check);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); window.removeEventListener('focus', check); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

export function App() {
  const { data, update, toasts, dismiss, saveError, conflict, resolveConflict } = useStore();
  useTheme(data.settings.theme);
  const [route, go] = useRoute();
  const [situation, setSituation] = useState<Situation | undefined>();
  const [quickOpen, setQuickOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  useClockTick();
  const appDay = todayISO();
  const arinaText = arinaPending(data);
  // Разовая пасхалка в назначенный день (см. ARINA_DAYS); после онбординга, чтобы не перекрывать первое знакомство.
  useEffect(() => { if (data.settings.onboarded && data.profile && arinaScheduled(data, appDay)) update((d) => arinaScheduled(d, appDay) ?? d); }, [appDay, data.settings.onboarded, !!data.profile]); // eslint-disable-line react-hooks/exhaustive-deps
  useKeyboardLayout();

  const winter = useWinterTheme();
  // Один гость на сессию (снегирь / снеговик / белка / никого), не хранится в данных. __wfWinterGuestRandom — только для проверок.
  const [winterGuest] = useState(() => {
    const r = (globalThis as { __wfWinterGuestRandom?: unknown }).__wfWinterGuestRandom;
    return chooseWinterGuest(typeof r === 'number' ? () => r : Math.random);
  });

  if (!data.settings.onboarded || !data.profile) return <><Onboarding /><Toasts /></>;

  const openEat = (s?: Situation) => { setSituation(s); go({ tab: 'today', sub: 'eat' }); };

  let screen;
  if (route.tab === 'today' && route.sub === 'eat')
    screen = <WhatToEat key={situation ?? 'none'} initial={situation} onBack={() => go({ tab: 'today' })} onRestaurant={() => go({ tab: 'today', sub: 'restaurant' })} />;
  else if (route.tab === 'today')
    screen = (
      <>
        <Today openEat={openEat} go={(tab, sub) => go({ tab, sub })} />
        {/* «Я в ресторане» с главного экрана: окно поверх «Сегодня», закрытие возвращает туда же */}
        {route.sub === 'restaurant' && <RestaurantSheet onClose={() => go({ tab: 'today' })} />}
      </>
    );
  else if (route.tab === 'shop') screen = <Shop sub={route.sub} go={(sub) => go({ tab: 'shop', sub })} />;
  else if (route.tab === 'fridge') screen = <Fridge goShop={() => go({ tab: 'shop' })} />;
  else if (route.tab === 'plan') screen = <Plan goCart={(sc) => go({ tab: 'shop', sub: `cart-${sc}` })} />;
  else if (route.sub === 'settings') screen = <Settings onBack={() => go({ tab: 'progress' })} />;
  else screen = <Progress openSettings={() => go({ tab: 'progress', sub: 'settings' })} />;

  return (
    <>
      <main className="app" data-wf-winter-today={winter && route.tab === 'today' && !route.sub ? '' : undefined} data-wf-winter-guest={winter && route.tab === 'today' && !route.sub && winterGuest ? winterGuest : undefined} data-wf-winter-tab={winter && route.tab !== 'today' && !route.sub ? route.tab : undefined}>
        {saveError && <p className="note" role="alert">{saveError === 'quota' ? 'Не хватает места на устройстве: последние изменения не сохранены. Освободи место, и приложение попробует сохранить снова.' : 'Не удалось сохранить данные на устройстве: последние изменения не сохранены. Проверь свободное место и не используй приватный режим браузера.'}</p>}
        {conflict && (
          <div className="note" role="alert">
            Данные изменены в другой вкладке или в установленном приложении. Чтобы ничего не потерять, сохранение здесь приостановлено.
            <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              <button className="btn small" onClick={() => resolveConflict('theirs')}>Загрузить актуальные</button>
              <button className="btn ghost small" onClick={() => resolveConflict('mine')}>Оставить мои изменения</button>
            </div>
          </div>
        )}
        {/* Пасхалка от Арины — наверху экрана, в потоке (ничего не загораживает), висит до «Спасибо» */}
        {arinaText && (
          <div className="toast arina-note arina-top" role="status">
            <span className="grow">{arinaText}</span>
            <button onClick={() => update((d) => thankArina(d))}>Спасибо</button>
          </div>
        )}
        {screen}
      </main>
      <nav className="nav" aria-label="Разделы">
        <ul>
          {TABS.map((t) => (
            <li key={t.id}>
              <button aria-current={route.tab === t.id ? 'page' : undefined} onClick={() => go({ tab: t.id })}>
                <Icon name={t.icon} />{t.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <QuickAddButton onOpen={() => setQuickOpen(true)} />
      {/* «Выбрать из списка»: прежнее окно поиска открывается после закрытия окна быстрого ввода (счётчик вложенных окон) */}
      {quickOpen && <QuickEntrySheet onClose={() => setQuickOpen(false)} onList={() => { setQuickOpen(false); setTimeout(() => setListOpen(true), 0); }} />}
      {listOpen && <ProductSearchSheet title="Отметить съеденное" mode="eat" onClose={() => setListOpen(false)} />}
      <Toasts />
      <UpdatePrompt />
    </>
  );

  function Toasts() {
    return (
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            <span className="grow">{t.text}</span>
            {t.undo && <button onClick={() => { t.undo!(); dismiss(t.id); }}>{t.undoLabel ?? 'Отменить'}</button>}
          </div>
        ))}
      </div>
    );
  }
}
