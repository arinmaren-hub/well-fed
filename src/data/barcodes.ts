// Штрихкоды, поставляемые вместе с приложением. Три отдельных файла по источнику: данные сети,
// проверенные мейнтейнером, непроверенные подсказки. Пополняются скриптом scripts/barcodes-build.mjs из CSV.
import retailer from './barcodes/azbuka-retailer.json';
import confirmed from './barcodes/azbuka-confirmed.json';
import candidate from './barcodes/azbuka-candidate.json';
import { readBarcodeFile, type BarcodeIndex } from '../domain/barcodes';
import type { Product } from '../domain/types';

export const BARCODE_FILES: readonly unknown[] = [retailer, confirmed, candidate];

let cached: { key: unknown; index: BarcodeIndex } | null = null;

/** Связи из файлов приложения. Строки с ошибками (нет товара, другой вес) пропускаются: тест не даёт их выпустить. */
export function bundledBarcodes(product: (id: string) => Product | undefined): BarcodeIndex {
  if (cached && cached.key === product) return cached.index;
  const all = BARCODE_FILES.flatMap((f) => readBarcodeFile(f, product).mappings);
  const index = { bundled: all.filter((m) => m.source !== 'candidate'), candidates: all.filter((m) => m.source === 'candidate') };
  cached = { key: product, index };
  return index;
}
