import {lake} from './lake'
import {attachIcons,icon} from './icons'
import { withAI, initReview, scheduleGrammar, reviewContext, reviewStatus, clearReview } from './review'
import { initWorkspace, workspaceKeys } from './workspace'
import { bindFile, checkpoint, trackEdit, startSession, scheduleSession, flushSession } from './recovery'
import {invoke as nativeInvoke} from '@tauri-apps/api/core'
import {getCurrentWindow} from '@tauri-apps/api/window'
import DOMPurify from 'dompurify'
import {browserInvoke} from './offline.js'
import {createEditor,position,erase,format,fileText,replaceModel,undo,redo,unfoldAll,EditorView,query,findNext,findPrevious,updateSpell} from './engine'
import {applyTheme,resolveTheme,BUILT_IN_THEMES,type ThemeDef,type ResolvedTheme} from './theme'
import {nativeBackend,browserBackend,loadStore,saveSettings,emptyState,type StoreState,type Backend} from './settings-store'
import {defaultSettings,presetLayout,defaultLayout,freshLayout,type AppSettings} from './layout'
import {IgnoreSet} from './spell-dict'
import {startSpell,spellHover,closeTip,spellContextMenu,refreshSpellAll} from './ui-spell'
import {applyLayoutToTab,applyEditorThemeToTab,applyDocOverride,bindDocKey,recomputeLayouts,watchPanes} from './ui-layout'

/* ===== Общее состояние (доступно UI-модулям через M) ===== */
export const native=!!(window as any).__TAURI_INTERNALS__
export const invoke:any=native?nativeInvoke:browserInvoke
export const $:any=(s:string)=>document.querySelector(s)
export interface Draft{appearance:AppSettings['appearance'];layout:any;layoutScope:'global'|'doc';spell:AppSettings['spellcheck'];spellScope:'global'|'doc';themeDraft:ThemeDef|null;themeDirty:boolean;layoutDirty:boolean}
export const M:any={tabs:[] as any[],panes:[] as any[],cur:null as any,uid:0,zoom:100,opening:false,side:true,store:emptyState() as StoreState,committed:defaultSettings() as AppSettings,draft:null as Draft|null,activeSection:'appearance',draftTabKey:null as string|null,draftTabRef:null as any,lastPersistError:null as string|null,spell:null as any,dialog:null as any,work:null as any,make:null as any}
export const make=<K extends keyof HTMLElementTagNameMap>(tag:K,parent:any,cls='',s='')=>{let el=document.createElement(tag);el.className=cls;el.textContent=s;parent.append(el);return el}
M.make=make;M.work=$('#workspace');M.dialog=$('#conflict');M.native=native;M.backend=null as any;M.newIgnore=()=>new IgnoreSet();M.__defaults=()=>defaultSettings();M.baseLayout=()=>presetLayout(M.committed.layout.defaultProfile)||defaultLayout();M.__effectiveBaseLayout=()=>M.committed.layout.config||M.baseLayout();M.__freshLayout=()=>freshLayout();M.themeEditor=null
export let saveTimer:any=null
export function toast(msg:string){let el=$('#toast');el.textContent=msg;el.hidden=false;clearTimeout(saveTimer);saveTimer=setTimeout(()=>el.hidden=true,3600)}

/* ===== Темы ===== */
export function allThemes():ThemeDef[]{return [...BUILT_IN_THEMES,...M.store.themes]}
export function themeDef(id:string):ThemeDef|undefined{return allThemes().find((t:ThemeDef)=>t.id===id)}
export function resolvedById(id:string):ResolvedTheme{const d=themeDef(id);return d?resolveTheme(d):resolveTheme(BUILT_IN_THEMES[0])}
export function systemDark():boolean{try{return matchMedia('(prefers-color-scheme: dark)').matches}catch{return false}}
export function effectiveKind(appearance=M.committed.appearance):'light'|'dark'{const m=appearance.mode;return m==='system'?(systemDark()?'dark':'light'):m}
/** Тема, действующая для заданной тройки настроек внешности (коммит или черновик). */
export function activeTheme(appearance=M.committed.appearance):ResolvedTheme{const k=effectiveKind(appearance);return resolvedById(k==='dark'?appearance.darkTheme:appearance.lightTheme)}
export function applyNativeTheme(kind:'light'|'dark'){if(native)try{getCurrentWindow().setTheme(kind).catch(()=>{})}catch{/* ignore */}}
/** Применить тему ко всему приложению: CSS-переменные, нативная тема окна, CodeMirror через Compartment. */
export function currentThemeVars(res:ResolvedTheme){applyTheme(res);applyNativeTheme(res.kind);for(const t of M.tabs)applyEditorThemeToTab(t,res)}

/* ===== Документы, вкладки, панели (baseline 0.2.0) ===== */
export const title=(t:any)=>t.path.split(/[/\\]/).pop()||`Новый ${t.id}`
export const dirty=(t:any)=>t.text!==t.base
export function sync(t:any){
 t.tab.className='tab'+(M.panes.includes(t)?' shown':'')+(M.cur===t?' active':'');t.pane.classList.toggle('active',t===M.cur)
 const name=(t.conflict||t.error?'⚠ ':dirty(t)?'● ':'')+title(t);t.name.textContent=t.fileName.textContent=name;t.label.title=t.path||name;t.label.setAttribute('aria-pressed',String(t===M.cur));t.action.textContent=t.read?'Редактировать':'Читать'
 if(M.cur===t){document.title=title(t)+(withAI?' — Leafmark AI':' — Leafmark');if(native&&lastTitle!==document.title){lastTitle=document.title;getCurrentWindow().setTitle(document.title).catch(()=>{})}
 $('#status').textContent=t.conflict?'Конфликт — решить':t.error?'Ошибка — повторить':t.saving?'Сохранение…':dirty(t)?'Не сохранено':t.path?'Сохранено':'Новый документ';$('#status').title=t.error||t.path||''
 $('#status').prepend(icon(t.conflict||t.error?'pencil':dirty(t)||t.saving?'save':'circle-check'))}
}
let lastTitle:string|undefined
function initChrome(){
 attachIcons()
 if(native){
  const win=getCurrentWindow()
  $('#windowControls').hidden=false
  $('#minWin').onclick=()=>win.minimize()
  $('#maxWin').onclick=()=>win.toggleMaximize()
  $('#closeWin').onclick=()=>win.close()
 }
 $('#landscape').innerHTML=lake()
 try{$('#landscape').hidden=localStorage.getItem('leafmark.landscape')==='off'}catch{}
 $('#hideOutline').onclick=()=>$('#side').click()
 $('#tabs').addEventListener('wheel',(e:WheelEvent)=>{
  const tabs=$('#tabs')
  if(!e.ctrlKey&&!e.deltaX&&tabs.scrollWidth>tabs.clientWidth){tabs.scrollLeft+=e.deltaY;e.preventDefault()}
 },{passive:false})
 $('#taskSummary').onclick=()=>$('#count').click()
 for(const b of document.querySelectorAll<HTMLButtonElement>('[data-block]')){
  b.onmousedown=e=>e.preventDefault()
  b.onclick=()=>M.cur.op('type',position(M.cur).l.number-1,b.dataset.block)
 }
}
function selectSection(t:any,line:number){
 const rows=t.headings
 if(!rows)return
 // Match the closest preceding heading, even in a long outline.
 let lo=0,hi=rows.length
 while(lo<hi){
  const mid=(lo+hi)>>1
  if(rows[mid].line<=line)lo=mid+1
  else hi=mid
 }
 const next=rows[lo-1]?.button
 if(t.activeHeading===next)return
 t.activeHeading?.removeAttribute('aria-current')
 next?.setAttribute('aria-current','location')
 t.activeHeading=next
}
export function stats(){
 const t=M.cur
 if(!t)return
 const {col,l}=position(t)
 const r=t.rows[l.number-1]
 $('#pos').textContent=t.read?'Чтение':'Стр '+l.number+' · Стлб '+(col+1)
 $('#del').hidden=t.read||!!(t.source?l.text:r?.body||'').trim()
 const type=r?.task?(r.level?'section':'task'):r?.level?(r.level===2?'h':'h'+r.level):r?.kind==='raw'?'code':r?.kind||'p'
 $('#block').value=type
 for(const b of document.querySelectorAll<HTMLButtonElement>('[data-block]'))
  b.classList.toggle('on',b.dataset.block===type)
 if(!t.read)selectSection(t,l.number-1)
}
export function tools(){
 const t=M.cur
 if(!t)return
 $('#mode span').textContent=$('#mode').title=t.read?'Редактирование':'Чтение'
 $('#mode').classList.toggle('on',t.read)
 $('#permission').hidden=!t.read;$('#allow').checked=t.allowed
 $('#source').classList.toggle('on',t.source);$('#source').hidden=t.read
 $('#source').setAttribute('aria-pressed',String(t.source))
 $('#source').title=t.source?'Вернуться к визуальному редактору':'Исходник Markdown'
 $('#editTools').hidden=t.read||t.source
 $('#undo').disabled=$('#redo').disabled=t.read
 $('#split').classList.toggle('on',M.panes.length===2)
 $('#split').title=M.panes.length===2?'Одна панель (Ctrl+\\)':'Две панели (Ctrl+\\)'
 $('aside').hidden=!M.side
 $('#side').setAttribute('aria-expanded',String(M.side&&$('aside').getClientRects().length>0))
 outline();stats();refreshSpellStatus();reviewStatus(t)
}
export function outline(){
 const t=M.cur
 if(!t)return
 if(t.statRevision!==t.revision){
  const text=t.view.state.doc.toString()
  const words=text.match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu)?.length??0
  const letters=Array.from(text).length
  const form=(n:number,one:string,few:string,many:string)=>n%100>=11&&n%100<=14?many:n%10===1?one:n%10>=2&&n%10<=4?few:many
  t.metrics=words+' '+form(words,'слово','слова','слов')+' · '+letters+' '+form(letters,'знак','знака','знаков')
  t.statRevision=t.revision
 }
 $('#metrics').textContent=t.metrics
 const toc=$('#toc')
 toc.replaceChildren()
 let tasks=0,done=0
 t.headings=[]
 const stack:any[]=[]
 const collapsed:Set<number>=t.collapsedOutline??=new Set()
 for(const [i,r] of t.rows.entries()){
  if(r.task){tasks++;if(r.done)done++}
  if(!r.level)continue
  while(stack.length&&stack.at(-1).level>=r.level)stack.pop()
  const parent=stack.at(-1)
  const row=make('div',parent?.children||toc,'outlineRow'+(parent?' nested':''))
  const button=make('button',row,'headingLink',r.body||'Раздел')
  button.title=button.textContent!
  button.style.setProperty('--depth',String(stack.length))
  button.onclick=()=>{goto(t,i);selectSection(t,i)}
  const children=make('div',row,'branches')
  const item={line:i,level:r.level,button,children,row}
  stack.push(item);t.headings.push(item)
  if(parent&&!parent.toggle){
   const b=parent.toggle=make('button',parent.row,'treeToggle')
   b.append(icon('chevron-down'))
   b.style.setProperty('--depth',String(stack.length-2))
   const toggle=()=>{
    parent.children.hidden=collapsed.has(parent.line)
    b.title=parent.children.hidden?'Развернуть подразделы':'Свернуть подразделы'
    b.setAttribute('aria-label',b.title)
    b.setAttribute('aria-expanded',String(!parent.children.hidden))
   }
   b.onclick=(e:MouseEvent)=>{
    e.stopPropagation()
    if(collapsed.has(parent.line))collapsed.delete(parent.line)
    else collapsed.add(parent.line)
    toggle()
   }
   toggle()
  }
 }
 if(!toc.childElementCount)make('div',toc,'empty','Заголовки документа появятся здесь')
 selectSection(t,t.view.state.doc.lineAt(t.view.state.selection.main.head).number-1)
 $('#taskSummary').hidden=$('#count').hidden=!tasks
 $('#taskTotal').textContent=done+' из '+tasks
 $('#taskProgress').max=tasks||1;$('#taskProgress').value=done
 $('#count').textContent='Задачи '+done+'/'+tasks
 $('#count').prepend(icon('square-check'))
}
export function goto(t:any,i:number){if(t.read){const anchor=nearest(t,i);if(anchor)t.reader.scrollTop+=anchor.getBoundingClientRect().top-t.reader.getBoundingClientRect().top-8}
 else{unfoldAll(t.view);let pos=t.view.state.doc.line(i+1).from;t.view.dispatch({selection:{anchor:pos},effects:EditorView.scrollIntoView(pos,{y:'start',yMargin:12})});t.view.focus()}}
export function focusTab(t:any){if(M.cur===t)return;M.cur=t;scheduleSession();for(const x of M.tabs)sync(x);tools();t.tab.scrollIntoView({inline:'nearest',block:'nearest'});optionsChanged()}
export function layout(t:any){
 for(const x of M.tabs){x.pane.hidden=!M.panes.includes(x);x.pane.style.order=String(M.panes.indexOf(x))}
 M.work.classList.toggle('dual',M.panes.length===2);focusTab(t);for(const x of M.tabs)sync(x);tools();for(const p of M.panes){p.view.requestMeasure();applyLayoutToTab(p);scheduleGrammar(p)}if(!t.read)t.view.focus();else t.reader.focus({preventScroll:true});recomputeLayouts()}
export function show(t:any){if(!M.panes.includes(t))M.panes[Math.max(0,M.panes.indexOf(M.cur))]=t;layout(t)}
export function split(other:any=null){
 if(M.panes.length===2&&!other){M.panes=[M.cur];layout(M.cur);return}
 const right=other||M.tabs.find((t:any)=>t!==M.cur&&t.path)||M.tabs.find((t:any)=>t!==M.cur)||create();if(right===M.cur)return;
 if(M.panes.length===1){M.side=false;M.panes=[M.cur,right]}else M.panes[1-M.panes.indexOf(M.cur)]=right;layout(right);tools()
}
export function schedule(t:any){clearTimeout(t.timer);if(t.path&&dirty(t)&&!t.conflict&&!t.saving&&!t.error)t.timer=setTimeout(()=>save(t),M.committed.editor.autosaveDelayMs||1000)}
export function changed(t:any,doc:boolean){if(!t.view)return;scheduleSession();if(doc){trackEdit(t);t.text=fileText(t);t.error=null;t.revision++;t.spellIssues=[];t.spellActive=null;scheduleGrammar(t,true);sync(t);schedule(t);if(M.cur===t)outline();spellSchedule(t)}
 if(M.cur===t)stats()}
export function create(path='',text='',id=++M.uid){
 const t:any={id,path,text,base:text,bom:text.startsWith('\uFEFF')?'\uFEFF':'',read:false,source:false,allowed:true,revision:0,render:0};M.tabs.push(t)
 t.tab=make('div',$('#tabs'),'tab');t.label=make('button',t.tab);t.label.append(icon('file-text'));t.fileName=make('span',t.label);t.label.onclick=(e:any)=>e.shiftKey?split(t):show(t);const x=make('button',t.tab,'closeTab');x.append(icon('x'));x.setAttribute('aria-label','Закрыть вкладку');x.title='Закрыть (Ctrl+W)';x.onclick=()=>close(t);t.tab.onauxclick=(e:any)=>{if(e.button===1)close(t)}
 t.pane=make('div',M.work,'pane');const bar=make('div',t.pane,'panelTitle');t.name=make('span',bar);t.action=make('button',bar);t.action.onclick=()=>mode(t);
 t.pane.onpointerdown=()=>focusTab(t);t.pane.onfocusin=()=>focusTab(t);
 t.find=make('div',t.pane,'findBar');t.find.hidden=true;t.q=make('input',t.find);t.q.placeholder='Найти в документе';t.q.setAttribute('aria-label','Найти в документе');t.results=make('span',t.find);make('button',t.find,'','↑').onclick=()=>searchFor(t,-1);make('button',t.find,'','↓').onclick=()=>searchFor(t,1);make('button',t.find,'','×').onclick=()=>hideFind(t);t.q.oninput=()=>searchFor(t,0);t.q.onkeydown=(e:any)=>{if(e.key==='Enter')searchFor(t,e.shiftKey?-1:1);if(e.key==='Escape')hideFind(t)}
 t.host=make('div',t.pane,'holder');t.reader=make('div',t.pane,'reader');t.reader.tabIndex=0;t.reader.hidden=true
 t.reader.onscroll=()=>{
  if(t===M.cur&&t.read){const a=place(t);selectSection(t,a?.line??0)}
 }
 t.reader.onclick=(e:any)=>{const a=e.target.closest('a');if(a){e.preventDefault();if(/^https?:/i.test(a.protocol))window.open(a.href,'_blank','noopener')}};
 t.pane.addEventListener('contextmenu',(e:MouseEvent)=>{spellContextMenu(t,e);if(!e.defaultPrevented)reviewContext(t,e)},true)
 t.guides=make('div',t.pane,'lm-guides');t.guides.hidden=true;t.rulerH=make('div',t.pane,'lm-ruler-h');t.rulerH.hidden=true;t.rulerV=make('div',t.pane,'lm-ruler-v');t.rulerV.hidden=true;t.narrowNote=make('div',t.pane,'lm-narrow-note');t.narrowNote.hidden=true
 t.op=(op:string,i:number,value='')=>operate(t,op,i,value);t.docKey=null;spellInitTab(t);t.host.addEventListener('mousemove',spellHover);t.host.addEventListener('mouseleave',closeTip);t.reader.addEventListener('mouseleave',closeTip)
 t.view=createEditor(t,t.host,text,changed);sync(t);return t
}
export function dispose(t:any){clearTimeout(t.timer);clearTimeout(t.snapshotTimer);clearReview(t);spellDisposeTab(t);scheduleSession();M.tabs.splice(M.tabs.indexOf(t),1);try{t.view.destroy()}catch{/**/};t.pane.remove();t.tab.remove();invoke('forget',{tab:t.id}).catch(console.error)}
export async function close(t:any){if(!t||t.saving||M.opening)return;if(dirty(t)&&!confirm(`Закрыть «${title(t)}» без сохранения?`))return;const i=M.tabs.indexOf(t);M.panes=M.panes.filter((p:any)=>p!==t);const wasCur=M.cur===t;dispose(t);if(!M.tabs.length)create();if(!M.panes.length)M.panes=[M.tabs[Math.min(i,M.tabs.length-1)]];if(wasCur)M.cur=null;layout(M.cur||M.panes[0]);tools()}
export async function open(mode='open'){
 if(M.opening)return;const prior=M.cur,reload=mode==='reload',id=reload?prior.id:++M.uid;let kept=reload;
 if(reload&&(prior.saving||!confirm('Заменить ваши правки версией с диска?')))return;
 M.opening=true;if(reload)prior.pane.inert=true;
 try{const result:any=await invoke('load',{tab:id,mode});if(!result)return;const [path,s,other]=result;
 if(!reload){const existing=M.tabs.find((t:any)=>t.id===other||(native&&t.path&&t.path.toLowerCase()===path.toLowerCase()));if(existing){show(existing);return}}
 if(reload){clearReview(prior);prior.view.destroy();prior.host.replaceChildren();Object.assign(prior,{text:s,base:s,bom:s.startsWith('\uFEFF')?'\uFEFF':'',conflict:false,error:null,read:false,source:false});prior.revision++;reviewStatus(prior);prior.render++;prior.host.hidden=false;prior.reader.hidden=true;prior.host.classList.remove('source');spellResetTab(prior);prior.docKey=null;prior.view=createEditor(prior,prior.host,s,changed);applyDocOverride(prior);layout(prior);spellSchedule(prior);return}
 const t=create(path,s,id);bindFile(t);kept=true;applyDocOverride(t);const reuse=prior&&!prior.path&&!prior.text&&!prior.saving&&prior.revision===0;const idx=M.panes.indexOf(prior);if(reuse&&idx>=0){M.panes[idx]=t;dispose(prior)}show(t);spellSchedule(t)
 }catch(e){alert('Не удалось открыть файл: '+String(e))}finally{M.opening=false;if(reload)prior.pane.inert=false;if(!kept)invoke('forget',{tab:id}).catch(console.error)}
}
export async function save(t:any,copy=false){if(t.saving)return;if(t.conflict&&!copy){show(t);if(!M.dialog.open)M.dialog.showModal();return}if(!copy&&t.path&&!dirty(t))return;
 clearTimeout(t.timer);const snap=t.text;if(t.path&&!copy&&t.base!==snap)checkpoint(t,t.base);t.saving=true;t.error=null;sync(t);
 try{let name=await invoke('save',{tab:t.id,text:snap,copy});if(name){const newFile=t.path!==name||copy;t.path=name;if(newFile)bindFile(t);t.base=snap;t.conflict=false;if(!copy)bindDocKey(t);applyDocOverride(t)}}
 catch(e){if(String(e)==='CONFLICT'){t.conflict=true;if(t===M.cur&&!M.dialog.open)M.dialog.showModal()}else{t.error=String(e);toast(title(t)+': '+t.error)}}finally{t.saving=false;sync(t);schedule(t)}
}
export function nearest(t:any,line:number){let target:any=null,dist=Infinity;for(const el of t.reader.querySelectorAll('[data-line]')){let d=Math.abs(+el.dataset.line-line);if(d<dist){dist=d;target=el;if(!d)break}}return target}
export function place(t:any){if(t.read){let target:any=null,best=Infinity;const y=t.reader.getBoundingClientRect().top;for(const el of t.reader.querySelectorAll('[data-line]')){const offset=el.getBoundingClientRect().top-y;if(Math.abs(offset)<best){best=Math.abs(offset);target={line:+el.dataset.line,y:offset}}}return t.reader.scrollTop?target:null}
 const v=t.view,scroll=v.scrollDOM.scrollTop;if(!scroll)return null;const block=v.lineBlockAtHeight(Math.max(0,scroll-v.documentPadding.top));return {line:v.state.doc.lineAt(block.from).number-1,y:block.top+v.documentPadding.top-scroll}}
export async function mode(t:any){const anchor=place(t);t.read=!t.read;t.host.hidden=t.read;t.reader.hidden=!t.read;t.find.hidden=true;query(t,'');tools();sync(t);
 if(t.read){t.reader.focus({preventScroll:true});await render(t,anchor)}else{t.render++;const v=t.view;v.requestMeasure();v.focus();if(anchor){unfoldAll(v);const line=v.state.doc.line(Math.min(v.state.doc.lines,anchor.line+1));v.requestMeasure({read:(v:any)=>v.lineBlockAt(line.from).top+v.documentPadding.top-anchor.y,write:(y:number)=>{v.scrollDOM.scrollTop=y}})}else v.scrollDOM.scrollTop=0}
 applyLayoutToTab(t);paintReadSpell(t);spellSchedule(t)
}
export async function render(t:any,anchor:any=null){const id=++t.render;
 try{let [rows,html,marks=[]]=await invoke('view',{text:t.text});if(!t.read||id!==t.render||!M.tabs.includes(t))return;
 const root=t.reader;root.innerHTML=DOMPurify.sanitize(html,{ALLOWED_TAGS:'p b strong em i u s del a code pre blockquote h1 h2 h3 h4 h5 h6 hr br ul ol li span table thead tbody th td tr img div'.split(' '),ALLOWED_ATTR:['href','src','alt','title','start','data-leaf','data-line']});
 const groups=new Map();for(const [name,i] of marks){if(!groups.has(name))groups.set(name,[]);groups.get(name).push(i)}for(const [name,indices] of groups)root.querySelectorAll(name).forEach((el:any,j:number)=>{if(j<indices.length)el.dataset.line=indices[j]});
 const levels:number[]=[];rows.forEach((r:any,i:number)=>levels[i]=r.parent==null?0:levels[r.parent]+1);let depth=0;
 for(const el of root.children){let i=Number(el.dataset.line);if(/^H[1-6]$/.test(el.tagName))depth=levels[i]||0;el.style.marginLeft=Math.min(190,(native?depth:levels[i]||0)*19)+'px';if(/^H[1-6]$/.test(el.tagName))depth++}
 for(const n of root.querySelectorAll('span[data-leaf]')){const i=Number(n.dataset.leaf),r=rows[i];if(!r?.task)continue;n.replaceChildren();let li=n.closest('li');if(li)li.style.listStyle='none';if(t.allowed){const b=make('input',n);b.type='checkbox';b.checked=r.done;b.setAttribute('aria-label',r.body||'Задача');b.onchange=()=>{if(t.allowed)t.op('toggle',i)}}if(r.done){const span=document.createElement('span');span.className='done';while(n.nextSibling&&!['UL','OL','SPAN'].includes(n.nextSibling.nodeName))span.append(n.nextSibling);n.after(span)}if(!t.allowed)n.remove()}
 if(t.spellReadMarks)t.spellReadMarks.forEach((m:any)=>m.replaceWith(m.textContent));t.spellReadMarks=[]
 if(anchor){let el=nearest(t,anchor.line);if(el)root.scrollTop+=el.getBoundingClientRect().top-root.getBoundingClientRect().top-anchor.y}else root.scrollTop=0;
 if(!t.find.hidden)searchFor(t,0)
 applyLayoutToTab(t);paintReadSpell(t)
 }catch(e){toast(String(e))}}
export async function operate(t:any,op:string,i:number,value=''){const rev=t.revision,anchor=place(t);try{const [s,line]=await invoke('edit',{text:t.text,i,op,value});if(!M.tabs.includes(t)||rev!==t.revision)return;replaceModel(t,s,line);if(t.read){await render(t,anchor);if(t.allowed&&!(op==='toggle'))spellSchedule(t)}else if(M.cur===t)t.view.focus();spellSchedule(t)}catch(e){toast(String(e));if(t.read)render(t,anchor)}}
export function hideFind(t:any){t.find.hidden=true;query(t,'');if(t.read){t.q.value='';searchFor(t,0);t.reader.focus()}else t.view.focus()}
export function searchFor(t:any,step:number){const q=t.q.value;if(!t.read){query(t,q);t.results.textContent=q?String(t.view.state.doc.toString().toLowerCase().split(q.toLowerCase()).length-1):'';if(q&&step)(step<0?findPrevious:findNext)(t.view);return}
 if(!step){for(const m of t.reader.querySelectorAll('mark'))m.replaceWith(m.textContent);t.reader.normalize();t.matches=[];t.hit=-1;
 if(q){let it=document.createTreeWalker(t.reader,NodeFilter.SHOW_TEXT),nodes:any[]=[];while(it.nextNode())nodes.push(it.currentNode);for(let n of nodes){let k;while((k=n.data.toLowerCase().indexOf(q.toLowerCase()))>=0){let part=(n as Text).splitText(k);n=(part as Text).splitText(q.length);const m=document.createElement('mark');m.textContent=part.data;part.replaceWith(m);t.matches.push(m)}}}}
 const hits=t.matches||[];t.results.textContent=q?String(hits.length):'';if(step&&hits.length){hits[t.hit]?.classList.remove('found');t.hit=(t.hit<0?(step<0?hits.length-1:0):(t.hit+step+hits.length)%hits.length);hits[t.hit].classList.add('found');hits[t.hit].scrollIntoView({block:'center'})}}
export async function copyAll(){const s=M.cur.text.replace(/^\uFEFF/,'');try{await navigator.clipboard.writeText(s)}catch{const a=make('textarea',document.body);a.value=s;a.select();const ok=document.execCommand('copy');a.remove();if(!ok)return toast('Нет доступа к буферу обмена')}toast('Markdown скопирован целиком')}
function style(token:string){const cur=M.cur;if(cur.read)return;if(cur.view.state.selection.main.empty)return toast('Сначала выделите текст');let url=token==='['?prompt('Адрес ссылки https://'):'';if(token==='['&&!/^https?:\/\//i.test(url||''))return;format(cur,token,url)}

/* ===== Масштаб (50–250%) ===== */
export function scale(value:number,persist=true){M.zoom=Math.max(50,Math.min(250,Math.round(value)));document.documentElement.style.setProperty('--font',18*M.zoom/100+'px');$('#percent').textContent=M.zoom+'%';
 if(persist){M.committed={...M.committed,editor:{...M.committed.editor,zoomPercent:M.zoom}};M.store.settings=M.committed;persistSettings()}
 for(const t of M.panes){t.view.requestMeasure();applyLayoutToTab(t)}recomputeLayouts()}
/** Быстрое переключение темы (◐): меняет mode между светлым и тёмным, не теряя пользовательские палитры (§COLOR-06). */
export function themeToggle(){const k=effectiveKind()==='dark'?'light':'dark';M.committed={...M.committed,appearance:{...M.committed.appearance,mode:k}};M.store.settings=M.committed;if(!M.draft)currentThemeVars(activeTheme());persistSettings();if(M.draft){M.draft.appearance={...M.draft.appearance,mode:k};refreshThemeDraftVisual()}}
export function persistSettings():Promise<boolean>{
 if(!M.store.persistent)return Promise.resolve(false)
 return saveSettings(backend,M.committed,M.store.settingsRevision).then(r=>{M.store.settingsRevision=r;M.store.settings=M.committed;M.lastPersistError=null;return true}).catch(e=>{M.lastPersistError=String(e);return false})
}

/* ===== Подключение модулей 0.3.0 ===== */
import {openSettings,cancelSettings,applyDraft,refreshThemeDraftVisual} from './ui-settings'
import {updateSpellStatus as refreshSpellStatus,spellInitTab,spellDisposeTab,spellResetTab,spellSchedule,spellActiveFor,gotoIssue,openSpellMenuAtCursor,paintReadSpell,startSpell as _ss} from './ui-spell'
export {spellSchedule}
export function optionsChanged(){recomputeLayouts()}
/** Опции, изменённые вне диалога (тема, масштаб, орфография) — перечитать видимые панели. */
export function afterCommit(){currentThemeVars(activeTheme());for(const t of M.tabs){applyDocOverride(t)}recomputeLayouts();refreshSpellStatus()}

/* ===== Обработчики UI ===== */
const barsButton = $('#toggleBars')
function toggleBars() {
 const hidden = !$('#mainBar').hidden
 const wasFocused=document.activeElement===barsButton||document.activeElement?.closest('header, footer')
 $(hidden?'#restoreSlot':'#collapseSlot').append(barsButton)
 $('#mainBar').hidden = $('#statusBar').hidden = hidden
 const label = hidden ? 'Показать панели' : 'Скрыть панели'
 barsButton.title = label + ' (F8)'
 barsButton.setAttribute('aria-label', label)
 barsButton.setAttribute('aria-expanded', String(!hidden))
 for (const t of M.panes) t.view.requestMeasure()
 recomputeLayouts()
 if (M.cur && wasFocused) {
  if (M.cur.read) M.cur.reader.focus({preventScroll:true})
  else M.cur.view.focus()
 }
}
barsButton.onclick = toggleBars

for(const b of document.querySelectorAll('[data-style]')){(b as any).onmousedown=(e:any)=>e.preventDefault();(b as any).onclick=()=>style((b as any).dataset.style)}
$('#block').onchange=(e:any)=>{if(M.cur)M.cur.op('type',position(M.cur).l.number-1,e.target.value)};
$('#mode').onclick=()=>mode(M.cur);$('#source').onclick=()=>{M.cur.showSource();tools();spellSchedule(M.cur)};$('#side').onclick=()=>{
 if(!$('#inspector').hidden&&matchMedia('(max-width:1000px)').matches){
  $('#closeInspector').click();M.side=true
 }else M.side=!M.side
 tools();recomputeLayouts()
};$('#allow').onchange=()=>{M.cur.allowed=$('#allow').checked;render(M.cur,place(M.cur))};
$('#fresh').onclick=$('#addTab').onclick=()=>show(create());$('#openDoc').onclick=()=>open();$('#save').onclick=()=>save(M.cur);$('#copy').onclick=()=>save(M.cur,true);$('#all').onclick=copyAll;$('#del').onclick=()=>erase(M.cur);$('#split').onclick=()=>split();$('#theme').onclick=(e:MouseEvent)=>{
 const kind=(e.target as Element).closest('span')?.dataset.icon
 if(!kind||kind!==(effectiveKind()==='light'?'sun':'moon'))themeToggle()
};$('#settingsBtn').onclick=()=>openSettings();
$('#spellBtn').onclick=()=>{const sc=M.committed.spellcheck;M.committed={...M.committed,spellcheck:{...sc,enabled:!sc.enabled}};persistSettings();refreshSpellAll();tools()};
$('#spellStatus').onclick=()=>{if(M.cur&&M.cur.spellIssues.length)gotoIssue(M.cur,1)};
$('#undo').onclick=()=>{undo(M.cur.view);M.cur.view.focus()};$('#redo').onclick=()=>{redo(M.cur.view);M.cur.view.focus()};$('#find').onclick=()=>{M.cur.find.hidden=false;M.cur.q.focus();M.cur.q.select();searchFor(M.cur,0)};$('#status').onclick=()=>{if(M.cur.conflict||M.cur.error)save(M.cur)};
$('#reload').onclick=()=>{M.dialog.close();open('reload')};$('#keep').onclick=()=>{M.dialog.close();save(M.cur,true)};$('#cancel').onclick=()=>M.dialog.close();
$('#smaller').onclick=()=>scale(M.zoom-10);$('#larger').onclick=()=>scale(M.zoom+10);$('#percent').onclick=()=>scale(100);
window.addEventListener('wheel',(e:any)=>{if(e.ctrlKey&&e.deltaY&&!M.dialog.open&&!$('#settings').open){e.preventDefault();scale(M.zoom-Math.sign(e.deltaY)*(Math.abs(e.deltaY)>45?10:Math.max(1,Math.round(Math.abs(e.deltaY)*M.zoom/100))))}},{passive:false,capture:true});
window.addEventListener('keydown',(e:any)=>{
 if($('#review').open)return
 const cur=M.cur,st=$('#settings')
 if(st.open){if(e.key==='Escape'&&!e.defaultPrevented){e.preventDefault();cancelSettings()}else if(e.code==='KeyS'&&(e.ctrlKey||e.metaKey)&&!e.altKey){e.preventDefault();applyDraft(false)}return}
 if(!M.dialog.open && cur && workspaceKeys(e))return
 if(!M.dialog.open){if(e.key==='Escape'&&cur&&!cur.find.hidden){e.preventDefault();hideFind(cur);return}
  if(e.key==='F8'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey){e.preventDefault();if(!e.repeat)toggleBars();return}
  if(e.key==='F7'&&!e.ctrlKey&&!e.altKey&&!e.metaKey){if(spellActiveFor(cur)){e.preventDefault();gotoIssue(cur,e.shiftKey?-1:1);return}}
  if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){if(cur&&!cur.read&&openSpellMenuAtCursor(cur)){e.preventDefault();return}}
  if((e.ctrlKey||e.metaKey)&&!e.altKey){if(e.code==='Comma'){e.preventDefault();openSettings();return}
   if(e.code==='KeyS'&&!e.shiftKey){e.preventDefault();save(cur);return}if(e.code==='KeyS'&&e.shiftKey){e.preventDefault();save(cur,true);return}}}
 if(!cur||M.dialog.open)return
 if(!e.ctrlKey||e.altKey)return
 const k=e.code,btn:any={KeyO:'openDoc',KeyN:'fresh',KeyT:'fresh',KeyF:'find',Backslash:'split',Digit0:'percent',Numpad0:'percent',NumpadAdd:'larger',Equal:'larger',NumpadSubtract:'smaller',Minus:'smaller',KeyC:e.shiftKey?'all':null}[k];
 if(btn){e.preventDefault();$('#'+btn).click();return}
 if(k==='Tab'){e.preventDefault();show(M.tabs[(M.tabs.indexOf(cur)+(e.shiftKey?-1:1)+M.tabs.length)%M.tabs.length])}
 if(k==='KeyW'){e.preventDefault();close(cur)}
 if(!cur.read&&['KeyB','KeyI','KeyU'].includes(k)){e.preventDefault();style(({KeyB:'**',KeyI:'*',KeyU:'<u>'} as any)[k])}
},true)
export function hasDirty(){return M.tabs.some((t:any)=>dirty(t)||t.saving)}
if(native)getCurrentWindow().onCloseRequested(async(e:any)=>{e.preventDefault();if(M.tabs.some((t:any)=>t.saving))return toast('Дождитесь сохранения');if(!hasDirty()||confirm('Выйти и отменить несохранённые правки во вкладках?')){await flushSession();getCurrentWindow().destroy()}});else window.onbeforeunload=(e:any)=>{if(hasDirty()){e.preventDefault();e.returnValue=true}};
try{matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>{if(!M.draft&&M.committed.appearance.mode==='system')currentThemeVars(activeTheme())})}catch{/* ignore */}

/* ===== Старт ===== */
export const backend:Backend=native?nativeBackend():browserBackend()
M.backend=backend
const backend2=backend
async function boot(){
 initChrome()
 try{M.store=await loadStore(backend2)}catch(e){M.store=emptyState();M.store.warnings.push('Настройки не прочитаны: '+String(e));M.store.persistent=false}
 M.committed=M.store.settings
 currentThemeVars(activeTheme())
 scale(M.committed.editor.zoomPercent||100,false)
 for(const w of M.store.warnings)toast(w)
 show(create())
 startSpell()
 initWorkspace()
 initReview()
 if(native)await open('startup')
 await startSession()
 window.addEventListener('pagehide',flushSession)
 document.addEventListener('visibilitychange',()=>{if(document.hidden)flushSession()})
 watchPanes()
 ;(window as any).__lm={M,updateSpell,EditorView,paintReadSpell}
}
boot()
