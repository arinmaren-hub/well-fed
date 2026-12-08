# Проставляет поле brand магазинным товарам (не кулинарии). Запуск: python3 scripts/set-brands.py write
import json,re,sys
path='src/data/stores/azbuka.json'
d=json.load(open(path))
CUL={'уже готово','считаем калории','taste of','почти готово'}
CULCAT={'Горячие блюда','Гарниры','Салаты','Супы','Сэндвичи','Готовые комплексные блюда','Завтраки','Сырники','Каши','Птица','Мясо','Рыба','Закуски','Омлеты','Морепродукты','Десерты'}
COUNTRY=re.compile(r'^(Россия|Бельгия|Великобритания|Беларусь|Италия|Турция|Сербия|Греция|Франция|Германия|Испания|Швейцария|Армения|Азербайджан|Эквадор)',re.I)
def brand(p):
  low=p['name'].lower()
  if any(c in low for c in CUL): return None
  segs=[s.strip() for s in re.split(r',\s*',p['name'])[1:]]
  for s in segs:
    if not s or re.match(r'^[\d≈~]',s) or COUNTRY.match(s) or s.lower() in ('нарезка','бзмж') or re.match(r'^порция',s): continue
    if not (s.startswith('«') or s[0].isupper()): continue
    b=re.sub(r'\s*\(.*$','',s).strip('«»" ').strip()
    if b.lower() in CUL: return None
    if p['category'] in CULCAT and b.lower()=='азбука вкуса': return None
    if not ('«' in s or re.match(r'^[A-Z]',s) or s[0].isupper()): continue
    return b
  return None
out=[]
for p in d['products']:
  b=brand(p)
  if b: p['brand']=b
  else: p.pop('brand',None)
  out.append((p['category'],b,p['name']))
if len(sys.argv)>1:
  json.dump(d,open(path,'w',encoding='utf-8'),ensure_ascii=False,indent=2); open(path,'a').write('\n')
for o in out: print(o[0],'|',o[1],'|',o[2][:70])
