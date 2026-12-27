/* Пер-пользовательский личный словарь: разбор импорта, дедупликация, лимиты.
 * Хранится как dictionaries/personal.json в каталоге данных приложения. */
import { normalizeKey } from './spell-core'

export const MAX_WORDS = 50000
export const MAX_WORD_SCALARS = 128
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024

export interface PersonalDictionaryFile { schemaVersion: 1; revision?: number; words: string[] }

export interface ImportReport { words: string[]; added: number; duplicates: number; rejected: number; errors: string[] }

const WORD_OK = /^[\p{L}\p{M}]+(?:['’\-][\p{L}\p{M}]+)*$/u

export function validWord(word: string): boolean {
  if (typeof word !== 'string') return false
  const w = word.normalize('NFC').trim()
  if (!w || [...w].length > MAX_WORD_SCALARS) return false
  if (/[\u0000-\u001f\u007f]/.test(w)) return false
  return WORD_OK.test(w) && w.split(/['’\-]/).every(p => [...p].length >= 1)
}

export function dedupeWords(words: string[]): string[] {
  const seen = new Set<string>(); const out: string[] = []
  for (const w of words) { const k = normalizeKey(w); if (seen.has(k)) continue; seen.add(k); out.push(w) }
  return out
}

/**
 * Разбор импортируемого списка слов: UTF-8 (BOM допускается), по слову на строку,
 * LF/CRLF; пустые строки пропускаются, пробелы по краям срезаются, NFC;
 * многословные строки, пути, управляющие символы и слишком длинные отвергаются.
 */
export function parseWordList(text: string, existing: string[] = []): ImportReport & { ok: boolean; fatal?: string } {
  if (typeof text !== 'string') return { ok: false, fatal: 'Файл словаря не прочитан', words: [], added: 0, duplicates: 0, rejected: 0, errors: [] }
  if (text.length > MAX_IMPORT_BYTES) return { ok: false, fatal: 'Файл словаря больше 2 МиБ', words: [], added: 0, duplicates: 0, rejected: 0, errors: [] }
  if (text.includes('\u0000')) return { ok: false, fatal: 'Файл словаря содержит двоичные данные', words: [], added: 0, duplicates: 0, rejected: 0, errors: [] }
  const clean = text.replace(/^\uFEFF/, '')
  const lines = clean.split(/\r?\n/)
  const have = new Set(existing.map(normalizeKey))
  const result = [...existing]
  let added = 0, duplicates = 0, rejected = 0
  const errors: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim()
    if (!raw) continue
    if (!validWord(raw)) {
      rejected++
      if (errors.length < 5) errors.push(`Строка ${i + 1}: недопустимое слово «${raw.slice(0, 40)}»`)
      continue
    }
    const w = raw.normalize('NFC')
    const k = normalizeKey(w)
    if (have.has(k)) { duplicates++; continue }
    if (result.length >= MAX_WORDS) { return { ok: false, fatal: `Личный словарь не может содержать больше ${MAX_WORDS} слов`, words: result, added, duplicates, rejected, errors } }
    have.add(k); result.push(w); added++
  }
  return { ok: true, words: result, added, duplicates, rejected, errors }
}

/** Детерминированный экспорт: по слову на строку, CRLF-независимо, без контекста. */
export function exportWordList(words: string[]): string { return dedupeWords(words).join('\n') + '\n' }

export function addWord(words: string[], word: string): { words: string[]; added: boolean; error?: string } {
  const w = word.normalize('NFC').trim()
  if (!validWord(w)) return { words, added: false, error: 'Слово содержит недопустимые символы или слишком длинное' }
  const k = normalizeKey(w)
  if (words.some(x => normalizeKey(x) === k)) return { words, added: false }
  if (words.length >= MAX_WORDS) return { words, added: false, error: `Личный словарь не может содержать больше ${MAX_WORDS} слов` }
  return { words: [...words, w], added: true }
}

export function removeWord(words: string[], word: string): string[] {
  const k = normalizeKey(word)
  return words.filter(x => normalizeKey(x) !== k)
}

/** Игнорируемые в документе слова (сессионное состояние вкладки). */
export class IgnoreSet {
  private all = new Set<string>()
  private once = new Map<string, { from: number; to: number; word: string }>()
  ignoreAll(word: string) { this.all.add(normalizeKey(word)) }
  ignoreOne(word: string, from: number, to: number) { this.once.set(normalizeKey(word), { from, to, word }) }
  /** Слова, принятые для снимка: только «игнорировать все»; одиночные — через spans(). */
  accepted(_text?: string): Set<string> {
    return new Set(this.all)
  }
  /** После правки текста одиночные игноры, сместившиеся/исчезнувшие, сбрасываются. */
  revalidate(text: string) { for (const [k, o] of this.once) if (text.slice(o.from, o.to) !== o.word) this.once.delete(k) }
  /** Диапазоны действующих одиночных игноров (слово на своём месте). */
  spans(text: string): { from: number; to: number }[] {
    const out: { from: number; to: number }[] = []
    for (const o of this.once.values()) if (text.slice(o.from, o.to) === o.word) out.push({ from: o.from, to: o.to })
    return out
  }
  clearOne(word: string) { this.once.delete(normalizeKey(word)) }
  clear() { this.all.clear(); this.once.clear() }
  hasAll(word: string) { return this.all.has(normalizeKey(word)) }
}
