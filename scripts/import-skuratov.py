"""Готовит src/data/venues/skuratov-msk.json из присланной выгрузки меню Skuratov Coffee (Москва, зима).
Запуск: python3 -I scripts/import-skuratov.py <путь к json>
Правила: проверенными считаются только auto_import_allowed=true и позиции, сверенные с сайтом вручную (CONFIRMED).
Неизвестные значения не превращаются в ноль. Калорийность не пересчитывается по БЖУ."""
import json, sys, re
src = json.load(open(sys.argv[1], encoding='utf-8'))
# Сверено с https://skuratovcoffee.ru/msk/menu 2026-12-08 (текст страницы): значения совпали с выгрузкой
CONFIRMED = {'skuratov-msk-009', 'skuratov-msk-016', 'skuratov-msk-019', 'skuratov-msk-021', 'skuratov-msk-024', 'skuratov-msk-189'}
FOOD_CATS = {'Печенье и булочки', 'Сытная еда', 'Десерты', 'Завтраки в банке'}
GROUPS = {'Классика': 'Кофе с молоком', 'Авторские напитки': 'Авторские', 'Не кофе': 'Не кофе', 'Черный кофе': 'Чёрный кофе',
          'Напитки': 'Холодное и чай', 'Зимнее меню': 'Зимнее меню', 'Печенье и булочки': 'Выпечка', 'Сытная еда': 'Сытная еда',
          'Десерты': 'Десерты', 'Завтраки в банке': 'Завтраки'}

def nut(n):
    if not n or n.get('kcal') is None: return None
    k = n['kcal']
    rng = None
    if isinstance(k, str):
        m = re.match(r'^\s*([\d.]+)\s*[–-]\s*([\d.]+)\s*$', k)
        if not m: return None
        rng = [float(m.group(1)), float(m.group(2))]; k = (rng[0] + rng[1]) / 2
    def f(v):
        return None if v is None or v == '' else float(v)
    out = {'kcal': float(k), 'protein': f(n.get('protein_g')), 'fat': f(n.get('fat_g')), 'carbs': f(n.get('carbs_g'))}
    if rng: out['kcalRange'] = rng
    return out

def status(r):
    if r['id'] in CONFIRMED or r['auto_import_allowed']: return 'checked'
    if r['status'] == 'missing_mapping' or not nut(r['portion_nutrition']): return 'missing'
    return 'approx'

items, order = {}, []
addons, milks = [], []
for r in src['rows']:
    cat = r['category']
    n = nut(r['portion_nutrition'])
    rev = bool((r.get('macro_energy_check') or {}).get('review'))
    if cat == 'Добавки и сиропы':
        addons.append({'id': r['id'], 'name': r['name'], 'status': 'missing', 'nutrition': None}); continue
    if cat == 'Дополнительное молоко':
        milks.append({'id': r['id'], 'name': r['name'], 'ml': r['portion_size'], 'status': status(r), 'nutrition': n}); continue
    key = (cat, r['name'])
    if key not in items:
        order.append(key)
        items[key] = {'id': r['id'], 'name': r['name'], 'group': GROUPS.get(cat, cat), 'kind': 'food' if cat in FOOD_CATS else 'drink',
                      'seasonal': bool(r['seasonal']) or cat == 'Зимнее меню', 'note': r['notes'] if cat in FOOD_CATS else None, 'variants': []}
    it = items[key]
    v = {'milk': r['milk'], 'size': r['portion_size'], 'unit': r['portion_unit'], 'price': r['price_rub'],
         'status': status(r), 'review': rev and r['id'] not in CONFIRMED, 'kcalMismatch': rev, 'nutrition': n}
    it['variants'].append(v)

# одинаковые значения у разных молок — признак ошибки сопоставления: такие варианты считаем неточными
for it in items.values():
    seen = {}
    for v in it['variants']:
        if not v['nutrition']: continue
        sig = (v['size'], v['nutrition']['kcal'], v['nutrition']['protein'], v['nutrition']['fat'])
        if sig in seen and seen[sig]['milk'] != v['milk']:
            v['review'] = True; seen[sig]['review'] = True
        seen[sig] = v

out = {'id': 'skuratov-msk', 'name': 'Skuratov Coffee', 'city': 'Москва', 'menu': 'Зимнее меню',
       'source': 'https://skuratovcoffee.ru/msk/menu', 'retrieved': src.get('retrieved'), 'inDevelopment': True,
       'items': [items[k] for k in order], 'addons': addons, 'extraMilk': milks}
json.dump(out, open('src/data/venues/skuratov-msk.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
from collections import Counter
print(len(out['items']), 'items;', Counter(v['status'] for i in out['items'] for v in i['variants']), 'review', sum(v['review'] for i in out['items'] for v in i['variants']))
