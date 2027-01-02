import {sourceExtensions} from './source'
import {EditorState,StateEffect,StateField,EditorSelection,Prec,Compartment,RangeSetBuilder,type Extension} from '@codemirror/state'
import {EditorView,Decoration,WidgetType,keymap,highlightActiveLine,lineNumbers,GutterMarker,gutter,lineNumberGutter} from '@codemirror/view'
import {history,historyKeymap,defaultKeymap,indentWithTab,invertedEffects,undo,redo} from '@codemirror/commands'
import {codeFolding,foldService,foldKeymap,foldEffect,unfoldEffect,foldedRanges,unfoldAll} from '@codemirror/language'
import {search,SearchQuery,setSearchQuery,findNext,findPrevious} from '@codemirror/search'
import {parse} from './offline.js'
export {undo,redo,findNext,findPrevious,unfoldAll,EditorView}
const syntax=new Compartment()
const setBreaks=StateEffect.define(), visual=StateEffect.define()
const breaks=StateField.define({create:()=>[],update(old,tr){
 for(const e of tr.effects)if(e.is(setBreaks))return e.value
 if(!tr.docChanged)return old
 const arr=old.slice();let shift=0
 tr.changes.iterChanges((a,b,c,d,ins)=>{const i=tr.startState.doc.lineAt(a).number-1,k=tr.startState.doc.lineAt(b).number-1-i;const n=ins.lines-1;arr.splice(i+shift,k,...Array.from({length:n},(_,j)=>old[i+Math.min(j,k-1)]||old[i]||old[0]||'\r\n'));shift+=n-k})
 return arr
}})
export const normal=(s)=>s.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n')
const delimiters=s=>s.match(/\r?\n/g)||[]
export function fileText(t){const st=t.view.state,ends=st.field(breaks);let j=0;return t.bom+st.doc.toString().replace(/\n/g,()=>ends[j++]||'\r\n')}
class Lead extends WidgetType{
 constructor(readonly i,readonly depth,readonly mark,readonly checked,readonly label,readonly tab,readonly coded=false){super()}
 eq(w){return this.coded===w.coded&&this.i===w.i&&this.depth===w.depth&&this.mark===w.mark&&this.checked===w.checked&&this.label===w.label}
 toDOM(){const el=document.createElement('span');el.contentEditable='false';const guide=document.createElement('span');guide.className='indent';guide.style.width=Math.min(this.depth*19,230)+'px';el.append(guide)
 if(this.mark==='check'){const b=document.createElement('input');b.type='checkbox';b.checked=this.checked;b.setAttribute('aria-label',this.label||'Задача');b.onchange=()=>this.tab.op('toggle',this.i);el.append(b);if(this.coded){el.append(document.createTextNode(this.label));el.title='Для редактирования снимите отметку'}}else if(this.mark){const m=document.createElement('span');m.className='bullet';m.textContent=this.mark;el.append(m)}return el}
}

function foldRange(t,doc,i) {
 let end=t.children[i]
 // A blank line between a task and the next heading is not a subsection.
 while(end>i&&!t.rows[end].raw.trim())end--
 return end>i ? {from:doc.line(i+1).to,to:doc.line(end+1).to} : null
}

// Keep the control next to its heading, even in a centered or indented document.
class FoldHandle extends WidgetType {
 constructor(readonly range:{from:number,to:number},readonly indent:number,readonly closed:boolean){super()}
 eq(other:FoldHandle){
  return this.range.from===other.range.from && this.range.to===other.range.to &&
   this.indent===other.indent && this.closed===other.closed
 }
 toDOM(view:EditorView){
  const button=document.createElement('button')
  button.type='button'
  button.className='lm-fold'
  button.style.transform='translateX('+this.indent+'px)'
  button.setAttribute('aria-expanded',String(!this.closed))
  button.title=this.closed?'Развернуть раздел':'Свернуть раздел'
  button.setAttribute('aria-label',button.title)
  button.onmousedown=e=>e.preventDefault()
  button.onclick=()=>{
   const range=this.range, head=view.state.selection.main.head
   view.dispatch({
    effects:(this.closed?unfoldEffect:foldEffect).of(range),
    selection:!this.closed&&head>range.from&&head<=range.to?{anchor:range.from}:undefined
   })
   view.focus()
  }
  return button
 }
}

function foldPlaceholder(view:EditorView,unfold:(event:Event)=>void){
 const button=document.createElement('button')
 button.type='button'
 button.className='lm-fold-more'
 button.title='Развернуть раздел'
 button.setAttribute('aria-label',button.title)
 button.onclick=e=>{unfold(e);view.focus()}
 return button
}

function decorate(t,doc,source,folds){
 const rows=parse(doc.toString()),all=[],atoms=[],depths=[];t.rows=rows;t.limits=[];t.children=[]
 const stack=[];for(let i=0;i<rows.length;i++){while(stack.length&&stack.at(-1)!==rows[i].parent)t.children[stack.pop()]=i-1;stack.push(i)}while(stack.length)t.children[stack.pop()]=rows.length-1
 rows.forEach((r,i)=>{
  const l=doc.line(i+1),start=l.from,level=depths[i]=r.parent==null||rows[r.parent].level?0:depths[r.parent]+1
  const cuts=[],lim=t.limits[i]={a:start,b:l.to,cuts,coded:false}
  const range=foldRange(t,doc,i)
  if(range){
   let closed=false
   folds.between(range.from,range.from,(from,to)=>{if(from===range.from){closed=true;range.to=to}})
   const widget=new FoldHandle(range,source?0:Math.min(level*19,230),closed)
   all.push(Decoration.widget({widget,side:-1}).range(start))
  }
  if(source||r.kind==='raw'){if(!source)all.push(Decoration.line({class:'raw'}).range(start));return}
  if(!l.length)all.push(Decoration.line({class:'lm-empty'}).range(start))
  const encoded=r.done&&r.raw.startsWith('<!-- leaf64:');const offset=r.done?r.raw.indexOf(r.prefix+r.body):0
  if(encoded||offset<0){
   all.push(Decoration.line({class:'done'}).range(start));const widget=new Lead(i,level,'check',true,r.body,t,true);
   const marker=Decoration.replace({widget}).range(start,l.to);all.push(marker);atoms.push(marker);lim.a=l.to;lim.coded=true;return
  }
  lim.a=start+offset+r.prefix.length;lim.b=lim.a+r.body.length
  const hide=(a,b,widget=null)=>{if(b<=a)return;const d=Decoration.replace(widget?{widget}:{}).range(a,b);all.push(d);atoms.push(d);cuts.push([a,b])}
  const mark=r.task?'check':r.kind==='ul'?'•':r.kind==='ol'?r.prefix.trim():''
  const lead=new Lead(i,level,mark,r.done,r.body,t)
  if(lim.a>start)hide(start,lim.a,lead);else if(level&&l.length)all.push(Decoration.widget({widget:lead,side:-1}).range(start))
  hide(lim.b,l.to)
  all.push(Decoration.line({class:[r.done?'done':'',r.level?'heading h'+r.level:'',r.kind==='q'?'quote':''].join(' ')}).range(start))
  const pat=/(`)([^`\n]+)`|(\*\*|~~|__|\*|_)(.+?)\3|(<u>)(.+?)<\/u>|(\[)([^\]]+)\]\([^)]*\)/g
  for(const m of r.body.matchAll(pat)){
   let token=m[1]||m[3]||m[5]||m[7],mid=m[2]||m[4]||m[6]||m[8],cls=({'**':'bold','__':'bold','_':'italic','*':'italic','~~':'strike','<u>':'underline','[':'link','`':'mono'} as any)[token],a=lim.a+m.index,b=a+token.length,c=b+mid.length
   if(token.includes('_')&&/\p{L}/u.test(r.body[m.index-1]||''))continue
   hide(a,b);hide(c,a+m[0].length);all.push(Decoration.mark({class:'lm-'+cls}).range(b,c))
  }
  // маркер строки (для темы: editor.marker)
  cuts.sort((a,b)=>a[0]-b[0])
 });return {ranges:Decoration.set(all,true),atomic:Decoration.set(atoms,true)}
}
function bounds(t,l){return t.limits[l.number-1]||{a:l.from,b:l.to,cuts:[],coded:false}}
function visiblePositions(t,l){const {a,b,cuts}=bounds(t,l);let pos=a,points=[a],k=0
 while(pos<b){while(k<cuts.length&&cuts[k][1]<=pos)k++;if(cuts[k]?.[0]===pos){pos=cuts[k][1];if(!points.length||points.at(-1)===a)points[points.length-1]=pos;continue}
 pos+=l.text.codePointAt(pos-l.from)>65535?2:1;points.push(pos)}return points}
export function position(t){const st=t.view.state,pos=st.selection.main.head,l=st.doc.lineAt(pos),points=visiblePositions(t,l);let col=0;while(col+1<points.length&&points[col+1]<=pos)col++;return {col,l,points}}
function goVertical(t,dir,extend){return v=>{
 const st=v.state,cur=st.selection.main,{col,l}=position(t);let j=l.number+dir
 const folded=foldedRanges(st);folded.between(0,st.doc.length,(from,to)=>{if(j>st.doc.lineAt(from).number&&j<=st.doc.lineAt(to).number)j=dir<0?st.doc.lineAt(from).number:st.doc.lineAt(to).number+1})
 if(j<1||j>st.doc.lines)return false
 const goal=t.goal??col,points=visiblePositions(t,st.doc.line(j)),head=points[Math.min(goal,points.length-1)]
 v.dispatch({selection:{anchor:extend?cur.anchor:head,head},scrollIntoView:true,userEvent:'select.vertical'});t.goal=goal;return true}}
function splice(v,from,to,insert,anchor=from+insert.length){v.dispatch({changes:{from,to,insert},selection:{anchor},scrollIntoView:true,userEvent:'input.edit'});return true}
function boundary(t,dir){return v=>{
 const {doc,selection}=v.state,sel=selection.main;if(!sel.empty||selection.ranges.length!==1||t.source)return false
 const {l,points}=position(t),i=l.number-1,r=t.rows[i],p=sel.head
 if(dir<0&&r?.prefix&&!r.body&&p>=l.from&&p<=l.to){return erase(t)}
 if(dir<0?p>points[0]:p<points.at(-1))return false
 const left=l.number+(dir<0?-1:0);if(left<1||left>=doc.lines)return true
 const one=doc.line(left),two=doc.line(left+1),a=t.rows[left-1],b=t.rows[left]
 if(!one.length)return splice(v,one.from,two.from,'',one.from+(bounds(t,two).a-two.from))
 if(!two.length)return splice(v,one.to,two.from,'',bounds(t,one).b)
 if(a?.done||b?.done){if(bounds(t,one).coded||bounds(t,two).coded)return true;const leftEnd=bounds(t,one).b;return splice(v,leftEnd,two.to,b.body+(a.done&&a.raw.startsWith('<!--')?' done -->':''),leftEnd)}
 return splice(v,one.to,bounds(t,two).a,'')
}}
export function erase(t){const v=t.view,{doc,selection}=v.state,l=doc.lineAt(selection.main.head);if((t.source?l.text:t.rows[l.number-1]?.body||'').trim())return false
 const from=l.number>1?l.from-1:0,to=l.number>1?l.to:Math.min(doc.length,l.to+1);v.focus();return splice(v,from,to,'')}
function enter(t){return v=>{
 const {doc,selection}=v.state,s=selection.main,l=doc.lineAt(s.head),r=t.rows[l.number-1],{points}=position(t)
 if(t.source||!s.empty||!r||r.kind==='raw')return splice(v,s.from,s.to,'\n')
 if(bounds(t,l).coded&&s.head===l.to)return splice(v,l.to,l.to,'\n');
 if(s.head<=points[0])return splice(v,l.from,l.from,'\n',points[0]+1)
 if(s.head>=points.at(-1)){
  const at=['ul','ol'].includes(r.kind)?doc.line((t.children[l.number-1]??l.number-1)+1).to:l.to
  let pre=['ul','ol','q'].includes(r.kind)?r.prefix.replace(/\[[xX]\]/,'[ ]'):'';if(r.kind==='ol')pre=pre.replace(/\d+/,x=>String(+x+1));return splice(v,at,at,'\n'+pre)
 }
 if(r.done&&r.raw.startsWith('<!--')){const z=bounds(t,l);return splice(v,s.head,z.b,' done -->\n'+r.prefix+doc.sliceString(s.head,z.b),s.head+10+r.prefix.length)}
 return splice(v,s.head,s.head,'\n'+(['ul','ol','q'].includes(r.kind)?r.prefix.replace(/\[[xX]\]/,'[ ]'):''))
}}

/* ---------- Необязательные расширения 0.3.0 ----------
 * Создаются один раз на вкладку; изменения темы и полей идут через Compartment,
 * без пересоздания EditorState (§14 PERF-03, COLOR-14). */
const suggestionEffect=StateEffect.define<{from:number,to:number}|undefined>()
const suggestionMark=StateField.define({
 create:()=>Decoration.none,
 update(value,tr){
  if(tr.docChanged)return Decoration.none
  for(const e of tr.effects)if(e.is(suggestionEffect)){
   const r=e.value
   return r?Decoration.set([Decoration.mark({class:'lm-suggestion'}).range(r.from,r.to)]):Decoration.none
  }
  return value
 },
 provide:field=>EditorView.decorations.from(field)
})
export function markSuggestion(view:EditorView,range?:{from:number,to:number},scroll=false){
 const effects:StateEffect<any>[]=[suggestionEffect.of(range)]
 if(scroll&&range)effects.push(EditorView.scrollIntoView(range.from,{y:'center'}))
 view.dispatch({effects})
}
const grammarEffect=StateEffect.define<readonly {from:number;to:number;message:string}[]>()
const grammarMarks=StateField.define({
 create:()=>Decoration.none,
 update(value,tr){
  if(tr.docChanged)return Decoration.none
  for(const e of tr.effects)if(e.is(grammarEffect)){
   return Decoration.set(e.value.map((m,i)=>Decoration.mark({
    class:'lm-grammar',attributes:{'data-finding':String(i),title:m.message}
   }).range(m.from,m.to)),true)
  }
  return value
 },
 provide:field=>EditorView.decorations.from(field)
})
export function markGrammar(view:EditorView,issues:readonly {from:number;to:number;message:string}[]){
 view.dispatch({effects:grammarEffect.of(issues)})
}
const themeComp=new Compartment(), spellComp=new Compartment(), layoutComp=new Compartment()
export const setThemeExt=StateEffect.define<Extension>()
export const setSpellExt=StateEffect.define<Extension>()
export const setLayoutExt=StateEffect.define<Extension>()
const spellMarks=StateField.define<{issues:{from:number;to:number;id:string}[],active:string|null}>({create:()=>({issues:[],active:null}),update(v,tr){
 // Spelling ranges refer to the previous revision and can exceed the new document length.
 if(tr.docChanged)return {issues:[],active:null}
 for(const e of tr.effects)if(e.is(setSpellIssues))return e.value
 return v
},provide:f=>EditorView.decorations.from(f,v=>{
 if(!v.issues.length)return Decoration.none
 const b=new RangeSetBuilder<Decoration>();for(const i of v.issues.slice().sort((a,b)=>a.from-b.from)){if(i.from<0)continue;b.add(i.from,Math.max(i.from,i.to),Decoration.mark({attributes:{'data-spell-id':i.id},class:'cm-spell-error'+(v.active===i.id?' cm-spell-active':'')}))}return b.finish()})})
const setSpellIssues=StateEffect.define<{issues:{from:number;to:number;id:string}[],active:string|null}>()
export function updateSpell(view:EditorView,issues:{from:number;to:number;id:string}[],active:string|null=null){view.dispatch({effects:setSpellIssues.of({issues,active})})}
/** Применить расширения через Compartment (без пересоздания состояния). */
export function reconfigure(view:EditorView,kind:'theme'|'spell'|'layout',ext:Extension){const c=kind==='theme'?themeComp:kind==='spell'?spellComp:layoutComp;view.dispatch({effects:(kind==='theme'?setThemeExt:kind==='spell'?setSpellExt:setLayoutExt).of(ext)})}
/** Прокрутить к позиции, сохранив верх якоря (для смены раскладки/темы). */
export function scrollAnchor(view:EditorView):{pos:number;offset:number}|null{const sc=view.scrollDOM;if(!sc.scrollTop)return null;const top=sc.getBoundingClientRect().top;const pos=view.posAtCoords({x:sc.getBoundingClientRect().left+30,y:top+4})??view.state.selection.main.head;const b=view.lineBlockAt(pos);return{pos,offset:b.top+view.documentPadding.top-sc.scrollTop}}
export function restoreAnchor(view:EditorView,a:{pos:number;offset:number}|null){if(!a)return;view.dispatch({effects:EditorView.scrollIntoView(a.pos,{y:'start',yMargin:0})});void a}

export function createEditor(t,host,text,notify){
 const mode=StateField.define({create:()=>false,update:(a,tr)=>tr.effects.find(e=>e.is(visual))?.value??a})
 const decor=StateField.define({create:st=>decorate(t,st.doc,false,foldedRanges(st)),update:(x,tr)=>tr.docChanged||tr.effects.some(e=>e.is(visual)||e.is(foldEffect)||e.is(unfoldEffect))?decorate(t,tr.newDoc,tr.state.field(mode),foldedRanges(tr.state)):x,provide:f=>[EditorView.decorations.from(f,x=>x.ranges),EditorView.atomicRanges.of(v=>v.state.field(f).atomic)]})
 t.showSource=()=>{t.source=!t.source;t.view.dispatch({effects:[visual.of(t.source),syntax.reconfigure(t.source?sourceExtensions:[])]});host.classList.toggle('source',t.source);t.view.focus()}
 const tabKey=out=>v=>{const s=v.state.selection.main,l=v.state.doc.lineAt(s.head),r=t.rows[l.number-1];if(t.source||!s.empty||!r||!['ul','ol','h'].includes(r.kind))return false;t.op(out?'outdent':'indent',l.number-1);return true}
 const keyList=[{key:'Alt-ArrowUp',run:()=>moveBlock(t,-1)},{key:'Alt-ArrowDown',run:()=>moveBlock(t,1)},{key:'Enter',run:enter(t)},{key:'Backspace',run:boundary(t,-1)},{key:'Delete',run:boundary(t,1)},{key:'Tab',run:tabKey(false),shift:tabKey(true)}]
 for(const dir of [-1,1])keyList.push({key:dir<0?'ArrowUp':'ArrowDown',run:goVertical(t,dir,false),shift:goVertical(t,dir,true)})
 // spellcheck="false" у contenteditable: при активном встроенном движке не должно быть двух конкурирующих подчёркиваний (§25.1).
 const state=EditorState.create({doc:normal(text),extensions:[mode,decor,syntax.of([]),breaks.init(()=>delimiters(text)),invertedEffects.of(tr=>tr.docChanged?[setBreaks.of(tr.startState.field(breaks))]:[]),themeComp.of(t.themeExt||[]),spellComp.of(t.spellExt||[]),layoutComp.of(t.layoutExt||[]),spellMarks,grammarMarks,suggestionMark,EditorView.contentAttributes.of({spellcheck:'false'}),history(),highlightActiveLine(),EditorView.editorAttributes.compute(['selection'],s=>s.selection.main.empty?{}:{class:'lm-selecting'}),EditorView.lineWrapping,search(),codeFolding({placeholderDOM:foldPlaceholder}),foldService.of((st,start)=>foldRange(t,st.doc,st.doc.lineAt(start).number-1)),keymap.of([...keyList,...foldKeymap,...historyKeymap,indentWithTab,...defaultKeymap]),EditorView.updateListener.of(u=>{if(u.docChanged||u.selectionSet){t.goal=null;notify(t,u.docChanged)}})]});return new EditorView({state,parent:host})
}
/** Move a selection or a whole task/heading branch without re-encoding Markdown. */
export function moveBlock(t,dir:number){
 const v=t.view,st=v.state,{doc}=st,s=st.selection.main
 if(t.read || st.selection.ranges.length!==1)return false
 const first=doc.lineAt(s.from).number
 let last=doc.lineAt(s.empty?s.to:s.to-1).number
 const row=t.rows[first-1]
 const branch=!t.source&&s.empty&&row&&['h','ul','ol'].includes(row.kind)
 if(branch)last=t.children[first-1]+1
 let prev=first-1,next=last+1
 if(dir<0?prev<1:next>doc.lines)return true
 if(branch){
  if(dir<0){
   while(prev>1&&t.rows[prev-1]?.parent!=null&&t.rows[prev-1].parent!==row.parent&&t.rows[prev-1].parent!==first-1){
    if(prev-1===row.parent)break
    prev=t.rows[prev-1].parent+1
   }
   if(t.rows[prev-1]?.parent!==row.parent)return true
  }else{
   if(!t.rows[next-1]||t.rows[next-1].parent!==row.parent)return true
   next=t.children[next-1]+1
  }
 }
 const block=doc.sliceString(doc.line(first).from,doc.line(last).to)
 const from=doc.line(dir<0?prev:first).from,to=doc.line(dir<0?last:next).to
 const other=dir<0?doc.sliceString(from,doc.line(first).from-1):doc.sliceString(doc.line(last).to+1,to)
 const shift=dir*(other.length+1)
 const clamp=(n:number)=>Math.min(doc.length,Math.max(0,n+shift))
 v.dispatch({changes:{from,to,insert:dir<0?block+'\n'+other:other+'\n'+block},
  effects:setBreaks.of(st.field(breaks)),selection:{anchor:clamp(s.anchor),head:clamp(s.head)},
  scrollIntoView:true,userEvent:'move.line'})
 v.focus()
 return true
}

export function replaceModel(t,s,line){const v=t.view,doc=v.state.doc,old=doc.toString(),next=normal(s);let a=0,k=0;while(a<old.length&&a<next.length&&old[a]===next[a])a++;while(k<Math.min(old.length,next.length)-a&&old[old.length-k-1]===next[next.length-k-1])k++
 const before=next.split('\n').slice(0,line).reduce((pos,x)=>pos+x.length+1,0);v.dispatch({changes:{from:a,to:old.length-k,insert:next.slice(a,next.length-k)},effects:setBreaks.of(delimiters(s)),selection:{anchor:Math.min(next.length,before+(next.split('\n')[line]?.length||0))},userEvent:'input.model'})}
export function query(t,q){t.view.dispatch({effects:setSearchQuery.of(new SearchQuery({search:q,literal:true}))})}
export function format(t,style,url){const v=t.view,s=v.state.selection.main;if(s.empty)return false;let str=v.state.sliceDoc(s.from,s.to),end=style==='['?`](${url})`:style==='<u>'?'</u>':style;let a=s.from,b=s.to;
 if(v.state.sliceDoc(Math.max(0,a-style.length),a)===style&&v.state.sliceDoc(b,Math.min(v.state.doc.length,b+end.length))===end){a-=style.length;b+=end.length;style=end=''}
 v.dispatch({changes:{from:a,to:b,insert:style+str+end},selection:{anchor:a+style.length,head:a+style.length+str.length},userEvent:'input.format'});v.focus();return true}
/** Замена диапазона (подсказка орфографии): одна транзакция, курсор после слова, фокус. */
export function replaceRange(t,from,to,insert){const v=t.view;if(from<0||to>v.state.doc.length||to<from)return false;v.dispatch({changes:{from,to,insert},selection:{anchor:from+insert.length},scrollIntoView:true,userEvent:'input.spell'});return true}
