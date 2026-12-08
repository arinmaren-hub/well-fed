# Слияние TSV (id, name, manufacturer, category, role, meals, serve, heating, packageWeight, kcal, protein, fat, carbs, price, allergens, cuisine) в azbuka.json.
# Запуск: python3 scripts/merge-catalog-tsv.py "/tmp/catN/*.tsv" <catalogVersion>
import re as _re
RETIRED=set(_re.findall(r"'(av-\d+)'",open('src/data/retired.ts').read()))
import json,glob,sys
path='src/data/stores/azbuka.json'
d=json.load(open(path))
ids={p['id'] for p in d['products']}
piece={'230418':150,'283493':80,'282609':80,'093541':150}
added=0
num=lambda x: float(x) if '.' in x else int(x)
for f in sorted(glob.glob(sys.argv[1])):
  for line in open(f,encoding='utf-8'):
    line=line.rstrip('\n')
    if not line.strip(): continue
    c=line.split('\t'); c+=['']*(16-len(c))
    i,name,man,cat,role,meals,serve,heat,pw,kcal,pr,fat,carb,price,al,cu=c[:16]
    pid='av-'+i
    if pid in ids: print('skip dup',pid); continue
    k,P,F,C=num(kcal),num(pr),num(fat),num(carb)
    calc=P*4+F*9+C*4
    if abs(calc-k)>max(15,0.15*k): print('skip mismatch',pid,name,k,calc); continue
    if P+F+C>100.5: print('skip impossible (Б+Ж+У>100 г)',pid,name,P+F+C); continue
    if pid in RETIRED: print('skip retired',pid); continue
    al=[a for a in al.split(',') if a]
    p={"id":pid,"store":"azbuka","name":name,"manufacturer":man or None,"category":cat,"role":role,
       "meals":meals.split(','),"cuisine":(cu or None),"serve":serve,
       "packageWeight":int(pw),"per100":{"kcal":k,"protein":P,"fat":F,"carbs":C,"fiber":None},
       "price":num(price) if price else None,"url":f"https://av.ru/i/{i}/","allergens":al,"allergensKnown":bool(al),
       "heating":heat,"heatingInstructions":None,"airfryer":"unknown","portionable":True,
       "source":"Официальная карточка товара на av.ru","checkedAt":"2026-12-08","reliability":"verified"}
    if i in piece: p['piece']={'unit':'шт','grams':piece[i]}
    d['products'].append(p); ids.add(pid); added+=1
d['catalogVersion']=sys.argv[2]
json.dump(d,open(path,'w',encoding='utf-8'),ensure_ascii=False,indent=2); open(path,'a').write('\n')
print('added',added,'total',len(d['products']))
