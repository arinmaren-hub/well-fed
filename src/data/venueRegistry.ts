// Каталоги кафе и ресторанов вынесены из основного JS-бандла в отдельные JSON-файлы.
// Vite кладёт их в assets/ с хешем содержимого в имени (версионирование), сервис-воркер
// кэширует их вместе с приложением, поэтому после первой загрузки всё работает офлайн.
import vitStoreUrl from './stores/vkusnoitochka.json?url';
import karStoreUrl from './stores/karavaevy.json?url';
import m2StoreUrl from './stores/m2.json?url';
import smStoreUrl from './stores/sentimenti.json?url';
import vitMenuUrl from './venues/vkusnoitochka-msk.json?url';
import karMenuUrl from './venues/karavaevy-msk.json?url';
import m2MenuUrl from './venues/m2-msk.json?url';
import smMenuUrl from './venues/sentimenti-msk.json?url';
import skuratovMenuUrl from './venues/skuratov-msk.json?url';
import type { StoreCatalog } from '../domain/types';

export interface VenueFiles {
  /** Блюда заведений как «товары» каталога (участвуют в подборе и рационах) */
  stores: StoreCatalog[];
  /** Меню сетей и ресторанов («Вкусно — и точка», «Братья Караваевы», «М2 Органик Клуб», Senti Menti) */
  chains: unknown[];
  /** Меню кофеен (Skuratov) */
  cafes: unknown[];
}

export const VENUE_FILE_URLS = { stores: [vitStoreUrl, karStoreUrl, m2StoreUrl, smStoreUrl], chains: [vitMenuUrl, karMenuUrl, m2MenuUrl, smMenuUrl], cafes: [skuratovMenuUrl] };

let loaded: VenueFiles | null = null;
let pending: Promise<VenueFiles> | null = null;
const listeners = new Set<() => void>();

export const venueData = () => loaded;

export function setVenueData(v: VenueFiles | null) {
  loaded = v;
  listeners.forEach((f) => f());
}

export function onVenueData(f: () => void) {
  listeners.add(f);
  return () => { listeners.delete(f); };
}

async function getJSON(url: string): Promise<unknown> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status} для ${url}`);
  return r.json();
}

/** Загружает каталоги заведений (один раз; при ошибке можно повторить). */
export function loadVenueData(): Promise<VenueFiles> {
  if (loaded) return Promise.resolve(loaded);
  if (!pending) {
    const all = (urls: string[]) => Promise.all(urls.map(getJSON));
    pending = Promise.all([all(VENUE_FILE_URLS.stores), all(VENUE_FILE_URLS.chains), all(VENUE_FILE_URLS.cafes)])
      .then(([stores, chains, cafes]) => {
        const v: VenueFiles = { stores: stores as StoreCatalog[], chains, cafes };
        setVenueData(v);
        return v;
      })
      .finally(() => { pending = null; });
  }
  return pending;
}
