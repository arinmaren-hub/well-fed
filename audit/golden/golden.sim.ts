// Эталонные сценарии: читаемый вывод для человека (объективная часть — src/test/golden.test.ts, в CI).
// SIM=1 TZ=Europe/Moscow OUT=docs/golden npx vitest run audit/golden
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { goldenScenarios } from '../../src/test/golden/scenarios';
import { APP_VERSION } from '../../src/app/about';

const OUT = process.env.OUT ?? 'docs/golden';

it('golden scenarios → markdown', () => {
  mkdirSync(OUT, { recursive: true });
  const r = goldenScenarios();
  const md: string[] = [
    '# Эталонные сценарии подбора',
    '',
    `Сборка: ${process.env.BUILD ?? APP_VERSION}. Вымышленный тестовый профиль (2000 ккал, белок 130–150 г, есть аэрогриль, без микроволновки), дата ${'2026-03-10'}.`,
    'Реальные функции подбора и текущий каталог; товары в сценариях не зашиты.',
    '',
    '**Объективные проверки** считаются автоматически и запускаются перед каждой публикацией. **Оценка человека** — пустые поля ниже: отметьте ✓/✗ и при желании комментарий. Достаточно посмотреть 5–6 сценариев.',
    '',
    `Итого объективных проверок: ${r.reduce((s, x) => s + x.checks.filter(([, ok]) => ok).length, 0)} из ${r.reduce((s, x) => s + x.checks.length, 0)} проходят.`,
  ];
  for (const s of r) {
    md.push('', `## ${s.id}. ${s.title}`, '', `**Ситуация:** ${s.ask}`, '', '**Что предлагает приложение:**', '', ...s.output.map((o) => (/^\d+\./.test(o) ? o : `- ${o}`)), '',
      '**Объективно:**', '', ...s.checks.map(([n, ok]) => `- ${ok ? '✓' : '✗'} ${n}`), '', '**Оценка человека:**', '', ...s.human.map((h) => `- ${h} ☐`), '- Комментарий: ');
  }
  writeFileSync(`${OUT}/GOLDEN-SCENARIOS.md`, md.join('\n') + '\n');
}, 300_000);
