# Тесты KYUMI Page Translator

Две части:

1. **Юнит-тесты (node, без браузера)** — `node tests/run.js`
   или по одному: `node tests/dom.test.js`, `node tests/util.test.js`,
   `node tests/translator.test.js`, `node tests/settings.test.js`,
   `node tests/session.test.js`.
   Зависимостей нет: используются только встроенные модули Node (`assert`, `fs`, `path`, `vm`).

2. **Headless-сценарий в Helium/Chromium** — `tests/headless/`.
   Требуется node 18+ и `ws` (или встроенный `WebSocket` в node 22+).
   Скрипт сам поднимает тестовую страницу, запускает браузер с `--load-extension`,
   подключается по CDP и проверяет: плашку, перевод, «Оригинал», блоки кода,
   динамический контент, настройки.

```bash
# из корня расширения
node tests/run.js
node tests/headless/run.js --browser helium-browser --extension "$PWD"        # с сетью (Google)
node tests/headless/mock-run.js --browser helium-browser --extension "$PWD"   # офлайн: fetch в service worker подменён заглушкой
```

`--browser` — путь/имя Chromium-браузера (`helium-browser`, `chromium`, `google-chrome`).
Браузер запускается с временным профилем (`--user-data-dir` в /tmp), так что
твой профиль не затрагивается. Требуется доступ к translate.googleapis.com.

## Что покрыто

| Файл | Что проверяет |
|---|---|
| `dom.test.js` | `isSkippedElement` (код не трогаем, инлайн `<code>`, `pre`, `.highlight`), `buildChunks`, `chunkPayload`, `splitOversized` (границы реза, склейка без потерь), `attrNode` и `TRANSLATE_ATTRS` |
| `util.test.js` | `normalizeLang`, `langName`, `guessLang` (латиница/кириллица/иероглифы, fa vs ar, новые стоп-слова), `hostOf`, `isBlocked` (+ `*.domain`, схема, путь, порт, `www`) |
| `translator.test.js` | батч (порядок, `sl=auto` с тегами языка), дедупликация, кэш, ретрай 429, поштучный фолбэк |
| `settings.test.js` | плейсхолдеры `$1`/`{name}` (в т.ч. поведение Helium), `makeT`, дефолты (siteMode, translateAttributes), 4 локали + `detectSystemLocale` |
| `session.test.js` | состояние сессии (`active/busy/progress/records`), `passId` (устаревшие ответы), `record/forget` узлов, `siteMode: once` (mark / wasOffered / clear) |
| `headless/run.js` | плашка, перевод, «Оригинал», неизменность кода, динамический абзац, RU-страница (есть сеть) |
| `headless/mock-run.js` | то же без сети: `fetch` в service worker подменён детерминированными ответами + регрессия «перевод → оригинал → перевод тех же узлов» + выбор исходного/целевого языка в плашке + перевод выделенного (бабл, Esc) + тултип с оригиналом (реальный mouse move) + перевод атрибутов (`title`, `alt`, `placeholder`, откат «Оригиналом», выкл. по умолчанию) + словарь по клику (оригинал+перевод, «Копировать», Esc) + `siteMode: once` (повторное открытие без плашки, «Спросить снова») |
