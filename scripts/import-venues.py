"""Импорт меню «Вкусно — и точка» и «Братья Караваевы» из присланных JSON.
Запуск: python3 -I scripts/import-venues.py <vit.json> <karavaevy.json>
Результат:
  src/data/stores/<venue>.json  — позиции с полными КБЖУ как продукты каталога (участвуют в рекомендациях и рационах);
  src/data/venues/<venue>-msk.json — меню для экрана «Я в кафе»: группы, варианты объёма/молока, статусы данных.
Правила: данные из сторонних источников — reliability 'approximate' (не «проверено»); неизвестное не превращается в ноль;
позиции с аномалиями и без КБЖУ в рекомендации не попадают, но видны в меню с пометкой."""
import json, re, sys

def num(v):
    return None if v is None or v == '' else float(v)

def nut(n):
    if not n or n.get('kcal') is None: return None
    return {'kcal': num(n['kcal']), 'protein': num(n.get('protein_g')), 'fat': num(n.get('fat_g')), 'carbs': num(n.get('carbs_g'))}

MILK = [('кокос', 'кокосовое'), ('миндал', 'миндальное')]
SIZE_WORDS = r'\b(маленький|средний|большой|двойной|половинка|половина)\b'
MILK_DRINK = re.compile(r'капучино|латте|флэт|флет|раф|матча|какао|шоколад|коктейль|венский', re.I)

def split_variant(name, cat):
    """Базовое название + метка варианта + молоко."""
    clean = re.sub(r'\s*\(порция в источнике[^)]*\)', '', name)
    clean = re.sub(r'\s+\d+\s*мл\b', '', clean)
    milk = None
    if 'напит' in cat.lower() and MILK_DRINK.search(clean) and not re.search(r'тоник|протеинов', clean, re.I):
        milk = 'коровье'
        for k, m in MILK:
            if k in clean.lower():
                milk = m
                clean = re.sub(r'\s*\b\w*' + k + r'\w*\b', '', clean, flags=re.I).strip()
    size = re.search(SIZE_WORDS, clean, re.I)
    count = re.search(r'\((\d+)\s*шт\.?\)', clean)
    label = None
    if count: label = f'{count.group(1)} шт.'; clean = clean[:count.start()].strip()
    elif size and not re.match(r'^(Двойной|Тройной)', clean): label = size.group(1); clean = re.sub(SIZE_WORDS, '', clean, flags=re.I)
    clean = re.sub(r'\s{2,}', ' ', clean).strip(' ,')
    if milk: clean = clean[0].upper() + clean[1:]
    return clean, label, milk

def role_vit(cat, name):
    n = name.lower()
    if cat.startswith('Бургеры'): return 'sandwich', ['lunch', 'dinner', 'snack']
    if cat == 'Картофель': return 'side', ['lunch', 'dinner', 'snack']
    if cat == 'Снеки': return 'main', ['lunch', 'dinner', 'snack']
    if cat == 'Салаты': return ('veg' if 'овощн' in n else 'salad'), ['lunch', 'dinner']
    if cat == 'Овощи и фрукты': return ('veg' if 'морков' in n else 'fruit'), ['breakfast', 'lunch', 'dinner', 'snack']
    if cat in ('Выпечка', 'Круассаны'): return 'dessert', ['breakfast', 'snack']
    if cat in ('Торты и пирожные', 'Мороженое', 'Молочные коктейли'): return 'dessert', ['snack']
    if 'напитки' in cat.lower(): return 'drink', ['breakfast', 'lunch', 'dinner', 'snack']
    if cat == 'Завтраки': return 'breakfast', ['breakfast']
    return 'snack', ['snack']

def role_kar(cat, name):
    n = name.lower()
    if cat == 'Завтраки': return 'breakfast', ['breakfast']
    if cat in ('Здоровое питание', 'Домашняя еда'):
        if re.search(r'салат', n): return 'salad', ['lunch', 'dinner']
        if re.search(r'^рис|гречк|^картофель|оладьи из кабач', n): return 'side', ['lunch', 'dinner']
        if re.search(r'лазанья|плов|паста|удон|рис с|пирог|картофель жареный', n): return 'meal', ['lunch', 'dinner']
        return 'main', ['lunch', 'dinner']
    if cat == 'Готовое решение':
        if 'суп' in n: return 'soup', ['lunch', 'dinner']
        if 'салат' in n: return 'salad', ['lunch', 'dinner']
        if re.search(r'каша|запеканка', n): return 'breakfast', ['breakfast']
        if re.search(r'сэндвич|бриошь|буррито', n): return 'sandwich', ['lunch', 'dinner', 'snack']
        if re.search(r'онигири|ролл|суши|рулетики', n): return 'meal', ['lunch', 'dinner', 'snack']
        return 'meal', ['lunch', 'dinner']
    if cat == 'Гарниры': return ('veg' if 'овощ' in n and not re.search(r'полб|рис|гречк|булгур|киноа|кускус|паст|картоф', n) else 'side'), ['lunch', 'dinner']
    if cat == 'Салаты': return 'salad', ['lunch', 'dinner']
    if cat == 'Закуски': return ('sandwich' if re.search(r'сэндвич|круассан', n) else 'meal'), ['lunch', 'dinner', 'snack']
    if cat == 'Выпечка': return 'dessert', ['breakfast', 'snack']
    if cat == 'Десерты': return 'dessert', ['snack']
    if cat == 'Снеки и сладости': return ('snack' if re.search(r'орех|протеин|bombbar|вишня|клубника', n) else 'treat'), ['snack']
    if 'напитки' in cat.lower(): return 'drink', ['breakfast', 'lunch', 'dinner', 'snack']
    return 'snack', ['snack']

HOT = re.compile(r'горяч|каша|суп|борщ|котлет|курица|говядин|паста|плов|удон|лазанья|омлет|скр[еэ]мбл|глазунья|шакшука|блин|сырник|картофел|пюре|гречк|рис\b|рис |полба|печень|шницель|кордон|фрикадел|оладьи|запеканка|налистники|крылья|крылышк|наггетс|стрипс|креветки|бургер|ролл|спешиал|хит|гранд|чизбургер|гамбургер|маффин|корн|палочки моцарелла|бокс|грудка|капучино|латте|раф|американо|эспрессо|флэт|шоколад$|венский', re.I)

EXCLUDE_FLAGS = {'size_anomaly', 'ambiguous_100g', 'missing_nutrition', 'incomplete_macros'}

def build(src, venue_id, venue_name, prefix, role_fn, groups_map, source_label):
    products, groups, order = [], {}, []
    for r in src['rows']:
        flags = set(r.get('flags') or [])
        n = nut(r.get('portion_nutrition'))
        cat = r['category']
        base, label, milk = split_variant(r['name'], cat)
        size = r.get('portion_size'); unit = r.get('portion_unit')
        status = 'secondary'
        notes = []
        alt = None
        if 'source_conflict' in flags and r.get('alternative_source'):
            a = nut(r['alternative_source'].get('source_nutrition'))
            if a and n:
                alt = a
                status = 'conflict'
                notes.append(f"Источники расходятся: {round(min(n['kcal'], a['kcal']))}–{round(max(n['kcal'], a['kcal']))} ккал")
        rng = r.get('estimate_portion_kcal_range')
        if not n and rng:
            status = 'estimate'; notes.append('Оценка: на порцию пересчитано из данных на 100 г, вес порции не подтверждён')
        if flags & {'size_anomaly'}: status = 'review'; notes.append('Цифры для этого объёма выглядят ошибочными (у меньшего объёма калорий больше), уточняется')
        if 'conflicting_volume' in flags: notes.append('Объём в меню и в источнике КБЖУ различается')
        if 'official_portion_changed' in flags:
            o = r.get('official_menu_observation') or {}
            notes.append(f"В официальном меню порция теперь {o.get('portion_size')} г; КБЖУ даны для {size} г")
        if 'volume_mass_conversion_unverified' in flags: notes.append('Пересчёт мл в граммы не подтверждён')
        if not n and not rng: status = 'missing'; notes.append('КБЖУ нет')
        if unit == 'ml' and n: notes.append('Для напитка 1 мл считается как 1 г')
        pid = None
        role, meals = role_fn(cat, r['name'])
        if n and not (flags & EXCLUDE_FLAGS) and size:
            pid = f"{prefix}-{r['id'].split('-')[-1]}"
            k = 100 / size
            per100 = {'kcal': round(n['kcal'] * k, 1), 'protein': None if n['protein'] is None else round(n['protein'] * k, 2),
                      'fat': None if n['fat'] is None else round(n['fat'] * k, 2), 'carbs': None if n['carbs'] is None else round(n['carbs'] * k, 2), 'fiber': None}
            if per100['protein'] is None: pid = None  # белок обязателен для подбора; без него — только меню
        if pid:
            disp = base + (f', {label}' if label else '') + (f', {milk} молоко' if milk and milk != 'коровье' else '') + (f', {size} мл' if unit == 'ml' else '')
            products.append({
                'id': pid, 'store': venue_id, 'name': disp, 'brand': venue_name, 'manufacturer': None,
                'category': groups_map.get(cat, cat), 'role': role, 'meals': meals, 'cuisine': None,
                'serve': 'hot' if HOT.search(r['name']) and role != 'drink' or re.search(r'капучино|латте|раф|американо|эспрессо|флэт|венский|горячий', r['name'], re.I) and 'Холод' not in cat and not re.search(r'айс', r['name'], re.I) else 'cold',
                'packageWeight': size, 'per100': per100, 'price': r.get('price_rub'), 'url': None,
                'allergens': [], 'allergensKnown': False, 'heating': 'none', 'heatingInstructions': None, 'airfryer': 'unknown',
                'portionable': False, 'source': source_label + (' (источники расходятся)' if status == 'conflict' else ''),
                'checkedAt': (r.get('source_date') or src.get('retrieved')), 'reliability': 'approximate', 'venue': True,
            })
        key = (cat, base)
        if key not in groups:
            order.append(key)
            groups[key] = {'id': f"{prefix}-g{len(order)}", 'name': base, 'group': groups_map.get(cat, cat), 'role': role,
                           'kind': 'drink' if role == 'drink' else 'food', 'variants': []}
        groups[key]['variants'].append({'label': label, 'milk': milk, 'size': size, 'unit': unit, 'price': r.get('price_rub'),
                                        'status': status, 'productId': pid, 'nutrition': n, 'alt': alt,
                                        'kcalRange': rng, 'notes': notes})
    menu = {'id': venue_id, 'name': venue_name, 'city': 'Москва', 'source': source_label, 'officialMenu': src.get('official_menu_url'),
            'retrieved': src.get('retrieved'), 'items': [groups[k] for k in order]}
    store = {'schemaVersion': 1, 'catalogVersion': src.get('retrieved', '') + '.1',
             'store': {'id': venue_id, 'name': venue_name, 'site': src.get('official_menu_url'), 'kind': 'venue'}, 'products': products}
    return store, menu

vit = json.load(open(sys.argv[1], encoding='utf-8'))
kar = json.load(open(sys.argv[2], encoding='utf-8'))
VIT_G = {'Бургеры и роллы: говядина': 'Бургеры', 'Бургеры и роллы: курица': 'Бургеры', 'Бургеры и роллы: рыба': 'Бургеры',
         'Картофель': 'Картофель', 'Снеки': 'Снеки', 'Салаты': 'Салаты и овощи', 'Овощи и фрукты': 'Салаты и овощи',
         'Выпечка': 'Выпечка', 'Круассаны': 'Выпечка', 'Торты и пирожные': 'Десерты', 'Мороженое': 'Десерты',
         'Молочные коктейли': 'Коктейли', 'Горячие напитки': 'Горячие напитки', 'Холодные напитки, соки и вода': 'Холодные напитки',
         'Завтраки': 'Завтраки', 'Соусы': 'Соусы'}
for (src, vid, vname, prefix, fn, gm, label) in [
    (vit, 'vkusnoitochka', 'Вкусно — и точка', 'vit', role_vit, VIT_G, 'Сторонние сайты (ufitlab.ru, nutribirdapp.ru), не данные сети'),
    (kar, 'karavaevy', 'Братья Караваевы', 'kar', role_kar, {}, 'Сторонний сайт (ufitlab.ru), не данные сети')]:
    store, menu = build(src, vid, vname, prefix, fn, gm, label)
    json.dump(store, open(f'src/data/stores/{vid}.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    json.dump(menu, open(f'src/data/venues/{vid}-msk.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    from collections import Counter
    print(vname, 'products', len(store['products']), 'groups', len(menu['items']), Counter(v['status'] for i in menu['items'] for v in i['variants']), Counter(p['role'] for p in store['products']))
