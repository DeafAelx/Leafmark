/* Применение раскладки к панелям (Flow/Page), направляющие, линейки и тема
 * CodeMirror. Тема применяется CSS-переменными на :root, которые читают стили
 * .cm-* и .reader, поэтому её смена не пересоздаёт EditorState (COLOR-14/15). */
import {M, activeTheme, themeDef, resolvedById, currentThemeVars} from './editor'
import {applyOverride,computeFlow,computePage,mmToPx,rulerStep,UNIT_FACTORS,type LayoutConfig,type LayoutOverride,type Unit} from './layout'
import {overrideKey,setOverride,saveOverrides} from './settings-store'

/* ===== Тема CodeMirror ===== */
export function applyEditorThemeToTab(t:any,_res?:any){
 // Стили .cm-* в style.css читают переменные --lm-* с :root; достаточно инвалидировать измерение.
 try{t.view?.requestMeasure()}catch{/* ignore */}
}
export function applyCommittedTheme(){currentThemeVars(activeTheme())}

/* ===== Ключ документа для переопределений =====
 * Нативный режим: полный путь (нижний регистр, прямые слэши). Браузерный: у файла нет
 * стабильного пути, поэтому переопределение живёт только в сессии вкладки (session:<id>). */
export function bindDocKey(t:any){
 if(t.path){t.docKey=overrideKey(t.path,!!M.native,undefined)??('path:'+t.path.replace(/\\/g,'/').toLowerCase())}
 else if(!t.docKey)t.docKey='session:'+t.id
}
export function docKeyOf(t:any):string|null{if(!t)return null;if(!t.docKey)bindDocKey(t);return t.docKey||null}

/* ===== Действующая раскладка ===== */
function committedLayout():LayoutConfig{return M.committed.layout.config||M.baseLayout()}
export function layoutForTab(t:any):LayoutConfig{
 const base=committedLayout()
 const ov=docKeyOf(t)?M.store.overrides.overrides[docKeyOf(t)!]?.layout:null
 return applyOverride(base,ov||null)
}
/** Раскладка с учётом черновика диалога настроек: глобальный черновик или черновик для документа. */
export function draftLayoutFor(t:any,d:any):LayoutConfig{
 const ov=docKeyOf(t)?M.store.overrides.overrides[docKeyOf(t)!]?.layout:null
 if(d.layoutScope==='doc'&&M.draftTabRef===t)return structuredClone(d.layout)
 return applyOverride(d.layout,ov||null)
}
export function effectiveConfigFor(t:any):LayoutConfig{
 return M.draft?draftLayoutFor(t,M.draft):layoutForTab(t)
}
export function applyDocOverride(t:any){bindDocKey(t);applyLayoutToTab(t)}

/* ===== Пересчёт панелей ===== */
export function recomputeLayouts(){for(const t of M.tabs){if(M.panes.includes(t))applyLayoutToTab(t)}}
export function applyTabLayout(){for(const t of M.panes)applyLayoutToTab(t)}

/** Применить раскладку к панели вкладки. Ничего не меняет в документе и истории. */
export function applyLayoutToTab(t:any,cfg?:LayoutConfig){
 if(!t||!t.view||!t.pane)return
 const config=cfg||effectiveConfigFor(t)
 const zoom=M.zoom/100
 const ty=config.typography
 const root=t.pane as HTMLElement
 const isRead=!!t.read
 // Типографика (визуальная; исходные переводы строк и отступы не трогаем)
 root.style.setProperty('--lh',String(ty.lineHeight))
 root.style.setProperty('--lm-indent-step',Math.max(8,mmToPx(ty.listIndentMm)*zoom)+'px')
 root.style.setProperty('--lm-firstline',(mmToPx(ty.firstLineIndentMm)*zoom)+'px')
 root.style.setProperty('--lm-paragraph-align',ty.paragraphAlign==='left'?'left':ty.paragraphAlign)
 root.classList.toggle('lm-paragraph-align',ty.paragraphAlign!=='left')
 // Ширина панели: clientWidth уже без классического скроллбара (§24.2)
 const paneW=root.clientWidth
 if(!paneW)return // скрытая панель: нулевые измерения не сохраняем
 const contentHost:HTMLElement=isRead?t.reader:t.view.scrollDOM
 const availW=isRead?(t.reader.clientWidth||paneW):(t.view.scrollDOM.clientWidth||paneW)
 let info:any
 if(config.mode==='flow'){
  resetPageMode(t)
  const L=mmToPx(config.flow.leftMm)*zoom,R=mmToPx(config.flow.rightMm)*zoom,T=mmToPx(config.flow.topMm)*zoom,B=mmToPx(config.flow.bottomMm)*zoom
  const maxPx=config.flow.maxWidthMm==='fill'?'fill':mmToPx(config.flow.maxWidthMm as number)*zoom
  const g=computeFlow({paneClientWidth:availW,gutter:0,reservedTrailing:0,maxWidthPx:maxPx,leftPx:L,rightPx:R,topPx:T,bottomPx:B,align:config.flow.align,firstLineIndentPx:0})
  const padL=Math.max(0,g.x0)
  const padR=Math.max(g.effRight,availW-Math.max(0,g.x0)-g.width)
  root.style.setProperty('--lm-pad-l',padL+'px')
  root.style.setProperty('--lm-pad-r',padR+'px')
  root.style.setProperty('--lm-pad-t',Math.max(0,T)+'px')
  if(isRead){t.reader.style.padding=`${Math.max(0,T)}px ${padR}px ${Math.max(0,B)}px ${padL}px`}
  info={mode:'flow',g,padL,padR,padT:Math.max(0,T),effLeft:g.effLeft,effRight:g.effRight,width:g.width,narrow:g.narrow,paneW:availW}
  t.narrowNote.hidden=!g.narrow
  t.narrowNote.textContent=g.narrow?`Панель узкая: поля временно уменьшены (${Math.round(g.marginFactor*100)}%)`:'' 
 }else{
  const m=computePage(config,availW,M.zoom)
  const centerSlack=Math.max(0,(availW-m.shownW)/2)
  const padL=centerSlack+m.insetL*m.scale, padR=centerSlack+m.insetR*m.scale, padT=m.insetT*m.scale
  root.classList.add('lm-editing-page')
  root.style.setProperty('--lm-pad-l',padL+'px')
  root.style.setProperty('--lm-pad-r',padR+'px')
  root.style.setProperty('--lm-pad-t',padT+'px')
  info={mode:'page',m,padL,padR,padT,effLeft:m.insetL*m.scale,effRight:m.insetR*m.scale,width:m.contentW*m.scale,narrow:false,paneW:availW}
  t.narrowNote.hidden=true
  if(isRead){renderReadPages(t,config,m)}else{resetReadPages(t)}
 }
 t.layoutInfo=info
 updateGuides(t,config,zoom,info)
}

/* ----- Страничный режим чтения: листы заданного размера, пагинация по блокам ----- */
function resetReadPages(t:any){
 if(t.pageSheets){for(const s of t.pageSheets)s.remove();t.pageSheets=null}
 t.reader.classList.remove('lm-page-mode')
 t.reader.style.removeProperty('background');t.reader.style.removeProperty('padding');t.reader.style.removeProperty('align-items')
}
/** Раскладывает блоки предпросмотра по листам. Высоты измеряются ДО переноса. */
function renderReadPages(t:any,cfg:LayoutConfig,m:any){
 const root=t.reader
 // Вернуть блоки на место, если уже были разложены
 if(t.pageSheets){for(const s of t.pageSheets)s.remove();t.pageSheets=null;if(t.pageHold){for(const el of t.pageHold)root.append(el);t.pageHold=null}}
 const blocks:HTMLElement[]=Array.from(root.children).filter((el:any)=>!el.classList.contains('lm-page'))
 root.classList.add('lm-page-mode');root.style.padding='0';root.style.background='var(--lm-layout-canvas)';root.style.alignItems='center'
 if(!blocks.length){t.pageSheets=[];return}
 // Измеряем в текущем потоке (ширина колонки = contentW*scale)
 const colW=m.contentW*m.scale
 const prevWidth=root.style.width
 for(const b of blocks){b.style.width=colW+'px';b.style.fontSize=(18*m.scale)+'px'}
 const heights=blocks.map(b=>b.getBoundingClientRect().height||24)
 const availH=m.contentH*m.scale
 const sheets:HTMLElement[]=[]
 const mk=()=>{const sh=document.createElement('div');sh.className='lm-page';sh.style.width=Math.round(m.shownW)+'px';sh.style.height=Math.round(m.shownH)+'px';sh.tabIndex=-1
  const inner=document.createElement('div');inner.className='lm-page-inner';inner.style.left=Math.round(m.insetL*m.scale)+'px';inner.style.top=Math.round(m.insetT*m.scale)+'px';inner.style.width=Math.round(colW)+'px';inner.style.height=Math.round(m.contentH*m.scale)+'px';sh.append(inner);return {sh,inner}}
 let cur=mk(),used=0;sheets.push(cur.sh)
 for(let i=0;i<blocks.length;i++){
  const h=heights[i],isHead=/^H[1-6]$/.test(blocks[i].tagName)
  // Заголовок не оставляем внизу листа без следующего блока; строки таблиц/кода не рвём внутри блока.
  let need=h
  if(isHead&&i+1<blocks.length)need+=Math.max(heights[i+1],16)
  if(used>0&&used+need>availH+2){cur=mk();sheets.push(cur.sh);used=0}
  cur.inner.append(blocks[i]);used+=h
  // Очень длинный блок (больше листа) остаётся на своём листе целиком — содержимое не теряется, лист прокручивается вниз холстом.
 }
 for(const s of sheets)root.append(s)
 t.pageSheets=sheets;t.pageHold=blocks
 /** Якорь: ближайший лист к элементу с data-line. */
 t.pageAnchor=(line:number)=>{let best:any=null,bd=1e9;for(const s of sheets){for(const el of s.querySelectorAll('[data-line]')){const d=Math.abs(+((el as HTMLElement).dataset.line)-line);if(d<bd){bd=d;best=el}}}return best}
 void prevWidth
}
function resetPageMode(t:any){
 t.pane.classList.remove('lm-editing-page')
 t.pane.style.removeProperty('--lm-pad-l');t.pane.style.removeProperty('--lm-pad-r');t.pane.style.removeProperty('--lm-pad-t')
 if(t.pageSheets){/* листы уберёт resetReadPages при следующем рендере чтения */}
}

/* ===== Направляющие, маркер начала текста, линейки ===== */
export function updateGuides(t:any,cfg:LayoutConfig,zoom:number,info:any){
 const g=t.guides;if(!g)return
 g.replaceChildren()
 const show=!!(cfg.showMarginGuides||cfg.showOriginMarker||cfg.showRulers)
 g.hidden=!show
 if(!show)return
 const rulerH=cfg.showRulers?18:0, rulerV=cfg.showRulers?18:0
 if(cfg.showMarginGuides){
  const a=document.createElement('div');a.className='lm-guide';a.style.left=Math.round(rulerV+info.padL-rulerV)+'px';a.title='Левое поле';g.append(a)
  const b=document.createElement('div');b.className='lm-guide';b.style.left=Math.round(Math.max(0,t.pane.clientWidth-(info.mode==='page'?0:info.padR)))+'px';b.title='Правое поле';g.append(b)
 }
 if(cfg.showOriginMarker){
  const mk=document.createElement('div');mk.className='lm-guide-origin';mk.style.left=Math.round(info.padL)+'px';mk.style.top=Math.round(Math.max(rulerH,info.padT))+'px';mk.title='Начало текста';g.append(mk)
 }
 const h=t.rulerH,v=t.rulerV
 h.hidden=!cfg.showRulers;v.hidden=!cfg.showRulers
 if(!cfg.showRulers)return
 const unit=cfg.unit as Unit
 const scale=(info.mode==='page'?info.m.scale:1)*zoom
 const {major}=rulerStep(unit,scale)
 const pxPerUnit=UNIT_FACTORS[unit]*mmToPx(scale)
 h.replaceChildren();v.replaceChildren()
 const W=t.pane.clientWidth, originX=info.padL
 for(let val=0;originX+val*pxPerUnit<W;val+=major){const el=document.createElement('i');el.style.left=Math.round(originX+val*pxPerUnit)+'px';el.textContent=fmtQ(val);h.append(el)}
 const H=t.pane.clientHeight, originY=Math.max(rulerH,info.padT)
 for(let val=0;originY+val*pxPerUnit<H;val+=major){const el=document.createElement('i');el.style.top=Math.round(originY+val*pxPerUnit-rulerH)+'px';el.textContent=fmtQ(val);v.append(el)}
 void rulerV
}
const fmtQ=(v:number)=>Math.abs(v-Math.round(v))<1e-9?String(Math.round(v)):String(Math.round(v*100)/100)

/* ===== Переопределения на документ ===== */
export function hasDocOverride(t:any):boolean{const k=docKeyOf(t);return !!(k&&M.store.overrides.overrides[k])}
export function overrideLanguage(t:any):string|null{const k=docKeyOf(t);return (k&&(M.store.overrides.overrides[k] as any)?.language)||null}
export async function persistOverride(key:string,patch:{layout?:LayoutOverride|null;language?:string|null}):Promise<{ok:boolean;error?:string}>{
 const next=setOverride(M.store,key,patch)
 const r:any=await saveOverrides(M.backend,M.store,next)
 if(r.ok){for(const x of M.tabs){if(docKeyOf(x)===key){applyLayoutToTab(x);if(M.spell)M.spell.retab?.(x)}};return {ok:true}}
 return {ok:false,error:r.error}
}

/* ===== ResizeObserver: пересчёт при изменении ширины панелей ===== */
let ro:ResizeObserver|null=null
export function watchPanes(){
 if(ro){try{ro.disconnect()}catch{/* ignore */}}
 if(typeof ResizeObserver==='undefined')return
 let raf=0
 ro=new ResizeObserver(()=>{if(raf)return;raf=requestAnimationFrame(()=>{raf=0;recomputeLayouts()
  document.getElementById('side')?.setAttribute('aria-expanded',String(M.side&&!!document.querySelector('aside')?.getClientRects().length))})})
 // Tabs open and close after boot. Observe their persistent container.
 // layout() also recalculates both panes immediately on split/join.
 ro.observe(M.work)
}

export {themeDef,resolvedById}
