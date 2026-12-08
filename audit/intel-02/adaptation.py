#!/usr/bin/env python3
"""Аудит 02: задержка адаптации и «залипание» по сырым рядам прогонов (P01, смена вкусов на 90-й день).

Метрика v2 (исправление метрики аудита 01, которая давала 0 дней и для ON, и для OFF):
  pre      = средняя доля «новых» вкусов в лучшем варианте за дни 60–89;
  plateau  = то же за дни 150–179;
  задержка = первый день d ≥ 90, когда среднее за 7 дней достигло pre + 0.8·(plateau − pre).
Если plateau ≤ pre, адаптации нет (None). Считается отдельно для ON (с историей) и OFF (без неё) и по каждому сиду.
Залипание: доля «старых» вкусов (нравились только до смены) за дни 120–179 в ON против OFF.
Использование: adaptation.py <raw-dir> [persona]
"""
import glob, json, sys
from statistics import mean

raw, persona = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else 'P01-target')
out = {}
for f in sorted(glob.glob(f'{raw}/{persona}-seed*.json')):
    seed = f.split('-seed')[1].split('-')[0]
    series = dict((k, v) for k, v in json.load(open(f))['series'])
    def day(tag, d): return series.get(f'{tag}:{persona}:{d}', [])
    def win(tag, a, b):
        v = [x for d in range(a, b + 1) for x in day(tag, d)]
        return mean(v) if v else None
    res = {}
    for side in ('on', 'off'):
        pre, plat = win(f'newonly:{side}', 60, 89), win(f'newonly:{side}', 150, 179)
        lat = None
        if pre is not None and plat is not None and plat > pre:
            goal = pre + 0.8 * (plat - pre)
            for d in range(90, 174):
                m = win(f'newonly:{side}', d, d + 6)
                if m is not None and m >= goal:
                    lat = d - 90
                    break
        res[side] = {'pre': round(pre, 3) if pre is not None else None, 'plateau': round(plat, 3) if plat is not None else None, 'latencyDays': lat,
                     'oldOnlyAfter': round(win(f'oldonly:{side}', 120, 179) or 0, 3), 'oldOnlyBefore': round(win(f'oldonly:{side}', 60, 89) or 0, 3)}
    out[seed] = res
print(json.dumps(out, ensure_ascii=False, indent=1))
