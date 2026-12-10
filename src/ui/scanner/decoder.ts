// Декодер штрихкодов: zxing-wasm, файл .wasm лежит в сборке приложения (не CDN) и кешируется service worker,
// поэтому сканер работает без интернета. Загружается только когда открыли сканер.
// Кадры камеры никуда не отправляются и не сохраняются: декодер получает пиксели и возвращает текст.
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

export type Decode = (img: ImageData) => Promise<string[]>;

let ready: Promise<Decode> | null = null;

/** Только товарные коды: EAN-13, EAN-8, UPC-A. UPC-E не берём: у нас его нет, а 8 цифр путаются с EAN-8. */
export function loadDecoder(): Promise<Decode> {
  if (!ready) {
    ready = (async () => {
      const z = await import('zxing-wasm/reader');
      z.prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) } });
      await z.getZXingModule();
      return async (img: ImageData) => {
        const res = await z.readBarcodesFromImageData(img, { formats: ['EAN13', 'EAN8', 'UPCA'], tryHarder: true, tryRotate: true, tryInvert: false, maxNumberOfSymbols: 1 });
        return res.filter((r) => r.isValid && r.text).map((r) => r.text);
      };
    })();
    ready.catch(() => { ready = null; });
  }
  return ready;
}
