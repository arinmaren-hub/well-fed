#!/usr/bin/env python3
"""Слепая выборка для независимой кулинарной оценки (Аудит 03).
Без оценок оракула. На каждую позицию: КБЖУ порции и на 100 г, аллергены с карточки, известен ли состав, источник данных, ссылка.
Использование: export-blind.py <meals.json[.gz]> <repo-root> <build-sha> <out-prefix> [total=300] [p01_min=102] [seed=11]
"""
import csv, glob, gzip, json, random, subprocess, sys
from collections import defaultdict
src, root, sha, out = sys.argv[1:5]
total = int(sys.argv[5]) if len(sys.argv) > 5 else 300
p01 = int(sys.argv[6]) if len(sys.argv) > 6 else 102
rnd = random.Random(int(sys.argv[7]) if len(sys.argv) > 7 else 11)
meals = json.load(gzip.open(src) if src.endswith('.gz') else open(src))
cat = {}
for f in glob.glob(f'{root}/src/data/stores/*.json'):
    j = json.load(open(f)); ps = j.get('products') if isinstance(j, dict) else j
    for p in ps or []: cat[p['id']] = p
catver = json.load(open(f'{root}/src/data/stores/azbuka.json')).get('catalogVersion')
ver = json.load(open(f'{root}/package.json'))['version']
# Кандидат может отличаться от выпуска только номером версии: RELEASE="1.17.3 (main 7e71b95)" пишет и то, и другое
release = __import__('os').environ.get('RELEASE')
# стратифицированная выборка: персона × приём пищи × тип запроса
by = defaultdict(lambda: defaultdict(list))
for m in meals: by[m['persona']][(m['meal'], m['request'].split(':')[0] if not m['request'].startswith('whatToEat') else m['request'])].append(m)
pers = sorted(by); others = [p for p in pers if not p.startswith('P01')]
quota = {p: (total - p01) // len(others) for p in others}; quota[[p for p in pers if p.startswith('P01')][0]] = p01
left = total - sum(quota.values())
for p in others[:left]: quota[p] += 1
picked = []
for p, q in quota.items():
    keys = sorted(by[p]); [rnd.shuffle(by[p][k]) for k in keys]; got = []; i = 0
    while len(got) < q and any(by[p][k] for k in keys):
        k = keys[i % len(keys)]
        if by[p][k]: got.append(by[p][k].pop())
        i += 1
    picked += got
rnd.shuffle(picked)  # порядок перемешан: оценщик не видит группировку по персонам
meta = {'build': sha, 'appVersionInBuild': ver, 'release': release, 'appVersion': release.split()[0] if release else ver, 'catalogVersion': catver, 'seeds': sorted({m['seed'] for m in picked}), 'rows': len(picked), 'oracleScoresIncluded': False}
rows = []
for n, m in enumerate(picked, 1):
    items = []
    for it in m['items']:
        p = cat.get(it['id'], {}); per = p.get('per100', {}); g = it['grams']
        f = lambda k: None if per.get(k) is None else round(per[k] * g / 100, 1)
        items.append({'name': it['name'], 'grams': g, 'kcal': f('kcal'), 'protein': f('protein'), 'fat': f('fat'), 'carbs': f('carbs'),
                      'per100': {k: per.get(k) for k in ('kcal', 'protein', 'fat', 'carbs')}, 'allergensOnCard': p.get('allergens'),
                      'compositionKnown': p.get('allergensKnown'), 'dataSource': p.get('source'), 'reliability': p.get('reliability'), 'url': p.get('url'), 'productId': it['id']})
    c = m['context']
    rows.append({'row': n, 'stableId': f"{m['persona'][:3]}-s{m['seed']}-d{m['day']}-{m['time'].replace(':','')}-{m['request']}-{m['meal']}",
                 'persona': m['persona'], 'time': m['time'], 'meal': m['meal'], 'request': m['request'], 'allergies': c.get('allergies', []), 'diet': c.get('diet', []),
                 'eatenBeforeKcal': c.get('eatenTodayKcal'), 'mealTargetKcal': m['target'], 'totalKcal': m['kcal'], 'totalProtein': m['protein'], 'items': items})
json.dump({'meta': meta, 'rows': rows}, open(out + '.json', 'w'), ensure_ascii=False, indent=1)
with open(out + '.csv', 'w', encoding='utf-8-sig', newline='') as fh:
    w = csv.writer(fh, delimiter=';')
    w.writerow([f"Сборка {sha} (в package.json сборки {ver}; выпущена как {release}, код рекомендаций и каталог те же)" if release else f"Сборка {sha}, версия {ver}", f"каталог {catver}, сиды {meta['seeds']}; оценок оракула нет"])
    w.writerow(['№', 'ID', 'Персона', 'Время', 'Приём', 'Запрос', 'Аллергии', 'Ограничения', 'Ориентир, ккал', 'Позиция', 'Граммы', 'Ккал', 'Б', 'Ж', 'У', 'Ккал/100 г', 'Аллергены по карточке', 'Состав известен', 'Источник данных', 'Ссылка', 'Уместно? (да/нет)', 'Порция адекватна? (да/нет)', 'Нарушает ограничения? (да/нет)', 'Комментарий'])
    for r in rows:
        for k, it in enumerate(r['items']):
            first = k == 0
            w.writerow([r['row'] if first else '', r['stableId'] if first else '', r['persona'] if first else '', r['time'] if first else '', r['meal'] if first else '', r['request'] if first else '',
                        ', '.join(r['allergies']) or '—' if first else '', ', '.join(r['diet']) or '—' if first else '', r['mealTargetKcal'] if first else '',
                        it['name'], it['grams'], it['kcal'], it['protein'], it['fat'], it['carbs'], it['per100']['kcal'], ', '.join(it['allergensOnCard'] or []) or '—',
                        'да' if it['compositionKnown'] else 'нет', it['dataSource'], it['url'], '', '', '', ''])
print(meta)
