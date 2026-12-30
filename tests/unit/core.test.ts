import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeHex, contrast, fixContrast, composite, formatRatio } from '../../contrast'
import { BUILT_IN_THEMES, ALL_TOKENS, TOKEN_LABELS, validateTheme, validateThemeFile, resolveTheme, contrastWarnings, serializeTheme, duplicateTheme, validateThemeName, slugify, themeCssVars } from '../../theme'
import { computeFlow, computePage, defaultLayout, freshLayout, presetLayout, validateLayout, parseNumber, toMm, fromMm, formatQuantity, mmToPx, applyOverride, rulerStep, validateSettings, defaultSettings, migrateLegacy, LAYOUT_PRESETS } from '../../layout'

test('contrast: reference values from WCAG', () => {
  assert.equal(contrast('#000000', '#FFFFFF').toFixed(0), '21')
  assert.ok(contrast('#FFFFFF', '#FFFFFF') === 1)
  const r777 = contrast('#777777', '#FFFFFF')
  assert.ok(r777 < 4.5 && r777 > 4.47, String(r777))
  const r767 = contrast('#767676', '#FFFFFF')
  assert.ok(r767 >= 4.5, String(r767))
  assert.equal(formatRatio(4.478123), '4.48:1')
})

test('contrast: alpha composited against surface', () => {
  assert.equal(composite('#FF000080', '#FFFFFF').length, 7)
  assert.equal(normalizeHex('#abc'), null)
  assert.equal(normalizeHex(' #aabbcc '), '#AABBCC')
  assert.equal(normalizeHex('red'), null)
  assert.equal(normalizeHex('url(x)'), null)
})

test('fixContrast keeps hue direction and reaches target', () => {
  const c = fixContrast('#777777', '#FFFFFF', 4.5)
  assert.ok(contrast(c, '#FFFFFF') >= 4.5, c)
  const d = fixContrast('#333366', '#101A2C', 4.5)
  assert.ok(contrast(d, '#101A2C') >= 4.5, d)
  // Уже проходящий цвет не меняется.
  assert.equal(fixContrast('#000000', '#FFFFFF', 4.5), '#000000')
})

test('every theme color has a Russian name without changing the stored keys', () => {
  assert.deepEqual(Object.keys(TOKEN_LABELS).sort(), [...ALL_TOKENS].sort())
  for (const name of Object.values(TOKEN_LABELS)) assert.match(name, /^[А-ЯЁ][а-яёА-ЯЁ ]+$/)
})

test('built-in themes are complete and pass validation', () => {
  assert.equal(BUILT_IN_THEMES.length, 6)
  for (const t of BUILT_IN_THEMES) {
    for (const k of ALL_TOKENS) assert.ok(normalizeHex(t.tokens[k]), `${t.id}: ${k}`)
    const v = validateTheme({ schemaVersion: 1, id: t.id, name: t.name, kind: t.kind, tokens: t.tokens })
    assert.ok(v.ok, `${t.id}: ${!v.ok && v.error}`)
  }
})

test('baseline palette matches 0.2.0 mapping (§23.1)', () => {
  const l = resolveTheme(BUILT_IN_THEMES[0]), d = resolveTheme(BUILT_IN_THEMES[1])
  assert.equal(l.tokens['app.background'], '#FFFFFF'); assert.equal(l.tokens['app.surface'], '#F2F6FC')
  assert.equal(l.tokens['app.text'], '#1D2C47'); assert.equal(l.tokens['app.mutedText'], '#62728B')
  assert.equal(l.tokens['app.border'], '#DAE3F1'); assert.equal(l.tokens['app.surfaceAlt'], '#E4EDFF')
  assert.equal(l.tokens['accent.background'], '#255ED7'); assert.equal(l.tokens['selection.background'], '#B7D3FF')
  assert.equal(d.tokens['app.background'], '#101A2C'); assert.equal(d.tokens['app.surface'], '#16243B')
  assert.equal(d.tokens['app.text'], '#E3EBFA'); assert.equal(d.tokens['app.mutedText'], '#9EB1CC')
  assert.equal(d.tokens['app.border'], '#2B3F5D'); assert.equal(d.tokens['app.surfaceAlt'], '#233B61')
  assert.equal(d.tokens['accent.background'], '#336DE2'); assert.equal(d.tokens['selection.background'], '#325785')
})

test('presets: essential pairs meet their contrast minimums', () => {
  for (const t of BUILT_IN_THEMES) {
    const r = resolveTheme(t)
    const w = contrastWarnings(r)
    // Высококонтрастные и нейтральные не должны иметь предупреждений по основному тексту.
    if (t.kind === 'light' || t.kind === 'dark') {
      const main = w.filter(x => x.min >= 4.5 && !x.fg.startsWith('selection') && !x.fg.startsWith('accent'))
      assert.deepEqual(main.map(x => `${t.id}: ${x.fg} ${x.ratio.toFixed(2)}`), [])
    }
  }
})

test('custom theme: extends, preview link, override isolation', () => {
  const v = validateTheme({ schemaVersion: 1, id: 'custom-night-blue', name: 'Night Blue', kind: 'dark', extends: 'leafmark-blue-dark', tokens: { 'app.background': '#0b1220', 'editor.text': '#e3ebfa', 'spell.error': '#ff7a90' } })
  assert.ok(v.ok)
  if (!v.ok) return
  const r = resolveTheme(v.value)
  assert.equal(r.tokens['app.background'], '#0B1220')
  assert.equal(r.tokens['editor.background'], '#101A2C') // не задан — из пресета
  // preview.link связан с editor.link, preview.background — с editor.background, который не менялся
  assert.equal(r.tokens['preview.background'], '#101A2C')
  assert.equal(r.tokens['app.surface'], '#16243B')
  // Явное значение preview не затирается связью
  const v2 = validateTheme({ schemaVersion: 1, id: 'paper', name: 'Paper', kind: 'light', extends: 'leafmark-blue-light', tokens: { 'preview.background': '#FFF8E7' } })
  assert.ok(v2.ok); if (!v2.ok) return
  assert.equal(resolveTheme(v2.value).tokens['preview.background'], '#FFF8E7')
  // Несвязанный предпросмотр
  const v3 = validateTheme({ schemaVersion: 1, id: 'free', name: 'Free', kind: 'light', extends: 'leafmark-blue-light', previewLink: 'none', tokens: { 'editor.background': '#FAFAFA' } })
  assert.ok(v3.ok); if (!v3.ok) return
  const r3 = resolveTheme(v3.value)
  assert.equal(r3.tokens['preview.background'], '#FFFFFF')
  assert.equal(r3.tokens['editor.background'], '#FAFAFA')
})

test('theme validation rejects malicious and invalid content', () => {
  const base = { schemaVersion: 1, id: 'x', name: 'X', kind: 'light', tokens: {} }
  const bad = [
    { ...base, tokens: { 'app.background': 'url(https://evil)' } },
    { ...base, tokens: { 'app.background': '#fff;background:url(x)' } },
    { ...base, tokens: { 'app.background': 'expression(alert(1))' } },
    { ...base, tokens: { 'app.background': '#12345' } },
    { ...base, tokens: { '--custom': '#FFFFFF' } },
    { ...base, tokens: { 'app.text': '#11223344' } }, // прозрачность у текста запрещена
    { ...base, schemaVersion: 2 },
    { ...base, kind: 'blue' },
    { ...base, name: '   ' },
    { ...base, name: 'x'.repeat(65) },
    { ...base, id: '../etc' },
    { ...base, extends: 'missing-theme' },
    { ...base, extends: 'leafmark-blue-dark' }, // вид не совпадает
    { ...base, tokens: [] },
    { ...base, tokens: { 'app.background': 123 } },
  ]
  for (const b of bad) assert.equal(validateTheme(b).ok, false, JSON.stringify(b).slice(0, 120))
  // Прозрачность разрешена только overlay-токенам
  assert.ok(validateTheme({ ...base, tokens: { 'search.match': '#ffc65c66' } }).ok)
})

test('theme file validation: size, JSON, future version', () => {
  assert.equal(validateThemeFile('not json').ok, false)
  assert.equal(validateThemeFile(JSON.stringify({ schemaVersion: 1, id: 'a', name: 'A', kind: 'light', tokens: {} }).replace(/\}$/, ',"pool":"' + 'x'.repeat(70000) + '"}')).ok, false)
  const fut = validateThemeFile(JSON.stringify({ schemaVersion: 9, id: 'a', name: 'A', kind: 'light', tokens: {} }))
  assert.ok(!fut.ok && /новее/.test(fut.error))
})

test('theme names: normalized, unique; slugs are opaque', () => {
  assert.equal(validateThemeName('  Для конспектов  '), 'Для конспектов')
  assert.equal(validateThemeName(''), null)
  assert.equal(validateThemeName('a\u0007b'), null)
  assert.equal(slugify('Для конспектов'), 'theme');
  assert.equal(slugify('Тема 1'), 'theme-1')
  assert.equal(slugify('Night Blue 2'), 'night-blue-2')
  const all = [...BUILT_IN_THEMES]
  const src = resolveTheme(BUILT_IN_THEMES[1])
  const d1 = duplicateTheme(src, 'Для конспектов', all)
  assert.ok(d1.ok); if (!d1.ok) return
  assert.equal(d1.value.extends, 'leafmark-blue-dark')
  assert.deepEqual(d1.value.tokens, {})
  const d2 = duplicateTheme(src, 'для конспектов', [...all, d1.value])
  assert.ok(!d2.ok)
})

test('export contains only schema and colors', () => {
  const v = validateTheme({ schemaVersion: 1, id: 'night', name: 'Night', kind: 'dark', extends: 'leafmark-blue-dark', tokens: { 'app.background': '#010203' } })
  assert.ok(v.ok); if (!v.ok) return
  const s = serializeTheme(v.value)
  const o = JSON.parse(s)
  assert.deepEqual(Object.keys(o).sort(), ['extends', 'id', 'kind', 'name', 'schemaVersion', 'tokens'])
  assert.ok(!/docs|files|words|path/i.test(s))
})

test('css vars mapping', () => {
  const vars = themeCssVars(resolveTheme(BUILT_IN_THEMES[0]))
  assert.equal(vars['--lm-app-background'], '#FFFFFF')
  assert.equal(vars['--lm-selection-background'], '#B7D3FF')
  assert.equal(Object.keys(vars).length, ALL_TOKENS.length)
})

test('units: conversion and parsing', () => {
  assert.equal(toMm(1, 'cm'), 10); assert.equal(toMm(1, 'in'), 25.4); assert.ok(Math.abs(toMm(72, 'pt') - 25.4) < 1e-9)
  assert.ok(Math.abs(mmToPx(25.4) - 96) < 1e-9)
  assert.ok(Math.abs(fromMm(25.4, 'in') - 1) < 1e-12)
  assert.equal(parseNumber('1,25'), 1.25); assert.equal(parseNumber('1.25'), 1.25)
  assert.equal(parseNumber('1,'), 1) // промежуточное значение поля; не принимается как ошибка
  assert.equal(parseNumber('1 000'), null); assert.equal(parseNumber('NaN'), null); assert.equal(parseNumber('1e5'), null); assert.equal(parseNumber(''), null)
  assert.equal(formatQuantity(12.5), '12.5'); assert.equal(formatQuantity(25.4), '25.4'); assert.equal(formatQuantity(1.23456), '1.235')
  // Переключение единиц без правок не копит дрейф
  let mm = 25.4; for (let i = 0; i < 50; i++) mm = toMm(fromMm(mm, 'in'), 'in')
  assert.ok(Math.abs(mm - 25.4) < 1e-9)
})

test('flow geometry: §24.2 reference table', () => {
  const g = computeFlow({ paneClientWidth: 1200, gutter: 0, maxWidthPx: 800, leftPx: 80, rightPx: 40, topPx: 32, bottomPx: 0, align: 'left', firstLineIndentPx: 0 })
  assert.equal(g.width, 800); assert.equal(g.x0, 80); assert.equal(g.y0, 32); assert.equal(g.marginFactor, 1)
  assert.equal(computeFlow({ paneClientWidth: 1200, gutter: 0, maxWidthPx: 800, leftPx: 80, rightPx: 40, topPx: 32, bottomPx: 0, align: 'center', firstLineIndentPx: 0 }).x0, 220)
  const r = computeFlow({ paneClientWidth: 1200, gutter: 0, maxWidthPx: 800, leftPx: 80, rightPx: 40, topPx: 32, bottomPx: 0, align: 'right', firstLineIndentPx: 0 })
  assert.equal(r.x0, 360); assert.equal(r.x0 + r.width, 1160)
  const fl = computeFlow({ paneClientWidth: 1200, gutter: 0, maxWidthPx: 800, leftPx: 80, rightPx: 40, topPx: 32, bottomPx: 0, align: 'left', firstLineIndentPx: 12.5 * 96 / 25.4 })
  assert.ok(Math.abs(fl.firstLineX - 127.244) < 0.01, String(fl.firstLineX)); assert.equal(fl.x0, 80)
  const narrow = computeFlow({ paneClientWidth: 240, gutter: 0, maxWidthPx: 800, leftPx: 90, rightPx: 70, topPx: 0, bottomPx: 0, align: 'left', firstLineIndentPx: 0 })
  assert.equal(narrow.marginFactor, 0.5); assert.equal(narrow.effLeft, 45); assert.equal(narrow.effRight, 35); assert.equal(narrow.width, 160); assert.ok(narrow.narrow)
  const tiny = computeFlow({ paneClientWidth: 140, gutter: 0, maxWidthPx: 800, leftPx: 80, rightPx: 80, topPx: 0, bottomPx: 0, align: 'left', firstLineIndentPx: 0 })
  assert.equal(tiny.marginFactor, 0); assert.equal(tiny.width, 140)
  // Возврат к широкой панели восстанавливает исходные поля (сохранённые значения не менялись)
  const back = computeFlow({ paneClientWidth: 1200, gutter: 0, maxWidthPx: 800, leftPx: 90, rightPx: 70, topPx: 0, bottomPx: 0, align: 'left', firstLineIndentPx: 0 })
  assert.equal(back.marginFactor, 1); assert.equal(back.x0, 90)
  const fill = computeFlow({ paneClientWidth: 1000, gutter: 20, maxWidthPx: 'fill', leftPx: 50, rightPx: 50, topPx: 0, bottomPx: 0, align: 'center', firstLineIndentPx: 0 })
  assert.equal(fill.width, 880); assert.equal(fill.slack, 0); assert.equal(fill.x0, 70)
})

test('page geometry: A4 100% and half scale, fit width', () => {
  const cfg = presetLayout('word-a4')!
  const m = computePage(cfg, 4000, 100)
  assert.ok(Math.abs(m.pageW - 793.7) < 0.01); assert.ok(Math.abs(m.pageH - 1122.52) < 0.01)
  assert.ok(Math.abs(m.insetL - 96) < 0.01); assert.ok(Math.abs(m.contentW - 601.7) < 0.01); assert.ok(Math.abs(m.contentH - 930.52) < 0.01)
  assert.equal(m.scale, 1)
  const half = computePage(cfg, 4000, 50)
  assert.equal(half.scale, 0.5); assert.ok(Math.abs(half.shownW - m.pageW / 2) < 0.01); assert.ok(Math.abs(half.insetL * half.scale - 48) < 0.01)
  // fit width в узкой панели: доступно 424 px, поля холста 2*24 → 376/793.7 ≈ 0.4737
  const fit = computePage(cfg, 424, 100)
  assert.ok(Math.abs(fit.scale - 376 / m.pageW) < 0.001, String(fit.scale))
  assert.ok(fit.shownW <= 424 - 2 * fit.canvasPad + 0.01)
  assert.equal(computePage(cfg, 4000, 100).scale, 1) // по ширине не увеличивает сверх 100%
})

test('layout presets and validation', () => {
  for (const p of LAYOUT_PRESETS) if (p.id !== 'custom') { const c = presetLayout(p.id)!; const v = validateLayout(c); assert.ok(v.ok, p.id + ' ' + JSON.stringify(!v.ok && v.errors)) }
  assert.equal(defaultLayout().profileId, 'legacy-02'); assert.equal(freshLayout().profileId, 'comfortable')
  const w = presetLayout('word-a4')!
  assert.equal(w.mode, 'page'); assert.equal(w.page.widthMm, 210); assert.equal(w.page.heightMm, 297); assert.equal(w.page.leftMm, 25.4); assert.equal(w.typography.firstLineIndentMm, 12.5)
  const bad = validateLayout({ ...w, flow: { ...w.flow, leftMm: -1 }, typography: { ...w.typography, lineHeight: 0.5 } })
  assert.ok(!bad.ok && bad.errors.length === 2)
  const noRoom = validateLayout({ ...w, page: { ...w.page, leftMm: 100, rightMm: 100 } })
  assert.ok(!noRoom.ok && /Поля не оставляют места для текста/.test(noRoom.errors[0].message))
  assert.equal(validateLayout({ ...w, page: { ...w.page, widthMm: NaN } }).ok, false)
  assert.equal(validateLayout({ ...w, page: { ...w.page, widthMm: Infinity } }).ok, false)
  assert.equal(validateLayout({ ...w, unit: 'furlong' }).ok, false)
  // NaN в любом поле
  assert.equal(validateLayout(JSON.parse(JSON.stringify(w).replace('"lineHeight":1.5', '"lineHeight":null'))).ok, false)
})

test('per-document override inherits unset fields', () => {
  const base = presetLayout('comfortable')!
  const r = applyOverride(base, { flow: { leftMm: 30 }, showRulers: true })
  assert.equal(r.flow.leftMm, 30); assert.equal(r.flow.rightMm, base.flow.rightMm); assert.equal(r.showRulers, true); assert.equal(r.mode, 'flow')
  assert.equal(base.flow.leftMm, 12)
})

test('ruler steps stay legible across zoom', () => {
  for (const z of [0.5, 1, 1.5, 2.5]) for (const u of ['mm', 'cm', 'in', 'px', 'pt'] as const) {
    const { major } = rulerStep(u, z)
    const px = major * (u === 'px' ? 1 : u === 'pt' ? 96 / 72 : u === 'cm' ? 10 : u === 'in' ? 25.4 : 1) * 96 / 25.4 * z
    assert.ok(px >= 56, `${u} ${z} ${px}`)
  }
})

test('settings validation and defaults', () => {
  const d = defaultSettings()
  assert.ok(validateSettings(d).ok)
  const bad = validateSettings({ schemaVersion: 1, appearance: { mode: 'neon', lightTheme: '', darkTheme: 'leafmark-blue-dark' }, editor: { autosaveDelayMs: 5, zoomPercent: 900 }, spellcheck: { enabled: 'yes', language: 'de', enabledLanguages: ['ru-RU', 'xx'], showInReadMode: 1 } })
  assert.equal(bad.value.appearance.mode, 'system'); assert.equal(bad.value.appearance.lightTheme, 'leafmark-blue-light')
  assert.equal(bad.value.editor.autosaveDelayMs, 1000); assert.equal(bad.value.editor.zoomPercent, 250)
  assert.equal(bad.value.spellcheck.enabled, true); assert.equal(bad.value.spellcheck.language, 'auto'); assert.deepEqual(bad.value.spellcheck.enabledLanguages, ['ru-RU'])
  const future = validateSettings({ schemaVersion: 7 })
  assert.equal(future.ok, false)
  const withLayout = validateSettings({ ...d, layout: { defaultProfile: 'comfortable', config: presetLayout('word-a4') } })
  assert.equal(withLayout.value.layout.config?.page.widthMm, 210)
})

test('legacy 0.2.0 migration runs once and keeps zoom', () => {
  const m1 = migrateLegacy(defaultSettings(), { theme: 'dark', zoom: '120' })
  assert.ok(m1.changed); assert.equal(m1.settings.editor.zoomPercent, 120); assert.ok(m1.settings.migration?.from020)
  const m2 = migrateLegacy(m1.settings, { theme: 'light', zoom: '150' })
  assert.equal(m2.changed, false); assert.equal(m2.settings.editor.zoomPercent, 120)
  const bad = migrateLegacy(defaultSettings(), { zoom: 'abc' })
  assert.equal(bad.settings.editor.zoomPercent, 100)
})

test('validateTheme immutable: input not mutated', () => {
  const raw = { schemaVersion: 1, id: 'a', name: 'A', kind: 'light', tokens: { 'app.background': '#fff000' } }
  const copy = JSON.stringify(raw)
  const v = validateTheme(raw); assert.ok(v.ok)
  assert.equal(JSON.stringify(raw), copy)
})
