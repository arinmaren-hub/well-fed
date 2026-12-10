# 1.21.2: 20–30 свежих продуктов из «Азбуки вкуса» (решение по разбору, P2). Идентичность товара, вес и цена — с карточки av.ru.
# КБЖУ — с карточки, если она его показывает (reliability verified); если на карточке «—», справочные значения
# USDA FoodData Central / таблицы Скурихина (reliability approximate) с указанием источника. Повторный запуск ничего не дублирует.
import json, sys
path = 'src/data/stores/azbuka.json'
d = json.load(open(path))
ids = {p['id'] for p in d['products']}
CARD = 'Официальная карточка товара на av.ru'
REF = {
  'grapes': 'Справочно: USDA FoodData Central 174683 (виноград без косточек). На карточке av.ru КБЖУ нет',
  'straw': 'Справочно: таблицы химического состава (Скурихин), клубника. На карточке av.ru КБЖУ нет',
  'rasp': 'Справочно: таблицы химического состава (Скурихин), малина. На карточке av.ru КБЖУ нет',
  'cuc': 'Справочно: таблицы химического состава (Скурихин), огурцы грунтовые. На карточке av.ru КБЖУ нет',
  'pep': 'Справочно: таблицы химического состава (Скурихин), перец сладкий красный. На карточке av.ru КБЖУ нет',
}
F, V = ('Фрукты и ягоды', 'fruit', ['breakfast', 'snack']), ('Овощи', 'veg', ['lunch', 'dinner', 'snack'])
# id, name, kind, weight, price, kcal, protein, fat, carbs, piece g, brand, ref
ROWS = [
  ('284483', 'Яблоки сезонные, 500 г', F, 500, 99, 47, 0.4, 0.4, 9.8, 180, None, None),
  ('262271', 'Яблоки гренни смит, «Просто Азбука», 4 шт., 600 г', F, 600, 218, 48, 0.4, 0.4, 9.7, None, None, None),
  ('227115', 'Груши форелл, 500 г', F, 500, 249, 47, 0.4, 0.3, 10.3, 130, None, None),
  ('212680', 'Апельсины, 500 г', F, 500, 124, 47, 0.94, 0.12, 11.75, 200, None, None),
  ('109365', 'Киви золотое, 500 г', F, 500, 1180, 61, 1.14, 0.52, 14.66, 90, None, None),
  ('1018925', 'Гранат зёрна, «Оранжевая Марка», 250 г', F, 250, 740, 52, 0.9, None, 13.9, None, 'Оранжевая Марка', None),
  ('382032', 'Зёрна граната, «Уже готово», 120 г', F, 120, 438, 52, 0.9, None, 13.9, None, None, None),
  ('574952', 'Помело очищенный дольки, 250 г', F, 250, 498, 37.6, 0.8, None, 8.6, None, None, None),
  ('452737', 'Ананас кубики нарезанные, Fresco, 170 г', F, 170, 378, 52, 0.3, 0.1, 11.8, None, 'Fresco', None),
  ('425148', 'Дыня резаная полукольца, «Азбука вкуса», 300 г', F, 300, 590, 35, 0.6, 0.3, 7.4, None, None, None),
  ('573808', 'Смесь ягод и фруктов: манго, киви, клубника, голубика, малина, 210 г', F, 210, 798, 47, 0.8, 0.4, 10, None, None, None),
  ('436201', 'Фруктовый микс: питахайя, клубника, киви, ананас, Mosaic, 200 г', F, 200, 568, 48, 0.6, 0.3, 10.2, None, 'Mosaic', None),
  ('053049', 'Голубика, 125 г', F, 125, 258, 37, 1, None, 7.7, None, None, None),
  ('263558', 'Виноград белый без косточки, «Артфрут», 500 г', F, 500, 698, 69, 0.7, 0.2, 18.1, None, 'Артфрут', 'grapes'),
  ('331087', 'Клубника «Сонюшко», 250 г', F, 250, 760, 41, 0.8, 0.4, 7.5, None, None, 'straw'),
  ('154398', 'Малина, Seasons, 125 г', F, 125, 698, 46, 0.8, 0.5, 8.3, None, 'Seasons', 'rasp'),
  ('380991', 'Огурцы короткоплодные, 300 г', V, 300, 278, 15, 0.8, 0.1, 2.8, 100, None, 'cuc'),
  ('216369', 'Перец мини сладкий в шейкере, 150 г', V, 150, 378, 26, 1.3, 0.1, 4.9, 30, None, 'pep'),
  ('350353', 'Морковь мини, 250 г', V, 250, 148, 35, 0.64, 0.13, 8.24, None, None, None),
  ('558334', 'Морковные палочки хрустящие, «Белая Дача», 80 г', V, 80, 59.9, 35, 1.3, 0.1, 6.9, None, 'Белая Дача', None),
  ('583960', 'Сельдерей и морковь нарезанные, 160 г', V, 160, 238, 22.7, 1.2, 0.1, 4.67, None, None, None),
  ('471480', 'Морковные палочки и яблочные дольки, «Белая Дача», 80 г', V, 80, 78.9, 40, 1, 0.5, 8, None, 'Белая Дача', None),
  ('558332', 'Рукола «Пряная рукола», «Белая Дача», 50 г', V, 50, 229, 18.2, 1.5, 0.2, 2, None, 'Белая Дача', None),
  ('558330', 'Салатный микс «Браво»: шпинат, мангольд, рукола, «Белая Дача», 50 г', V, 50, 217, 19.8, 1.9, 0.2, 2, None, 'Белая Дача', None),
  ('316306', 'Свёкла варёная очищенная, 500 г', V, 500, 148, 48, 1.6, 0.3, 9.7, None, None, None),
]
added = 0
for i, name, (cat, role, meals), w, price, k, P, Fa, C, piece, brand, ref in ROWS:
  pid = 'av-' + i
  if pid in ids: print('skip dup', pid); continue
  calc = P * 4 + (Fa or 0) * 9 + C * 4
  if abs(calc - k) > max(15, 0.15 * k): sys.exit(f'mismatch {pid} {k} {calc}')
  p = {'id': pid, 'store': 'azbuka', 'name': name, 'manufacturer': brand, 'category': cat, 'role': role, 'meals': meals,
       'cuisine': None, 'serve': 'cold', 'packageWeight': w, 'per100': {'kcal': k, 'protein': P, 'fat': Fa, 'carbs': C, 'fiber': None},
       'price': price, 'url': f'https://av.ru/i/{i}/', 'allergens': [], 'allergensKnown': False, 'heating': 'none',
       'heatingInstructions': None, 'airfryer': 'unknown', 'portionable': True,
       'source': REF[ref] if ref else CARD, 'checkedAt': '2026-12-10', 'reliability': 'approximate' if ref else 'verified'}
  if brand: p['brand'] = brand
  if piece: p['piece'] = {'unit': 'шт', 'grams': piece}
  d['products'].append(p); ids.add(pid); added += 1
d['catalogVersion'] = sys.argv[1] if len(sys.argv) > 1 else d['catalogVersion']
json.dump(d, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=2); open(path, 'a').write('\n')
print('added', added, 'total', len(d['products']))
