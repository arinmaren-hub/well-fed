import { unitLabel } from '../domain/nutrition';
import { useSwipeBack } from '../ui/SwipeBack';
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../app/store';
import { THEME_LABEL } from '../app/theme';
import { allStores, catalogVersion } from '../data/catalog';
import { backupOutcomeText, backupSaved, MAX_BACKUP_BYTES, parseBackup, saveBackup } from '../domain/backup';
import { emptyData, rebaseDayStart } from '../domain/data';
import { DAY_START_OPTIONS, DEFAULT_DAY_START, todayISO } from '../domain/dates';
import { resetLearning, undislike } from '../domain/prefs';
import { defaultMilestones } from '../domain/targets';
import type { AppData, Product, Profile, ThemeMode } from '../domain/types';
import { clearAll, listSnapshots, loadSnapshot, NEWER_PREFIX, snapshotBeforeImport } from '../db/storage';
import { shortName } from '../ui/common';
import { Icon } from '../ui/Icon';
import { Sheet } from '../ui/Sheet';
import { AddProductSheet } from './AddProduct';
import { CatalogRequestSheet } from '../ui/CatalogRequestSheet';
import { BarcodeSettings } from '../ui/BarcodeSettings';
import { MemorySettings } from '../ui/Memory';
import { BodyFields, HabitFields, RestrictionFields, TargetFields } from './ProfileForm';
import { APP_VERSION, BUILD_DATE, CHANGELOG, COMMIT } from '../app/about';

async function checkUpdateImpl(toast: (m: string) => void) {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg) { toast('Обновления проверяются в установленной версии'); return; }
    await reg.update();
    if (reg.waiting || reg.installing) toast('Есть новая версия. Нажми «Обновить» внизу экрана');
    else toast('У тебя последняя версия');
  } catch { toast('Не получилось проверить. Нет интернета?'); }
}

export function Settings({ onBack }: { onBack: () => void }) {
  const { data, update, replaceAll, toast, product } = useStore();
  const p = data.profile!;
  const checkUpdate = () => checkUpdateImpl((m) => toast(m));
  const set = (x: Partial<Profile>) => update((d) => ({ ...d, profile: { ...d.profile!, ...x } }));
  const fileRef = useRef<HTMLInputElement>(null);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [pendingImport, setPendingImport] = useState<{ d: AppData; from: string; skipped: string[]; newerApp?: string } | null>(null);
  const [snaps, setSnaps] = useState<string[]>([]);
  // Список автокопий читается асинхронно: после закрытия экрана ответ не применяем (иначе обновление уже снятого экрана)
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const refreshSnaps = () => listSnapshots().then((s) => { if (alive.current) setSnaps(s); }).catch(() => { if (alive.current) setSnaps([]); });
  useEffect(() => { void refreshSnaps(); }, [data.settings.onboarded]); // eslint-disable-line react-hooks/exhaustive-deps
  const snapLabel = (k: string) => k === 'before-import' ? 'До последнего восстановления из файла'
    : k.startsWith(NEWER_PREFIX) ? `Данные из версии ${k.slice(NEWER_PREFIX.length)} (вернуть после обновления)`
    : k.startsWith('week-') ? `Недельная, ${new Date(k.slice(5) + 'T12:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}`
    : new Date(k.slice(5) + 'T12:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  const openSnap = async (k: string) => {
    const d = await loadSnapshot(k).catch(() => null);
    if (d) setPendingImport({ d, from: snapLabel(k), skipped: [] }); else toast('Не получилось открыть автокопию');
  };
  const applyImport = async () => {
    if (!pendingImport) return;
    await snapshotBeforeImport(data); // текущие данные можно будет вернуть
    replaceAll(pendingImport.d);
    setPendingImport(null);
    toast('Данные восстановлены');
    void refreshSnaps();
  };
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editProduct, setEditProduct] = useState<Product | null>(null);
  const [install, setInstall] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);

  const exportBackup = async () => {
    const o = await saveBackup(data, todayISO());
    if (backupSaved(o)) update((d) => ({ ...d, settings: { ...d.settings, lastBackupAt: todayISO() } }));
    toast(backupOutcomeText(o));
  };

  const importBackup = async (f: File) => {
    if (f.size > MAX_BACKUP_BYTES) { setImportErrors(['Файл слишком большой для резервной копии Well Fed.']); return; }
    const r = parseBackup(await f.text());
    if (!r.ok) { setImportErrors(r.errors); return; }
    setImportErrors([]);
    setPendingImport({ d: r.data, from: f.name, skipped: r.skipped, newerApp: r.newerApp }); // сначала спрашиваем: текущие данные будут заменены
  };

  const scored = Object.entries(data.prefs.scores).filter(([, s]) => s !== 0).sort((a, b) => b[1] - a[1]);

  const swipeBack = useSwipeBack(onBack);
  return (
    <div className="stack-l" {...swipeBack}>
      <div className="topbar">
        <button className="icon-btn" onClick={onBack} aria-label="Назад"><Icon name="back" /></button>
        <span className="logo">Настройки</span>
        <span style={{ width: 44 }} />
      </div>

      <section className="stack">
        <h2 style={{ marginTop: 0 }}>Оформление</h2>
        <div className="segmented" role="group" aria-label="Тема">
          {(['light', 'dark', 'system'] as ThemeMode[]).map((t) => (
            <button key={t} aria-pressed={data.settings.theme === t} onClick={() => update((d) => ({ ...d, settings: { ...d.settings, theme: t } }))}>{THEME_LABEL[t]}</button>
          ))}
        </div>
      </section>

      <section className="stack" style={{ gap: 6 }}>
        <label className="row" style={{ justifyContent: 'space-between', gap: 12 }}>
          <span>Новый день начинается в</span>
          <select className="input" style={{ width: 'auto' }} aria-label="Начало дня" value={data.settings.dayStartHour ?? DEFAULT_DAY_START}
            onChange={(e) => {
              const to = Number(e.target.value);
              update((d) => ({ ...d, diary: rebaseDayStart(d.diary, d.settings.dayStartHour ?? DEFAULT_DAY_START, to), settings: { ...d.settings, dayStartHour: to } }));
            }}>
            {DAY_START_OPTIONS.map((h) => <option key={h} value={h}>{h}:00</option>)}
          </select>
        </label>
        <p className="tiny muted" style={{ margin: 0 }}>Всё, что съедено ночью до этого времени, засчитывается во вчерашний день.</p>
      </section>

      <details className="card"><summary>Мои данные</summary><BodyFields p={p} set={set} />
        <button className="btn ghost small" style={{ marginTop: 10 }} onClick={() => set({ milestones: defaultMilestones(p.startWeight, p.goalWeight) })}>Пересчитать промежуточные цели</button>
        <p className="tiny muted">Стартовый вес: {p.startWeight} кг. Промежуточные цели: {p.milestones.join(', ')} кг.</p>
      </details>
      <details className="card"><summary>Цели питания</summary>
        <div className="segmented" role="group" aria-label="Режим" style={{ marginBottom: 10 }}>
          <button aria-pressed={p.mode === 'lose'} onClick={() => set({ mode: 'lose' })}>Снижение веса</button>
          <button aria-pressed={p.mode === 'maintain'} onClick={() => set({ mode: 'maintain' })}>Поддержание</button>
        </div>
        <TargetFields p={p} set={set} />
      </details>
      <details className="card"><summary>Приёмы пищи и кухня</summary><HabitFields p={p} set={set} /></details>
      <details className="card"><summary>Аллергии и ограничения</summary><RestrictionFields p={p} set={set} /></details>

      <details className="card"><summary>Мои предпочтения</summary>
        <p className="small muted">Well Fed учится на выборе: что ты выбираешь и ешь, предлагается чаще, от чего отказываешься, реже. Разнообразие при этом сохраняется.</p>
        <h3>Нравится чаще всего</h3>
        {scored.filter(([, s]) => s > 0).slice(0, 12).map(([id, s]) => { const pr = product(id); return pr && (
          <div key={id} className="list-row"><span className="grow">{shortName(pr)}</span><span className="small muted">+{Math.round(s)}</span>
            <button className="icon-btn" aria-label="Сбросить" onClick={() => update((d) => { const sc = { ...d.prefs.scores }; delete sc[id]; return { ...d, prefs: { ...d.prefs, scores: sc } }; })}><Icon name="close" /></button></div>
        ); })}
        {!scored.some(([, s]) => s > 0) && <p className="small muted">Пока пусто.</p>}
        <h3 style={{ marginTop: 12 }}>Предлагается реже</h3>
        {scored.filter(([, s]) => s < 0).map(([id, s]) => { const pr = product(id); return pr && (
          <div key={id} className="list-row"><span className="grow">{shortName(pr)}</span><span className="small muted">{s.toFixed(1)}</span>
            <button className="icon-btn" aria-label="Сбросить" onClick={() => update((d) => { const sc = { ...d.prefs.scores }; delete sc[id]; return { ...d, prefs: { ...d.prefs, scores: sc } }; })}><Icon name="close" /></button></div>
        ); })}
        <h3 style={{ marginTop: 12 }}>Не предлагать</h3>
        {data.prefs.disliked.map((id) => { const pr = product(id); return pr && (
          <div key={id} className="list-row"><span className="grow">{shortName(pr)}</span><button className="btn ghost small" onClick={() => update((d) => ({ ...d, prefs: undislike(d.prefs, id) }))}>Вернуть</button></div>
        ); })}
        {!data.prefs.disliked.length && <p className="small muted">Пусто.</p>}
        <p className="small muted">Горячая еда: {data.prefs.hotPreference > 0.15 ? 'чаще выбираешь горячее' : data.prefs.hotPreference < -0.15 ? 'чаще выбираешь холодное' : 'без явного предпочтения'}. В избранном: {data.prefs.favorites.length}.</p>
        <button className="btn ghost small" onClick={() => { const prev = data.prefs; update((d) => ({ ...d, prefs: resetLearning(d.prefs) })); toast('Обучение сброшено. Любимое и «Не предлагать» остались', () => update((d) => ({ ...d, prefs: prev }))); }}>Сбросить обучение</button>
      </details>

      <MemorySettings />
      <details className="card"><summary>Мои продукты ({data.userProducts.length})</summary>
        {data.userProducts.map((up) => (
          <div key={up.id} className="list-row"><span className="grow">{up.name}<br /><span className="small muted">{up.packageWeight} {unitLabel(up)} · {up.per100.kcal} ккал/100 {unitLabel(up)}</span></span>
            <button className="icon-btn" aria-label="Изменить" onClick={() => setEditProduct(up)}><Icon name="edit" /></button>
            <button className="icon-btn" aria-label="Удалить" onClick={() => update((d) => ({ ...d, userProducts: d.userProducts.filter((x) => x.id !== up.id) }))}><Icon name="trash" /></button></div>
        ))}
        {!data.userProducts.length && <p className="small muted">Свои продукты добавляются кнопкой «+» в разделе «Магазин».</p>}
      </details>
      <BarcodeSettings />

      <section className="card stack">
        <h3>Резервная копия</h3>
        <p className="small muted" style={{ margin: 0 }}>Все данные хранятся только на этом устройстве.{data.settings.lastBackupAt ? ` Последняя копия: ${new Date(data.settings.lastBackupAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}.` : ' Копию ещё не сохраняли.'} При очистке данных браузера, удалении приложения или потере телефона история может быть утрачена: копию в файл можно сохранить здесь в любой момент, раз в месяц я тихо предложу это на главной.</p>
        <div className="grid2">
          <button className="btn secondary" onClick={() => void exportBackup()}><Icon name="download" />Сохранить</button>
          <button className="btn ghost" onClick={() => fileRef.current?.click()}><Icon name="upload" />Восстановить</button>
        </div>
        {snaps.length > 0 && (
          <details><summary className="small">Автокопии на этом телефоне ({snaps.length})</summary>
            <p className="tiny muted" style={{ margin: '6px 0' }}>Приложение само сохраняет копию раз в день (последние 3 дня) и раз в неделю (последние 4 недели). Они не заменяют копию в файле: при удалении приложения пропадут вместе с ним.</p>
            {snaps.map((k) => (
              <div key={k} className="list-row"><span className="grow small">{snapLabel(k)}</span><button className="btn ghost small" onClick={() => void openSnap(k)}>Вернуть</button></div>
            ))}
          </details>
        )}
        <input autoComplete="off" ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importBackup(f); e.target.value = ''; }} />
        {importErrors.length > 0 && <div className="note" role="alert">{importErrors.map((x) => <div key={x}>{x}</div>)}</div>}
        {pendingImport && (
          <div className="note" role="alert">
            <div>Заменить текущие данные на копию «{pendingImport.from}»? В копии {pendingImport.d.diary.length} записей дневника. Текущие данные сохранятся как автокопия «До последнего восстановления из файла».{pendingImport.skipped.length > 0 && ` Повреждённые записи пропущу (${pendingImport.skipped.length}): ${pendingImport.skipped.slice(0, 3).join(', ')}${pendingImport.skipped.length > 3 ? ' и другие' : ''}.`}{pendingImport.newerApp && ` Копию сохранила более новая версия приложения (${pendingImport.newerApp}): лучше сначала обновить приложение (кнопка «Проверить обновления» ниже), иначе часть новых данных может не восстановиться.`}</div>
            <div className="grid2" style={{ marginTop: 8 }}>
              <button className="btn" onClick={() => void applyImport()}>Заменить</button>
              <button className="btn ghost" onClick={() => setPendingImport(null)}>Отмена</button>
            </div>
          </div>
        )}
      </section>

      <section className="card stack">
        <h3>Каталог</h3>
        <p className="small muted" style={{ margin: 0 }}>
          {allStores().map((s) => `${s.store.name}: ${s.products.length} поз.`).join(' · ')}. Версия: {catalogVersion()}.
          Не хватает блюд? Отправь запрос на пополнение каталога. «Проверено»: данные с официальной карточки товара на дату проверки. «Приблизительно»: усреднённые справочные значения или оценки. «Мой продукт»: введено тобой.
          Обновление каталога не меняет историю: пищевая ценность съеденного сохраняется в момент записи.
        </p>
        <button className="btn secondary" onClick={() => setRequestOpen(true)}>Попросить добавить товары</button>
        {/* 1.45.0: где человек покупает. Не покупает в «Азбуке» — подсказки из того, что дома, и из заведений, без покупок там */}
        <label className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
          <input type="checkbox" data-testid="shop-azbuka" checked={!data.settings.shopStores || data.settings.shopStores.includes('azbuka')}
            onChange={(e) => { const on = e.target.checked; update((d) => ({ ...d, settings: { ...d.settings, shopStores: on ? ['azbuka'] : [] } })); }} />
          <span>Покупаю в «Азбуке вкуса»<span className="tiny muted" style={{ display: 'block' }}>Если нет, буду предлагать еду из того, что есть дома, и не буду советовать покупки там.</span></span>
        </label>
      </section>

      <section className="card stack">
        <h3>О приложении</h3>
        <div className="list-row"><span className="grow">Версия</span><b>{APP_VERSION}</b></div>
        <div className="list-row"><span className="grow">Обновлено</span><span className="muted">{BUILD_DATE ? new Date(BUILD_DATE).toLocaleString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'}</span></div>
        <div className="list-row"><span className="grow">Сборка</span><span className="muted tiny">{COMMIT}</span></div>
        <div className="list-row"><span className="grow">Где хранятся данные</span><span className="muted small">только на этом телефоне</span></div>
        <button className="btn secondary" onClick={checkUpdate}>Проверить обновления</button>
        <details><summary>Что нового</summary>
          <div className="stack" style={{ marginTop: 8 }}>
            {CHANGELOG.map((r) => (
              <div key={r.version}>
                <b>{r.version}</b> <span className="tiny muted">· {new Date(r.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}</span>
                <ul className="small" style={{ margin: '4px 0 0', paddingLeft: 18 }}>{r.items.map((i) => <li key={i}>{i}</li>)}</ul>
              </div>
            ))}
          </div>
        </details>
        <button className="btn ghost" onClick={() => setInstall(true)}>Как установить на телефон</button>
      </section>

      <section className="stack">
        <button className="btn ghost block" onClick={() => setConfirmDelete(true)}>Удалить все мои данные</button>
      </section>
      <p className="tiny muted center">Well Fed · Good food. Less thinking. · Без аналитики и трекеров</p>

      {editProduct && <AddProductSheet existing={editProduct} onClose={() => setEditProduct(null)} />}
      {requestOpen && <CatalogRequestSheet onClose={() => setRequestOpen(false)} />}
      {install && <InstallSheet onClose={() => setInstall(false)} />}
      {confirmDelete && (
        <Sheet title="Удалить все данные?" onClose={() => setConfirmDelete(false)}>
          <p>Будут удалены профиль, дневник, холодильник, история веса, предпочтения, свои продукты и автокопии на телефоне. Отменить это нельзя. Если хочешь сохранить историю, сначала сделай резервную копию.</p>
          <div className="grid2">
            <button className="btn ghost" onClick={() => setConfirmDelete(false)}>Отмена</button>
            <button className="btn" onClick={async () => { await clearAll(); replaceAll(emptyData()); setConfirmDelete(false); }}>Удалить</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

export function InstallSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="Установка на телефон" onClose={onClose}>
      <div className="stack small">
        <div className="card"><b>iPhone (Safari)</b>
          <ol style={{ paddingLeft: 18, margin: '6px 0 0' }}>
            <li>Открой ссылку на приложение в Safari.</li>
            <li>Нажми кнопку «Поделиться» (квадрат со стрелкой вверх).</li>
            <li>Выбери «На экран „Домой“» и нажми «Добавить».</li>
          </ol>
        </div>
        <div className="card"><b>Android (Chrome)</b>
          <ol style={{ paddingLeft: 18, margin: '6px 0 0' }}>
            <li>Открой ссылку в Chrome.</li>
            <li>Нажми меню «⋮» в правом верхнем углу.</li>
            <li>Выбери «Установить приложение» или «Добавить на главный экран».</li>
          </ol>
        </div>
        <p className="muted">После первой загрузки основные функции работают без интернета.</p>
        <p className="muted">Важно: на iPhone данные во вкладке Safari и в приложении на экране «Домой» могут храниться отдельно. Перед переходом сохрани резервную копию (Настройки → Резервная копия → Сохранить), а в установленном приложении нажми «Восстановить» и выбери этот файл. Установка не гарантирует сохранность данных, копия надёжнее.</p>
      </div>
    </Sheet>
  );
}
