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
    p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
    p.setDefaultTimeout(25000)
    await p.exposeFunction('checkRussian',grammar)
    await p.addInitScript(()=>{
      window.calls=[]
      const status={key:false,ready:false,busy:false,size:8782243456,bytes:0}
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
          if(cmd==='ai_key')status.key=!!args.key
          if(cmd==='ai_local'||cmd==='ai_cloud')return window.edits
          return null
        }
      }
    })
    await p.goto('http://127.0.0.1:'+server.address().port+'/')
    await p.waitForFunction(()=>window.__lm)
    const editor=p.locator('.cm-content').first()
    const result=()=>p.evaluate(()=>window.__lm.M.cur.text.replace(/\r/g,''))
    const text=async s=>{await editor.focus();await p.keyboard.press('Control+a');await p.keyboard.insertText(s)}
    const button=name=>p.locator('#review').getByRole('button',{name,exact:true})
    const escape=()=>p.keyboard.press('Escape')
    const count=cmd=>p.evaluate(c=>window.calls.filter(x=>x.cmd===c).length,cmd)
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
      await button('Скачать модель').click()
      await button('Удалить модель').waitFor()
      await p.locator('#review input[type=password]').fill('fake-test-value')
      await button('Сохранить ключ').click()
      await button('Удалить ключ').waitFor()
      assert.equal(await p.evaluate(()=>JSON.stringify(localStorage).includes('fake-test-value')),false)
      await p.getByLabel('Модель API').selectOption('pro')
    }
    if(process.env.LEAFMARK_SHOTS)await p.locator('#review').screenshot({path:folder+'/prefs.png'})
    await p.locator('#review input[type=checkbox]').uncheck()
    await escape()
    assert.ok(await p.locator('#settings').isVisible())
    await escape()
    await text('Мне нравиться эта книга.')
    await p.waitForTimeout(1700)
    assert.equal(await mistake.count(),0)
    await p.keyboard.press('Shift+F6')
    await button('нравится').waitFor()
    if(process.env.LEAFMARK_SHOTS)await p.locator('#review').screenshot({path:folder+'/check.png'})
    assert.equal(await button('Проверить через API').count(),Number(withAI))
    await escape()
    console.log('PASS',folder,'ручная проверка и разделение сборок')
    if(withAI){
      await text('Приватный абзац.\n\nЭта штука очень хорошая.')
      await p.evaluate(()=>window.edits=[{before:'штука',after:'книга',why:'Точнее'},{before:'очень хорошая',after:'интересная',why:'Яснее'}])
      await p.keyboard.press('F6')
      await button('Применить').first().waitFor()
      assert.equal(await count('ai_local'),1)
      assert.equal(await count('ai_cloud'),0)
      assert.equal(await p.evaluate(()=>window.calls.find(c=>c.cmd==='ai_local').args.text),'Эта штука очень хорошая.')
      await button('Применить').first().click()
      await button('Применить').click()
      await escape()
      assert.equal(await result(),'Приватный абзац.\n\nЭта книга интересная.')
      console.log('PASS GigaChat по запросу, правки со сдвигом')
      await p.evaluate(()=>{
        const t=window.__lm.M.cur.view
        const i=t.state.doc.toString().indexOf('книга')
        t.dispatch({selection:{anchor:i,head:i+5}})
        window.edits=[{before:'нет в тексте',after:'лишнее',why:'<img src=x>'}]
      })
      await p.locator('#grammarStatus').click()
      await button('Проверить через API').click()
      await p.getByText(/только вручную/).waitFor()
      assert.equal(await button('Применить').count(),0)
      assert.equal(await p.locator('#review img').count(),0)
      const calls=await p.evaluate(()=>window.calls.filter(c=>c.cmd==='ai_cloud'))
      assert.deepEqual(calls.map(c=>c.args),[{text:'книга',task:'smooth',custom:'',pro:true}])
      console.log('PASS единственный запрос API, только выделение, без подмены текста')
    }
    assert.deepEqual(errors,[])
  }finally{await browser.close();server.close()}
}
run(stable,false).then(()=>run(ai,true)).catch(e=>{console.error(e);process.exitCode=1}).finally(()=>java?.kill())
