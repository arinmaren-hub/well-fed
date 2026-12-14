import { missingPenalties, unavailableSet } from '../recommend/complete';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { catalogProducts } from '../data/catalog';
import { homeReferenceProducts, referenceProducts } from '../data/reference';
import { cafeProducts } from '../data/cafeProducts';
import { recommendationStock } from '../domain/pantry';
import { portionGrams } from '../recommend/portions';
import { loadVenueData, onVenueData, venueData } from '../data/venueRegistry';
import { setDayStartHour, todayISO, uid } from '../domain/dates';
import { learnWindows, setActiveWindows } from '../domain/mealTiming';
import { keepLeftover, leftoverAsk, markLeftoverAsked } from './actions';
import { DEDUPE_MS, forgetTx, isDuplicate, rememberTx, transaction } from './transaction';
import type { AppData, Product } from '../domain/types';
import { ConflictError, loadData, localRev, onOtherTabSaved, saveData, storedRev } from '../db/storage';
import type { Ctx } from '../recommend/engine';

interface Toast { id: number; text: string; undo?: () => void; undoLabel?: string }

interface StoreValue {
  data: AppData;
  update: (fn: (d: AppData) => AppData) => void;
  replaceAll: (d: AppData) => void;
  products: Product[];
  product: (id: string) => Product | undefined;
  ctx: () => Ctx;
  /** undoLabel — подпись кнопки отмены (по умолчанию «Отменить») */
  toast: (text: string, undo?: () => void, undoLabel?: string) => void;
  /** Действие с записью: «Записала» показывается только после сохранения, «Отменить» отменяет ровно его */
  /** Действие с точной отменой. key — ключ отправки: тот же ключ в течение 15 с повторно не выполняется. */
  commit: (fn: (d: AppData) => AppData, text?: string, key?: string) => void;
  toasts: Toast[];
  dismiss: (id: number) => void;
  saveError: false | 'quota' | 'other';
  conflict: boolean;
  resolveConflict: (keep: 'theirs' | 'mine') => void;
  /** Каталоги кафе: загружаются отдельным файлом */
  venues: 'loading' | 'ready' | 'error';
  retryVenues: () => void;
}

const StoreCtx = createContext<StoreValue | null>(null);

export function StoreProvider({ initial, children }: { initial: AppData; children: ReactNode }) {
  const [data, setData] = useState(initial);
  // Начало суток приложения: читается всеми расчётами «сегодня» синхронно, до отрисовки экранов
  setDayStartHour(data.settings.dayStartHour);
  // 1.21.1: привычное время приёмов (по подтверждённым записям) — для «какой сейчас приём»
  setActiveWindows(learnWindows(data.diary, todayISO()));
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [saveError, setSaveError] = useState<false | 'quota' | 'other'>(false);
  /** Данные изменены в другой вкладке или в установленном приложении */
  const [conflict, setConflict] = useState(false);
  const first = useRef(true);
  /** Есть изменения, ещё не записанные на устройство */
  const dirty = useRef(false);
  /** Следующее изменение data — загрузка из хранилища, сохранять его не нужно */
  const skipSave = useRef(false);
  const conflictRef = useRef(false);
  conflictRef.current = conflict;
  /** Сообщения «Записано…» показываем только после фактического сохранения */
  const pendingToasts = useRef<Toast[]>([]);

  const showToast = useCallback((t: Toast) => {
    setToasts((x) => [...x.slice(-1), t]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== t.id)), t.undo ? 6000 : 3500);
  }, []);

  const persist = useCallback(async (d: AppData, force = false) => {
    try {
      await saveData(d, { force });
      dirty.current = false;
      setSaveError(false);
      if (force) setConflict(false);
      const q = pendingToasts.current; pendingToasts.current = [];
      q.forEach(showToast);
    } catch (e) {
      console.error(e);
      pendingToasts.current = [];
      if (e instanceof ConflictError) { setConflict(true); return; }
      const quota = e instanceof DOMException && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED');
      setSaveError(quota ? 'quota' : 'other');
    }
  }, [showToast]);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (skipSave.current) { skipSave.current = false; return; }
    if (conflictRef.current) { pendingToasts.current = []; return; }
    const t = setTimeout(() => { void persist(data); }, 120);
    return () => clearTimeout(t);
  }, [data, persist]);

  // Сохраняем и при сворачивании приложения (если есть несохранённое)
  useEffect(() => {
    const h = () => { if (document.visibilityState === 'hidden' && dirty.current && !conflictRef.current) void persist(data); };
    document.addEventListener('visibilitychange', h);
    return () => document.removeEventListener('visibilitychange', h);
  }, [data, persist]);

  // Пока сохранить не удаётся (например, нет места) — пробуем снова каждые 15 секунд
  useEffect(() => {
    if (!saveError) return;
    const t = setInterval(() => { if (dirty.current && !conflictRef.current) void persist(data); }, 15_000);
    return () => clearInterval(t);
  }, [saveError, data, persist]);

  /** Подтянуть данные, сохранённые другой вкладкой (без повторной записи) */
  const reloadFromDisk = useCallback(async () => {
    const d = await loadData();
    skipSave.current = true;
    dirty.current = false;
    pendingToasts.current = [];
    setConflict(false);
    setData(d);
  }, []);

  // Другая вкладка или установленное приложение сохранили данные
  useEffect(() => {
    const check = async () => {
      if ((await storedRev()) === localRev()) return;
      if (dirty.current) setConflict(true);
      else await reloadFromDisk().catch((e) => { console.error(e); setConflict(true); });
    };
    const off = onOtherTabSaved(() => { void check(); });
    const vis = () => { if (document.visibilityState === 'visible') void check().catch(() => undefined); };
    document.addEventListener('visibilitychange', vis);
    return () => { off(); document.removeEventListener('visibilitychange', vis); };
  }, [reloadFromDisk]);

  const resolveConflict = useCallback((keep: 'theirs' | 'mine') => {
    if (keep === 'theirs') void reloadFromDisk().catch((e) => { console.error(e); setSaveError('other'); });
    else void persist(data, true);
  }, [reloadFromDisk, persist, data]);

  const [venues, setVenues] = useState<'loading' | 'ready' | 'error'>(venueData() ? 'ready' : 'loading');
  const retryVenues = useCallback(() => {
    setVenues('loading');
    loadVenueData().then(() => setVenues('ready')).catch((e) => { console.error(e); setVenues('error'); });
  }, []);
  useEffect(() => {
    const off = onVenueData(() => setVenues(venueData() ? 'ready' : 'loading'));
    if (!venueData()) retryVenues();
    return off;
  }, [retryVenues]);

  const update = useCallback((fn: (d: AppData) => AppData) => { dirty.current = true; setData((d) => fn(d)); }, []);
  const replaceAll = useCallback((d: AppData) => { dirty.current = true; setData(d); }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- venues: перечитать каталог после загрузки файлов заведений
  const products = useMemo(() => [...catalogProducts(), ...data.userProducts], [data.userProducts, venues]);
  // Общий справочник — в поиске товаров по ID (холодильник, корзина, дневник), но не в подборе и списках «Магазина»
  const map = useMemo(() => new Map([...referenceProducts(), ...cafeProducts(), ...products].map((p) => [p.id, p])), [products, venues]);
  const product = useCallback((id: string) => map.get(id), [map]);
  // «Всегда дома» → «Закончилось»: остаток в холодильнике для подсказок не считаем (человек сказал, что дома нет)
  const ctx = useCallback((): Ctx => {
    const now = new Date();
    const stock = recommendationStock(data, (id) => map.get(id), todayISO(now));
    // 1.46.0: готовое к еде из общего справочника, что есть дома, — тоже в подборе (только из дома, без покупки)
    const homeRef = homeReferenceProducts(stock);
    return { products: homeRef.length ? [...products, ...homeRef] : products, shopStores: data.settings.shopStores, profile: data.profile!, prefs: data.prefs, diary: data.diary, fridge: stock, portions: portionGrams(data.portionPrefs, (id) => map.get(id), data), habitsOff: data.habitsOff, today: todayISO(now), hour: now.getHours(), unavailable: unavailableSet(data, now), missing: missingPenalties(data, todayISO(now)) };
  }, [products, data]);
  const toast = useCallback((text: string, undo?: () => void, undoLabel?: string) => {
    const t = { id: Date.now() + Math.random(), text, undo, undoLabel };
    // Если только что что-то изменилось — сообщение покажем после успешной записи на устройство
    if (dirty.current) pendingToasts.current.push(t); else showToast(t);
  }, [showToast]);
  const inflight = useRef(new Map<string, number>());
  const commit = useCallback((fn: (d: AppData) => AppData, text = 'Записала', key?: string) => {
    const now = Date.now();
    // Двойное нажатие: второй вызов с тем же ключом игнорируем ещё до записи
    if (key) {
      const t = inflight.current.get(key);
      if ((t != null && now - t < DEDUPE_MS) || isDuplicate(data, key, now)) return;
      inflight.current.set(key, now);
    }
    const txId = uid();
    let undo: ((d: AppData) => AppData) | null = null;
    // 1.21.2: часть упаковки не из холодильника — один раз предложить «Остальное дома?» (без выдуманных запасов)
    const today = todayISO();
    const ask = leftoverAsk(data, fn(data), (id) => map.get(id), today);
    update((d) => {
      if (key && isDuplicate(d, key, now)) return d;
      const raw = fn(d);
      const t = transaction(d, ask ? markLeftoverAsked(raw, ask.productId, today) : raw, txId);
      undo = t.undo;
      return key ? rememberTx(t.next, key, now) : t.next;
    });
    // После отмены то же действие снова можно выполнить
    toast(text, () => { if (undo) { const u = undo; update((d) => (key ? forgetTx(u(d), key) : u(d))); if (key) inflight.current.delete(key); } });
    if (ask) {
      const p = map.get(ask.productId);
      if (p) toast(`Остальное дома? ${shortLeft(ask.name)}, около ${ask.grams} г`, () => { update((d) => keepLeftover(d, p, ask.grams, todayISO())); }, 'Да, дома');
    }
  }, [update, toast, data, map]);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const value: StoreValue = { data, update, replaceAll, conflict, resolveConflict, products, product, ctx, toast, toasts, dismiss, saveError, venues, retryVenues, commit };
  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

/** Короткое имя для сообщения: без бренда и уточнений в кавычках. */
function shortLeft(name: string): string {
  const n = name.split(/[«(,]/)[0].trim();
  return n.length > 40 ? `${n.slice(0, 38)}…` : n;
}

export function useStore() {
  const v = useContext(StoreCtx);
  if (!v) throw new Error('StoreProvider missing');
  return v;
}

export { loadData };
