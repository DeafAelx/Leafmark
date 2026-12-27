/* Чистое ядро орфографии: токенизация, исключения разметки, выбор языка,
 * политика ё/е, нормализация. Без DOM и без движка — движок подключается
 * снаружи (в worker'е — nspell, в unit-тестах — фейковый провайдер).
 *
 * Единицы смещений: UTF-16 code units BOM-free LF-нормализованного снимка
 * (ровно то, что хранит CodeMirror). Диапазоны полуоткрытые [from, to). */
import { parse } from './offline.js'

export type Lang = 'ru-RU' | 'en-US'

export interface Span { from: number; to: number }
export interface Issue extends Span { id: string; word: string; lang: Lang }
export interface ScanOptions {
  /** Включённые языки в порядке приоритета. */
  languages: Lang[]
  /** Учитывать ё: «е» принимается, если словарь знает «ё» (и наоборот). */
  yoAware: boolean
  /** Уже принятые ключи слов (личный словарь + игнорируемые в документе), lower-case NFC. */
  accepted?: Set<string>
  /** Диапазоны «пропустить один раз» (сессионный игнор одного вхождения). */
  ignored?: Span[]
  /** Ревизия снимка: попадает в Issue.id и отсекает устаревшие результаты. */
  revision?: number
}

/** Слово: буквы, цифры и подчёркивания (идентификаторы отсеются позже), дефисы/апострофы внутри. */
const WORD_RE = /[\p{L}\p{M}\p{N}_]+(?:['’\-][\p{L}\p{M}\p{N}_]+)*/gu

export interface Token extends Span { word: string; key: string }

/** Разбивает строку на слова с сохранением смещений (относительно base). */
export function tokenize(text: string, base = 0): Token[] {
  const out: Token[] = []
  for (const m of text.matchAll(WORD_RE)) {
    const word = m[0]
    if (!/\p{L}/u.test(word)) continue // чистые числа не слова
    const from = base + m.index!
    out.push({ from, to: from + word.length, word, key: normalizeKey(word) })
  }
  return out
}

export function normalizeKey(word: string): string { return word.normalize('NFC').toLowerCase().replace(/’/g, "'") }

/**
 * Стоит ли проверять слово: одиночные буквы, короткие аббревиатуры (все заглавные),
 * идентификаторы (snake_case, camelCase, с цифрами) и смешение алфавитов пропускаем.
 */
export function isEligibleWord(word: string): boolean {
  // camelCase / PascalCase / snake_case / с цифрами — идентификаторы, не проза.
  if (/[\p{Ll}][\p{Lu}]/u.test(word)) return false
  // дефис разделяет слово на части; апостроф — внутренний символ слова (don't, it’s)
  const parts = word.split('-')
  for (const p of parts) {
    const letters = [...p]
    if (letters.length < 2) return false
    if (letters.length <= 5 && letters.every(ch => /\p{Lu}/u.test(ch))) return false
    if (!/^[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*$/u.test(p)) return false
  }
  const scripts = new Set<string>()
  for (const ch of word) {
    if (/\p{Script=Cyrillic}/u.test(ch)) scripts.add('cyr')
    else if (/\p{Script=Latin}/u.test(ch)) scripts.add('lat')
  }
  return scripts.size === 1
}

export type Script = 'cyr' | 'lat' | 'other'
export function scriptOf(word: string): Script {
  for (const ch of word) { if (/\p{Script=Cyrillic}/u.test(ch)) return 'cyr'; if (/\p{Script=Latin}/u.test(ch)) return 'lat' }
  return 'other'
}

/** Язык слова в режиме «Авто»: по алфавиту; null — слово не для включённых языков. */
export function detectLang(word: string, enabled: Lang[]): Lang | null {
  const s = scriptOf(word)
  if (s === 'cyr') return enabled.includes('ru-RU') ? 'ru-RU' : null
  if (s === 'lat') return enabled.includes('en-US') ? 'en-US' : null
  return null
}

/* ---------- Структурные исключения Markdown ---------- */

export interface ExRange extends Span { kind: 'code' | 'url' | 'html' | 'comment' | 'dest' | 'front' }

const URL_RE = /(?:https?|ftp|file):\/\/[^\s<>)\]"'`]+|www\.[^\s<>)\]"'`]+/gi
const EMAIL_RE = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu
const PATH_RE = /(?:[A-Za-z]:\\|\\\\[\w.$-]+\\)[^\s<>"'`)\]]*|(?:^|[\s(])(?:\.{1,2}\/|\/)[\w.\-/]+/g

interface Ex { from: number; to: number; kind: ExRange['kind'] }

/**
 * Диапазоны, которые не проверяются: fenced/indented код, inline-код,
 * HTML-комментарии и теги, frontmatter, URL/почта/пути, адреса ссылок и
 * сносок, разметка (маркеры списков, заголовков, таблиц, выделения).
 * Задачи в комментариях (`<!-- - [ ] … done -->`, leaf64) целиком относятся
 * к комментариям и не проверяются в 0.3.0 (см. README, ограничения).
 */
export function exclusionRanges(text: string): ExRange[] {
  const out: Ex[] = []
  const add = (from: number, to: number, kind: Ex['kind']) => { if (to > from) out.push({ from, to, kind }) }

  // Frontmatter в самом начале документа: --- … --- или ... на отдельной строке.
  const fm = /^---\r?\n(?:[\s\S]*?\r?\n)?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text)
  if (fm) add(0, fm[0].length, 'front')

  // Построчный разбор: fenced code, indented code, комментарии.
  const body = text.startsWith('\uFEFF') ? text.slice(1) : text
  const rows = parse(body)
  let pos = 0
  let fence: { ch: string; n: number; start: number } | null = null
  let inComment = false
  let listSeen = false
  for (const r of rows) {
    const ls = pos, le = pos + r.raw.length + r.eol.length
    pos = le
    const t = r.raw.trimStart()
    if (fence) {
      add(ls, le, 'code')
      if (t.length >= fence.n && [...t.trimEnd()].every(c => c === fence.ch)) fence = null
      continue
    }
    if (inComment) {
      add(ls, le, 'comment')
      if (r.raw.includes('-->')) inComment = false
      continue
    }
    if (t.startsWith('```') || t.startsWith('~~~')) {
      const ch = t[0]
      let n = 0; while (t[n] === ch) n++
      fence = { ch, n, start: ls }
      add(ls, le, 'code')
      continue
    }
    if (t.startsWith('<!--')) {
      add(ls, le, 'comment')
      if (!r.raw.includes('-->')) inComment = true
      continue
    }
    if (r.kind === 'ul' || r.kind === 'ol') listSeen = true
    else if (r.kind === 'h') listSeen = false
    // Отступный код: 4 пробела/таб вне списков (как в model.rs).
    if (!listSeen && t !== '' && /^(?: {4}|\t)/.test(r.raw)) add(ls, le, 'code')
  }

  // Inline-код: пары обратных кавычек одинаковой длины в пределах одной строки.
  // Жадность ограничена строкой ([^`\n]+?), поэтому inline-код не «съедает» следующие строки с fenced-блоком.
  for (const m of text.matchAll(/(?<!`)(`+)(?!`)([^`\n][^\n]*?)\1(?!`)/g)) {
    if ((m[2] ?? '').includes('\n')) continue
    add(m.index!, m.index! + m[0].length, 'code')
  }
  // HTML-теги.
  for (const m of text.matchAll(/<\/?[A-Za-z][^<>]*>/g)) add(m.index!, m.index! + m[0].length, 'html')

  // Всё ниже — только вне уже найденных исключений.
  const inside = (from: number, to: number) => out.some(r => r.from < to && r.to > from)
  const pending: Ex[] = []
  for (const m of text.matchAll(URL_RE)) if (!inside(m.index!, m.index! + m[0].length)) pending.push({ from: m.index!, to: m.index! + m[0].length, kind: 'url' })
  for (const m of text.matchAll(EMAIL_RE)) if (!inside(m.index!, m.index! + m[0].length)) pending.push({ from: m.index!, to: m.index! + m[0].length, kind: 'url' })
  for (const m of text.matchAll(PATH_RE)) {
    const lead = /^[\s(]/.test(m[0]) ? 1 : 0
    if (!inside(m.index! + lead, m.index! + m[0].length)) pending.push({ from: m.index! + lead, to: m.index! + m[0].length, kind: 'url' })
  }
  // Адреса ссылок и изображений: [label](dest "title") — исключаем от "(" до ")".
  for (const m of text.matchAll(/\[([^\]\n]*)\]\(([^)\n]*)\)/g)) {
    const open = m.index! + 1 + m[1].length
    if (!inside(open, open + 1)) pending.push({ from: open, to: open + 2 + m[2].length, kind: 'dest' })
  }
  // Сноски: [текст][id].
  for (const m of text.matchAll(/\[([^\]\n]+)\]\[([^\]\n]*)\]/g)) {
    const s = m.index! + 1 + m[1].length
    if (!inside(s, s + 1)) pending.push({ from: s, to: s + 2 + m[2].length, kind: 'dest' })
  }
  // Маркеры строк Markdown: заголовки, цитаты, списки, чекбоксы, разделители таблиц.
  for (const m of text.matchAll(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d+[.)][ \t]+(?:\[[ xX]\][ \t]+)?(?:\d+[.)][ \t]+)?)/gm)) {
    if (!inside(m.index!, m.index! + 1)) pending.push({ from: m.index!, to: m.index! + m[0].length, kind: 'dest' })
  }
  for (const m of text.matchAll(/^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t]*$/gm)) if (!inside(m.index!, m.index! + m[0].length)) pending.push({ from: m.index!, to: m.index! + m[0].length, kind: 'dest' })
  // Инлайн-выделение и экранирование.
  for (const m of text.matchAll(/\*\*|__|~~|\\[\\`*_{}\[\]()#+\-.!|>]/g)) if (!inside(m.index!, m.index! + m[0].length)) pending.push({ from: m.index!, to: m.index! + m[0].length, kind: 'dest' })
  for (const m of text.matchAll(/<\/?u>|<\/?[a-z][a-z0-9]*>/gi)) if (!inside(m.index!, m.index! + m[0].length)) pending.push({ from: m.index!, to: m.index! + m[0].length, kind: 'html' })
  for (const p of pending) out.push(p)

  out.sort((a, b) => a.from - b.from || a.to - b.to)
  const merged: Ex[] = []
  for (const r of out) {
    const l = merged[merged.length - 1]
    if (l && r.from <= l.to) l.to = Math.max(l.to, r.to)
    else merged.push({ ...r })
  }
  return merged
}

/** Проверяемый непрерывный фрагмент документа (вне исключений). */
export interface Chunk extends Span { text: string }

/** Делит документ на непрерывные куски вне исключений, не длиннее maxLen. */
export function proseChunks(text: string, maxLen = 16384): Chunk[] {
  const ex = exclusionRanges(text)
  const raw = tokenize(text)
  const chunks: Chunk[] = []
  let cur: { from: number; to: number } | null = null
  let ei = 0
  for (const t of raw) {
    while (ei < ex.length && ex[ei].to <= t.from) ei++
    const blocked = ei < ex.length && ex[ei].from < t.to
    if (blocked) { if (cur) { chunks.push({ from: cur.from, to: cur.to, text: text.slice(cur.from, cur.to) }); cur = null } continue }
    if (cur && t.to - cur.from <= maxLen) { cur.to = t.to; continue }
    if (cur) chunks.push({ from: cur.from, to: cur.to, text: text.slice(cur.from, cur.to) })
    cur = { from: t.from, to: t.to }
  }
  if (cur) chunks.push({ from: cur.from, to: cur.to, text: text.slice(cur.from, cur.to) })
  // Длинные куски режем по границе слова.
  const out: Chunk[] = []
  for (const c of chunks) {
    if (c.to - c.from <= maxLen) { out.push(c); continue }
    let s = c.from
    while (s < c.to) {
      let e = Math.min(c.to, s + maxLen)
      if (e < c.to) {
        while (e < c.to && /[\p{L}\p{M}'’-]/u.test(text[e])) e++ // не разрезаем слово
        if (e - s > maxLen * 1.5) e = Math.min(c.to, s + maxLen)
      }
      out.push({ from: s, to: e, text: text.slice(s, e) })
      if (e >= c.to) break
      // следующий кусок начинается с целого слова
      let n = e
      while (n < c.to && !/[\p{L}\p{M}]/u.test(text[n])) n++
      s = n
    }
  }
  return out
}

/* ---------- Проверка слова ---------- */

export interface Engine {
  correct(word: string): boolean
  suggest(word: string): string[]
}

/** Варианты «ё»→«е» (по одной позиции): этого достаточно для словарного написания. */
export function yoVariants(word: string): string[] {
  const out: string[] = []
  const chars = [...word]
  const positions: number[] = []
  chars.forEach((c, i) => { if (c === 'е' || c === 'Е') positions.push(i) })
  if (!positions.length || positions.length > 6) return out
  for (const p of positions) { const c = [...chars]; c[p] = c[p] === 'е' ? 'ё' : 'Ё'; out.push(c.join('')) }
  return out
}

/** Проверка слова словарём с политикой ё/е. */
export function isKnown(eng: Engine, word: string, lang: Lang, yoAware: boolean): boolean {
  if (eng.correct(word)) return true
  if (lang !== 'ru-RU' || !yoAware) return false
  if (!/[ёЁ]/.test(word)) {
    for (const v of yoVariants(word)) if (eng.correct(v)) return true
    return false
  }
  // Слово с «ё»: принимаем написание через «е», если его знает словарь без ё.
  return eng.correct(word.replace(/ё/g, 'е').replace(/Ё/g, 'Е'))
}

/** До 5 различных подсказок; при нехватке — варианты ё/е. */
export function suggestions(eng: Engine, word: string, lang: Lang, limit = 5): string[] {
  const seen = new Set<string>(); const out: string[] = []
  const push = (w: string) => { const k = w.toLowerCase(); if (k === word.toLowerCase() || seen.has(k)) return; seen.add(k); out.push(w) }
  for (const s of eng.suggest(word)) { push(s); if (out.length >= limit) break }
  if (out.length < limit && lang === 'ru-RU') {
    for (const v of yoVariants(word)) if (eng.correct(v)) push(v)
  }
  return out.slice(0, limit)
}

export interface ScanResult { issues: Issue[]; scanned: number }

/**
 * Проверка снимка: возвращает ошибки. Слово принимается, если его знает
 * словарь своего языка, принятый ключ (личный словарь/игнор) или — для
 * смешанного текста — словарь другого включённого языка.
 */
export function scanText(text: string, engines: Partial<Record<Lang, Engine>>, opt: ScanOptions): ScanResult {
  const issues: Issue[] = []
  let scanned = 0
  const rev = opt.revision ?? 0
  const accepted = opt.accepted
  for (const chunk of proseChunks(text)) {
    for (const t of tokenize(chunk.text, chunk.from)) {
      scanned++
      if (!isEligibleWord(t.word)) continue
      if (accepted?.has(t.key)) continue
      if (opt.ignored?.some(r => r.from === t.from && r.to === t.to)) continue
      const lang = detectLang(t.word, opt.languages)
      if (!lang) continue
      const eng = engines[lang]
      if (!eng) continue
      if (isKnown(eng, t.word, lang, opt.yoAware)) continue
      // Слово, принятое любым другим включённым словарём, считается верным (смешанный текст).
      let ok = false
      for (const other of opt.languages) {
        if (other === lang) continue
        const oe = engines[other]
        if (oe && isKnown(oe, t.word, other, opt.yoAware)) { ok = true; break }
      }
      if (ok) continue
      issues.push({ from: t.from, to: t.to, word: t.word, lang, id: `${rev}:${t.from}:${t.to}` })
    }
  }
  return { issues, scanned }
}
