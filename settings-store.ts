/* Хранилище настроек Leafmark 0.3.0 для фронтенда.
 * Нативный режим: Tauri-команды prefs_read/prefs_write и theme_* (per-user app-data).
 * Браузерный (Leafmark.html): localStorage с той же JSON-схемой; при недоступности —
 * сессионный режим в памяти (честно сообщаем «Настройки действуют до закрытия»).
 * Здесь нет DOM: модуль тестируется с фейковым бэкендом. */
import { invoke as nativeInvoke } from '@tauri-apps/api/core'
import { defaultSettings, validateSettings, type AppSettings, type LayoutOverrideFile, type LayoutOverride } from './layout'
import { BUILT_IN_THEMES, validateTheme, type ThemeDef } from './theme'
import { parseWordList, addWord as addDictWord, removeWord as removeDictWord, exportWordList, dedupeWords, type PersonalDictionaryFile } from './spell-dict'

export interface Backend {
  read(name: string): Promise<{ text: string | null; revision: number; recovered: boolean; backup: string | null }>
  write(name: string, expected: number | null, text: string): Promise<number>
  themeList(): Promise<[string, string][]>
  themeRead(id: string): Promise<{ text: string | null; revision: number; recovered: boolean; backup: string | null }>
  themeWrite(id: string, expected: number | null, text: string): Promise<number>
  themeDelete(id: string): Promise<void>
  legacy(key: string): string | null
  persistent(): boolean
}

const isNative = typeof window !== 'undefined' && !!(window as any).__TAURI_INTERNALS__

export function nativeBackend(): Backend {
  return {
    read: (name) => nativeInvoke('prefs_read', { name }),
    write: (name, expected, text) => nativeInvoke('prefs_write', { name, expected, text }),
    themeList: () => nativeInvoke('theme_list'),
    themeRead: (id) => nativeInvoke('theme_read', { id }),
    themeWrite: (id, expected, text) => nativeInvoke('theme_write', { id, expected, text }),
    themeDelete: (id) => nativeInvoke('theme_delete', { id }),
    legacy: (key) => { try { return localStorage.getItem(key) } catch { return null } },
    persistent: () => true,
  }
}

/** Браузерный бэкенд: localStorage с ревизиями; если хранилище недоступно — память. */
export function browserBackend(store?: Storage): Backend {
  let mem: Storage | null = null
  let ok = false
  try { const s = store ?? window.localStorage; const k = '__leaf_probe'; s.setItem(k, '1'); s.removeItem(k); ok = true; mem = s } catch { ok = false }
  const memMap = new Map<string, string>()
  const get = (k: string) => ok ? mem!.getItem(k) : (memMap.get(k) ?? null)
  const set = (k: string, v: string) => { if (ok) mem!.setItem(k, v); else memMap.set(k, v) }
  const del = (k: string) => { if (ok) mem!.removeItem(k); else memMap.delete(k) }
  const readJson = (k: string): { text: string | null; revision: number; recovered: boolean; backup: string | null } => {
    const t = get(k); if (t == null) return { text: null, revision: 0, recovered: false, backup: null }
    try { const v = JSON.parse(t); if (v && typeof v === 'object' && !Array.isArray(v)) return { text: t, revision: typeof v.revision === 'number' ? v.revision : 0, recovered: false, backup: null } } catch { /* ниже */ }
    set(k + '.backup.' + Date.now(), t); del(k)
    return { text: null, revision: 0, recovered: true, backup: k + '.backup' }
  }
  const writeJson = (k: string, expected: number | null, text: string): number => {
    const cur = readJson(k).revision
    if (expected != null && expected !== cur) throw new Error('conflict')
    const v = JSON.parse(text); v.revision = cur + 1; set(k, JSON.stringify(v)); return cur + 1
  }
  return {
    read: async (name) => readJson('leafmark.v1.' + name),
    write: async (name, expected, text) => writeJson('leafmark.v1.' + name, expected, text),
    themeList: async () => {
      const ids = JSON.parse(get('leafmark.v1.theme-index') || '[]') as string[]
      const out: [string, string][] = []
      for (const id of ids) { const r = readJson('leafmark.v1.theme.' + id); if (r.text) out.push([id, r.text]) }
      return out
    },
    themeRead: async (id) => readJson('leafmark.v1.theme.' + id),
    themeWrite: async (id, expected, text) => { const rev = writeJson('leafmark.v1.theme.' + id, expected, text); const ids = new Set(JSON.parse(get('leafmark.v1.theme-index') || '[]')); ids.add(id); set('leafmark.v1.theme-index', JSON.stringify([...ids])); return rev },
    themeDelete: async (id) => { del('leafmark.v1.theme.' + id); const ids = new Set(JSON.parse(get('leafmark.v1.theme-index') || '[]')); ids.delete(id); set('leafmark.v1.theme-index', JSON.stringify([...ids])) },
    legacy: (key) => get(key),
    persistent: () => ok,
  }
}

export interface StoreState {
  settings: AppSettings
  themes: ThemeDef[]           // только пользовательские (встроенные — в theme.ts)
  overrides: LayoutOverrideFile
  personal: string[]
  personalRevision: number
  settingsRevision: number
  overridesRevision: number
  persistent: boolean
  warnings: string[]
}

export function emptyState(): StoreState {
  return { settings: defaultSettings(), themes: [], overrides: { schemaVersion: 1, overrides: {} }, personal: [], personalRevision: 0, settingsRevision: 0, overridesRevision: 0, persistent: true, warnings: [] }
}

function parseOverrides(text: string | null): LayoutOverrideFile {
  if (!text) return { schemaVersion: 1, overrides: {} }
  try {
    const v = JSON.parse(text)
    if (v && v.schemaVersion === 1 && v.overrides && typeof v.overrides === 'object') return { schemaVersion: 1, overrides: v.overrides, revision: typeof v.revision === 'number' ? v.revision : 0 }
  } catch { /* повреждён — игнорируем, бэкап уже сделан бэкендом */ }
  return { schemaVersion: 1, overrides: {} }
}

function parsePersonal(text: string | null): { words: string[]; revision: number } {
  if (!text) return { words: [], revision: 0 }
  try {
    const v = JSON.parse(text) as PersonalDictionaryFile
    if (v && v.schemaVersion === 1 && Array.isArray(v.words)) return { words: dedupeWords(v.words.filter(w => typeof w === 'string')), revision: typeof v.revision === 'number' ? v.revision : 0 }
  } catch { /* повреждён */ }
  return { words: [], revision: 0 }
}

/** Полная загрузка состояния: settings, пользовательские темы, overrides, личный словарь, миграция 0.2.0. */
export async function loadStore(be: Backend): Promise<StoreState> {
  const st = emptyState()
  st.persistent = be.persistent()
  // settings
  const r = await be.read('settings.json')
  let needWrite = false
  if (r.recovered) st.warnings.push('Файл настроек был повреждён; сохранена резервная копия, загружены значения по умолчанию.')
  if (r.text) {
    let raw: unknown = null
    try { raw = JSON.parse(r.text) } catch { raw = null }
    const v = validateSettings(raw)
    if (v.errors.length && typeof (raw as any)?.schemaVersion === 'number' && (raw as any).schemaVersion > 1) {
      // Будущая версия: не перезаписываем, работаем на значениях по умолчанию в сессии.
      st.warnings.push(v.errors[0]); st.persistent = false; st.settingsRevision = r.revision
    } else {
      st.settings = v.value; st.settingsRevision = r.revision
      for (const e of v.errors) st.warnings.push(e)
      if (!raw || !(raw as any).migration) needWrite = true
    }
  } else { needWrite = true }
  // миграция 0.2.0 (leaf-theme/leaf-zoom) — только если маркера ещё нет
  if (!st.settings.migration?.from020 && needWrite) {
    const th = be.legacy('leaf-theme'), zm = be.legacy('leaf-zoom')
    if (th != null || zm != null) {
      const z = zm == null ? NaN : Number(zm)
      if (Number.isFinite(z) && z >= 50 && z <= 250) st.settings.editor.zoomPercent = Math.round(z)
    }
    st.settings.migration = { from020: true, at: Date.now() }
    needWrite = true
  }
  // пользовательские темы
  try {
    for (const [id, text] of await be.themeList()) {
      const v = validateTheme(text)
      if (v.ok && !BUILT_IN_THEMES.some(b => b.id === v.value.id)) st.themes.push({ ...v.value, id, builtIn: false })
      else if (!v.ok) st.warnings.push(`Тема ${id} пропущена: ${v.error}`)
    }
  } catch (e) { st.warnings.push('Не удалось прочитать пользовательские темы: ' + String(e)) }
  // overrides
  const ro = await be.read('layout-overrides.json')
  st.overrides = parseOverrides(ro.text); st.overridesRevision = ro.revision
  if (ro.recovered) st.warnings.push('Файл переопределений раскладки был повреждён; сохранена резервная копия.')
  // personal
  const rp = await be.read('dictionaries/personal.json')
  const pp = parsePersonal(rp.text); st.personal = pp.words; st.personalRevision = rp.revision
  if (rp.recovered) st.warnings.push('Файл личного словаря был повреждён; сохранена резервная копия.')
  if (needWrite && st.persistent && !r.text) {
    try { st.settingsRevision = await saveSettings(be, st.settings, r.revision, true) } catch { /* останется до следующего сохранения */ }
  }
  return st
}

function stripRev<T extends object>(o: T): T { const c = { ...o } as any; delete c.revision; return c }

export async function saveSettings(be: Backend, settings: AppSettings, revision: number, forceNoCheck = false): Promise<number> {
  const text = JSON.stringify(stripRev(settings))
  return await be.write('settings.json', forceNoCheck ? null : revision, text)
}

export type CommitResult = { ok: true; revision: number } | { ok: false; error: 'conflict' | 'io' | string }

export async function commitSettings(be: Backend, st: StoreState, next: AppSettings): Promise<CommitResult> {
  try {
    const v = validateSettings(next)
    const rev = await be.write('settings.json', st.settingsRevision, JSON.stringify(stripRev(v.value)))
    st.settings = v.value; st.settingsRevision = rev
    return { ok: true, revision: rev }
  } catch (e) { const s = String(e); return { ok: false, error: s.includes('conflict') ? 'conflict' : s } }
}
/** Коммит настроек в хранилище. В сессионном режиме (нет постоянного хранилища) состояние остаётся в памяти. */
export async function commitAndPersist(be: Backend, st: StoreState, next: AppSettings): Promise<CommitResult> {
  const v = validateSettings(next)
  if (!st.persistent) { st.settings = v.value; return { ok: true, revision: st.settingsRevision } }
  return commitSettings(be, st, v.value)
}

export async function saveOverrides(be: Backend, st: StoreState, next: LayoutOverrideFile): Promise<CommitResult> {
  try {
    const rev = await be.write('layout-overrides.json', st.overridesRevision, JSON.stringify(stripRev(next)))
    st.overrides = { ...next, revision: rev }; st.overridesRevision = rev
    return { ok: true, revision: rev }
  } catch (e) { const s = String(e); return { ok: false, error: s.includes('conflict') ? 'conflict' : s } }
}

export async function savePersonal(be: Backend, st: StoreState, words: string[]): Promise<CommitResult> {
  try {
    const clean = dedupeWords(words)
    const rev = await be.write('dictionaries/personal.json', st.personalRevision, JSON.stringify({ schemaVersion: 1, words: clean }))
    st.personal = clean; st.personalRevision = rev
    return { ok: true, revision: rev }
  } catch (e) { const s = String(e); return { ok: false, error: s.includes('conflict') ? 'conflict' : s } }
}

export async function storeTheme(be: Backend, st: StoreState, def: ThemeDef, expected: number | null): Promise<CommitResult> {
  try {
    const v = validateTheme(def)
    if (!v.ok) return { ok: false, error: v.error }
    if (BUILT_IN_THEMES.some(b => b.id === def.id)) return { ok: false, error: 'Встроенный пресет нельзя перезаписать' }
    const rev = await be.themeWrite(def.id, expected, JSON.stringify({ schemaVersion: 1, id: def.id, name: def.name, kind: def.kind, extends: def.extends, previewLink: def.previewLink, tokens: def.tokens }))
    const idx = st.themes.findIndex(t => t.id === def.id)
    const stored: ThemeDef = { ...v.value, revision: rev } as ThemeDef
    if (idx >= 0) st.themes[idx] = stored; else st.themes.push(stored)
    return { ok: true, revision: rev }
  } catch (e) { const s = String(e); return { ok: false, error: s.includes('conflict') ? 'conflict' : s } }
}

export async function removeTheme(be: Backend, st: StoreState, id: string): Promise<CommitResult> {
  try { await be.themeDelete(id); st.themes = st.themes.filter(t => t.id !== id); return { ok: true, revision: 0 } }
  catch (e) { return { ok: false, error: String(e) } }
}

/** Переопределение на документ: layout и/или язык. null/undefined поля наследуются от общего. */
export function setOverride(st: StoreState, key: string, patch: { layout?: LayoutOverride | null; language?: string | null }): LayoutOverrideFile {
  const next: LayoutOverrideFile = { schemaVersion: 1, overrides: { ...st.overrides.overrides } }
  const cur = { ...(next.overrides[key] || { layout: {} }) }
  if ('layout' in patch) { if (patch.layout == null) delete (cur as any).layout; else cur.layout = patch.layout }
  if ('language' in patch) { if (patch.language == null) delete (cur as any).language; else (cur as any).language = patch.language }
  const empty = (!cur.layout || Object.keys(cur.layout as object).length === 0) && !cur.language
  if (empty) delete next.overrides[key]; else next.overrides[key] = { layout: cur.layout || {}, language: cur.language }
  return next
}

export function overrideFor(st: StoreState, key: string | null | undefined): { layout: LayoutOverride | null; language: string | null } {
  if (!key) return { layout: null, language: null }
  const o = st.overrides.overrides[key]
  return { layout: o?.layout ?? null, language: (o as any)?.language ?? null }
}

/** Ключ переопределений: полный путь в нижнем регистре (нативный режим) — не только имя файла. */
export function overrideKey(path: string, native: boolean, sessionId?: number): string | null {
  if (!path) return null
  const norm = path.replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase()
  if (native && /^[a-z]:\//.test(norm)) return norm
  if (native && norm.startsWith('//')) return norm // UNC
  return sessionId != null ? 'session:' + sessionId : null
}

export { parseWordList, addDictWord, removeDictWord, exportWordList, isNative }
