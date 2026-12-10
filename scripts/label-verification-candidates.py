# Кандидаты на ручную проверку этикеток в магазине (внутренний инструмент, не для UI).
# Запуск: python3 scripts/label-verification-candidates.py [N]
# Частота рекомендаций берётся из симуляций Intelligence Audit 03 (сборка RC, сиды 5, 7, 8).
import json, gzip, re, sys, statistics as st, collections, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
ps = json.load(open(root / 'src/data/stores/azbuka.json'))['products']
freq = collections.Counter(); runs = 0
for d in ['v2/RC-seeds5', 'v2/RC-seeds78']:
    f = root / 'docs/intel-audit-03' / d / 'meals.json.gz'
    if not f.exists(): continue
    for m in json.load(gzip.open(f)):
        runs += 1
        for it in m.get('items', []): freq[it['id']] += 1
bycat = collections.defaultdict(list)
for p in ps: bycat[p['category']].append(p['per100']['kcal'])
med = {c: st.median(v) for c, v in bycat.items()}
READY = {'meal', 'main', 'side', 'soup', 'breakfast', 'salad', 'sandwich', 'veg'}
GROSS = re.compile(r'на кости|целик|рёбр|ребр|крыл|окун|дорад|сибас|скумбри|форел.*тушк|голен|бедр|котлет.*кост|с косточк|хвост', re.I)
rows = []
for p in ps:
    n = p['per100']; k = n['kcal'] or 0
    P, F, C = (n['protein'] or 0), (n['fat'] or 0), (n['carbs'] or 0)
    calc = P * 4 + F * 9 + C * 4
    s = 0; why = []
    if abs(calc - k) > max(15, 0.15 * k): s += 4; why.append(f'ккал {k} ≠ БЖУ×Атуотер {calc:.0f}')
    if k > 2.2 * med[p['category']] or k < 0.3 * med[p['category']]: s += 3; why.append(f'выброс к медиане «{p["category"]}» ({med[p["category"]]:.0f})')
    if p['reliability'] != 'verified': s += 4; why.append('в каталоге «примерно»: ' + p['source'])
    m = re.search(r'(\d+(?:[.,]\d+)?)\s*(кг|г|мл|л)(?![а-яё])', p['name'])
    if m:
        w = float(m.group(1).replace(',', '.')) * (1000 if m.group(2) in ('кг', 'л') else 1)
        if abs(w - p['packageWeight']) > 1: s += 4; why.append(f'вес в названии {w:g} ≠ {p["packageWeight"]}')
    if p.get('unit') == 'ml' or re.search(r'\bмл\b', p['name']): s += 1; why.append('мл: КБЖУ на 100 мл или 100 г?')
    if p.get('piece') and p['piece']['grams'] * 1 != p['packageWeight'] and p['packageWeight'] % p['piece']['grams']: s += 2; why.append('вес штуки не делит упаковку')
    if GROSS.search(p['name']): s += 3; why.append('брутто/нетто: кости или целая рыба')
    if not p['allergensKnown'] and p['role'] in READY: s += 1; why.append('состав/аллергены не подтверждены')
    if p['role'] in READY and freq[p['id']]: s += 1; why.append('срок хранения у нас условный (3 дня), на сайте нет')
    f = freq[p['id']]
    s += min(4, f / 40)
    rows.append((s, f, p, why))
rows.sort(key=lambda r: (-r[0], -r[1]))
N = int(sys.argv[1]) if len(sys.argv) > 1 else 40
print(f'приёмов в симуляции: {runs}')
for s, f, p, why in rows[:N]:
    print(f'{s:5.1f} {f:4d} {p["id"]:11} {p["packageWeight"]:5} {p["per100"]["kcal"]:6} | {p["name"][:70]} | ' + '; '.join(why))
