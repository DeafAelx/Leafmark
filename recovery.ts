// Local history is separate from application settings and from the Markdown files.
import { M, native, invoke, create, show, dispose, toast } from './editor'
import { fileHandle } from './offline.js'
import { applyDocOverride } from './ui-layout'
import { spellSchedule } from './ui-spell'

export type Snapshot = { text:string; time:number }
type FileTab = { key:string; handle:FileSystemFileHandle; cursor:number; active:boolean }
type Archive = { versions:Snapshot[]; time:number; handle?:FileSystemFileHandle }
type Option = 'session'|'history'|'edge'
export function enabled(option:Option) {
  try { return localStorage.getItem('leafmark.'+option)!=='off' } catch { return true }
}

let db:Promise<IDBDatabase> | undefined
function database() {
  return db ??= new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('leafmark-workspace',1)
    req.onupgradeneeded=()=>{
      req.result.createObjectStore('session')
      req.result.createObjectStore('history').createIndex('time','time')
    }
    req.onerror=()=>reject(req.error)
    req.onsuccess=()=>resolve(req.result)
  })
}
async function read<T>(store:string,key:string):Promise<T|undefined>{
  const conn=await database()
  return new Promise((resolve,reject)=>{
    const req=conn.transaction(store).objectStore(store).get(key)
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
}
async function write(store:string,key:string,value:unknown){
  const conn=await database()
  return new Promise<void>((resolve,reject)=>{
    const tx=conn.transaction(store,'readwrite')
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error)
    const table=tx.objectStore(store)
    if(value===null)table.clear()
    else table.put(value,key)
    if(store==='history'&&value!==null){
      const req=table.index('time').openKeyCursor(null,'prev')
      let count=0
      req.onsuccess=()=>{
        const c=req.result
        if(!c)return
        if(++count>30)table.delete(c.primaryKey)
        c.continue()
      }
    }
  })
}

let warned=false
function warn(){
  if(!warned)toast('Локальное хранилище недоступно. История действует до закрытия вкладки.')
  warned=true
}
const keys=new WeakMap<FileSystemFileHandle,string>()
async function browserKey(handle:FileSystemFileHandle){
  const known=keys.get(handle)
  if(known)return known
  // File names alone are not unique. Never mix revisions of namesakes.
  if(enabled('history')){
    const table=(await database()).transaction('history').objectStore('history')
    const candidates=await new Promise<string[]>((resolve,reject)=>{
      const req=table.getAllKeys()
      req.onsuccess=()=>resolve(req.result.map(String).filter(k=>k.startsWith('web:'+handle.name+'/')))
      req.onerror=()=>reject(req.error)
    })
    for(const key of candidates){
      const item=await read<Archive>('history',key)
      if(item?.handle&&await handle.isSameEntry(item.handle))return key
    }
  }
  return 'web:'+handle.name+'/'+crypto.randomUUID()
}

export function bindFile(t:any){
  const handle=native?null:fileHandle(t.id)
  if(!t.path || (!native && handle?.kind!=='file'))return
  if(t.identity){
    // Saving a copy starts its own history, even if the two names match.
    clearTimeout(t.snapshotTimer)
    t.tracking=false
    t.versions=undefined
    t.lastSnapshot=undefined
  }
  const path=t.path
  t.identity=(native ? Promise.resolve('native:'+path) : browserKey(handle)).then(key=>{
    if(handle)keys.set(handle,key)
    return key
  }).catch(()=>{warn();return null})
  scheduleSession()
}

// Serialize checkpoints so a slow write cannot replace a newer snapshot.
let queue=Promise.resolve()
const MAX_CHARS=2_000_000
async function loadVersions(t:any,identity:Promise<string|null>|undefined){
  const key=await identity
  const memory=identity===t.identity?t.versions:undefined
  if(!key||memory)return memory??[]
  try{return (await read<Archive>('history',key))?.versions??[]}
  catch{warn();return []}
}
export function checkpoint(t:any,text:string){
  if(!enabled('history')||text===t.lastSnapshot||text.length>MAX_CHARS)return
  t.lastSnapshot=text
  const identity=t.identity, handle=native?undefined:fileHandle(t.id)
  const snapshot={time:Date.now(),text}
  queue=queue.then(async()=>{
    const key=await identity
    const previous=await loadVersions(t,identity)
    if(previous[0]?.text===text)return
    const versions=[snapshot,...previous].slice(0,20)
    let size=text.length
    for(let i=1;i<versions.length;i++){
      size+=versions[i].text.length
      if(size>MAX_CHARS){versions.length=i;break}
    }
    if(identity===t.identity)t.versions=versions
    if(key){
      await write('history',key,{versions,time:snapshot.time,handle})
      if(identity===t.identity)t.versions=undefined
    }
  }).catch(warn)
}
export function trackEdit(t:any){
  if(!enabled('history'))return
  if(!t.tracking || t.text.length>t.view.state.doc.length+128){
    if(t.text)checkpoint(t,t.text)
  }
  t.tracking=true
  clearTimeout(t.snapshotTimer)
  t.snapshotTimer=setTimeout(()=>{t.tracking=false;checkpoint(t,t.text)},1200)
}
export async function snapshots(t:any):Promise<Snapshot[]>{
  await queue
  const versions=await loadVersions(t,t.identity)
  return versions.filter((v:Snapshot)=>v.text!==t.text)
}
export async function clearHistory(){
  for(const t of M.tabs){
    clearTimeout(t.snapshotTimer)
    t.lastSnapshot=undefined;t.tracking=false
  }
  const clearing=queue.then(()=>{
    for(const t of M.tabs)t.versions=undefined
    return write('history','',null)
  })
  queue=clearing.catch(warn)
  await clearing
}

let ready=false, timer:number|undefined, standalone=false
let pending:FileTab[]=[]
let saving=Promise.resolve()
export function scheduleSession(){
  if(!ready||standalone||!enabled('session'))return
  clearTimeout(timer)
  timer=window.setTimeout(flushSession,300)
}
export async function flushSession(){
  clearTimeout(timer)
  if(!ready||standalone||!enabled('session'))return queue
  const tabs=M.tabs.filter((t:any)=>t.path).map((t:any)=>({
    id:t.id, cursor:t.view.state.selection.main.head, active:t===M.cur,
    identity:t.identity,handle:native?null:fileHandle(t.id)
  }))
  saving=saving.then(async()=>{
    if(native){
      await invoke('save_session',{tabs:tabs.map((t:any)=>[t.id,t.cursor,t.active])})
    }else{
      const files:FileTab[]=[]
      for(const tab of tabs){
        const key=await tab.identity
        if(key)files.push({key,handle:tab.handle,cursor:tab.cursor,active:tab.active})
      }
      await write('session','tabs',[...files,...pending])
    }
  }).catch(warn)
  await Promise.all([saving,queue])
}

function reopen(id:number,path:string,text:string,cursor:number){
  const t=create(path,text,id)
  M.uid=Math.max(id,M.uid)
  bindFile(t)
  applyDocOverride(t)
  const head=Math.max(0,Math.min(cursor,t.view.state.doc.length))
  t.view.dispatch({selection:{anchor:head},scrollIntoView:true})
  spellSchedule(t,0)
  return t
}
async function resumeBrowser(file:FileTab){
  const id=++M.uid
  keys.set(file.handle,file.key)
  const [path,text,other]=await invoke('load',{tab:id,mode:'resume',handle:file.handle})
  if(other)return M.tabs.find((t:any)=>t.id===other)
  return reopen(id,path,text,file.cursor)
}
function updatePending(){
  const button=document.getElementById('resumeTabs')!
  button.hidden=!pending.length
  if(pending.length)button.textContent='Вернуть «'+pending[0].handle.name+'»'
}
export async function startSession(){
  // An explicit Windows "Open with" window must not take over the main session.
  standalone=native&&!!M.cur.path
  const empty=M.cur
  let active,first,missing=0
  try{
    if(standalone||!enabled('session'))return
    if(native){
      const [tabs,skipped]=await invoke('restore_session',{first:M.uid+1})
      missing=skipped
      for(const [id,path,text,head,current] of tabs){
        const t=reopen(id,path,text,head)
        first??=t
        if(current)active=t
      }
    }else{
      const files=await read<FileTab[]>('session','tabs')??[]
      for(const file of files){
        try{
          if(await file.handle.queryPermission()!=='granted'){pending.push(file);continue}
          const t=await resumeBrowser(file)
          first??=t
          if(file.active)active=t
        }catch{missing++}
      }
    }
    if(first&&!empty.text&&!empty.path&&M.cur===empty&&M.tabs.includes(empty)){
      show(active??first)
      dispose(empty)
    }
    if(missing)toast('Не удалось открыть файлов: '+missing)
  }catch{toast('Не удалось восстановить прошлый сеанс.')}
  finally{ready=true;updatePending()}
}
export async function resumePending(){
  const file=pending[0]
  if(!file)return
  try{
    if(await file.handle.requestPermission()!=='granted')return
    const old=M.cur
    const t=await resumeBrowser(file)
    show(t)
    if(old!==t&&!old.text&&!old.path&&!old.revision)dispose(old)
  }catch{toast('Не удалось открыть файл.')}
  finally{pending.shift();updatePending();scheduleSession()}
}
export async function setOption(option:Option,value:boolean){
  localStorage.setItem('leafmark.'+option,value?'on':'off')
  if(option==='session'){
    if(value)scheduleSession()
    else{
      pending=[];updatePending()
      await saving
      if(native)await invoke('save_session',{tabs:[]})
      else await write('session','tabs',null)
    }
  }
}
