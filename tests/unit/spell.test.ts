/* Unit-тесты ядра орфографии (без DOM, с фейковым движком). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tokenize, isEligibleWord, detectLang, exclusionRanges, proseChunks, scanText, suggestions, isKnown, yoVariants, normalizeKey } from '../../spell-core'
import { parseWordList, exportWordList, addWord, removeWord, validWord, IgnoreSet, dedupeWords } from '../../spell-dict'

const lev = (a: string, b: string): number => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 0; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return d[a.length][b.length]
}
const xe = (s: string) => s.replace(/ё/g, 'е').replace(/Ё/g, 'Е')

// Фейковый движок: словарь + подсказки по расстоянию Левенштейна; заглавная форма принимается, если словарь знает слово в нижнем регистре.
class Fake {
  constructor(public words: string[], public ru = false) {}
  correct(w: string): boolean {
    if (this.words.includes(w)) return true
    if (w.length > 1 && /^\p{Lu}/u.test(w)) return this.words.includes(w[0].toLowerCase() + w.slice(1))
    return false
  }
  suggest(w: string): string[] {
    return this.words.filter(x => lev(x, w) <= (w.length > 6 ? 2 : 1) || (this.ru && xe(x) === xe(w))).slice(0, 10)
  }
}
void xe

// Заведомо верные слова для фейкового словаря. Ошибочные (превет, ашибка, ашибку, wurd, done, здесь) намеренно отсутствуют.
const ru = new Fake(['привет', 'мир', 'тексте', 'есть', 'исправить', 'цитаты', 'из', 'поле', 'описание', 'имя', 'слово', 'это', 'опять', 'текст', 'внутри', 'снаружи', 'задача', 'задачи', 'план', 'учёба', 'ёлка', 'книга', 'книгами', 'проект', 'раз', 'линия', 'жирный', 'ещё', 'чтение', 'заметка', 'обычный', 'и', 'в', 'на', 'не', 'что', 'кто-то', 'well-known'], true)
const en = new Fake(['hello', 'world', 'this', 'is', 'text', 'misspelled', 'word', 'note', 'task', 'here', "don't", 'well-known', 'known'], true)
const engines = { 'ru-RU': ru, 'en-US': en }

test('tokenize: offsets and keys', () => {
  const t = tokenize('Привет, мир! Hello-world it’s 42 task_id')
  assert.deepEqual(t.map(x => [x.word, x.from, x.to]), [['Привет', 0, 6], ['мир', 8, 11], ['Hello-world', 13, 24], ['it’s', 25, 29], ['task_id', 33, 40]])
  assert.equal(t[2].key, 'hello-world')
  assert.equal(normalizeKey('ЁЛКА'), 'ёлка')
  // B05: смещения в UTF-16 code units (эмодзи занимает две единицы)
  const e = tokenize('😀 Превет!')
  assert.deepEqual([e[0].word, e[0].from, e[0].to], ['Превет', 3, 9])
})

test('eligibility: skip identifiers, acronyms, numbers, mixed scripts', () => {
  for (const w of ['a', 'я', 'ООН', 'NSFW', 'task_id42', 'camelCase', 'преветWord', 'x2', 'И']) assert.equal(isEligibleWord(w), false, w)
  for (const w of ['привет', 'Hello', 'кто-то', "don't", 'Ёлка', 'мир', 'well-known']) assert.equal(isEligibleWord(w), true, w)
})

test('detectLang: by script; both enabled for mixed paragraph', () => {
  assert.equal(detectLang('Привет', ['ru-RU', 'en-US']), 'ru-RU')
  assert.equal(detectLang('Hello', ['ru-RU', 'en-US']), 'en-US')
  assert.equal(detectLang('Hello', ['ru-RU']), null)
  assert.equal(detectLang('Привет', ['en-US']), null)
})

const FIXTURE = '# Превет, мир!\n\nВ **тексте** есть ашибка. This is a misspelled wurd.\n- [ ] Исправить [ашибку](https://example.invalid/ашибка?q=превет)\n> Превет из цитаты.\n\n| Поле | Описание |\n| --- | --- |\n| Имя | Превет |\n\n`ашибка`  C:\\Notes\\ашибка.md  demo@example.invalid  task_id42\n<!-- Превет из обычного комментария -->\n```txt\n- [ ] Превет в коде\n<!-- - [ ] ашибка done -->\n```\n'

test('fixture §25.4: prose checked, syntax excluded', () => {
  const { issues } = scanText(FIXTURE, engines, { languages: ['ru-RU', 'en-US'], yoAware: true })
  const words = issues.map(i => i.word)
  // Проверяются: заголовок, абзац (ашибка, wurd), метка ссылки (ашибку), цитата, ячейки таблицы.
  assert.deepEqual(words, ['Превет', 'ашибка', 'wurd', 'ашибку', 'Превет', 'Превет'])
  for (const i of issues) assert.equal(FIXTURE.slice(i.from, i.to), i.word, JSON.stringify(i))
  // Ничего из кода/url/пути/почты/идентификатора/комментария/адреса ссылки.
  for (const i of issues) assert.ok(!/ашибка\?q|example|Notes|task_id42|в коде|комментария|https/.test(FIXTURE.slice(Math.max(0, i.from - 4), i.to + 4)), i.word)
  // Адрес ссылки с той же «ашибкой» исключён: ошибка только в метке.
  const link = issues.find(i => i.word === 'ашибку')!
  assert.ok(FIXTURE.slice(link.from, link.to) === 'ашибку' && FIXTURE[link.to] === ']')
})

test('exclusions: code fence, inline code, indented code, html comment, frontmatter', () => {
  const doc = '---\ntitle: Превет\n---\nТекст ашибка\n\n    Превет код\n\n```\nПревет\n```\n<!-- Превет -->\n`Превет` и <span title="Превет">слово</span>\n'
  const { issues } = scanText(doc, engines, { languages: ['ru-RU', 'en-US'], yoAware: true })
  assert.deepEqual(issues.map(i => i.word), ['ашибка'])
  // Внутри комментария-задачи ничего не проверяется (включая leaf64)
  assert.deepEqual(scanText('<!-- - [ ] Превет done -->\n', engines, { languages: ['ru-RU', 'en-US'], yoAware: true }).issues, [])
  assert.deepEqual(scanText('<!-- leaf64:0J/RgdC90L7QstCy0LXRgiBkb25l -->\n', engines, { languages: ['ru-RU', 'en-US'], yoAware: true }).issues, [])
  // «done» внутри прозы — не служебный суффикс
  const prose = 'Это слово done здесь.\n'
  assert.deepEqual(scanText(prose, engines, { languages: ['ru-RU', 'en-US'], yoAware: true }).issues.map(i => i.word), ['done', 'здесь'])
  // Незакрытый fence скрывает прозу до конца документа; после закрытия — снова проверяет
  assert.equal(scanText('Текст\n```\nПревет внутри\n', engines, { languages: ['ru-RU'], yoAware: true }).issues.length, 0)
  assert.deepEqual(scanText('Текст\n```\nПревет внутри\n```\nПревет снаружи\n', engines, { languages: ['ru-RU'], yoAware: true }).issues.map(i => i.word), ['Превет'])
})

test('exclusions: link label checked, destination with same typo skipped', () => {
  const doc = '- [ ] **жирный** [ашибка](https://example.invalid/ашибка) и ещё\n'
  const { issues } = scanText(doc, engines, { languages: ['ru-RU', 'en-US'], yoAware: true })
  assert.deepEqual(issues.map(i => [i.word, doc.slice(i.from, i.to)]), [['ашибка', 'ашибка']])
  const lb = doc.indexOf('[ашибка')
  assert.ok(issues[0].from === lb + 1 && issues[0].to === lb + 7, `${issues[0].from} ${issues[0].to} ${lb}`)
  assert.equal(doc.slice(lb, lb + 1), '[')
  assert.equal(doc[issues[0].to], ']')
})

test('B05: replacement offsets with emoji and code are UTF-16', () => {
  const doc = '😀 Превет!\n`Превет`\nПревет'
  const { issues } = scanText(doc, engines, { languages: ['ru-RU', 'en-US'], yoAware: true })
  assert.equal(issues.length, 2)
  const last = issues[1]
  assert.equal(doc.slice(last.from, last.to), 'Превет')
  assert.equal(last.to - last.from, 6)
  const fixed = doc.slice(0, last.from) + 'Привет' + doc.slice(last.to)
  assert.equal(fixed, '😀 Превет!\n`Превет`\nПривет')
  const first = issues[0]
  assert.equal(doc.slice(first.from, first.to), 'Превет'); assert.equal(first.from, 3)
  assert.equal(doc.slice(first.to, first.to + 1), '!')
})

test('B01: typo on line 3 only; BOM stripped snapshot', () => {
  const snap = '# План\n\nПревет!  \n<!-- заметка -->\n- [ ] Чтение'
  const { issues } = scanText(snap, engines, { languages: ['ru-RU', 'en-US'], yoAware: true })
  assert.deepEqual(issues.map(i => [i.word, i.from, i.to]), [['Превет', 8, 14]])
  // Та же строка с CRLF-нормализацией (снимок CodeMirror всегда LF)
  assert.equal(snap.slice(8, 14), 'Превет')
})

test('mixed languages: both dictionaries, capitalization, other-dictionary acceptance', () => {
  const doc = 'Привет hello world. Это text. Привет wurd и hello.\n'
  const { issues } = scanText(doc, engines, { languages: ['ru-RU', 'en-US'], yoAware: true })
  assert.deepEqual(issues.map(i => [i.word, i.lang]), [['wurd', 'en-US']])
  // Неизвестное слово с заглавной буквы в начале предложения — ошибка
  assert.deepEqual(scanText('Hello world. Wurd word here.\n', engines, { languages: ['ru-RU', 'en-US'], yoAware: true }).issues.map(i => i.word), ['Wurd'])
  // Известное слово с заглавной — не ошибка
  assert.deepEqual(scanText('Hello world.\n', engines, { languages: ['ru-RU', 'en-US'], yoAware: true }).issues, [])
  // Слово, принятое другим включённым словарём, считается верным (смешанный текст)
  en.words.push('абв')
  assert.equal(scanText('абв', engines, { languages: ['ru-RU', 'en-US'], yoAware: true }).issues.length, 0)
  assert.equal(scanText('абв', engines, { languages: ['ru-RU'], yoAware: true }).issues.length, 1)
  en.words.pop()
})

test('yo policy: е accepted when dictionary knows ё and vice versa', () => {
  const eY = new Fake(['ёлка', 'всё', 'привет'], true)
  const eE = new Fake(['елка', 'все', 'привет'], true)
  assert.equal(isKnown(eY, 'елка', 'ru-RU', true), true)
  assert.equal(isKnown(eY, 'елка', 'ru-RU', false), false)
  assert.equal(isKnown(eY, 'ёлка', 'ru-RU', true), true)
  assert.equal(isKnown(eE, 'ёлка', 'ru-RU', true), true)
  assert.equal(isKnown(eE, 'ёлка', 'ru-RU', false), false)
  assert.equal(isKnown(eE, 'всё', 'ru-RU', true), true)
  assert.equal(isKnown(new Fake(['привет'], true), 'превет', 'ru-RU', true), false)
  // Подсказка с ё, когда движок не дал вариантов
  const e2 = new Fake(['ёжик'], true); e2.suggest = () => []
  assert.deepEqual(suggestions(e2, 'ежик', 'ru-RU'), ['ёжик'])
  assert.deepEqual(yoVariants('ее'), ['ёе', 'её'])
})

test('suggestions: up to 5, distinct, not the word itself', () => {
  const s = suggestions(ru, 'превет', 'ru-RU')
  assert.ok(s.length > 0 && s.length <= 5, JSON.stringify(s))
  assert.ok(s.includes('привет'), JSON.stringify(s))
  assert.equal(new Set(s.map(x => x.toLowerCase())).size, s.length)
  assert.ok(!s.map(x => x.toLowerCase()).includes('превет'))
})

test('personal accepted words and per-document ignores do not touch document', () => {
  const doc = 'Превет и Превет и опять превет.'
  // Личный словарь: слово принято — ошибок нет, документ не меняется
  const accepted = new Set(['превет'])
  assert.equal(scanText(doc, engines, { languages: ['ru-RU'], yoAware: true, accepted }).issues.length, 0)
  // Игнор одного вхождения: пропадает только оно (остаются два «Превет» и одно «превет»)
  const ig = new IgnoreSet()
  ig.ignoreOne('Превет', 0, 6)
  assert.equal(scanText(doc, engines, { languages: ['ru-RU'], yoAware: true, accepted: ig.accepted(doc), ignored: ig.spans(doc) }).issues.length, 2)
  // Игнор всех: пропадает всё
  ig.ignoreAll('превет')
  assert.equal(scanText(doc, engines, { languages: ['ru-RU'], yoAware: true, accepted: ig.accepted(doc), ignored: ig.spans(doc) }).issues.length, 0)
  // Одиночный игнор перестаёт действовать, если слово в диапазоне изменилось
  const ig2 = new IgnoreSet(); ig2.ignoreOne('Превет', 0, 6)
  assert.equal(ig2.spans('Превет').length, 1)
  assert.equal(ig2.spans('Привет и Превет').length, 0)
  assert.equal(ig2.accepted('Привет и Превет').size, 0)
  // Второй документ не наследует игноры первого
  assert.equal(scanText('Превет', engines, { languages: ['ru-RU'], yoAware: true }).issues.length, 1)
})

test('revision id and stale results', () => {
  const r3 = scanText('Превет', engines, { languages: ['ru-RU'], yoAware: true, revision: 3 })
  const r4 = scanText('Превет', engines, { languages: ['ru-RU'], yoAware: true, revision: 4 })
  assert.ok(r3.issues[0].id.startsWith('3:')); assert.ok(r4.issues[0].id.startsWith('4:'))
  assert.notEqual(r3.issues[0].id, r4.issues[0].id)
})

test('inline code does not swallow following fenced block (regression)', () => {
  const doc = '---\ntitle: Превет\n---\nТекст ашибка\n\n    Превет код\n\n```\nПревет\n```\n<!-- Превет -->\n`Превет` и <span title="Превет">слово</span>\n'
  const ex = exclusionRanges(doc)
  assert.ok(ex.some(e => e.kind === 'front'), 'frontmatter не исключён')
  assert.deepEqual(proseChunks(doc).map(c => c.text), ['Текст ашибка', 'и', 'слово'])
  const r = scanText(doc, engines, { languages: ['ru-RU', 'en-US'], yoAware: true })
  assert.deepEqual(r.issues.map(i => i.word), ['ашибка'], 'в прозе должна остаться только «ашибка»: ' + JSON.stringify(r.issues.map(i => i.word)))
})

test('chunks: bound size, no split words, offsets map to source', () => {
  const parts: string[] = []
  for (let i = 0; i < 3000; i++) parts.push(i % 7 ? 'слово' : 'ашибка')
  const doc = parts.join(' ')
  for (const max of [200, 1024, 16384]) {
    const chunks = proseChunks(doc, max)
    assert.ok(chunks.length >= 1)
    for (const c of chunks) {
      assert.ok(c.to - c.from <= max * 1.5 + 64, `${c.to - c.from} > ${max}`)
      assert.equal(doc.slice(c.from, c.to), c.text)
      assert.ok(/^[\p{L}]/u.test(c.text[0]) && /[\p{L}]/u.test(c.text[c.text.length - 1]), c.text.slice(0, 12))
    }
    const { issues } = scanText(doc, engines, { languages: ['ru-RU'], yoAware: true })
    const expected = parts.filter(x => x === 'ашибка').length
    assert.equal(issues.length, expected)
    for (const i of issues) assert.equal(doc.slice(i.from, i.to), 'ашибка')
  }
})

test('large document: 2000 lines scanned quickly', () => {
  const doc = 'Привет мир, это текст задачи и слово.\n'.repeat(2000)
  const t0 = Date.now()
  const r = scanText(doc, engines, { languages: ['ru-RU', 'en-US'], yoAware: true })
  const dt = Date.now() - t0
  assert.equal(r.issues.length, 0)
  assert.ok(dt < 3000, `took ${dt} ms`)
})

test('personal dictionary: import, dedupe, limits, export', () => {
  assert.equal(validWord('Привет'), true); assert.equal(validWord('ёлка'), true)
  assert.equal(validWord('два слова'), false); assert.equal(validWord('C:\\путь'), false); assert.equal(validWord('a\u0001b'), false)
  assert.equal(validWord('x'.repeat(129)), false); assert.equal(validWord('x'.repeat(128)), true)
  const rep = parseWordList('\uFEFFёлка\r\nПревет\n\nпревет\nдва слова\nC:\\evil.exe\n  нормальное  \n')
  assert.ok(rep.ok); assert.equal(rep.added, 3); assert.equal(rep.duplicates, 1); assert.equal(rep.rejected, 2)
  assert.deepEqual(rep.words, ['ёлка', 'Превет', 'нормальное'])
  assert.equal(parseWordList('a'.repeat(2 * 1024 * 1024 + 1)).ok, false)
  assert.equal(parseWordList('ок\u0000').ok, false)
  const a = addWord(['Привет'], 'привет'); assert.equal(a.added, false)
  assert.ok(addWord(['Привет'], '!!').error)
  assert.deepEqual(removeWord(['Привет', 'мир'], 'ПРИВЕТ'), ['мир'])
  assert.equal(exportWordList(['ёлка', 'Ёлка', 'мир']), 'ёлка\nмир\n')
  // Превышение лимита: фатальная ошибка, словарь не меняется
  const letters = 'абвгдежзиклмнопрстуфхцчшщыэюя'
  const word = (n: number) => { let s = 'слово'; do { s += letters[n % letters.length]; n = Math.floor(n / letters.length) } while (n > 0); return s }
  const big = Array.from({ length: 50005 }, (_, i) => word(i + 1000)).join('\n')
  const r2 = parseWordList(big, [])
  assert.equal(r2.ok, false); assert.match(String(r2.fatal), /50000/)
  assert.equal(dedupeWords(['a', 'A', 'b']).length, 2)
})
