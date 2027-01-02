// Проверки 0.3.2. HTTP нужен для настоящих дескрипторов File System Access в OPFS.
const { chromium } = require('playwright')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const html = path.join(__dirname, 'Leafmark.html')
const server = http.createServer((req, res) => {
  if (req.url !== '/') return res.writeHead(404).end()
  res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'})
  fs.createReadStream(html).pipe(res)
})
async function run(){
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const browser = await chromium.launch(process.platform === 'win32' ? {channel:'msedge'} : {executablePath:'/usr/bin/chromium'})
  try {
    let count=0
    const test=async(name,fn)=>{
      const p=await browser.newPage({viewport:{width:1180,height:720}})
      const errors=[]
      p.on('pageerror', e=>errors.push(e.message))
      p.on('dialog',d=>d.accept())
      p.setDefaultTimeout(12000)
      await p.goto('http://127.0.0.1:'+server.address().port+'/')
      const editor=p.locator('.cm-content').first()
      await editor.click()
      const command=async label=>{
        await p.keyboard.press('Control+Shift+p')
        const input=p.locator('.lm-command-search')
        await input.fill(label)
        await input.press('Enter')
      }
      const text=()=>p.evaluate(()=>window.__lm.M.cur.text)
      await fn(p,editor,command,text)
      assert.deepEqual(errors,[])
      await p.close()
      console.log('PASS', name)
      count++
    }
    await test('Сворачивание у заголовка и многоточие',async(p,editor,command,text)=>{
      await p.keyboard.insertText('# Раздел\n## Вложенный\nСтрока\n# Итог')
      const original=await text()
      const control=editor.locator('.lm-fold').nth(1)
      const distance=await control.evaluate(b=>{
        const text=b.parentElement.lastChild
        const range=document.createRange()
        range.selectNodeContents(text)
        return range.getBoundingClientRect().left-b.getBoundingClientRect().right
      })
      assert.ok(Math.abs(distance)<20,'стрелка слишком далеко от текста: '+distance)
      await control.click()
      assert.equal(await control.getAttribute('aria-expanded'),'false')
      assert.doesNotMatch(await editor.innerText(),/Строка/)
      await editor.locator('.lm-fold-more').click()
      assert.match(await editor.innerText(),/Строка/)
      assert.equal(await text(),original)
    })
    await test('Перенос задачи вместе с подпунктом и отмена',async(p,editor,command,text)=>{
      await p.keyboard.insertText('- [ ] Первый\n  - [ ] Подпункт\n- [ ] Второй')
      const before=await text()
      await p.keyboard.press('Alt+ArrowUp')
      assert.equal((await text()).replaceAll('\r',''),'- [ ] Второй\n- [ ] Первый\n  - [ ] Подпункт')
      await p.keyboard.press('Control+z')
      assert.equal(await text(),before)
      await p.keyboard.press('Control+Home')
      await p.keyboard.press('Alt+ArrowDown')
      assert.ok((await text()).startsWith('- [ ] Второй'))
    })
    await test('F9, полный экран, Escape и исходное состояние панелей',async(p,editor,command,text)=>{
      await p.keyboard.insertText('Текст')
      await p.keyboard.press('F8')
      await p.keyboard.press('F9')
      assert.equal(await p.locator('header:visible, nav:visible, footer:visible, aside:visible, #strip:visible').count(),0)
      await p.keyboard.insertText('!')
      assert.equal(await text(),'Текст!')
      await p.keyboard.press('Escape')
      assert.ok(await p.locator('#strip').isVisible())
      assert.ok(await p.locator('footer').isHidden())
      await p.keyboard.press('Shift+F9')
      await p.waitForFunction(()=>!!document.fullscreenElement && document.body.classList.contains('lm-focus'))
      await p.keyboard.press('Escape')
      await p.waitForFunction(()=>!document.fullscreenElement && !document.body.classList.contains('lm-focus'))
      assert.ok(await p.locator('#restoreSlot #toggleBars').isVisible())
    })
    await test('Команды и статистика выделения',async(p,editor,command)=>{
      await p.keyboard.insertText('Два слова')
      await p.keyboard.press('Control+a')
      await command('статист')
      assert.deepEqual(await p.locator('.lm-metrics strong').allTextContents(),['2','9','1 мин'])
      await p.keyboard.press('Escape')
      await p.locator('#pos').click()
      assert.ok(await p.locator('.lm-metrics').isVisible())
    })
    await test('Список только открытых задач',async(p,editor,command,text)=>{
      await p.keyboard.insertText('- [ ] Читать\n<!-- - Написать done -->\n- [ ] Отправить')
      await p.locator('#count').click()
      assert.deepEqual(await p.locator('.lm-task button').count(),2)
      await p.getByRole('checkbox',{name:'Выполнить: Читать'}).click()
      await p.waitForFunction(()=>document.querySelectorAll('.lm-task').length===1)
      assert.ok((await text()).startsWith('<!-- - [ ] Читать done -->'))
      await p.locator('.lm-task button').click()
      assert.match(await p.locator('#pos').innerText(),/Стр 3/)
    })
    await test('Автоматическое оглавление не сдвигает редактор',async(p,editor)=>{
      await p.keyboard.insertText('# План\nТекст')
      await p.locator('#side').click()
      const box=await editor.boundingBox()
      await p.mouse.move(2,300)
      await p.locator('aside.lm-flyout').waitFor()
      assert.equal((await editor.boundingBox()).x,box.x)
      await p.mouse.move(500,300)
      await p.locator('aside').waitFor({state:'hidden'})
    })
    await test('Избранное и повторное применение цвета',async p=>{
      await p.locator('#settingsBtn').click()
      await p.getByText('Изменить цвета…',{exact:true}).click()
      const bg=p.getByLabel('HEX-код цвета «Фон приложения»')
      await bg.fill('#DDEEFF')
      await p.getByRole('button',{name:'Закрепить выбранный цвет'}).click()
      const field=p.getByLabel('HEX-код цвета «Фон редактора»')
      await field.focus()
      await p.locator('.lm-swatch-button').first().click()
      assert.equal(await field.inputValue(),'#DDEEFF')
      await p.keyboard.press('Escape')
      await p.locator('#settingsBtn').click()
      await p.getByText('Изменить цвета…',{exact:true}).click()
      assert.match(await p.locator('.lm-swatch-button').first().getAttribute('title'),/Избранное/)
    })
    await test('История черновика и отмена восстановления',async(p,editor,command,text)=>{
      await p.keyboard.insertText('Исходный текст')
      await p.waitForTimeout(1400)
      await p.keyboard.press('Control+a')
      await p.keyboard.insertText('Правки')
      await command('история')
      assert.equal(await p.locator('.lm-history').innerText(),'Исходный текст')
      await p.getByText('Восстановить версию',{exact:true}).click()
      assert.equal(await text(),'Исходный текст')
      await p.keyboard.press('Control+z')
      assert.equal(await text(),'Правки')
    })
    await test('Очистка истории оставляет текст и отмену',async(p,editor,command,text)=>{
      await p.keyboard.insertText('До')
      await p.waitForTimeout(1400)
      await p.keyboard.press('Control+a')
      await p.keyboard.insertText('После')
      await command('рабочее пространство')
      await p.getByText('Очистить историю всех документов…',{exact:true}).click()
      await p.getByText('История очищена',{exact:true}).waitFor()
      await p.keyboard.press('Escape')
      await command('история')
      await p.getByText(/Предыдущих версий пока нет/).waitFor()
      await p.keyboard.press('Escape')
      assert.equal(await text(),'После')
      await p.keyboard.press('Control+z')
      assert.equal(await text(),'До')
    })
    await test('Вызовы Tauri для сеанса и полного экрана (имитация API)',async p=>{
      await p.addInitScript(()=>{
        window.calls=[]
        window.__TAURI_INTERNALS__={
          metadata:{currentWindow:{label:'main'}},
          transformCallback:()=>1,
          invoke:async(cmd,args)=>{
            window.calls.push({cmd,args})
            if(cmd==='prefs_read')return {text:null,revision:0,recovered:false,backup:null}
            if(cmd==='theme_list')return []
            if(cmd==='restore_session')return [[[args.first,'doc.md','Документ',3,true]],0]
            return null
          }
        }
      })
      await p.reload()
      await p.waitForFunction(()=>window.__lm?.M.cur.path==='doc.md')
      assert.equal(await p.evaluate(()=>window.__lm.M.cur.view.state.selection.main.head),3)
      await p.keyboard.press('Shift+F9')
      await p.waitForFunction(()=>document.body.classList.contains('lm-focus'))
      await p.keyboard.press('Escape')
      await p.waitForFunction(()=>!document.body.classList.contains('lm-focus'))
      const toggles=await p.evaluate(()=>window.calls.filter(c=>c.cmd==='plugin:window|set_fullscreen').map(c=>c.args))
      assert.deepEqual(toggles,[{label:'main',value:true},{label:'main',value:false}])
      await p.keyboard.press('End')
      await p.waitForFunction(()=>window.calls.some(c=>c.cmd==='save_session'&&c.args.tabs[0]?.[1]===8))
      const session=await p.evaluate(()=>window.calls.filter(c=>c.cmd==='save_session').at(-1).args.tabs)
      assert.deepEqual(session,[[3,8,true]])
    })
    await test('Два файла, курсор, перечитывание с диска и история после перезапуска',async(p,editor,command,text)=>{
      await p.evaluate(async()=>{
        const root=await navigator.storage.getDirectory()
        const files=[]
        for(const [name,value] of [['one.md','Один'],['two.md','Два']]){
          const file=await root.getFileHandle(name,{create:true})
          const writer=await file.createWritable()
          await writer.write(value);await writer.close()
          files.push(file)
        }
        window.showOpenFilePicker=async()=>[files.shift()]
      })
      await p.locator('#openDoc').click()
      await p.waitForFunction(()=>window.__lm.M.cur.path==='one.md')
      await p.keyboard.press('End')
      await p.keyboard.insertText('!')
      await p.keyboard.press('Control+s')
      await p.waitForFunction(()=>window.__lm.M.cur.base==='Один!')
      await p.locator('#openDoc').click()
      await p.waitForFunction(()=>window.__lm.M.cur.path==='two.md')
      await p.locator('.tab button').first().click()
      await p.keyboard.press('Home');await p.keyboard.press('ArrowRight')
      await p.waitForTimeout(1600)
      await p.evaluate(async()=>{
        const f=await (await navigator.storage.getDirectory()).getFileHandle('two.md')
        const w=await f.createWritable();await w.write('Изменено');await w.close()
      })
      await p.reload()
      await p.waitForFunction(()=>window.__lm?.M.cur.path==='one.md'&&window.__lm.M.tabs.length===2)
      assert.deepEqual(await p.evaluate(()=>window.__lm.M.tabs.map(t=>t.text)),['Один!','Изменено'])
      assert.equal(await p.evaluate(()=>window.__lm.M.cur.view.state.selection.main.head),1)
      await command('история')
      assert.equal(await p.locator('.lm-history').innerText(),'Один')
      await p.keyboard.press('Escape')
      await command('рабочее пространство')
      await p.locator('.lm-option input').first().uncheck()
      await p.waitForTimeout(350)
      await p.reload();await editor.waitFor()
      assert.equal(await text(),'')
    })
    console.log('UI 0.3.2 PASS:',count)
  } finally { await browser.close() }
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close())
