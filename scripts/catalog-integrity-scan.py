#!/usr/bin/env python3
"""Лёгкая проверка целостности каталога (1.19.5), без обращения к сети:
ссылки (формат, совпадение артикула с id, дубли), вес в названии vs packageWeight, похожие товары с разным весом,
весовые товары, мясо и рыба на кости, консервы с жидкостью, многопорционные упаковки, цена.
Запуск: python3 scripts/catalog-integrity-scan.py > docs/catalog-integrity/scan.md
"""
import json, re, sys, collections

d = json.load(open('src/data/stores/azbuka.json'))
P = d['products']
out = []
w = out.append
w(f"# Сканирование каталога ({d['catalogVersion']}, {len(P)} товаров)\n")
w("Автоматическая проверка без сети. Это список кандидатов, а не вывод: каждое совпадение нужно смотреть глазами.\n")

# 1. Ссылки
bad_url, mismatch, dup_url = [], [], []
seen = collections.defaultdict(list)
for p in P:
    u = p.get('url')
    m = re.fullmatch(r'https://av\.ru/i/(\d+)/', u or '')
    if not m:
        bad_url.append(p)
        continue
    seen[u].append(p['id'])
    if p['id'] != f"av-{m.group(1)}":
        mismatch.append((p, m.group(1)))
for u, ids in seen.items():
    if len(ids) > 1:
        dup_url.append((u, ids))
w("## 1. Ссылки на источник\n")
w(f"- Нестандартный адрес или нет ссылки: {len(bad_url)}" + (": " + ", ".join(f"`{p['id']}`" for p in bad_url[:20]) if bad_url else ""))
w(f"- Артикул в ссылке не совпадает с id: {len(mismatch)}" + (": " + ", ".join(f"`{p['id']}`→{a}" for p, a in mismatch[:20]) if mismatch else ""))
w(f"- Одна ссылка у нескольких товаров: {len(dup_url)}" + (": " + "; ".join(f"{u} ({', '.join(i)})" for u, i in dup_url) if dup_url else ""))
w("- Открываемость ссылок проверялась выборочно (товары из списка этикеток, см. CATALOG-INTEGRITY.md): сайт ограничивает число запросов, полный обход 800 карточек не делался.\n")

# 2. Вес в названии vs packageWeight
def name_weight(n):
    m = re.search(r'(\d+(?:[.,]\d+)?)\s*(кг|г|мл|л)(?![а-яё])', n)
    if not m:
        return None
    v = float(m.group(1).replace(',', '.'))
    return v * 1000 if m.group(2) in ('кг', 'л') else v
rows = []
for p in P:
    nw = name_weight(p['name'])
    if nw and abs(nw - p['packageWeight']) > max(2, 0.03 * nw):
        rows.append(f"| `{p['id']}` | {p['name']} | {nw:g} | {p['packageWeight']} |")
w("## 2. Вес в названии не совпадает с весом упаковки в каталоге\n")
w("| id | Название | В названии | В каталоге |\n|---|---|---|---|" if rows else "Расхождений нет.")
out.extend(rows)
w("")

# 3. Похожие товары с разным весом
def base(n):
    n = re.sub(r',?\s*\d+(?:[.,]\d+)?\s*(кг|г|мл|л|шт\.?)(?![а-яё])', '', n.lower())
    n = re.sub(r'[«»"]', '', n)
    return re.sub(r'\s+', ' ', n.split(',')[0]).strip()
groups = collections.defaultdict(list)
for p in P:
    groups[base(p['name'])].append(p)
w("## 3. Один и тот же продукт в разных фасовках\n")
any3 = False
for b, ps in sorted(groups.items()):
    ws = sorted({p['packageWeight'] for p in ps})
    if len(ps) > 1 and len(ws) > 1:
        any3 = True
        w(f"- **{b}**: " + "; ".join(f"`{p['id']}` {p['packageWeight']} г" + (f" ({p['brand']})" if p.get('brand') else '') for p in ps))
if not any3:
    w("Не найдено.")
w("")

# 4. Весовые, на кости, консервы, многопорционные
VAR = re.compile(r'весов|цена за|на развес|\(вес', re.I)
BONE = re.compile(r'на кости|ножк|голен|крыл|бедр[оа] |тушк|целиком|окорок|рёбр|ребр|стейк на кости|\d+ шт\.?, \d+ г.*(окун|рыб|дорад|сибас|форел)', re.I)
CAN = re.compile(r'ж/б|консерв|натуральн|в собственном соку|в масле|в томатном соусе|шпрот|сайр|горбуша б/г', re.I)
def lst(title, rx, extra=None):
    hits = [p for p in P if rx.search(p['name']) and (extra is None or extra(p))]
    w(f"## {title} ({len(hits)})\n")
    for p in hits:
        w(f"- `{p['id']}` {p['name']} · {p['packageWeight']} г")
    if not hits:
        w("Не найдено.")
    w("")
lst("4. Весовые товары (вес упаковки условный)", VAR)
lst("5. Мясо и рыба на кости или целиком (вес брутто)", BONE, lambda p: p['category'] in ('Мясо', 'Птица', 'Рыба', 'Горячие блюда', 'Готовые комплексные блюда', 'Морепродукты'))
lst("6. Консервы (масса с жидкостью)", CAN, lambda p: p['category'] in ('Рыба', 'Морепродукты', 'Мясо', 'Закуски', 'Овощи'))
multi = [p for p in P if p['role'] in ('main', 'meal', 'side', 'soup', 'salad') and p['packageWeight'] >= 600]
w(f"## 7. Большие упаковки (≥ 600 г) у блюд: больше одной порции ({len(multi)})\n")
for p in multi:
    w(f"- `{p['id']}` {p['name']} · {p['packageWeight']} г · {'делится на порции' if p.get('portionable') else '**не помечен как делимый**'}")
w("")
noprice = [p for p in P if p.get('price') in (None, 0)]
w(f"## 8. Без цены в каталоге: {len(noprice)}\n")
w("Цена в каталоге — на момент импорта; отсутствие цены не значит, что товар снят с продажи.\n")
print("\n".join(out))
