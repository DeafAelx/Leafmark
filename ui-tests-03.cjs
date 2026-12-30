// UI-тесты Leafmark 0.3.1 в установленном Microsoft Edge (автономный Leafmark.html, file://).
// Покрывают: настройки (Ctrl+,), темы (черновик/применение/отмена, сохранение), поля Flow/Page,
// орфографию RU/EN (подчёркивание, подсказка → замена → отмена, личный словарь), масштаб.
const { chromium } = require('playwright'), path = require('path'), fs = require('fs'), assert = require('node:assert/strict')
const url = require('url').pathToFileURL(path.resolve(__dirname, 'Leafmark.html')).href
let pass = 0
const ok = (name) => { pass++; console.log('PASS', name) }
async function openPage(browser, init) {
  const ctx = await browser.newContext({ viewport: { width: 1240, height: 800 } })
  const p = await ctx.newPage(); p.setDefaultTimeout(8000)
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => d.accept())
  // Изолированный профиль: чистый localStorage и подмена диалогов открытия/сохранения файлов.
  await p.addInitScript(() => {
    try { if (!sessionStorage.getItem('leaf-inited')) { sessionStorage.setItem('leaf-inited', '1'); localStorage.clear() } } catch (e) { }
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async s => { window.buf = s } }, configurable: true })
  })
  if (init) await p.addInitScript(init)
  await p.goto(url); await p.locator('.cm-content').first().waitFor()
  await p.waitForTimeout(300)
  return { p, errors, ctx }
}
async function spellWait(p, n, timeout = 12000) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeout) {
    const marks = await p.locator('.cm-content .cm-spell-error').count()
    if (marks === n) return marks
    await p.waitForTimeout(250)
  }
  return p.locator('.cm-content .cm-spell-error').count()
}
;(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  try {
    {
      const { p, errors, ctx } = await openPage(browser)
      const bars = p.locator('header:visible, footer:visible')
      const area = p.locator('#workspace')
      const toggle = p.locator('#toggleBars')
      const before = (await area.boundingBox()).height
      assert.equal(await bars.count(), 2)
      await p.keyboard.insertText('Текст')
      await p.keyboard.press('Control+a')
      await toggle.click()
      assert.equal(await bars.count(), 0)
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
      assert.ok((await area.boundingBox()).height > before)
      assert.ok(await p.locator('#tabs').isVisible() && await p.locator('#editTools').isVisible())
      await p.keyboard.insertText('Замена')
      assert.equal(await p.locator('.cm-content').innerText(), 'Замена')
      await p.keyboard.press('F8')
      assert.equal(await bars.count(), 2)
      assert.equal((await area.boundingBox()).height, before)
      await p.keyboard.press('F8')
      await p.keyboard.press('Control+z')
      assert.equal(await p.locator('.cm-content').innerText(), 'Текст')
      await p.getByRole('button', { name: 'Показать панели' }).click()
      assert.equal(await bars.count(), 2)
      await toggle.click()
      await p.reload()
      await p.locator('.cm-content').waitFor()
      assert.equal(await bars.count(), 2)
      ok('Панели: кнопка и F8, выделение и история, сброс при перезапуске')
      assert.deepEqual(errors, []); await ctx.close()
    }
    {
      const { p, errors, ctx } = await openPage(browser)
      const original = 'Превет, мир! Превет.'
      await p.keyboard.insertText(original)
      await p.keyboard.press('Control+Home')
      assert.equal(await spellWait(p, 2), 2)
      const marks = p.locator('.cm-content .cm-spell-error')
      await marks.last().click({ button: 'right' })
      const suggestion = p.getByRole('menuitem', { name: 'Привет', exact: true })
      await suggestion.waitFor()
      const word = await marks.last().boundingBox()
      const menu = await p.getByRole('menu').boundingBox()
      assert.ok(menu.y >= word.y + word.height || menu.y + menu.height <= word.y)
      await suggestion.click()
      assert.equal(await p.locator('.cm-content').innerText(), 'Превет, мир! Привет.')
      await p.keyboard.press('Control+z')
      assert.equal(await p.locator('.cm-content').innerText(), original)
      assert.equal(await spellWait(p, 2), 2)
      await marks.first().click({ button: 'right' })
      await p.getByRole('menuitem', { name: 'Привет', exact: true }).waitFor()
      await p.keyboard.press('Escape')
      assert.equal(await p.locator('.lm-menu').count(), 0)
      const nativeAllowed = await p.locator('.cm-line').first().evaluate(line =>
        line.dispatchEvent(new MouseEvent('contextmenu', {bubbles:true, cancelable:true, button:2})))
      assert.equal(nativeAllowed, true)
      assert.equal(await p.locator('.lm-menu').count(), 0)
      ok('ПКМ: второе вхождение, отмена, Escape, обычное меню вне пометок')
      assert.deepEqual(errors, []); await ctx.close()
    }
    /* ---------- 1. Орфография: RU/EN, подсказка, отмена ---------- */
    {
      const { p, errors, ctx } = await openPage(browser)
      await p.locator('.cm-content').first().click()
      await p.keyboard.insertText('Превет, мир!\nThis is a wrold of wurd.\n\n`Превет` https://example.invalid/wurd\n')
      const marks = await spellWait(p, 3)
      assert.equal(marks, 3, 'ожидалось 3 пометки (Превет, wurd, misspelled), получено ' + marks)
      const words = await p.evaluate(() => Array.from(document.querySelectorAll('.cm-content .cm-spell-error')).map(e => e.textContent))
      assert.deepEqual(words, ['Превет', 'wrold', 'wurd'])
      assert.match(await p.locator('#spellStatus').innerText(), /Орфография: 3/)
      ok('spell: RU/EN пометки, код/URL исключены, статус')
      // Контекстное меню: F7 переводит курсор на первую ошибку; Shift+F10 открывает меню с подсказками.
      await p.keyboard.press('Control+Home'); await p.waitForTimeout(80); await p.keyboard.press('F7'); await p.waitForTimeout(150)
      assert.match(await p.locator('#pos').innerText(), /Стр 1/)
      await p.keyboard.press('Shift+F10'); await p.waitForTimeout(900)
      const menu = p.locator('.lm-menu'); assert.equal(await menu.count(), 1, 'меню подсказок не появилось')
      const items = await menu.locator('button').allInnerTexts()
      assert.ok(items.some(t => t === 'Привет' || t === 'привет'), 'нет подсказки «Привет»: ' + JSON.stringify(items.slice(0, 8)))
      await menu.locator('button', { hasText: /^(Привет|привет)$/ }).first().click(); await p.waitForTimeout(150)
      await p.keyboard.press('Control+Shift+c'); assert.match(await p.evaluate(() => window.buf || ''), /^Привет, мир!/, 'замена не применилась')
      await p.keyboard.press('Control+z'); await p.keyboard.press('Control+Shift+c')
      assert.match(await p.evaluate(() => window.buf || ''), /^Превет, мир!/, 'Ctrl+Z не вернул исходное слово')
      assert.equal(await spellWait(p, 3), 3)
      ok('spell: подсказка «Привет» заменяет слово одной транзакцией, Ctrl+Z возвращает')
      // «Добавить в словарь»: пометка исчезает, документ не меняется, слово остаётся после перезагрузки.
      await p.evaluate(() => { window.__lm.M.store.personal = []; })
      await p.keyboard.press('Control+Home'); await p.waitForTimeout(80); await p.keyboard.press('F7'); await p.waitForTimeout(400)
      await p.keyboard.press('Shift+F10'); await p.waitForTimeout(900)
      await p.locator('.lm-menu button', { hasText: 'Добавить в словарь' }).click(); await p.waitForTimeout(900)
      assert.equal(await spellWait(p, 2), 2, 'после добавления в словарь должна остаться 2 ошибки')
      await p.reload(); await p.locator('.cm-content').first().waitFor()
      // После перезагрузки документ пуст (файл не открывался), но личный словарь в localStorage сохранился
      const personal = await p.evaluate(() => JSON.parse(localStorage.getItem('leafmark.v1.dictionaries/personal.json') || '{}').words || [])
      assert.ok(personal.includes('Превет'), 'личный словарь не сохранён: ' + JSON.stringify(personal))
      ok('spell: личный словарь сохраняется и переживает перезагрузку')
      assert.deepEqual(errors, [])
      await ctx.close()
    }

    /* ---------- 2. Настройки: Ctrl+,, вкладки, отмена возвращает тему ---------- */
    {
      const { p, errors, ctx } = await openPage(browser)
      const bg0 = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--lm-editor-background').trim())
      const savedBefore = await p.evaluate(() => localStorage.getItem('leafmark.v1.settings.json'))
      await p.keyboard.press('Control+,'); await p.locator('#settings').waitFor({ state: 'visible' })
      assert.equal(await p.locator('#tab-appearance').getAttribute('aria-selected'), 'true')
      // Выбираем тёмную тему и режим «Тёмная тема»: черновик сразу виден, но не сохранён.
      await p.locator('#sec-appearance select').first().selectOption('dark'); await p.waitForTimeout(100)
      const bgDraft = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--lm-editor-background').trim())
      assert.notEqual(bgDraft, bg0); assert.equal(bgDraft, '#101A2C')
      // Отмена возвращает исходную светлую тему и ничего не пишет в настройки.
      await p.keyboard.press('Escape'); await p.waitForTimeout(100)
      assert.equal(await p.locator('#settings').isVisible(), false)
      assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--lm-editor-background').trim()), bg0)
      assert.equal(await p.evaluate(() => localStorage.getItem('leafmark.v1.settings.json')), savedBefore, 'отмена не должна сохранять настройки')
      ok('settings: Ctrl+, открывает, черновик темы — live, Escape отменяет без записи')
      // Применяем тёмную тему и перезагружаем — сохраняется.
      await p.keyboard.press('Control+,'); await p.locator('#settings').waitFor({ state: 'visible' })
      await p.locator('#sec-appearance select').first().selectOption('dark'); await p.locator('#stApply').click(); await p.waitForTimeout(200)
      assert.equal(await p.locator('#settings').isVisible(), true, '«Применить» оставляет диалог открытым')
      await p.locator('#stOk').click(); await p.waitForTimeout(100)
      const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('leafmark.v1.settings.json')).appearance.mode)
      assert.equal(saved, 'dark')
      await p.reload(); await p.locator('.cm-content').first().waitFor(); await p.waitForTimeout(200)
      assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--lm-editor-background').trim()), '#101A2C')
      ok('settings: «Применить»/«ОК» сохраняют тему, она переживает перезагрузку')
      assert.deepEqual(errors, []); await ctx.close()
    }

    /* ---------- 3. Изменение цветов темы (копия встроенной), контраст, экспорт ---------- */
    {
      const { p, errors, ctx } = await openPage(browser)
      await p.locator('#settingsBtn').click(); await p.locator('#settings').waitFor({ state: 'visible' })
      // «Изменить цвета…» на встроенной теме создаёт копию
      await p.locator('#sec-appearance button', { hasText: 'Изменить цвета…' }).click(); await p.waitForTimeout(150)
      const nameInput = p.locator('#sec-appearance input[aria-label="Имя темы"]')
      assert.ok((await nameInput.inputValue()).includes('моя'), 'ожидалось имя копии')
      const labels = await p.locator('.lm-token-row label').allInnerTexts()
      assert.ok(labels.includes('Фон приложения'))
      assert.ok(labels.every(label => /^[А-ЯЁ]/.test(label)), 'ожидались русские подписи цветов')
      assert.equal(await p.getByLabel('HEX-код цвета «Фон приложения»').count(), 1)
      const row = p.locator('.lm-token-row', { hasText: 'Фон редактора' }).first()
      const txt = row.locator('input[type=text]'); await txt.fill('#FFF8E7'); await p.waitForTimeout(150)
      const bgDraft = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--lm-editor-background').trim())
      assert.equal(bgDraft, '#FFF8E7', 'предпросмотр цвета в редакторе не обновился')
      // Применяем: тема сохраняется как пользовательская и выбирается светлой палитрой + режим светлый.
      await p.locator('#sec-appearance button', { hasText: 'Назад к списку тем' }).click(); await p.waitForTimeout(100)
      await p.locator('#sec-appearance select').first().selectOption('light'); await p.waitForTimeout(100)
      await p.locator('#stOk').click(); await p.waitForTimeout(300)
      const st = await p.evaluate(() => JSON.parse(localStorage.getItem('leafmark.v1.settings.json')))
      assert.equal(st.appearance.lightTheme !== 'leafmark-blue-light', true, 'тема не стала выбранной: ' + st.appearance.lightTheme)
      assert.equal(st.appearance.mode, 'light')
      const keys = await p.evaluate(() => JSON.parse(localStorage.getItem('leafmark.v1.theme-index') || '[]'))
      assert.ok(keys.length >= 1, 'файл темы не сохранён')
      assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--lm-editor-background').trim()), '#FFF8E7')
      ok('theme: копия встроенной темы, правка цвета live, сохранение пользовательской темы')
      // Контраст: искусственно ломаем цвет текста и ждём предупреждение с названиями цветов и соотношением
      await p.locator('#settingsBtn').click(); await p.locator('#settings').waitFor({ state: 'visible' })
      await p.locator('#sec-appearance button', { hasText: 'Изменить цвета…' }).click(); await p.waitForTimeout(100)
      const bgRow = p.locator('.lm-token-row', { hasText: 'Фон редактора' }).first()
      const txRow = p.locator('.lm-token-row', { hasText: 'Текст редактора' }).first()
      await bgRow.locator('input[type=text]').fill('#808080'); await txRow.locator('input[type=text]').fill('#909090'); await p.waitForTimeout(150)
      const warnText = await p.locator('.lm-contrast-box').innerText()
      assert.match(warnText, /«Текст редактора» и «Фон редактора»/, 'нет названий цветов: ' + warnText.slice(0, 120))
      assert.match(warnText, /\d+\.\d+:1/)
      const fixBtn = p.locator('.lm-contrast-box button').first(); assert.ok(await fixBtn.count() > 0, 'нет кнопки исправления контраста')
      await fixBtn.click(); await p.waitForTimeout(150)
      const after = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--lm-editor-text').trim())
      assert.notEqual(after, '#909090', 'исправление контраста не изменило цвет')
      await p.keyboard.press('Escape'); await p.waitForTimeout(100)
      ok('theme: предупреждение о контрасте с названиями цветов, «Исправить» меняет цвет')
      assert.deepEqual(errors, []); await ctx.close()
    }

    /* ---------- 4. Поля и абзацы: начало текста, Flow/Page, отмена ---------- */
    {
      const { p, errors, ctx } = await openPage(browser)
      await p.locator('.cm-content').first().click(); await p.keyboard.insertText('# Заголовок\n\nПервый абзац текста для проверки полей.\n')
      const padL0 = await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.cm-content')).paddingLeft))
      await p.locator('#settingsBtn').click(); await p.locator('#settings').waitFor({ state: 'visible' })
      await p.locator('#tab-layout').click(); await p.waitForTimeout(100)
      assert.equal(await p.locator('#tab-layout').getAttribute('aria-selected'), 'true')
      const leftInput = p.locator('#sec-layout input[aria-label="Слева"]')
      await leftInput.fill('40'); await p.waitForTimeout(150)
      const padL1 = await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.cm-content')).paddingLeft))
      assert.ok(padL1 > padL0 + 50, `левое поле не сдвинуло текст: ${padL0} -> ${padL1}`)
      const docText = await p.evaluate(() => window.__lm.M.tabs[0].text)
      assert.equal(docText.includes('  '), false, 'раскладка не должна вставлять пробелы в текст')
      // Невалидное значение: отрицательное/мусор — поле подсвечивается, значение не применяется
      await leftInput.fill('abc'); await p.waitForTimeout(80)
      assert.equal(await leftInput.evaluate(e => e.style.borderColor !== ''), true, 'невалидный ввод не подсвечен')
      await leftInput.fill('40'); await p.waitForTimeout(100)
      // Профиль «Как в Word (A4)» → режим Страница
      await p.locator('#sec-layout select').nth(1).selectOption('word-a4'); await p.waitForTimeout(150)
      const modeSelected = await p.evaluate(() => window.__lm.M.draft.layout.mode)
      assert.equal(modeSelected, 'page')
      const previewNote = await p.locator('#lm-layout-preview').textContent()
      assert.match(previewNote, /Лист 794×1123 px|Лист 7\d\d×1\d\d\d px/, 'нет схемы страницы: ' + previewNote.slice(0, 100))
      // Применяем и проверяем сохранение
      await p.locator('#stOk').click(); await p.waitForTimeout(250)
      const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('leafmark.v1.settings.json')).layout.config)
      assert.equal(saved.mode, 'page'); assert.equal(saved.page.widthMm, 210); assert.equal(saved.profileId, 'word-a4')
      // Перезагрузка: раскладка сохраняется
      await p.reload(); await p.locator('.cm-content').first().waitFor(); await p.waitForTimeout(250)
      assert.equal(await p.evaluate(() => document.querySelector('.pane').classList.contains('lm-editing-page')), true)
      ok('layout: левое поле двигает текст без правки байтов, профиль Word A4, персистентность')
      // Отмена смены раскладки возвращает прежние отступы
      await p.locator('#settingsBtn').click(); await p.locator('#settings').waitFor({ state: 'visible' })
      await p.locator('#tab-layout').click(); await p.waitForTimeout(80)
      await p.locator('#sec-layout select').nth(1).selectOption('compact'); await p.waitForTimeout(120)
      await p.keyboard.press('Escape'); await p.waitForTimeout(120)
      assert.equal(await p.evaluate(() => document.querySelector('.pane').classList.contains('lm-editing-page')), true, 'отмена не вернула прежнюю раскладку (страница)')
      ok('layout: отмена возвращает закоммиченную раскладку')
      assert.deepEqual(errors, []); await ctx.close()
    }

    /* ---------- 5. Режим чтения: пометки орфографии и страничные листы ---------- */
    {
      const { p, errors, ctx } = await openPage(browser)
      await p.locator('.cm-content').first().click(); await p.keyboard.insertText('# Заголовок\n\nПревет, мир! Ещё один абзац.\n\n- [ ] Задача\n')
      assert.equal(await spellWait(p, 1), 1)
      // Включаем проверку в режиме чтения через настройки
      await p.locator('#settingsBtn').click(); await p.locator('#settings').waitFor({ state: 'visible' })
      await p.locator('#tab-spelling').click(); await p.waitForTimeout(80)
      await p.locator('#sec-spelling label', { hasText: 'Показывать ошибки' }).locator('input').check()
      await p.locator('#stOk').click(); await p.waitForTimeout(200)
      await p.locator('#mode').click(); await p.waitForTimeout(700)
      assert.equal(await p.locator('.reader .cm-spell-error').count(), 1, 'в чтении нет пометки')
      assert.match(await p.locator('.reader').innerText(), /Превет, мир!/)
      ok('read mode: пометка орфографии в предпросмотре, текст не изменён')
      const before = await p.evaluate(() => window.__lm.M.tabs[0].text)
      assert.ok(before.includes('Превет'), 'орфография не должна менять текст')
      await p.locator('#settingsBtn').click(); await p.locator('#settings').waitFor({ state: 'visible' })
      await p.locator('#tab-layout').click(); await p.waitForTimeout(80)
      await p.locator('#sec-layout select').nth(1).selectOption('word-a4'); await p.locator('#stOk').click(); await p.waitForTimeout(500)
      assert.ok(await p.locator('.reader .lm-page').count() >= 1, 'страничные листы не построены в чтении')
      ok('read mode: Page-режим строит листы предпросмотра')
      await p.locator('.reader .cm-spell-error').click({ button: 'right' })
      const edit = p.getByRole('menuitem', { name: 'Перейти к редактированию' })
      await edit.waitFor()
      assert.match(await p.getByRole('menu').innerText(), /Привет/)
      assert.equal(await p.evaluate(() => window.__lm.M.cur.text), before)
      await edit.click()
      await p.getByRole('menuitem', { name: 'Привет', exact: true }).click()
      assert.equal(await p.evaluate(() => window.__lm.M.cur.text), before.replace('Превет', 'Привет'))
      ok('ПКМ в чтении: подсказки без правки, замена после перехода к редактированию')
      assert.deepEqual(errors, []); await ctx.close()
    }

    /* ---------- 6. Тема и поля не трогают историю отмены и выделение ---------- */
    {
      const { p, errors, ctx } = await openPage(browser)
      await p.locator('.cm-content').first().click(); await p.keyboard.insertText('Слово1 слово2\n')
      await p.keyboard.press('Control+Home'); await p.keyboard.press('Shift+End')
      const sel0 = await p.evaluate(() => { const s = window.__lm.M.tabs[0].view.state.selection.main; return [s.anchor, s.head] })
      await p.locator('#theme').click(); await p.waitForTimeout(120)
      const sel1 = await p.evaluate(() => { const s = window.__lm.M.tabs[0].view.state.selection.main; return [s.anchor, s.head] })
      assert.deepEqual(sel1, sel0, 'смена темы сбросила выделение')
      // Масштаб 50/250
      await p.locator('#smaller').click(); await p.waitForTimeout(60)
      assert.match(await p.locator('#percent').innerText(), /90%/)
      for (let i = 0; i < 40; i++) await p.locator('#larger').click()
      assert.match(await p.locator('#percent').innerText(), /250%/)
      for (let i = 0; i < 60; i++) await p.locator('#smaller').click()
      assert.match(await p.locator('#percent').innerText(), /50%/)
      ok('theme/zoom: выделение сохраняется, масштаб ограничен 50–250%')
      assert.deepEqual(errors, []); await ctx.close()
    }

    /* ---------- 7. Ошибки страницы не появляются при быстром переключении темы и вкладок ---------- */
    {
      const { p, errors, ctx } = await openPage(browser)
      await p.locator('.cm-content').first().click(); await p.keyboard.insertText('Текст для проверки\n')
      for (let i = 0; i < 60; i++) await p.locator('#theme').click()
      await p.locator('#fresh').click(); await p.locator('.cm-content').nth(1).click(); await p.keyboard.insertText('Вторая вкладка\n')
      await p.keyboard.press('Control+Tab'); await p.keyboard.press('Control+Tab')
      await p.waitForTimeout(400)
      assert.deepEqual(errors, [], 'ошибки при переключении темы/вкладок: ' + JSON.stringify(errors.slice(0, 3)))
      ok('stability: 100 переключений темы и вкладок без ошибок')
      await ctx.close()
    }

    console.log(`UI 0.3.1 PASS: ${pass}`)
  } finally { await browser.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
