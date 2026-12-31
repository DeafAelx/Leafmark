import {M, $, make, invoke, toast} from './editor'
import {action, applyOne, info, page, preferences} from './review'
import {exclusionRanges} from './spell-core'

type Edit={before:string;after:string;why:string}
type Status={ready:boolean;busy:boolean;bytes:number;size:number;key:boolean}
const tasks=[
  ['smooth','Сделать текст естественнее'],['correct','Исправить только ошибки'],
  ['short','Сократить без потери смысла'],['logic','Проверить логику и связность']
]
function read(key:string,initial=''){
  try{return localStorage.getItem('leafmark.ai.'+key)??initial}catch{return initial}
}
function save(key:string,value:string){
  try{localStorage.setItem('leafmark.ai.'+key,value)}catch{toast('Не удалось сохранить настройку')}
}
function selector(body:HTMLElement,title:string,key:string,options:string[][]){
  const label=make('label',body,'review-field',title)
  const s=make('select',label)
  for(const [value,name] of options)s.add(new Option(name,value))
  s.value=read(key,options[0][0])
  if(s.selectedIndex<0)s.selectedIndex=0
  s.onchange=()=>save(key,s.value)
}
function section(body:HTMLElement,title:string){
  const box=make('div',body,'review-item')
  make('strong',box,'',title)
  return box
}
let downloadNote=''
export function aiSettings(body:HTMLElement){
  const local=section(body,'На компьютере · GigaChat 3.1 Lightning')
  const note=info(local,'Проверяем наличие модели…')
  const progress=make('progress',local)
  progress.hidden=true
  const localActions=make('div',local,'review-row')
  const msg=info(local,'')
  const api=section(body,'Через интернет · PlusVibeAPI')
  const apiChoices=make('div',api,'review-selects')
  selector(apiChoices,'Модель API','provider',[['flash','DeepSeek V4.1 Flash'],['pro','DeepSeek V4 Pro']])
  selector(apiChoices,'Задача для API','cloud',tasks)
  const line=make('div',api,'review-row')
  const input=make('input',line)
  input.type='password';input.autocomplete='off'
  input.placeholder='Ключ PlusVibeAPI'
  input.setAttribute('aria-label',input.placeholder)
  const keyMessage=info(api,'')
  async function setKey(key:string){
    try{
      await invoke('ai_key',{key})
      input.value=''
      keyMessage.textContent=key?'Ключ сохранён в Windows.':'Ключ удалён.'
      await update()
    }catch(e){keyMessage.textContent=String(e)}
  }
  action(line,'Сохранить ключ',()=>{
    if(!input.value.trim()){keyMessage.textContent='Сначала введите ключ.';return}
    setKey(input.value.trim())
  },'review-choice')
  const del=action(line,'Удалить ключ',()=>{if(confirm('Удалить ключ из хранилища Windows?'))setKey('')})
  del.hidden=true
  info(api,'Только команда «Проверить через API» отправляет выделение или текущий абзац и дополнительные указания в PlusVibeAPI. Запрос платный, без повторного подтверждения.')
  selector(local,'Задача для GigaChat','local',tasks)
  const label=make('label',body,'review-field','Дополнительные указания для обеих моделей')
  const custom=make('textarea',label)
  custom.maxLength=500;custom.rows=2;custom.value=read('custom')
  custom.placeholder='Например, сохрани разговорный стиль'
  custom.oninput=()=>save('custom',custom.value)
  let timer=0,seq=0
  const display=(s:Status)=>{
    const pct=Math.floor(100*s.bytes/s.size)
    progress.hidden=!s.busy
    progress.max=s.size;progress.value=s.bytes
    note.textContent=s.ready?'Модель Q6 готова. После 5 минут простоя память освобождается.':
      s.busy?(pct===100?'Проверяем контрольную сумму…':'Загрузка модели · '+pct+' %'):
      'Q6 · 8,8 ГБ с Hugging Face. После загрузки работает без интернета.'
    msg.textContent=downloadNote
    input.placeholder=s.key?'Новый ключ для замены':'Ключ PlusVibeAPI'
    del.hidden=!s.key
    localActions.replaceChildren()
    const run=async(cmd:string)=>{
      downloadNote=''
      localActions.inert=true
      if(cmd==='ai_download')timer=window.setTimeout(update,450)
      try{await invoke(cmd)}catch(e){downloadNote=String(e)}
      finally{localActions.inert=false;update()}
    }
    if(s.busy)action(localActions,'Приостановить',()=>run('ai_pause'))
    else{
      if(!s.ready)action(localActions,s.bytes?'Продолжить · '+pct+' %':'Скачать модель',()=>run('ai_download'),'review-choice')
      if(s.ready||s.bytes)action(localActions,'Удалить модель',()=>{
        if(confirm('Удалить локальную модель и файлы незавершённой загрузки?'))run('ai_remove')
      })
    }
  }
  async function update(){
    clearTimeout(timer)
    if(!body.isConnected)return
    const id=++seq
    try{
      const s:Status=await invoke('ai_status')
      if(id!==seq||!body.isConnected)return
      localActions.inert=false
      display(s)
      if(s.busy)timer=window.setTimeout(update,900)
    }catch(e){note.textContent=String(e)}
  }
  update()
}

// Without a selection send only the paragraph at the caret, never the entire tab by default.
function fragment(t:any){
  const {doc,selection}=t.view.state
  const r=selection.main
  let {from,to}=r
  if(r.empty){
    const line=doc.lineAt(from)
    from=line.from;to=line.to
    const row=t.rows[line.number-1]
    if(row?.kind==='p'&&line.text.trim()){
      for(let i=line.number-1;i>=1&&t.rows[i-1]?.kind==='p'&&doc.line(i).text.trim();i--)from=doc.line(i).from
      for(let i=line.number+1;i<=doc.lines&&t.rows[i-1]?.kind==='p'&&doc.line(i).text.trim();i++)to=doc.line(i).to
    }
  }
  return {from,to,text:doc.sliceString(from,to),scope:r.empty?'Текущий абзац':'Выделенный текст'}
}
export function aiButtons(body:HTMLElement,t:any){
  const preview=fragment(t)
  const block=make('div',body,'review-intro')
  make('strong',block,'',preview.scope+' · '+preview.text.length+' симв.')
  const bar=make('div',block,'review-row')
  action(bar,'GigaChat · F6',()=>aiReview(t,false),'lm-primary')
  action(bar,'Проверить через API',()=>aiReview(t,true),'review-choice')
  info(block,'API отправляет фрагмент в PlusVibeAPI за плату. GigaChat работает локально.')
}
let pending=false
export async function aiReview(t:any,cloud:boolean){
  if(pending)return toast('Дождитесь окончания предыдущей проверки.')
  const {from,text,scope}=fragment(t)
  const version=t.revision
  const pro=read('provider')==='pro'
  const model=cloud?(pro?'DeepSeek V4 Pro':'DeepSeek V4.1 Flash'):'GigaChat 3.1 Lightning'
  const body=page(model)
  const limit=cloud?60000:6000
  const task=read(cloud?'cloud':'local','smooth')
  info(body,(cloud?'PlusVibeAPI':'На компьютере')+' · '+scope+' · '+text.length+' симв.')
  if(!text.trim()){info(body,'Выделите фрагмент или поставьте курсор в абзац.');return}
  if(text.length>limit){info(body,'Выделите не более '+limit.toLocaleString('ru-RU')+' символов. Текст не отправлен.');return}
  const loading=info(body,'Проверяем настройки…')
  loading.setAttribute('role','status')
  pending=true
  try{
    const status:Status=await invoke('ai_status')
    if(!body.isConnected||t.revision!==version)return
    if(cloud?!status.key:!status.ready){
      loading.textContent=cloud?'Добавьте ключ PlusVibeAPI.':'Сначала скачайте GigaChat Q6 (8,8 ГБ).'
      action(body,'Открыть настройки ИИ',preferences,'lm-primary')
      return
    }
    loading.textContent=cloud?'Ожидаем ответ PlusVibeAPI…':'Проверяем на этом компьютере. Первый запуск может занять несколько минут…'
    const args={text,task,custom:read('custom')}
    const hint=info(body,'При закрытии окна результат не появится. Начатый запрос продолжится.')
    hint.classList.add('review-pending')
    const edits:Edit[]=await (cloud?invoke('ai_cloud',{...args,pro}):invoke('ai_local',args))
    if(!body.isConnected)return
    hint.remove()
    if(!M.tabs.includes(t)||version!==t.revision){loading.textContent='Текст изменился. Запустите проверку повторно.';return}
    loading.textContent=edits.length?'Предложения · '+edits.length:'Модель не предложила правок.'
    if(!cloud&&task==='logic')info(body,'Локальная модель может пропускать противоречия и ошибки в датах. Сверьте выводы с текстом.')
    const skip=exclusionRanges(t.view.state.doc.toString())
    let current=version
    const accepted:{start:number;end:number;delta:number}[]=[]
    for(const e of edits){
      const offset=text.indexOf(e.before)
      const start=from+offset,end=start+e.before.length
      const item=make('div',body,'review-item')
      make('div',item,'review-before',e.before)
      if(e.after&&e.after!==e.before)make('div',item,'review-after',e.after)
      info(item,e.why)
      const actions=make('div',item,'review-row')
      if(e.after&&e.before.trim()&&e.before!==e.after){
        if(offset<0||text.indexOf(e.before,offset+1)>=0||skip.some(s=>s.from<end&&s.to>start)){
          info(item,'Точной однозначной цитаты без разметки нет. Правка доступна только вручную.')
        }else action(actions,'Применить',()=>{
          if(accepted.some(a=>a.start<end&&start<a.end)){
            info(item,'Этот фрагмент уже исправлен. Повторите проверку.');actions.remove();return
          }
          const shift=accepted.reduce((n,a)=>n+(a.end<=start?a.delta:0),0)
          const after=e.after.replace(/\r\n?/g,'\n')
          if(applyOne(t,current,start+shift,e.before,after)){
            accepted.push({start,end,delta:after.length-e.before.length})
            current=t.revision;actions.remove();info(item,'Применено · Ctrl+Z для отмены в редакторе')
          }
        },'lm-primary')
      }
      action(actions,'Пропустить',()=>item.remove())
    }
  }catch(e){
    body.querySelector('.review-pending')?.remove()
    loading.textContent=String(e)
    action(body,'Настройки ИИ',preferences)
  }finally{pending=false}
}
