#!/usr/bin/env python3
"""Аудит каталогов заведений: дубликаты, единицы, КБЖУ vs ккал, статусы, источники.
Запуск: python3 scripts/audit-venues.py  (выход 1 при ошибках структуры)."""
import json, glob, collections, sys

def mism(n):
    if not n or n.get('kcal') is None or None in (n.get('protein'), n.get('fat'), n.get('carbs')): return None
    calc = 4*n['protein'] + 9*n['fat'] + 4*n['carbs']
    d = abs(calc - n['kcal'])
    return (round(calc), d) if d > max(20, 0.2*n['kcal']) else None

errors = 0
report = {}
for f in sorted(glob.glob('src/data/venues/*.json')):
    d = json.load(open(f)); vid = d['id']
    r = report[vid] = collections.OrderedDict()
    r['items'] = len(d['items']); r['variants'] = sum(len(i['variants']) for i in d['items'])
    r['source'] = d.get('source'); r['retrieved'] = d.get('retrieved')
    r['status'] = dict(collections.Counter(v.get('status') for i in d['items'] for v in i['variants']))
    seen = collections.Counter((i['name'].lower().strip(), v.get('size'), v.get('milk'), v.get('label')) for i in d['items'] for v in i['variants'])
    r['dupVariants'] = [k for k, c in seen.items() if c > 1]
    names = collections.Counter(i['name'].lower().strip() for i in d['items'])
    r['dupNames'] = [k for k, c in names.items() if c > 1]
    r['noUnit'] = sorted({i['name'] for i in d['items'] for v in i['variants'] if v.get('size') is not None and v.get('unit') not in ('g', 'ml')})
    r['noSize'] = sorted({i['name'] for i in d['items'] for v in i['variants'] if v.get('size') is None})
    r['drinkInGrams'] = sorted({i['name'] for i in d['items'] for v in i['variants'] if i.get('kind') == 'drink' and v.get('unit') == 'g'})
    r['foodInMl'] = sorted({i['name'] for i in d['items'] for v in i['variants'] if i.get('kind') == 'food' and v.get('unit') == 'ml'})
    r['kcalMismatch'] = [(i['name'], v.get('size'), v.get('milk'), v['nutrition']['kcal'], m[0], v.get('status')) for i in d['items'] for v in i['variants'] if (m := mism(v.get('nutrition')))]
    r['noNutrition'] = sorted({i['name'] for i in d['items'] for v in i['variants'] if not v.get('nutrition')})
    r['verifiedClaims'] = [i['name'] for i in d['items'] for v in i['variants'] if v.get('status') in ('verified', 'official')]
    for k in ('addons', 'extraMilk'):
        if k in d: r[k] = [(a['name'], a.get('status'), bool(a.get('nutrition'))) for a in d[k]]
    if r['dupVariants'] or r['noUnit']: errors += 1
json.dump(report, sys.stdout, ensure_ascii=False, indent=1, default=str); print()
sys.exit(1 if errors and '--strict' in sys.argv else 0)
