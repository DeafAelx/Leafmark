// Run against both production frontends. Tauri IPC is simulated. To exercise
// real LanguageTool, set LEAFMARK_JAVA_CP to the bridge and LT class path.
const assert=require('node:assert/strict')
const http=require('node:http')
const fs=require('node:fs')
const path=require('node:path')
const {chromium}=require('playwright')
const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
const [stable,ai]=process.argv.slice(2)
if(!stable||!ai)throw Error('node ui-tests-04.cjs <stable output> <ai output>')
let java
const queue=[]
function grammar(text){
  if(process.env.LEAFMARK_JAVA_CP){
    if(!java){
      java=spawn('java',['-cp',process.env.LEAFMARK_JAVA_CP,'LeafmarkGrammar'],{stdio:['pipe','pipe','inherit']})
      createInterface({input:java.stdout}).on('line',line=>queue.shift()(JSON.parse(line)))
    }
    return new Promise(resolve=>{queue.push(resolve);java.stdin.write(JSON.stringify(text)+'\n')})
  }
  const i=text.indexOf('это это')
  return i<0?[]:[{from:i,to:i+7,options:['это'],message:'Повтор слова',rule:'REPEAT'}]
}
async function run(folder,withAI){
  const files=fs.readdirSync(path.join(folder,'assets'))
  const bundle=files.find(s=>s.endsWith('.js'))
  assert.equal(fs.readFileSync(path.join(folder,'assets',bundle),'utf8').includes('ai_cloud'),withAI)
  const server=http.createServer((req,res)=>{
    const f=req.url==='/'?'index.html':req.url.slice(1)
    if(f!=='index.html'&&!files.some(name=>f==='assets/'+name))return res.writeHead(404).end()
    res.setHeader('Content-Type',f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':'text/html;charset=utf-8')
    fs.createReadStream(path.join(folder,f)).pipe(res)
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const browser=await chromium.launch(process.platform==='win32'?{channel:'msedge'}:{executablePath:'/usr/bin/chromium'})
  try{
    const p=await browser.newPage({viewport:{width:1150,height:760}})
    const errors=[]
    p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)})
    p.setDefaultTimeout(25000)
    await p.exposeFunction('checkRussian',grammar)
    await p.addInitScript(()=>{
      window.calls=[]
      const status={ready:false,busy:false,size:8782243456,bytes:0}
      window.__TAURI_INTERNALS__={
        metadata:{currentWindow:{label:'main'}},transformCallback:()=>1,
        invoke:async(cmd,args)=>{
          window.calls.push({cmd,args})
          if(cmd==='prefs_read')return {text:null,revision:0,recovered:false,backup:null}
          if(cmd==='theme_list')return []
          if(cmd==='restore_session')return [[],0]
          if(cmd==='grammar')return window.checkRussian(args.text)
          if(cmd==='ai_status')return {...status}
          if(cmd==='ai_download')status.ready=true
          if(cmd==='ai_models')return {endpoint:args.endpoint,models:['example-a','example-b:free']}
          if(cmd==='ai_credential')return args.endpoint
          if(cmd==='ai_local'||cmd==='ai_cloud'){
            args.progress.onmessage('thinking')
            if(window.suspend)await new Promise(r=>window.finish=r)
            if(window.failAt===window.calls.filter(x=>x.cmd==='ai_cloud').length)throw Error('Прервано')
            args.progress.onmessage('writing')
            return window.edits
          }
          return null
        }
      }
    })
    await p.goto('http://127.0.0.1:'+server.address().port+'/')
    await p.waitForFunction(()=>window.__lm)
    const editor=p.locator('.cm-content').first()
    const result=()=>p.evaluate(()=>window.__lm.M.cur.text.replace(/\r/g,''))
    const text=async s=>{await editor.focus();await p.keyboard.press('Control+a');await p.keyboard.insertText(s)}
    const button=name=>p.locator('#review:visible,#inspector:visible').getByRole('button',{name,exact:true})
    const escape=()=>p.keyboard.press('Escape')
    const count=cmd=>p.evaluate(c=>window.calls.filter(x=>x.cmd===c).length,cmd)
    // Real editor content and selection must survive panel and syntax changes.
    const markdown='# Выходные\n\n## Маршрут\n\n**Суббота.** Текст\n\n> Цитата\n\n- [x] Билеты\n- [X] Домик\n- [ ] Карта\n\n[Ссылка](https://example.test/)\n\n'+'Нет разметки в '+String.fromCharCode(96)+'**коде**'+String.fromCharCode(96)
    await text(markdown)
    assert.equal(await p.locator('#taskTotal').textContent(),'2 из 3')
    await p.locator('.headingLink').nth(1).click()
    const stripe=()=>p.locator('.headingLink[aria-current]').evaluate(b=>{
      const s=getComputedStyle(b,'::after')
      return [s.left,s.width,s.top,s.bottom]
    })
    assert.deepEqual(await stripe(),['15px','2px','8px','8px'])
    await p.locator('#theme [data-icon=moon]').click()
    assert.deepEqual(await stripe(),['15px','2px','8px','8px'])
    await p.locator('#source').click()
    for(const [selector,expected] of [['.md-heading','# Выходные'],['.md-strong','**Суббота.**'],['.md-quote','>'],['.md-list','-'],['.md-url','https://example.test/']]){
      await p.locator(selector).first().waitFor()
      assert.equal(await p.locator(selector).first().textContent(),expected)
    }
    assert.equal(await p.locator('.md-strong').count(),1)
    const color=()=>p.locator('.md-strong').evaluate(el=>getComputedStyle(el).color)
    assert.equal(await color(),'rgb(86, 156, 214)')
    await p.locator('#theme [data-icon=sun]').click()
    assert.equal(await color(),'rgb(4, 81, 165)')
    assert.equal(await result(),markdown)
    await p.locator('#source').click()
    assert.equal(await p.locator('.md-strong').count(),0)
    assert.equal(await result(),markdown)
    await p.locator('#checkText').click()
    for(const width of [1600,1360,1280,1220,1171,1111,1001,960,801,760,680]){
      await p.setViewportSize({width,height:760})
      assert.deepEqual(await p.evaluate(()=>['#mainBar','#strip','#inspector','#statusBar','section'].filter(x=>{
        const el=document.querySelector(x)
        return el.scrollWidth>el.clientWidth
      })),[],'Переполнение при ширине '+width)
      assert.ok(await p.evaluate(()=>{
        const aside=document.querySelector('aside').getBoundingClientRect()
        const text=document.querySelector('#workspace').getBoundingClientRect()
        return aside.right<=text.left
      }))
    }
    await p.keyboard.press('F8')
    const restore=await p.locator('#restoreSlot #toggleBars').boundingBox()
    const close=await p.locator('#closeInspector').boundingBox()
    assert.ok(restore.y+restore.height<=close.y)
    await p.locator('#closeInspector').click()
    await p.locator('#toggleBars').click()
    await p.setViewportSize({width:1150,height:760})
    assert.equal(await result(),markdown)
    assert.equal(await count('ai_cloud'),0)
    console.log('PASS оглавление, исходник Markdown, две темы, панели и F8')
    await p.locator('#addTab').click()
    await p.locator('#checkText').click()
    await p.setViewportSize({width:680,height:460})
    await p.waitForFunction(()=>{
      const t=window.__lm.M.cur
      return t.layoutInfo.paneW===t.view.scrollDOM.clientWidth&&t.layoutInfo.width>=260&&t.layoutInfo.paneW<400
    })
    await p.locator('#closeInspector').click()
    await p.keyboard.press('Control+w')
    await p.setViewportSize({width:1150,height:760})
    await p.waitForFunction(()=>window.__lm.M.tabs.length===1)
    const sample='Мне нравиться эта книга.\n\nХочу нравиться всем.\n\nЭто это это пример.\n\n'+String.fromCharCode(96)+'Мне нравиться эта книга.'+String.fromCharCode(96)
    await text(sample)
    const mistake=p.locator('.lm-grammar').filter({hasText:'нравиться'})
    await mistake.first().waitFor()
    assert.equal(await mistake.count(),1)
    assert.ok(await p.locator('.lm-grammar').count()>=2)
    assert.equal(await count('ai_cloud')+await count('ai_local'),0)
    await mistake.first().click({button:'right'})
    assert.equal(await result(),sample)
    await button('нравится').click()
    assert.equal(await result(),sample.replace('нравиться','нравится'))
    await p.keyboard.press('Control+z')
    assert.equal(await result(),sample)
    console.log('PASS',folder,'пауза, защита кода, ПКМ, согласие и отмена')
    await p.locator('#settingsBtn').click()
    await p.locator('#reviewPrefs').click()
    assert.equal(await p.locator('#reviewBody input[type=password]').count(),Number(withAI))
    if(withAI){
      await p.locator('#review details summary').click()
      await button('Скачать модель').click()
      await button('Удалить модель').waitFor()
      await p.locator('#review details summary').click()
      await p.getByLabel('Адрес API').fill('https://example.test/v1')
      await p.locator('#review input[type=password]').fill('fake-test-value')
      await button('Подключить').click()
      await button('Удалить подключение').waitFor()
      assert.equal(await p.evaluate(()=>JSON.stringify(localStorage).includes('fake-test-value')),false)
      await p.getByLabel('Модель API').selectOption('example-b:free')
      await p.getByRole('combobox',{name:'Подключение'}).selectOption('new')
      await p.getByLabel('Адрес API').fill('https://other.test/v1')
      await p.getByPlaceholder('Идентификатор модели').fill('custom')
      await button('Сохранить вручную').click()
      await p.getByRole('combobox',{name:'Подключение'}).selectOption('1')
      assert.equal(await p.getByLabel('Модель API').inputValue(),'example-b:free')
    }
    if(process.env.LEAFMARK_SHOTS)await p.locator('#review').screenshot({path:folder+'/prefs.png'})
    await p.locator('#review input[type=checkbox]').first().uncheck()
    await escape()
    assert.ok(await p.locator('#settings').isVisible())
    await escape()
    await text('Мне нравиться эта книга.')
    await p.waitForTimeout(1700)
    assert.equal(await mistake.count(),0)
    await p.keyboard.press('Shift+F6')
    await button('нравится').waitFor()
    if(process.env.LEAFMARK_SHOTS)await p.locator('#inspector').screenshot({path:folder+'/check.png'})
    assert.equal(await p.locator('#aiTab').isVisible(),withAI)
    if(withAI){
      await p.locator('#aiTab').click()
      assert.equal(await button('Проверить через API').count(),1)
      assert.equal(await count('ai_cloud'),0)
    }
    await escape()
    console.log('PASS',folder,'ручная проверка и разделение сборок')
    if(withAI){
      await text('Приватный абзац.\n\nЭта штука очень хорошая.')
      await p.evaluate(()=>window.edits=[{before:'штука',after:'книга',why:'Точнее'},{before:'очень хорошая',after:'интересная',why:'Яснее'}])
      const status=p.locator('#aiStatus')
      const phase=async value=>p.waitForFunction(v=>window.__lm.M.cur.aiJob?.phase===v,value)
      await p.keyboard.press('F6')
      await phase('done')
      assert.equal(await count('ai_local'),0)
      assert.equal(await count('ai_cloud'),1)
      const args=await p.evaluate(()=>window.calls.find(c=>c.cmd==='ai_cloud').args)
      assert.equal(args.text,await result())
      assert.equal(args.model,'example-b:free')
      assert.equal(args.endpoint,'https://example.test/v1')
      assert.equal(args.key,undefined)
      await status.click()
      assert.equal(await p.locator('.lm-suggestion').textContent(),'штука')
      await p.locator('.scopeLine button').last().click()
      assert.equal(await p.locator('.lm-suggestion').textContent(),'очень хорошая')
      await p.locator('.scopeLine button').first().click()
      await button('Применить').first().click()
      await button('Применить').click()
      await escape()
      assert.equal(await result(),'Приватный абзац.\n\nЭта книга интересная.')
      console.log('PASS F6, выбранная модель, весь документ, правки со сдвигом')
      await p.evaluate(()=>{
        const t=window.__lm.M.cur.view
        const i=t.state.doc.toString().indexOf('книга')
        t.dispatch({selection:{anchor:i,head:i+5}})
        window.edits=[{before:'нет в тексте',after:'лишнее',why:'<img src=x>'}]
      })
      await p.locator('#aiStatus').click()
      await button('Проверить снова через API').click()
      await phase('done')
      await status.click()
      await p.getByText(/только вручную/).waitFor()
      assert.equal(await button('Применить').count(),0)
      assert.equal(await p.locator('#inspector img').count(),0)
      assert.equal(await p.evaluate(()=>window.calls.filter(c=>c.cmd==='ai_cloud').at(-1).args.text),'книга')
      await escape()
      await p.locator('#aiStatus').click()
      await button('GigaChat · локально').click()
      await phase('done')
      assert.equal(await count('ai_local'),1)
      assert.equal(await count('ai_cloud'),2)
      console.log('PASS выделение, без подмены текста, отдельный запуск локальной модели')
      const doc=process.env.LEAFMARK_SAMPLE?fs.readFileSync(process.env.LEAFMARK_SAMPLE,'utf8').replace(/\r\n?/g,'\n'):('Пример длинного текста. 🌿\n\n'.repeat(650))
      await text(doc)
      await p.evaluate(()=>{
        window.suspend=true;window.failAt=4;window.edits=[]
      })
      await p.keyboard.press('F6')
      await phase('thinking')
      assert.match(await status.textContent(),/Думает 1\//)
      await status.click()
      await button('В фон').click()
      await p.locator('#addTab').click()
      await p.waitForFunction(()=>window.__lm.M.tabs.length===2)
      await p.locator('.cm-content').last().focus()
      await p.keyboard.insertText('Второй документ')
      await p.evaluate(()=>{window.suspend=false;window.finish()})
      await p.waitForFunction(()=>window.__lm.M.tabs[0].aiJob.phase==='failed')
      assert.equal(await result(),'Второй документ')
      assert.equal(await p.locator('#review').isVisible(),false)
      await p.locator('.tab button').first().click()
      await status.click()
      await button('Продолжить').click()
      await phase('done')
      const chunks=await p.evaluate(()=>window.calls.filter(c=>c.cmd==='ai_cloud').slice(2).map(c=>c.args.text))
      assert.ok(chunks.length>3&&chunks.every(x=>x.length<=4000))
      assert.ok(chunks[1]===chunks[2])
      chunks.splice(1,1)
      assert.ok(chunks.join('')===doc)
      assert.ok(await result()===doc)
      console.log('PASS',doc.length,'символов,',chunks.length,'частей, фоновая проверка, ошибка и продолжение')
      await p.evaluate(()=>{window.suspend=true;window.finish=undefined})
      await p.keyboard.press('F6')
      await phase('thinking')
      const before=await count('ai_cloud')
      await text('Другая редакция')
      await p.evaluate(()=>{window.suspend=false;window.finish()})
      await phase('stale')
      assert.equal(await count('ai_cloud'),before)
      if(process.env.LEAFMARK_SHOTS){
        await text('# Проверка выделения\n\nПервая строка текста.\nВторая строка.\n\nПоследняя строка.')
        await p.keyboard.press('Control+a')
        await p.waitForTimeout(300)
        await p.locator('.cm-editor').first().screenshot({path:folder+'/selection.png'})
      }
    }
    assert.deepEqual(errors,[])
  }finally{await browser.close();server.close()}
}
run(stable,false).then(()=>run(ai,true)).catch(e=>{console.error(e);process.exitCode=1}).finally(()=>java?.kill())
