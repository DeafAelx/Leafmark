/* Орфография в UI: воркер, декорации CodeMirror, статус, F7, подсказки, контекстное меню. */
import {EditorView} from '@codemirror/view'
import {updateSpell, replaceRange, unfoldAll} from './engine'
import {SpellClient} from './spell-client'
import {proseChunks, normalizeKey, type Issue, type Lang} from './spell-core'
import {addWord as dictAddWord} from './spell-dict'
import {savePersonal} from './settings-store'
import {M, $, toast, persistSettings, mode as switchMode} from './editor'
import {docKeyOf, overrideLanguage, persistOverride} from './ui-layout'

const LANG_LABEL:Record<string,string>={'ru-RU':'Русский','en-US':'Английский'}
const LANG_MODE_LABEL:Record<string,string>={auto:'Авто','ru-RU':'Русский','en-US':'Английский',off:'Выкл.'}
const DEBOUNCE=300

/* ===== Состояние вкладки ===== */
export function spellInitTab(t:any){t.ignore=M.newIgnore();t.spellIssues=[];t.spellActive=null;t.spellSeq=0;t.spellState='idle';t.spellTimer=null;t.spellReadMarks=[];t.spellChecked=0}
export function spellResetTab(t:any){clearTimeout(t.spellTimer);t.ignore=M.newIgnore();t.spellIssues=[];t.spellActive=null;t.spellSeq++;t.spellState='idle';t.spellChecked=0;if(t.view){try{updateSpell(t.view,[],null)}catch{/* ignore */}}clearReadMarks(t)}
export function spellDisposeTab(t:any){clearTimeout(t.spellTimer);t.spellSeq++;t.ignore=M.newIgnore();t.spellIssues=[]}

/* ===== Настройки, действующие для вкладки ===== */
export function langModeFor(t:any):'auto'|'ru-RU'|'en-US'|'off'{
 const ov=overrideLanguage(t)
 if(ov&&['auto','ru-RU','en-US','off'].includes(ov))return ov as any
 return M.committed.spellcheck.language
}
export function languagesFor(t:any):Lang[]{
 if(!M.committed.spellcheck.enabled)return []
 const mode=langModeFor(t)
 if(mode==='off')return []
 if(mode==='auto')return [...M.committed.spellcheck.enabledLanguages] as Lang[]
 return [mode as Lang] // явный язык документа работает независимо от общего набора
}
export function spellEnabledFor(t:any):boolean{
 if(!M.committed.spellcheck.enabled)return false
 if(langModeFor(t)==='off')return false
 if(!languagesFor(t).length)return false
 if(t.read&&!M.committed.spellcheck.showInReadMode)return false
 return true
}

/* ===== Запуск и загрузка словарей (одна попытка на сеанс; повтор — из настроек) ===== */
export function startSpell(){
 M.spell={client:new SpellClient(),loaded:false,loading:false,error:null,key:0,loadPromise:null}
 if(!SpellClient.available()){M.spell.error='Локальный движок проверки (Web Worker) недоступен в этом окружении';updateSpellStatus();return}
 if(M.committed.spellcheck.enabled)ensureLoaded()
 updateSpellStatus()
}
export function ensureLoaded():Promise<boolean>{
 const s=M.spell;if(!s||!s.client)return Promise.resolve(false)
 if(s.loaded)return Promise.resolve(true)
 if(s.loading&&s.loadPromise)return s.loadPromise
 s.loading=true;s.error=null;updateSpellStatus()
 s.loadPromise=s.client.load(['ru-RU','en-US']).then((st:any)=>{
  s.loading=false;s.loaded=true
  const okRu=st['ru-RU']==='ready',okEn=st['en-US']==='ready'
  if(!okRu&&!okEn){s.error='Словари недоступны';return false}
  s.error=!okRu?'Словарь русского языка недоступен':!okEn?'Словарь английского языка недоступен':null
  for(const t of M.tabs)spellSchedule(t,0)
  return okRu||okEn
 }).catch((e:any)=>{s.loading=false;s.loaded=false;s.error='Словарь недоступен: '+String(e?.message||e);updateSpellStatus();return false})
 return s.loadPromise
}
export function retryLoad(){const s=M.spell;if(!s)return;if(s.client){s.client.resetLoad()}s.loaded=false;s.error=null;ensureLoaded()}
function readyLangs():Lang[]{const out:Lang[]=[];if(M.spell?.client?.status['ru-RU']==='ready')out.push('ru-RU');if(M.spell?.client?.status['en-US']==='ready')out.push('en-US');return out}

/* ===== Планирование и сканирование ===== */
export function spellSchedule(t:any,delay=DEBOUNCE){
 if(!t||!t.view)return
 clearTimeout(t.spellTimer)
 t.spellSeq++
 const enabled=spellEnabledFor(t)&&M.spell&&M.spell.loaded
 if(!enabled){
  if(t.spellIssues.length||t.spellActive){t.spellIssues=[];t.spellActive=null;try{updateSpell(t.view,[],null)}catch{/* ignore */}}
  clearReadMarks(t)
  if(M.cur===t)updateSpellStatus()
  return
 }
 t.spellState='scanning';if(M.cur===t)updateSpellStatus()
 const seq=t.spellSeq
 t.spellTimer=setTimeout(()=>{if(t.spellSeq===seq)runScan(t)},delay)
}
async function runScan(t:any){
 if(!M.tabs.includes(t)||!t.view)return
 const s=M.spell;if(!s||!s.loaded||!spellEnabledFor(t)){if(M.cur===t)updateSpellStatus();return}
 const langs=languagesFor(t).filter(l=>readyLangs().includes(l))
 if(!langs.length){t.spellState='unavailable';if(M.cur===t)updateSpellStatus();return}
 const text=t.view.state.doc.toString()
 const rev=t.revision,seq=t.spellSeq
 t.ignore.revalidate(text)
 const accepted=[...M.store.personal.map(normalizeKey),...t.ignore.accepted(text)]
 const ignored=t.ignore.spans(text)
 const chunks=proseChunks(text).map((c:any)=>({base:c.from,text:c.text}))
 const key=++s.key
 try{
  const res=await s.client.check({key,revision:rev,chunks,languages:langs,yoAware:M.committed.spellcheck.yoAware,accepted,ignored})
  // Устаревший ответ (старая ревизия, закрытая вкладка, новый запрос) никогда не декорирует текст (§10.8, AT-X-06/07).
  if(!M.tabs.includes(t)||res.stale||seq!==t.spellSeq||rev!==t.revision)return
  t.spellIssues=res.issues.slice().sort((a:Issue,b:Issue)=>a.from-b.from)
  t.spellChecked=chunks.reduce((n:number,c:any)=>n+c.text.length,0)
  if(t.spellActive&&!t.spellIssues.some((i:Issue)=>i.id===t.spellActive!.id))t.spellActive=null
  try{updateSpell(t.view,t.spellIssues,t.spellActive?.id??null)}catch{/* ignore */}
  if(t.read)paintReadSpell(t)
  if(M.cur===t)updateSpellStatus()
 }catch(e:any){
  if(!M.tabs.includes(t)||seq!==t.spellSeq)return
  t.spellState=String(e?.message||e)==='unavailable'?'unavailable':'error'
  if(M.cur===t)updateSpellStatus()
 }
}

/* ===== Статус в нижней панели ===== */
export function updateSpellStatus(){
 const t=M.cur,el=$('#spellStatus'),btn=$('#spellBtn');if(!el||!btn)return
 btn.classList.toggle('on',!!M.committed.spellcheck.enabled);btn.classList.toggle('off',!M.committed.spellcheck.enabled)
 btn.title=M.committed.spellcheck.enabled?'Орфография включена (нажмите, чтобы выключить)':'Орфография выключена (нажмите, чтобы включить)'
 btn.setAttribute('aria-pressed',String(!!M.committed.spellcheck.enabled))
 el.hidden=false
 const set=(text:string,cls='',title='')=>{el.textContent=text;el.className=cls;el.title=title}
 if(!M.committed.spellcheck.enabled)return set('Орфография: выключено')
 if(!t)return set('Орфография: выключено')
 if(langModeFor(t)==='off')return set('Орфография: выключено для документа')
 const s=M.spell
 if(s&&s.loading)return set('Загрузка словаря…','warn')
 if(s&&!s.loaded)return set(s.error?'Словарь недоступен':'Словарь не загружен','warn',s.error||'')
 if(t.read&&!M.committed.spellcheck.showInReadMode)return set('Орфография: в чтении выкл.','', 'Включите «Проверять в режиме чтения» в настройках')
 const langs=languagesFor(t),avail=readyLangs(),active=langs.filter(l=>avail.includes(l))
 if(!active.length)return set('Словарь недоступен','warn',`Нет загруженного словаря для: ${langs.map(l=>LANG_LABEL[l]).join(', ')}`)
 const missing=langs.filter(l=>!avail.includes(l))
 if(t.spellState==='scanning'&&!t.spellChecked)return set('Проверка…')
 const n=t.spellIssues.length
 if(n){set(`Орфография: ${n}`+(missing.length?' · проверена часть текста':'')+(t.spellActive?` · ${t.spellActive.word}`:''),'hasIssues','Нажмите, чтобы перейти к следующей ошибке (F7)');return}
 set(missing.length?`Проверена часть текста · нет словаря: ${missing.map(l=>LANG_LABEL[l]).join(', ')}`:'Ошибок не найдено',missing.length?'warn':'')
}

/* ===== Переходы по ошибкам (F7 / Shift+F7 / клик по счётчику) ===== */
export function spellActiveFor(t:any):boolean{return !!(t&&spellEnabledFor(t)&&t.spellIssues.length)}
export function gotoIssue(t:any,dir:number){
 if(!t||!t.spellIssues.length)return false
 const list=t.spellIssues as Issue[]
 let idx=-1
 if(t.read){
  if(dir>=0)idx=list.findIndex((i:Issue)=>i.from>=(t.spellCursor??-1)) ;if(idx<0)idx=0
 }else{
  const head=t.view.state.selection.main.head
  if(dir>0){const inside=list.findIndex((i:Issue)=>head>=i.from&&head<i.to);if(inside>=0){idx=inside}else{idx=list.findIndex((i:Issue)=>i.from>=head);if(idx<0){idx=0;toast('С начала документа')}}}
  else{for(let k=list.length-1;k>=0;k--)if(list[k].to<head){idx=k;break}if(idx<0){idx=list.length-1;toast('С конца документа')}}
 }
 const it=list[idx];if(!it)return false
 t.spellActive=it;t.spellCursor=dir>=0?it.from:-1
 if(t.read){paintReadSpell(t);const mark=t.spellReadMarks[idx];if(mark)try{mark.scrollIntoView({block:'center',behavior:'smooth'})}catch{/* ignore */};updateSpellStatus();return true}
 try{updateSpell(t.view,list,it.id)}catch{/* ignore */}
 unfoldAll(t.view)
 t.view.dispatch({selection:{anchor:it.from,head:it.to},effects:EditorView.scrollIntoView(it.from,{y:'center'})})
 t.view.focus();updateSpellStatus();return true
}

/* ===== Применение подсказки (одна транзакция, один шаг отмены) ===== */
export function applySuggestion(t:any,issue:Issue,replacement:string):boolean{
 // Проверки непосредственно перед применением (§25.3)
 if(!M.tabs.includes(t)||t!==M.cur||t.read||!t.view)return false
 if(!/^[^\u0000-\u001f\u007f\r\n]{1,128}$/.test(replacement))return false
 if(issue.from<0||issue.to>t.view.state.doc.length||issue.from>=issue.to)return false
 if(t.view.state.sliceDoc(issue.from,issue.to)!==issue.word)return false
 if(!t.spellIssues.some((i:Issue)=>i.from===issue.from&&i.to===issue.to))return false
 if(document.activeElement?.closest?.('.lm-menu')){/* меню закроется до вызова */ }
 const ok=replaceRange(t,issue.from,issue.to,replacement)
 if(!ok)return false
  t.spellActive=null;t.ignore.clearOne(issue.word)
  try{updateSpell(t.view,t.spellIssues.filter((i:Issue)=>i!==issue),null)}catch{/* ignore */}
  // Немедленный локальный пересчёт не нужен: штатный debounce и автосохранение через changed()
  t.spellState='scanning';updateSpellStatus()
  t.view.focus();return true
}

/* ===== Контекстное меню ===== */
let menu:HTMLElement|null=null
export function closeSpellMenu(){if(menu){menu.remove();menu=null}document.removeEventListener('pointerdown',onDocDown,true);document.removeEventListener('keydown',onMenuKey,true)}
function onDocDown(e:any){if(menu&&!menu.contains(e.target))closeSpellMenu()}
function onMenuKey(e:any){
 if(!menu)return
 if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeSpellMenu();if(M.cur&&!M.cur.read)M.cur.view.focus();return}
 const items:any[]=Array.from(menu.querySelectorAll('button:not([disabled])'));const idx=items.indexOf(document.activeElement as any)
 if(e.key==='ArrowDown'){e.preventDefault();items[(idx+1)%items.length]?.focus()}
 else if(e.key==='ArrowUp'){e.preventDefault();items[(idx-1+items.length)%items.length]?.focus()}
}
function issueAt(t:any,pos:number):Issue|null{return (t.spellIssues as Issue[]).find((i:Issue)=>pos>=i.from&&pos<=i.to)||null}
/** Выбираем именно нажатую пометку, даже если каретка находится в другом слове. */
export function spellContextMenu(t:any,e:MouseEvent){
 const mark = e.target instanceof Element && e.target.closest<HTMLElement>('.cm-spell-error[data-spell-id]')
 if(!mark || !spellActiveFor(t) || M.draft) return
 const issue = t.spellIssues.find((i:Issue)=>i.id===mark.dataset.spellId)
 if(!issue || t.view.state.sliceDoc(issue.from,issue.to)!==issue.word) return
 e.preventDefault()
 e.stopPropagation()
 const line = Array.from(mark.getClientRects()).find(r=>r.top<=e.clientY && e.clientY<=r.bottom)
 openSpellMenu(t,issue,{left:e.clientX,top:line?.top??e.clientY,bottom:line?.bottom??e.clientY})
}
/** Меню для слова под курсором (Shift+F10 / клавиша Menu). Возвращает false, если курсор не на ошибке. */
export function openSpellMenuAtCursor(t:any):boolean{
 if(!t||t.read||!t.view||!t.spellIssues.length)return false
 const it=issueAt(t,t.view.state.selection.main.head);if(!it)return false
 openSpellMenu(t,it,t.view.coordsAtPos(it.from));return true
}
const MENU_CSS='position:fixed;z-index:60;background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:4px;width:min(300px,calc(100vw - 8px));max-height:calc(100vh - 8px);overflow:auto;overflow-wrap:anywhere;box-shadow:0 4px 16px rgba(0,0,0,.25);font-size:13px'
function menuButton(box:HTMLElement,label:string,fn:()=>void,disabled=false,title=''){
 const b=document.createElement('button');b.type='button';b.setAttribute('role','menuitem');b.textContent=label;b.style.cssText='display:block;width:100%;text-align:left;padding:6px 10px;border-radius:5px;white-space:normal'
 if(disabled){b.disabled=true;b.style.opacity='.5'}if(title)b.title=title
 b.onclick=()=>{closeSpellMenu();fn()};box.append(b);return b
}
function placeMenu(box:HTMLElement,x:number,y:number,above=y){
 document.body.append(box);menu=box
 positionMenu(box,x,y,above)
 document.addEventListener('pointerdown',onDocDown,true);document.addEventListener('keydown',onMenuKey,true)
 box.tabIndex=-1
 const first=box.querySelector<HTMLElement>('button:not([disabled])')
 const target=first||box
 target.focus({preventScroll:true})
}
function positionMenu(box:HTMLElement,x:number,y:number,above:number){
 const r=box.getBoundingClientRect()
 const top=y+r.height<=innerHeight-4?y:above-r.height-4
 box.style.left=Math.max(4,Math.min(x,innerWidth-r.width-4))+'px'
 box.style.top=Math.max(4,top)+'px'
}
async function openSpellMenu(t:any,it:Issue,coords:{left:number,top:number,bottom:number}|null){
 closeSpellMenu();closeTip()
 const box=document.createElement('div');box.className='lm-menu';box.setAttribute('role','menu');box.style.cssText=MENU_CSS
 const head=document.createElement('div');head.style.cssText='padding:4px 10px;color:var(--mut);font-size:12px';head.textContent=`«${it.word}» · ${LANG_LABEL[it.lang]||it.lang}`;box.append(head)
 const x=coords?.left??100,y=(coords?.bottom??100)+4,above=coords?.top??100
 const loading=document.createElement('div')
 loading.style.padding='6px 10px';loading.textContent='Подбираем варианты…';box.append(loading)
 placeMenu(box,x,y,above)
 const revision=t.revision,read=t.read
 const sugg:string[]=await M.spell.client.suggest(it.word,it.lang)
 if(menu!==box)return // Пока загружались подсказки, меню могли закрыть или открыть на другом слове.
 if(t!==M.cur||revision!==t.revision||read!==t.read||!spellActiveFor(t)){closeSpellMenu();return}
 if(t.read){
  loading.textContent=sugg.length?sugg.join(', '):'Нет вариантов'
  menuButton(box,'Перейти к редактированию',async()=>{
   await switchMode(t)
   if(t!==M.cur||t.read||t.revision!==revision)return
   t.view.dispatch({selection:{anchor:it.from,head:it.to},scrollIntoView:true})
   t.view.focus()
   openSpellMenuAtCursor(t)
  })
  menuButton(box,'Добавить в словарь',()=>dictAddWordUI(t,it.word))
 }else{
  loading.remove()
  if(sugg.length){for(const s of sugg)menuButton(box,s,()=>applySuggestion(t,it,s))}
  else menuButton(box,'Нет вариантов',()=>{t.view.focus()},true)
  const sep=()=>{const d=document.createElement('div');d.style.cssText='height:1px;background:var(--line);margin:4px 0';box.append(d)}
  sep()
  menuButton(box,'Пропустить один раз',()=>{t.ignore.ignoreOne(it.word,it.from,it.to);spellSchedule(t,0)})
  menuButton(box,'Пропустить все в документе',()=>{t.ignore.ignoreAll(it.word);spellSchedule(t,0)})
  menuButton(box,'Добавить в словарь',()=>dictAddWordUI(t,it.word))
  sep()
  menuButton(box,'Язык: '+LANG_MODE_LABEL[langModeFor(t)]+' ▸',()=>openLangMenu(t,box))
 }
 const sep=()=>{const d=document.createElement('div');d.style.cssText='height:1px;background:var(--line);margin:4px 0';box.append(d)};sep()
 menuButton(box,'Отключить проверку',()=>{M.committed={...M.committed,spellcheck:{...M.committed.spellcheck,enabled:false}};persistSettings();refreshSpellAll()})
 positionMenu(box,x,y,above)
 box.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus({preventScroll:true})
}
function openLangMenu(t:any,parent:HTMLElement){
 // Вложенное меню заменяет текущее; выбор языка документа сохраняется в переопределениях.
 const pr=parent.getBoundingClientRect();closeSpellMenu()
 const box=document.createElement('div');box.className='lm-menu';box.setAttribute('role','menu');box.style.cssText=MENU_CSS
 for(const [val,label] of [['auto','Авто (по алфавиту)'],['ru-RU','Русский'],['en-US','Английский'],['off','Выкл. для документа']] as any){
  menuButton(box,label+(langModeFor(t)===val?' •':''),async()=>{
   const key=docKeyOf(t)
   if(!key)return
   const r=await persistOverride(key,{language:val==='auto'?null:val})
   if(!r.ok)toast('Не удалось сохранить язык документа: '+r.error)
   refreshSpellAll()
  })
 }
 placeMenu(box,pr.right+4,pr.top);void parent
}
async function dictAddWordUI(t:any,word:string){
 const r=dictAddWord(M.store.personal,word)
 if(r.error){toast(r.error);return}
 if(!r.added){toast('Слово уже в личном словаре');return}
 const res:any=await savePersonal(M.backend,M.store,r.words)
 if(!res.ok){toast('Не удалось сохранить личный словарь: '+res.error);return}
 toast(`«${word}» добавлено в личный словарь`);M.spell?.client?.clearSuggestions?.();refreshSpellAll()
}
/** Переоценить орфографию во всех вкладках (после смены настроек/словаря). */
export function refreshSpellAll(){
 const s=M.spell
 if(s&&M.committed.spellcheck.enabled&&!s.loaded&&!s.loading&&!s.error)ensureLoaded()
 if(s&&M.committed.spellcheck.enabled&&!s.loaded&&s.error&&!s.loading){/* повтор только по кнопке «Повторить загрузку» */}
 for(const t of M.tabs)spellSchedule(t,0)
 updateSpellStatus()
}

/* ===== Всплывающая подсказка при наведении (SPELL-26) ===== */
let tip:HTMLElement|null=null,tipTimer:any=null
export function closeTip(){clearTimeout(tipTimer);if(tip){tip.remove();tip=null}}
export function spellHover(e:MouseEvent){
 const t=M.cur;if(menu||!t||!t.view||t.read||M.draft||!t.spellIssues.length){closeTip();return}
 const pos=t.view.posAtCoords({x:e.clientX,y:e.clientY});if(pos==null){closeTip();return}
 const it=issueAt(t,pos);if(!it){closeTip();return}
 if(tip&&tip.dataset.id===it.id)return
 clearTimeout(tipTimer)
 tipTimer=setTimeout(async()=>{
  if(!M.tabs.includes(t)||!t.spellIssues.some((i:Issue)=>i.id===it.id))return
  let list:string[]=[];try{list=await M.spell.client.suggest(it.word,it.lang)}catch{list=[]}
  if(menu||M.cur!==t||!t.spellIssues.includes(it))return
  closeTip();tip=document.createElement('div');tip.className='lm-spell-tip';tip.setAttribute('role','tooltip');tip.dataset.id=it.id
  tip.style.cssText='position:fixed;z-index:55;background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:6px;padding:6px 8px;font-size:12px;max-width:300px;box-shadow:0 2px 10px rgba(0,0,0,.2);pointer-events:none'
  const b=document.createElement('div');b.style.fontWeight='600';b.textContent=it.word;tip.append(b)
  const s=document.createElement('div');s.style.cssText='color:var(--mut);margin-top:2px';s.textContent=list.length?list.slice(0,5).join(', '):'Нет вариантов';tip.append(s)
  const h=document.createElement('div');h.style.cssText='color:var(--mut);margin-top:2px';h.textContent='ПКМ или Shift+F10 — действия';tip.append(h)
  document.body.append(tip);const r=tip.getBoundingClientRect();tip.style.left=Math.min(innerWidth-r.width-6,e.clientX+12)+'px';tip.style.top=Math.min(innerHeight-r.height-6,e.clientY+14)+'px'
 },220)
}

/* ===== Пометки в режиме чтения: только по видимым текстовым узлам (без изменения разметки) ===== */
function clearReadMarks(t:any){if(t.spellReadMarks){for(const m of t.spellReadMarks){try{m.replaceWith(m.textContent)}catch{/* ignore */}}t.spellReadMarks=[]}}
export function paintReadSpell(t:any){
 if(!t.reader)return
 clearReadMarks(t)
 if(!t.read||!spellEnabledFor(t)||!t.spellIssues?.length)return
 const root=t.reader as HTMLElement
 const issues=(t.spellIssues as Issue[]).filter((i:Issue)=>{const s=root.textContent||'';return i.word.length>0&&s.includes(i.word)})
 if(!issues.length)return
 // Для каждого слова ошибки ищем первое ещё не помеченное вхождение в видимом тексте (вне кода/pre).
 let searchFrom=0
 for(const it of issues){
  const nodes:Text[]=[];const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT)
  while(w.nextNode()){const n=w.currentNode as Text;const p=n.parentElement;if(p&&!p.closest('pre,code,script,style'))nodes.push(n)}
  let acc=0,found=false
  for(const n of nodes){
   const data=n.data;let idx=data.indexOf(it.word)
   while(idx>=0&&!found){
    const globalPos=acc+idx
    if(globalPos>=searchFrom){
     try{
      const mid=n.splitText(idx);const wordNode=mid.splitText(it.word.length)
      const span=document.createElement('span');span.className='cm-spell-error';span.dataset.spellId=it.id;if(t.spellActive?.id===it.id)span.classList.add('cm-spell-active');span.title=it.word
      mid.replaceWith(span);span.append(mid);void wordNode;t.spellReadMarks.push(span)
      searchFrom=globalPos+it.word.length;found=true;break
     }catch{/* ignore */}
    }
    idx=data.indexOf(it.word,idx+1)
   }
   if(found)break
   acc+=data.length
  }
 }
}
