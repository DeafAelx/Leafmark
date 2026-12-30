/* Диалог настроек Leafmark 0.3.0: Оформление / Поля и абзацы / Орфография.
 * Черновик (M.draft) живёт отдельно от committed. «Применить»/«ОК» коммитят его,
 * «Отмена»/Escape/× возвращают видимое состояние к committed (§22.2). */
import {
  BUILT_IN_THEMES, TOKEN_GROUPS, TOKEN_LABELS, ALPHA_TOKENS, resolveTheme, contrastWarnings, describeWarning, fixContrast,
  validateThemeFile, serializeTheme, duplicateTheme, validateThemeName, slugify, type ThemeDef, type ResolvedTheme,
} from './theme'
import { normalizeHex } from './contrast'
import {
  LAYOUT_PRESETS, PAGE_PRESETS, presetLayout, validateLayout, parseNumber, fromMm, toMm, formatQuantity, mmToPx, computePage,
  UNIT_LABELS, applyOverride, type LayoutConfig, type LayoutOverride, type Unit,
} from './layout'
import { commitAndPersist, storeTheme, removeTheme, savePersonal, exportWordList } from './settings-store'
import { M, toast, currentThemeVars, activeTheme, effectiveKind, themeDef, allThemes, afterCommit, title as tabTitle } from './editor'
import { applyLayoutToTab, docKeyOf, persistOverride } from './ui-layout'
import { refreshSpellAll, retryLoad, ensureLoaded, updateSpellStatus, langModeFor } from './ui-spell'
import { addWord as addDictWord, removeWord as removeDictWord } from './spell-dict'

const dlg = (): HTMLDialogElement => document.getElementById('settings') as HTMLDialogElement
const el = (id: string): any => document.getElementById(id)
const h = (tag: string, cls = '', text = ''): any => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e }
let bound = false

/* ===== Открытие / отмена / черновик ===== */
function baseLayout(): LayoutConfig { return M.__effectiveBaseLayout() }

export function openSettings() {
  const d = dlg(); if (!d || d.open) return
  M.draftTabRef = M.cur || null
  M.draftTabKey = M.cur ? docKeyOf(M.cur) : null
  M.draft = makeDraft()
  M.themeEditor = null
  showSection(M.activeSection || 'appearance')
  d.showModal()
  bindOnce()
  renderAll()
}
function makeDraft() {
  const key = M.draftTabKey
  const docOv = key ? M.store.overrides.overrides[key]?.layout : null
  const langOv = key ? M.store.overrides.overrides[key]?.language : null
  const base = baseLayout()
  return {
    appearance: { ...M.committed.appearance },
    layout: structuredClone(docOv ? applyOverride(base, docOv) : base) as LayoutConfig,
    layoutScope: (docOv ? 'doc' : 'global') as 'global' | 'doc',
    spell: { ...M.committed.spellcheck },
    spellScope: (langOv ? 'doc' : 'global') as 'global' | 'doc',
    spellLangOv: (langOv || 'auto') as string,
    // Черновик пользовательской темы в редакторе цветов.
    themeDraft: null as ThemeDef | null,
    themeDirty: false,
  }
}
export function cancelSettings() {
  const d = dlg(); if (!d || !d.open) return
  M.draft = null; M.draftTabRef = null; M.themeEditor = null
  currentThemeVars(activeTheme())
  for (const t of M.tabs) applyLayoutToTab(t)
  d.close()
  updateSpellStatus()
  if (M.cur && !M.cur.read) M.cur.view.focus()
}

/* ===== Разделы ===== */
function showSection(id: string) {
  M.activeSection = id; M.themeEditor = null
  for (const b of Array.from(document.querySelectorAll('#settings [data-section]')) as HTMLElement[]) {
    b.setAttribute('aria-selected', String(b.dataset.section === id))
  }
  for (const s of ['appearance', 'layout', 'spelling']) { const e = el('sec-' + s); if (e) e.hidden = s !== id }
  clearMsg()
}
function bindOnce() {
  if (bound) return; bound = true
  for (const b of Array.from(document.querySelectorAll('#settings [data-section]')) as HTMLElement[]) {
    b.onclick = () => { showSection(b.dataset.section!); renderSection(M.activeSection) }
  }
  el('stClose').onclick = () => cancelSettings()
  el('stCancel').onclick = () => cancelSettings()
  el('stApply').onclick = () => applyDraft(false).then(ok => { if (ok && dlg().open) renderAll() })
  el('stOk').onclick = () => applyDraft(true).then(ok => { if (ok) { M.draft = null; M.draftTabRef = null; M.themeEditor = null; dlg().close() } })
  el('stReset').onclick = resetSection
  el('stResetAll').onclick = resetAll
}
function resetSection() {
  const d = M.draft; if (!d) return
  if (M.activeSection === 'appearance') {
    const fresh = makeDraft()
    d.appearance = fresh.appearance; d.themeDraft = null; d.themeDirty = false; M.themeEditor = null
    applyDraftVisual(); renderSection('appearance')
  } else if (M.activeSection === 'layout') {
    d.layout = structuredClone(baseLayout()); d.layoutScope = 'global'
    applyDraftVisual(); renderSection('layout')
  } else {
    const fresh = makeDraft()
    d.spell = fresh.spell; d.spellScope = 'global'; d.spellLangOv = 'auto'
    renderSection('spelling')
  }
}
function resetAll() {
  if (!M.draft) return
  if (!confirm('Сбросить все настройки к значениям по умолчанию? Документы, личный словарь и резервные копии не изменятся.')) return
  const fresh = makeDraft(); const def = M.__defaults()
  Object.assign(fresh, { appearance: { ...def.appearance }, layout: M.__freshLayout(), layoutScope: 'global', spell: { ...def.spellcheck }, spellScope: 'global', spellLangOv: 'auto', themeDraft: null, themeDirty: false })
  M.draft = fresh; M.themeEditor = null
  applyDraftVisual(); renderAll()
}

/* ===== Предпросмотр черновика ===== */
function draftThemeResolved(): ResolvedTheme | null {
  const d = M.draft; if (!d) return null
  const k = effectiveKind(d.appearance)
  const id = k === 'dark' ? d.appearance.darkTheme : d.appearance.lightTheme
  const td = d.themeDraft && d.themeDraft.id === id ? d.themeDraft : null
  const def = td || themeDef(id)
  if (!def) return null
  return resolveTheme(def)
}
export function refreshThemeDraftVisual() { applyDraftVisual() }
export function applyDraftVisual() {
  const d = M.draft; if (!d) return
  const res = draftThemeResolved()
  if (res) currentThemeVars(res)
  for (const t of M.tabs) applyLayoutToTab(t)
  if (M.activeSection === 'layout' || M.themeEditor) updateLayoutPreview()
  if (M.activeSection === 'appearance') refreshAppearanceDynamic()
}

/* ===== Применение (коммит) ===== */
function showMsg(text: string, kind = '', list: string[] = []) {
  const m = el('stMsg'); if (!m) return
  m.hidden = false; m.className = 'stMsg ' + (kind || ''); m.replaceChildren()
  m.append(h('div', '', text))
  if (list.length) { const ul = h('ul'); for (const x of list) ul.append(h('li', '', x)); m.append(ul) }
}
function clearMsg() { const m = el('stMsg'); if (m) { m.hidden = true; m.replaceChildren() } }

export async function applyDraft(close: boolean): Promise<boolean> {
  const d = M.draft; if (!d) return false
  // 1. Валидация раскладки
  const lv = validateLayout(d.layout)
  if (!lv.ok) {
    showSection('layout'); renderSection('layout')
    showMsg('Раскладка не применена. ' + lv.errors[0].message, 'err', lv.errors.map(e => e.message))
    return false
  }
  const nextLayout: LayoutConfig = { ...lv.value }
  // 2. Черновик темы (если есть изменения)
  if (d.themeDraft && d.themeDirty) {
    const name = validateThemeName(d.themeDraft.name)
    if (!name) { showMsg('Имя темы должно быть от 1 до 64 видимых символов.', 'err'); return false }
    if (allThemes().some(t => t.id !== d.themeDraft!.id && t.name.toLowerCase() === name.toLowerCase())) { showMsg(`Тема с именем «${name}» уже существует.`, 'err'); return false }
    let target: ThemeDef = { ...d.themeDraft, name }
    const builtinCollision = BUILT_IN_THEMES.some(t => t.id === target.id)
    if (builtinCollision) {
      // Копия встроенного пресета сохраняется как пользовательская тема с новым id.
      let id = slugify(name), i = 2; while (allThemes().some(t => t.id === id)) id = slugify(name) + '-' + i++
      target = { ...target, id, builtIn: false }
      const kk = target.kind === 'dark' ? 'darkTheme' : 'lightTheme'
      d.appearance = { ...d.appearance, [kk]: id }
    }
    const existing = M.store.themes.find((t: ThemeDef) => t.id === target.id)
    const r: any = await storeTheme(M.backend, M.store, target, existing ? ((existing as any).revision ?? null) : null)
    if (!r.ok) { showMsg('Не удалось сохранить тему: ' + r.error, 'err'); return false }
    if (builtinCollision) {
      const kk = target.kind === 'dark' ? 'darkTheme' : 'lightTheme'
      const app = { ...M.committed.appearance, [kk]: target.id }
      const cr: any = await commitAndPersist(M.backend, M.store, { ...M.committed, appearance: app })
      if (!cr.ok) { showMsg('Не удалось сохранить тему: ' + cr.error, 'err'); return false }
      M.committed = M.store.settings
    }
    d.themeDraft = null; d.themeDirty = false
  }
  // 3. Общие настройки: внешность + орфография (если менялись)
  const appChanged = JSON.stringify(d.appearance) !== JSON.stringify(M.committed.appearance)
  const spellChanged = JSON.stringify(d.spell) !== JSON.stringify(M.committed.spellcheck)
  if (appChanged || spellChanged) {
    const next = { ...M.committed, appearance: { ...d.appearance }, spellcheck: { ...d.spell } }
    const r: any = await commitAndPersist(M.backend, M.store, next)
    if (!r.ok) {
      showMsg(r.error === 'conflict'
        ? 'Настройки изменены в другом окне. Нажмите «Применить» ещё раз, чтобы сохранить свои значения поверх, или закройте и откройте настройки заново.'
        : 'Настройки не сохранены: ' + r.error + '. Ваши документы не изменены.', 'err')
      return false
    }
    M.committed = M.store.settings
  }
  // 4. Раскладка: для всех документов или переопределение на документ
  const base = baseLayout()
  if (d.layoutScope === 'doc' && M.draftTabKey) {
    const patch = diffLayout(nextLayout, base)
    const r = await persistOverride(M.draftTabKey, { layout: Object.keys(patch).length ? patch : {} })
    if (!r.ok) { showMsg('Переопределение не сохранено: ' + r.error, 'err'); return false }
    // Если базовые настройки тоже менялись в этом черновике — сохранить и их как глобальные? Нет: область «только документ» меняет только документ.
  } else if (JSON.stringify(nextLayout) !== JSON.stringify(base)) {
    const r: any = await commitAndPersist(M.backend, M.store, { ...M.committed, layout: { defaultProfile: nextLayout.profileId || 'custom', config: nextLayout } })
    if (!r.ok) { showMsg('Настройки не сохранены: ' + r.error + '. Ваши документы не изменены.', 'err'); return false }
    M.committed = M.store.settings
    // Глобальная раскладка заменяет переопределение текущего документа (иначе оно бы перекрыло только что выбранное).
    if (M.draftTabKey && M.store.overrides.overrides[M.draftTabKey]?.layout) await persistOverride(M.draftTabKey, { layout: null })
  }
  // 5. Язык документа (орфография)
  if (d.spellScope === 'doc' && M.draftTabKey) {
    const r = await persistOverride(M.draftTabKey, { language: d.spellLangOv === 'auto' ? null : d.spellLangOv })
    if (!r.ok) { showMsg('Язык документа не сохранён: ' + r.error, 'err'); return false }
  } else if (d.spellScope === 'global') {
    if (d.spellLangOv && d.spellLangOv !== 'auto' && d.spellLangOv !== 'off') {
      // глобальный язык — часть общих настроек
      if (M.committed.spellcheck.language !== d.spellLangOv) {
        const r: any = await commitAndPersist(M.backend, M.store, { ...M.committed, spellcheck: { ...M.committed.spellcheck, language: d.spellLangOv as any } })
        if (!r.ok) { showMsg('Настройки не сохранены: ' + r.error, 'err'); return false }
        M.committed = M.store.settings
      }
    }
    if (M.draftTabKey && M.store.overrides.overrides[M.draftTabKey]?.language) await persistOverride(M.draftTabKey, { language: null })
  }
  // 6. Личный словарь — отдельное явное сохранение (кнопка в разделе); здесь только переоценка.
  afterCommit(); refreshSpellAll()
  if (M.spell && M.committed.spellcheck.enabled && !M.spell.loaded && !M.spell.error && !M.spell.loading) ensureLoaded()
  M.draft = makeDraft()
  if (!close) showMsg('Настройки применены. Документы не изменены.', 'ok')
  return true
}
function diffLayout(cfg: LayoutConfig, base: LayoutConfig): LayoutOverride {
  const ov: LayoutOverride = {}
  if (cfg.mode !== base.mode) ov.mode = cfg.mode
  const flow: any = {}
  for (const k of ['maxWidthMm', 'leftMm', 'rightMm', 'topMm', 'bottomMm', 'align'] as const) if (JSON.stringify((cfg.flow as any)[k]) !== JSON.stringify((base.flow as any)[k])) flow[k] = (cfg.flow as any)[k]
  if (Object.keys(flow).length) ov.flow = flow
  const page: any = {}
  for (const k of ['preset', 'widthMm', 'heightMm', 'leftMm', 'rightMm', 'topMm', 'bottomMm', 'align', 'fit', 'landscape'] as const) if (JSON.stringify((cfg.page as any)[k]) !== JSON.stringify((base.page as any)[k])) page[k] = (cfg.page as any)[k]
  if (Object.keys(page).length) ov.page = page
  const ty: any = {}
  for (const k of ['lineHeight', 'paragraphBeforePt', 'paragraphAfterPt', 'firstLineIndentMm', 'listIndentMm', 'paragraphAlign'] as const) if (JSON.stringify((cfg.typography as any)[k]) !== JSON.stringify((base.typography as any)[k])) ty[k] = (cfg.typography as any)[k]
  if (Object.keys(ty).length) ov.typography = ty
  for (const k of ['showRulers', 'showMarginGuides', 'showOriginMarker'] as const) if (cfg[k] !== base[k]) (ov as any)[k] = cfg[k]
  return ov
}

/* ===== Отрисовка ===== */
function renderAll() { renderSection(M.activeSection); renderTarget() }
function renderSection(id: string) {
  if (id === 'appearance') { if (M.themeEditor) renderThemeEditor(); else renderAppearance() }
  else if (id === 'layout') renderLayout()
  else renderSpelling()
  renderTarget()
}
function renderTarget() {
  const t = el('stTarget'); const d = M.draft; if (!t || !d) return
  const who = M.draftTabRef ? tabTitle(M.draftTabRef) : 'нет документа'
  if (M.activeSection === 'layout') t.textContent = d.layoutScope === 'doc' ? `Только для «${who}»` : 'Для всех документов'
  else if (M.activeSection === 'spelling') t.textContent = (d.spellLangOv !== 'auto') ? `Язык: только для «${who}»` : 'Для всех документов'
  else t.textContent = 'Для всех документов'
  if (M.activeSection === 'layout' && d.layoutScope === 'doc' && !M.draftTabKey) t.textContent = 'Документ без пути: переопределение действует до закрытия вкладки'
}
function row(labelText: string, control: HTMLElement, hint = '') {
  const r = h('div', 'stRow'); r.append(h('label', '', labelText), control)
  const wrap = h('div'); wrap.append(r)
  if (hint) { const hn = h('div', 'stHint', hint); wrap.append(hn) }
  return wrap
}
function sel(options: [string, string][], value: string, onChange: (v: string) => void) {
  const s = document.createElement('select')
  for (const [v, l] of options) { const o = document.createElement('option'); o.value = v; o.textContent = l; if (v === value) o.selected = true; s.append(o) }
  s.onchange = () => onChange(s.value); return s
}
function checkbox(checked: boolean, onChange: (v: boolean) => void, label = '') {
  const l = h('label'); l.style.cssText = 'display:inline-flex;align-items:center;gap:6px;min-width:0;font-weight:normal'
  const c = document.createElement('input'); c.type = 'checkbox'; c.checked = checked; c.onchange = () => onChange(c.checked)
  l.append(c, document.createTextNode(label)); return l
}
function button(label: string, fn: () => void, title = '', cls = '') { const b = h('button', cls, label); b.type = 'button'; if (title) b.title = title; b.onclick = fn; return b }

/* ---------- Оформление ---------- */
let appearanceDynamic: (() => void) | null = null
function refreshAppearanceDynamic() { if (appearanceDynamic) appearanceDynamic() }

function renderAppearance() {
  const root = el('sec-appearance'); root.replaceChildren(); const d = M.draft; if (!d) return
  root.append(h('h3', '', 'Оформление'))
  const modeSel = sel([['system', 'Как в Windows'], ['light', 'Светлая тема'], ['dark', 'Тёмная тема']], d.appearance.mode, v => {
    d.appearance = { ...d.appearance, mode: v as any }; applyDraftVisual(); renderAppearance()
  })
  root.append(row('Тема:', modeSel, '«Как в Windows» следует системной теме. Кнопка ◐ в панели переключает светлую и тёмную палитры, не сбрасывая ваши цвета.'))

  const kind = effectiveKind(d.appearance)
  const key = kind === 'dark' ? 'darkTheme' : 'lightTheme'
  const curId = d.appearance[key]
  const curDef = themeDef(curId)

  for (const k of ['light', 'dark'] as const) {
    const kk = k === 'light' ? 'lightTheme' : 'darkTheme'
    const box = h('div', 'lm-theme-list'); box.setAttribute('role', 'listbox'); box.setAttribute('aria-label', k === 'light' ? 'Светлая палитра' : 'Тёмная палитра')
    const list: ThemeDef[] = [...BUILT_IN_THEMES.filter(t => t.kind === k), ...(M.store.themes as ThemeDef[]).filter(t => t.kind === k)]
    for (const def of list) {
      const res = resolveTheme(def)
      const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'option'); b.setAttribute('aria-current', String(d.appearance[kk] === def.id))
      const sw = h('span', 'lm-swatch'); sw.style.background = res.tokens['app.background']; const s1 = h('i'); s1.style.background = res.tokens['editor.text']; sw.append(s1)
      b.append(sw, document.createTextNode(def.name + (def.builtIn ? '' : ' · своя')))
      b.onclick = () => { d.appearance = { ...d.appearance, [kk]: def.id }; d.themeDraft = null; d.themeDirty = false; M.themeEditor = null; applyDraftVisual(); renderAppearance() }
      box.append(b)
    }
    root.append(row(k === 'light' ? 'Светлая палитра:' : 'Тёмная палитра:', box))
  }

  const tools = h('div', 'stRow'); tools.style.flexWrap = 'wrap'
  tools.append(
    button('Изменить цвета…', () => {
      if (!curDef) return
      // Встроенный пресет не перезаписываем: при первом изменении создаётся пользовательская копия.
      M.themeEditor = { id: curDef.id, builtInSource: !!curDef.builtIn } as any
      d.themeDraft = { ...curDef, tokens: { ...curDef.tokens } } as any
      if (curDef.builtIn) { (d.themeDraft as any).builtIn = false; (d.themeDraft as any).name = (curDef.name + ' (моя)').slice(0, 64); (d.themeDraft as any).extends = curDef.id }
      d.themeDirty = false
      renderThemeEditor()
    }, 'Редактор цветов выбранной палитры'),
    button('Дублировать как свою…', () => {
      const src = draftThemeResolved(); if (!src) return
      const name = prompt('Имя новой темы:', (src.name + ' — копия').slice(0, 64)); if (name == null) return
      const dup = duplicateTheme(src, name, allThemes()); if (!dup.ok) { toast(dup.error); return }
      d.themeDraft = { ...dup.value, builtIn: false, tokens: { ...src.tokens } } as any
      d.themeDirty = true
      d.appearance = { ...d.appearance, [key]: dup.value.id }
      applyDraftVisual(); renderAppearance()
    }),
    button('Переименовать…', () => {
      if (!curDef) return
      if (curDef.builtIn) { toast('Встроенный пресет переименовать нельзя. Сначала дублируйте его как свою тему.'); return }
      const name = prompt('Новое имя темы:', curDef.name); if (name == null) return
      const n = validateThemeName(name); if (!n) { toast('Имя темы должно быть от 1 до 64 видимых символов'); return }
      if (allThemes().some(t => t.id !== curDef.id && t.name.toLowerCase() === n.toLowerCase())) { toast('Тема с таким именем уже есть'); return }
      d.themeDraft = { ...(curDef as ThemeDef), name: n } as any; d.themeDirty = true
      applyDraftVisual(); renderAppearance()
    }),
    button('Удалить', async () => {
      if (!curDef) return
      if (curDef.builtIn) { toast('Встроенный пресет удалить нельзя'); return }
      if (!confirm(`Удалить тему «${curDef.name}»? Файл темы будет удалён.`)) return
      const r: any = await removeTheme(M.backend, M.store, curDef.id)
      if (!r.ok) { toast('Не удалось удалить тему: ' + r.error); return }
      const fb = BUILT_IN_THEMES.find(t => t.kind === curDef.kind)!.id
      const dd = M.draft!
      if (dd.appearance.lightTheme === curDef.id) dd.appearance.lightTheme = fb
      if (dd.appearance.darkTheme === curDef.id) dd.appearance.darkTheme = fb
      if (dd.themeDraft && dd.themeDraft.id === curDef.id) { dd.themeDraft = null; dd.themeDirty = false }
      if (M.committed.appearance.lightTheme === curDef.id || M.committed.appearance.darkTheme === curDef.id) {
        M.committed = { ...M.committed, appearance: { ...M.committed.appearance, lightTheme: M.committed.appearance.lightTheme === curDef.id ? fb : M.committed.appearance.lightTheme, darkTheme: M.committed.appearance.darkTheme === curDef.id ? fb : M.committed.appearance.darkTheme } }
        await commitAndPersist(M.backend, M.store, M.committed).catch(() => {})
      }
      applyDraftVisual(); renderAppearance()
    })
  )
  root.append(tools)
  root.append(h('div', 'stRow', ''))

  const io = h('div', 'stRow')
  io.append(button('Экспорт темы…', doExportTheme, 'Сохранить выбранную палитру в файл .leaftheme.json (только цвета и имя)'), button('Импорт темы…', doImportTheme, 'Загрузить тему из файла .leaftheme.json'))
  root.append(io)

  const dyn = h('div'); root.append(dyn)
  appearanceDynamic = () => {
    dyn.replaceChildren()
    dyn.append(h('h4', '', 'Образец'))
    dyn.append(buildPreviewSample(draftThemeResolved(), 'app'))
    dyn.append(h('h4', '', 'Проверка контраста'))
    const res = draftThemeResolved(); if (!res) return
    const warns = contrastWarnings(res)
    if (!warns.length) dyn.append(h('div', 'lm-warn ok', 'Все основные пары цветов проходят порог читаемости (WCAG).'))
    for (const w of warns) {
      const box = h('div', 'lm-warn')
      box.append(document.createTextNode(describeWarning(w) + ' '))
      if (w.suggested) {
        const b = button('Исправить контраст: ' + w.suggested, () => applyContrastFix(w.fg, w.suggested!))
        b.title = 'Предлагает цвет того же тона с достаточным контрастом. Применяется только к черновику и только по нажатию.'
        box.append(b)
      }
      dyn.append(box)
    }
  }
  refreshAppearanceDynamic()
  const hint = h('div', 'stHint', M.store.persistent
    ? (M.native ? 'Настройки и темы хранятся в каталоге %APPDATA%\\local.leafmark.editor; документы не изменяются.' : 'Настройки и темы хранятся в локальном хранилище браузера; документы не изменяются.')
    : 'Хранилище недоступно: настройки действуют до закрытия окна.')
  hint.style.marginLeft = '0'; root.append(hint)
}

/** Живой образец палитры: панели, вкладки, редактор, выделение, ссылка, код, цитата, задачи, орфография. */
function buildPreviewSample(res: ResolvedTheme | null, mode: 'app' | 'editor' = 'app') {
  const box = h('div', 'stPreview'); if (!res) return box
  const t = res.tokens
  const tabs = h('div', 'lm-preview-tabs'); tabs.style.background = t['app.surface']; tabs.style.padding = '4px 6px 0'; tabs.style.color = t['app.mutedText']
  const t1 = h('span', 'on', 'Документ.md'); t1.style.color = t['accent.background']; t1.style.borderColor = t['accent.background']; tabs.append(t1, h('span', '', 'Другой.md')); box.append(tabs)
  const tb = h('div', 'lm-preview-toolbar'); tb.style.background = t['app.surface']; tb.style.color = t['app.text']; tb.style.borderBottom = '1px solid ' + t['app.border']
  const bt = h('span', 'btn', 'Сохранить'); bt.style.background = t['accent.background']; bt.style.color = t['accent.text']; tb.append(bt, h('span', '', 'Открыть')); box.append(tb)

  const ed = h('div', 'lm-preview-box'); ed.style.background = t['editor.background']; ed.style.color = t['editor.text']; box.append(ed)
  const smp = h('div', 'lm-preview-sample'); smp.style.fontSize = '13px'
  const hd = h('h4', '', 'Заголовок раздела'); hd.style.color = t['editor.heading']; smp.append(hd)
  const p = h('p'); p.append(document.createTextNode('Обычный текст и '))
  const b = h('strong', '', 'жирное слово'); b.style.color = t['editor.bold']; p.append(b, document.createTextNode(', '))
  const it = h('em', '', 'курсив'); it.style.color = t['editor.italic']; p.append(it, document.createTextNode(' и '))
  const lk = h('a', '', 'ссылка'); lk.style.color = t['editor.link']; lk.href = '#'; lk.onclick = (e: any) => e.preventDefault(); p.append(lk, document.createTextNode('. '))
  const cd = h('code', '', 'inline-код'); cd.style.background = t['editor.codeBlock']; cd.style.color = t['editor.codeText']; p.append(cd); smp.append(p)
  const sp = h('p')
  const selSpan = h('span', '', 'Выделенный текст'); selSpan.style.background = t['selection.background']; selSpan.style.color = t['selection.text']; sp.append(selSpan); smp.append(sp)
  const q = h('blockquote', '', 'Цитата в тексте'); q.style.color = t['editor.quote']; q.style.borderLeft = '3px solid ' + t['accent.background']; smp.append(q)
  const pre = h('pre', '', 'Блок кода'); pre.style.background = t['editor.codeBlock']; pre.style.color = t['editor.codeText']; smp.append(pre)

  const task = (label: string, checked: boolean) => {
    const li = h('div'); li.style.cssText = 'display:flex;align-items:center;gap:6px;padding:1px 0'
    const bx = h('span'); bx.style.cssText = `width:11px;height:11px;border-radius:2px;border:1.5px solid ${t['checkbox.border']};display:inline-block;flex:none` + (checked ? `;background:${t['checkbox.checked']}` : '')
    const tx = h('span', '', label); if (checked) { tx.style.color = t['editor.taskDone']; tx.style.textDecoration = 'line-through' }
    li.append(bx, tx); return li
  }
  smp.append(task('Выполненная задача', true), task('Открытая задача', false))
  const errP = h('p')
  const bad = h('span', '', 'Превет'); bad.style.textDecoration = 'underline wavy ' + t['spell.error']; bad.style.textDecorationSkipInk = 'none'; errP.append(bad, document.createTextNode(' — ошибка орфографии')); smp.append(errP)
  ed.append(smp)

  const st = h('div', 'lm-preview-status'); st.style.background = t['status.background']; st.style.color = t['app.mutedText']
  const ok = h('span', '', 'Сохранено'); ok.style.color = t['status.success']
  const wr = h('span', '', 'Предупреждение'); wr.style.color = t['status.warning']
  const er = h('span', '', 'Ошибка'); er.style.color = t['status.error']
  st.append(ok, wr, er); box.append(st)

  // Предпросмотр режима «Чтение» (preview.*)
  if (mode === 'app') {
    const rd = h('div', 'lm-preview-box'); rd.style.background = t['preview.background']; rd.style.color = t['preview.text']; rd.style.borderTop = '1px solid ' + t['app.border']
    const rp = h('div', '', 'Чтение: '); const rl = h('a', '', 'ссылка'); rl.style.color = t['preview.link']; rl.href = '#'; rl.onclick = (e: any) => e.preventDefault(); rp.append(rl, document.createTextNode(', '))
    const rc = h('code', '', 'код'); rc.style.color = t['preview.code']; rc.style.background = t['editor.codeBlock']; rp.append(rc)
    const rq = h('span', '', ' · цитата'); rq.style.color = t['preview.quote']; rp.append(rq)
    rd.append(rp); box.append(rd)
  }
  return box
}

function applyContrastFix(token: string, suggested: string) {
  const d = M.draft; if (!d) return
  const kind = effectiveKind(d.appearance); const id = kind === 'dark' ? d.appearance.darkTheme : d.appearance.lightTheme
  const def = themeDef(id); if (!def) return
  if (def.builtIn) { toast('Встроенный пресет не изменяется. Дублируйте его как свою тему и исправьте цвет в ней.'); return }
  const td = d.themeDraft && d.themeDraft.id === id ? d.themeDraft : { ...def, tokens: { ...def.tokens } }
  d.themeDraft = { ...td, tokens: { ...td.tokens, [token]: normalizeHex(suggested) || suggested } } as any
  d.themeDirty = true; applyDraftVisual(); renderAppearance()
  toast('Цвет изменён в черновике. Нажмите «Применить», чтобы сохранить.')
}

/* --- Редактор цветов пользовательской темы --- */
const PREVIEW_PAIRS: Record<string, string> = { 'preview.background': 'editor.background', 'preview.text': 'editor.text', 'preview.link': 'editor.link', 'preview.code': 'editor.codeText', 'preview.quote': 'editor.quote', 'preview.tableBorder': 'editor.indentGuide', 'preview.heading': 'editor.heading', 'preview.taskDone': 'editor.taskDone' }

// Palette metadata stays local and is never added to exported themes.
function readColors(key:string):string[] {
  try {
    const values = JSON.parse(localStorage.getItem('leafmark.colors.'+key) || '[]')
    return values.map(normalizeHex).filter(Boolean).slice(0,8)
  } catch { return [] }
}
function writeColors(key:string,values:string[]) {
  try { localStorage.setItem('leafmark.colors.'+key,JSON.stringify(values)) } catch { /* session only */ }
}

function renderThemeEditor() {
  const host = el('sec-appearance'); host.replaceChildren()
  const d = M.draft; const td = d?.themeDraft as any; if (!d || !td) { M.themeEditor = null; renderAppearance(); return }
  host.append(h('h3', '', 'Цвета темы'))
  const top = h('div', 'stRow')
  const nameInput = document.createElement('input'); nameInput.type = 'text'; nameInput.value = td.name; nameInput.maxLength = 64; nameInput.setAttribute('aria-label', 'Имя темы'); nameInput.style.cssText = 'background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:5px 8px;min-width:220px'
  nameInput.oninput = () => { td.name = nameInput.value; d.themeDirty = true }
  top.append(h('label', '', 'Имя темы:'), nameInput)
  if (M.themeEditor?.builtInSource) top.append(h('span', '', 'Копия встроенного пресета — сохранится как ваша тема.'))
  const linkedDefault = td.previewLink !== 'none'
  top.append(checkbox(linkedDefault, v => {
    td.previewLink = v ? 'editor' : 'none'
    if (v) { for (const pv of Object.keys(PREVIEW_PAIRS)) delete td.tokens[pv] }
    d.themeDirty = true; applyDraftVisual(); renderThemeEditor()
  }, 'Цвета чтения брать из редактора'))
  host.append(top)

  const cols = h('div', 'stCols lm-color-editor'); host.append(cols)
  const left = h('div'); cols.append(left)
  const right = h('div'); cols.append(right)
  const base = (td.extends && BUILT_IN_THEMES.find(t => t.id === td.extends)) || BUILT_IN_THEMES.find(t => t.kind === td.kind)!

  const pvHost = h('div'); right.append(pvHost)
  const cHost = h('div', 'lm-contrast-box'); right.append(cHost)
  const refreshSide = () => {
    const res = resolveTheme(td as ThemeDef)
    pvHost.replaceChildren(buildPreviewSample(res, 'editor'))
    cHost.replaceChildren()
    const wl = contrastWarnings(res)
    if (!wl.length) cHost.append(h('div', 'lm-warn ok', 'Контраст в норме.'))
    for (const w of wl) {
      const b = h('div', 'lm-warn'); b.append(document.createTextNode(describeWarning(w) + ' '))
      if (w.suggested) b.append(button('Исправить: ' + w.suggested, () => { td.tokens = { ...td.tokens, [w.fg]: w.suggested! }; d.themeDirty = true; applyDraftVisual(); renderThemeEditor() }))
      cHost.append(b)
    }
  }

  const palette = h('div','lm-palette')
  // Keep the text field focused until the click has applied the chosen color.
  palette.onmousedown = e => { if ((e.target as Element).closest('button')) e.preventDefault() }
  left.append(palette)
  let recent = readColors('recent'), pinned = readColors('pinned')
  let selected: HTMLInputElement, selectedKey: string
  const renderPalette = () => {
    palette.replaceChildren()
    const hex = normalizeHex(selected.value)
    const value = hex?.length===9 && !ALPHA_TOKENS.has(selectedKey) ? null : hex
    const pinnedNow = value && pinned.includes(value)
    const star = button(pinnedNow ? '★' : '☆', () => {
      if (!value) return
      pinned = pinnedNow ? pinned.filter(c => c !== value) : [value,...pinned].slice(0,8)
      writeColors('pinned',pinned)
      renderPalette()
    }, pinnedNow ? 'Убрать из избранного' : 'Закрепить выбранный цвет')
    star.setAttribute('aria-label',star.title)
    star.disabled = !value
    palette.append(star)
    const chips = [...new Set([...pinned,...recent])].slice(0,8)
    if (!chips.length) palette.append(h('span','','Недавние и избранные цвета'))
    for (const color of chips) {
      const chip = button('', () => {
        selected.value = color
        selected.dispatchEvent(new Event('input'))
        selected.dispatchEvent(new Event('change'))
      }, (pinned.includes(color) ? 'Избранное · ' : '') + color + ' → ' + TOKEN_LABELS[selectedKey], 'lm-swatch-button')
      chip.style.backgroundColor = color
      chip.setAttribute('aria-label',chip.title)
      chip.disabled = color.length===9 && !ALPHA_TOKENS.has(selectedKey)
      palette.append(chip)
    }
  }
  for (const g of TOKEN_GROUPS) {
    left.append(h('h4', '', g.title))
    for (const tk of g.tokens) {
      const isOv = Object.prototype.hasOwnProperty.call(td.tokens, tk)
      const val = isOv ? td.tokens[tk] : base.tokens[tk]
      const r = h('div', 'lm-token-row' + (isOv ? ' overridden' : '')); r.title = isOv ? 'Изменён относительно пресета' : 'Значение пресета'
      const name = TOKEN_LABELS[tk]
      const label = h('label', '', name)
      const pick = document.createElement('input'); pick.type = 'color'; pick.value = (normalizeHex(val) || '#000000').slice(0, 7)
      label.htmlFor = pick.id = 'color-' + tk
      const txt = document.createElement('input'); txt.type = 'text'; txt.value = val; txt.spellcheck = false; txt.setAttribute('aria-label', 'HEX-код цвета «' + name + '»')
      const reset = button('↺', () => { delete td.tokens[tk]; d.themeDirty = true; applyDraftVisual(); renderThemeEditor() }, 'Сбросить цвет «' + name + '»'); reset.disabled = !isOv
      const setVal = (n: string) => {
        td.tokens = { ...td.tokens, [tk]: n }; d.themeDirty = true
        r.classList.add('overridden'); r.title = 'Изменён относительно пресета'; reset.disabled = false
        applyDraftVisual(); refreshSide()
        if (selected === txt) renderPalette()
      }
      pick.oninput = () => { const n = normalizeHex(pick.value); if (n) { txt.value = n; txt.style.borderColor = ''; setVal(n) } }
      txt.oninput = () => {
        const n = normalizeHex(txt.value)
        if (!n || (n.length === 9 && !ALPHA_TOKENS.has(tk))) { txt.style.borderColor = 'var(--lm-status-error)'; txt.title = 'Формат: #RRGGBB' + (ALPHA_TOKENS.has(tk) ? ' или #RRGGBBAA' : ''); renderPalette(); return }
        txt.style.borderColor = ''; txt.title = ''; pick.value = n.slice(0, 7); setVal(n)
      }
      txt.onblur = () => {
        const color = normalizeHex(txt.value)
        if (!color || (color.length===9 && !ALPHA_TOKENS.has(tk))) {
          txt.value = td.tokens[tk] ?? base.tokens[tk]
          txt.style.borderColor = ''; txt.title = ''
          renderPalette()
        }
      }
      const selectColor = () => {
        selected?.closest('.lm-token-row')?.classList.remove('lm-selected')
        selected = txt; selectedKey = tk
        r.classList.add('lm-selected')
        renderPalette()
      }
      pick.onfocus = txt.onfocus = selectColor
      pick.onchange = txt.onchange = () => {
        const color = normalizeHex(txt.value)
        if (!color || (color.length===9 && !ALPHA_TOKENS.has(tk))) return
        recent = [color,...recent.filter(c => c!==color)].slice(0,8)
        writeColors('recent',recent)
        selectColor()
      }
      r.append(label, pick, txt, reset); left.append(r)
      if (!selected) selectColor()
    }
  }
  refreshSide()
  host.append(h('div', 'stHint', 'Изменения цветов попадают в черновик и сразу видны в документе. К приложению они применятся после «Применить»/«ОК», а «Отмена» вернёт прежнюю тему. Текст документа не меняется.'))
  const back = button('← Назад к списку тем', () => { M.themeEditor = null; applyDraftVisual(); renderAppearance() })
  back.style.cssText = 'margin-top:8px'; host.append(back)
  renderTarget()
}

/* --- Экспорт / импорт темы --- */
function doExportTheme() {
  const d = M.draft; if (!d) return
  const res = draftThemeResolved(); if (!res) return
  const def = (d.themeDraft && d.themeDraft.id === res.id) ? d.themeDraft : themeDef(res.id)
  if (!def) return
  if (def.builtIn) { toast('Экспортируется выбранная палитра как есть: ' + def.name); }
  const text = serializeTheme({ ...def, tokens: { ...resolveTheme(def).tokens } } as ThemeDef)
  const blob = new Blob([text], { type: 'application/json' }); const url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = (def.id || 'theme') + '.leaftheme.json'; document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
  toast('Тема экспортирована в файл .leaftheme.json (только цвета и имя, без путей и словарей)')
}
let importInput: HTMLInputElement | null = null
function doImportTheme() {
  if (!importInput) {
    importInput = document.createElement('input'); importInput.type = 'file'; importInput.accept = '.json,.leaftheme.json,application/json'; importInput.style.display = 'none'; document.body.append(importInput)
    importInput.onchange = async () => {
      const f = importInput!.files?.[0]; importInput!.value = ''; if (!f || !M.draft) return
      if (f.size > 64 * 1024) { toast('Файл темы больше 64 КиБ — отклонён'); return }
      let text = ''; try { text = await f.text() } catch { toast('Не удалось прочитать файл темы'); return }
      const v = validateThemeFile(text); if (!v.ok) { toast('Тема отклонена: ' + v.error); return }
      const def = v.value
      if (BUILT_IN_THEMES.some(t => t.id === def.id)) { toast('Импортируемая тема совпадает по идентификатору со встроенным пресетом — отклонена'); return }
      const byId = M.store.themes.find((t: ThemeDef) => t.id === def.id)
      const byName = allThemes().find(t => t.name.toLowerCase() === def.name.toLowerCase())
      let target: ThemeDef = def
      const clash = byId || (byName && !(byName as ThemeDef).builtIn ? byName : null)
      if (clash) {
        const replace = confirm(`Тема «${(clash as ThemeDef).name}» уже есть. Заменить её? «Отмена» — сохранить импортируемую под новым именем.`)
        if (replace) target = { ...def, id: (clash as ThemeDef).id, name: (clash as ThemeDef).name }
        else {
          const name = prompt('Новое имя темы:', (def.name + ' (импорт)').slice(0, 64)); if (name == null) return
          const n = validateThemeName(name); if (!n) { toast('Имя темы должно быть от 1 до 64 видимых символов'); return }
          if (allThemes().some(t => t.name.toLowerCase() === n.toLowerCase())) { toast('Тема с таким именем уже есть'); return }
          let id = slugify(n), i = 2; while (allThemes().some(t => t.id === id)) id = slugify(n) + '-' + i++
          target = { ...def, id, name: n }
        }
      } else if (byName) { toast('Имя совпадает со встроенным пресетом — примените другое имя через импорт с переименованием'); return }
      const existing = M.store.themes.find((t: ThemeDef) => t.id === target.id)
      const r: any = await storeTheme(M.backend, M.store, target, existing ? ((existing as any).revision ?? null) : null)
      if (!r.ok) { toast('Не удалось импортировать тему: ' + r.error); return }
      const dd = M.draft!
      dd.appearance = { ...dd.appearance, [target.kind === 'dark' ? 'darkTheme' : 'lightTheme']: target.id }
      if (dd.themeDraft && dd.themeDraft.id === target.id) { dd.themeDraft = null; dd.themeDirty = false }
      applyDraftVisual(); renderAppearance(); toast(`Тема «${target.name}» импортирована и выбрана в черновике. Нажмите «Применить».`)
    }
  }
  importInput.click()
}
function renderThemeEditorIfOpen() { if (M.themeEditor) renderThemeEditor() }

/* ---------- Поля и абзацы ---------- */
function renderLayout() {
  const root = el('sec-layout'); root.replaceChildren(); const d = M.draft; if (!d) return
  root.append(h('h3', '', 'Поля и абзацы'))
  const unit = d.layout.unit as Unit
  const who = M.draftTabRef ? tabTitle(M.draftTabRef) : 'документа'

  const scopeSel = sel([['global', 'Для всех документов'], ['doc', `Только для «${who}»`]], d.layoutScope, v => {
    const nv = v as 'global' | 'doc'
    d.layoutScope = nv
    if (nv === 'global') {
      // Переход на глобальную область: показываем действующую глобальную раскладку как основу черновика.
      d.layout = structuredClone(baseLayout())
    }
    applyDraftVisual(); renderLayout()
  })
  root.append(row('Область:', scopeSel, d.layoutScope === 'doc'
    ? `Переопределение хранится вне документа (layout-overrides.json) и действует только на «${who}»; остальные поля наследуются от общих.`
    : 'Применяется ко всем документам, у которых нет своего переопределения.'))

  const presetId = d.layout.profileId || 'custom'
  const presetSel = sel(LAYOUT_PRESETS.map(p => [p.id, p.title] as [string, string]), presetId, v => {
    if (v === 'custom') return
    const c = presetLayout(v); if (!c) return
    d.layout = { ...c, unit: d.layout.unit }
    applyDraftVisual(); renderLayout()
  })
  root.append(row('Профиль:', presetSel, 'Пресет заполняет поля ниже; их можно менять дальше — профиль станет «Свой».'))

  const unitSel = sel((Object.keys(UNIT_LABELS) as Unit[]).map(u => [u, UNIT_LABELS[u]] as [string, string]), unit, v => {
    d.layout = { ...d.layout, unit: v as Unit }
    renderLayout()
  })
  root.append(row('Единицы:', unitSel, 'Значения хранятся в миллиметрах; переключение единиц меняет только отображение и не сдвигает текст.'))

  const modeSel = sel([['flow', 'Поток'], ['page', 'Страница']], d.layout.mode, v => {
    d.layout = { ...d.layout, mode: v as any, profileId: 'custom' }
    applyDraftVisual(); renderLayout()
  })
  root.append(row('Режим:', modeSel, 'Поток — непрерывная колонка с настраиваемыми полями. Страница — листы формата A4/A5/Letter: в чтении текст раскладывается по листам, в редакторе остаётся непрерывным.'))

  const cols = h('div', 'stCols'); root.append(cols)
  const left = h('div'); cols.append(left)
  const right = h('div'); cols.append(right)

  /** Числовое поле в текущих единицах; хранит миллиметры через set(mm). */
  const numRow = (label: string, valMm: number, minMm: number, maxMm: number, set: (mm: number) => void, stepPx = 0.1) => {
    const r = h('div', 'stRow'); r.append(h('label', '', `${label}, ${UNIT_LABELS[unit]}`))
    const range = document.createElement('input'); range.type = 'range'; range.min = String(fromMm(minMm, unit)); range.max = String(fromMm(maxMm, unit)); range.step = String(stepPx); range.value = String(fromMm(valMm, unit)); range.style.flex = '1'; range.setAttribute('aria-label', label + ', ползунок')
    const inp = document.createElement('input'); inp.type = 'text'; inp.inputMode = 'decimal'; inp.value = formatQuantity(fromMm(valMm, unit)); inp.style.width = '84px'; inp.setAttribute('aria-label', label)
    const apply = (n: number | null, mirror: 'range' | 'input') => {
      if (n == null || n < 0) { inp.style.borderColor = 'var(--lm-status-error)'; return }
      const mm = toMm(n, unit)
      if (mm < minMm - 1e-6 || mm > maxMm + 1e-6) { inp.style.borderColor = 'var(--lm-status-error)'; inp.title = `Допустимо от ${formatQuantity(fromMm(minMm, unit))} до ${formatQuantity(fromMm(maxMm, unit))} ${UNIT_LABELS[unit]}`; return }
      inp.style.borderColor = ''; inp.title = ''
      set(Math.round(mm * 1000) / 1000)
      if (mirror === 'range') inp.value = formatQuantity(n)
      else range.value = String(n)
      applyDraftVisual()
    }
    range.oninput = () => apply(parseNumber(range.value), 'range')
    inp.oninput = () => apply(parseNumber(inp.value), 'input')
    r.append(range, inp); return r
  }
  const alignSel = (value: string, onChange: (v: string) => void) => sel([['left', 'Слева'], ['center', 'По центру'], ['right', 'Справа']], value, onChange)

  if (d.layout.mode === 'flow') {
    const fl = d.layout.flow as any
    left.append(h('h4', '', 'Поля и ширина в режиме «Поток»'))
    left.append(numRow('Слева', fl.leftMm, 0, 100, mm => { fl.leftMm = mm }, 0.5))
    left.append(numRow('Справа', fl.rightMm, 0, 100, mm => { fl.rightMm = mm }, 0.5))
    left.append(numRow('Сверху', fl.topMm, 0, 100, mm => { fl.topMm = mm }, 0.5))
    left.append(numRow('Снизу', fl.bottomMm, 0, 100, mm => { fl.bottomMm = mm }, 0.5))

    const wRow = h('div', 'stRow'); wRow.append(h('label', '', `Ширина текста, ${UNIT_LABELS[unit]}`))
    const wInp = document.createElement('input'); wInp.type = 'text'; wInp.inputMode = 'decimal'; wInp.style.width = '100px'; wInp.setAttribute('aria-label', 'Ширина текста')
    const wFill = fl.maxWidthMm === 'fill'
    wInp.disabled = wFill
    wInp.value = wFill ? 'заполнить' : formatQuantity(fromMm(fl.maxWidthMm, unit))
    wInp.oninput = () => {
      if (wFill) return
      const n = parseNumber(wInp.value); if (n == null) { wInp.style.borderColor = 'var(--lm-status-error)'; return }
      const mm = toMm(n, unit); if (mm < 40 || mm > 1000) { wInp.style.borderColor = 'var(--lm-status-error)'; wInp.title = 'Ширина от 40 до 1000 мм'; return }
      wInp.style.borderColor = ''; wInp.title = ''; fl.maxWidthMm = Math.round(mm * 1000) / 1000; applyDraftVisual()
    }
    const wMode = sel([['limit', 'Ограничить'], ['fill', 'Заполнить']], wFill ? 'fill' : 'limit', v => {
      if (v === 'fill') fl.maxWidthMm = 'fill'
      else { fl.maxWidthMm = Math.min(1000, Math.max(40, mmToPx(1) ? 180 : 180)) }
      applyDraftVisual(); renderLayout()
    })
    wRow.append(wInp, wMode); left.append(wRow)
    left.append(row('Расположение области текста:', alignSel(fl.align, v => { fl.align = v; applyDraftVisual() }), 'Где стоит вся колонка текста в свободном месте панели. «По центру» может оставлять дополнительные поля.'))
  } else {
    const pg = d.layout.page as any
    left.append(h('h4', '', 'Страница'))
    const ps = sel([...Object.entries(PAGE_PRESETS).map(([k, v]) => [k, v.title] as [string, string]), ['custom', 'Свой размер']], pg.preset, v => {
      if (v === 'custom') pg.preset = 'custom'
      else {
        const p = PAGE_PRESETS[v]; pg.preset = v
        pg.widthMm = pg.landscape ? p.heightMm : p.widthMm
        pg.heightMm = pg.landscape ? p.widthMm : p.heightMm
      }
      applyDraftVisual(); renderLayout()
    })
    left.append(row('Формат:', ps))
    left.append(numRow('Ширина страницы', pg.widthMm, 50, 1000, mm => { pg.widthMm = mm; pg.preset = 'custom' }, 0.5))
    left.append(numRow('Высота страницы', pg.heightMm, 50, 1000, mm => { pg.heightMm = mm; pg.preset = 'custom' }, 0.5))
    const ori = sel([['portrait', 'Книжная'], ['landscape', 'Альбомная']], pg.landscape ? 'landscape' : 'portrait', v => {
      const land = v === 'landscape'
      if (!!pg.landscape !== land) { const w = pg.widthMm; pg.widthMm = pg.heightMm; pg.heightMm = w }
      pg.landscape = land; applyDraftVisual(); renderLayout()
    })
    left.append(row('Ориентация:', ori))
    left.append(numRow('Левое поле', pg.leftMm, 0, 100, mm => { pg.leftMm = mm }, 0.5))
    left.append(numRow('Правое поле', pg.rightMm, 0, 100, mm => { pg.rightMm = mm }, 0.5))
    left.append(numRow('Верхнее поле', pg.topMm, 0, 100, mm => { pg.topMm = mm }, 0.5))
    left.append(numRow('Нижнее поле', pg.bottomMm, 0, 100, mm => { pg.bottomMm = mm }, 0.5))
    left.append(row('Масштаб страницы:', sel([['width', 'По ширине окна'], ['actual', 'Только масштаб (100% и zoom)']], pg.fit, v => { pg.fit = v; applyDraftVisual() }), 'Режим «Страница» — визуальная раскладка. Печать и экспорт в PDF не поддерживаются.'))
    left.append(row('Расположение листа:', alignSel(pg.align, v => { pg.align = v; applyDraftVisual() })))
  }

  left.append(h('h4', '', 'Абзацы и строки'))
  const ty = d.layout.typography as any
  type NumOpts = { label: string; value: number; min: number; max: number; step: number; unit?: string; set: (v: number) => void }
  const numSlider = (o: NumOpts) => {
    const r = h('div', 'stRow'); r.append(h('label', '', o.label + (o.unit ? ', ' + o.unit : '')))
    const range = document.createElement('input'); range.type = 'range'; range.min = String(o.min); range.max = String(o.max); range.step = String(o.step); range.value = String(o.value); range.style.flex = '1'; range.setAttribute('aria-label', o.label + ', ползунок')
    const inp = document.createElement('input'); inp.type = 'text'; inp.inputMode = 'decimal'; inp.value = formatQuantity(o.value, 3); inp.style.width = '80px'; inp.setAttribute('aria-label', o.label)
    const apply = (n: number | null, mirror: 'range' | 'input') => {
      if (n == null || n < o.min - 1e-9 || n > o.max + 1e-9) { inp.style.borderColor = 'var(--lm-status-error)'; inp.title = `Допустимо от ${o.min} до ${o.max}`; return }
      inp.style.borderColor = ''; inp.title = ''
      const val = Math.round(n * 1000) / 1000
      o.set(val)
      if (mirror === 'range') inp.value = formatQuantity(val, 3); else range.value = String(val)
      applyDraftVisual()
    }
    range.oninput = () => apply(parseNumber(range.value), 'range')
    inp.oninput = () => apply(parseNumber(inp.value), 'input')
    r.append(range, inp); return r
  }
  left.append(numSlider({ label: 'Межстрочный интервал', value: ty.lineHeight, min: 1, max: 3, step: 0.05, set: v => { ty.lineHeight = v } }))
  left.append(numSlider({ label: 'Интервал до абзаца', value: ty.paragraphBeforePt, min: 0, max: 72, step: 1, unit: 'пт', set: v => { ty.paragraphBeforePt = v } }))
  left.append(numSlider({ label: 'Интервал после абзаца', value: ty.paragraphAfterPt, min: 0, max: 72, step: 1, unit: 'пт', set: v => { ty.paragraphAfterPt = v } }))
  left.append(numSlider({ label: 'Первая строка', value: fromMm(ty.firstLineIndentMm, unit), min: 0, max: fromMm(50, unit), step: 0.1, unit: UNIT_LABELS[unit], set: v => { ty.firstLineIndentMm = Math.round(toMm(v, unit) * 1000) / 1000 } }))
  left.append(numSlider({ label: 'Шаг вложенности списков', value: fromMm(ty.listIndentMm, unit), min: 0, max: fromMm(30, unit), step: 0.5, unit: UNIT_LABELS[unit], set: v => { ty.listIndentMm = Math.round(toMm(v, unit) * 1000) / 1000 } }))
  left.append(row('Выравнивание абзаца:', sel([['left', 'По левому краю'], ['justify', 'По ширине'], ['center', 'По центру'], ['right', 'По правому краю']], ty.paragraphAlign, v => { ty.paragraphAlign = v; applyDraftVisual() }), 'Выравнивание текста в абзацах (в чтении и визуальном редакторе); в режиме «Исходник» текст всегда слева направо.'))

  const chks = h('div', 'stRow')
  chks.append(
    checkbox(d.layout.showRulers, v => { d.layout = { ...d.layout, showRulers: v }; applyDraftVisual() }, 'Линейки'),
    checkbox(d.layout.showMarginGuides, v => { d.layout = { ...d.layout, showMarginGuides: v }; applyDraftVisual() }, 'Границы полей'),
    checkbox(d.layout.showOriginMarker, v => { d.layout = { ...d.layout, showOriginMarker: v }; applyDraftVisual() }, 'Начало текста'))
  left.append(chks)

  right.append(h('h4', '', 'Образец'))
  right.append(buildLayoutSample())
  right.append(h('h4', '', 'Начало текста и геометрия'))
  const pv = h('div'); pv.id = 'lm-layout-preview'; right.append(pv)
  const note = h('div', 'lm-layout-note', 'Изменения сразу видны в документе как предпросмотр и не меняют текст файла. «Отмена» вернёт прежнюю раскладку.'); right.append(note)
  updateLayoutPreview()
}

function buildLayoutSample() {
  const box = h('div', 'lm-layout-sample'); box.style.background = 'var(--lm-preview-background)'; box.style.color = 'var(--lm-preview-text)'; box.style.fontSize = '13px'
  box.innerHTML =
    '<div style="font-weight:600;font-size:1.2em">Заголовок раздела</div>' +
    '<p style="margin:2px 0;text-indent:var(--lm-firstline,0)">Первый абзац текста, чтобы видеть поля, ширину и интервалы между строками и абзацами.</p>' +
    '<ul style="margin:2px 0;padding-left:var(--lm-indent-step,18px)"><li>Пункт списка</li></ul>' +
    '<blockquote style="margin:2px 0;border-left:3px solid var(--accent);padding-left:8px">Цитата</blockquote>' +
    '<pre style="margin:2px 0;padding:4px;background:var(--lm-editor-codeBlock)">код</pre>'
  return box
}

/** Мини-схема: где начинается текст относительно краёв панели. */
function updateLayoutPreview() {
  const host = document.getElementById('lm-layout-preview'); const d = M.draft; if (!host || !d) return
  const ref = M.draftTabRef
  const paneW = (ref && M.panes.includes(ref) ? M.panes[M.panes.indexOf(ref)] : M.panes[0])?.clientWidth || Math.max(360, Math.round((window.innerWidth || 1000) * 0.4))
  host.replaceChildren()
  const v = validateLayout(d.layout)
  const box = h('div', 'lm-layout-sample'); box.style.background = 'var(--lm-layout-canvas)'
  const W = Math.max(260, Math.min(560, Math.round(paneW))), k = W / Math.max(1, paneW), H = 230
  const canvas = h('div', 'lm-layout-canvas'); canvas.style.width = W + 'px'; canvas.style.height = H + 'px'; canvas.style.margin = '0 auto'; canvas.style.position = 'relative'; canvas.style.background = 'var(--lm-layout-paper)'
  box.append(canvas)
  if (v.ok) {
    const c = v.value; const z = M.zoom / 100
    if (c.mode === 'flow') {
      const L = mmToPx(c.flow.leftMm) * z * k, R = mmToPx(c.flow.rightMm) * z * k, T = mmToPx(c.flow.topMm) * z * k
      const maxW = c.flow.maxWidthMm === 'fill' ? (W - L - R) : mmToPx(c.flow.maxWidthMm as number) * z * k
      const g = computeFlowPreview(W, L, R, T, maxW, c.flow.align)
      const inset = h('div', 'lm-layout-inset'); inset.style.cssText = `position:absolute;left:${Math.min(W, L)}px;top:${Math.min(H, T)}px;width:${Math.max(0, g.width)}px;height:${Math.max(0, H - T - 6)}px;border:1px dashed var(--lm-layout-guide)`; canvas.append(inset)
      const tx = h('div'); tx.style.cssText = `position:absolute;left:${g.x0}px;top:${g.y0}px;width:${g.width}px;overflow:hidden;font-size:11px;line-height:1.35`
      tx.append(h('div', '', 'Первый абзац…'))
      const cont = h('div', '', 'продолжение той же строки'); cont.style.paddingLeft = (mmToPx(c.typography.firstLineIndentMm) * z * k) + 'px'; tx.append(cont); canvas.append(tx)
      const or = h('div', 'lm-layout-origin'); or.style.left = g.x0 + 'px'; or.style.top = Math.min(H - 6, Math.max(0, g.y0)) + 'px'; canvas.append(or)
      const note = h('div', 'lm-layout-note', `Начало текста: ${Math.round(g.x0)} px от левого края панели, ${Math.round(T)} px сверху · ширина текста ${Math.round(g.width)} px · поля ${Math.round(g.effLeft)} / ${Math.round(g.effRight)} px` + (g.narrow ? ` · панель узкая: поля временно уменьшены до ${Math.round(g.marginFactor * 100)}%` : ''))
      host.append(box, note)
    } else {
      const m = computePage(c, W, M.zoom)
      const p = h('div', 'lm-page'); p.style.cssText = `position:relative;margin:0 auto;width:${Math.round(m.shownW)}px;height:${Math.min(H, Math.round(m.shownH))}px;background:var(--lm-layout-paper);border:1px solid var(--line)`
      const inner = h('div'); inner.style.cssText = `position:absolute;left:${Math.round(m.insetL * m.scale)}px;top:${Math.round(m.insetT * m.scale)}px;width:${Math.max(0, Math.round(m.contentW * m.scale))}px;height:${Math.max(0, Math.round(m.contentH * m.scale))}px;border:1px dashed var(--lm-layout-guide)`; p.append(inner)
      const tx = h('div'); tx.style.cssText = `position:absolute;left:${Math.round(m.insetL * m.scale)}px;top:${Math.round(m.insetT * m.scale)}px;width:${Math.round(m.contentW * m.scale)}px;font-size:11px`; tx.append(h('div', '', 'Первый абзац…')); p.append(tx)
      const or = h('div', 'lm-layout-origin'); or.style.left = Math.round(m.insetL * m.scale) + 'px'; or.style.top = Math.round(m.insetT * m.scale) + 'px'; p.append(or)
      canvas.append(p)
      const note = h('div', 'lm-layout-note', `Лист ${Math.round(m.pageW)}×${Math.round(m.pageH)} px, масштаб ${Math.round(m.scale * 100)}% · поля ${Math.round(m.insetL)} / ${Math.round(m.insetR)} / ${Math.round(m.insetT)} / ${Math.round(m.insetB)} px · область текста ${Math.round(m.contentW)}×${Math.round(m.contentH)} px (при 100%)`)
      host.append(box, note)
    }
  } else {
    host.append(box)
  }
  if (!v.ok) { const w = h('div', 'lm-warn'); w.style.borderColor = 'var(--lm-status-error)'; w.style.color = 'var(--lm-status-error)'; w.textContent = v.errors[0].message; host.append(w) }
}
function computeFlowPreview(W: number, L: number, R: number, T: number, maxW: number, align: string) {
  const minText = Math.min(W, 160)
  const k = L + R === 0 ? 1 : Math.min(1, Math.max(0, W - minText) / (L + R))
  const effLeft = L * k, effRight = R * k
  const usable = Math.max(0, W - effLeft - effRight)
  const width = Math.min(usable, Math.max(minText, maxW))
  const slack = Math.max(0, usable - width)
  const alpha = align === 'left' ? 0 : align === 'center' ? 0.5 : 1
  return { width, x0: effLeft + alpha * slack, y0: T, effLeft, effRight, marginFactor: k, narrow: k < 1 && L + R > 0 }
}

/* ---------- Орфография ---------- */
let dictFilter = ''
function renderSpelling() {
  const root = el('sec-spelling'); root.replaceChildren(); const d = M.draft; if (!d) return
  root.append(h('h3', '', 'Орфография'))
  const sc = d.spell
  root.append(row('Проверять при вводе:', checkbox(sc.enabled, v => { sc.enabled = v; renderSpelling() }), 'Проверка выполняется локально, без сети. Подсказки только предлагаются — текст сам не меняется.'))

  const docLang = M.draftTabRef ? langModeFor(M.draftTabRef) : sc.language
  const currentLang = d.spellScope === 'doc' ? d.spellLangOv : (sc.language || 'auto')
  const langSel = sel([['auto', 'Авто (по алфавиту)'], ['ru-RU', 'Русский'], ['en-US', 'Английский'], ['off', 'Выкл.']], currentLang, v => {
    if (d.spellScope === 'doc') d.spellLangOv = v
    else { d.spellLangOv = v; sc.language = v as any }
    renderSpelling()
  })
  root.append(row('Язык:', langSel, '«Авто» определяет язык каждого слова по алфавиту (кириллица или латиница).'))
  root.append(row('Область языка:', sel([['global', 'Для всех документов'], ['doc', `Только для «${M.draftTabRef ? tabTitle(M.draftTabRef) : 'документа'}»`]], d.spellScope, v => {
    d.spellScope = v as 'global' | 'doc'
    if (v === 'doc') d.spellLangOv = docLang && docLang !== sc.language ? docLang : d.spellLangOv
    renderSpelling()
  }), d.spellScope === 'doc' ? `Язык этого документа («${M.draftTabRef ? tabTitle(M.draftTabRef) : ''}») хранится вне файла и не делится с другими вкладками.` : 'Язык по умолчанию для всех документов.'))

  const langs = sc.enabledLanguages as string[]
  const langsBox = h('div', 'stRow')
  langsBox.append(
    checkbox(langs.includes('ru-RU'), v => { const nl = v ? [...new Set([...langs, 'ru-RU'])] : langs.filter(x => x !== 'ru-RU'); sc.enabledLanguages = (nl.length ? nl : ['en-US']) as any; renderSpelling() }, 'Русский'),
    checkbox(langs.includes('en-US'), v => { const nl = v ? [...new Set([...langs, 'en-US'])] : langs.filter(x => x !== 'en-US'); sc.enabledLanguages = (nl.length ? nl : ['ru-RU']) as any; renderSpelling() }, 'Английский'))
  root.append(row('Словари для «Авто»:', langsBox, 'Хотя бы один язык должен оставаться включённым.'))

  root.append(row('Проверять в режиме чтения:', checkbox(sc.showInReadMode, v => { sc.showInReadMode = v; renderSpelling() }, 'Показывать ошибки в предпросмотре'), 'В режиме чтения текст не редактируется: исправление — через «Редактировать».'))
  root.append(row('Учитывать ё:', checkbox(sc.yoAware, v => { sc.yoAware = v; renderSpelling() }, 'Принимать «е» как «ё» и наоборот'), 'Если словарь знает «ёлка», написание «елка» тоже считается верным, и наоборот.'))

  // Доступность словарей
  const st = M.spell
  const sRow = h('div', 'stRow')
  for (const [lang, label] of [['ru-RU', 'Русский'], ['en-US', 'Английский']] as [string, string][]) {
    const state = st ? (st.loading ? 'loading' : (st.client?.status?.[lang] || 'idle')) : 'idle'
    const pill = h('span', 'lm-status-pill ' + (state === 'ready' ? 'ok' : state === 'error' ? 'bad' : ''),
      `${label}: ${state === 'ready' ? 'локально · загружен' : state === 'error' ? 'не загружен' : state === 'loading' ? 'загрузка…' : 'не загружен'}`)
    sRow.append(pill)
  }
  if (st && (st.error || st.loaded === false && !st.loading)) {
    sRow.append(button('Повторить загрузку', () => { retryLoad(); setTimeout(() => { if (M.draft) renderSpelling() }, 60) }))
  }
  root.append(row('Словари:', sRow, 'Русский — LibreOffice ru_RU (BSD-3-Clause), английский — SCOWL en_US (MIT AND BSD); движок nspell (MIT). Словари встроены в приложение, сеть не используется.'))
  if (st && st.error) root.append(h('div', 'lm-warn', st.error + (st.loaded ? '' : ' — проверка недоступна, редактирование и сохранение работают.')))

  // Личный словарь
  root.append(h('h4', '', 'Личный словарь'))
  const pm = h('div', 'stRow')
  const addInp = document.createElement('input'); addInp.type = 'text'; addInp.placeholder = 'Добавить слово'; addInp.setAttribute('aria-label', 'Новое слово в личный словарь'); addInp.style.cssText = 'background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:5px 8px;width:200px'
  const doAdd = () => {
    const w = addInp.value.trim(); if (!w) return
    const r = addDictWord(M.store.personal, w)
    if (r.error) { toast(r.error); return }
    if (!r.added) { toast('Слово уже в личном словаре'); addInp.value = ''; return }
    M.store.personal = r.words; addInp.value = ''; M.__personalDirty = true; M.spell?.client?.clearSuggestions?.(); renderSpelling()
  }
  addInp.onkeydown = (e: any) => { if (e.key === 'Enter') { e.preventDefault(); doAdd() } }
  pm.append(addInp, button('Добавить', doAdd))

  const fileIn = document.createElement('input'); fileIn.type = 'file'; fileIn.accept = '.txt,.lst,text/plain'; fileIn.style.display = 'none'; document.body.append(fileIn)
  fileIn.onchange = async () => {
    const f = fileIn.files?.[0]; fileIn.value = ''; if (!f) return
    if (f.size > 2 * 1024 * 1024) { toast('Файл словаря больше 2 МиБ — отклонён'); return }
    let t = ''; try { t = await f.text() } catch { toast('Файл словаря не читается как UTF-8'); return }
    const rep = parseImport(t, M.store.personal)
    if (!rep.ok) { toast(rep.fatal || 'Импорт отклонён'); return }
    if (!confirm(`Импорт: будет добавлено ${rep.added}, дубликатов ${rep.duplicates}, отклонено ${rep.rejected}. Продолжить?`)) return
    M.store.personal = rep.words; M.__personalDirty = true; renderSpelling()
  }
  pm.append(button('Импорт…', () => fileIn.click(), 'Загрузить список слов из текстового файла (UTF-8, по слову на строку)'))
  pm.append(button('Экспорт…', () => {
    const blob = new Blob([serializeWordList(M.store.personal)], { type: 'text/plain;charset=utf-8' }); const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = 'leafmark-personal-words.txt'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000)
  }, 'Сохранить личный словарь в текстовый файл'))
  pm.append(button('Очистить…', () => {
    if (!M.store.personal.length) return
    if (!confirm('Очистить личный словарь? Слова будут удалены после нажатия «Сохранить словарь».')) return
    M.store.personal = []; M.__personalDirty = true; renderSpelling()
  }, '', 'danger'))
  root.append(pm)

  const dirtyNote = h('div', 'stHint', `Слов в словаре: ${M.store.personal.length} из 50000. Личный словарь сохраняется отдельно от настроек и только по кнопке «Сохранить словарь».`); dirtyNote.style.marginLeft = '0'; root.append(dirtyNote)
  if (M.__personalDirty) {
    const saveB = button('Сохранить словарь', async () => {
      const r: any = await savePersonal(M.backend, M.store, M.store.personal)
      if (!r.ok) { toast('Личный словарь не сохранён: ' + r.error); return }
      M.__personalDirty = false; toast('Личный словарь сохранён. Документы не изменены.'); refreshSpellAll(); renderSpelling()
    })
    saveB.style.cssText = 'margin-top:6px;background:var(--btn);color:var(--lm-accent-text)'; saveB.id = 'lm-dict-save'; root.append(saveB)
  }

  const list = h('div', 'lm-dict-list'); list.setAttribute('aria-label', 'Слова личного словаря'); list.style.marginTop = '8px'
  const shown = (M.store.personal as string[]).filter((w: string) => !dictFilter || w.toLowerCase().includes(dictFilter.toLowerCase()))
  for (const w of shown.slice(0, 300)) {
    const chip = h('span'); chip.append(document.createTextNode(w))
    chip.append(button('×', () => { M.store.personal = removeDictWord(M.store.personal, w); M.__personalDirty = true; M.spell?.client?.clearSuggestions?.(); renderSpelling() }, 'Удалить «' + w + '»'))
    list.append(chip)
  }
  if (!shown.length) { const e = h('span', '', M.store.personal.length ? 'Ничего не найдено' : 'Словарь пуст'); e.style.cssText = 'color:var(--mut);font-size:12px'; list.append(e) }
  else if (shown.length > 300) { const e = h('span', '', `…и ещё ${shown.length - 300} (уточните поиск)`); e.style.cssText = 'color:var(--mut);font-size:12px'; list.append(e) }
  root.append(list)
  const flt = document.createElement('input'); flt.type = 'text'; flt.placeholder = 'Поиск по словарю'; flt.value = dictFilter; flt.setAttribute('aria-label', 'Поиск по личному словарю'); flt.style.cssText = 'background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:4px 8px;margin-top:6px;width:220px'
  flt.oninput = () => { dictFilter = flt.value; const pos = flt.selectionStart; renderSpelling(); const nf = document.querySelector('#sec-spelling input[aria-label="Поиск по личному словарю"]') as HTMLInputElement; if (nf) { nf.focus(); nf.setSelectionRange(pos, pos) } }
  root.append(flt)
  root.append(h('div', 'stHint', 'Не проверяются: код (``` и `…`), HTML-комментарии (включая выполненные задачи <!-- … done -->), ссылки и их адреса, почта, пути, идентификаторы (snake_case, camelCase), числа и короткие аббревиатуры. Орфография не изменяет документ без вашего действия.'))
}

/* Импорт словаря доступен из модуля spell-dict; импортируем функции здесь. */
import { parseWordList as parseImport, exportWordList as serializeWordList } from './spell-dict'

// Экспорт для editor.ts (обработчики ссылаются на функции этого модуля).
export { commitAndPersist, SCHEMA_OK }
const SCHEMA_OK = true
