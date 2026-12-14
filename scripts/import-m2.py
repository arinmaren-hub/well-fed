"""Меню «М2 Органик Клуб» (Москва) → каталог Well Fed.
Запуск: python3 -I scripts/import-m2.py
Источник: карточка ресторана в 2ГИС (основное меню сети, «Обновлено 30 октября 2026»), КБЖУ на 100 г — из меню ресторана.
Веса порций в источнике нет: вес — оценка Well Fed (типичная ресторанная порция), поэтому статус 'estimate'
и reliability 'approximate'. Цены не храним (правило проекта: цен нигде нет)."""
import json, os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = 'https://2gis.ru/moscow/firm/70000001037170896/tab/prices'
SOURCE = '2ГИС: меню ресторана на 100 г (обновлено 30.10.2026); вес порции — оценка Well Fed'
CHECKED = '2026-12-14'

B, LD, LDS = ['breakfast'], ['lunch', 'dinner'], ['lunch', 'dinner', 'snack']
# группа, название, описание, ккал, Б, Ж, У (на 100 г), оценка порции (г), роль, приёмы, подача
MENU = [
 ('Завтраки', 'Шакшука', 'Яйца в томатном соусе с перцем, тыквенная бриошь', 170, 6, 10, 15, 300, 'breakfast', B, 'hot'),
 ('Завтраки', 'Классические блины', None, 250, 5, 14, 26, 180, 'breakfast', B, 'hot'),
 ('Завтраки', 'Оладьи кефирные', None, 220, 6, 10, 27, 200, 'breakfast', B, 'hot'),
 ('Завтраки', 'Круассан классический', None, 400, 8, 21, 46, 70, 'dessert', ['breakfast', 'snack'], 'cold'),
 ('Завтраки', 'Овсяная каша на молоке', 'Со сливочным маслом и сиропом агавы, без добавок', 210, 3, 16, 14, 250, 'breakfast', B, 'hot'),
 ('Завтраки', 'Яйцо Бенедикт со слабосолёной неркой', None, 300, 11, 14, 30, 230, 'breakfast', B, 'hot'),
 ('Завтраки', 'Омлет с томатами и зеленью', 'Без добавок', 190, 10, 16, 2, 200, 'breakfast', B, 'hot'),
 ('Завтраки', 'Глазунья из зелёных яиц с томатами и зеленью', 'Без добавок', 180, 9, 15, 1, 180, 'breakfast', B, 'hot'),
 ('Завтраки', 'Сырники со сметаной', 'С ягодами и миндалём', 194, 10, 8, 20, 220, 'breakfast', B, 'hot'),
 ('Завтраки', 'Скрэмбл с томатами и зеленью', 'Из трёх яиц', 230, 11, 20, 1, 200, 'breakfast', B, 'hot'),
 ('Закуски', 'Тартар из говядины', 'С картофельными чипсами', 241, 12, 14, 16, 180, 'main', LD, 'cold'),
 ('Закуски', 'Паштет из печени органического цыплёнка', 'С виноградным желе и хлебом', 226, 11, 14, 13, 150, 'snack', LDS, 'cold'),
 ('Закуски', 'Сырная тарелка', 'Фермерские сыры, мёд, виноград, крекеры', 290, 15, 16, 21, 200, 'snack', ['snack'], 'cold'),
 ('Закуски', 'Салат овощной', 'Томаты, огурцы, редис, зелень', 35, 1, 2, 3, 220, 'veg', LD, 'cold'),
 ('Закуски', 'Фермерский салат', 'Куриная грудка су-вид, томаты, огурцы, яйцо', 144, 7, 11, 3, 230, 'salad', LD, 'cold'),
 ('Супы', 'Куриный бульон', 'С грудкой, домашней лапшой и яйцом', 148, 8, 11, 3, 350, 'soup', LD, 'hot'),
 ('Супы', 'Томлёный борщ', 'С говядиной, вишней и черносливом, брускетта', 125, 4, 9, 7, 350, 'soup', LD, 'hot'),
 ('Горячие блюда', 'Котлета из говядины', 'С картофельной пеной и салатом из редиса', 226, 8, 18, 8, 300, 'meal', LD, 'hot'),
 ('Горячие блюда', 'Котлета из курицы', 'С картофельной пеной и салатом из редиса', 165, 10, 10, 9, 300, 'meal', LD, 'hot'),
 ('Горячие блюда', 'Пельмени с телятиной и фермерской сметаной', 'В сливочном соусе с капустой', 269, 10, 17, 20, 280, 'meal', LD, 'hot'),
 ('Горячие блюда', 'Чизбургер', 'Фермерская говядина, органический сыр', 184, 6, 12, 14, 300, 'sandwich', LDS, 'hot'),
 ('Горячие блюда', 'Бефстроганов с картофельным пюре', None, 217, 7, 17, 9, 330, 'meal', LD, 'hot'),
 ('Горячие блюда', 'Блин с припёком', 'С белой рыбой и тигровыми креветками', 168, 8, 11, 9, 220, 'meal', LD, 'hot'),
 ('Горячие блюда', 'Спагетти с цыплёнком', 'Со шпинатом в сливочном соусе', 305, 12, 20, 20, 320, 'meal', LD, 'hot'),
 ('Гарниры', 'Овощи гриль', None, 58, 2, 2, 8, 180, 'veg', LD, 'hot'),
 ('Гарниры', 'Пюре картофельное', None, 188, 2, 15, 12, 200, 'side', LD, 'hot'),
 ('Гарниры', 'Брокколи с пармезаном', None, 99, 4, 7, 4, 150, 'side', LD, 'hot'),
 ('Гарниры', 'Батат фри', 'С карамельным соусом и домашним майонезом', 160, 1, 8, 22, 180, 'side', LDS, 'hot'),
]

products, items = [], []
for n, (group, name, desc, k, p, f, c, g, role, meals, serve) in enumerate(MENU, 1):
    pid = f'm2-{n:03d}'
    products.append({
        'id': pid, 'store': 'm2', 'name': name, 'brand': 'М2 Органик Клуб', 'manufacturer': None,
        'category': group, 'role': role, 'meals': meals, 'cuisine': None, 'serve': serve, 'packageWeight': g,
        'per100': {'kcal': float(k), 'protein': float(p), 'fat': float(f), 'carbs': float(c), 'fiber': None},
        'price': None, 'url': None, 'allergens': [], 'allergensKnown': False, 'heating': 'none', 'heatingInstructions': None,
        'airfryer': 'unknown', 'portionable': False, 'source': SOURCE, 'checkedAt': CHECKED, 'reliability': 'approximate', 'venue': True,
    })
    r = lambda x: round(x * g / 100)
    notes = [f'КБЖУ на 100 г — из меню ресторана; вес порции ≈ {g} г — оценка Well Fed']
    if desc: notes.insert(0, desc)
    items.append({'id': f'm2-g{n}', 'name': name, 'group': group, 'role': role, 'kind': 'food', 'variants': [{
        'label': None, 'milk': None, 'size': g, 'unit': 'g', 'price': None, 'status': 'estimate', 'productId': pid,
        'nutrition': {'kcal': float(r(k)), 'protein': float(r(p)), 'fat': float(r(f)), 'carbs': float(r(c))},
        'alt': None, 'kcalRange': None, 'notes': notes}]})

store = {'schemaVersion': 1, 'catalogVersion': '2026-12-14.1',
         'store': {'id': 'm2', 'name': 'М2 Органик Клуб', 'site': 'https://www.m2-cafe.ru/', 'kind': 'venue'}, 'products': products}
menu = {'id': 'm2', 'name': 'М2 Органик Клуб', 'city': 'Москва', 'source': 'Меню ресторана в 2ГИС (КБЖУ на 100 г), вес порций — оценка Well Fed',
        'about': 'КБЖУ на 100 г взяты из меню ресторана, а вес порции мы оценили сами, поэтому калории примерные и всё записывается как оценка.',
        'officialMenu': SRC, 'retrieved': CHECKED, 'items': items}
for path, obj in [('src/data/stores/m2.json', store), ('src/data/venues/m2-msk.json', menu)]:
    with open(os.path.join(ROOT, path), 'w', encoding='utf-8') as fh:
        json.dump(obj, fh, ensure_ascii=False, indent=1); fh.write('\n')
print(len(products), 'позиций')
