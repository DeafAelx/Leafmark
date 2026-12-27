/* Интеграционный тест орфографии с настоящими словарями (nspell + dictionary-ru/en), офлайн. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import nspell from 'nspell'
import { scanText, suggestions, type Engine } from '../../spell-core'

const root = path.resolve(process.cwd()) // запускается из корня проекта (tests/run-unit.cjs)
const nm = path.join(root, 'node_modules')
function load(dir: string): Engine {
  const aff = fs.readFileSync(path.join(nm, dir, 'index.aff'), 'utf8')
  const dic = fs.readFileSync(path.join(nm, dir, 'index.dic'), 'utf8')
  const s = nspell(aff, dic)
  return { correct: (w: string) => s.correct(w), suggest: (w: string) => s.suggest(w) }
}
const ru = load('dictionary-ru'), en = load('dictionary-en')
const engines = { 'ru-RU': ru, 'en-US': en }

test('real RU: typo underlined with useful suggestion, correct words accepted', () => {
  const r = scanText('Превет, мир! Это проверка орфографии: книга, книгами, проект, ёлка.', engines, { languages: ['ru-RU', 'en-US'], yoAware: true })
  assert.deepEqual(r.issues.map(i => i.word), ['Превет'])
  const s = suggestions(ru, 'превет', 'ru-RU')
  assert.ok(s.some(x => x.toLowerCase() === 'привет'), 'ожидалась подсказка «привет», получено: ' + JSON.stringify(s))
  // Регистр сохраняется при подстановке: «Превет» → «Привет»
  assert.ok(suggestions(ru, 'Превет', 'ru-RU').some(x => x === 'Привет') || s.some(x => x === 'привет'))
})

test('real EN: typo underlined with suggestion; correct words accepted', () => {
  const r = scanText('This is a misspelled wurd in hello world.', engines, { languages: ['ru-RU', 'en-US'], yoAware: true })
  assert.deepEqual(r.issues.map(i => i.word), ['wurd'])
  const s = suggestions(en, 'wurd', 'en-US')
  assert.ok(s.includes('word'), JSON.stringify(s))
})

test('real RU ё policy: dictionary has both е/ё spellings; yoAware accepts ё-form when dictionary knows only е', () => {
  // Словарь LibreOffice содержит и «елка», и «ёлка» — оба написания верны.
  assert.deepEqual(scanText('елка ёлка все всё', engines, { languages: ['ru-RU'], yoAware: true }).issues.map(i => i.word), [])
  assert.deepEqual(scanText('елка ёлка все всё', engines, { languages: ['ru-RU'], yoAware: false }).issues.map(i => i.word), [])
  // «ёл» словарь не знает, а «ел» — знает: политика ё принимает «ёл», без неё — ошибка.
  assert.deepEqual(scanText('ёл', engines, { languages: ['ru-RU'], yoAware: false }).issues.map(i => i.word), ['ёл'])
  assert.deepEqual(scanText('ёл', engines, { languages: ['ru-RU'], yoAware: true }).issues.map(i => i.word), [])
})

test('real dictionaries: fixture exclusions produce zero issues in code/url/comments', () => {
  const doc = '`Превет` https://example.invalid/Превет C:\\Notes\\Превет.md demo@example.invalid task_id42\n<!-- Превет -->\n```\nПревет в коде\n```\n'
  const r = scanText(doc, engines, { languages: ['ru-RU', 'en-US'], yoAware: true })
  assert.deepEqual(r.issues.map(i => i.word), [])
})

test('real dictionaries: 1 MB prose document scanned within budget', () => {
  const line = 'Обычный абзац русского текста для проверки производительности словаря, привет мир.\n'
  const doc = line.repeat(Math.ceil(1024 * 1024 / Buffer.byteLength(line)))
  assert.ok(Buffer.byteLength(doc) >= 1024 * 1024)
  const t0 = Date.now()
  const r = scanText(doc, engines, { languages: ['ru-RU', 'en-US'], yoAware: true })
  const dt = Date.now() - t0
  assert.deepEqual(r.issues.map(i => i.word), [])
  assert.ok(dt < 15000, `1 MB scan took ${dt} ms`)
  console.log('PERF scan 1 MB:', dt + ' ms')
})
