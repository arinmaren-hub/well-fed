import { describe, expect, it } from 'vitest';
import { allStores } from '../data/catalog';
import { makeBackup, MAX_BACKUP_BYTES, parseBackup } from '../domain/backup';
import { pieceOf } from '../domain/nutrition';
import { find, testData } from './fixtures';

describe('Безопасность', () => {
  it('ссылка javascript: из подменённой копии не попадает в приложение', () => {
    const d = testData({ userProducts: [{ ...find('av-308704'), id: 'user-x', store: 'user', reliability: 'user', url: 'javascript:alert(1)' }] });
    const r = parseBackup(JSON.stringify(makeBackup(d)));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.userProducts[0].url).toBeNull();
  });
  it('https-ссылки сохраняются', () => {
    const d = testData({ userProducts: [{ ...find('av-308704'), id: 'user-y', store: 'user', reliability: 'user', url: 'https://av.ru/i/1/' }] });
    const r = parseBackup(JSON.stringify(makeBackup(d)));
    expect(r.ok && r.data.userProducts[0].url).toBe('https://av.ru/i/1/');
  });
  it('повреждённые свои продукты и корзина отклоняются', () => {
    const b: any = makeBackup(testData());
    b.data.userProducts = [{ id: 1, name: null }];
    expect(parseBackup(JSON.stringify(b)).ok).toBe(false);
    const c: any = makeBackup(testData());
    c.data.cart = 'x';
    expect(parseBackup(JSON.stringify(c)).ok).toBe(false);
  });
  it('слишком большой файл отклоняется', () => {
    expect(parseBackup(' '.repeat(MAX_BACKUP_BYTES + 1)).ok).toBe(false);
  });
  it('__proto__ в копии не меняет прототипы объектов', () => {
    const b: any = makeBackup(testData());
    const text = JSON.stringify(b).replace('"prefs":{', '"prefs":{"__proto__":{"polluted":true},');
    parseBackup(text);
    expect(({} as any).polluted).toBeUndefined();
  });
  it('у всех товаров каталога корректный вес штуки и https-ссылка', () => {
    for (const s of allStores()) for (const p of s.products) {
      const pc = pieceOf(p);
      if (pc) expect(pc.grams).toBeGreaterThan(0);
      if (p.url) expect(p.url.startsWith('https://')).toBe(true);
    }
  });
});
