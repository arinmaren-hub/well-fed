#!/usr/bin/env python3
"""Сравнение нескольких прогонов (Аудит 03, оракул v2): каждая проверка со знаменателем и классом сбоя.
Использование: compare-n.py <dir>=<название> [<dir>=<название> ...] > table.md
Класс: safety (безопасность), defect (дефект приложения), preference (вкусовое/субъективное),
withdrawn (требование снято решением Арины: 1.17.2 — не спрашивать о пропущенных записях; PR #4 — без карточек «С возвращением» и «утро»).
"""
import json, sys

CLASS = {
    'home-scenario-ask-ate': 'withdrawn', 'home-scenario-unrecorded': 'withdrawn',
    # PR #4 (1.18): отдельных карточек «С возвращением» и «утро» больше нет, сразу обычная идея еды
    'home-scenario-back': 'withdrawn', 'home-scenario-morning': 'withdrawn',
    'consecutive-repeat': 'preference', 'culinary-appetizer-as-main': 'preference',
    'same-base-pair': 'preference', 'novelty': 'preference',
}
def klass(dim, name):
    if name in CLASS: return CLASS[name]
    if dim == '9 Safety' or name.startswith('fifo') or 'allerg' in name: return 'safety'
    return 'defect'

args = [a.split('=', 1) for a in sys.argv[1:]]
runs = [json.load(open(f'{d}/metrics.json')) for d, _ in args]
names = [n for _, n in args]
rows = {}
for k, m in enumerate(runs):
    for c in m['checks']:
        rows.setdefault((c['dimension'], c['name']), [None] * len(runs))[k] = c
cell = lambda c: '—' if c is None else f"{c['fail']}/{c['total']}"
print('| Измерение | Проверка | Класс | ' + ' | '.join(names) + ' |')
print('|---|---|---|' + '---|' * len(runs))
tot = {}
for (dim, name), cs in sorted(rows.items()):
    k = klass(dim, name)
    for i, c in enumerate(cs):
        if c: tot.setdefault(k, [0] * len(runs))[i] += c['fail']
    if all(c is None or c['fail'] == 0 for c in cs): continue
    print(f'| {dim} | {name} | {k} | ' + ' | '.join(cell(c) for c in cs) + ' |')
print()
print('| Класс | ' + ' | '.join(names) + ' |')
print('|---|' + '---|' * len(runs))
for k in ('safety', 'defect', 'preference', 'withdrawn'):
    print(f'| {k} | ' + ' | '.join(str(x) for x in tot.get(k, [0] * len(runs))) + ' |')
print('| Всего | ' + ' | '.join(f"{m['failuresTotal']} из {m['checksTotal']}" for m in runs) + ' |')
print()
print('Проверки с нулём сбоев во всех прогонах в таблицу не включены; знаменатели — в metrics.json каждого прогона.')
