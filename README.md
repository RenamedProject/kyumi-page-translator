<p align="center">
  <img src="icons/icon128.png" width="96" height="96" alt="KYUMI Page Translator">
</p>

<h1 align="center">KYUMI Page Translator</h1>

<p align="center">
  Автоматический перевод страниц для браузеров на движке Chromium · Manifest V3 · Google Translate
</p>

<p align="center">
  <a href="https://github.com/RenamedProject/kyumi-page-translator/actions/workflows/test.yml"><img alt="tests" src="https://github.com/RenamedProject/kyumi-page-translator/actions/workflows/test.yml/badge.svg"></a>
  <img alt="version" src="https://img.shields.io/badge/version-1.2.1-ff8c1a">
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
| 📖 **Словарь по клику** | Клик по переведённому абзацу — карточка «оригинал + перевод» с кнопкой «Копировать» |
| 🏷️ **Перевод атрибутов** | `title`, `alt`, `placeholder`, `aria-label` — опционально (по умолчанию выкл.) |
| 🔁 **Режим сайтов** | Спрашивать каждый раз / раз за сессию / не предлагать; «Разрешить» и «Спросить снова» в popup |
| 🎹 **Хоткей** | `Alt+Shift+T`; кнопка «Изменить сочетание» открывает настройки сочетаний браузера |
| 🌐 **4 языка интерфейса** | English · Русский · Deutsch · Українська (или как в системе) |
| ⚙️ **Гибкие настройки** | Режим, задержка автоперевода, лимиты, сайты-исключения (с поддоменами, `*.example.com`) |
| 📊 **Прогресс** | В popup: «Переводим… X/Y», статус страницы, кнопки «Перевести выделенное» и «Показать оригинал» |

> Перевод идёт через бесплатный веб-эндпоинт `translate.googleapis.com`.

## Скриншоты

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/offer.png" alt="Плашка-предложение перевести страницу"><br><sub><b>Плашка-предложение</b> — страница на английском</sub></td>
    <td width="50%"><img src="docs/screenshots/translated.png" alt="Страница после перевода"><br><sub><b>Перевод</b> — разметка и блоки кода не тронуты</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/selection.png" alt="Перевод выделенного текста"><br><sub><b>Перевод выделенного</b> — бабл рядом с выделением</sub></td>
    <td width="50%"><img src="docs/screenshots/tooltip.png" alt="Тултип с оригиналом"><br><sub><b>Тултип с оригиналом</b> — при наведении на абзац</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/dictionary.png" alt="Словарь по клику на переведённый абзац"><br><sub><b>Словарь</b> — клик по абзацу: оригинал, перевод, «Копировать»</sub></td>
    <td width="50%"><img src="docs/screenshots/popup.png" alt="Popup расширения"><br><sub><b>Popup</b> — статус, языки, перевод выделенного, «Показать оригинал»</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/screenshots/options.png" alt="Настройки расширения"><br><sub><b>Настройки</b> — 5 секций: перевод, страницы, сайты, интерфейс, «О программе»</sub></td>
  </tr>
</table>

## Установка

**Из GitHub Releases (рекомендуется)**

1. Скачай **последний релиз** → [`Releases`](https://github.com/RenamedProject/kyumi-page-translator/releases/latest) → `kyumi-page-translator-<версия>.zip` и распакуй в папку.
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
node tests/run.js                                                      # 40 юнит-проверок (без зависимостей)
node tests/headless/mock-run.js --browser helium-browser --extension "$PWD"   # 28 проверок офлайн (fetch-мок)
node tests/headless/run.js --browser helium-browser --extension "$PWD"        # 6 проверок с сетью
```

Подробнее — [`tests/README.md`](tests/README.md).

## Структура

```
kyumi-translator/
├── manifest.json            MV3-манифест (version 1.2.1)
├── background.js            service worker: API, состояние вкладок, badge, меню, команды
├── shared/
│   ├── util.js              языки, определение языка, hostOf/isBlocked
│   ├── langs.js             каталог Google (кэш + negative-cache)
│   ├── settings.js          chrome.storage.sync + i18n
│   └── translator.js        клиент Google Translate (батчи, LRU, ретраи, дедуп)
├── content/
│   ├── dom.js               обход DOM, блоки кода, нарезка длинных узлов, атрибуты
│   ├── widget.js            плашка/бабл/тултип/словарь (shadow DOM)
│   ├── session.js           состояние страницы, passId, WeakSet/WeakMap, siteMode-сессия
│   ├── pass.js              проход перевода (две волны), observer динамики
│   ├── selection.js         перевод выделенного
│   ├── tooltip.js           тултип с оригиналом + словарь по клику
│   └── content.js           сценарий страницы: плашка, сообщения, настройки, boot
├── popup/ · options/        интерфейс и настройки
├── icons/ · _locales/       иконка M и сообщения en/ru/de/uk
├── docs/                    USAGE.md · PERFORMANCE.md · LIMITATIONS.md · screenshots/
├── scripts/pack.sh          сборка ZIP для релиза
├── scripts/release.sh       версия + тесты + ZIP + тег
└── tests/                   юнит (node) + headless CDP (офлайн/сеть)
```

## Сборка релиза

```bash
scripts/pack.sh          # → dist/kyumi-page-translator-1.2.1.zip (только файлы расширения)
scripts/release.sh 1.2.1 # версия везде + CHANGELOG-проверка + тесты + ZIP + тег v1.2.1
```

ZIP прикрепляется к GitHub Release; после правок обновление ставится кнопкой
**«Обновить»** на странице расширений. CI
([`.github/workflows/test.yml`](.github/workflows/test.yml)) гоняет юнит-тесты
и `node --check` на каждый push/PR.

## Документация

- [`docs/USAGE.md`](docs/USAGE.md) — как пользоваться: плашка, popup, хоткей, меню, тултип, словарь, выделение, настройки.
- [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md) — скорость: батчи, кэш, ретраи, две волны; заметки по Helium.
- [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md) — известные ограничения.
- [`CHANGELOG.md`](CHANGELOG.md) — история версий.

## Лицензия

[MIT](LICENSE) — свободно используйте, изменяйте и распространяйте, сохраняя текст лицензии.
