// Готовит словари для бандла: копирует .aff/.dic из node_modules в dictionaries/,
// считает SHA-256, пишет dictionaries/README.md и генерирует dict-data.generated.ts.
// Запуск: node scripts/prepare-dicts.cjs  (перед сборкой; результат коммитится).
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dictionaries');
fs.mkdirSync(out, { recursive: true });
const pkgs = [
  { lang: 'ru', id: 'ru-RU', pkg: 'dictionary-ru', files: { aff: 'ru_RU.aff', dic: 'ru_RU.dic' } },
  { lang: 'en', id: 'en-US', pkg: 'dictionary-en', files: { aff: 'en_US.aff', dic: 'en_US.dic' } },
];
const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');
const meta = [];
for (const p of pkgs) {
  const dir = path.join(root, 'node_modules', p.pkg);
  const pj = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const aff = fs.readFileSync(path.join(dir, 'index.aff'));
  const dic = fs.readFileSync(path.join(dir, 'index.dic'));
  fs.writeFileSync(path.join(out, p.files.aff), aff);
  fs.writeFileSync(path.join(out, p.files.dic), dic);
  let lic = '';
  for (const name of ['license', 'LICENSE', 'license.md', 'LICENSE.md']) { const f = path.join(dir, name); if (fs.existsSync(f)) { lic = fs.readFileSync(f, 'utf8'); break; } }
  fs.writeFileSync(path.join(out, `LICENSE-${p.pkg}.txt`), lic);
  meta.push({ lang: p.lang, id: p.id, pkg: p.pkg, version: pj.version, license: pj.license, aff: p.files.aff, dic: p.files.dic, affSha: sha(aff), dicSha: sha(dic), affBytes: aff.length, dicBytes: dic.length, words: parseInt(dic.toString('utf8').split(/\r?\n/)[0], 10) || 0 });
}
const ns = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/nspell/package.json'), 'utf8'));
const nspellLic = fs.readFileSync(path.join(root, 'node_modules/nspell/license'), 'utf8');
fs.writeFileSync(path.join(out, 'LICENSE-nspell.txt'), nspellLic);
let readme = `# Словари и движок орфографии Leafmark ${require('../package.json').version}\n\n`;
readme += `Проверка орфографии выполняется полностью локально, без сети. Движок — [nspell](https://github.com/wooorm/nspell) ${ns.version} (лицензия ${ns.license}), реализация Hunspell-совместимых словарей на JavaScript; работает в Web Worker. Словари распространяются по своим лицензиям (не под лицензией nspell).\n\n`;
readme += `| Язык | Пакет | Версия | Лицензия | Слов в .dic | .aff SHA-256 | .dic SHA-256 |\n|---|---|---|---|---|---|---|\n`;
for (const m of meta) readme += `| ${m.id} | ${m.pkg} | ${m.version} | ${m.license} | ${m.words} | \`${m.affSha}\` | \`${m.dicSha}\` |\n`;
readme += `\n## Происхождение словарей\n\n`;
readme += `- **dictionary-ru** (${meta[0].pkg}@${meta[0].version}) — русский словарь из проекта LibreOffice (расширение ru_RU), перенесённый в npm-пакет; лицензия BSD-3-Clause, текст в \`LICENSE-dictionary-ru.txt\`. Формат: Hunspell \`.aff\`/\`.dic\` в UTF-8.\n`;
readme += `- **dictionary-en** (${meta[1].pkg}@${meta[1].version}) — американский английский словарь SCOWL (кодировка Hunspell), пакет woorm; лицензия MIT AND BSD, текст в \`LICENSE-dictionary-en.txt\`.\n`;
readme += `- **nspell** (${ns.version}) — MIT, текст в \`LICENSE-nspell.txt\`.\n\n`;
readme += `## Что где используется\n\nФайлы \`ru_RU.aff/.dic\` и \`en_US.aff/.dic\` лежат в \`dictionaries/\` как исходные данные. Скрипт \`scripts/prepare-dicts.cjs\` вшивает их в \`dict-data.generated.ts\` (строки), а \`scripts/build-worker.cjs\` собирает \`spell-worker.generated.ts\` (готовый код воркера). Поэтому отдельные файлы рядом с \`Leafmark.exe\` не требуются: словари внутри исполняемого файла и внутри \`Leafmark.html\`. Пользовательский словарь хранится отдельно, в %APPDATA%/local.leafmark.editor/dictionaries/personal.json.\n\nПроверка: \`node tests/run-unit.cjs\` (включая интеграционные тесты с настоящими словарями).\n`;
fs.writeFileSync(path.join(out, 'README.md'), readme);
const ts = `// СГЕНЕРИРОВАНО scripts/prepare-dicts.cjs — не редактировать вручную.\n// Словари: dictionary-ru ${meta[0].version} (${meta[0].license}), dictionary-en ${meta[1].version} (${meta[1].license}).\n` +
  `export const DICT_META = ${JSON.stringify(meta.map(m => ({ lang: m.lang, id: m.id, version: m.version, license: m.license, affSha: m.affSha, dicSha: m.dicSha, words: m.words })), null, 1)} as const\n` +
  `export const RU_AFF = ${JSON.stringify(fs.readFileSync(path.join(out, 'ru_RU.aff'), 'utf8'))}\n` +
  `export const RU_DIC = ${JSON.stringify(fs.readFileSync(path.join(out, 'ru_RU.dic'), 'utf8'))}\n` +
  `export const EN_AFF = ${JSON.stringify(fs.readFileSync(path.join(out, 'en_US.aff'), 'utf8'))}\n` +
  `export const EN_DIC = ${JSON.stringify(fs.readFileSync(path.join(out, 'en_US.dic'), 'utf8'))}\n`;
fs.writeFileSync(path.join(root, 'dict-data.generated.ts'), ts);
console.log('dicts:', meta.map(m => `${m.id} ${m.version} ${m.words} words`).join('; '), '| dict-data.generated.ts', (ts.length / 1e6).toFixed(2) + ' MB');
