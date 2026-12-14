#!/usr/bin/env python3
"""Сравнение прогонов аудита: базовый замер (1.42.0) и версия после исправлений на тех же и новых сидах.

python3 audit/beta/compare.py OUT.md label1=dir1[,dir2...] label2=dir3[,dir4...] ...
Каждая dir — вывод evaluate.py (persona-summary.json, metrics.json). Все проценты — с числителем и знаменателем.
Сравниваются полные выгрузки (все показанные варианты и все приёмы), без отбора удачных примеров.
"""
import json, sys, collections

out = sys.argv[1]
groups = []
for arg in sys.argv[2:]:
  label, dirs = arg.split('=', 1)
  groups.append((label, dirs.split(',')))

def load(dirs):
  ps, ms = [], []
  for d in dirs:
    ps += json.load(open(f'{d}/persona-summary.json'))
    ms.append(json.load(open(f'{d}/metrics.json')))
  return ps, ms

def num(s):
  a, b = s.split('/'); return int(a), int(b)

def pct(a, b): return f"{a}/{b} ({round(100 * a / b)}%)" if b else f"{a}/0"

KEYS = [
  ('acceptance', 'Принят вариант приложения (запросы)'),
  ('first_liked', 'В 1-м варианте есть любимое (скрытые вкусы)'),
  ('first_flagged', '1-й вариант с замечанием оракула (вес ≥ 2)'),
  ('first_needs_azbuka', '1-й вариант требует покупки в «Азбуке»'),
  ('first_uses_home', '1-й вариант использует запасы дома'),
  ('usual_weak', '«Как обычно»: слабое основание (< 3 дней или только подсказки)'),
]
COUNTS = [
  ('usual_offers', '«Как обычно»: предложений вычислено'),
  ('usual_offers_lt3_days', '«Как обычно»: основание < 3 дней'),
  ('usual_offers_app_only', '«Как обычно»: только из подсказок приложения'),
  ('usual_offers_forgotten', '«Как обычно»: забытая привычка'),
  ('usual_taken', '«Как обычно»: нажато'),
  ('usual_taken_not_deducted', '«Как обычно»: нажато, запас не списан'),
  ('unsafe_lots_eaten', 'Съедено из сомнительной партии, всего (независимый критерий)'),
  ('unsafe_lots_eaten_via_app', '…из них по подсказке приложения или «Как обычно»'),
  ('veg_violations_shown', 'Вегетарианские нарушения в показанном'),
  ('waste_g', 'Выброшено, г'),
  ('distinct_products_eaten', 'Разных продуктов съедено'),
  ('same_product_next_day', 'Тот же продукт на следующий день'),
]

lines = ['# Сравнение прогонов аудита', '']
lines.append('Все показанные варианты и все приёмы, без отбора. Процент — числитель/знаменатель.')
lines.append('')
for variant in ('new', 'established', 'legacy'):
  hdr = [label for label, _ in groups]
  rows = []
  any_data = False
  for key, title in KEYS:
    cells = []
    for label, dirs in groups:
      ps, _ = load(dirs)
      xs = [p for p in ps if p['variant'] == variant and 'denominators' in p and key in p['denominators']]
      if not xs:
        # базовый замер 1.42.0: знаменателей не было — восстанавливаем из долей там, где можно
        cells.append('—'); continue
      a = sum(num(p['denominators'][key])[0] for p in xs); b = sum(num(p['denominators'][key])[1] for p in xs)
      cells.append(pct(a, b)); any_data = True
    rows.append(f"| {title} | " + ' | '.join(cells) + ' |')
  for key, title in COUNTS:
    cells = []
    for label, dirs in groups:
      ps, _ = load(dirs)
      xs = [p for p in ps if p['variant'] == variant]
      cells.append(str(sum(p.get(key) or 0 for p in xs)) if xs and all(key in p for p in xs) else '—')
      any_data = any_data or bool(xs)
    rows.append(f"| {title} | " + ' | '.join(cells) + ' |')
  if not any_data: continue
  lines += [f'## {variant}', '', '| Показатель | ' + ' | '.join(hdr) + ' |', '|---|' + '---|' * len(hdr), *rows, '']

lines += ['## Флаги оракула в 1-х вариантах (все персоны и состояния)', '', '| Флаг | ' + ' | '.join(l for l, _ in groups) + ' |', '|---|' + '---|' * len(groups)]
flags = collections.OrderedDict()
tot = []
for label, dirs in groups:
  _, ms = load(dirs)
  c = collections.Counter()
  n = 0
  for m in ms:
    c.update(m['flag_counts_first']); n += m['first_variants']
  flags[label] = c; tot.append(n)
allf = sorted({f for c in flags.values() for f in c}, key=lambda f: -sum(c.get(f, 0) for c in flags.values()))
for f in allf:
  lines.append(f'| {f} | ' + ' | '.join(pct(flags[l].get(f, 0), tot[i]) for i, (l, _) in enumerate(groups)) + ' |')
lines.append('')
open(out, 'w').write('\n'.join(lines))
print('\n'.join(lines))
