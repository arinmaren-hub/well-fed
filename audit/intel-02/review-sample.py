#!/usr/bin/env python3
"""Стратифицированная выборка блюд для ручной кулинарной оценки (Аудит 02).

Использование: review-sample.py <meals.json> <out.json> <total> <p01_min> [seed]
Страты: персона × приём пищи × тип запроса. P01 получает не меньше p01_min блюд,
остальное делится поровну между остальными персонами; внутри персоны — по стратам по кругу.
"""
import json, random, sys
from collections import defaultdict

src, out, total, p01_min = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
seed = int(sys.argv[5]) if len(sys.argv) > 5 else 2
rnd = random.Random(seed)
meals = json.load(open(src))
for i, m in enumerate(meals):
    m['_idx'] = i

def kind(r):
    return r.split(':')[0] if not r.startswith('whatToEat') else r

by_p = defaultdict(lambda: defaultdict(list))
for m in meals:
    by_p[m['persona']][(m['meal'], kind(m['request']))].append(m)

personas = sorted(by_p)
others = [p for p in personas if not p.startswith('P01')]
quota = {p: (total - p01_min) // max(1, len(others)) for p in others}
quota[[p for p in personas if p.startswith('P01')][0]] = p01_min

picked = []
for p, q in quota.items():
    strata = by_p[p]
    keys = sorted(strata)
    for k in keys:
        rnd.shuffle(strata[k])
    got, i = [], 0
    while len(got) < q and any(strata[k] for k in keys):
        k = keys[i % len(keys)]
        if strata[k]:
            got.append(strata[k].pop())
        i += 1
    picked.extend(got)

json.dump(picked, open(out, 'w'), ensure_ascii=False, indent=1)
print(len(picked), 'meals;', {p: sum(1 for m in picked if m['persona'] == p) for p in personas})
