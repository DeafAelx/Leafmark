import {invoke as nativeInvoke} from '@tauri-apps/api/core'
import {getCurrentWindow} from '@tauri-apps/api/window'
import DOMPurify from 'dompurify'
import {browserInvoke} from './offline.js'
import {createEditor,position,erase,format,fileText,replaceModel,undo,redo,unfoldAll,EditorView,query,findNext,findPrevious} from './engine'
const native=!!window.__TAURI_INTERNALS__,invoke=native?nativeInvoke:browserInvoke
const $=s=>document.querySelector(s),work=$('#workspace'),dialog=$('#conflict')
let lastTitle;let tabs=[],panes=[],cur,uid=0,timer,zoom=100,opening=false,side=true
const make=(tag,parent,cls='',s='')=>{let el=document.createElement(tag);el.className=cls;el.textContent=s;parent.append(el);return el}
const title=t=>t.path.split(/[/\\]/).pop()||`Новый ${t.id}`
const dirty=t=>t.text!==t.base
function toast(msg){let el=$('#toast');el.textContent=msg;el.hidden=false;clearTimeout(timer);timer=setTimeout(()=>el.hidden=true,2700)}
function sync(t){
 t.tab.className='tab'+(panes.includes(t)?' shown':'')+(cur===t?' active':'');t.pane.classList.toggle('active',t===cur)
 const name=(t.conflict||t.error?'⚠ ':dirty(t)?'● ':'')+title(t);t.label.textContent=t.name.textContent=name;t.label.title=t.path||name;t.label.setAttribute('aria-pressed',String(t===cur));t.action.textContent=t.read?'Редактировать':'Читать'
 if(cur===t){document.title=title(t)+' — Leafmark';if(native&&lastTitle!==document.title){lastTitle=document.title;getCurrentWindow().setTitle(document.title).catch(()=>{})}
 $('#status').textContent=t.conflict?'Конфликт — решить':t.error?'Ошибка — повторить':t.saving?'Сохранение…':dirty(t)?'Не сохранено':t.path?'Сохранено':'Новый документ';$('#status').title=t.error||t.path||''}
}
function stats(){if(!cur)return;const {col,l}=position(cur);$('#pos').textContent=cur.read?'Чтение':`Стр ${l.number} · Стлб ${col+1}`;$('#del').hidden=cur.read||!!(cur.source?l.text:cur.rows[l.number-1]?.body||'').trim()}
function tools(){if(!cur)return;let t=cur;$('#mode').textContent=t.read?'Редактирование':'Чтение';$('#permission').hidden=!t.read;$('#allow').checked=t.allowed;$('#source').classList.toggle('on',t.source);$('#source').hidden=t.read;$('#editTools').hidden=t.read||t.source;$('#undo').disabled=$('#redo').disabled=t.read;$('#split').classList.toggle('on',panes.length===2);$('#split').textContent=panes.length===2?'◫ Одна панель':'◫ Две панели';$('aside').hidden=!side;stats();outline()}
function outline(){const t=cur;if(!t)return;const toc=$('#toc');toc.replaceChildren();let tasks=0,done=0;
 t.rows.forEach((r,i)=>{if(r.task){tasks++;if(r.done)done++}if(!r.level)return;let a=make('button',toc,'',r.body||'Раздел');a.style.paddingLeft=8+(r.level-1)*12+'px';a.onclick=()=>goto(t,i)})
 if(!toc.childElementCount)make('div',toc,'empty','Заголовки документа появятся здесь');$('#count').textContent=tasks?`${done} из ${tasks} задач`:''}
function goto(t,i){if(t.read){const anchor=nearest(t,i);if(anchor)t.reader.scrollTop+=anchor.getBoundingClientRect().top-t.reader.getBoundingClientRect().top-8}
 else{unfoldAll(t.view);let pos=t.view.state.doc.line(i+1).from;t.view.dispatch({selection:{anchor:pos},effects:EditorView.scrollIntoView(pos,{y:'start',yMargin:12})});t.view.focus()}}
function focusTab(t){if(cur===t)return;cur=t;for(const x of tabs)sync(x);tools();t.tab.scrollIntoView({inline:'nearest',block:'nearest'})}
function layout(t){
 for(const x of tabs){x.pane.hidden=!panes.includes(x);x.pane.style.order=String(panes.indexOf(x))}
 work.classList.toggle('dual',panes.length===2);focusTab(t);for(const x of tabs)sync(x);tools();for(const p of panes)p.view.requestMeasure();if(!t.read)t.view.focus();else t.reader.focus({preventScroll:true})
}
function show(t){if(!panes.includes(t))panes[Math.max(0,panes.indexOf(cur))]=t;layout(t)}
function split(other=null){
 if(panes.length===2&&!other){panes=[cur];layout(cur);return}
 const right=other||tabs.find(t=>t!==cur&&t.path)||tabs.find(t=>t!==cur)||create();if(right===cur)return;
 if(panes.length===1){side=false;panes=[cur,right]}else panes[1-panes.indexOf(cur)]=right;layout(right)
}
function schedule(t){clearTimeout(t.timer);if(t.path&&dirty(t)&&!t.conflict&&!t.saving&&!t.error)t.timer=setTimeout(()=>save(t),1000)}
function changed(t,doc){if(!t.view)return;if(doc){t.text=fileText(t);t.error=null;t.revision++;sync(t);schedule(t);if(cur===t)outline()}
 if(cur===t)stats()}
function create(path='',text='',id=++uid){
 const t={id,path,text,base:text,bom:text.startsWith('\ufeff')?'\ufeff':'',read:false,source:false,allowed:true,revision:0,render:0};tabs.push(t)
 t.tab=make('div',$('#tabs'),'tab');t.label=make('button',t.tab);t.label.onclick=e=>e.shiftKey?split(t):show(t);const x=make('button',t.tab,'','×');x.title='Закрыть (Ctrl+W)';x.onclick=()=>close(t);t.tab.onauxclick=e=>{if(e.button===1)close(t)}
 t.pane=make('div',work,'pane');const bar=make('div',t.pane,'panelTitle');t.name=make('span',bar);t.action=make('button',bar);t.action.onclick=()=>mode(t);
 t.pane.onpointerdown=()=>focusTab(t);t.pane.onfocusin=()=>focusTab(t);
 t.find=make('div',t.pane,'findBar');t.find.hidden=true;t.q=make('input',t.find);t.q.placeholder='Найти в документе';t.q.setAttribute('aria-label','Найти в документе');t.results=make('span',t.find);make('button',t.find,'','↑').onclick=()=>searchFor(t,-1);make('button',t.find,'','↓').onclick=()=>searchFor(t,1);make('button',t.find,'','×').onclick=()=>hideFind(t);t.q.oninput=()=>searchFor(t,0);t.q.onkeydown=e=>{if(e.key==='Enter')searchFor(t,e.shiftKey?-1:1);if(e.key==='Escape')hideFind(t)}
 t.host=make('div',t.pane,'holder');t.reader=make('div',t.pane,'reader');t.reader.tabIndex=0;t.reader.hidden=true;t.reader.onclick=e=>{const a=e.target.closest('a');if(a){e.preventDefault();if(/^https?:/.test(a.protocol))window.open(a.href,'_blank','noopener')}};
 t.op=(op,i,value='')=>operate(t,op,i,value);t.view=createEditor(t,t.host,text,changed);sync(t);return t
}
function dispose(t){clearTimeout(t.timer);tabs.splice(tabs.indexOf(t),1);t.view.destroy();t.pane.remove();t.tab.remove();invoke('forget',{tab:t.id}).catch(console.error)}
async function close(t){if(!t||t.saving||opening)return;if(dirty(t)&&!confirm(`Закрыть «${title(t)}» без сохранения?`))return;const i=tabs.indexOf(t);panes=panes.filter(p=>p!==t);dispose(t);if(!tabs.length)create();if(!panes.length)panes=[tabs[Math.min(i,tabs.length-1)]];layout(t===cur?panes[0]:cur)}
async function open(mode='open'){
 if(opening)return;const prior=cur,reload=mode==='reload',id=reload?prior.id:++uid;let kept=reload;
 if(reload&&(prior.saving||!confirm('Заменить ваши правки версией с диска?')))return;
 opening=true;if(reload)prior.pane.inert=true;
 try{const result=await invoke('load',{tab:id,mode});if(!result)return;const [path,s,other]=result;
 if(!reload){const existing=tabs.find(t=>t.id===other||native&&t.path&&t.path.toLowerCase()===path.toLowerCase());if(existing){show(existing);return}}
 if(reload){prior.view.destroy();prior.host.replaceChildren();Object.assign(prior,{text:s,base:s,bom:s.startsWith('\ufeff')?'\ufeff':'',conflict:false,error:null,read:false,source:false});prior.revision++;prior.render++;prior.host.hidden=false;prior.reader.hidden=true;prior.host.classList.remove('source');prior.view=createEditor(prior,prior.host,s,changed);layout(prior);return}
 const t=create(path,s,id);kept=true;const reuse=prior&&!prior.path&&!prior.text&&!prior.saving&&prior.revision===0;const idx=panes.indexOf(prior);if(reuse&&idx>=0){panes[idx]=t;dispose(prior)}show(t)
 }catch(e){alert('Не удалось открыть файл: '+String(e))}finally{opening=false;if(reload)prior.pane.inert=false;if(!kept)invoke('forget',{tab:id}).catch(console.error)}
}
async function save(t,copy=false){if(t.saving)return;if(t.conflict&&!copy){show(t);if(!dialog.open)dialog.showModal();return}if(!copy&&t.path&&!dirty(t))return;
 clearTimeout(t.timer);const snap=t.text;t.saving=true;t.error=null;sync(t);
 try{let name=await invoke('save',{tab:t.id,text:snap,copy});if(name){t.path=name;t.base=snap;t.conflict=false}}
 catch(e){if(String(e)==='CONFLICT'){t.conflict=true;if(t===cur&&!dialog.open)dialog.showModal()}else{t.error=String(e);toast(title(t)+': '+t.error)}}finally{t.saving=false;sync(t);schedule(t)}
}
function nearest(t,line){let target=null,dist=Infinity;for(const el of t.reader.querySelectorAll('[data-line]')){let d=Math.abs(+el.dataset.line-line);if(d<dist){dist=d;target=el;if(!d)break}}return target}
function place(t){if(t.read){let target=null,best=Infinity;const y=t.reader.getBoundingClientRect().top;for(const el of t.reader.querySelectorAll('[data-line]')){const offset=el.getBoundingClientRect().top-y;if(Math.abs(offset)<best){best=Math.abs(offset);target={line:+el.dataset.line,y:offset}}}return t.reader.scrollTop?target:null}
 const v=t.view,scroll=v.scrollDOM.scrollTop;if(!scroll)return null;const block=v.lineBlockAtHeight(Math.max(0,scroll-v.documentPadding.top));return {line:v.state.doc.lineAt(block.from).number-1,y:block.top+v.documentPadding.top-scroll}}
async function mode(t){const anchor=place(t);t.read=!t.read;t.host.hidden=t.read;t.reader.hidden=!t.read;t.find.hidden=true;query(t,'');tools();sync(t);
 if(t.read){t.reader.focus({preventScroll:true});await render(t,anchor)}else{t.render++;const v=t.view;v.requestMeasure();v.focus();if(anchor){unfoldAll(v);const line=v.state.doc.line(Math.min(v.state.doc.lines,anchor.line+1));v.requestMeasure({read:v=>v.lineBlockAt(line.from).top+v.documentPadding.top-anchor.y,write:y=>v.scrollDOM.scrollTop=y})}else v.scrollDOM.scrollTop=0}}
async function render(t,anchor=null){const id=++t.render;
 try{let [rows,html,marks=[]]=await invoke('view',{text:t.text});if(!t.read||id!==t.render||!tabs.includes(t))return;
 const root=t.reader;root.innerHTML=DOMPurify.sanitize(html,{ALLOWED_TAGS:'p b strong em i u s del a code pre blockquote h1 h2 h3 h4 h5 h6 hr br ul ol li span table thead tbody th td tr img div'.split(' '),ALLOWED_ATTR:['href','src','alt','title','start','data-leaf','data-line']});
 const groups=new Map();for(const [name,i] of marks){if(!groups.has(name))groups.set(name,[]);groups.get(name).push(i)}for(const [name,indices] of groups)root.querySelectorAll(name).forEach((el,j)=>{if(j<indices.length)el.dataset.line=indices[j]});
 const levels=[];rows.forEach((r,i)=>levels[i]=r.parent==null?0:levels[r.parent]+1);let depth=0;
 for(const el of root.children){let i=Number(el.dataset.line);if(/^H[1-6]$/.test(el.tagName))depth=levels[i]||0;el.style.marginLeft=Math.min(190,(native?depth:levels[i]||0)*19)+'px';if(/^H[1-6]$/.test(el.tagName))depth++}
 for(const n of root.querySelectorAll('span[data-leaf]')){const i=Number(n.dataset.leaf),r=rows[i];if(!r?.task)continue;n.replaceChildren();let li=n.closest('li');if(li)li.style.listStyle='none';if(t.allowed){const b=make('input',n);b.type='checkbox';b.checked=r.done;b.setAttribute('aria-label',r.body||'Задача');b.onchange=()=>{if(t.allowed)t.op('toggle',i)}}if(r.done){const span=document.createElement('span');span.className='done';while(n.nextSibling&&!['UL','OL','SPAN'].includes(n.nextSibling.nodeName))span.append(n.nextSibling);n.after(span)}if(!t.allowed)n.remove()}
 if(anchor){let el=nearest(t,anchor.line);if(el)root.scrollTop+=el.getBoundingClientRect().top-root.getBoundingClientRect().top-anchor.y}else root.scrollTop=0;
 if(!t.find.hidden)searchFor(t,0)
 }catch(e){toast(String(e))}}
async function operate(t,op,i,value){const rev=t.revision,anchor=place(t);try{const [s,line]=await invoke('edit',{text:t.text,i,op,value});if(!tabs.includes(t)||rev!==t.revision)return;replaceModel(t,s,line);if(t.read)await render(t,anchor);else if(cur===t)t.view.focus()}catch(e){toast(String(e));if(t.read)render(t,anchor)}}
function hideFind(t){t.find.hidden=true;query(t,'');if(t.read){t.q.value='';searchFor(t,0);t.reader.focus()}else t.view.focus()}
function searchFor(t,step){const q=t.q.value;if(!t.read){query(t,q);t.results.textContent=q?String(t.view.state.doc.toString().toLowerCase().split(q.toLowerCase()).length-1):'';if(q&&step)(step<0?findPrevious:findNext)(t.view);return}
 if(!step){for(const m of t.reader.querySelectorAll('mark'))m.replaceWith(m.textContent);t.reader.normalize();t.matches=[];t.hit=-1;
 if(q){let it=document.createTreeWalker(t.reader,NodeFilter.SHOW_TEXT),nodes=[];while(it.nextNode())nodes.push(it.currentNode);for(let n of nodes){let k;while((k=n.data.toLowerCase().indexOf(q.toLowerCase()))>=0){let part=n.splitText(k);n=part.splitText(q.length);const m=document.createElement('mark');m.textContent=part.data;part.replaceWith(m);t.matches.push(m)}}}}
 const hits=t.matches||[];t.results.textContent=q?String(hits.length):'';if(step&&hits.length){hits[t.hit]?.classList.remove('found');t.hit=(t.hit<0?(step<0?hits.length-1:0):(t.hit+step+hits.length)%hits.length);hits[t.hit].classList.add('found');hits[t.hit].scrollIntoView({block:'center'})}}
async function copyAll(){const s=cur.text.replace(/^\ufeff/,'');try{await navigator.clipboard.writeText(s)}catch{const a=make('textarea',document.body);a.value=s;a.select();const ok=document.execCommand('copy');a.remove();if(!ok)return toast('Нет доступа к буферу обмена')}toast('Markdown скопирован целиком')}
function scale(value){zoom=Math.max(50,Math.min(250,Math.round(value)));document.documentElement.style.setProperty('--font',16*zoom/100+'px');$('#percent').textContent=zoom+'%';localStorage.setItem('leaf-zoom',String(zoom));for(const t of panes)t.view.requestMeasure()}
function theme(dark){document.documentElement.classList.toggle('dark',dark);const name=dark?'dark':'light';localStorage.setItem('leaf-theme',name);if(native)getCurrentWindow().setTheme(name).catch(console.error)}
function style(token){if(cur.read)return;if(cur.view.state.selection.main.empty)return toast('Сначала выделите текст');let url=token==='['?prompt('Адрес ссылки https://'):'';if(token==='['&&!/^https?:\/\//i.test(url||''))return;format(cur,token,url)}
for(const b of document.querySelectorAll('[data-style]')){b.onmousedown=e=>e.preventDefault();b.onclick=()=>style(b.dataset.style)}
$('#block').onchange=e=>{cur.op('type',position(cur).l.number-1,e.target.value);e.target.value=''};
$('#mode').onclick=()=>mode(cur);$('#source').onclick=()=>{cur.showSource();tools()};$('#side').onclick=()=>{side=!side;tools()};$('#allow').onchange=()=>{cur.allowed=$('#allow').checked;render(cur,place(cur))};
$('#fresh').onclick=$('#addTab').onclick=()=>show(create());$('#openDoc').onclick=()=>open();$('#save').onclick=()=>save(cur);$('#copy').onclick=()=>save(cur,true);$('#all').onclick=copyAll;$('#del').onclick=()=>erase(cur);$('#split').onclick=()=>split();$('#theme').onclick=()=>theme(!document.documentElement.classList.contains('dark'));
$('#undo').onclick=()=>{undo(cur.view);cur.view.focus()};$('#redo').onclick=()=>{redo(cur.view);cur.view.focus()};$('#find').onclick=()=>{cur.find.hidden=false;cur.q.focus();cur.q.select();searchFor(cur,0)};$('#status').onclick=()=>{if(cur.conflict||cur.error)save(cur)};
$('#reload').onclick=()=>{dialog.close();open('reload')};$('#keep').onclick=()=>{dialog.close();save(cur,true)};$('#cancel').onclick=()=>dialog.close();
$('#smaller').onclick=()=>scale(zoom-10);$('#larger').onclick=()=>scale(zoom+10);$('#percent').onclick=()=>scale(100);
window.addEventListener('wheel',e=>{if(e.ctrlKey&&e.deltaY){e.preventDefault();scale(zoom-Math.sign(e.deltaY)*(Math.abs(e.deltaY)>45?10:Math.max(1,Math.round(Math.abs(e.deltaY)*zoom/100))))}},{passive:false,capture:true});
window.addEventListener('keydown',e=>{if(!cur||dialog.open)return;if(e.key==='Escape'&&!cur.find.hidden){e.preventDefault();hideFind(cur);return}if(!e.ctrlKey||e.altKey)return;
 const k=e.code,btn={KeyS:e.shiftKey?'copy':'save',KeyO:'openDoc',KeyN:'fresh',KeyT:'fresh',KeyF:'find',Backslash:'split',Digit0:'percent',Numpad0:'percent',NumpadAdd:'larger',Equal:'larger',NumpadSubtract:'smaller',Minus:'smaller',KeyC:e.shiftKey?'all':null}[k];
 if(btn){e.preventDefault();$('#'+btn).click();return}
 if(k==='Tab'){e.preventDefault();show(tabs[(tabs.indexOf(cur)+(e.shiftKey?-1:1)+tabs.length)%tabs.length])}
 if(k==='KeyW'){e.preventDefault();close(cur)}
 if(!cur.read&&['KeyB','KeyI','KeyU'].includes(k)){e.preventDefault();style({KeyB:'**',KeyI:'*',KeyU:'<u>'}[k])}
},true)
function hasDirty(){return tabs.some(t=>dirty(t)||t.saving)}
if(native)getCurrentWindow().onCloseRequested(e=>{e.preventDefault();if(tabs.some(t=>t.saving))return toast('Дождитесь сохранения');if(!hasDirty()||confirm('Выйти и отменить несохранённые правки во вкладках?'))getCurrentWindow().destroy()});else window.onbeforeunload=e=>{if(hasDirty()){e.preventDefault();e.returnValue=true}};
const themeName=localStorage.getItem('leaf-theme');theme(themeName?themeName==='dark':matchMedia('(prefers-color-scheme: dark)').matches);scale(+localStorage.getItem('leaf-zoom')||100);show(create());if(native)open('startup');
