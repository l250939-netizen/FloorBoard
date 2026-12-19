import React,{useState,useEffect,useRef} from 'react'
import {StudyClock} from './study-clock.tsx'
import {App} from './views'
import {Journal} from './journal'
import {Jokes} from './jokes.tsx'
import type {Bridge,Saved} from './bridge'
import './desk.css'

const routes=['Today','Workflows','Study','Journal','Jokes','Settings'] as const
type Route=typeof routes[number]
const symbols=[
 'M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4 M8 15h3',
 'M3 4h7v7H3z M14 4h7v7h-7z M3 15h7v6H3z M14 15h7v6h-7z',
 'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
 'M5 3h14v18H5z M9 3v18 M12 8h4 M12 12h3',
 'M8 6a4 4 0 0 1 8 0v5a4 4 0 0 1-8 0z M5 11a7 7 0 0 0 14 0 M12 18v4 M9 22h6',
 'M3 7h5m4 0h9M3 17h9m4 0h5 M8 5h4v4H8z M12 15h4v4h-4z',
 'M4 12h16M12 4v16','M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6','M4 5h16M4 12h16M4 19h16']
function Icon({i}:{i:number}){return <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={symbols[i]}/></svg>}
const cacheKey='floorboard.quick.v2'
function restore(){
  try{return JSON.parse(localStorage.getItem(cacheKey)||'null') as {kind:string,text:string}|null}catch{return null}
}
async function flush(){
  const pending:Promise<void>[]=[]
  const e=new CustomEvent('floorboard-flush',{cancelable:true,detail:{waitUntil:(p:Promise<void>)=>pending.push(p)}})
  window.dispatchEvent(e)
  await Promise.all(pending)
  if(e.defaultPrevented)throw Error('Navigation cancelled')
}
type Go=(route:Route,id?:string)=>void
export function Desk({bridge:b}:{bridge:Bridge}){
  const [page,setPage]=useState<Route>('Today'),[id,setId]=useState<string>(),[collapsed,collapse]=useState(false)
  const [modal,show]=useState(''),[text,write]=useState(''),[kind,choose]=useState('Memory'),[problem,error]=useState('')
  const [items,list]=useState<Saved[]>([]),[source,link]=useState<string>(),[query,find]=useState('')
  const [notice,notify]=useState<{route:Route,id:string}|null>(null),[saving,lock]=useState(false)
  const [theme,apply]=useState(localStorage.getItem('desk.theme')||'system')
  const dialog=useRef<HTMLDialogElement>(null),working=useRef(false),back=useRef<HTMLElement|null>(null)
  const [generation,bump]=useState(0)
  useEffect(()=>{const q=matchMedia('(prefers-color-scheme: dark)');const set=()=>{document.documentElement.dataset.theme=theme==='system'?(q.matches?'dark':'light'):theme};set();q.addEventListener('change',set);localStorage.setItem('desk.theme',theme);return ()=>q.removeEventListener('change',set)},[theme])
  useEffect(()=>{b.edit({op:'list'}).then(list).catch(()=>error('Workflows unavailable.'))},[b,page,modal])
  useEffect(()=>b.onClose?.(async()=>{if(working.current)throw Error();await flush()}),[b])
  function dismiss(){
    if(working.current)return
    dialog.current?.close();show('');error('');back.current?.focus()
  }
  async function go(route:Route,target?:string){
    if(working.current)return
    try{
      await flush()
      dismiss();notify(null);setPage(route);setId(target);bump(n=>n+1)
      requestAnimationFrame(()=>{window.scrollTo(0,0);document.querySelector<HTMLElement>('.desk-page')?.focus()})
    }catch{error('Still here. Save pending edits before leaving.')}
  }
  function open(type:string){
    if(modal||document.querySelector('dialog[open]'))return
    back.current=document.activeElement as HTMLElement
    const recovered=restore()
    write(recovered?.text??'');choose(recovered?.kind??'Memory');link(undefined)
    find('');error('');show(type)
  }
  useEffect(()=>{
    if(!modal)return
    const d=dialog.current!
    d.showModal();d.querySelector<HTMLElement>('textarea,input')?.focus()
  },[modal])
  function persist(value:string,category:string){
    write(value);choose(category)
    try{
      if(value.trim())localStorage.setItem(cacheKey,JSON.stringify({kind:category,text:value}))
      else localStorage.removeItem(cacheKey)
      error('')
    }catch{error('Draft storage full. Save before leaving.')}
  }
  async function save(){
    if(working.current||!text.trim())return
    working.current=true;lock(true)
    try{
      const joke=kind==='Joke'
      const result=joke?await b.jokes!({op:'create',text,sourceId:source}):
        await b.journal!({op:'capture',kind:kind as 'Note'|'Memory'|'Story draft',body:text})
      if(!result.id)throw Error()
      if(!source)try{localStorage.removeItem(cacheKey)}catch{ /* committed in SQLite */ }
      working.current=false;dismiss()
      notify({route:joke?'Jokes':'Journal',id:result.id})
    }catch{error('Could not save. Your text is still here. Retry.')}
    finally{working.current=false;lock(false)}
  }
  useEffect(()=>{
    const keys=(e:KeyboardEvent)=>{
      if(e.isComposing||e.repeat||e.altKey||!e.ctrlKey)return
      const k=e.key.toLowerCase()
      if(modal==='capture'&&(k==='enter'||k==='s')){e.preventDefault();void save()}
      if(!modal&&(k==='k'||k==='n')){e.preventDefault();open(k==='k'?'search':'capture')}
    }
    window.addEventListener('keydown',keys)
    return ()=>window.removeEventListener('keydown',keys)
  })
  async function undo(){
    if(!notice||working.current)return
    working.current=true
    try{
      if(notice.route==='Journal'){
        const {entry}=await b.journal!({op:'get',id:notice.id})
        if(!entry||entry.revision!==1)throw Error()
        await b.journal!({op:'save',entry:{...entry,state:'trash'}})
      }else await b.jokes!({op:'edit',id:notice.id,rev:1,meta:{folder:'Trash'}})
      notify(null)
    }catch{error('This capture changed. Review the entry before moving it to Trash.')}
    finally{working.current=false}
  }
  function fromMemory(value:string,sourceId:string){
    open('capture');write(value);choose('Joke');link(sourceId)
  }
  const matches=(v:string)=>v.toLowerCase().includes(query.trim().toLowerCase())
  const destinations=routes.filter(matches),results=items.filter(r=>[r.name,...r.aliases].some(matches))
  return <div className={'desk'+(collapsed?' compact':'')}>
    <aside className="rail" aria-label="Main navigation">
      <div className="wordmark"><button title="Toggle navigation" onClick={()=>collapse(!collapsed)}><Icon i={8}/></button><b>FloorBoard</b></div>
      <button className="new" title="Quick capture" onClick={()=>open('capture')}><Icon i={6}/><span>Capture</span><kbd>Ctrl N</kbd></button>
      <button title="Search" onClick={()=>open('search')}><Icon i={7}/><span>Search</span><kbd>Ctrl K</kbd></button>
      {routes.map((r,i)=><button data-route={r} key={r} title={r} aria-label={r} aria-current={r===page?'page':undefined} onClick={()=>{if(r!==page)void go(r)}}><Icon i={i}/><span>{r}</span></button>)}
      {b.demo&&<small>Demo</small>}
    </aside>
    <div className="desk-page" tabIndex={-1} data-page={page}>
      {!modal&&problem&&<p role="alert">{problem}</p>}
      {notice&&<div className="receipt" role="status">Saved to {notice.route} <button onClick={()=>go(notice.route,notice.id)}>Open</button> <button className="quiet" onClick={undo}>Undo</button> <button className="quiet" onClick={()=>notify(null)}>Dismiss</button></div>}
      {page==='Today'?<Today b={b} items={items} go={go} capture={()=>open('capture')}/>:
       page==='Journal'?<Journal key={generation} send={b.journal!} onJoke={fromMemory} openId={id}/>:
       page==='Jokes'?<Jokes key={generation} send={b.jokes!} onMemory={target=>go('Journal',target)} openId={id}/>:
       <div className="standard">{page==='Settings'&&<Settings b={b} theme={theme} apply={apply}/>}
       {page==='Study'&&<StudyClock/>}<App key={generation} bridge={b} screen={page} initial={id}/></div>}
    </div>
    {modal&&<dialog ref={dialog} className="capture" aria-label={modal==='search'?'Search':'Quick capture'} onCancel={e=>{e.preventDefault();dismiss()}}>
      {modal==='search'?<><h2>Search the desk</h2>
        <input aria-label="Search" value={query} onChange={e=>find(e.target.value)} placeholder="Page, workflow or alias" onKeyDown={e=>{
          if(e.key==='Enter'&&!e.nativeEvent.isComposing){
            if(destinations.length===1)void go(destinations[0])
            else if(results.length===1)void go('Workflows',results[0].name)
          }
        }}/>
        {destinations.map(r=><button className="quiet" key={r} onClick={()=>go(r)}>{r}</button>)}
        {results.map(r=><button key={r.id} onClick={()=>go('Workflows',r.name)}>{r.name}</button>)}
        {!destinations.length&&!results.length&&<p>No matches. Search private writing inside its notebook.</p>}
      </>:<><h2>{source?'Preview linked joke':'Quick capture'}</h2>
        {!source&&<select aria-label="Save as" value={kind} onChange={e=>persist(text,e.target.value)}>{['Memory','Joke','Note','Story draft'].map(v=><option key={v} value={v}>{v}</option>)}</select>}
        <textarea rows={6} dir="auto" aria-label="Writing" placeholder="Start with one line…" value={text} disabled={saving} onChange={e=>source?write(e.target.value):persist(e.target.value,kind)}/>
        <p>{source?'The original memory stays unchanged.':'Esc keeps this local draft. Ctrl + Enter saves it.'}</p>
        <button disabled={!text.trim()||saving} onClick={save}>{saving?'Saving…':'Save'}</button>
        {!source&&<button className="delete" disabled={saving} onClick={()=>{if(confirm('Discard this capture?')){persist('',kind);dismiss()}}}>Discard</button>}</>}
      <button className="quiet" disabled={saving} onClick={dismiss}>Close</button>
      {problem&&<p role="alert">{problem}</p>}
    </dialog>}
  </div>
}
function Today({b,items,go,capture}:{b:Bridge,items:Saved[],go:Go,capture:()=>void}){
  const [pins,set]=useState<string[]>(JSON.parse(localStorage.getItem('pins')||'[]'))
  const [now,tick]=useState(Date.now),[due,remind]=useState<number>(),[ends,setEnds]=useState<number[]>([])
  const [failure,fail]=useState(false)
  useEffect(()=>{
    const timer=setInterval(()=>tick(Date.now()),1000)
    b.history().then(rows=>setEnds(rows.flatMap(row=>row.results.map(r=>r.end||0)))).catch(()=>fail(true))
    b.journal?.({op:'list'}).then(r=>remind(r.cards?.filter(x=>x.state==='active'&&x.due).map(x=>new Date(x.due).getTime()).sort((a,b)=>a-b)[0])).catch(()=>fail(true))
    return ()=>clearInterval(timer)
  },[b])
  const end=ends.filter(t=>t>now).sort((a,b)=>a-b)[0]
  const date=new Date(now)
  return <section className="today">
    <div className="dateline">{date.toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'})}</div>
    <h1>Today</h1>
    <div className="start-writing"><div><h2>What’s on your mind?</h2><p>Keep a memory, a note or a line for your next set.</p></div>
      <button onClick={capture}>Quick capture</button></div>
    <div className="desk-pair">
      <button onClick={()=>go('Journal')}><Icon i={3}/><span><strong>Journal</strong>Open your notebook</span> →</button>
      <button onClick={()=>go('Jokes')}><Icon i={4}/><span><strong>Jokes</strong>Work on a set</span> →</button>
    </div>
    <h2>Workflows</h2>
    {!items.length&&<button className="quiet" onClick={()=>go('Workflows')}>Create your first workspace</button>}
    {[...items].sort((a,c)=>Number(pins.includes(c.id))-Number(pins.includes(a.id))).map(r=>
      <div className="flowline" key={r.id}><button className="quiet" onClick={()=>go('Workflows',r.name)}>{r.name}</button>
        <small>{r.steps.length} {r.steps.length===1?'step':'steps'}</small><button className="quiet" aria-pressed={pins.includes(r.id)} onClick={()=>{
          const next=pins.includes(r.id)?pins.filter(x=>x!==r.id):[...pins,r.id];set(next);localStorage.setItem('pins',JSON.stringify(next))
        }}>{pins.includes(r.id)?'Unpin':'Pin'}</button></div>)}
    <p>{end?Math.ceil((end-now)/1000)+' seconds left':'No active timers'} · {due?(due<=now?'Reminder due':new Date(due).toLocaleString()):'No reminders'}</p>
    {failure&&<p role="alert">Some local records could not be loaded.</p>}
  </section>
}
function Settings({b,theme,apply}:{b:Bridge,theme:string,apply:(s:string)=>void}){
  const [paths,update]=useState<string[]>([]),[msg,message]=useState('')
  const refresh=(path?:string)=>b.permissions?.(path).then(update).catch(()=>message('Permissions could not be updated.'))
  useEffect(()=>{void refresh()},[b])
  return <><h1>Settings</h1>
    <label>Appearance<select value={theme} onChange={e=>apply(e.target.value)}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
    <details open><summary>Approved apps</summary>
    <p>Only the selected file can run, without arguments. Approval expires when it changes.</p>
    {!paths.length&&<p>No apps approved.</p>}
    {paths.map(path=><p key={path}><code>{path}</code> <button className="quiet" onClick={()=>{if(confirm('Revoke approval for '+path+'?'))void refresh(path)}}>Revoke</button></p>)}{msg}</details>
    <details><summary>Privacy &amp; shortcuts</summary><p>Writing is stored locally without encryption. Private text stays out of global search. Legacy copies remain in the archive below.</p>
    <p>Ctrl K · Search &nbsp; Ctrl N · Capture &nbsp; Ctrl S · Save writing &nbsp; Esc · Close dialog</p>
    <p>Voice and gestures require optional local tools and device permission. No background capture is enabled here.</p></details></>
}



