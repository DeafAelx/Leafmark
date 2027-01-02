import { reviewCommands, runCheck } from './review'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { M, $, make, native, title, toast, goto, mode, outline, operate, hideFind } from './editor'
import { recomputeLayouts } from './ui-layout'
import { moveBlock, replaceModel, unfoldAll } from './engine'
import { checkpoint, snapshots, clearHistory, enabled, setOption, resumePending } from './recovery'
import { closeSpellMenu, closeTip } from './ui-spell'

function button(parent:HTMLElement,label:string,action:()=>void){
  const b=make('button',parent,'',label)
  b.type='button'
  b.onclick=action
  return b
}
function panel(name:string){
  const dialog=$('#actions')
  $('#actionTitle').textContent=name
  const body=$('#actionBody')
  body.replaceChildren()
  closeSpellMenu()
  closeTip()
  if(!dialog.open)dialog.showModal()
  body.scrollTop=0
  return body
}

let full=false
function focusMode(){return document.body.classList.contains('lm-focus')}
function setFocusMode(active:boolean){
  document.body.classList.toggle('lm-focus',active)
  hideFlyout()
  if(active){
    closeTip();closeSpellMenu()
    if(!M.cur.find.hidden)hideFind(M.cur)
    toast('Esc — выйти из режима концентрации')
  }
  recomputeLayouts()
  for(const t of M.panes)t.view.requestMeasure()
  if(M.cur.read)M.cur.reader.focus({preventScroll:true})
  else M.cur.view.focus()
}
let changing=false
async function focusToggle(screen:boolean){
  if(changing)return
  changing=true
  const exit=focusMode()&&(!screen||full)
  try{
    if(exit&&full){
      if(native)await getCurrentWindow().setFullscreen(false)
      else if(document.fullscreenElement)await document.exitFullscreen()
      full=false
    }else if(!exit&&screen){
      if(native)await getCurrentWindow().setFullscreen(true)
      else await document.documentElement.requestFullscreen()
      full=true
    }
    setFocusMode(!exit)
  }catch{
    if(!exit)setFocusMode(true)
    toast('Не удалось переключить полноэкранный режим. F9 — режим концентрации.')
  }finally{changing=false}
}

function statistics(){
  const t=M.cur
  const selection=t.view.state.sliceDoc(t.view.state.selection.main.from,t.view.state.selection.main.to)
  const selected=!t.read&&selection.length>0
  const text=selected?selection:t.view.state.doc.toString()
  const words=text.match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu)?.length??0
  const body=panel(selected?'Статистика выделения':'Статистика документа')
  const grid=make('div',body,'lm-metrics')
  for(const [name,value] of [['Слов',words],['Символов',Array.from(text).length],['Чтение',Math.ceil(words/200)+' мин']]){
    const cell=make('div',grid)
    make('strong',cell,'',String(value))
    make('span',cell,'',name)
  }
  make('p',body,'lm-info','Подсчёт по тексту Markdown. Время чтения рассчитано для 200 слов в минуту.')
}
function tasks(){
  const t=M.cur,body=panel('Невыполненные задачи')
  const list=make('div',body,'lm-list')
  const refresh=()=>{
    const scroll=body.scrollTop
    list.replaceChildren()
    t.rows.forEach((r:any,i:number)=>{
      if(!r.task||r.done)return
      const row=make('div',list,'lm-task')
      row.style.paddingInlineStart=Math.min(5,Math.round(r.indent/2))*14+'px'
      const check=make('input',row)
      check.type='checkbox'
      check.disabled=t.read&&!t.allowed
      check.setAttribute('aria-label','Выполнить: '+r.body)
      check.onchange=async()=>{
        list.inert=true
        try{await operate(t,'toggle',i)}finally{list.inert=false;refresh()}
      }
      const jump=button(row,r.body||'Без названия',()=>{
        $('#actions').close()
        goto(t,i)
      })
      make('span',jump,'lm-hint','Стр. '+(i+1))
    })
    if(!list.childElementCount)make('p',list,'lm-info','Нет невыполненных задач.')
    body.scrollTop=scroll
  }
  refresh()
}

async function historyView(){
  const t=M.cur,body=panel('История изменений')
  const content=make('div',body)
  if(!enabled('history')){
    make('p',content,'lm-info','Запись истории отключена.')
    button(content,'Настроить',preferences)
    return
  }
  const versions=await snapshots(t)
  if(!content.isConnected||!$('#actions').open)return
  if(!versions.length){
    make('p',content,'lm-info','Предыдущих версий пока нет. Копии создаются при изменении текста и сохранении.')
    return
  }
  const select=make('select',content,'lm-versions')
  select.setAttribute('aria-label','Версия документа')
  versions.forEach((v,i)=>select.add(new Option(new Date(v.time).toLocaleString('ru-RU')+' · '+v.text.length+' симв.',String(i))))
  const preview=make('pre',content,'lm-history')
  const update=()=>{preview.textContent=versions[select.selectedIndex].text;preview.scrollTop=0}
  select.onchange=update;update()
  const restore=button(content,'Восстановить версию',async()=>{
    if(t!==M.cur||t.saving||t.conflict){toast('Завершите сохранение и разрешите конфликт.');return}
    if(!confirm('Заменить текущий текст выбранной версией? Изменение можно отменить через Ctrl+Z.'))return
    const text=versions[select.selectedIndex].text
    $('#actions').close()
    checkpoint(t,t.text)
    if(t.read)await mode(t)
    unfoldAll(t.view)
    replaceModel(t,text,0)
    t.view.focus()
  })
  restore.className='lm-primary'
  make('p',content,'lm-info',title(t)+' · Для сохранённых файлов действует автосохранение.')
}

function preferences(){
  const body=panel('Рабочее пространство')
  const options=[
    ['session','Восстанавливать вкладки и положение курсора','Только сохранённые файлы. В браузере может потребоваться разрешение.'],
    ['history','Хранить историю на этом устройстве','До 20 версий и 2 млн символов на файл для 30 последних документов. Для новых документов — до закрытия вкладки.'],
    ['edge','Показывать оглавление у левого края','Когда оглавление скрыто, подведите мышь к левому краю редактора.']
  ] as const
  for(const [key,name,hint] of options){
    const row=make('label',body,'lm-option')
    const checkbox=make('input',row)
    checkbox.type='checkbox';checkbox.checked=enabled(key)
    const description=make('div',row,'',name)
    make('p',description,'lm-info',hint)
    checkbox.onchange=async()=>{
      try{await setOption(key,checkbox.checked)}
      catch{checkbox.checked=enabled(key);toast('Не удалось сохранить настройку.')}
    }
  }
  const clear=button(body,'Очистить историю всех документов…',async()=>{
    if(!confirm('Удалить все сохранённые версии на этом устройстве? Сами файлы останутся на месте.'))return
    try{await clearHistory();clear.textContent='История очищена';clear.disabled=true}
    catch{clear.textContent='Не удалось очистить историю'}
  })
  clear.className='danger'
}

type Action=[string,string,()=>void]
function palette(){
  const body=panel('Команды')
  const input=make('input',body,'lm-command-search')
  input.type='search';input.placeholder='Найти действие…';input.setAttribute('aria-label','Поиск команд')
  const list=make('div',body,'lm-list')
  const click=(id:string)=>()=>$('#'+id).click()
  const commands:Action[]=[
    [focusMode()?'Выйти из режима концентрации':'Режим концентрации','F9',()=>focusToggle(false)],
    [full?'Выйти из полноэкранного режима':'Концентрация на весь экран','Shift+F9',()=>focusToggle(true)],
    ...reviewCommands(),
    ['История изменений','',historyView],
    ['Невыполненные задачи','',tasks],
    ['Статистика и время чтения','',statistics],
    ['Рабочее пространство','',preferences],
    ['Настройки','Ctrl+,',click('settingsBtn')],
    [$('#mainBar').hidden?'Показать панели':'Скрыть панели','F8',click('toggleBars')],
    [M.side?'Скрыть оглавление':'Закрепить оглавление','',click('side')],
    [$('#landscape').hidden?'Показать пейзаж в оглавлении':'Скрыть пейзаж в оглавлении','',()=>{
      const lake=$('#landscape')
      lake.hidden=!lake.hidden
      try{localStorage.setItem('leafmark.landscape',lake.hidden?'off':'on')}catch{}
    }],
    ['Копировать весь Markdown','Ctrl+Shift+C',click('all')],
    ['Исходник Markdown','',click('source')],
    ['Создать документ','Ctrl+N',click('fresh')],['Открыть файл','Ctrl+O',click('openDoc')],
    ['Сохранить','Ctrl+S',click('save')],['Сохранить копию','Ctrl+Shift+S',click('copy')],
    ['Поиск по документу','Ctrl+F',click('find')],
    [M.cur.read?'Редактировать':'Чтение','',click('mode')],
    ['Сменить тему','',click('theme')],
    [M.panes.length===2?'Одна панель':'Две панели','Ctrl+\\',click('split')],
    ['Переключить орфографию','',click('spellBtn')]
  ]
  if(!M.cur.read)commands.push(['Переместить вверх','Alt+↑',()=>moveBlock(M.cur,-1)],
    ['Переместить вниз','Alt+↓',()=>moveBlock(M.cur,1)],
    ['Развернуть все разделы','Ctrl+Alt+]',()=>unfoldAll(M.cur.view)])
  let index=0
  const highlight=()=>{
    Array.from(list.children).forEach((el:any,i)=>el.classList.toggle('on',i===index))
    list.children[index]?.scrollIntoView({block:'nearest'})
  }
  const refresh=()=>{
    list.replaceChildren()
    const terms=input.value.toLowerCase().trim().split(/\s+/)
    for(const [label,keys,run] of commands){
      if(!terms.every(q=>(label+' '+keys).toLowerCase().includes(q)))continue
      const item=button(list,label,()=>{$('#actions').close();run()})
      if(keys)make('kbd',item,'lm-hint',keys)
    }
    index=0;highlight()
    if(!list.childElementCount)make('p',list,'lm-info','Команда не найдена')
  }
  input.oninput=refresh
  input.onkeydown=(e:KeyboardEvent)=>{
    if(e.key==='Enter'){e.preventDefault();list.querySelector<HTMLButtonElement>('button.on')?.click()}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault()
      const n=list.querySelectorAll('button').length
      if(!n)return
      index=(index+(e.key==='ArrowDown'?1:-1)+n)%n;highlight()
    }
  }
  refresh();input.focus()
}

let edgeTimer=0
function hideFlyout(){
  clearTimeout(edgeTimer)
  edgeTimer=0
  const aside=$('aside')
  aside.classList.remove('lm-flyout')
  aside.hidden=!M.side
}
export function workspaceKeys(e:KeyboardEvent){
  if($('#actions').open)return true
  if(native&&e.key==='F6'&&!e.altKey&&!e.ctrlKey&&!e.metaKey){
    e.preventDefault()
    if(!e.repeat)runCheck(e.shiftKey)
    return true
  }
  if(e.ctrlKey&&e.shiftKey&&!e.altKey&&e.code==='KeyP'){
    e.preventDefault();palette();return true
  }
  const escape=e.key==='Escape'&&focusMode()&&!$('.lm-menu')&&M.cur.find.hidden
  if(escape||(e.key==='F9'&&!e.ctrlKey&&!e.altKey&&!e.metaKey)){
    e.preventDefault()
    if(!e.repeat)focusToggle(!escape&&e.shiftKey)
    return true
  }
  return false
}
export function initWorkspace(){
  $('#commands').onclick=palette
  $('#metrics').onclick=$('#pos').onclick=statistics
  $('#count').onclick=tasks
  $('#resumeTabs').onclick=resumePending
  $('#actionClose').onclick=()=>$('#actions').close()
  $('#actions').onclick=(e:MouseEvent)=>{
    if(e.target!==$('#actions'))return
    const r=$('#actions').getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('#actions').close()
  }
  $('#focusMode').onclick=$('#focusExit').onclick=()=>focusToggle(false)
  document.addEventListener('fullscreenchange',()=>{
    if(full&&!document.fullscreenElement&&!native){full=false;setFocusMode(false)}
  })
  $('#side').addEventListener('click',hideFlyout)
  $('section').addEventListener('pointermove',(e:PointerEvent)=>{
    if(e.pointerType!=='mouse'||e.buttons||focusMode()||M.side||$('aside').classList.contains('lm-flyout'))return
    if(e.clientX>6){clearTimeout(edgeTimer);edgeTimer=0;return}
    if(edgeTimer||!enabled('edge'))return
    edgeTimer=window.setTimeout(()=>{
      edgeTimer=0
      if(M.side||focusMode()||$('dialog[open]'))return
      $('aside').classList.add('lm-flyout')
      $('aside').hidden=false
      outline()
    },180)
  })
  $('section').addEventListener('pointerleave',hideFlyout)
  $('aside').addEventListener('pointerleave',hideFlyout)
  $('#toc').addEventListener('click',hideFlyout)
}
