// Эталонные сценарии: объективная часть (в CI). Субъективная оценка — по выводу, человеком: npm run golden
import { describe, expect, it } from 'vitest';
import { goldenScenarios } from './golden/scenarios';

describe('Эталонные сценарии (объективные проверки)', () => {
  it('все объективные проверки проходят', () => {
    const r = goldenScenarios();
    expect(r.length).toBeGreaterThanOrEqual(20);
    const failed = r.flatMap((s) => s.checks.filter(([, ok]) => !ok).map(([name]) => `${s.id} ${s.title}: ${name}`));
    expect(failed).toEqual([]);
  }, 180_000);
});
