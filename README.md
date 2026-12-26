<p align="center">
  <img src="icons/icon128.png" width="96" height="96" alt="KYUMI Page Translator">
</p>

<h1 align="center">KYUMI Page Translator</h1>

<p align="center">
  Автоматический перевод страниц для браузеров на движке Chromium · Manifest V3 · Google Translate
</p>

<p align="center">
  <img alt="version" src="https://img.shields.io/badge/version-1.1.0-ff8c1a">
  <img alt="platform" src="https://img.shields.io/badge/platform-Chromium%20%7C%20Chrome%20%7C%20Helium%20%7C%20Brave%20%7C%20Edge-3d4046">
  <img alt="license" src="https://img.shields.io/badge/license-MIT-3d4046">
</p>

---

**KYUMI Page Translator** — лёгкое расширение с компактной плашкой-предложением
«Перевести страницу?». Работает во всех Chromium-браузерах: Chrome, Chromium,
Helium, Brave, Edge, Vivaldi, Opera.

## Возможности

| | |
|---|---|
| 🇬🇧 **Плашка-предложение** | Появляется в правом верхнем углу на странице на другом языке: «Перевести с English на Русский?» → **Перевести** / **Не предлагать на сайте** / **×** |
| 🌍 **249 языков** | Каталог из Google API, выбор исходного и целевого языка прямо в плашке |
| 📄 **Перевод по DOM** | Разметка, ссылки и стили сохраняются; блоки кода (`pre`, `.highlight`, `table.code`) не трогаются |
| ↩️ **Оригинал** | Одна кнопка возвращает исходный текст |
| ♻️ **Динамический контент** | SPA-роутинг и бесконечные ленты дотягиваются до перевода |
| ⌨️ **Хоткей и меню** | `Alt+Shift+T` — перевести/оригинал · правый клик — перевод страницы, выделенного и «не предлагать» |
| 🖱️ **Перевод выделенного** | Выделил → правый клик → компактный бабл с переводом рядом (Esc / клик вне — закрыть) |
| 💬 **Тултип с оригиналом** | Наведи на переведённый абзац — покажет исходный текст |
| ⚙️ **Гибкие настройки** | Режим (спрашивать / всегда / никогда), сайты-исключения, язык интерфейса (система / ru / en) |
| 📊 **Прогресс** | В popup: «Переводим… X/Y», статус страницы |

> Перевод идёт через бесплатный веб-эндпоинт `translate.googleapis.com`.

## Установка

**Из GitHub Releases (рекомендуется)**

1. Скачай [`kyumi-page-translator-1.1.0.zip`](https://github.com/RenamedProject/kyumi-page-translator/releases/latest/download/kyumi-page-translator-1.1.0.zip) и распакуй в папку.
2. Открой `chrome://extensions` (или `helium://extensions`, `edge://extensions`, `brave://extensions`).
3. Включи **Режим разработчика** → **Загрузить распакованное** → выбери папку.
4. Иконка **K** появится на панели.

**Из исходников**

```bash
git clone https://github.com/RenamedProject/kyumi-page-translator.git
cd kyumi-page-translator
# затем chrome://extensions → Загрузить распакованное → эта папка
```

**Без установки (флаг запуска, пример для Helium)**

Добавь путь в `~/.config/helium-browser-flags.conf` к строке `--load-extension=...`:

```
--load-extension=/usr/share/omarchy/default/chromium/extensions/copy-url,...,/path/to/kyumi-page-translator
```

## Тесты

```bash
node tests/run.js                                                      # 30 юнит-проверок (без зависимостей)
node tests/headless/mock-run.js --browser helium-browser --extension "$PWD"   # 15 проверок офлайн (fetch-мок)
node tests/headless/run.js --browser helium-browser --extension "$PWD"        # 6 проверок с сетью
```

Подробнее — [`tests/README.md`](tests/README.md).

## Структура

```
kyumi-translator/
├── manifest.json            MV3-манифест (version 1.1.0)
├── background.js            service worker: API, состояние вкладок, badge, меню, команды
├── shared/
│   ├── util.js              языки, определение языка, hostOf/isBlocked
│   ├── langs.js             каталог Google (кэш + negative-cache)
│   ├── settings.js          chrome.storage.sync + i18n
│   └── translator.js        клиент Google Translate (батчи, LRU, ретраи, дедуп)
├── content/
│   ├── dom.js               обход DOM, блоки кода, нарезка длинных узлов
│   ├── widget.js            плашка/бабл/тултип (shadow DOM)
│   ├── selection.js         перевод выделенного
│   ├── tooltip.js           тултип с оригиналом
│   └── content.js           сценарий страницы: предложение, перевод, observer
├── popup/ · options/        интерфейс и настройки
├── icons/ · _locales/       иконка M и сообщения en/ru
├── docs/                    PERFORMANCE.md · LIMITATIONS.md
├── scripts/pack.sh          сборка ZIP для релиза
└── tests/                   юнит (node) + headless CDP (офлайн/сеть)
```

## Сборка релиза

```bash
scripts/pack.sh     # → dist/kyumi-page-translator-1.1.0.zip (только файлы расширения)
```

ZIP прикрепляется к GitHub Release; после правок обновление ставится кнопкой
**«Обновить»** на странице расширений.

## Документация

- [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md) — скорость: батчи, кэш, ретраи, две волны; заметки по Helium.
- [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md) — известные ограничения.
- [`CHANGELOG.md`](CHANGELOG.md) — история версий.

## Лицензия

[MIT](LICENSE) — свободно используйте, изменяйте и распространяйте, сохраняя текст лицензии.
