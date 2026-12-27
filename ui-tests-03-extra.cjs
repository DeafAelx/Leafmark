// Дополнительные UI-тесты 0.3.0: импорт/экспорт темы (включая вредоносные файлы),
// линейки и направляющие, переопределение на документ, отключение орфографии, «Пропустить один раз/все».
const { chromium } = require('playwright'), path = require('path'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os')
const url = require('url').pathToFileURL(path.resolve(__dirname, 'Leafmark.html')).href
let pass = 0; const ok = (n) => { pass++; console.log('PASS', n) }
async function openPage(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1240, height: 800 }, acceptDownloads: true })
  const p = await ctx.newPage(); p.setDefaultTimeout(8000)
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => d.accept())
  await p.addInitScript(() => {
    try { if (!sessionStorage.getItem('leaf-inited')) { sessionStorage.setItem('leaf-inited', '1'); localStorage.clear() } } catch (e) { }
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async s => { window.buf = s } }, configurable: true })
  })
  await p.goto(url); await p.locator('.cm-content').first().waitFor(); await p.waitForTimeout(250)
  return { p, errors, ctx }
}
async function spellWait(p, n, timeout = 12000) { const t0 = Date.now(); while (Date.now() - t0 < timeout) { if (await p.locator('.cm-content .cm-spell-error').count() === n) return n; await p.waitForTimeout(250) } return p.locator('.cm-content .cm-spell-error').count() }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-theme-'))
;(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  try {
    /* ---------- Импорт тем: валидная, вредоносная, неизвестный токен, будущая версия ---------- */
    {
      const { p, errors, ctx } = await openPage(browser)
      await p.locator('#settingsBtn').click(); await p.locator('#settings').waitFor({ state: 'visible' })
      const setImport = async (name, content) => {
        const f = path.join(tmp, name); fs.writeFileSync(f, content, 'utf8')
        const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.locator('#sec-appearance button', { hasText: 'Импорт темы' }).click()])
        await fc.setFiles(f); await p.waitForTimeout(350)
      }
      const good = { schemaVersion: 1, id: 'night-import', name: 'Night Import', kind: 'dark', extends: 'leafmark-blue-dark', tokens: { 'app.background': '#0b1220', 'editor.text': '#e3ebfa', 'spell.error': '#ff7a90' } }
      await setImport('good.leaftheme.json', JSON.stringify(good))
      const themes = await p.evaluate(() => JSON.parse(localStorage.getItem('leafmark.v1.theme-index') || '[]'))
      assert.ok(themes.includes('night-import'), 'валидная тема не импортирована: ' + JSON.stringify(themes))
      assert.equal(await p.evaluate(() => window.__lm.M.draft.appearance.darkTheme), 'night-import')
      ok('theme import: валидный .leaftheme.json применяется к черновику')
      // Вредоносная: CSS/JS в значении токена
      await setImport('evil.leaftheme.json', JSON.stringify({ schemaVersion: 1, id: 'evil', name: 'Evil', kind: 'dark', tokens: { 'app.background': 'url(javascript:alert(1))' } }))
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('leafmark.v1.theme-index') || '[]').includes('evil')), false, 'вредоносная тема принята')
      assert.match(await p.locator('#toast').innerText(), /отклонена/)
      // Неизвестный токен
      await setImport('unknown.leaftheme.json', JSON.stringify({ schemaVersion: 1, id: 'unk', name: 'Unk', kind: 'dark', tokens: { 'css.inject': '#FFFFFF' } }))
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('leafmark.v1.theme-index') || '[]').includes('unk')), false)
      // Будущая версия
      await setImport('future.leaftheme.json', JSON.stringify({ schemaVersion: 99, id: 'fut', name: 'Future', kind: 'dark', tokens: {} }))
      assert.match(await p.locator('#toast').innerText(), /новее/)
      // Слишком большой файл (>64 КиБ)
      await setImport('big.leaftheme.json', JSON.stringify({ schemaVersion: 1, id: 'big', name: 'Big', kind: 'dark', tokens: {}, pad: 'x'.repeat(70 * 1024) }))
      assert.match(await p.locator('#toast').innerText(), /64 КиБ/)
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('leafmark.v1.theme-index') || '[]').includes('big')), false)
      // предыдущая валидная тема осталась нетронутой
      assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('leafmark.v1.theme-index') || '[]').includes('night-import')), true)
      ok('theme import: вредоносная, неизвестный токен, будущая версия и >64 КиБ отклонены; прежняя тема цела')
      // Экспорт: скачивается .leaftheme.json без путей и словарей
      const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('#sec-appearance button', { hasText: 'Экспорт темы' }).click()])
      const dlPath = path.join(tmp, 'exported.leaftheme.json'); await dl.saveAs(dlPath)
      const exported = JSON.parse(fs.readFileSync(dlPath, 'utf8'))
      for (const k of Object.keys(exported)) assert.ok(['extends', 'id', 'kind', 'name', 'schemaVersion', 'tokens', 'previewLink'].includes(k), 'лишний ключ в экспорте: ' + k)
      for (const k of ['id', 'kind', 'name', 'schemaVersion', 'tokens']) assert.ok(k in exported, 'нет ключа ' + k)
      assert.ok(String(dl.suggestedFilename()).endsWith('.leaftheme.json'))
      assert.ok(!/words|files|path|C:\\\\|Users/i.test(JSON.stringify(exported)))
      ok('theme export: переносимый файл с цветами и именем, без путей/словарей')
      assert.deepEqual(errors, []); await ctx.close()
    }

    /* ---------- Отключение орфографии, пропуск, смена языка документа ---------- */
    {
      const { p, errors, ctx } = await openPage(browser)
      await p.locator('.cm-content').first().click(); await p.keyboard.insertText('Превет и Превет, wurd.\n')
      assert.equal(await spellWait(p, 3), 3)
      // Пропустить один раз (первое «Превет»): остаётся 2 ошибки
      await p.keyboard.press('Control+Home'); await p.waitForTimeout(80); await p.keyboard.press('F7'); await p.waitForTimeout(200)
      await p.keyboard.press('Shift+F10'); await p.waitForTimeout(800)
      await p.locator('.lm-menu button', { hasText: 'Пропустить один раз' }).click(); await p.waitForTimeout(900)
      assert.equal(await spellWait(p, 2), 2, 'после пропуска одного вхождения должно остаться 2')
      // Пропустить все в документе для оставшегося «Превет» → остаётся только wurd
      await p.keyboard.press('Control+Home'); await p.waitForTimeout(80); await p.keyboard.press('F7'); await p.waitForTimeout(200)
      await p.keyboard.press('Shift+F10'); await p.waitForTimeout(800)
      await p.locator('.lm-menu button', { hasText: 'Пропустить все в документе' }).click(); await p.waitForTimeout(900)
      assert.equal(await spellWait(p, 1), 1, 'после «пропустить все» должен остаться только wurd')
      // Игнор не изменяет документ
      await p.keyboard.press('Control+Shift+c')
      assert.equal(await p.evaluate(() => window.buf), 'Превет и Превет, wurd.\r\n')
      ok('spell: «Пропустить один раз» и «Пропустить все в документе» не меняют текст')
      // Отключаем проверку кнопкой в панели: пометки исчезают
      await p.locator('#spellBtn').click(); await p.waitForTimeout(700)
      assert.equal(await p.locator('.cm-content .cm-spell-error').count(), 0)
      assert.match(await p.locator('#spellStatus').innerText(), /выключено/i)
      await p.locator('#spellBtn').click(); await p.waitForTimeout(900)
      assert.ok(await p.locator('.cm-content .cm-spell-error').count() >= 1, 'после включения пометки не вернулись')
      ok('spell: кнопка «Аа» выключает и включает проверку, пометки снимаются и возвращаются')
      assert.deepEqual(errors, []); await ctx.close()
    }

    /* ---------- Переопределение на документ + линейки и направляющие ---------- */
    {
      // Подменяем файловые диалоги браузерного адаптера, чтобы открыть документ с путём в нативном смысле.
      const { p, errors, ctx } = await openPage(browser)
      await p.locator('.cm-content').first().click(); await p.keyboard.insertText('Текст\n')
      await p.locator('#settingsBtn').click(); await p.locator('#settings').waitFor({ state: 'visible' })
      await p.locator('#tab-layout').click(); await p.waitForTimeout(80)
      // Включаем линейки, границы и начало текста
      for (const t of ['Линейки', 'Границы полей', 'Начало текста']) await p.locator('#sec-layout label', { hasText: t }).locator('input').check()
      await p.waitForTimeout(150)
      assert.equal(await p.locator('.pane .lm-ruler-h').isVisible(), true, 'горизонтальная линейка не показана')
      assert.equal(await p.locator('.pane .lm-ruler-v').isVisible(), true, 'вертикальная линейка не показана')
      assert.ok(await p.locator('.pane .lm-guides .lm-guide').count() >= 2, 'нет границ полей')
      assert.ok(await p.locator('.pane .lm-guides .lm-guide-origin').count() >= 1, 'нет маркера начала текста')
      assert.ok(await p.locator('.pane .lm-ruler-h i').count() >= 2, 'нет делений линейки')
      ok('guides: линейки, границы полей и маркер начала текста видны')
      // Переопределение только для документа
      const scope = p.locator('#sec-layout select').first()
      await scope.selectOption('doc'); await p.waitForTimeout(120)
      await p.locator('#sec-layout input[aria-label="Слева"]').fill('55'); await p.waitForTimeout(120)
      await p.locator('#stOk').click(); await p.waitForTimeout(300)
      const ov = await p.evaluate(() => JSON.parse(localStorage.getItem('leafmark.v1.layout-overrides.json') || '{}'))
      const keys = Object.keys(ov.overrides || {})
      assert.equal(keys.length, 1, 'ожидалось одно переопределение: ' + JSON.stringify(keys))
      assert.ok(keys[0].startsWith('session:') || keys[0].includes('/'), 'ключ переопределения: ' + keys[0])
      const left = await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.cm-content')).paddingLeft))
      assert.ok(left > 60, 'левое поле из переопределения не применилось: ' + left)
      // Глобальные настройки не изменились
      const g = await p.evaluate(() => JSON.parse(localStorage.getItem('leafmark.v1.settings.json') || '{}'))
      assert.equal(g.layout?.config?.flow?.leftMm ?? 12, 12, 'глобальная раскладка не должна была измениться')
      ok('override: раскладка «только для документа» хранится в layout-overrides.json и не меняет общие настройки')
      assert.deepEqual(errors, []); await ctx.close()
    }
    console.log(`UI 0.3.0 EXTRA PASS: ${pass}`)
  } finally { await browser.close(); try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { } }
})().catch(e => { console.error(e); process.exitCode = 1 })
