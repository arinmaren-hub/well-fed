# Сборка общего справочника продуктов

Скрипты на стороне разработчика. В приложение попадает только `src/data/reference/foods.json`.

```sh
python3 scripts/reference-foods/build.py fetch    # один раз: скачать наборы в ~/.cache/well-fed-reference (или $WF_REF_CACHE)
python3 scripts/reference-foods/build.py          # собрать foods.json из curation.txt
python3 scripts/reference-foods/search.py sr persimmon raw   # найти запись в наборе (sr | fnd | fndds | cofid)
npx vitest run src/test/reference-foods.test.ts   # проверка выпуска
```

Нужен Python 3.10+ и `openpyxl` (для CoFID). Хосты: `fdc.nal.usda.gov`, `assets.publishing.service.gov.uk`.

## Источники и лицензии

| Набор | Версия | Файл | Лицензия |
|---|---|---|---|
| USDA FoodData Central — SR Legacy | 2018-04 | FoodData_Central_sr_legacy_food_json_2018-04.zip | CC0 1.0 (public domain) |
| USDA FoodData Central — Foundation Foods | 2026-10-29 | FoodData_Central_foundation_food_json_2026-10-29.zip | CC0 1.0 |
| USDA FoodData Central — FNDDS | 2021-2023 | FoodData_Central_survey_food_json_2024-10-31.zip | CC0 1.0 |
| UK CoFID (McCance and Widdowson's) | 2021 | McCance_Widdowsons_Composition_of_Foods_Integrated_Dataset_2021..xlsx | Open Government Licence v3.0 |

USDA просит указывать FoodData Central как источник; OGL требует атрибуцию «Contains public sector information licensed under the Open Government Licence v3.0». Обе строки лежат в `attribution` выпуска. SHA-256 файлов зафиксированы в `sources.py`: другой файл — сборка останавливается.

## Как переносятся цифры

- **Ккал**: USDA Energy (208), для Foundation без неё — Atwater specific (958), затем general (957). CoFID — KCALS.
- **Белки/жиры**: как в источнике. CoFID «Tr» (следы) = 0, «N» (не измерено) = `null`.
- **Углеводы — без клетчатки**, как на российских этикетках: USDA carbohydrate by difference − total dietary fiber. Если клетчатки в записи нет, углеводы оставляем как есть и пишем это в `note`. CoFID: available carbohydrate (уже без волокон).
- **Клетчатка**: USDA total dietary fiber (291); CoFID — только AOAC fibre. NSP (метод Englyst) не подставляем: другой метод, обычно ниже. Нет значения — `null`, не 0.
- **Доля съедобной части**: CoFID «Edible proportion» (у USDA FDC в выгрузке её нет); источник пишется в `note`.
- **Бытовые меры**: порции из записи USDA (`p:`), точный пересчёт (`/N`: 5 веточек ÷ 5, ст. л. ÷ 3 = ч. л.), оценка от порции (`*k`) или явная оценка с причиной (`e:`). Тип каждого веса виден в `units[].source`.

## Чего нет и почему

- **Бородинский хлеб, творог, кефир, ряженка, сметана по ГОСТ** и другие российские продукты: в USDA и CoFID их нет или есть только непохожие аналоги. Не подменяем: для них нужен российский источник (Скурихин/Тутельян) с номером записи — его машинно доступной версии с понятной лицензией пока нет. Такие продукты обычно есть в каталоге магазина с этикеткой.
