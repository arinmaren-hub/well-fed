#!/usr/bin/env node
// Мейнтейнер: добавить проверенные штрихкоды из CSV (выгрузка «Настройки → Штрихкоды») в файлы приложения.
//   node scripts/barcodes-build.mjs путь/к/файлу.csv [--source confirmed|retailer|candidate] [--provenance "откуда"] [--dry]
// Каждый источник пишется в свой файл src/data/barcodes/azbuka-<source>.json и не смешивается с другими.
// Правила те же, что в приложении (src/domain/barcodes.ts): нет товара, другой вес упаковки, плохой код,
// один код у разных товаров — строка не попадает, причина печатается. Строки другого источника пропускаются.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readCsvImport, readBarcodeFile } from '../src/domain/barcodes.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const csvPath = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
const source = opt('--source') ?? 'confirmed';
if (!csvPath || !['confirmed', 'retailer', 'candidate'].includes(source)) {
  console.error('Использование: node scripts/barcodes-build.mjs файл.csv [--source confirmed|retailer|candidate] [--provenance "…"] [--dry]');
  process.exit(2);
}
const catalog = JSON.parse(readFileSync(join(root, 'src/data/stores/azbuka.json'), 'utf8'));
const byId = new Map(catalog.products.map((p) => [p.id, p]));
const product = (id) => byId.get(id);
const filePath = join(root, `src/data/barcodes/azbuka-${source}.json`);
const file = JSON.parse(readFileSync(filePath, 'utf8'));
const existing = readBarcodeFile(file, product);
if (existing.errors.length) { console.error('В текущем файле ошибки:\n' + existing.errors.join('\n')); process.exit(1); }

const now = new Date().toISOString().slice(0, 10);
const imp = readCsvImport(readFileSync(csvPath, 'utf8'), existing.mappings, product, now);
const wrongSource = imp.accept.filter((m) => m.source !== source);
const add = imp.accept.filter((m) => m.source === source);
for (const r of imp.rejected) console.log(`строка ${r.line}: пропущена — ${r.reason}`);
for (const c of imp.conflicts) console.log(`строка ${c.line}: ${c.code} уже у ${c.current}, в CSV ${c.incoming} — не меняю`);
if (wrongSource.length) console.log(`строк другого источника пропущено: ${wrongSource.length} (запустите с --source)`);
console.log(`добавляю ${add.length}, уже есть ${imp.same}`);
if (args.includes('--dry') || !add.length) process.exit(0);

const out = {
  ...file,
  generatedAt: now,
  ...(opt('--provenance') ? { provenance: opt('--provenance') } : {}),
  mappings: [...file.mappings, ...add.map((m) => ({ code: m.code, productId: m.productId, packageWeight: m.packageWeight, ...(m.note ? { note: m.note } : {}) }))]
    .sort((a, b) => a.productId.localeCompare(b.productId) || a.code.localeCompare(b.code)),
};
const check = readBarcodeFile(out, product);
if (check.errors.length) { console.error('Итоговый файл не прошёл проверку:\n' + check.errors.join('\n')); process.exit(1); }
writeFileSync(filePath, JSON.stringify(out, null, 2) + '\n');
console.log(`записано: ${filePath}`);
