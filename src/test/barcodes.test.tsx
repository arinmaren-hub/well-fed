// Штрихкоды, фаза 1: проверка кода, связи «код → товар», источники не смешиваются, отмена и возврат,
// CSV для мейнтейнера, резервная копия и миграция, ручной ввод в «Магазине» → запомнить → в корзину.
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { catalogProducts } from '../data/catalog';
import { BARCODE_FILES, bundledBarcodes } from '../data/barcodes';
import {
  applyCsvImport, checkCode, confirmMapping, findConflicts, gs1CheckDigit, mappingsToCsv, parseCsv, readBarcodeFile,
  readCsvImport, removeMapping, resolveCode, restoreMapping, sanitizeMappings, type BarcodeIndex, type BarcodeMapping,
} from '../domain/barcodes';
import { makeBackup, parseBackup } from '../domain/backup';
import { migrate } from '../domain/data';
import type { AppData, Product } from '../domain/types';
import { Shop } from '../screens/Shop';
import { testData } from './fixtures';

afterEach(() => cleanup());

const all = catalogProducts().filter((p) => !p.venue && p.packageWeight > 0 && p.availability !== 'discontinued');
const byId = new Map(catalogProducts().map((p) => [p.id, p]));
const product = (id: string) => byId.get(id);
const A = all[0], B = all[1];
/** Код с правильной контрольной цифрой */
const ean = (body12: string) => body12 + gs1CheckDigit(body12);
const C1 = ean('460677976210'); // 4606779762109
const C2 = ean('460000000001');
const W = ean('210010080149'); // внутренний код магазина (префикс 2)
const EMPTY: BarcodeIndex = { bundled: [], candidates: [] };
const NOW = '2026-12-10T12:00:00.000Z';
const m = (code: string, p: Product, source: BarcodeMapping['source'], extra: Partial<BarcodeMapping> = {}): BarcodeMapping => ({ code, productId: p.id, packageWeight: p.packageWeight, source, at: NOW, ...extra });

describe('Проверка кода', () => {
  it('EAN-13, UPC-A и GTIN-14 с ведущим нулём приводятся к одному виду', () => {
    expect(C1).toBe('4606779762109');
    expect(checkCode('4606779762109')).toEqual({ ok: true, code: C1, restricted: false, format: 'EAN-13' });
    expect(checkCode(' 4 606779 762109 ')).toMatchObject({ ok: true, code: C1 });
    expect(checkCode('0' + C1)).toMatchObject({ ok: true, code: C1 });
    const upc = '036000291452';
    expect(checkCode(upc)).toMatchObject({ ok: true, code: '0' + upc });
    expect(checkCode('96385074')).toMatchObject({ ok: true, format: 'EAN-8' });
  });
  it('ошибки: контрольная цифра, артикул вместо кода, таблица испортила число, буквы', () => {
    expect(checkCode('4606779762108')).toMatchObject({ ok: false, error: expect.stringMatching(/контрольная цифра/) });
    expect(checkCode('279012')).toMatchObject({ ok: false, error: expect.stringMatching(/артикул/) });
    expect(checkCode('1011791')).toMatchObject({ ok: false });
    expect(checkCode('4,60678E+12')).toMatchObject({ ok: false, error: expect.stringMatching(/таблицей/) });
    expect(checkCode('av-279012')).toMatchObject({ ok: false });
    expect(checkCode('14606779762106')).toMatchObject({ ok: false, error: expect.stringMatching(/транспортной/) });
    expect(checkCode('')).toMatchObject({ ok: false });
  });
  it('внутренние коды магазина отмечаются, вес из них не извлекается', () => {
    expect(checkCode(W)).toEqual({ ok: true, code: W, restricted: true, format: 'EAN-13' });
    expect(checkCode(C1)).toMatchObject({ restricted: false });
  });
});

describe('Что за товар', () => {
  it('подтверждённая связь находится сразу; без неё — незнакомый код', () => {
    expect(resolveCode(C1, [], EMPTY, product)).toEqual({ kind: 'unknown', suggestions: [] });
    const r = resolveCode(C1, [m(C1, A, 'confirmed')], EMPTY, product);
    expect(r).toMatchObject({ kind: 'match', product: { id: A.id } });
  });
  it('подсказка (candidate) никогда не срабатывает сама', () => {
    const idx: BarcodeIndex = { bundled: [], candidates: [m(C1, A, 'candidate')] };
    const r = resolveCode(C1, [m(C1, B, 'candidate')], idx, product);
    expect(r.kind).toBe('unknown');
    expect(r.kind === 'unknown' && r.suggestions.map((s) => s.product.id)).toEqual([B.id, A.id]);
  });
  it('данные магазина важнее общего списка, связь на устройстве важнее всего', () => {
    const idx: BarcodeIndex = { bundled: [m(C1, B, 'confirmed'), m(C1, A, 'retailer')], candidates: [] };
    // Разные товары в файлах приложения — не выбираем сами
    expect(resolveCode(C1, [], idx, product)).toMatchObject({ kind: 'unknown' });
    const one: BarcodeIndex = { bundled: [m(C1, A, 'confirmed'), m(C1, A, 'retailer')], candidates: [] };
    expect(resolveCode(C1, [], one, product)).toMatchObject({ kind: 'match', mapping: { source: 'retailer' } });
    expect(resolveCode(C1, [m(C1, B, 'confirmed')], idx, product)).toMatchObject({ kind: 'match', product: { id: B.id } });
  });
  it('другой вес упаковки в каталоге — связь не срабатывает, нужна новая проверка', () => {
    const r = resolveCode(C1, [m(C1, A, 'confirmed', { packageWeight: A.packageWeight + 50 })], EMPTY, product);
    expect(r).toMatchObject({ kind: 'stale', product: { id: A.id } });
    expect(resolveCode(C1, [{ ...m(C1, A, 'confirmed'), productId: 'av-0' }], EMPTY, product)).toMatchObject({ kind: 'stale', product: null });
  });
  it('отменённая на устройстве связь скрывает такую же из файла приложения', () => {
    const idx: BarcodeIndex = { bundled: [m(C1, A, 'confirmed')], candidates: [] };
    const d = removeMapping(testData(), C1, A.id, NOW);
    expect(resolveCode(C1, d.barcodes, idx, product).kind).toBe('unknown');
    const back = restoreMapping(d, C1, A.id, NOW);
    expect(back.barcodes).toEqual([]);
    expect(resolveCode(C1, back.barcodes, idx, product).kind).toBe('match');
  });
});

describe('Подтвердить, изменить, отменить, вернуть', () => {
  it('один код — один товар; прежняя связь не теряется и возвращается', () => {
    let d = confirmMapping(testData(), C1, A, NOW);
    d = confirmMapping(d, C2, A, NOW); // у товара может быть несколько кодов
    d = confirmMapping(d, C1, B, '2026-12-10T13:00:00.000Z');
    expect(resolveCode(C1, d.barcodes, EMPTY, product)).toMatchObject({ kind: 'match', product: { id: B.id } });
    expect(resolveCode(C2, d.barcodes, EMPTY, product)).toMatchObject({ kind: 'match', product: { id: A.id } });
    expect(d.barcodes!.find((x) => x.code === C1 && x.productId === A.id)?.removedAt).toBeTruthy();
    d = restoreMapping(d, C1, A.id, NOW);
    expect(resolveCode(C1, d.barcodes, EMPTY, product)).toMatchObject({ kind: 'match', product: { id: A.id } });
    expect(d.barcodes!.find((x) => x.code === C1 && x.productId === B.id)?.removedAt).toBeTruthy();
    d = removeMapping(d, C1, A.id, NOW);
    expect(resolveCode(C1, d.barcodes, EMPTY, product).kind).toBe('unknown');
  });
  it('связь хранит точный вариант упаковки и id товара, а не артикул', () => {
    const d = confirmMapping(testData(), C1, A, NOW);
    expect(d.barcodes).toEqual([{ code: C1, productId: A.id, packageWeight: A.packageWeight, source: 'confirmed', at: NOW, origin: 'device' }]);
  });
});

describe('CSV', () => {
  const head = 'barcode,product_id,package_weight,source,confirmed_at,note,product_name';
  it('выгрузка и загрузка дают те же связи', () => {
    const d = confirmMapping(confirmMapping(testData(), C1, A, NOW), C2, B, NOW);
    const csv = mappingsToCsv(d.barcodes!, product);
    expect(csv.split('\n')[0]).toBe(head);
    const imp = readCsvImport(csv, [], product, NOW);
    expect(imp.rejected).toEqual([]);
    expect(imp.accept.map((x) => [x.code, x.productId, x.packageWeight, x.source])).toEqual(
      d.barcodes!.map((x) => [x.code, x.productId, x.packageWeight, x.source]).sort((a, b) => String(a[1]).localeCompare(String(b[1]))));
    expect(readCsvImport(csv, d.barcodes, product, NOW)).toMatchObject({ accept: [], same: 2 });
  });
  it('отклоняет: другой вес, нет товара, нет источника, плохой код, один код у двух товаров', () => {
    const rows = [
      head,
      `${C1},${A.id},${A.packageWeight + 1},confirmed,,,`,
      `${C1},av-000000,100,confirmed,,,`,
      `${C1},${A.id},${A.packageWeight},,,,`,
      `4606779762108,${A.id},${A.packageWeight},confirmed,,,`,
      `${C2},${A.id},${A.packageWeight},confirmed,,,`,
      `${C2},${B.id},${B.packageWeight},retailer,,,`,
    ].join('\n');
    const imp = readCsvImport(rows, [], product, NOW);
    expect(imp.accept).toEqual([]);
    expect(imp.rejected.map((r) => r.line)).toEqual([2, 3, 4, 5, 6, 7]);
    expect(imp.rejected[0].reason).toMatch(/другой вариант упаковки/);
  });
  it('не перезаписывает молча связь на устройстве; подсказки хранятся отдельно и не срабатывают', () => {
    const d = confirmMapping(testData(), C1, A, NOW);
    const imp = readCsvImport([head, `${C1},${B.id},${B.packageWeight},confirmed,,,`, `${C2},${B.id},${B.packageWeight},candidate,,,`].join('\n'), d.barcodes, product, NOW);
    expect(imp.conflicts).toEqual([{ line: 2, code: C1, current: A.id, incoming: B.id }]);
    expect(imp.accept).toHaveLength(1);
    const next = applyCsvImport(d, imp);
    expect(resolveCode(C1, next.barcodes, EMPTY, product)).toMatchObject({ kind: 'match', product: { id: A.id } });
    expect(resolveCode(C2, next.barcodes, EMPTY, product)).toMatchObject({ kind: 'unknown', suggestions: [{ product: { id: B.id } }] });
  });
  it('точка с запятой, кавычки, BOM; формулы в ячейках обезврежены', () => {
    expect(parseCsv('﻿a;b\n"x;1";"he said ""hi"""\n')).toEqual([['a', 'b'], ['x;1', 'he said "hi"']]);
    const csv = mappingsToCsv([m(C1, A, 'confirmed', { note: '=HYPERLINK("x")' })], product);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });
});

describe('Резервная копия и миграция', () => {
  it('связи переживают копию и восстановление; повреждённые записи отбрасываются', () => {
    const d: AppData = { ...confirmMapping(testData(), C1, A, NOW), barcodes: [...confirmMapping(testData(), C1, A, NOW).barcodes!, { code: '123', productId: A.id } as never, { code: C2, productId: B.id, packageWeight: B.packageWeight, source: 'guess' } as never] };
    const r = parseBackup(JSON.stringify(makeBackup(d)));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.barcodes).toEqual([{ code: C1, productId: A.id, packageWeight: A.packageWeight, source: 'confirmed', at: NOW, origin: 'device' }]);
  });
  it('старые данные без штрихкодов загружаются как есть', () => {
    const d = migrate({ ...testData(), barcodes: undefined });
    expect('barcodes' in d && d.barcodes !== undefined).toBe(false);
    expect(migrate({ ...testData(), barcodes: 'испорчено' }).barcodes).toEqual([]);
  });
  it('при повреждении (код у двух товаров) остаётся более поздняя связь', () => {
    const out = sanitizeMappings([m(C1, A, 'confirmed', { at: '2026-12-01' }), m(C1, B, 'confirmed', { at: '2026-12-05' })]);
    expect(out.map((x) => x.productId)).toEqual([B.id]);
  });
});

describe('Файлы штрихкодов в приложении', () => {
  it('три источника в отдельных файлах, все строки проверены по каталогу', () => {
    const sources = BARCODE_FILES.map((f) => (f as { source: string }).source);
    expect(sources).toEqual(['retailer', 'confirmed', 'candidate']);
    for (const f of BARCODE_FILES) expect(readBarcodeFile(f, product).errors).toEqual([]);
    const idx = bundledBarcodes(product);
    expect(findConflicts(idx.bundled).filter((c) => idx.bundled.some((x) => x.source === 'retailer' && x.code === c.code))).toEqual([]);
  });
  it('файл с ошибкой ловится', () => {
    const bad = { schemaVersion: 1, store: 'azbuka', source: 'confirmed', provenance: '', generatedAt: null, mappings: [{ code: C1, productId: A.id, packageWeight: A.packageWeight + 1 }, { code: C2, productId: 'av-0', packageWeight: 1 }] };
    expect(readBarcodeFile(bad, product).errors).toHaveLength(2);
  });
});

describe('Магазин: ввести код → выбрать товар → запомнить → в корзину', () => {
  let store!: ReturnType<typeof useStore>;
  function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
  const enter = (code: string) => {
    fireEvent.change(screen.getByLabelText(/Цифры под штрихкодом/), { target: { value: code } });
    fireEvent.click(screen.getByRole('button', { name: 'Найти' }));
  };

  it('незнакомый код запоминается только после выбора товара; повторный ввод находит сразу', async () => {
    render(<StoreProvider initial={testData()}><Probe /><Shop go={() => undefined} /></StoreProvider>);
    const searchBefore = screen.getByPlaceholderText('Сырники, лосось, лазанья…');
    fireEvent.click(screen.getByRole('button', { name: 'Найти по штрихкоду' }));
    enter('4606779762108');
    expect(screen.getByRole('alert').textContent).toMatch(/контрольная цифра/);
    enter(C1);
    expect(screen.getByText(/Код пока незнаком/)).toBeTruthy();
    expect(store.data.barcodes ?? []).toEqual([]);
    fireEvent.change(screen.getByPlaceholderText('Название с упаковки'), { target: { value: A.name.split(/[,«]/)[0] } });
    const dialog = screen.getAllByRole('dialog').at(-1)!;
    const row = within(dialog).getAllByRole('button').find((b) => b.querySelector('.name') && b.textContent?.includes(String(A.packageWeight)));
    fireEvent.click(row!);
    const confirm = screen.getByTestId('barcode-confirm');
    expect(confirm.textContent).toContain(String(A.packageWeight));
    await act(async () => { fireEvent.click(within(confirm).getByRole('button', { name: 'Запомнить и в корзину' })); });
    expect(store.data.barcodes).toHaveLength(1);
    expect(store.data.barcodes![0]).toMatchObject({ code: C1, source: 'confirmed' });
    expect(store.data.cart?.map((l) => l.productId)).toEqual([store.data.barcodes![0].productId]);
    // Обычный поиск не изменился
    expect(screen.getByPlaceholderText('Сырники, лосось, лазанья…')).toBe(searchBefore);
    fireEvent.click(screen.getByRole('button', { name: 'Найти по штрихкоду' }));
    enter(C1);
    expect(screen.getByTestId('barcode-match')).toBeTruthy();
    await act(async () => { fireEvent.click(within(screen.getByTestId('barcode-match')).getByRole('button', { name: 'В корзину' })); });
    expect(store.data.cart?.[0].packs).toBe(2);
  });
});
