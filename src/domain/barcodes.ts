// Штрихкоды товаров: проверка кода, сопоставление «код → товар каталога», CSV для мейнтейнера.
// Модуль без зависимостей во время выполнения (только типы): его же использует scripts/barcodes-build.mjs.
//
// Правила (Арина, 2026-12-10):
// - Никогда не угадываем: код связывается с товаром только по явному подтверждению или из проверенного файла.
// - Артикул Азбуки (SKU, id «av-279012») и штрихкод (EAN/GTIN) — разные вещи и хранятся раздельно.
// - Один код = один товар и один вариант упаковки. У товара может быть несколько кодов.
//   Разные упаковки (300 г и 600 г) — разные товары каталога; что у них общий код, не предполагаем.
// - Три источника не смешиваются: 'retailer' (официальные данные сети), 'confirmed' (подтверждено человеком),
//   'candidate' (непроверенная подсказка: никогда не срабатывает сама, только предлагается).
// - Внутренние коды магазина (префиксы 20–29 и т. п.) сохраняются только как точное совпадение всего кода.
//   Формат весовых кодов Азбуки не проверен, поэтому вес из кода не извлекаем.

import type { AppData, Product } from './types';

export type BarcodeSource = 'retailer' | 'confirmed' | 'candidate';
export const BARCODE_SOURCES: readonly BarcodeSource[] = ['retailer', 'confirmed', 'candidate'];

export const SOURCE_LABEL: Record<BarcodeSource, string> = {
  retailer: 'данные магазина',
  confirmed: 'подтверждено',
  candidate: 'не проверено',
};

export interface BarcodeMapping {
  /** Нормализованный код: только цифры, EAN-8 или GTIN-13 (UPC-A и GTIN-14 с ведущим нулём приводятся к 13 цифрам) */
  code: string;
  /** Постоянный id товара в каталоге (например, av-279012). Это не штрихкод. */
  productId: string;
  /** Вес (объём) упаковки товара на момент подтверждения: точный вариант упаковки */
  packageWeight: number;
  source: BarcodeSource;
  /** Когда подтверждено или загружено (ISO) */
  at: string;
  /** Откуда: 'device' (на этом устройстве), 'import' (из CSV), 'bundled' (из файла приложения) */
  origin?: 'device' | 'import' | 'bundled';
  note?: string;
  /** Связь отменена человеком (можно вернуть). Отменённая связь скрывает такую же связь из файла приложения. */
  removedAt?: string;
}

/** Файл с кодами, поставляемый вместе с приложением (src/data/barcodes/*.json) */
export interface BarcodeFile {
  schemaVersion: 1;
  store: string;
  source: BarcodeSource;
  /** Откуда данные: кто прислал, когда, каким способом проверено */
  provenance: string;
  generatedAt: string | null;
  mappings: { code: string; productId: string; packageWeight: number; note?: string }[];
}

// ---------------------------------------------------------------- коды

export type CodeCheck =
  | { ok: true; code: string; restricted: boolean; format: 'EAN-8' | 'EAN-13' }
  | { ok: false; error: string };

/** Контрольная цифра GS1 (mod 10) для кода без последней цифры */
export function gs1CheckDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const d = body.charCodeAt(body.length - 1 - i) - 48;
    sum += i % 2 === 0 ? d * 3 : d;
  }
  return (10 - (sum % 10)) % 10;
}

/**
 * Проверяет и нормализует введённый или отсканированный код.
 * Принимает EAN-8, UPC-A (12), EAN-13, GTIN-14 с ведущим нулём. Пробелы и дефисы игнорируются.
 */
export function checkCode(input: string): CodeCheck {
  const raw = String(input ?? '').trim();
  if (!raw) return { ok: false, error: 'Введите цифры штрихкода.' };
  if (/e\+?\d/i.test(raw) || /[.,]\d/.test(raw)) return { ok: false, error: 'Код испорчен таблицей (вид 4,6E+12). Сохраните столбец как текст.' };
  const s = raw.replace(/[\s-]/g, '');
  if (!/^\d+$/.test(s)) return { ok: false, error: 'В штрихкоде только цифры.' };
  let code: string;
  if (s.length === 8 || s.length === 13) code = s;
  else if (s.length === 12) code = '0' + s; // UPC-A — это GTIN-13 с ведущим нулём
  else if (s.length === 14 && s[0] === '0') code = s.slice(1);
  else if (s.length === 14) return { ok: false, error: 'Это код транспортной упаковки (GTIN-14), а не товара на полке.' };
  else if (s.length <= 7) return { ok: false, error: 'Слишком короткий. Возможно, это артикул магазина, а не штрихкод.' };
  else return { ok: false, error: `Штрихкод товара — 8 или 13 цифр, а здесь ${s.length}.` };
  if (gs1CheckDigit(code.slice(0, -1)) !== Number(code.at(-1))) return { ok: false, error: 'Не сходится контрольная цифра. Проверьте, все ли цифры введены верно.' };
  return { ok: true, code, restricted: isRestricted(code), format: code.length === 8 ? 'EAN-8' : 'EAN-13' };
}

/**
 * Внутренний код магазина (не глобальный GTIN): EAN-13 с префиксом 20–29 или 02x/04x (UPC 2xx/4xx), EAN-8 с 0 или 2.
 * Такие коды магазин печатает сам (часто весовые). Действуют только в этой сети и могут меняться.
 */
export function isRestricted(code: string): boolean {
  if (code.length === 8) return code[0] === '0' || code[0] === '2';
  return code[0] === '2' || code.startsWith('02') || code.startsWith('04');
}

/** Артикул товара Азбуки из id каталога: «av-279012» → «279012». Это не штрихкод. */
export const skuOf = (productId: string): string | null => (/^av-(\d+)$/.exec(productId)?.[1] ?? null);

// ---------------------------------------------------------------- поиск по коду

export interface BarcodeIndex {
  /** Проверенные связи из файлов приложения: данные магазина важнее подтверждённых мейнтейнером */
  bundled: BarcodeMapping[];
  /** Непроверенные подсказки из файлов приложения */
  candidates: BarcodeMapping[];
}

export type Resolution =
  | { kind: 'match'; mapping: BarcodeMapping; product: Product }
  /** Код знаком, но у товара в каталоге теперь другой вес упаковки или товара нет: нужна новая проверка */
  | { kind: 'stale'; mapping: BarcodeMapping; product: Product | null; reason: string }
  | { kind: 'unknown'; suggestions: { mapping: BarcodeMapping; product: Product }[] };

const active = (m: BarcodeMapping) => !m.removedAt;

/**
 * Что это за товар. Порядок: связь на этом устройстве → данные магазина → общий проверенный список.
 * Подсказки ('candidate') никогда не дают совпадения сами, только список «возможно, это…».
 */
export function resolveCode(code: string, local: BarcodeMapping[] | undefined, index: BarcodeIndex, product: (id: string) => Product | undefined): Resolution {
  const mine = (local ?? []).filter((m) => m.code === code);
  const rejected = new Set(mine.filter((m) => m.removedAt).map((m) => m.productId));
  const verified = (m: BarcodeMapping) => m.source !== 'candidate';
  const shared = [
    ...index.bundled.filter((m) => m.code === code && m.source === 'retailer' && !rejected.has(m.productId)),
    ...index.bundled.filter((m) => m.code === code && m.source === 'confirmed' && !rejected.has(m.productId)),
  ];
  const own = mine.find((m) => active(m) && verified(m));
  // Файлы приложения называют для кода разные товары: не выбираем сами, предлагаем на выбор
  if (!own && new Set(shared.map((m) => m.productId)).size > 1) {
    const seen = new Set<string>();
    const suggestions = shared.flatMap((m) => { const p = product(m.productId); if (!p || seen.has(p.id)) return []; seen.add(p.id); return [{ mapping: m, product: p }]; });
    return { kind: 'unknown', suggestions };
  }
  const hit = own ?? shared[0];
  if (hit) {
    const p = product(hit.productId);
    if (!p) return { kind: 'stale', mapping: hit, product: null, reason: 'Этого товара больше нет в каталоге.' };
    if (p.availability === 'discontinued') return { kind: 'stale', mapping: hit, product: p, reason: 'Товар снят с продажи.' };
    if (p.packageWeight !== hit.packageWeight) return { kind: 'stale', mapping: hit, product: p, reason: `Код подтверждали для упаковки ${hit.packageWeight}, а в каталоге теперь ${p.packageWeight}. Проверьте вес на упаковке.` };
    return { kind: 'match', mapping: hit, product: p };
  }
  const seen = new Set<string>();
  const suggestions: { mapping: BarcodeMapping; product: Product }[] = [];
  for (const m of [...mine.filter((x) => active(x) && x.source === 'candidate'), ...index.candidates.filter((x) => x.code === code)]) {
    const p = product(m.productId);
    if (!p || seen.has(p.id) || rejected.has(p.id) || p.packageWeight !== m.packageWeight) continue;
    seen.add(p.id);
    suggestions.push({ mapping: m, product: p });
  }
  return { kind: 'unknown', suggestions };
}

// ---------------------------------------------------------------- изменения (чистые функции над AppData)

/** Действующие проверенные связи кода на устройстве (кроме указанного товара) помечаются отменёнными. */
const retireOthers = (list: BarcodeMapping[], code: string, keepId: string, at: string) =>
  list.map((m) => (m.code === code && m.productId !== keepId && !m.removedAt && m.source !== 'candidate' ? { ...m, removedAt: at } : m));

/**
 * Подтвердить: этот код — этот товар в этой упаковке. Прежняя связь кода на устройстве не удаляется,
 * а помечается отменённой: её можно вернуть.
 */
export function confirmMapping(d: AppData, code: string, p: Product, at: string, note?: string): AppData {
  const list = retireOthers(d.barcodes ?? [], code, p.id, at).filter((m) => !(m.code === code && m.productId === p.id));
  const m: BarcodeMapping = { code, productId: p.id, packageWeight: p.packageWeight, source: 'confirmed', at, origin: 'device', ...(note ? { note } : {}) };
  return { ...d, barcodes: [...list, m] };
}

/**
 * Убрать связь кода с товаром. На устройстве остаётся отметка «отменено» (её можно вернуть):
 * она же скрывает такую же связь из файла приложения.
 */
export function removeMapping(d: AppData, code: string, productId: string, at: string): AppData {
  const list = d.barcodes ?? [];
  const own = list.find((m) => m.code === code && m.productId === productId);
  if (own) return { ...d, barcodes: list.map((m) => (m === own ? { ...m, removedAt: at } : m)) };
  // Связь из файла приложения: запоминаем только отказ (вес 0 = своей связи не было)
  return { ...d, barcodes: [...list, { code, productId, packageWeight: 0, source: 'confirmed', at, origin: 'device', removedAt: at }] };
}

/**
 * Вернуть отменённую связь. Другая действующая связь того же кода на устройстве становится отменённой
 * (один код — один товар). Отметка, которая только скрывала связь из файла приложения, удаляется.
 */
export function restoreMapping(d: AppData, code: string, productId: string, at: string): AppData {
  const list = d.barcodes ?? [];
  const target = list.find((m) => m.code === code && m.productId === productId && m.removedAt);
  if (!target) return d;
  if (target.packageWeight === 0) return { ...d, barcodes: list.filter((m) => m !== target) };
  const { removedAt: _r, ...back } = target;
  const others = target.source === 'candidate' ? list : retireOthers(list, code, productId, at);
  return { ...d, barcodes: others.map((m) => (m.code === code && m.productId === productId ? back : m)) };
}

// ---------------------------------------------------------------- проверка данных (резервные копии, миграции)

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** Отбрасывает повреждённые записи и оставляет одну запись на пару «код + товар». Ничего не угадывает. */
export function sanitizeMappings(raw: unknown): BarcodeMapping[] {
  if (!Array.isArray(raw)) return [];
  const out = new Map<string, BarcodeMapping>();
  for (const x of raw) {
    if (!isObj(x)) continue;
    const c = checkCode(String(x.code ?? ''));
    if (!c.ok || c.code !== x.code) continue;
    if (typeof x.productId !== 'string' || !x.productId) continue;
    const w = Number(x.packageWeight);
    const removedAt = typeof x.removedAt === 'string' ? x.removedAt : undefined;
    if (!Number.isFinite(w) || w < 0 || (w === 0 && !removedAt)) continue;
    const source = BARCODE_SOURCES.includes(x.source as BarcodeSource) ? (x.source as BarcodeSource) : null;
    if (!source) continue;
    // Поля, которых эта версия не знает (из более новой), сохраняем; известные — только проверенные значения
    const { code: _c, productId: _p, packageWeight: _w, source: _s, at: _a, origin: _o, note: _n, removedAt: _r, ...rest } = x;
    const m: BarcodeMapping = {
      ...rest,
      code: c.code, productId: x.productId, packageWeight: w, source, at: typeof x.at === 'string' ? x.at : '',
      ...(x.origin === 'device' || x.origin === 'import' || x.origin === 'bundled' ? { origin: x.origin } : {}),
      ...(typeof x.note === 'string' && x.note ? { note: x.note.slice(0, 200) } : {}),
      ...(removedAt ? { removedAt } : {}),
    };
    out.set(`${m.code}|${m.productId}`, m);
  }
  // Один код — один действующий проверенный товар: при повреждении (два разных) оставляем более позднюю связь
  const byCode = new Map<string, BarcodeMapping>();
  for (const m of out.values()) {
    if (m.removedAt || m.source === 'candidate') continue;
    const o = byCode.get(m.code);
    if (!o || m.at > o.at) byCode.set(m.code, m);
  }
  return [...out.values()].filter((m) => m.removedAt || m.source === 'candidate' || byCode.get(m.code) === m);
}

/** Проверка файла с кодами из приложения. Возвращает годные связи и ошибки по строкам (для теста и скрипта сборки). */
export function readBarcodeFile(f: unknown, product: (id: string) => Product | undefined): { mappings: BarcodeMapping[]; errors: string[] } {
  const errors: string[] = [];
  if (!isObj(f) || f.schemaVersion !== 1 || !BARCODE_SOURCES.includes(f.source as BarcodeSource) || !Array.isArray(f.mappings)) return { mappings: [], errors: ['Файл кодов повреждён.'] };
  const source = f.source as BarcodeSource;
  const mappings: BarcodeMapping[] = [];
  const codes = new Map<string, string>();
  (f.mappings as unknown[]).forEach((x, i) => {
    const r = isObj(x) ? x : {};
    const c = checkCode(String(r.code ?? ''));
    const id = String(r.productId ?? '');
    const p = product(id);
    const w = Number(r.packageWeight);
    if (!c.ok) { errors.push(`#${i + 1} ${r.code}: ${c.error}`); return; }
    if (!p) { errors.push(`#${i + 1} ${c.code}: нет товара ${id}`); return; }
    if (w !== p.packageWeight) { errors.push(`#${i + 1} ${c.code}: вес ${w}, а у ${id} в каталоге ${p.packageWeight}`); return; }
    const prev = codes.get(c.code);
    if (prev && prev !== id && source !== 'candidate') { errors.push(`#${i + 1} ${c.code}: тот же код уже у ${prev}`); return; }
    codes.set(c.code, id);
    mappings.push({ code: c.code, productId: id, packageWeight: w, source, at: String(f.generatedAt ?? ''), origin: 'bundled', ...(typeof r.note === 'string' && r.note ? { note: r.note } : {}) });
  });
  return { mappings, errors };
}

/** Связи, где проверенные источники называют для одного кода разные товары (для мейнтейнера). */
export function findConflicts(all: BarcodeMapping[]): { code: string; productIds: string[] }[] {
  const by = new Map<string, Set<string>>();
  for (const m of all) if (!m.removedAt && m.source !== 'candidate') by.set(m.code, (by.get(m.code) ?? new Set()).add(m.productId));
  return [...by.entries()].filter(([, s]) => s.size > 1).map(([code, s]) => ({ code, productIds: [...s] }));
}

// ---------------------------------------------------------------- CSV

export const CSV_COLUMNS = ['barcode', 'product_id', 'package_weight', 'source', 'confirmed_at', 'note', 'product_name'] as const;

const csvCell = (v: string) => (/[",;\n\r]/.test(v) || /^[=+\-@]/.test(v) ? `"${(/^[=+\-@]/.test(v) ? "'" : '') + v.replace(/"/g, '""')}"` : v);

/** CSV для мейнтейнера: действующие связи с устройства. product_name — только для чтения человеком. */
export function mappingsToCsv(list: BarcodeMapping[], product: (id: string) => Product | undefined): string {
  const rows = list.filter(active).sort((a, b) => a.productId.localeCompare(b.productId) || a.code.localeCompare(b.code))
    .map((m) => [m.code, m.productId, String(m.packageWeight), m.source, m.at, m.note ?? '', product(m.productId)?.name ?? ''].map(csvCell).join(','));
  return [CSV_COLUMNS.join(','), ...rows].join('\n') + '\n';
}

/** Разбор CSV (запятая или точка с запятой, кавычки по RFC 4180). */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, '');
  const firstLine = t.split(/\r?\n/, 1)[0] ?? '';
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

export interface CsvImport {
  /** Новые и изменённые связи, готовые к добавлению */
  accept: BarcodeMapping[];
  /** Уже есть точно такие же */
  same: number;
  /** Строки с ошибками: номер строки файла и причина */
  rejected: { line: number; reason: string }[];
  /** Код уже связан на устройстве с другим товаром: не перезаписываем молча */
  conflicts: { line: number; code: string; current: string; incoming: string }[];
}

/**
 * Проверка CSV перед импортом. Ничего не угадывает: нет товара, другой вес упаковки, нет источника,
 * испорченный код — строка отклоняется с причиной.
 */
export function readCsvImport(text: string, local: BarcodeMapping[] | undefined, product: (id: string) => Product | undefined, now: string): CsvImport {
  const res: CsvImport = { accept: [], same: 0, rejected: [], conflicts: [] };
  const rows = parseCsv(text);
  if (!rows.length) { res.rejected.push({ line: 1, reason: 'Файл пустой.' }); return res; }
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (n: string) => head.indexOf(n);
  const missing = ['barcode', 'product_id', 'package_weight', 'source'].filter((n) => col(n) < 0);
  if (missing.length) { res.rejected.push({ line: 1, reason: `Нет столбцов: ${missing.join(', ')}.` }); return res; }
  const get = (r: string[], n: string) => (col(n) >= 0 ? (r[col(n)] ?? '').trim() : '');

  // 1. Каждая строка сама по себе
  const good: { line: number; m: BarcodeMapping }[] = [];
  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    const c = checkCode(get(r, 'barcode'));
    if (!c.ok) { res.rejected.push({ line, reason: c.error }); return; }
    const id = get(r, 'product_id');
    const p = product(id);
    if (!p) { res.rejected.push({ line, reason: `Нет товара «${id || 'пусто'}» в каталоге.` }); return; }
    const w = Number(get(r, 'package_weight').replace(',', '.'));
    if (!Number.isFinite(w) || w !== p.packageWeight) { res.rejected.push({ line, reason: `Вес упаковки ${get(r, 'package_weight') || 'не указан'}, а у товара ${p.packageWeight}: это другой вариант упаковки.` }); return; }
    const source = get(r, 'source') as BarcodeSource;
    if (!BARCODE_SOURCES.includes(source)) { res.rejected.push({ line, reason: 'Источник должен быть retailer, confirmed или candidate.' }); return; }
    const note = get(r, 'note');
    const at = get(r, 'confirmed_at');
    good.push({ line, m: { code: c.code, productId: id, packageWeight: w, source, at: /^\d{4}-\d{2}-\d{2}/.test(at) ? at : now, origin: 'import', ...(note ? { note: note.slice(0, 200) } : {}) } });
  });

  // 2. Один код у разных товаров внутри файла (кроме подсказок) — отклоняем все такие строки: не выбираем сами
  const ids = new Map<string, Set<string>>();
  for (const { m } of good) if (m.source !== 'candidate') ids.set(m.code, (ids.get(m.code) ?? new Set()).add(m.productId));
  const seen = new Set<string>();
  const current = new Map((local ?? []).filter((m) => active(m) && m.source !== 'candidate').map((m) => [m.code, m]));
  for (const { line, m } of good) {
    if (m.source !== 'candidate' && (ids.get(m.code)?.size ?? 0) > 1) { res.rejected.push({ line, reason: 'Этот код в файле указан у разных товаров.' }); continue; }
    const key = `${m.code}|${m.productId}|${m.source}`;
    if (seen.has(key)) { res.same++; continue; }
    seen.add(key);
    const cur = current.get(m.code);
    if (m.source !== 'candidate' && cur && cur.productId !== m.productId) { res.conflicts.push({ line, code: m.code, current: cur.productId, incoming: m.productId }); continue; }
    if ((local ?? []).some((x) => active(x) && x.code === m.code && x.productId === m.productId && x.source === m.source && x.packageWeight === m.packageWeight)) { res.same++; continue; }
    res.accept.push(m);
  }
  res.rejected.sort((a, b) => a.line - b.line);
  return res;
}

/** Применить проверенный импорт: принятые связи добавляются, прежняя отметка «отменено» для той же пары снимается. */
export function applyCsvImport(d: AppData, imp: CsvImport): AppData {
  const keys = new Set(imp.accept.map((m) => `${m.code}|${m.productId}`));
  const codes = new Set(imp.accept.filter((m) => m.source !== 'candidate').map((m) => m.code));
  const rest = (d.barcodes ?? []).filter((m) => !keys.has(`${m.code}|${m.productId}`) && !(codes.has(m.code) && !m.removedAt && m.source !== 'candidate'));
  return { ...d, barcodes: [...rest, ...imp.accept] };
}
