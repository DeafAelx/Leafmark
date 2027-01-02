import {icon} from './icons'
import {markSuggestion} from './engine'
import {Channel} from '@tauri-apps/api/core'
import {M, $, make, invoke, toast} from './editor'
import {action, applyOne, info, openInspector, preferences, refreshInspector, scopeLine} from './review'
import {exclusionRanges} from './spell-core'

type Edit={before:string;after:string;why:string}
type Status={ready:boolean;busy:boolean;bytes:number;size:number}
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
type Profile={endpoint:string;protocol:string;model:string;models:string[];stream:boolean}
function profiles():Profile[]{
  try{
    const list=JSON.parse(read('profiles','[]'))
    return list.filter((p:Profile)=>p.endpoint&&p.protocol&&Array.isArray(p.models))
  }catch{return []}
}
// The first entry is the active connection. Only public settings go into the webview store.
function connection(body:HTMLElement){
  const api=section(body,'Проверка через API · F6')
  let list=profiles()
  const profile=make('select',make('label',api,'review-field','Подключение'))
  const url=make('input',make('label',api,'review-field','Адрес API'))
  url.type='url';url.placeholder='https://example.com/v1';url.spellcheck=false
  const fields=make('div',api,'review-selects')
  const protocol=make('select',make('label',fields,'review-field','Формат API'))
  protocol.add(new Option('Как у OpenAI','openai'))
  protocol.add(new Option('Anthropic Messages','anthropic'))
  const secret=make('input',make('label',fields,'review-field','Ключ API'))
  secret.type='password';secret.autocomplete='off'
  const controls=make('div',api,'review-row')
  const connect=action(controls,'Подключить',()=>configure('connect'),'lm-primary')
  const remove=action(controls,'Удалить подключение',()=>configure('remove'))
  const note=info(api,'')
  note.setAttribute('role','status')
  const models=make('select',make('label',api,'review-field','Модель API'))
  const manual=make('div',api,'review-row')
  const id=make('input',manual)
  id.placeholder='Идентификатор модели';id.setAttribute('aria-label',id.placeholder);id.spellcheck=false
  action(manual,'Сохранить вручную',()=>configure('manual'),'review-choice')
  const options=make('label',api,'review-toggle')
  const stream=make('input',options)
  stream.type='checkbox'
  make('span',options,'','Потоковый ответ для подробного статуса')
  selector(api,'Задача для API','cloud',tasks)
  info(api,'F6 отправляет выделение или весь документ на выбранный сервер без подтверждения. Запросы могут быть платными. Подключение запрашивает только список моделей.')
  function persist(p:Profile){
    list=[p,...list.filter(x=>x.endpoint!==p.endpoint||x.protocol!==p.protocol)]
    save('profiles',JSON.stringify(list))
  }
  function show(p?:Profile){
    profile.replaceChildren()
    list.forEach((v,i)=>profile.add(new Option(v.endpoint+' · '+(v.protocol==='anthropic'?'Anthropic':'OpenAI'),String(i))))
    profile.add(new Option('Добавить подключение…','new'))
    profile.value=p?String(list.indexOf(p)):'new'
    profile.parentElement!.hidden=!list.length
    url.value=p?.endpoint||''
    protocol.value=p?.protocol||'openai'
    stream.checked=p?.stream??true
    secret.value=''
    secret.placeholder=p?'Пусто — без замены':'Если нужен для доступа'
    note.textContent=''
    remove.hidden=!p
    connect.textContent=p?'Обновить модели':'Подключить'
    models.replaceChildren(new Option('Выберите модель',''))
    for(const name of p?.models||[])models.add(new Option(name,name))
    models.add(new Option('Ввести вручную…',''))
    models.parentElement!.hidden=!p?.models.length
    const known=p?.models.includes(p.model)
    if(known)models.value=p!.model
    else if(p?.model)models.selectedIndex=models.length-1
    id.value=known?'':p?.model||''
    manual.hidden=!!p?.models.length&&models.selectedIndex!==models.length-1
    models.onchange=()=>{
      manual.hidden=models.selectedIndex!==models.length-1
      if(p&&models.value){p.model=models.value;persist(p);note.textContent=''}
    }
    stream.onchange=()=>{if(p){p.stream=stream.checked;persist(p)}}
  }
  profile.onchange=()=>{
    const p=list[Number(profile.value)]
    if(p)persist(p)
    show(p)
  }
  // Never send a typed key to a different address after switching servers.
  function changed(){
    const value=url.value,format=protocol.value
    if(!remove.hidden){show();url.value=value;protocol.value=format}
    secret.value=''
  }
  url.oninput=protocol.onchange=changed
  async function configure(mode:'connect'|'manual'|'remove'){
    const endpoint=url.value.trim()
    const model=id.value.trim()
    if(!endpoint){note.textContent='Укажите адрес API.';return}
    if(mode==='manual'&&!model){note.textContent='Укажите идентификатор модели.';return}
    if(mode==='remove'&&!confirm('Удалить подключение и его ключ из хранилища Windows?'))return
    const args={endpoint,protocol:protocol.value,key:mode==='remove'?'':secret.value.trim()||null}
    api.inert=true
    note.textContent=mode==='connect'?'Запрашиваем список моделей…':'Сохраняем…'
    try{
      const data=mode==='connect'?await invoke('ai_models',args):{endpoint:await invoke('ai_credential',args)}
      const previous=list.find(x=>x.endpoint===data.endpoint&&x.protocol===args.protocol)
      if(mode==='remove'){
        list=list.filter(x=>x!==previous)
        save('profiles',JSON.stringify(list));show(list[0])
        return
      }
      const names:string[]=data.models??previous?.models??[]
      const selected=mode==='manual'?model:previous&&names.includes(previous.model)?previous.model:names.length===1?names[0]:''
      const p={endpoint:data.endpoint,protocol:args.protocol,model:selected,models:names,stream:stream.checked}
      persist(p);show(p)
      note.textContent=mode==='manual'?'Модель сохранена.':'Доступно моделей — '+names.length+(selected?'':' · выберите модель')
    }catch(error){
      note.textContent=String(error)
      if(mode==='connect')manual.hidden=false
    }finally{api.inert=false}
  }
  show(list[0])
}
let downloadNote=''
export function aiSettings(body:HTMLElement){
  connection(body)
  const label=make('label',body,'review-field','Дополнительные указания для всех моделей')
  const custom=make('textarea',label)
  custom.maxLength=500;custom.rows=2;custom.value=read('custom')
  custom.placeholder='Например, сохрани разговорный стиль'
  custom.oninput=()=>save('custom',custom.value)
  const local=make('details',body,'review-item')
  make('summary',local,'','Локальная проверка · GigaChat 3.1 Lightning')
  const note=info(local,'Проверяем наличие модели…')
  const progress=make('progress',local)
  progress.hidden=true
  const localActions=make('div',local,'review-row')
  const msg=info(local,'')
  selector(local,'Задача для GigaChat','local',tasks)
  let timer=0,seq=0
  const display=(s:Status)=>{
    const pct=Math.floor(100*s.bytes/s.size)
    progress.hidden=!s.busy
    progress.max=s.size;progress.value=s.bytes
    note.textContent=s.ready?'Модель Q6 готова. После 5 минут простоя память освобождается.':
      s.busy?(pct===100?'Проверяем контрольную сумму…':'Загрузка модели · '+pct+' %'):
      'Q6 · 8,8 ГБ с Hugging Face. После загрузки работает без интернета.'
    msg.textContent=downloadNote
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

type Part={from:number;text:string}
type Suggestion=Edit&{start:number;end:number;manual:boolean;done?:'accepted'|'skipped'}
type Job={
  revision:number;scope:string;size:number;profile?:Profile;task:string;custom:string
  parts:Part[];index:number;phase:string;error:string;pause:boolean;applying:boolean
  edits:Suggestion[];skip:ReturnType<typeof exclusionRanges>
  active?:number
}
const phases:Record<string,string>={
  preparing:'Подготовка',loading:'Загружает модель',waiting:'Ждёт ответа',thinking:'Думает',
  writing:'Пишет ответ',receiving:'Получает ответ',validating:'Сверяет правки',
  paused:'Пауза',failed:'Ошибка',done:'Готово',stale:'Текст изменился'
}
function scope(t:any){
  const {doc,selection:{main:r}}=t.view.state
  return r.empty?{from:0,to:doc.length,scope:'Весь документ'}:{from:r.from,to:r.to,scope:'Выделенный текст'}
}
// Offsets always refer to the unmodified CodeMirror document (UTF-16, LF).
function split(part:Part,limit:number){
  const parts:Part[]=[]
  const {text,from}=part
  for(let i=0;i<text.length;){
    let end=Math.min(text.length,i+limit)
    if(end<text.length){
      const segment=text.slice(i,end)
      const floor=limit*0.55
      const boundary=[segment.lastIndexOf('\n\n'),segment.lastIndexOf('\n'),segment.lastIndexOf('. '),segment.lastIndexOf(' ')].find(n=>n>=floor)
      if(boundary!==undefined)end=i+boundary+1
      if(/[\uDC00-\uDFFF]/.test(text[end]))end--
    }
    const chunk=text.slice(i,end)
    if(chunk.trim())parts.push({from:from+i,text:chunk})
    i=end
  }
  return parts
}
function remaining(j:Job){return j.edits.filter(e=>!e.done)}
function running(j:Job){return !['done','paused','stale','failed'].includes(j.phase)}
function summary(j:Job){
  const total=j.parts.length
  const label=phases[j.phase]
  if(j.phase==='done')return label+' · правок '+remaining(j).length
  if(j.phase==='stale')return label
  return label+' '+(j.index+1)+'/'+total
}
function current(t:any,j:Job){
  return t.aiJob===j&&M.tabs.includes(t)&&t.revision===j.revision
}
export function aiStatus(t:any){
  const j:Job|undefined=t.aiJob
  if(j&&!j.applying&&j.revision!==t.revision&&j.phase!=='stale'){
    j.phase='stale';j.parts=[];j.edits=[];j.skip=[];j.error='';refreshInspector(t,'ai')
  }
  if(j)t.tab.dataset.ai=running(j)?'busy':j.phase
  else delete t.tab.dataset.ai
  const status=$('#aiStatus')
  if(!status||M.cur!==t)return
  status.hidden=t.read
  status.textContent=j?'ИИ · '+summary(j):'ИИ · Ожидает'
  status.prepend(icon('sparkles'))
  status.title=j?(j.profile?.model||'GigaChat')+' · '+j.scope+' · '+(j.error||summary(j)):'Настроить ИИ. F6 — проверка через API'
  status.classList.toggle('has-findings',!!j&&j.phase!=='stale'&&(running(j)||j.phase==='failed'||remaining(j).length>0))
}
export function initAI(){
  const button=make('button',$('#statusBar'))
  button.id='aiStatus'
  button.onclick=()=>openInspector('ai')
  $('#grammarStatus').after(button)
}
function update(t:any,j:Job){
 if(t.aiJob!==j)return
 aiStatus(t)
 refreshInspector(t,'ai')
}

// Accepted edits move subsequent quotes. Ambiguous or overlapping locations
// must never be highlighted as an exact match or applied automatically.
function location(t:any,j:Job,e:Suggestion){
 if(e.manual||!current(t,j))return
 let from=e.start
 for(const a of j.edits){
  if(a.done!=='accepted')continue
  if(a.start<e.end&&e.start<a.end)return
  if(a.end<=e.start)from+=a.after.length-a.before.length
 }
 const to=from+e.before.length
 if(t.view.state.sliceDoc(from,to)===e.before)return {from,to}
}
function category(task:string,e:Suggestion){
 if(task==='logic')return ['lightbulb','Логика']
 if(task==='correct')return ['spell-check','Исправление']
 if(task==='short')return ['scissors','Краткость']
 if(e.after&&e.before.startsWith(e.after+' ')&&!e.before.slice(e.after.length+1).includes(' '))return ['scissors','Лишнее слово']
 return e.after?['feather','Стиль']:['lightbulb','Ясность']
}
export function renderAI(t:any,body:HTMLElement,foot:HTMLElement){
 const j:Job|undefined=t.aiJob
 markSuggestion(t.view)
 if(!j||!running(j)){
  const p=profiles()[0]
  const button=action(foot,j?.phase==='done'&&j.profile?'Проверить снова через API':'Проверить через API',()=>aiReview(t,true),'runCheck')
  button.title=p?.model?p.model+' · '+p.endpoint:'Выбрать сервер и модель'
  button.prepend(icon('refresh-cw'))
  make('kbd',button,'','F6').setAttribute('aria-hidden','true')
  action(foot,'GigaChat · локально',()=>aiReview(t,false),'localRun')
 }
 if(!j||j.phase==='stale'){
  const p=profiles()[0]
  scopeLine(body,j?'Текст изменился':'Проверка по запросу',false)
  info(body,'Выделите фрагмент для проверки или оставьте курсор в тексте, чтобы проверить весь документ.')
  if(p?.model)info(body,'При проверке через API текст будет отправлен на '+p.endpoint+' · '+p.model+'. Запросы могут быть платными.')
  else info(body,'Подключите API и выберите модель в настройках.')
  action(body,'Настройки ИИ',preferences,'review-choice')
  return
 }
 const model=(j.profile?.model||'GigaChat · локально')+' · '+j.scope+' · '+j.size.toLocaleString('ru-RU')+' симв.'
 if(running(j)){
  scopeLine(body,summary(j),false)
  const progress=make('progress',body)
  progress.max=j.parts.length;progress.value=j.index
  info(body,model)
  if(j.parts.length>j.index+1){
   action(foot,j.pause?'Отменить паузу':'Пауза после части',()=>{j.pause=!j.pause;update(t,j)},'runCheck')
   if(j.pause)info(body,'Проверка остановится после текущего запроса.')
  }
  action(foot,'В фон',()=>$('#closeInspector').click())
  return
 }
 const edits=remaining(j)
 const cards:HTMLElement[]=[]
 function select(index:number,scroll:boolean){
  j.active=index
  const edit=edits[index]
  markSuggestion(t.view,edit&&location(t,j!,edit),scroll)
  cards.forEach((card,i)=>{
   const active=index===i
   card.classList.toggle('active',active)
   card.querySelector('button')!.setAttribute('aria-expanded',String(active))
  })
  if(scroll)cards[index]?.scrollIntoView({block:'nearest'})
 }
 const done=j.phase==='done'
 const label=done?j.scope+' проверен':summary(j)
 const row=scopeLine(body,label,done,edits.length?d=>select(((j.active??0)+d+edits.length)%edits.length,true):undefined)
 row.title=model+(j.profile?' · '+j.profile.endpoint:'')
 if(j.error)info(body,j.error)
 if(j.index<j.parts.length){
  const actions=make('div',body,'review-row')
  action(actions,'Продолжить',()=>run(t,j),'lm-primary')
  const part=j.parts[j.index]
  if(part.text.length>500)action(actions,'Разбить и продолжить',()=>{
   j.parts.splice(j.index,1,...split(part,Math.ceil(part.text.length/2)))
   run(t,j)
  })
  action(actions,'Настройки ИИ',preferences)
  info(body,'Проверено частей — '+j.index+'. Продолжение использует исходные сервер и модель.')
 }else if(!edits.length)info(body,j.edits.length?'Все предложения рассмотрены.':'Модель не предложила правок.')
 if(j.task==='logic')info(body,'Сверьте выводы с документом. Модель может пропускать противоречия между разными частями текста.')
 edits.forEach((e,i)=>{
  const card=make('div',body,'suggestion')
  cards.push(card)
  const [symbol,name]=category(j.task,e)
  const header=action(card,'',()=>select(j.active===i?-1:i,true),'cardHead')
  header.append(icon(symbol),document.createTextNode(name),icon('chevron-down'))
  const diff=make('div',card,'diff')
  diff.onclick=()=>select(i,true)
  make('del',diff,'',e.before)
  if(e.after)make('ins',diff,'',e.after)
  const details=make('div',card,'explanation')
  info(details,e.why)
  const range=location(t,j,e)
  if(e.after&&!range)info(details,'Нет однозначной цитаты без защищённой разметки. Правка доступна только вручную.')
  const buttons=make('div',details,'review-row')
  if(e.after&&range)action(buttons,'Применить',()=>{
   j.applying=true
   try{
    if(applyOne(t,j.revision,range.from,e.before,e.after)){
     e.done='accepted';j.revision=t.revision
    }
   }finally{j.applying=false}
   update(t,j)
  },'lm-primary').prepend(icon('check'))
  action(buttons,'Пропустить',()=>{e.done='skipped';update(t,j)})
 })
 select(Math.min(j.active??0,edits.length-1),false)
}
async function run(t:any,j:Job){
  if(!current(t,j))return
  j.error='';j.pause=false
  j.phase='preparing';update(t,j)
  try{
    if(!j.profile){
      const status:Status=await invoke('ai_status')
      if(!current(t,j))return
      if(!status.ready)throw Error('Сначала скачайте GigaChat в настройках ИИ.')
    }
    while(current(t,j)&&j.index<j.parts.length){
      const index=j.index
      const {from,text}=j.parts[index]
      j.phase='waiting';update(t,j)
      const progress=new Channel<string>(phase=>{
        if(current(t,j)&&index===j.index&&running(j)&&phases[phase]){
          j.phase=phase;update(t,j)
        }
      })
      const args={text,task:j.task,custom:j.custom,progress}
      let edits:Edit[]
      if(j.profile){
        const {endpoint,protocol,model,stream}=j.profile
        edits=await invoke('ai_cloud',{...args,endpoint,protocol,model,stream})
      }else edits=await invoke('ai_local',args)
      if(!current(t,j))return
      for(const e of edits){
        const before=e.before.replace(/\r\n?/g,'\n'),after=e.after.replace(/\r\n?/g,'\n')
        const offset=text.indexOf(before)
        const start=from+offset,end=start+before.length
        const manual=!before.trim()||offset<0||text.indexOf(before,offset+1)>=0||j.skip.some(s=>s.from<end&&s.to>start)
        j.edits.push({before,after,why:e.why,start,end,manual})
      }
      j.index++
      if(j.pause)break
    }
    j.phase=j.index===j.parts.length?'done':'paused'
  }catch(e){if(current(t,j)){j.error=String(e);j.phase='failed'}}
  finally{
    if(t.aiJob===j&&M.tabs.includes(t)){
      update(t,j)
      if(current(t,j)&&(M.cur!==t||$('#inspector').hidden))toast(t.label.textContent+' · ИИ · '+summary(j))
    }
  }
}
export function aiReview(t:any,cloud:boolean){
  if(t.aiJob&&running(t.aiJob))return openInspector('ai')
  const profile=cloud?profiles()[0]:undefined
  if(cloud&&!profile?.model){preferences();toast('Подключите API и выберите модель.');return}
  const {from,to,scope:label}=scope(t)
  const doc=t.view.state.doc
  const parts=split({from,text:doc.sliceString(from,to)},cloud?4000:2000)
  if(!parts.length)return toast('Нет текста для проверки.')
  const j:Job={revision:t.revision,scope:label,size:to-from,profile,task:read(cloud?'cloud':'local','smooth'),
    custom:read('custom'),parts,index:0,phase:'preparing',pause:false,edits:[],skip:exclusionRanges(doc.toString()),applying:false,error:''}
  t.aiJob=j
  if($('#review').open)$('#review').close()
  t.view.focus()
  openInspector('ai')
  run(t,j)
}
