"""Меню Senti Menti (Москва, ул. Солянка, 1/2 стр. 1, итальянское бистро) → каталог Well Fed.
Запуск: python3 -I scripts/import-senti-menti.py
Названия блюд: карточка ресторана в 2ГИС (меню обновлено 26.11.2025) и обзор «Москвич Mag» (25.11.2024).
КБЖУ и веса ресторан не публикует: и вес, и КБЖУ на 100 г — оценка Well Fed по типичному рецепту
(статус 'guess', reliability 'approximate'). Цены не храним."""
import json, os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = 'https://2gis.ru/moscow/firm/70000001093401978/tab/prices'
SOURCE = 'Названия — меню ресторана (2ГИС, 26.11.2025; «Москвич Mag», 2024); вес и КБЖУ — оценка Well Fed по типичному рецепту'
CHECKED = '2026-12-14'
LD, LDS, S = ['lunch', 'dinner'], ['lunch', 'dinner', 'snack'], ['snack']
# группа, название, описание, вес (г), Б, Ж, У на 100 г (оценка), роль, приёмы, подача
MENU = [
 ('Закуски', 'Кростини с цыплёнком и трюфелем', None, 120, 10, 12, 22, 'snack', LDS, 'cold'),
 ('Закуски', 'Пончетти из сыра', 'Сырные пончики', 150, 12, 18, 28, 'snack', LDS, 'hot'),
 ('Закуски', 'Аранчини', 'Жареные рисовые шарики', 180, 8, 12, 30, 'snack', LDS, 'hot'),
 ('Закуски', 'Чикетти с хрустящим баклажаном и пармезаном', 'Венецианский мини-бутерброд', 90, 7, 12, 25, 'snack', S, 'cold'),
 ('Закуски', 'Чикетти с грушей и муссом из горгонзолы', 'Венецианский мини-бутерброд', 90, 7, 14, 30, 'snack', S, 'cold'),
 ('Закуски', 'Вителло тоннато', 'Телятина с соусом из тунца', 150, 18, 14, 2, 'main', LDS, 'cold'),
 ('Закуски', 'Перцы с тунцом', 'Перцы со сливочной начинкой и стружкой тунца', 150, 8, 14, 6, 'snack', LDS, 'cold'),
 ('Закуски', 'Карпаччо из говядины', None, 120, 20, 10, 1, 'main', LDS, 'cold'),
 ('Закуски', 'Мортаделла, страчателла и фисташки', None, 180, 13, 24, 5, 'snack', LDS, 'cold'),
 ('Салаты', 'Салат Панцанелла с бурратой', 'Томаты, хлеб, буррата', 280, 6, 11, 10, 'salad', LD, 'cold'),
 ('Супы', 'Пряный крем-суп из тыквы с креветками', None, 300, 4, 5, 7, 'soup', LD, 'hot'),
 ('Пицца', 'Пицца Страчателла и трюфель', 'Неаполитанская, целая', 420, 11, 11, 30, 'meal', LD, 'hot'),
 ('Пицца', 'Пицца с креветками, цукини и песто', 'Неаполитанская, целая', 430, 11, 9, 29, 'meal', LD, 'hot'),
 ('Пицца', 'Пицца с форелью и страчателлой', 'Неаполитанская, целая', 430, 12, 10, 29, 'meal', LD, 'hot'),
 ('Паста', 'Лазанья', None, 350, 9, 10, 14, 'meal', LD, 'hot'),
 ('Паста', 'Феттучини со страчателлой и трюфелем', None, 300, 9, 12, 26, 'meal', LD, 'hot'),
 ('Паста', 'Паккери аррабиата с бурратой', None, 320, 8, 8, 25, 'meal', LD, 'hot'),
 ('Паста', 'Лимонные феттучини с креветками', None, 300, 9, 8, 24, 'meal', LD, 'hot'),
 ('Паста', 'Равиоли с креветками', None, 250, 10, 10, 24, 'meal', LD, 'hot'),
 ('Паста', 'Феттучини с белыми грибами и вёшенками', None, 300, 7, 10, 25, 'meal', LD, 'hot'),
 ('Паста', 'Мафальдине с креветками и вонголе', None, 300, 10, 7, 24, 'meal', LD, 'hot'),
 ('Паста', 'Шпинатные феттучини с форелью', None, 300, 10, 9, 23, 'meal', LD, 'hot'),
 ('Горячее', 'Форель со спагетти из цукини и цитрусовым соусом', None, 280, 13, 9, 4, 'main', LD, 'hot'),
 ('Горячее', 'Стейк Денвер с картофелем фри', None, 400, 15, 14, 14, 'meal', LD, 'hot'),
 ('Горячее', 'Цыплёнок по-милански с соусом тартар', 'Отбивная в панировке', 280, 15, 15, 12, 'main', LD, 'hot'),
 ('Десерты', 'Тирамису', None, 150, 6, 20, 28, 'dessert', S, 'cold'),
 ('Десерты', 'Шоколадный баскский чизкейк', None, 140, 7, 24, 26, 'dessert', S, 'cold'),
 ('Десерты', 'Меренговый торт с малиной', None, 140, 4, 15, 40, 'dessert', S, 'cold'),
 ('Десерты', 'Семифредо с фисташками', None, 120, 5, 18, 25, 'dessert', S, 'cold'),
 ('Десерты', 'Аффогато', 'Мороженое с эспрессо', 120, 4, 8, 20, 'dessert', S, 'cold'),
 ('Десерты', 'Равиоли с муссом ананас-базилик', 'Десерт', 120, 4, 10, 30, 'dessert', S, 'cold'),
 ('Десерты', 'Гречишный медовик с молочным шоколадом', None, 130, 5, 18, 45, 'dessert', S, 'cold'),
]

products, items = [], []
for n, (group, name, desc, g, p, f, c, role, meals, serve) in enumerate(MENU, 1):
    k = round(4 * p + 9 * f + 4 * c)
    pid = f'sm-{n:03d}'
    products.append({
        'id': pid, 'store': 'sentimenti', 'name': name, 'brand': 'Senti Menti', 'manufacturer': None,
        'category': group, 'role': role, 'meals': meals, 'cuisine': 'italian', 'serve': serve, 'packageWeight': g,
        'per100': {'kcal': float(k), 'protein': float(p), 'fat': float(f), 'carbs': float(c), 'fiber': None},
        'price': None, 'url': None, 'allergens': [], 'allergensKnown': False, 'heating': 'none', 'heatingInstructions': None,
        'airfryer': 'unknown', 'portionable': False, 'source': SOURCE, 'checkedAt': CHECKED, 'reliability': 'approximate', 'venue': True,
    })
    r = lambda x: float(round(x * g / 100))
    notes = [f'Вес ≈ {g} г и КБЖУ — оценка Well Fed по типичному рецепту']
    if desc: notes.insert(0, desc)
    items.append({'id': f'sm-g{n}', 'name': name, 'group': group, 'role': role, 'kind': 'food', 'variants': [{
        'label': None, 'milk': None, 'size': g, 'unit': 'g', 'price': None, 'status': 'guess', 'productId': pid,
        'nutrition': {'kcal': r(k), 'protein': r(p), 'fat': r(f), 'carbs': r(c)},
        'alt': None, 'kcalRange': None, 'notes': notes}]})

store = {'schemaVersion': 1, 'catalogVersion': '2026-12-14.1',
         'store': {'id': 'sentimenti', 'name': 'Senti Menti', 'site': SRC, 'kind': 'venue'}, 'products': products}
menu = {'id': 'sentimenti', 'name': 'Senti Menti', 'city': 'Москва',
        'source': 'Названия блюд — меню ресторана (2ГИС, «Москвич Mag»); вес и КБЖУ — оценка Well Fed',
        'about': 'Ресторан не публикует КБЖУ и вес блюд, поэтому калории — наша оценка по типичному рецепту, всё записывается как примерное. Меню могло обновиться.',
        'officialMenu': SRC, 'retrieved': CHECKED, 'items': items}
for path, obj in [('src/data/stores/sentimenti.json', store), ('src/data/venues/sentimenti-msk.json', menu)]:
    with open(os.path.join(ROOT, path), 'w', encoding='utf-8') as fh:
        json.dump(obj, fh, ensure_ascii=False, indent=1); fh.write('\n')
print(len(products), 'позиций')
