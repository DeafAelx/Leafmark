# Словари и движок орфографии Leafmark 0.3.2

Проверка орфографии выполняется полностью локально, без сети. Движок — [nspell](https://github.com/wooorm/nspell) 2.1.5 (лицензия MIT), реализация Hunspell-совместимых словарей на JavaScript; работает в Web Worker. Словари распространяются по своим лицензиям (не под лицензией nspell).

| Язык | Пакет | Версия | Лицензия | Слов в .dic | .aff SHA-256 | .dic SHA-256 |
|---|---|---|---|---|---|---|
| ru-RU | dictionary-ru | 3.0.0 | BSD-3-Clause | 146269 | `38ce7d4af78e211e9bafe4bf7e3d6a2c420591136cb738ec6648f8fdf6524cd7` | `f6047416a0204adbecf3a451b874ec8a97ee37e2cbc714466ef04d8dbcc0d6fc` |
| en-US | dictionary-en | 4.0.0 | (MIT AND BSD) | 49568 | `8ae1f19d4840d957728ad90555d5a8dff6cc5c046279c95ff0c00fc0a0136c7b` | `f0b1a234bd178bdd01875b2a392a9647f888b8fe879f79c52aae62c2759b3647` |

## Происхождение словарей

- **dictionary-ru** (dictionary-ru@3.0.0) — русский словарь из проекта LibreOffice (расширение ru_RU), перенесённый в npm-пакет; лицензия BSD-3-Clause, текст в `LICENSE-dictionary-ru.txt`. Формат: Hunspell `.aff`/`.dic` в UTF-8.
- **dictionary-en** (dictionary-en@4.0.0) — американский английский словарь SCOWL (кодировка Hunspell), пакет woorm; лицензия MIT AND BSD, текст в `LICENSE-dictionary-en.txt`.
- **nspell** (2.1.5) — MIT, текст в `LICENSE-nspell.txt`.

## Что где используется

Файлы `ru_RU.aff/.dic` и `en_US.aff/.dic` лежат в `dictionaries/` как исходные данные. Скрипт `scripts/prepare-dicts.cjs` вшивает их в `dict-data.generated.ts` (строки), а `scripts/build-worker.cjs` собирает `spell-worker.generated.ts` (готовый код воркера). Поэтому отдельные файлы рядом с `Leafmark.exe` не требуются: словари внутри исполняемого файла и внутри `Leafmark.html`. Пользовательский словарь хранится отдельно, в %APPDATA%/local.leafmark.editor/dictionaries/personal.json.

Проверка: `node tests/run-unit.cjs` (включая интеграционные тесты с настоящими словарями).
