import {icon} from './icons'
import {M, $, make, native, invoke, toast} from './editor'
import {exclusionRanges} from './spell-core'
import {markGrammar, markSuggestion, replaceRange} from './engine'
import {aiSettings, aiReview, renderAI, aiStatus, initAI} from './ai-ui'

declare const __LEAF_AI__:boolean
export const withAI=typeof __LEAF_AI__!=='undefined'&&__LEAF_AI__
type Finding={from:number;to:number;message:string;options:string[];rule:string}
type Command=[string,string,()=>void]

function automatic(){
  try{return localStorage.getItem('leafmark.grammar')!=='off'}catch{return true}
}
export function action(parent:HTMLElement,label:string,fn:()=>void,cls=''){
  const button=make('button',parent,cls,label)
  button.type='button'
  button.onclick=fn
  return button
}
export function info(parent:HTMLElement,label:string){
  return make('p',parent,'lm-info',label)
}
export function page(title:string):HTMLElement{
  const dialog=$('#review')
  $('#reviewTitle').textContent=title
  const wrapper=$('#reviewBody')
  wrapper.replaceChildren()
  wrapper.scrollTop=0
  const body=make('div',wrapper)
  if(!dialog.open)dialog.showModal()
  $('#reviewClose').focus({preventScroll:true})
  return body
}

export function reviewStatus(t:any){
  if(withAI&&native)aiStatus(t)
  if(!native||M.cur!==t)return
  refreshInspector(t,'grammar')
  const b=$('#grammarStatus')
  b.hidden=t.read
  const count=t.findings?.length||0
  b.textContent=t.checkError?'Грамматика ⚠':t.checking?'Грамматика…':count?'Грамматика · '+count:'Грамматика'
  b.title=t.checkError||'Грамматика и подсказки'
  b.classList.toggle('has-findings',count>0)
}

export function clearReview(t:any){
  clearTimeout(t.grammarTimer)
  t.checkSeq=(t.checkSeq||0)+1
  t.findings=[]
  t.grammarCache=null
  t.checkedRevision=null
  t.checkError=''
  t.checking=false
}
export function scheduleGrammar(t:any,edited=false){
  if(!native)return
  if(edited){
    t.checkSeq=(t.checkSeq||0)+1
    t.findings=[];t.checking=false;t.checkError=''
    reviewStatus(t)
  }
  clearTimeout(t.grammarTimer)
  if(!automatic()||!edited&&(t.checkedRevision===t.revision||t.checking))return
  t.grammarTimer=setTimeout(()=>{
    if(M.panes.includes(t)&&M.tabs.includes(t))check(t)
  },1300)
}

// Preserve newlines and UTF-16 offsets when masking code, links and markup.
function mask(source:string,skip:ReturnType<typeof exclusionRanges>){
  let start=0, result=''
  for(const s of skip){
    result+=source.slice(start,s.from)+source.slice(s.from,s.to).replace(/[^\n]/g,' ')
    start=s.to
  }
  return result+source.slice(start)
}
function extraRule(text:string):Finding[]{
  const results:Finding[]=[]
  // Narrow, high-confidence construction. Do not flag "хочу нравиться".
  const re=/(?:^|[.!?]\s+|\n)[ \t]*(?:мне|нам|ему|ей|им|тебе|вам)\s+(нравиться)(?=[ \t]+(?:эт(?:а|о|от)|как|что|когда|мой|моя|моё|твой|твоя|твоё)(?!\p{L}))/giu
  for(const m of text.matchAll(re)){
    const to=m.index!+m[0].length
    results.push({from:to-m[1].length,to,options:['нравится'],rule:'LM_LIKES',
      message:'Здесь глагол отвечает на вопрос «что делает?» и пишется без мягкого знака.'})
  }
  return results
}
async function check(t:any){
  clearTimeout(t.grammarTimer)
  const seq=t.checkSeq=(t.checkSeq||0)+1
  const valid=()=>seq===t.checkSeq&&M.tabs.includes(t)
  t.checking=true;t.checkError='';reviewStatus(t)
  try{
    const source=t.view.state.doc.toString()
    const skip=exclusionRanges(source)
    const clean=mask(source,skip)
    const cache=new Map<string,Finding[]>()
    const list=extraRule(clean)
    for(let start=0;start<clean.length;){
      let end=Math.min(start+6000,clean.length)
      if(end<clean.length){
        const split=clean.lastIndexOf('\n',end-1)
        if(split>=start)end=split+1
        else if(/[\uDC00-\uDFFF]/.test(clean[end]))end--
      }
      const chunk=clean.slice(start,end)
      if(/[А-Яа-яЁё]/.test(chunk)){
        const part:Finding[]=cache.get(chunk)??t.grammarCache?.get(chunk)??await invoke('grammar',{text:chunk})
        if(!valid())return
        if(!Array.isArray(part))throw Error('LanguageTool недоступен')
        cache.set(chunk,part)
        for(const issue of part){
          const from=start+issue.from,to=start+issue.to
          if(from>=start&&to>from&&to<=end&&!skip.some(s=>s.from<to&&s.to>from)){
            list.push({...issue,from,to})
          }
        }
      }
      start=end
    }
    t.grammarCache=cache
    t.checkedRevision=t.revision
    t.findings=list.sort((a,b)=>a.from-b.from)
    markGrammar(t.view,t.findings)
  }catch(e){if(valid())t.checkError=String(e)}
  finally{if(valid()){t.checking=false;reviewStatus(t)}}
}
export function reviewContext(t:any,event:MouseEvent){
  const node=event.target instanceof Element&&event.target.closest<HTMLElement>('[data-finding]')
  if(!node||t.read||!native)return
  const item=t.findings?.[Number(node.dataset.finding)]
  if(!item)return
  event.preventDefault()
  event.stopPropagation()
  grammarItems(t,page('Грамматика'),item)
}

export function applyOne(t:any,version:number,from:number,before:string,after:string){
  if(t.read||t.revision!==version||!M.tabs.includes(t)||t.view.state.sliceDoc(from,from+before.length)!==before){
    toast('Текст изменился. Повторите проверку.')
    return false
  }
  return replaceRange(t,from,from+before.length,after)
}

type Panel='ai'|'grammar'
let panel:Panel=withAI?'ai':'grammar'
let shown:any
let pending=false

// After an editor update we can safely dispatch highlight effects. Combine
// bursts of grammar/AI status updates and always render the active file.
export function refreshInspector(t:any,source?:Panel){
 if(!native||M.cur!==t)return
 const dock=$('#inspector')
 $('#checkText').hidden=t.read
 if(t.read&&!dock.hidden)closeInspector()
 if(dock.hidden||(shown===t&&source&&source!==panel)||pending)return
 pending=true
 queueMicrotask(()=>{
  pending=false
  if(dock.hidden||M.cur.read)return
  const t=M.cur
  const body=$('#inspectContent'),foot=$('#inspectFoot')
  const same=shown===t&&dock.dataset.page===panel
  const scroll=same?body.scrollTop:0
  if(shown&&shown!==t&&M.tabs.includes(shown))markSuggestion(shown.view)
  shown=t
  dock.dataset.page=panel
  body.replaceChildren();foot.replaceChildren()
  $('#aiTab').setAttribute('aria-pressed',String(panel==='ai'))
  $('#grammarTab').setAttribute('aria-pressed',String(panel==='grammar'))
  if(withAI){
   const count=t.aiJob?.edits.filter((e:any)=>!e.done).length
   $('#aiTab span').textContent=count||''
  }
  if(withAI&&panel==='ai')renderAI(t,body,foot)
  else{
   markSuggestion(t.view)
   renderGrammar(t,body,foot)
  }
  body.scrollTop=scroll
 })
}
function closeInspector(){
 $('#inspector').hidden=true
 $('#checkText').setAttribute('aria-expanded','false')
 if(shown&&M.tabs.includes(shown))markSuggestion(shown.view)
 shown=undefined
}
export function openInspector(which:Panel=panel){
 if(!native||M.cur.read)return
 panel=which
 $('#inspector').hidden=false
 $('#checkText').setAttribute('aria-expanded','true')
 refreshInspector(M.cur)
 if(panel==='grammar'&&!M.cur.checking&&M.cur.checkedRevision!==M.cur.revision)check(M.cur)
}
export function scopeLine(parent:HTMLElement,label:string,done:boolean,navigate?:(direction:number)=>void){
 const row=make('div',parent,'scopeLine')
 row.append(icon(done?'circle-check':'file-text'))
 make('span',row,'',label).setAttribute('role','status')
 if(navigate)for(const d of [-1,1]){
  const b=action(row,'',()=>navigate(d))
  b.title=d<0?'Предыдущее замечание':'Следующее замечание'
  b.setAttribute('aria-label',b.title)
  b.append(icon(d<0?'chevron-up':'chevron-down'))
 }
 return row
}
function grammarItems(t:any,body:HTMLElement,only?:Finding){
 const version=t.revision
 for(const issue of only?[only]:t.findings||[]){
  const row=make('div',body,'review-item')
  const before=t.view.state.sliceDoc(issue.from,issue.to)
  make('strong',row,'',before)
  info(row,issue.message)
  const bar=make('div',row,'review-row')
  for(const choice of issue.options){
   action(bar,choice||'Удалить',()=>{
    if(applyOne(t,version,issue.from,before,choice)){
     if(only)$('#review').close()
     t.view.focus()
    }
   },'review-choice')
  }
  action(bar,'К тексту',()=>{
   if(only)$('#review').close()
   if(t.revision===version)t.view.dispatch({selection:{anchor:issue.from,head:issue.to},scrollIntoView:true})
   t.view.focus()
  })
  action(bar,'Пропустить',()=>{
   t.findings=t.findings.filter((f:Finding)=>f!==issue)
   markGrammar(t.view,t.findings);reviewStatus(t)
   if(only)$('#review').close()
  })
 }
}
function renderGrammar(t:any,body:HTMLElement,foot:HTMLElement){
 const checked=t.checkedRevision===t.revision
 const label=t.checking?'Проверяем грамматику…':t.checkError?'Ошибка проверки':checked?'Весь документ проверен':'Текст ещё не проверен'
 scopeLine(body,label,checked&&!t.checkError)
 if(t.checkError)info(body,t.checkError)
 else if(checked&&!t.findings?.length)info(body,'Замечаний по грамматике нет.')
 else if(!checked&&!t.checking)info(body,'LanguageTool проверяет русский текст на этом устройстве.')
 grammarItems(t,body)
 const run=action(foot,checked?'Проверить снова':'Проверить грамматику',()=>check(t),'runCheck')
 run.disabled=t.checking
 run.prepend(icon('refresh-cw'))
 make('kbd',run,'',withAI?'Shift+F6':'F6')
}

export function preferences(){
  const body=page(withAI?'Грамматика и ИИ':'Грамматика')
  const line=make('label',body,'review-toggle')
  const auto=make('input',line)
  auto.type='checkbox';auto.checked=automatic()
  make('span',line,'','Проверять грамматику после паузы')
  auto.onchange=()=>{
    try{localStorage.setItem('leafmark.grammar',auto.checked?'on':'off')}
    catch{auto.checked=automatic();info(body,'Не удалось сохранить настройку.');return}
    for(const t of M.tabs){
      clearReview(t);markGrammar(t.view,[])
      if(auto.checked)scheduleGrammar(t)
    }
    reviewStatus(M.cur)
  }
  info(body,'LanguageTool работает локально с русским текстом. Синие подчёркивания открываются правой кнопкой мыши. Параметры этого окна сохраняются сразу.')
  if(withAI)aiSettings(body)
}
export function runCheck(grammarOnly:boolean){
  if(M.cur.read)return toast('Для проверки перейдите в режим редактирования.')
  if(withAI&&!grammarOnly)aiReview(M.cur,true)
  else openInspector('grammar')
}
export function reviewCommands():Command[]{
  if(!native)return []
  const list:Command[]=[]
  if(!M.cur.read){
    list.push(['Проверка текста · грамматика',withAI?'Shift+F6':'F6',()=>openInspector('grammar')])
    if(withAI)list.push(['Проверить через API','F6',()=>aiReview(M.cur,true)],
      ['Проверить локально · GigaChat','',()=>aiReview(M.cur,false)])
  }
  list.push([withAI?'Настройки ИИ и грамматики':'Настройки грамматики','',preferences])
  return list
}
export function initReview(){
  if(!native)return
  if(withAI){initAI();$('#aiTab').hidden=false}
  $('#checkText').onclick=()=>$('#inspector').hidden?openInspector():closeInspector()
  $('#aiTab').onclick=()=>openInspector('ai')
  $('#grammarTab').onclick=()=>openInspector('grammar')
  $('#closeInspector').onclick=closeInspector
  $('#inspectSettings').onclick=preferences
  document.addEventListener('keydown',e=>{
   if(!document.body.classList.contains('lm-focus')&&e.key==='Escape'&&!e.defaultPrevented&&!$('dialog[open]')&&!$('#inspector').hidden)closeInspector()
  })
  $('#reviewClose').onclick=()=>$('#review').close()
  $('#review').addEventListener('close',()=>{if(!$('#review').open)$('#reviewBody').replaceChildren()})
  $('#reviewPrefs').textContent=withAI?'Грамматика и ИИ…':'Грамматика…'
  $('#reviewPrefs').hidden=false
  $('#reviewPrefs').onclick=preferences
  $('#grammarStatus').onclick=()=>openInspector('grammar')
  reviewStatus(M.cur)
}
