#!/usr/bin/env python3
"""Очередь проверки каталога для сопровождающего (1.21.2). Без сети: собирает, ЧТО и ГДЕ перепроверить, по приоритету.
Проверка делается по карточкам av.ru (WebFetch, не больше ~80 карточек за час) и, где нужно, по этикетке в магазине.
Результат записывается в src/data/catalogIntegrity.ts (поле verification с источником и датой), а не правкой истории.

Запуск: python3 scripts/catalog-review.py [N=40] > docs/catalog-integrity/review-queue.md
"""
import json, re, sys, datetime, collections

N = int(sys.argv[1]) if len(sys.argv) > 1 else 40
d = json.load(open('src/data/stores/azbuka.json'))
P = d['products']
src = open('src/data/catalogIntegrity.ts', encoding='utf-8').read()
retired = set(re.findall(r"'(av-\d+)'", open('src/data/retired.ts', encoding='utf-8').read()))
overlay_ids = set(re.findall(r"^\s+'(av-\d+)':", src, re.M))
has_shelf = set(m.group(1) for m in re.finditer(r"'(av-\d+)':\s*\{[^\n]*\n(?:[^\n]*\n){0,3}?\s*shelfLife:", src))
status = dict(re.findall(r"'(av-\d+)':\s*\{(?:[^{}]|\{[^{}]*\})*?availability:\s*'(\w+)'", src, re.S))
today = datetime.date.today()

def age(p):
    try: return (today - datetime.date.fromisoformat(p.get('checkedAt', '2000-01-01'))).days
    except ValueError: return 9999

rows = []
for p in P:
    if p['id'] in retired: continue
    n = p['per100']; why = []; prio = 0
    k, pr, f, c = n.get('kcal'), n.get('protein') or 0, n.get('fat') or 0, n.get('carbs') or 0
    if k:
        calc = pr * 4 + f * 9 + c * 4
        if abs(calc - k) > max(15, 0.15 * k): why.append(f'КБЖУ не сходится: {k} ккал против {calc:.0f} по БЖУ'); prio += 5
    if pr + f + c > 100.5: why.append('Б+Ж+У больше 100 г на 100 г'); prio += 6
    if p.get('reliability') != 'verified': why.append('КБЖУ примерное или справочное'); prio += 2
    if status.get(p['id']) in ('unknown', 'temporarily_unavailable'): why.append(f'наличие: {status[p["id"]]}'); prio += 3
    if p.get('weightBasis') in ('variable', 'bone_in', 'with_liquid', 'package_unknown'): why.append(f'вес: {p["weightBasis"]} (съедобная часть/сухой вес)'); prio += 2
    m = re.search(r'(\d+(?:[.,]\d+)?)\s*(кг|г|мл|л)\b', p['name'])
    if m:
        v = float(m.group(1).replace(',', '.')) * (1000 if m.group(2) in ('кг', 'л') else 1)
        if abs(v - p['packageWeight']) > 1: why.append(f'вес в названии {v:.0f} ≠ упаковка {p["packageWeight"]}'); prio += 4
    if not p.get('price'): why.append('нет цены'); prio += 1
    a = age(p)
    if a > 60: why.append(f'цена и карточка проверены {a} дн. назад'); prio += 1 + a // 60
    if p['id'] not in has_shelf and p.get('role') not in ('fruit',) and p.get('category') not in ('Орехи', 'Чипсы и снеки'): why.append('нет срока хранения и срока после вскрытия'); prio += 1
    if why: rows.append((prio, a, p, why))

rows.sort(key=lambda r: (-r[0], -r[1], r[2]['id']))
cnt = collections.Counter(w.split(':')[0] for _, _, _, ws in rows for w in ws)
print(f"# Очередь проверки каталога ({d['catalogVersion']}, {len(P)} товаров, выгрузка {today})\n")
print("Это список того, что стоит перепроверить, а не список ошибок. Порядок: сначала то, что может исказить подбор или КБЖУ.\n")
print("## Всего по причинам\n")
for k, v in cnt.most_common(): print(f"- {k}: {v}")
print(f"\n## Первые {N} к проверке\n")
print("| # | Товар | Ссылка | Что проверить |\n|---|---|---|---|")
for i, (_, _, p, why) in enumerate(rows[:N], 1):
    print(f"| {i} | {p['name']} (`{p['id']}`) | {p['url']} | {'; '.join(why)} |")
