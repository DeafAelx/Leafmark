/* Темы Leafmark 0.3.0: семантические токены, встроенные пресеты, разрешение
 * наследования, валидация импорта, проверка контраста и применение к DOM.
 * Чистая часть (без DOM) тестируется в Node; applyTheme работает только в браузере. */
import { normalizeHex, contrast, formatRatio, fixContrast, composite, parseRgba } from './contrast'

export const SCHEMA_VERSION = 1

/** Группы токенов в порядке отображения в редакторе тем. */
export const TOKEN_GROUPS: { id: string; title: string; tokens: string[] }[] = [
  { id: 'app', title: 'Интерфейс', tokens: ['app.background', 'app.surface', 'app.surfaceAlt', 'app.text', 'app.mutedText', 'app.border', 'app.focusRing', 'accent.background', 'accent.text', 'accent.hover', 'status.background', 'status.success', 'status.warning', 'status.error'] },
  { id: 'editor', title: 'Редактор', tokens: ['editor.background', 'editor.text', 'editor.activeLine', 'editor.gutter', 'editor.indentGuide', 'editor.heading', 'editor.link', 'editor.inlineCode', 'editor.codeBlock', 'editor.quote', 'editor.taskDone', 'editor.caret', 'editor.marker', 'editor.bold', 'editor.italic', 'editor.codeText'] },
  { id: 'preview', title: 'Чтение', tokens: ['preview.background', 'preview.text', 'preview.link', 'preview.code', 'preview.quote', 'preview.tableBorder', 'preview.heading', 'preview.taskDone'] },
  { id: 'selection', title: 'Выделение и поиск', tokens: ['selection.background', 'selection.text', 'search.match', 'search.activeMatch', 'search.activeText'] },
  { id: 'tasks', title: 'Списки и задачи', tokens: ['checkbox.border', 'checkbox.checked', 'editor.bullet'] },
  { id: 'spell', title: 'Орфография', tokens: ['spell.error', 'spell.warning'] },
  { id: 'page', title: 'Страница', tokens: ['layout.paper', 'layout.canvas', 'layout.ruler', 'layout.guide', 'layout.origin'] },
]

export const ALL_TOKENS: string[] = TOKEN_GROUPS.flatMap(g => g.tokens)

/** Подписи интерфейса. В файлах тем сохраняются исходные ключи. */
export const TOKEN_LABELS: Record<string, string> = {
  'app.background': 'Фон приложения',
  'app.surface': 'Фон панелей',
  'app.surfaceAlt': 'Фон подсветки',
  'app.text': 'Основной текст',
  'app.mutedText': 'Второстепенный текст',
  'app.border': 'Границы и разделители',
  'app.focusRing': 'Рамка фокуса',
  'accent.background': 'Фон основной кнопки',
  'accent.text': 'Текст основной кнопки',
  'accent.hover': 'Кнопка при наведении',
  'status.background': 'Фон строки состояния',
  'status.success': 'Успешное действие',
  'status.warning': 'Предупреждение',
  'status.error': 'Сообщение об ошибке',
  'editor.background': 'Фон редактора',
  'editor.text': 'Текст редактора',
  'editor.activeLine': 'Текущая строка',
  'editor.gutter': 'Левое поле редактора',
  'editor.indentGuide': 'Линии отступов',
  'editor.heading': 'Заголовки в редакторе',
  'editor.link': 'Ссылки в редакторе',
  'editor.inlineCode': 'Код внутри строки',
  'editor.codeBlock': 'Фон блока кода',
  'editor.quote': 'Цитаты в редакторе',
  'editor.taskDone': 'Выполненные задачи в редакторе',
  'editor.caret': 'Текстовый курсор',
  'editor.marker': 'Маркеры разметки',
  'editor.bold': 'Полужирный текст',
  'editor.italic': 'Курсив',
  'editor.codeText': 'Текст блока кода',
  'preview.background': 'Фон при чтении',
  'preview.text': 'Текст при чтении',
  'preview.link': 'Ссылки при чтении',
  'preview.code': 'Код при чтении',
  'preview.quote': 'Цитаты при чтении',
  'preview.tableBorder': 'Границы таблиц',
  'preview.heading': 'Заголовки при чтении',
  'preview.taskDone': 'Выполненные задачи при чтении',
  'selection.background': 'Фон выделения',
  'selection.text': 'Выделенный текст',
  'search.match': 'Все совпадения',
  'search.activeMatch': 'Текущее совпадение',
  'search.activeText': 'Текст текущего совпадения',
  'checkbox.border': 'Контур флажка',
  'checkbox.checked': 'Отмеченный флажок',
  'editor.bullet': 'Маркеры списка',
  'spell.error': 'Подчёркивание ошибки',
  'spell.warning': 'Подчёркивание предупреждения',
  'layout.paper': 'Цвет бумаги',
  'layout.canvas': 'Фон вокруг страницы',
  'layout.ruler': 'Линейки',
  'layout.guide': 'Границы полей',
  'layout.origin': 'Метка начала текста',
}

/** Токены, для которых допустима прозрачность (#RRGGBBAA). */
export const ALPHA_TOKENS = new Set(['editor.activeLine', 'search.match', 'selection.background', 'layout.guide', 'layout.canvas'])

/** Взаимосвязи «текст на фоне» для проверки контраста. */
export const CONTRAST_PAIRS: { fg: string; bg: string; min: number; label: string; large?: boolean }[] = [
  { fg: 'app.text', bg: 'app.background', min: 4.5, label: 'Основной текст на фоне' },
  { fg: 'app.mutedText', bg: 'app.background', min: 4.5, label: 'Второстепенный текст на фоне' },
  { fg: 'app.mutedText', bg: 'app.surface', min: 4.5, label: 'Второстепенный текст на панели' },
  { fg: 'accent.text', bg: 'accent.background', min: 4.5, label: 'Текст на акцентной кнопке' },
  { fg: 'app.text', bg: 'app.surfaceAlt', min: 4.5, label: 'Текст на подсветке' },
  { fg: 'selection.text', bg: 'selection.background', min: 4.5, label: 'Текст в выделении' },
  { fg: 'editor.text', bg: 'editor.background', min: 4.5, label: 'Текст редактора' },
  { fg: 'editor.link', bg: 'editor.background', min: 4.5, label: 'Ссылка в редакторе' },
  { fg: 'editor.inlineCode', bg: 'editor.background', min: 4.5, label: 'Код в редакторе' },
  { fg: 'editor.quote', bg: 'editor.background', min: 4.5, label: 'Цитата в редакторе' },
  { fg: 'preview.text', bg: 'preview.background', min: 4.5, label: 'Текст в чтении' },
  { fg: 'preview.link', bg: 'preview.background', min: 4.5, label: 'Ссылка в чтении' },
  { fg: 'preview.code', bg: 'preview.background', min: 4.5, label: 'Код в чтении' },
  { fg: 'spell.error', bg: 'editor.background', min: 3, label: 'Подчёркивание ошибки' },
  { fg: 'app.focusRing', bg: 'app.background', min: 3, label: 'Фокус' },
  { fg: 'app.focusRing', bg: 'app.surface', min: 3, label: 'Фокус на панели' },
]

export type ThemeKind = 'light' | 'dark'
export interface ThemeDef {
  schemaVersion: number
  id: string
  name: string
  kind: ThemeKind
  builtIn?: boolean
  /** 'editor' — preview-токены не заданы явно и наследуют одноимённые editor.* */
  previewLink?: 'editor' | 'none'
  extends?: string
  tokens: Record<string, string>
}
export interface ResolvedTheme { id: string; name: string; kind: ThemeKind; builtIn: boolean; tokens: Record<string, string> }

/* ---------- Встроенные пресеты ---------- */

// Текущая палитра Leafmark Blue 0.2.0 (см. §23.1 ТЗ) как есть.
const BLUE_LIGHT: Record<string, string> = {
  'app.background': '#FFFFFF', 'app.surface': '#F2F6FC', 'app.surfaceAlt': '#E2EFFF', 'app.text': '#192333', 'app.mutedText': '#58677A', 'app.border': '#DCE3ED', 'app.focusRing': '#0867D8',
  'accent.background': '#0867D8', 'accent.text': '#FFFFFF', 'accent.hover': '#1E4DB8',
  'selection.background': '#B7D3FF', 'selection.text': '#192333',
  'editor.background': '#FFFFFF', 'editor.text': '#273345', 'editor.activeLine': '#E2EFFF33', 'editor.gutter': '#58677A', 'editor.indentGuide': '#DCE3ED', 'editor.heading': '#192333', 'editor.link': '#0867D8', 'editor.inlineCode': '#1D54C4', 'editor.codeBlock': '#F2F6FC', 'editor.quote': '#273345', 'editor.taskDone': '#58677A', 'editor.caret': '#0867D8', 'editor.marker': '#0867D8', 'editor.bold': '#192333', 'editor.italic': '#192333', 'editor.codeText': '#1D54C4', 'editor.bullet': '#0867D8',
  'checkbox.border': '#58677A', 'checkbox.checked': '#0867D8',
  'spell.error': '#D93025', 'spell.warning': '#B26A00',
  'search.match': '#FFC65C66', 'search.activeMatch': '#FFB329', 'search.activeText': '#1B2432',
  'status.background': '#F2F6FC', 'status.success': '#1E7B34', 'status.warning': '#B26A00', 'status.error': '#D93025',
  'preview.background': '#FFFFFF', 'preview.text': '#273345', 'preview.link': '#0867D8', 'preview.code': '#1D54C4', 'preview.quote': '#273345', 'preview.tableBorder': '#DCE3ED', 'preview.heading': '#192333', 'preview.taskDone': '#58677A',
  'layout.paper': '#FFFFFF', 'layout.canvas': '#E9EEF5', 'layout.ruler': '#58677A', 'layout.guide': '#0867D855', 'layout.origin': '#0867D8',
}
const BLUE_DARK: Record<string, string> = {
  ...BLUE_LIGHT,
  'app.background': '#202126', 'app.surface': '#1C1D22', 'app.surfaceAlt': '#39354F', 'app.text': '#F2F2F5', 'app.mutedText': '#ADB0BF', 'app.border': '#36383F',
  'accent.background': '#B9ADFA', 'accent.text': '#231E38', 'app.focusRing': '#B9ADFA', 'editor.bold': '#F2F2F5', 'editor.italic': '#D3D4DC', 'checkbox.checked': '#B9ADFA', 'accent.hover': '#CFC6FF',
  'selection.background': '#514C72', 'selection.text': '#F2F2F5',
  'editor.background': '#202126', 'editor.text': '#D3D4DC', 'editor.activeLine': '#39354F40', 'editor.gutter': '#ADB0BF', 'editor.indentGuide': '#36383F', 'editor.heading': '#F2F2F5', 'editor.link': '#B9ADFA', 'editor.inlineCode': '#B9ADFA', 'editor.codeBlock': '#1C1D22', 'editor.quote': '#D3D4DC', 'editor.taskDone': '#ADB0BF', 'editor.caret': '#B9ADFA', 'editor.marker': '#B9ADFA', 'editor.codeText': '#B9ADFA', 'editor.bullet': '#B9ADFA',
  'checkbox.border': '#ADB0BF', 'spell.error': '#FF7A90', 'spell.warning': '#F2B84B',
  'search.match': '#FFC65C55', 'search.activeMatch': '#C98A1A',
  'status.background': '#1C1D22', 'status.success': '#5BD07A', 'status.warning': '#F2B84B', 'status.error': '#FF7A90',
  'preview.background': '#202126', 'preview.text': '#D3D4DC', 'preview.link': '#B9ADFA', 'preview.code': '#B9ADFA', 'preview.quote': '#D3D4DC', 'preview.tableBorder': '#36383F', 'preview.heading': '#F2F2F5', 'preview.taskDone': '#ADB0BF',
  'layout.paper': '#202126', 'layout.canvas': '#17181D', 'layout.ruler': '#ADB0BF', 'layout.guide': '#B9ADFA66', 'layout.origin': '#B9ADFA',
}
const NEUTRAL_LIGHT: Record<string, string> = {
  ...BLUE_LIGHT,
  'app.background': '#FFFFFF', 'app.surface': '#F5F5F5', 'app.surfaceAlt': '#E8E8E8', 'app.text': '#1F1F1F', 'app.mutedText': '#5C5C5C', 'app.border': '#D6D6D6', 'app.focusRing': '#0B57D0',
  'accent.background': '#3A3A3A', 'accent.text': '#FFFFFF', 'accent.hover': '#555555',
  'selection.background': '#CFD8E3', 'selection.text': '#1F1F1F',
  'editor.background': '#FFFFFF', 'editor.text': '#1F1F1F', 'editor.activeLine': '#E8E8E880', 'editor.gutter': '#5C5C5C', 'editor.indentGuide': '#D6D6D6', 'editor.heading': '#1F1F1F', 'editor.link': '#0B57D0', 'editor.inlineCode': '#7A2E00', 'editor.codeBlock': '#F5F5F5', 'editor.quote': '#5C5C5C', 'editor.taskDone': '#5C5C5C', 'editor.caret': '#0B57D0', 'editor.marker': '#5C5C5C', 'editor.codeText': '#7A2E00', 'editor.bullet': '#5C5C5C',
  'checkbox.border': '#5C5C5C', 'checkbox.checked': '#0B57D0',
  'preview.background': '#FFFFFF', 'preview.text': '#1F1F1F', 'preview.link': '#0B57D0', 'preview.code': '#7A2E00', 'preview.quote': '#5C5C5C', 'preview.tableBorder': '#D6D6D6', 'preview.heading': '#1F1F1F', 'preview.taskDone': '#5C5C5C',
  'layout.canvas': '#ECECEC',
}
const NEUTRAL_DARK: Record<string, string> = {
  ...BLUE_DARK,
  'app.background': '#1E1E1E', 'app.surface': '#252526', 'app.surfaceAlt': '#2F2F30', 'app.text': '#E0E0E0', 'app.mutedText': '#A6A6A6', 'app.border': '#3C3C3C', 'app.focusRing': '#7AB0FF',
  'accent.background': '#3B7DDD', 'accent.text': '#FFFFFF', 'accent.hover': '#5591E8',
  'selection.background': '#264F78', 'selection.text': '#F0F0F0',
  'editor.background': '#1E1E1E', 'editor.text': '#E0E0E0', 'editor.activeLine': '#2F2F3080', 'editor.gutter': '#A6A6A6', 'editor.indentGuide': '#3C3C3C', 'editor.heading': '#E0E0E0', 'editor.link': '#7AB0FF', 'editor.inlineCode': '#CE9178', 'editor.codeBlock': '#252526', 'editor.quote': '#A6A6A6', 'editor.taskDone': '#A6A6A6', 'editor.caret': '#7AB0FF', 'editor.marker': '#A6A6A6', 'editor.codeText': '#CE9178', 'editor.bullet': '#A6A6A6',
  'checkbox.border': '#A6A6A6', 'checkbox.checked': '#3B7DDD',
  'search.match': '#FFD54F55', 'search.activeMatch': '#C7911B',
  'preview.background': '#1E1E1E', 'preview.text': '#E0E0E0', 'preview.link': '#7AB0FF', 'preview.code': '#CE9178', 'preview.quote': '#A6A6A6', 'preview.tableBorder': '#3C3C3C', 'preview.heading': '#E0E0E0', 'preview.taskDone': '#A6A6A6',
  'layout.canvas': '#141414',
}
const HC_LIGHT: Record<string, string> = {
  ...BLUE_LIGHT,
  'app.background': '#FFFFFF', 'app.surface': '#FFFFFF', 'app.surfaceAlt': '#FFF3B0', 'app.text': '#000000', 'app.mutedText': '#111111', 'app.border': '#000000', 'app.focusRing': '#0033CC',
  'accent.background': '#003399', 'accent.text': '#FFFFFF', 'accent.hover': '#002266',
  'selection.background': '#FFE14D', 'selection.text': '#000000',
  'editor.background': '#FFFFFF', 'editor.text': '#000000', 'editor.activeLine': '#FFF3B0AA', 'editor.gutter': '#000000', 'editor.indentGuide': '#777777', 'editor.heading': '#000000', 'editor.link': '#0033CC', 'editor.inlineCode': '#7A2E00', 'editor.codeBlock': '#FFFFFF', 'editor.quote': '#000000', 'editor.taskDone': '#000000', 'editor.caret': '#000000', 'editor.marker': '#000000', 'editor.codeText': '#7A2E00', 'editor.bullet': '#000000',
  'checkbox.border': '#000000', 'checkbox.checked': '#003399',
  'spell.error': '#C00000', 'spell.warning': '#8A4B00',
  'search.match': '#FFE14DCC', 'search.activeMatch': '#FFB000', 'search.activeText': '#000000',
  'status.success': '#006100', 'status.warning': '#8A4B00', 'status.error': '#C00000',
  'preview.background': '#FFFFFF', 'preview.text': '#000000', 'preview.link': '#0033CC', 'preview.code': '#7A2E00', 'preview.quote': '#000000', 'preview.tableBorder': '#000000', 'preview.heading': '#000000', 'preview.taskDone': '#000000',
  'layout.canvas': '#FFFFFF', 'layout.guide': '#0033CC88', 'layout.origin': '#0033CC',
}
const HC_DARK: Record<string, string> = {
  ...BLUE_DARK,
  'app.background': '#000000', 'app.surface': '#000000', 'app.surfaceAlt': '#1A1A00', 'app.text': '#FFFFFF', 'app.mutedText': '#E6E6E6', 'app.border': '#FFFFFF', 'app.focusRing': '#FFFF00',
  'accent.background': '#FFD400', 'accent.text': '#000000', 'accent.hover': '#FFE64D',
  'selection.background': '#FFFF00', 'selection.text': '#000000',
  'editor.background': '#000000', 'editor.text': '#FFFFFF', 'editor.activeLine': '#333300AA', 'editor.gutter': '#FFFFFF', 'editor.indentGuide': '#AAAAAA', 'editor.heading': '#FFFFFF', 'editor.link': '#7FE3FF', 'editor.inlineCode': '#FFD400', 'editor.codeBlock': '#000000', 'editor.quote': '#FFFFFF', 'editor.taskDone': '#FFFFFF', 'editor.caret': '#FFFF00', 'editor.marker': '#FFFF00', 'editor.codeText': '#FFD400', 'editor.bullet': '#FFFF00',
  'checkbox.border': '#FFFFFF', 'checkbox.checked': '#FFD400',
  'spell.error': '#FF6B6B', 'spell.warning': '#FFD400',
  'search.match': '#FFFF0066', 'search.activeMatch': '#FFD400', 'search.activeText': '#000000',
  'status.success': '#6BFF8F', 'status.warning': '#FFD400', 'status.error': '#FF6B6B',
  'preview.background': '#000000', 'preview.text': '#FFFFFF', 'preview.link': '#7FE3FF', 'preview.code': '#FFD400', 'preview.quote': '#FFFFFF', 'preview.tableBorder': '#FFFFFF', 'preview.heading': '#FFFFFF', 'preview.taskDone': '#FFFFFF',
  'layout.canvas': '#000000', 'layout.guide': '#FFFF0088', 'layout.origin': '#FFFF00',
}

export const BUILT_IN_THEMES: ThemeDef[] = [
  { schemaVersion: 1, id: 'leafmark-blue-light', name: 'Синяя светлая', kind: 'light', builtIn: true, tokens: BLUE_LIGHT },
  { schemaVersion: 1, id: 'leafmark-blue-dark', name: 'Графитовая тёмная', kind: 'dark', builtIn: true, tokens: BLUE_DARK },
  { schemaVersion: 1, id: 'neutral-light', name: 'Нейтральная светлая', kind: 'light', builtIn: true, tokens: NEUTRAL_LIGHT },
  { schemaVersion: 1, id: 'neutral-dark', name: 'Нейтральная тёмная', kind: 'dark', builtIn: true, tokens: NEUTRAL_DARK },
  { schemaVersion: 1, id: 'hc-light', name: 'Высокий контраст (светлая)', kind: 'light', builtIn: true, tokens: HC_LIGHT },
  { schemaVersion: 1, id: 'hc-dark', name: 'Высокий контраст (тёмная)', kind: 'dark', builtIn: true, tokens: HC_DARK },
]

/* ---------- Валидация ---------- */

export type Validated<T> = { ok: true; value: T } | { ok: false; error: string }

export function slugify(name: string): string {
  let s = name.normalize('NFKC').toLowerCase().replace(/[^a-z0-9а-яё]+/gi, '-').replace(/[^a-z0-9-]+/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '')
  if (!s || !/[a-z]/.test(s)) s = 'theme' + (s ? '-' + s.replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '') : '')
  s = s.replace(/-+$/, '') || 'theme'
  return s.slice(0, 48).replace(/-$/, '') || 'theme'
}

export function validateThemeName(name: unknown): string | null {
  if (typeof name !== 'string') return null
  const t = name.normalize('NFC').trim()
  const len = [...t].length
  if (len < 1 || len > 64) return null
  // Управляющие символы запрещены.
  if (/[\u0000-\u001f\u007f]/.test(t)) return null
  return t
}

/**
 * Проверяет тему (импорт или сохранение). Возвращает нормализованную тему.
 * Никаких CSS/JS/URL: только hex-цвета из allowlist токенов.
 */
export function validateTheme(raw: unknown, opts: { allowUnknownTokens?: boolean } = {}): Validated<ThemeDef> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Файл темы должен быть JSON-объектом' }
  const o = raw as Record<string, unknown>
  if (o.schemaVersion !== SCHEMA_VERSION) {
    if (typeof o.schemaVersion === 'number' && o.schemaVersion > SCHEMA_VERSION) return { ok: false, error: `Версия формата темы ${o.schemaVersion} новее поддерживаемой (${SCHEMA_VERSION})` }
    return { ok: false, error: 'Не указана или неверна версия формата темы (schemaVersion: 1)' }
  }
  const name = validateThemeName(o.name)
  if (!name) return { ok: false, error: 'Имя темы должно быть от 1 до 64 видимых символов' }
  if (o.kind !== 'light' && o.kind !== 'dark') return { ok: false, error: 'Тема должна быть light или dark' }
  const idRaw = typeof o.id === 'string' ? o.id : ''
  if (!/^[a-z][a-z0-9-]{0,47}$/.test(idRaw)) return { ok: false, error: 'Идентификатор темы: латиница в нижнем регистре, цифры и дефис' }
  if (o.extends !== undefined) {
    const ext = o.extends
    if (typeof ext !== 'string') return { ok: false, error: 'Поле extends должно быть строкой' }
    const target = BUILT_IN_THEMES.find(t => t.id === ext)
    if (!target) return { ok: false, error: `extends: встроенная тема «${ext}» не найдена (наследовать можно только от встроенной)` }
    if (target.kind !== o.kind) return { ok: false, error: 'Нельзя наследовать светлую тему от тёмной или наоборот' }
    if (ext === idRaw) return { ok: false, error: 'Тема не может наследовать сама от себя' }
  }
  if (!o.tokens || typeof o.tokens !== 'object' || Array.isArray(o.tokens)) return { ok: false, error: 'Поле tokens должно быть объектом' }
  const tokens: Record<string, string> = {}
  const known = new Set(ALL_TOKENS)
  for (const [k, v] of Object.entries(o.tokens as Record<string, unknown>)) {
    if (!known.has(k)) {
      if (opts.allowUnknownTokens) continue
      return { ok: false, error: `Неизвестный токен: ${k}` }
    }
    const norm = typeof v === 'string' ? normalizeHex(v) : null
    if (!norm) return { ok: false, error: `Цвет токена ${k} должен быть в формате #RRGGBB` }
    if (norm.length === 9 && !ALPHA_TOKENS.has(k)) return { ok: false, error: `Прозрачность недопустима для токена ${k}` }
    tokens[k] = norm
  }
  const out: ThemeDef = { schemaVersion: 1, id: idRaw, name, kind: o.kind, tokens }
  if (typeof o.extends === 'string') out.extends = o.extends
  if (o.previewLink === 'editor' || o.previewLink === 'none') out.previewLink = o.previewLink
  return { ok: true, value: out }
}

export function validateThemeFile(text: string, maxBytes = 64 * 1024): Validated<ThemeDef> {
  if (typeof text !== 'string') return { ok: false, error: 'Пустой файл темы' }
  if (text.length > maxBytes) return { ok: false, error: 'Файл темы больше 64 КиБ' }
  if (/[\u0000]/.test(text)) return { ok: false, error: 'Файл темы содержит недопустимые символы' }
  let parsed: unknown
  try { parsed = JSON.parse(text) } catch { return { ok: false, error: 'Файл не является корректным JSON' } }
  return validateTheme(parsed)
}

/* ---------- Разрешение ---------- */

/** Все известные темы: встроенные + пользовательские (уже провалидированные). */
export function themeById(themes: ThemeDef[], id: string): ThemeDef | undefined {
  return themes.find(t => t.id === id)
}

/** Соответствие preview.* → editor.* для связанного предпросмотра. */
export const PREVIEW_SOURCE: Record<string, string> = { 'preview.background': 'editor.background', 'preview.text': 'editor.text', 'preview.link': 'editor.link', 'preview.code': 'editor.codeText', 'preview.quote': 'editor.quote', 'preview.tableBorder': 'editor.indentGuide', 'preview.heading': 'editor.heading', 'preview.taskDone': 'editor.taskDone' }

/**
 * Полный набор токенов темы с учётом extends.
 * previewLink === 'editor' (по умолчанию для пользовательских тем): preview.*
 * без явного значения в tokens берутся из парного editor.* (см. PREVIEW_SOURCE).
 */
export function resolveTheme(def: ThemeDef): ResolvedTheme {
  const base = def.builtIn ? BUILT_IN_THEMES.find(t => t.id === def.id) : BUILT_IN_THEMES.find(t => t.id === def.extends) || BUILT_IN_THEMES.find(t => t.kind === def.kind)
  const tokens: Record<string, string> = { ...(base ? base.tokens : {}) }
  const own = Object.keys(def.tokens)
  for (const k of own) tokens[k] = def.tokens[k]
  const linked = !def.builtIn && def.previewLink !== 'none'
  if (linked) {
    for (const [pv, ed] of Object.entries(PREVIEW_SOURCE)) {
      const explicit = own.includes(pv) || own.includes(ed)
      if (!explicit) continue
      if (!own.includes(pv) && tokens[ed]) tokens[pv] = tokens[ed]
    }
  }
  const fallback = BUILT_IN_THEMES.find(t => t.kind === def.kind)!
  for (const k of ALL_TOKENS) if (!tokens[k]) tokens[k] = fallback.tokens[k]
  return { id: def.id, name: def.name, kind: def.kind, builtIn: !!def.builtIn, tokens }
}

export function presetByKind(kind: ThemeKind, id: string): ResolvedTheme {
  const def = BUILT_IN_THEMES.find(t => t.id === id) || BUILT_IN_THEMES.find(t => t.kind === kind)!
  return resolveTheme(def)
}

export function cssVar(token: string): string { return '--lm-' + token.replace(/\./g, '-') }

/** CSS-переменные темы (без DOM). */
export function themeCssVars(resolved: ResolvedTheme): Record<string, string> {
  const out: Record<string, string> = {}
  for (const k of ALL_TOKENS) out[cssVar(k)] = resolved.tokens[k]
  return out
}

/* ---------- Контраст ---------- */

export interface ContrastWarning { fg: string; bg: string; ratio: number; min: number; label: string; fgColor: string; bgColor: string; suggested?: string }

export function contrastWarnings(resolved: ResolvedTheme): ContrastWarning[] {
  const out: ContrastWarning[] = []
  for (const p of CONTRAST_PAIRS) {
    const fgColor = resolved.tokens[p.fg], bgColor = resolved.tokens[p.bg]
    if (!fgColor || !bgColor) continue
    const bgSolid = composite(bgColor, resolved.tokens['app.background'] || '#FFFFFF')
    const ratio = contrast(fgColor, bgSolid)
    if (ratio + 1e-9 < p.min) out.push({ fg: p.fg, bg: p.bg, ratio, min: p.min, label: p.label, fgColor, bgColor: bgSolid, suggested: fixContrast(fgColor, bgSolid, p.min) })
  }
  return out
}

export function describeWarning(w: ContrastWarning): string {
  return `«${TOKEN_LABELS[w.fg]}» и «${TOKEN_LABELS[w.bg]}» — ${formatRatio(w.ratio)} (нужно не менее ${w.min}:1)`
}

/* ---------- Применение к DOM ---------- */

export function applyTheme(resolved: ResolvedTheme, root: HTMLElement = document.documentElement): void {
  const s = root.style
  for (const [k, v] of Object.entries(themeCssVars(resolved))) s.setProperty(k, v)
  root.dataset.theme = resolved.id
  root.dataset.themeKind = resolved.kind
  root.style.colorScheme = resolved.kind
  // Совместимость с 0.2.0: старые переменные берут значения из токенов.
  s.setProperty('--bg', resolved.tokens['app.background']); s.setProperty('--panel', resolved.tokens['app.surface'])
  s.setProperty('--ink', resolved.tokens['app.text']); s.setProperty('--mut', resolved.tokens['app.mutedText'])
  s.setProperty('--line', resolved.tokens['app.border']); s.setProperty('--accent', resolved.tokens['editor.link'])
  s.setProperty('--hi', resolved.tokens['app.surfaceAlt']); s.setProperty('--btn', resolved.tokens['accent.background'])
  s.setProperty('--sel', resolved.tokens['selection.background'])
}

/** Экспорт темы в переносимый файл: только схема и цвета. */
export function serializeTheme(def: ThemeDef): string {
  const out: Record<string, unknown> = { schemaVersion: 1, id: def.id, name: def.name, kind: def.kind }
  if (def.extends) out.extends = def.extends
  if (def.previewLink) out.previewLink = def.previewLink
  out.tokens = { ...def.tokens }
  return JSON.stringify(out, null, 2) + '\n'
}

/** Новая пользовательская тема на основе пресета/другой темы. */
export function duplicateTheme(source: ResolvedTheme, name: string, existing: ThemeDef[]): Validated<ThemeDef> {
  const n = validateThemeName(name)
  if (!n) return { ok: false, error: 'Имя темы должно быть от 1 до 64 видимых символов' }
  if (existing.some(t => t.name.toLowerCase() === n.toLowerCase())) return { ok: false, error: `Тема с именем «${n}» уже существует` }
  const diff: Record<string, string> = {}
  const base = BUILT_IN_THEMES.find(t => t.kind === source.kind)!
  for (const k of ALL_TOKENS) if (source.tokens[k] !== base.tokens[k]) diff[k] = normalizeHex(source.tokens[k]) || source.tokens[k]
  let id = slugify(n), i = 2
  while (existing.some(t => t.id === id)) id = slugify(n) + '-' + i++
  return { ok: true, value: { schemaVersion: 1, id, name: n, kind: source.kind, extends: base.id, tokens: diff } }
}

export function isColor(v: string): boolean { return parseRgba(v) !== null }
