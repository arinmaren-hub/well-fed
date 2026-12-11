# Исходная иконка Well Fed (до зимней)

Копия `public/icons/` до версии 1.25.1. Чтобы вернуть после праздников:

```sh
cp design/icons-original/*.png design/icons-original/*.svg public/icons/
rm public/icons/favicon-32.png
```

и в `index.html` вернуть `<link rel="icon" type="image/svg+xml" href="icons/icon.svg" />`.
Имена файлов в манифесте не менялись, поэтому переустанавливать приложение не нужно.
