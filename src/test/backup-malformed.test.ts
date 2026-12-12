// Испорченные, обрезанные и чужие файлы копии: восстановление отказывает понятным сообщением и ничего не меняет.
// (То, что отказ не трогает данные на устройстве, проверяет и браузерная проверка scripts/backup-restore-check.mjs.)
import { describe, expect, it } from 'vitest';
import { makeBackup, MAX_BACKUP_BYTES, parseBackup } from '../domain/backup';
import { SCHEMA_VERSION } from '../domain/data';
import { FULL } from './backup-fixture';

const good = JSON.stringify(makeBackup(FULL), null, 1);
const refused = (text: string) => {
  const r = parseBackup(text);
  expect(r.ok, text.slice(0, 60)).toBe(false);
  if (!r.ok) { expect(r.errors.length).toBeGreaterThan(0); for (const e of r.errors) expect(e).toMatch(/[А-Яа-яЁё]/); }
  return r;
};
const withData = (patch: Record<string, unknown>) => JSON.stringify({ app: 'well-fed', schemaVersion: SCHEMA_VERSION, data: { ...JSON.parse(JSON.stringify(FULL)), ...patch } });

describe('испорченные и обрезанные файлы', () => {
  it('пустой файл и пробелы', () => { refused(''); refused('   \n'); });
  it('обрезанный файл (оборвалась загрузка или копирование) — на любой длине', () => {
    for (const frac of [0.01, 0.1, 0.25, 0.5, 0.75, 0.9, 0.99]) refused(good.slice(0, Math.floor(good.length * frac)));
    refused(good.slice(0, -1));
  });
  it('мусор, двоичные данные, другие форматы', () => {
    refused('\u0000\u0001\u0002PK\u0003\u0004');
    refused('%PDF-1.7\n%âãÏÓ');
    refused('<html><body>не копия</body></html>');
    refused('app,well-fed\ndiary,1');
    refused('null'); refused('true'); refused('42'); refused('"well-fed"'); refused('[]');
  });
  it('случайная порча символа в середине файла', () => {
    const i = good.indexOf('"diary"');
    refused(good.slice(0, i) + '{' + good.slice(i + 1));
  });
  it('слишком большой файл', () => { refused(' '.repeat(MAX_BACKUP_BYTES + 1)); });
  it('копия, сохранённая через редактор с меткой BOM, восстанавливается', () => {
    const r = parseBackup('﻿' + good);
    expect(r.ok).toBe(true);
  });
});

describe('чужие и несовместимые файлы', () => {
  it('JSON не от Well Fed', () => {
    refused(JSON.stringify({ hello: 1 }));
    refused(JSON.stringify({ app: 'other-app', schemaVersion: 2, data: {} }));
    refused(JSON.stringify({ app: 'well-fed' }));
    refused(JSON.stringify({ app: 'well-fed', data: [] }));
    refused(JSON.stringify({ app: 'well-fed', data: 'строка' }));
    refused(JSON.stringify(FULL)); // данные без обёртки копии
  });
  it('копия от более новой схемы данных — отказ с просьбой обновиться', () => {
    const r = refused(JSON.stringify({ ...makeBackup(FULL), schemaVersion: SCHEMA_VERSION + 1 }));
    if (!r.ok) expect(r.errors.join()).toMatch(/Обнови приложение/);
  });
  it('разделы неверного типа', () => {
    for (const patch of [{ diary: {} }, { fridge: 'x' }, { weights: 5 }, { waist: 5 }, { waist: { a: 1 } }, { userProducts: {} }, { prefs: [] }, { prefs: { scores: [] } }, { cart: {} }, { profile: { calorieTarget: 'много' } }]) refused(withData(patch));
  });
  it('все записи испорчены — это не та копия', () => {
    refused(withData({ diary: [{ date: 'вчера' }], weights: [{ date: '2026-01-01', kg: 'сто' }], waist: [{ id: 'x', date: '2026-01-01', cm: 'много' }], fridge: [{}], userProducts: [{}] }));
  });
  it('отдельные испорченные записи пропускаются, остальное восстанавливается и сообщается', () => {
    const r = parseBackup(withData({ diary: [...FULL.diary, { date: 'вчера' }] }));
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.data.diary).toHaveLength(FULL.diary.length); expect(r.skipped).toEqual([`запись дневника №${FULL.diary.length + 1}`]); }
  });
  it('1.39.0: испорченный или невозможный замер талии пропускается, остальные восстанавливаются', () => {
    const bad = [{ id: 'b1', date: '2026-12-11', cm: 5 }, { id: 'b2', date: 'вчера', cm: 100 }, { id: 'b3', date: '2026-12-11', cm: 'сто' }, null];
    const r = parseBackup(withData({ waist: [...FULL.waist, ...bad] }));
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.data.waist).toEqual(FULL.waist); expect(r.skipped).toHaveLength(bad.length); expect(r.skipped[0]).toMatch(/замер талии/); }
  });
  it('ключ __proto__ в файле не меняет объекты приложения', () => {
    const evil = good.replace('"diary":', '"__proto__": {"polluted": true}, "diary":');
    parseBackup(evil);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
  it('разбор не меняет переданные данные приложения', () => {
    const before = JSON.stringify(FULL);
    parseBackup(withData({ diary: [{ date: 'вчера' }] }));
    parseBackup(good);
    expect(JSON.stringify(FULL)).toBe(before);
  });
});
