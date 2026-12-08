import { describe, expect, it } from 'vitest';
import { markShown } from '../domain/prefs';
import { generateVariants } from '../recommend/engine';
import { find, testCtx, testData } from './fixtures';

describe('Разнообразие подбора', () => {
  it('повторные открытия предлагают разное, а не одно и то же', () => {
    for (const [meal, hour] of [['breakfast', 9], ['lunch', 13], ['dinner', 19]] as const) {
      const d = testData();
      const seen: string[][] = [];
      for (let k = 0; k < 4; k++) {
        const c = testCtx(d, hour);
        const { variants } = generateVariants(c, { situation: meal, meal });
        const ids = variants.flatMap((v) => v.items.map((i) => i.productId));
        seen.push(ids);
        d.prefs = markShown(d.prefs, ids, c.today);
      }
      // второе открытие подряд почти целиком другое
      const overlap = seen[1].filter((id) => seen[0].includes(id)).length;
      expect(overlap).toBeLessThanOrEqual(1);
      // за 4 открытия набирается много разных продуктов
      expect(new Set(seen.flat()).size).toBeGreaterThanOrEqual(Math.min(10, seen.flat().length - 2));
    }
  });
  it('в одной подборке варианты на разной основе (не три творожных)', () => {
    const d = testData();
    const { variants } = generateVariants(testCtx(d, 9), { situation: 'breakfast', meal: 'breakfast' });
    
    const tvorog = variants.filter((v) => v.items.some((i) => /творог|творож|сырник/i.test(find(i.productId).name)));
    expect(tvorog.length).toBeLessThanOrEqual(1);
  });
});
