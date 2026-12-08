#!/usr/bin/env python3
"""Сводка сбоев симуляции: по проверкам, персонам и сидам, с примерами. Использование: analyze.py <каталог прогона>"""
import json, sys, collections
d = sys.argv[1]
m = json.load(open(f'{d}/metrics.json'))
f = json.load(open(f'{d}/failures.json'))
by = collections.defaultdict(list)
for x in f: by[x['check']].append(x)
out = []
for c in m['checks']:
    if not c['fail']: continue
    xs = by.get(c['name'], [])
    sev = collections.Counter(x['severity'] for x in xs)
    pers = collections.Counter(x['persona'] for x in xs)
    ex, seen = [], set()
    for x in xs:
        sig = x['actual'][:50]
        if sig in seen: continue
        seen.add(sig)
        ex.append({k: x[k] for k in ('persona', 'seed', 'day', 'date', 'time', 'input', 'expected', 'actual', 'source', 'fix', 'severity')})
        if len(ex) >= 3: break
    out.append({'check': c['name'], 'dimension': c['dimension'], 'fail': c['fail'], 'total': c['total'], 'rate': c['rate'], 'severity': dict(sev), 'personas': dict(pers), 'distinctActual': len({x['actual'] for x in xs}), 'examples': ex})
json.dump(out, open(f'{d}/failure-summary.json', 'w'), ensure_ascii=False, indent=1)
for o in out: print(f"{o['dimension']:<20} {o['check']:<34} {o['fail']:>6}/{o['total']:<7} {o['rate']:>6}%  {o['severity']}")
