/* Геометрия текста «как в Word»: модель полей/страницы, единицы, пресеты,
 * валидация и чистый расчёт раскладки. Без DOM — тестируется в Node.
 * Внутренние единицы: миллиметры для физических величин, pt для интервалов
 * абзаца, безразмерный множитель для межстрочного интервала. */
import { BUILT_IN_THEMES, type ThemeDef } from './theme'

export const SCHEMA_VERSION = 1
export type Unit = 'mm' | 'cm' | 'in' | 'px' | 'pt'
export type LayoutMode = 'flow' | 'page'
export type HAlign = 'left' | 'center' | 'right'
export type ParagraphAlign = 'left' | 'justify' | 'center' | 'right'

export interface FlowCfg { maxWidthMm: number | 'fill'; leftMm: number; rightMm: number; topMm: number; bottomMm: number; align: HAlign }
export interface PageCfg { preset: string; widthMm: number; heightMm: number; leftMm: number; rightMm: number; topMm: number; bottomMm: number; align: HAlign; fit: 'width' | 'actual'; landscape: boolean }
export interface TypographyCfg { lineHeight: number; paragraphBeforePt: number; paragraphAfterPt: number; firstLineIndentMm: number; listIndentMm: number; paragraphAlign: ParagraphAlign }
export interface LayoutConfig {
  schemaVersion: number
  profileId: string
  mode: LayoutMode
  unit: Unit
  flow: FlowCfg
  page: PageCfg
  typography: TypographyCfg
  showRulers: boolean
  showMarginGuides: boolean
  showOriginMarker: boolean
}

export const PAGE_PRESETS: Record<string, { widthMm: number; heightMm: number; title: string }> = {
  a5: { widthMm: 148, heightMm: 210, title: 'A5 книжная (148 × 210 мм)' },
  a4: { widthMm: 210, heightMm: 297, title: 'A4 книжная (210 × 297 мм)' },
  letter: { widthMm: 215.9, heightMm: 279.4, title: 'Letter книжная (215,9 × 279,4 мм)' },
}

export interface LayoutProfile { id: string; title: string; hint: string; config: LayoutConfig }

const typo = (o: Partial<TypographyCfg>): TypographyCfg => ({ lineHeight: 1.65, paragraphBeforePt: 0, paragraphAfterPt: 6, firstLineIndentMm: 0, listIndentMm: 6, paragraphAlign: 'left', ...o })
const flow = (o: Partial<FlowCfg>): FlowCfg => ({ maxWidthMm: 180, leftMm: 12, rightMm: 12, topMm: 10, bottomMm: 20, align: 'center', ...o })

function base(profileId: string): LayoutConfig {
  return {
    schemaVersion: 1, profileId, mode: 'flow', unit: 'mm',
    flow: flow({}), page: { preset: 'a4', widthMm: 210, heightMm: 297, leftMm: 25.4, rightMm: 25.4, topMm: 25.4, bottomMm: 25.4, align: 'center', fit: 'width', landscape: false },
    typography: typo({}), showRulers: false, showMarginGuides: false, showOriginMarker: false,
  }
}

/** Пресеты из §24.3 ТЗ. «Как в 0.2» — совместимая геометрия редактора 0.2.0. */
export function presetLayout(id: string): LayoutConfig | null {
  switch (id) {
    case 'legacy-02': return { ...base(id), profileId: id, flow: flow({ maxWidthMm: 790 * 25.4 / 96, leftMm: 0, rightMm: 0, topMm: 96 * 22 / 96, bottomMm: 20, align: 'center' }), typography: typo({ lineHeight: 1.65, paragraphAfterPt: 0 }) }
    case 'compact': return { ...base(id), profileId: id, flow: flow({ maxWidthMm: 'fill', leftMm: 6, rightMm: 6, topMm: 5, bottomMm: 5, align: 'left' }), typography: typo({ lineHeight: 1.35, paragraphAfterPt: 3 }) }
    case 'comfortable': return { ...base(id), profileId: id, flow: flow({ maxWidthMm: 180, leftMm: 12, rightMm: 12, topMm: 10, bottomMm: 20, align: 'center' }), typography: typo({ lineHeight: 1.65, paragraphAfterPt: 6 }) }
    case 'wide': return { ...base(id), profileId: id, flow: flow({ maxWidthMm: 'fill', leftMm: 10, rightMm: 10, topMm: 8, bottomMm: 8, align: 'left' }), typography: typo({ lineHeight: 1.5, paragraphAfterPt: 4 }) }
    case 'word-a4': return {
      ...base(id), profileId: id, mode: 'page',
      page: { preset: 'a4', widthMm: 210, heightMm: 297, leftMm: 25.4, rightMm: 25.4, topMm: 25.4, bottomMm: 25.4, align: 'center', fit: 'width', landscape: false },
      typography: typo({ lineHeight: 1.5, paragraphAfterPt: 6, firstLineIndentMm: 12.5 }),
    }
    case 'custom': return null
    default: return null
  }
}

export const LAYOUT_PRESETS: { id: string; title: string }[] = [
  { id: 'legacy-02', title: 'Как в 0.2' },
  { id: 'compact', title: 'Компактный' },
  { id: 'comfortable', title: 'Удобный' },
  { id: 'wide', title: 'Широкий' },
  { id: 'word-a4', title: 'Как в Word (A4)' },
  { id: 'custom', title: 'Свой' },
]

/** Раскладка по умолчанию для существующих пользователей 0.2.0. */
export function defaultLayout(): LayoutConfig { return presetLayout('legacy-02')! }
/** Раскладка по умолчанию для чистой установки. */
export function freshLayout(): LayoutConfig { return presetLayout('comfortable')! }

/* ---------- Единицы ---------- */

export const UNIT_FACTORS: Record<Unit, number> = { mm: 1, cm: 10, in: 25.4, px: 25.4 / 96, pt: 25.4 / 72 }

/** Разбор числа из поля ввода: принимает «1,25» и «1.25», отвергает мусор. */
export function parseNumber(text: string): number | null {
  if (typeof text !== 'string') return null
  const t = text.trim().replace(',', '.')
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(t)) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

export function toMm(value: number, unit: Unit): number { return value * UNIT_FACTORS[unit] }
export function fromMm(mm: number, unit: Unit): number { return mm / UNIT_FACTORS[unit] }
/** Форматирование для поля ввода: до 3 знаков без хвостовых нулей, запятая в русском UI. */
export function formatQuantity(value: number, decimals = 3): string {
  const s = (Math.round(value * 10 ** decimals) / 10 ** decimals).toFixed(decimals).replace(/\.?0+$/, '')
  return s === '-0' ? '0' : s
}
export const mmToPx = (mm: number) => mm * 96 / 25.4
export const pxToMm = (px: number) => px * 25.4 / 96
export const ptToPx = (pt: number) => pt * 96 / 72

/** Поддерживаемые единицы для отображения в UI (метки). */
export const UNIT_LABELS: Record<Unit, string> = { mm: 'мм', cm: 'см', in: 'дюймы', px: 'пиксели (CSS)', pt: 'пункты' }

/* ---------- Валидация ---------- */

export const LIMITS = {
  marginMm: [0, 100], pageMm: [50, 1000], lineHeight: [1.0, 3.0], paragraphPt: [0, 72], firstLineIndentMm: [0, 50], listIndentMm: [0, 30], maxFlowWidthMm: [40, 1000], minPageInnerMm: 20, minTextPx: 160,
} as const

function num(v: unknown, min: number, max: number): v is number { return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max }

export interface LayoutError { field: string; message: string }
export type LayoutValidation = { ok: true; value: LayoutConfig } | { ok: false; errors: LayoutError[] }

/** Полная валидация конфигурации. Возвращает нормализованную копию или список ошибок. */
export function validateLayout(raw: unknown): LayoutValidation {
  const errs: LayoutError[] = []
  const e = (field: string, message: string) => errs.push({ field, message })
  if (!raw || typeof raw !== 'object') return { ok: false, errors: [{ field: '', message: 'Раскладка должна быть объектом' }] }
  const o = raw as Record<string, any>
  if (o.schemaVersion !== SCHEMA_VERSION) e('schemaVersion', `Неподдерживаемая версия раскладки: ${String(o.schemaVersion)}`)
  const mode: LayoutMode = o.mode === 'page' ? 'page' : 'flow'
  if (o.mode !== 'flow' && o.mode !== 'page') e('mode', 'Режим должен быть flow или page')
  const unit: Unit = ['mm', 'cm', 'in', 'px', 'pt'].includes(o.unit) ? o.unit : 'mm'
  if (!['mm', 'cm', 'in', 'px', 'pt'].includes(o.unit)) e('unit', 'Неизвестная единица измерения')
  const f = o.flow || {}, p = o.page || {}, t = o.typography || {}
  const margins = (src: any, prefix: string, field: string) => {
    for (const k of ['leftMm', 'rightMm', 'topMm', 'bottomMm'] as const) if (!num(src[k], ...LIMITS.marginMm)) e(field + '.' + k, `${prefix}: укажите число от ${LIMITS.marginMm[0]} до ${LIMITS.marginMm[1]} мм`)
  }
  margins(f, 'Поля', 'flow'); margins(p, 'Поля страницы', 'page')
  let maxWidthMm: number | 'fill' = 'fill'
  if (f.maxWidthMm === 'fill') maxWidthMm = 'fill'
  else if (num(f.maxWidthMm, ...LIMITS.maxFlowWidthMm)) maxWidthMm = f.maxWidthMm
  else e('flow.maxWidthMm', `Ширина текста: укажите число от ${LIMITS.maxFlowWidthMm[0]} до ${LIMITS.maxFlowWidthMm[1]} мм или «заполнить»`)
  if (!['left', 'center', 'right'].includes(f.align)) e('flow.align', 'Расположение области текста: слева, по центру или справа')
  if (!['left', 'center', 'right'].includes(p.align)) e('page.align', 'Расположение страницы: слева, по центру или справа')
  const preset = PAGE_PRESETS[p.preset] ? p.preset : 'custom'
  if (!num(p.widthMm, ...LIMITS.pageMm)) e('page.widthMm', `Ширина страницы: число от ${LIMITS.pageMm[0]} до ${LIMITS.pageMm[1]} мм`)
  if (!num(p.heightMm, ...LIMITS.pageMm)) e('page.heightMm', `Высота страницы: число от ${LIMITS.pageMm[0]} до ${LIMITS.pageMm[1]} мм`)
  if (num(p.widthMm, ...LIMITS.pageMm) && num(p.leftMm, ...LIMITS.marginMm) && num(p.rightMm, ...LIMITS.marginMm)) {
    if (p.widthMm - p.leftMm - p.rightMm < LIMITS.minPageInnerMm) e('page.leftMm', 'Поля не оставляют места для текста: уменьшите левое или правое поле либо увеличьте ширину страницы')
  }
  if (num(p.heightMm, ...LIMITS.pageMm) && num(p.topMm, ...LIMITS.marginMm) && num(p.bottomMm, ...LIMITS.marginMm)) {
    if (p.heightMm - p.topMm - p.bottomMm < LIMITS.minPageInnerMm) e('page.topMm', 'Поля не оставляют места для текста: уменьшите верхнее или нижнее поле либо увеличьте высоту страницы')
  }
  if (p.fit !== 'width' && p.fit !== 'actual') e('page.fit', 'Масштаб страницы: по ширине или 100%')
  if (!num(t.lineHeight, ...LIMITS.lineHeight)) e('typography.lineHeight', `Межстрочный интервал: число от ${LIMITS.lineHeight[0]} до ${LIMITS.lineHeight[1]}, например 1,5`)
  if (!num(t.paragraphBeforePt, ...LIMITS.paragraphPt)) e('typography.paragraphBeforePt', `Интервал до абзаца: число от ${LIMITS.paragraphPt[0]} до ${LIMITS.paragraphPt[1]} пт`)
  if (!num(t.paragraphAfterPt, ...LIMITS.paragraphPt)) e('typography.paragraphAfterPt', `Интервал после абзаца: число от ${LIMITS.paragraphPt[0]} до ${LIMITS.paragraphPt[1]} пт`)
  if (!num(t.firstLineIndentMm, ...LIMITS.firstLineIndentMm)) e('typography.firstLineIndentMm', `Первая строка: число от ${LIMITS.firstLineIndentMm[0]} до ${LIMITS.firstLineIndentMm[1]} мм`)
  if (!num(t.listIndentMm, ...LIMITS.listIndentMm)) e('typography.listIndentMm', `Шаг вложенности: число от ${LIMITS.listIndentMm[0]} до ${LIMITS.listIndentMm[1]} мм`)
  if (!['left', 'justify', 'center', 'right'].includes(t.paragraphAlign)) e('typography.paragraphAlign', 'Выравнивание абзаца: по левому краю, по ширине, по центру или по правому краю')
  if (errs.length) return { ok: false, errors: errs }
  return {
    ok: true, value: {
      schemaVersion: 1, profileId: typeof o.profileId === 'string' && LAYOUT_PRESETS.some(x => x.id === o.profileId) ? o.profileId : 'custom',
      mode, unit, flow: { maxWidthMm, leftMm: f.leftMm, rightMm: f.rightMm, topMm: f.topMm, bottomMm: f.bottomMm, align: f.align },
      page: { preset, widthMm: p.widthMm, heightMm: p.heightMm, leftMm: p.leftMm, rightMm: p.rightMm, topMm: p.topMm, bottomMm: p.bottomMm, align: p.align, fit: p.fit, landscape: !!p.landscape },
      typography: { lineHeight: t.lineHeight, paragraphBeforePt: t.paragraphBeforePt, paragraphAfterPt: t.paragraphAfterPt, firstLineIndentMm: t.firstLineIndentMm, listIndentMm: t.listIndentMm, paragraphAlign: t.paragraphAlign },
      showRulers: !!o.showRulers, showMarginGuides: !!o.showMarginGuides, showOriginMarker: !!o.showOriginMarker,
    },
  }
}

/** Переопределение на документ (§9.2, §22.3 п.2): частичная раскладка, наследующая остальное. */
export interface LayoutOverride { mode?: LayoutMode; flow?: Partial<FlowCfg>; page?: Partial<PageCfg>; typography?: Partial<TypographyCfg>; showRulers?: boolean; showMarginGuides?: boolean; showOriginMarker?: boolean }
export interface LayoutOverrideFile { schemaVersion: number; revision?: number; overrides: Record<string, { layout: LayoutOverride; language?: string }> }

export function applyOverride(base: LayoutConfig, ov: LayoutOverride | null | undefined): LayoutConfig {
  if (!ov) return base
  return {
    ...base, profileId: 'custom',
    mode: ov.mode ?? base.mode,
    flow: { ...base.flow, ...(ov.flow || {}) },
    page: { ...base.page, ...(ov.page || {}) },
    typography: { ...base.typography, ...(ov.typography || {}) },
    showRulers: ov.showRulers ?? base.showRulers,
    showMarginGuides: ov.showMarginGuides ?? base.showMarginGuides,
    showOriginMarker: ov.showOriginMarker ?? base.showOriginMarker,
  }
}

/* ---------- Геометрия Flow (§24.2) ---------- */

export interface FlowInput { paneClientWidth: number; gutter: number; reservedTrailing?: number; maxWidthPx: number | 'fill'; leftPx: number; rightPx: number; topPx: number; bottomPx: number; align: HAlign; firstLineIndentPx: number; scrollTop?: number; workspaceLeft?: number; workspaceTop?: number }
export interface FlowGeometry { marginFactor: number; effLeft: number; effRight: number; usable: number; width: number; slack: number; x0: number; y0: number; firstLineX: number; narrow: boolean; minText: number }

/**
 * Расчёт горизонтальной геометрии Flow-режима. Если поля не оставляют
 * минимальной читаемой ширины текста, они визуально уменьшаются
 * пропорционально (k<1); сохранённые значения не меняются.
 */
export function computeFlow(i: FlowInput): FlowGeometry {
  const W = Math.max(0, i.paneClientWidth - i.gutter - (i.reservedTrailing || 0))
  const minText = Math.min(W, LIMITS.minTextPx)
  const L = Math.max(0, i.leftPx), R = Math.max(0, i.rightPx)
  const k = L + R === 0 ? 1 : Math.min(1, Math.max(0, W - minText) / (L + R))
  const effLeft = L * k, effRight = R * k
  const usable = Math.max(0, W - effLeft - effRight)
  const want = i.maxWidthPx === 'fill' ? usable : i.maxWidthPx === undefined ? usable : i.maxWidthPx
  const width = Math.min(usable, Math.max(minText, want))
  const slack = Math.max(0, usable - width)
  const alpha = i.align === 'left' ? 0 : i.align === 'center' ? 0.5 : 1
  const x0 = (i.workspaceLeft || 0) + i.gutter + effLeft + alpha * slack
  const y0 = (i.workspaceTop || 0) + Math.max(0, i.topPx) - (i.scrollTop || 0)
  return { marginFactor: k, effLeft, effRight, usable, width, slack, x0, y0, firstLineX: x0 + Math.max(0, i.firstLineIndentPx), narrow: k < 1 && L + R > 0, minText }
}

/* ---------- Геометрия страницы (§24.4) ---------- */

export interface PageMetrics { pageW: number; pageH: number; insetL: number; insetR: number; insetT: number; insetB: number; contentW: number; contentH: number; scale: number; shownW: number; shownH: number; canvasPad: number }

/**
 * Параметры страницы в CSS-пикселях при заданном масштабе текста (zoomPercent).
 * fit==='width': страница вписывается в доступную ширину области (по ширине),
 * но масштаб отображения не превышает заданный; иначе — фактический размер * zoom.
 */
export function computePage(cfg: LayoutConfig, availablePx: number, zoomPercent = 100): PageMetrics {
  const p = cfg.page
  const w = p.landscape ? p.heightMm : p.widthMm, h = p.landscape ? p.widthMm : p.heightMm
  const pageW = mmToPx(w), pageH = mmToPx(h)
  const insetL = mmToPx(p.leftMm), insetR = mmToPx(p.rightMm), insetT = mmToPx(p.topMm), insetB = mmToPx(p.bottomMm)
  const contentW = Math.max(0, pageW - insetL - insetR), contentH = Math.max(0, pageH - insetT - insetB)
  const canvasPad = 24
  const zoom = zoomPercent / 100
  let scale: number
  if (p.fit === 'width') scale = Math.max(0.2, Math.min(zoom, (availablePx - 2 * canvasPad) / pageW))
  else scale = zoom
  return { pageW, pageH, insetL, insetR, insetT, insetB, contentW, contentH, scale, shownW: pageW * scale, shownH: pageH * scale, canvasPad }
}

/** Пределы размеров страницы с учётом ориентации (мм). */
export function pagePreset(name: string, landscape = false): { widthMm: number; heightMm: number } {
  const p = PAGE_PRESETS[name]
  if (!p) return { widthMm: 210, heightMm: 297 }
  return landscape ? { widthMm: p.heightMm, heightMm: p.widthMm } : { widthMm: p.widthMm, heightMm: p.heightMm }
}

/** Подпись единицы на линейке: 0, 10, 20 … с шагом, зависящим от масштаба. */
export function rulerStep(unit: Unit, zoom: number): { major: number; minor: number } {
  const pxPerUnit = UNIT_FACTORS[unit] * 96 / 25.4
  const candidates = unit === 'px' ? [10, 20, 50, 100, 200, 500, 1000] : unit === 'pt' ? [10, 20, 50, 100, 200] : [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100]
  for (const c of candidates) if (c * pxPerUnit * zoom >= 56) return { major: c, minor: c / (unit === 'px' ? 5 : unit === 'pt' ? 5 : c >= 1 ? 10 : 5) }
  return { major: 100, minor: 10 }
}

/* ---------- Общие настройки (settings.json) ---------- */

export interface AppSettings {
  schemaVersion: number
  revision?: number
  migration?: { from020?: boolean; at?: number }
  appearance: { mode: 'system' | 'light' | 'dark'; lightTheme: string; darkTheme: string }
  layout: { defaultProfile: string; config?: LayoutConfig }
  spellcheck: { enabled: boolean; language: 'auto' | 'ru-RU' | 'en-US' | 'off'; enabledLanguages: ('ru-RU' | 'en-US')[]; showInReadMode: boolean; yoAware: boolean }
  editor: { autosaveDelayMs: number; zoomPercent: number }
}

export function defaultSettings(): AppSettings {
  return {
    schemaVersion: 1,
    appearance: { mode: 'system', lightTheme: 'leafmark-blue-light', darkTheme: 'leafmark-blue-dark' },
    layout: { defaultProfile: 'comfortable' },
    spellcheck: { enabled: true, language: 'auto', enabledLanguages: ['ru-RU', 'en-US'], showInReadMode: false, yoAware: false },
    editor: { autosaveDelayMs: 1000, zoomPercent: 100 },
  }
}

export interface SettingsValidation { ok: boolean; value: AppSettings; errors: string[] }

/** Валидация settings.json: неизвестные/неверные поля заменяются документированными значениями по умолчанию. */
export function validateSettings(raw: unknown): SettingsValidation {
  const d = defaultSettings(); const errors: string[] = []
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, value: d, errors: ['Файл настроек не является объектом'] }
  const o = raw as Record<string, any>
  if (o.schemaVersion !== 1) {
    if (typeof o.schemaVersion === 'number' && o.schemaVersion > 1) return { ok: false, value: d, errors: [`Настройки сохранены более новой версией (schemaVersion ${o.schemaVersion}); файл оставлен без изменений`] }
    errors.push('Неизвестная версия настроек; применены значения по умолчанию')
  }
  const a = o.appearance && typeof o.appearance === 'object' ? o.appearance : {}
  const mode = ['system', 'light', 'dark'].includes(a.mode) ? a.mode : d.appearance.mode
  const themeId = (v: unknown, kind: 'light' | 'dark', fb: string) => typeof v === 'string' && v.length > 0 && v.length <= 64 ? v : (errors.push(`Некорректная тема (${kind})`), fb)
  const l = o.layout && typeof o.layout === 'object' ? o.layout : {}
  const s = o.spellcheck && typeof o.spellcheck === 'object' ? o.spellcheck : {}
  const ed = o.editor && typeof o.editor === 'object' ? o.editor : {}
  const enabledLangs = Array.isArray(s.enabledLanguages) ? s.enabledLanguages.filter((x: unknown) => x === 'ru-RU' || x === 'en-US') : d.spellcheck.enabledLanguages
  // Учитывать ё по умолчанию: словарь с ё принимает и написание через е (см. spell-core).
  const yoAware = true
  const delay = typeof ed.autosaveDelayMs === 'number' && Number.isFinite(ed.autosaveDelayMs) && ed.autosaveDelayMs >= 200 && ed.autosaveDelayMs <= 10000 ? ed.autosaveDelayMs : d.editor.autosaveDelayMs
  const zoom = typeof ed.zoomPercent === 'number' && Number.isFinite(ed.zoomPercent) ? Math.max(50, Math.min(250, Math.round(ed.zoomPercent))) : d.editor.zoomPercent
  const out: AppSettings = {
    schemaVersion: 1,
    appearance: { mode, lightTheme: themeId(a.lightTheme, 'light', d.appearance.lightTheme), darkTheme: themeId(a.darkTheme, 'dark', d.appearance.darkTheme) },
    layout: { defaultProfile: typeof l.defaultProfile === 'string' ? l.defaultProfile : d.layout.defaultProfile },
    spellcheck: {
      enabled: typeof s.enabled === 'boolean' ? s.enabled : d.spellcheck.enabled,
      language: ['auto', 'ru-RU', 'en-US', 'off'].includes(s.language) ? s.language : d.spellcheck.language,
      enabledLanguages: enabledLangs.length ? [...new Set(enabledLangs)] as ('ru-RU' | 'en-US')[] : d.spellcheck.enabledLanguages,
      showInReadMode: typeof s.showInReadMode === 'boolean' ? s.showInReadMode : d.spellcheck.showInReadMode,
      yoAware: typeof s.yoAware === 'boolean' ? s.yoAware : yoAware,
    },
    editor: { autosaveDelayMs: delay, zoomPercent: zoom },
  }
  if (l.config) {
    const v = validateLayout(l.config)
    if (v.ok) out.layout.config = v.value
    else errors.push('Сохранённая раскладка повреждена; используется профиль по умолчанию: ' + v.errors[0].message)
  }
  if (typeof o.revision === 'number') out.revision = o.revision
  if (o.migration && typeof o.migration === 'object') out.migration = o.migration
  return { ok: errors.length === 0, value: out, errors }
}

/** Миграция настроек 0.2.0 из localStorage (leaf-theme/leaf-zoom) — только при первом запуске. */
export function migrateLegacy(settings: AppSettings, legacy: { theme?: string | null; zoom?: string | null }): { settings: AppSettings; changed: boolean } {
  if (settings.migration?.from020) return { settings, changed: false }
  const out: AppSettings = JSON.parse(JSON.stringify(settings))
  const z = legacy.zoom == null ? NaN : Number(legacy.zoom)
  if (Number.isFinite(z) && z >= 50 && z <= 250) out.editor.zoomPercent = Math.round(z)
  // В 0.2.0 выбор темы перекрывал системный; новое значение mode='system' сохраняет поведение «как в Windows».
  if (legacy.theme === 'dark' || legacy.theme === 'light') { /* светлая/тёмная пара уже задана; явный выбор 0.2 не фиксируем в mode */ }
  out.migration = { from020: true, at: Date.now() }
  return { settings: out, changed: true }
}

/** Применение темы к настройкам: недопустимые id заменяются встроенными. */
export function resolveAppearanceKinds(s: AppSettings): { light: string; dark: string } {
  const ids = new Set(BUILT_IN_THEMES.map(t => t.id))
  return { light: ids.has(s.appearance.lightTheme) ? s.appearance.lightTheme : 'leafmark-blue-light', dark: ids.has(s.appearance.darkTheme) ? s.appearance.darkTheme : 'leafmark-blue-dark' }
}

export type { ThemeDef }
