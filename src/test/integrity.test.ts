import { describe, expect, it, beforeEach } from 'vitest';
import { openDB } from 'idb';
import { clearAll, listSnapshots, loadData, loadSnapshot, saveData, snapshotBeforeImport } from '../db/storage';
import { nutrientsFor, sumNutrients } from '../domain/nutrition';
import { parseBackup } from '../domain/backup';
import { testData } from './fixtures';
import { catalogProducts } from '../data/catalog';
import type { Product } from '../domain/types';

const raw = () => openDB('well-fed', 1);

describe('Хранилище: целостность данных', () => {
  beforeEach(async () => { await clearAll(); });

  it('сохраняет и читает данные; первый запуск — пустые данные', async () => {
    expect((await loadData()).settings.onboarded).toBe(false);
    const d = testData();
    await saveData(d);
    const back = await loadData();
    expect(back.profile?.calorieTarget).toBe(d.profile?.calorieTarget);
  });

  it('делает одну автокопию в день и умеет из неё восстановиться', async () => {
    const d = testData();
    await saveData(d);
    await saveData({ ...d, diary: [] });
    const snaps = await listSnapshots();
    expect(snaps.filter((k) => k.startsWith('snap-')).length).toBe(1);
    const s = await loadSnapshot(snaps[0]);
    expect(s?.settings.onboarded).toBe(true);
  });

  it('хранит не больше 3 дневных автокопий', async () => {
    const db = await raw();
    for (const day of ['2020-01-01', '2020-01-02', '2020-01-03', '2020-01-04']) await db.put('kv', testData(), 'snap-' + day);
    await clearAll();
    await saveData(testData());
    expect((await listSnapshots()).length).toBeLessThanOrEqual(3);
  });

  it('перед восстановлением из файла сохраняет текущие данные', async () => {
    await snapshotBeforeImport(testData());
    expect(await listSnapshots()).toContain('before-import');
    expect(await loadSnapshot('before-import')).not.toBeNull();
    expect(await loadSnapshot('appdata')).toBeNull(); // произвольные ключи не читаем
  });

  it('старые данные сохраняются как есть перед переносом на новую версию', async () => {
    const db = await raw();
    const old = { ...testData(), schemaVersion: 1 };
    await db.put('kv', old, 'appdata');
    const d = await loadData();
    expect(d.schemaVersion).toBeGreaterThan(1);
    expect(await db.get('kv', 'appdata-pre-v2')).toBeTruthy();
  });

  it('«Удалить все данные» удаляет и автокопии', async () => {
    await saveData(testData());
    await snapshotBeforeImport(testData());
    await clearAll();
    expect(await listSnapshots()).toEqual([]);
    expect((await loadData()).settings.onboarded).toBe(false);
  });
});

describe('Неизвестный белок не выдаётся за ноль', () => {
  it('помечает продукт и сумму', () => {
    const p: Product = { ...catalogProducts()[0], id: 'user-x', per100: { kcal: 200, protein: null, fat: null, carbs: null, fiber: null } };
    const n = nutrientsFor(p, 100);
    expect(n.proteinUnknown).toBe(true);
    expect(n.protein).toBe(0);
    const s = sumNutrients([n, { kcal: 100, protein: 10, fat: 1, carbs: 1, fiber: null }]);
    expect(s.proteinPartial).toBe(true);
    expect(s.protein).toBe(10);
  });

  it('копия с повреждённым белком в дневнике отклоняется', () => {
    const d = testData({ diary: [{ id: 'e1', date: '2026-03-10', time: '12:00', meal: 'lunch', productId: null, name: 'x', grams: null, nutrients: { kcal: 100, protein: 'abc' as unknown as number, fat: null, carbs: null, fiber: null }, approximate: true, source: 'estimate' }] });
    const r = parseBackup(JSON.stringify({ app: 'well-fed', schemaVersion: d.schemaVersion, data: d }));
    expect(r.ok).toBe(false);
  });
});
