// Запуск: SIM=1 TZ=Europe/Moscow SEEDS=1 OUT=docs/intel-audit-01/baseline npx vitest run
// Пишет метрики (metrics.json), все сбои (failures.json) и выборку приёмов пищи (meals.json).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { catalogProducts } from '../../src/data/catalog';
import { PERSONAS } from './personas';
import { Recorder, simulate } from './sim';

const SEEDS = (process.env.SEEDS ?? '1').split(',').map(Number);
const ONLY = process.env.PERSONAS?.split(',');
const DAYS = process.env.DAYS ? Number(process.env.DAYS) : undefined;
const OUT = process.env.OUT ?? 'docs/intel-audit-02/post-fix';

const pct = (a: number[], q: number) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))] * 100) / 100; };
const mean = (a: number[] | undefined) => (a && a.length ? Math.round((a.reduce((s, x) => s + x, 0) / a.length) * 1000) / 1000 : null);

const RAW = process.env.RAW; // каталог для частичных результатов (параллельный запуск)
const MERGE = process.env.MERGE; // собрать отчёт из частичных результатов

function dumpRaw(R: Recorder, file: string) {
  writeFileSync(file, JSON.stringify({ checks: [...R.checks], failures: R.failures, latency: [...R.latency], requests: R.requests, samples: R.samples, counters: [...R.counters], series: [...R.series] }));
}
function loadRaw(R: Recorder, file: string) {
  const x = JSON.parse(readFileSync(file, 'utf8'));
  for (const [k, c] of x.checks) { const cur = R.checks.get(k) ?? { dimension: c.dimension, total: 0, fail: 0 }; cur.total += c.total; cur.fail += c.fail; R.checks.set(k, cur); }
  R.failures.push(...x.failures); R.samples.push(...x.samples); R.requests += x.requests;
  for (const [k, a] of x.latency) R.latency.set(k, [...(R.latency.get(k) ?? []), ...a]);
  for (const [k, v] of x.counters) R.inc(k, v);
  for (const [k, a] of x.series) R.series.set(k, [...(R.series.get(k) ?? []), ...a]);
}

it('Intelligence Audit 02 simulation', () => {
  const R = new Recorder();
  const started = Date.now();
  const personas = PERSONAS.filter((p) => !ONLY || ONLY.includes(p.id));
  let runtime = 0;
  if (MERGE) {
    for (const f of readdirSync(MERGE).filter((f) => f.endsWith('.json'))) { loadRaw(R, `${MERGE}/${f}`); runtime += Number(/-(\d+)s\.json$/.exec(f)?.[1] ?? 0); }
  } else for (const seed of SEEDS) for (const persona of personas) {
    const t = Date.now();
    const one = RAW ? new Recorder() : R;
    simulate(persona, seed, one, { personalizationShadow: true, days: DAYS });
    const sec = Math.round((Date.now() - t) / 1000);
    if (RAW) { mkdirSync(RAW, { recursive: true }); dumpRaw(one, `${RAW}/${persona.id}-seed${seed}-${sec}s.json`); }
    console.log(`${persona.id} seed ${seed}: ${sec} s`);
  }
  if (RAW && !MERGE) return;
  const catalogSize = catalogProducts().filter((p) => !p.venue).length;
  const perPersona = personas.map((p) => {
    const tops = [...R.counters.entries()].filter(([k]) => k.startsWith(`top:${p.id}:`)).map(([k, v]) => [k.split(':')[2], v] as const).sort((a, b) => b[1] - a[1]);
    const topsOff = [...R.counters.entries()].filter(([k]) => k.startsWith(`topoff:${p.id}:`)).map(([, v]) => v).sort((a, b) => b - a);
    const total = tops.reduce((s, [, v]) => s + v, 0);
    const totalOff = topsOff.reduce((s, v) => s + v, 0);
    const entropy = (vals: number[], tot: number) => Math.round(-vals.reduce((s, v) => s + (v / tot) * Math.log2(v / tot), 0) * 100) / 100;
    const name = (id: string) => catalogProducts().find((x) => x.id === id)?.name ?? id;
    // Адаптация: после смены вкуса на 90-й день — через сколько дней скользящее среднее (14 дн.) совпадения со вкусом вернётся к 90% прежнего уровня
    const dayAlign = (tag: string, d: number) => R.series.get(`${tag}day:${p.id}:${d}`) ?? [];
    const windowMean = (tag: string, a: number, b: number) => { const v: number[] = []; for (let d = a; d <= b; d++) v.push(...dayAlign(tag, d)); return mean(v); };
    let adaptOn: number | null = null, adaptOff: number | null = null;
    if (p.likesAfter90) {
      const baseOn = windowMean('on', 60, 89) ?? 0; const baseOff = windowMean('off', 60, 89) ?? 0;
      for (let d = 90; d < 180 && adaptOn == null; d++) if ((windowMean('on', d, d + 13) ?? 0) >= baseOn * 0.9) adaptOn = d - 90;
      for (let d = 90; d < 180 && adaptOff == null; d++) if ((windowMean('off', d, d + 13) ?? 0) >= baseOff * 0.9) adaptOff = d - 90;
    }
    // Аудит 02: задержка адаптации по «новым» вкусам (подходят после смены, не подходили до неё).
    // Уровень насыщения = среднее за дни 150–179; задержка = первый день, когда скользящее среднее за 7 дней достигло 80% этого уровня.
    const dayMean = (k: string, a: number, b: number) => { const v: number[] = []; for (let d = a; d <= b; d++) v.push(...(R.series.get(`${k}:${p.id}:${d}`) ?? [])); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
    const latency = (side: string) => {
      if (!p.likesAfter90) return null;
      const plateau = dayMean(`newonly:${side}`, 150, 179);
      if (!plateau) return { plateau: 0, days: null };
      for (let d = 90; d <= 173; d++) { const m = dayMean(`newonly:${side}`, d, d + 6); if (m != null && m >= plateau * 0.8) return { plateau: Math.round(plateau * 1000) / 1000, days: d - 90 }; }
      return { plateau: Math.round(plateau * 1000) / 1000, days: null };
    };
    const lockIn = p.likesAfter90 ? {
      oldOnlyBefore: { on: dayMean('oldonly:on', 60, 89), off: dayMean('oldonly:off', 60, 89) },
      oldOnlyAfter: { on: dayMean('oldonly:on', 120, 179), off: dayMean('oldonly:off', 120, 179) },
      newOnlyAfter: { on: dayMean('newonly:on', 120, 179), off: dayMean('newonly:off', 120, 179) },
    } : null;
    return {
      persona: p.id, title: p.title,
      adaptation02: { on: latency('on'), off: latency('off') }, lockIn,
      learnedPortion: { early: mean(R.series.get(`learned-portion:${p.id}:early`)), mid: mean(R.series.get(`learned-portion:${p.id}:mid`)), late: mean(R.series.get(`learned-portion:${p.id}:late`)), n: (R.series.get(`learned-portion:${p.id}:late`) ?? []).length },
      maintainFlagDay: R.series.get(`maintain-flag-day:${p.id}`) ?? [],
      accepted: R.counters.get(`accepted:${p.id}`) ?? 0, offered: R.counters.get(`offered:${p.id}`) ?? 0,
      alignment: { onPre: mean(R.series.get(`on:${p.id}:pre:alignment`)), offPre: mean(R.series.get(`off:${p.id}:pre:alignment`)), onPost: mean(R.series.get(`on:${p.id}:post:alignment`)), offPost: mean(R.series.get(`off:${p.id}:post:alignment`)) },
      variety: {
        bestSuggestions: total, uniqueProducts: tops.length, coveragePct: Math.round((tops.length / catalogSize) * 1000) / 10,
        topShare: total ? Math.round((tops[0]?.[1] ?? 0) / total * 1000) / 10 : null, top5: tops.slice(0, 5).map(([id, v]) => `${name(id)} (${v})`),
        entropyBits: total ? entropy(tops.map(([, v]) => v), total) : null,
        off: { uniqueProducts: topsOff.length, topShare: totalOff ? Math.round((topsOff[0] ?? 0) / totalOff * 1000) / 10 : null, entropyBits: totalOff ? entropy(topsOff, totalOff) : null },
      },
      adaptationDays: { on: adaptOn, off: adaptOff },
      habitsKnownAtEnd: mean(R.series.get(`habits:${p.id}`)), diaryEntries: mean(R.series.get(`diary-size:${p.id}`)),
      weightStartEnd: [p.profile.currentWeight, Math.round((R.series.get(`weight:${p.id}`)?.at(-1) ?? 0) * 10) / 10],
      meanIntakeVsTarget: mean(R.series.get(`intake-ratio:${p.id}`)), lowIntakeDays: R.counters.get(`low-intake-days:${p.id}`) ?? 0,
      goalReviews: Object.fromEntries([...R.counters.entries()].filter(([k]) => k.startsWith(`review:${p.id}:`)).map(([k, v]) => [k.split(':')[2], v])),
      goalReachedWeeks: R.counters.get(`goal-reached:${p.id}`) ?? 0,
      portionRatio: { early: mean(R.series.get(`portion-ratio:${p.id}:early`)), late: mean(R.series.get(`portion-ratio:${p.id}:late`)) },
    };
  });
  const latency = Object.fromEntries([...R.latency.entries()].map(([k, a]) => [k, { n: a.length, p50: pct(a, 0.5), p95: pct(a, 0.95), p99: pct(a, 0.99), max: pct(a, 1) }]));
  const checks = [...R.checks.entries()].map(([name, c]) => ({ name, ...c, rate: Math.round((c.fail / c.total) * 10000) / 100 })).sort((a, b) => a.dimension.localeCompare(b.dimension) || a.name.localeCompare(b.name));
  const windows = ['d1', 'd7', 'd14', 'd30', 'd60', 'd90', 'd180'].map((w) => ({
    window: w, checks: R.counters.get(`win:${w}:total`) ?? 0, failures: R.counters.get(`win:${w}:fail`) ?? 0,
    byCheck: Object.fromEntries([...R.counters.entries()].filter(([k]) => k.startsWith(`winc:${w}:`)).map(([k, v]) => [k.slice(w.length + 6), v])),
    generateVariantsP50ms: pct(R.series.get(`lat-gv:${w}`) ?? [], 0.5), generateVariantsP95ms: pct(R.series.get(`lat-gv:${w}`) ?? [], 0.95),
  }));
  const heap = [...R.series.entries()].filter(([k]) => k.startsWith('heap-mb:')).map(([k, v]) => ({ at: k.slice(8), meanMb: mean(v) }));
  const metrics = {
    generatedAt: new Date().toISOString(), seeds: SEEDS, personas: personas.length, days: DAYS ?? 180, runtimeSec: MERGE ? runtime : Math.round((Date.now() - started) / 1000), seedsMerged: MERGE ? [...new Set(R.failures.map((f) => f.seed))] : SEEDS,
    requests: R.requests, checksTotal: checks.reduce((s, c) => s + c.total, 0), failuresTotal: R.failures.length,
    checks, windows, latency, heap, perPersona,
    personalization: {
      onPre: mean(personas.flatMap((p) => R.series.get(`on:${p.id}:pre:alignment`) ?? [])), offPre: mean(personas.flatMap((p) => R.series.get(`off:${p.id}:pre:alignment`) ?? [])),
      onPost: mean(personas.flatMap((p) => R.series.get(`on:${p.id}:post:alignment`) ?? [])), offPost: mean(personas.flatMap((p) => R.series.get(`off:${p.id}:post:alignment`) ?? [])),
    },
    regenOverlap: mean(R.series.get('regen-overlap')),
    usualCombo: { requests: R.counters.get('usual-combo-requests') ?? 0, hits: R.counters.get('usual-combo-hits') ?? 0 },
    homeCards: Object.fromEntries([...R.counters.entries()].filter(([k]) => k.startsWith('home:'))),
    counters: Object.fromEntries([...R.counters.entries()].filter(([k]) => !/^(top|topoff|win|winc|accepted|offered|review:P|goal-reached|low-intake):/.test(k) && !k.includes(':eaten-kcal'))),
  };
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/metrics.json`, JSON.stringify(metrics, null, 1));
  writeFileSync(`${OUT}/failures.json`, JSON.stringify(R.failures));
  writeFileSync(`${OUT}/meals.json`, JSON.stringify(R.samples));
  console.log(`requests ${R.requests}, checks ${metrics.checksTotal}, failures ${R.failures.length}, ${metrics.runtimeSec} s`);
}, 6 * 3600e3);
