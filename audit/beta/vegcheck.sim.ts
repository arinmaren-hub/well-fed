// Вегетарианский фильтр: какие разрешённые для вегетарианца продукты по составу (если он известен) содержат мясо, рыбу или бульон
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { catalogProducts } from '../../src/data/catalog';
import { emptyPrefs } from '../../src/domain/prefs';
import { safety } from '../../src/recommend/engine';
import { PERSONAS } from './personas';
it('veg', () => {
  const prof = PERSONAS.find((p) => p.id.startsWith('B5'))!.profile;
  const prefs = emptyPrefs();
  const ok = catalogProducts().filter((p) => safety(p, prof, prefs).ok && p.role !== 'drink');
  const withIngr = ok.filter((p) => p.ingredients?.text);
  const bad = withIngr.filter((p) => /куриц|курин|говяд|свин|бульон (кур|мяс|говяж)|мясн|рыб|анчоус|желатин|бекон|ветчин|телят|индейк|креветк|тунец|тунц|лосос|сыч(уж|у)?ный фермент|сычуж/i.test(p.ingredients!.text));
  writeFileSync(process.env.OUT ?? '/tmp/vegcheck.json', JSON.stringify({ allowed: ok.length, withIngredients: withIngr.length, flagged: bad.map((p) => ({ id: p.id, name: p.name, hit: (/куриц|курин|говяд|свин|бульон[^,;.]*|мясн[^,;.]*|рыб[^,;.]*|анчоус|желатин|бекон|ветчин|телят|индейк|креветк|тунец|тунц|лосос|сычуж[^,;.]*/i.exec(p.ingredients!.text) ?? [''])[0] })) }, null, 1));
});
