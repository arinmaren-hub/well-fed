import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { catalogProducts } from '../data/catalog';
import { todayISO } from '../domain/dates';
import type { AppData, Product } from '../domain/types';
import { loadData, saveData } from '../db/storage';
import type { Ctx } from '../recommend/engine';

interface Toast { id: number; text: string; undo?: () => void }

interface StoreValue {
  data: AppData;
  update: (fn: (d: AppData) => AppData) => void;
  replaceAll: (d: AppData) => void;
  products: Product[];
  product: (id: string) => Product | undefined;
  ctx: () => Ctx;
  toast: (text: string, undo?: () => void) => void;
  toasts: Toast[];
  dismiss: (id: number) => void;
  saveError: boolean;
}

const StoreCtx = createContext<StoreValue | null>(null);

export function StoreProvider({ initial, children }: { initial: AppData; children: ReactNode }) {
  const [data, setData] = useState(initial);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [saveError, setSaveError] = useState(false);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = setTimeout(() => {
      saveData(data).then(() => setSaveError(false)).catch((e) => { console.error(e); setSaveError(true); });
    }, 120);
    return () => clearTimeout(t);
  }, [data]);

  // Сохраняем и при сворачивании приложения
  useEffect(() => {
    const h = () => { if (document.visibilityState === 'hidden') void saveData(data); };
    document.addEventListener('visibilitychange', h);
    return () => document.removeEventListener('visibilitychange', h);
  }, [data]);

  const update = useCallback((fn: (d: AppData) => AppData) => setData((d) => fn(d)), []);
  const products = useMemo(() => [...catalogProducts(), ...data.userProducts], [data.userProducts]);
  const map = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const product = useCallback((id: string) => map.get(id), [map]);
  const ctx = useCallback((): Ctx => {
    const now = new Date();
    return { products, profile: data.profile!, prefs: data.prefs, diary: data.diary, fridge: data.fridge, today: todayISO(now), hour: now.getHours() };
  }, [products, data]);
  const toast = useCallback((text: string, undo?: () => void) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-1), { id, text, undo }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), undo ? 6000 : 3500);
  }, []);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const value: StoreValue = { data, update, replaceAll: setData, products, product, ctx, toast, toasts, dismiss, saveError };
  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

export function useStore() {
  const v = useContext(StoreCtx);
  if (!v) throw new Error('StoreProvider missing');
  return v;
}

export { loadData };
