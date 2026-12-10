import 'fake-indexeddb/auto';

// Каталоги заведений в приложении грузятся отдельными файлами (fetch); в тестах подключаем их напрямую.
import vitStore from '../data/stores/vkusnoitochka.json';
import karStore from '../data/stores/karavaevy.json';
import vitMenu from '../data/venues/vkusnoitochka-msk.json';
import karMenu from '../data/venues/karavaevy-msk.json';
import skuratov from '../data/venues/skuratov-msk.json';
import { setVenueData } from '../data/venueRegistry';
import type { StoreCatalog } from '../domain/types';
setVenueData({ stores: [vitStore as StoreCatalog, karStore as StoreCatalog], chains: [vitMenu, karMenu], cafes: [skuratov] });

// 1.21.1: выученное время приёмов — глобальное, как начало суток: после каждого теста сбрасываем, чтобы тесты не влияли друг на друга
import { afterEach } from 'vitest';
import { setActiveWindows } from '../domain/mealTiming';
afterEach(() => setActiveWindows(null));
