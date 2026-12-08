#!/usr/bin/env python3
"""Таблица сравнения прогонов (Markdown): каждая проверка со знаменателем, включая нулевые сбои.
Использование: compare.py <baseline> <post-fix> <post-fix-unseen> > table.md
"""
import json, sys
runs = [json.load(open(f'{d}/metrics.json')) for d in sys.argv[1:4]]
names = ['База 79eb33e, сиды 1–4', '1.14.0, сиды 1–4', '1.14.0, новые сиды 5–6']
rows = {}
for k, m in enumerate(runs):
    for c in m['checks']:
        rows.setdefault((c['dimension'], c['name']), [None] * 3)[k] = c
def cell(c):
    if c is None: return '—'
    return f"{c['fail']}/{c['total']} ({c['rate']}%)"
print('| Измерение | Проверка | ' + ' | '.join(names) + ' |')
print('|---|---|' + '---|' * 3)
for (dim, name), cs in sorted(rows.items()):
    print(f'| {dim} | {name} | ' + ' | '.join(cell(c) for c in cs) + ' |')
print()
print('| Итого | | ' + ' | '.join(f"{m['failuresTotal']} сбоев из {m['checksTotal']} проверок, {m['requests']} запросов" for m in runs) + ' |')
