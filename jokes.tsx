import React,{useState as state,useRef,useEffect} from 'react'
import {blank,statuses,line,match,copy,type Feedback,type Library,type Joke,type Version,type Slot} from './jokes-model.mts'
import type {JokesSend} from './jokes.mts'
import './jokes.css'

type Props={send:JokesSend,onMemory:(id:string)=>void,openId?:string,capture?:string}
const title=(j:Joke,i=j.preferred)=>line(j.versions[i]).trim().split('\n')[0].slice(0,95)||'Untitled'
const localDay=()=>new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10)
const recover='floorboard.jokes.pending.1'
type Meta=Pick<Joke,'tags'|'topic'|'language'|'collection'>
type Draft={id:string,rev:number,v:Version,meta?:Meta}
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
const norm=(s:string)=>s.toLowerCase().replace(/\s+/g,' ').trim()

export function Jokes({send,onMemory,openId,capture}:Props){
 const [library,show]=state<Library>({rows:[],set:[]}), [loaded,ready]=state(false)
 const {rows,set}=library
 const [id,select]=state(openId||''),[editing,detail]=state(Boolean(openId||capture))
 const [draft,write]=state<Draft>({id:'',rev:0,v:blank(capture||'')})
 const [error,fail]=state(''),[saving,busy]=state(false),[dirty,mark]=state(false)
 const [query,search]=state(''),[folder,filter]=state('Active'),[status,stage]=state(''),[limit,restrict]=state('')
 const [category,group]=state(''),[hide,conceal]=state(false),[compare,pair]=state<number>()
 const [mode,switchTo]=state<'workshop'|'set'|'rehearse'|'export'>('workshop')
 const [writer,privateCopy]=state(false),[message,notify]=state('')
 const [recovery,pending]=state<Draft>()
 const [version,versionAt]=state(0)
 const [meta,metaEdit]=state({tags:'',topic:'',language:'',collection:''})
 const current=rows.find(r=>r.id===id)
 const {v}=draft
 const input=useRef<HTMLTextAreaElement>(null)
 const savingRef=useRef<Promise<boolean>|null>(null)
 const last=useRef(draft)
 const changed=useRef(false), composing=useRef(false)
 const ref=useRef<HTMLElement>(null)
 function assign(d:Draft,unsaved=false){
  last.current=d;write(d);changed.current=unsaved;mark(unsaved)
  if(unsaved)try{localStorage.setItem(recover,JSON.stringify(d))}catch{fail('Recovery storage is full. Save before leaving.')}
 }
 function focus(j?:Joke,index=j?.preferred??0,open=true){
  select(j?.id||'');detail(open);pair(undefined);versionAt(index)
  assign({id:j?.id||'',rev:j?.rev||0,v:j?.versions[index]||blank('')})
  metaEdit({tags:j?.tags||'',topic:j?.topic||'',collection:j?.collection||'',language:j?.language||''})
  if(open)requestAnimationFrame(()=>input.current?.focus())
 }
 useEffect(()=>{
  let live=true
  send({op:'list'}).then(result=>{
   if(!live)return
   show(result);ready(true)
   const found=result.rows.find(r=>r.id===openId)
   if(openId&&!found)fail('That joke is no longer available.')
   const raw=localStorage.getItem(recover)
   if(capture&&!raw)assign({id:'',rev:0,v:blank(capture)},true);else focus(found||result.rows.sort((a,b)=>+b.pin-+a.pin||b.updated-a.updated)[0],undefined,!!openId)
   if(raw){pending(JSON.parse(raw));detail(true)}
  }).catch(()=>fail('Could not load notebook. Reopen Jokes to retry.'))
  return ()=>{live=false}
 },[send,openId,capture])
 function change(patch:Partial<Version>){
  fail('');assign({...draft,v:{...draft.v,...patch},meta},true)
 }
 async function flush():Promise<boolean>{
  if(savingRef.current){if(!await savingRef.current)return false;return flush()}
  if(!changed.current)return true
  if(composing.current)return false
  const snapshot=last.current
  if(!snapshot.id&&!snapshot.v.text.trim()){assign({id:'',rev:0,v:blank('')});localStorage.removeItem(recover);return true}
  if(!line(snapshot.v).trim()){
   fail('Write a line or discard the draft before leaving.')
   return false
  }
  if(recovery){fail('Resolve the recovered draft first.');return false}
  const action=async()=>{
   busy(true);fail('')
   try{
    const result=await send(snapshot.id?{op:'edit',id:snapshot.id,rev:snapshot.rev,version:snapshot.v,meta:snapshot.meta??meta}:{op:'create',text:snapshot.v.text})
    const saved=result.rows.find(j=>j.id===result.id)!
    show(result);select(saved.id);versionAt(saved.preferred)
    if(last.current===snapshot){
     assign({id:saved.id,rev:saved.rev,v:saved.versions[saved.preferred]})
     try{localStorage.removeItem(recover)}catch{fail('Saved. Recovery cache could not be cleared.')}
    }else assign({...last.current,id:saved.id,rev:saved.rev},true)
    return true
   }catch{fail('Not saved. Your draft remains here. Retry or copy it before reloading.');return false}
   finally{busy(false)}
  }
  savingRef.current=action()
  const ok=await savingRef.current
  savingRef.current=null
  return ok && (!changed.current||flush())
 }
 useEffect(()=>{
  const timer=dirty&&draft.id&&!error&&!saving?setTimeout(()=>void flush(),1050):undefined
  const before=(e:Event)=>(e as CustomEvent).detail.waitUntil(flush().then(ok=>{if(!ok)throw Error('Unsaved joke')}))
  const key=(e:KeyboardEvent)=>{
   if(e.isComposing||mode!=='workshop'||(e.target as HTMLElement)?.closest?.('dialog,[role=dialog]'))return
   if(e.ctrlKey&&(e.key==='s'||e.key==='Enter')){e.preventDefault();if(e.key==='Enter')void back();else void flush()}
   if(e.key==='Escape'){if(compare!==undefined)pair(undefined);else void back()}
  }
  window.addEventListener('floorboard-flush',before)
  window.addEventListener('keydown',key)
  return ()=>{clearTimeout(timer);window.removeEventListener('floorboard-flush',before);window.removeEventListener('keydown',key)}
 })
 async function back(){
  if(!await flush())return
  detail(false)
  requestAnimationFrame(()=>ref.current?.querySelector<HTMLButtonElement>('[aria-current=true]')?.focus())
 }
 async function apply(a:Parameters<JokesSend>[0],selectNew=true){
  if(saving||changed.current||savingRef.current)return
  busy(true);fail('')
  try{
   const result=await send(a);show(result)
   if(selectNew)focus(result.rows.find(r=>r.id===result.id),undefined,!!result.id)
  }catch{fail('Change failed. Reopen the notebook to check for newer edits.')}
  finally{busy(false)}
 }
 function patch(m:Partial<Joke>){
  if(current)void apply({op:'edit',id,rev:current.rev,meta:m})
 }
 const candidates=rows.filter(r=>r.folder===folder)
 const filtered=candidates.filter(j=>match(j,query)&&(!status||j.status===status)&&
  (!category||[j.collection,j.topic,j.language,...j.tags.split(',').map(t=>t.trim())].includes(category))&&
  (!limit||(limit==='Favorites'?j.favorite:limit==='Untested'?!j.feedback.length:limit==='One-liners'?line(j.versions[j.preferred]).length<=120:line(j.versions[j.preferred]).length>120)))
  .sort((a,b)=>+b.pin-+a.pin||b.updated-a.updated)
 const setRows=set.map(s=>({j:rows.find(r=>r.id===s.id)!,i:s.version}))
 const [target,goal]=state(5)
 const text=setRows.map(({j,i})=>copy(j,i,writer)).join('\n\n────\n\n')
 async function output(format:'txt'|'pdf'){
  try{
   const done=await window.floorboard.exportWriting!({title:writer?'Writer copy':'Stage copy',text,format})
   notify(done?'Export saved':'Cancelled')
  }catch{fail('Could not export. Choose a writable location.')}
 }
 function updateSet(next:Slot[]){void apply({op:'set',set:next,previous:set},false)}
 function go(next:typeof mode){void flush().then(ok=>{if(ok){switchTo(next);notify('')}})}
 const fields=(Object.keys(meta) as Array<keyof typeof meta>)
 const duplicate=rows.some(j=>j.id!==id&&j.folder==='Active'&&norm(line(v))&&[j.original,line(j.versions[j.preferred])].some(s=>norm(s)===norm(line(v))))
 const add=async()=>{if(await flush())focus()}
 if(!loaded)return <p role="status">{error||'Opening notebook…'}</p>
 if(mode==='rehearse'&&set.length)return <Stage entries={setRows} target={target} exit={()=>switchTo('set')} save={(j,f)=>void apply({op:'feedback',id:j.id,rev:j.rev,feedback:f},false)} error={error} busy={saving}/>
 return <section ref={ref} className={'jokes '+(editing?'editing':'')}>
  <div className="jk-top"><h1>Jokes</h1>
   <button className="quiet" aria-pressed={mode==='workshop'} onClick={()=>go('workshop')}>Notebook</button>
   <button className="quiet" aria-pressed={mode==='set'} onClick={()=>go('set')}>Set list · {set.length}</button>
   <button data-rehearse disabled={!set.length} onClick={()=>go('rehearse')}>Rehearse</button>
  </div>
  {error&&<p role="alert">{error}</p>}
  {recovery&&<div role="alert">An interrupted draft is available.
   <button onClick={()=>{
    const row=rows.find(r=>r.id===recovery.id)
    if(recovery.id&&(!row||row.rev!==recovery.rev)){fail('Saved version changed. Copy your draft from the preview first.');return}
    focus(row);if(recovery.meta)metaEdit(recovery.meta);assign(recovery,true);pending(undefined)
   }}>Recover</button>
   <button className="quiet" onClick={()=>{if(confirm('Discard recovered draft?')){pending(undefined);localStorage.removeItem(recover)}}}>Discard</button>
   <details><summary>Preview draft</summary><pre>{Object.values(recovery.v).filter(x=>typeof x==='string').join('\n')}</pre></details>
  </div>}
  {mode==='workshop'?<div className="jk-grid">
   <aside>
    <button className="jk-new" disabled={!!recovery||saving} onClick={add}>＋ New joke</button>
    <input aria-label="Search jokes" placeholder="Search all versions…" value={query} onChange={e=>search(e.target.value)}/>
    <details><summary>Filters · {filtered.length}</summary>
     <select aria-label="Folder" value={folder} onChange={e=>filter(e.target.value)}>{['Active','Archive','Trash'].map(s=><option key={s}>{s}</option>)}</select>
     <select aria-label="Filter status" value={status} onChange={e=>stage(e.target.value)}><option value="">All statuses</option>{statuses.map(s=><option key={s}>{s}</option>)}</select>
     <select aria-label="Material" value={limit} onChange={e=>restrict(e.target.value)}><option value="">All lengths & flags</option>{['Favorites','Untested','One-liners','Longer pieces'].map(s=><option key={s}>{s}</option>)}</select>
     <select aria-label="Topic, language, tags or collection" value={category} onChange={e=>group(e.target.value)}><option value="">All topics & collections</option>{[...new Set(candidates.flatMap(r=>[r.topic,r.language,r.collection,...r.tags.split(',').map(x=>x.trim())]).filter(Boolean))].map(s=><option key={s}>{s}</option>)}</select>
     <label><input type="checkbox" checked={hide} onChange={()=>conceal(!hide)}/> Hide punchlines</label>
     <button className="quiet" onClick={()=>{group('');filter('Active');search('');stage('');restrict('')}}>Clear filters</button>
    </details>
    <div className="jk-list">{filtered.map((r,i)=><button key={r.id} data-joke-open aria-current={id===r.id} onClick={async()=>{if(r.id===id){detail(true);return}if(await flush())focus(r)}}>
     <small>{r.pin?'Pinned · ':''}{r.status} {r.favorite?'★':''}{query?' · '+match(r,query):''}</small>
     <span dir="auto">{hide?(r.versions[r.preferred].structured?r.versions[r.preferred].setup:'')||'Joke '+(i+1):title(r)}</span>
    </button>)}</div>
    {!filtered.length&&<p>{rows.length?'No matches. Adjust filters.':'Capture a line while it’s fresh.'}</p>}
    <button className="quiet" onClick={async()=>{
     const raw=rows.filter(r=>r.folder==='Active'&&['Raw','Draft'].includes(r.status))
     if(!raw.length)return notify('No unfinished jokes.')
     const choice=raw[Math.floor(Math.random()*raw.length)]
     if(await flush()){if(choice.id===id)detail(true);else focus(choice)}
    }}>Random unfinished</button>
   </aside>
   <div className="jk-paper" key={id}>
    <div className="jk-bar"><button className="quiet jk-back" onClick={back}>← Back</button>
     <small role="status">{saving?'Saving…':dirty?'Unsaved':current?'Saved · V'+(version+1):'New line'}</small>
     <button disabled={saving||!dirty} onClick={()=>void flush()}>{error?'Retry':current?'Save revision':'Save joke'}</button>
     {dirty&&<button className="quiet" disabled={saving} onClick={()=>{focus(current);fail('');localStorage.removeItem(recover)}}>Discard</button>}
    </div>
    <fieldset disabled={!!recovery}>
     {current&&<div className="jk-bar">
      <select aria-label="Version" value={version} disabled={dirty||saving} onChange={e=>focus(current,+e.target.value)}>
       {current.versions.map((_,i)=><option value={i} key={i}>{i===0?'Original':'V'+(i+1)}{i===current.preferred?' · preferred':''}</option>)}
      </select>
      <button className="quiet" aria-pressed={v.structured} onClick={()=>change({structured:!v.structured,setup:v.setup||v.text,text:v.text||line(v)})}>{v.structured?'One-liner':'Structure'}</button>
      <button className="quiet" disabled={dirty||saving} onClick={()=>{
       pair(version)
       if(!v.structured)change({structured:true,setup:v.text,punchline:''})
       requestAnimationFrame(()=>{const field=ref.current?.querySelector<HTMLTextAreaElement>('.jk-punchline textarea');field?.focus();field?.select()})
      }}>Try another ending</button>
      <button data-compare className="quiet" disabled={current.versions.length<2} onClick={()=>pair(compare===undefined?(version===0?1:version-1):undefined)}>{compare===undefined?'Compare':'Close comparison'}</button>
     </div>}
     <div className={compare!==undefined?'jk-compare':''}><div>
     {(v.structured?['premise','setup','beat','punchline','follow','notes'] as const:['text'] as const).map(k=><label key={k} className={'jk-'+k}>
       {k==='text'?'One-liner':k==='notes'?'Delivery notes · private':k==='follow'?'Follow-up tags':k}
       <textarea onCompositionStart={()=>{composing.current=true}} onCompositionEnd={()=>{composing.current=false;if(changed.current)void flush()}} ref={k==='text'||k==='setup'?input:undefined} dir="auto" autoFocus={!current} rows={k==='text'?5:k==='setup'?3:2} placeholder={k==='text'?'Write the line exactly as you heard it…':''} value={v[k]} onChange={e=>change({[k]:e.target.value})}/>
     </label>)}
     </div>
     {compare!==undefined&&current&&<div><select aria-label="Compare version" value={compare} onChange={e=>pair(+e.target.value)}>{current.versions.map((_,i)=><option key={i} value={i}>{i?'V'+(i+1):'Original'}</option>)}</select>
      <pre dir="auto">{line(current.versions[compare])}</pre>
      <button disabled={dirty||saving} onClick={()=>void apply({op:'edit',id,rev:current.rev,preferred:compare})}>Prefer this version</button></div>}
     </div>
     {duplicate&&<p>Possible duplicate. This line also appears in another joke.</p>}
     {!current&&<p>Ctrl + Enter to save. Your first line stays available as Original.</p>}
     {current&&<><fieldset disabled={saving||dirty} className="jk-bar">
      <button disabled={current.folder!=='Active'||set.some(s=>s.id===id&&s.version===version)} onClick={()=>updateSet([...set,{id,version}])}>{set.some(s=>s.id===id&&s.version===version)?'In set':'Add V'+(version+1)+' to set'}</button>
      {version!==current.preferred&&<button className="quiet" onClick={()=>void apply({op:'edit',id,rev:current.rev,preferred:version})}>Make preferred</button>}
      <select aria-label="Status" value={current.status} onChange={e=>patch({status:e.target.value})}>{statuses.map(s=><option key={s}>{s}</option>)}</select>
      <button className="quiet" onClick={()=>patch({favorite:!current.favorite})}>{current.favorite?'★ Favorite':'☆ Favorite'}</button>
      <button className="quiet" onClick={()=>patch({pin:!current.pin})}>{current.pin?'Unpin':'Pin'}</button>
      {current.sourceId&&<button className="quiet" onClick={()=>onMemory(current.sourceId!)}>Source memory</button>}
     </fieldset>
     <details><summary>Organize & feedback · V{version+1}</summary>
      {fields.map(k=><label key={k}>{k}<input value={meta[k]} maxLength={500} onChange={e=>{const next={...meta,[k]:e.target.value};metaEdit(next);assign({...draft,meta:next},true)}}/></label>)}
      {current.feedback.filter(f=>f.version===version).map((f,i)=><p key={i}>{f.date} · {f.audience} · {f.reaction} · {f.notes}</p>)}
      <button disabled={dirty||saving} className="quiet" onClick={()=>patch({folder:current.folder==='Active'?'Archive':'Active'})}>{current.folder==='Active'?'Archive':'Restore'}</button>
      <button disabled={dirty||saving} className="quiet" onClick={()=>{if(current.folder!=='Trash')patch({folder:'Trash'});else if(confirm('Permanently delete this joke, all versions and feedback?'))void apply({op:'delete',id,rev:current.rev})}}>{current.folder==='Trash'?'Delete permanently':'Trash'}</button>
     </details></>}
    </fieldset>
   </div>
  </div>:mode==='set'?<>
    <h2>Running order</h2><p>Alt + ↑ / ↓ moves a selected item. Each slot keeps its chosen version.</p>
    {!set.length&&<p>Open a joke and choose Add to set.</p>}
    {setRows.map(({j,i},n)=>{
     const move=(delta:number)=>{
      const next=set.slice()
      if(!next[n+delta])return
      next.splice(n+delta,0,...next.splice(n,1));updateSet(next)
     }
     return <div className="jk-slot" key={j.id+'-'+i} tabIndex={0} onKeyDown={e=>{
      if(e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();move(e.key==='ArrowUp'?-1:1)}
     }}>
      <strong>{n+1}. {title(j,i)}</strong>
      <select aria-label="Performed version" value={i} onChange={e=>{const index=+e.target.value;if(set.some(s=>s.id===j.id&&s.version===index)){notify('This version is already in the set.');return}updateSet(set.map((s,k)=>k===n?{...s,version:index}:s))}}>{j.versions.map((_,k)=><option key={k} value={k}>V{k+1}</option>)}</select>
      <button className="quiet" disabled={!n} onClick={()=>move(-1)}>Up</button><button className="quiet" disabled={n===set.length-1} onClick={()=>move(1)}>Down</button>
      <button className="quiet" onClick={()=>updateSet(set.filter((_,k)=>n!==k))}>Remove</button>
     </div>
    })}
    <label>Target minutes<input type="number" min={1} max={240} value={target} onChange={e=>goal(+e.target.value)}/></label>
    <button disabled={!set.length} onClick={()=>{privateCopy(false);go('export')}}>Export set</button>
  </>:<>
    <button className="quiet" onClick={()=>go('set')}>← Set list</button>
    <h2>{writer?'Writer’s copy':'Stage copy'}</h2>
    <label><input type="checkbox" checked={writer} onChange={e=>{privateCopy(e.target.checked);notify('')}}/> Include private premise, notes and feedback</label>
    <pre dir="auto">{text}</pre><button onClick={()=>void output('txt')}>Save text</button><button onClick={()=>void output('pdf')}>Save PDF</button>
  </>}
  {message&&<p role="status">{message}</p>}
 </section>
}

function Stage({entries,target,exit,save,error,busy}:{entries:{j:Joke,i:number}[],target:number,exit:()=>void,save:(j:Joke,f:Feedback)=>void,error:string,busy:boolean}){
 const [pos,at]=state(0),[shown,reveal]=state(false),[start,begin]=state<number|null>(Date.now()),[elapsed,tick]=state(0),[carry,hold]=state(0)
 const {j,i}=entries[pos],v=j.versions[i]
 const root=useRef<HTMLDivElement>(null)
 function next(delta:number){
  if(entries[pos+delta]){at(pos+delta);reveal(false);root.current?.focus()}
 }
 useEffect(()=>{root.current?.focus()},[])
 useEffect(()=>{
  if(start!==null){
   const timer=setInterval(()=>tick(carry+Date.now()-start),250)
   return ()=>clearInterval(timer)
  }
 },[start,carry])
 const count=j.feedback.filter(f=>f.version===i).length
 return <div tabIndex={-1} className="jokes jk-stage" ref={root} onKeyDown={e=>{
  if(e.nativeEvent.isComposing||e.repeat||(e.target as HTMLElement).closest('input,textarea,select,[contenteditable=true]'))return
  if(e.key==='Escape')exit()
  if(e.key==='ArrowRight')next(1)
  if(e.key==='ArrowLeft')next(-1)
  if(e.code==='Space'&&!(e.target as HTMLElement).closest('button,summary')){e.preventDefault();reveal(!shown)}
 }}>
  <div className="jk-top">
   <strong>Rehearsal · {pos+1} / {entries.length} · V{i+1}</strong>
   <span>{Math.floor(elapsed/60000)}:{String(Math.floor(elapsed/1000)%60).padStart(2,'0')} / {target} min{elapsed>target*60000?' · Over time':''}</span>
   <button className="quiet" onClick={()=>{hold(elapsed);begin(start===null?Date.now():null);root.current?.focus()}}>{start===null?'Resume':'Pause'}</button>
   <button className="quiet" onClick={()=>{hold(0);tick(0);begin(Date.now());root.current?.focus()}}>Reset</button>
   <button onClick={exit}>Exit · Esc</button>
  </div>
  <div className="jk-script" dir="auto">
   {v.structured&&<p>{v.setup}{v.beat&&'\n\n'+v.beat}</p>}
   <p className="jk-end">{shown?v.structured?[v.punchline,v.follow].filter(Boolean).join('\n'):v.text:'•••'}</p>
  </div>
  <button className="quiet" disabled={!pos} onClick={()=>next(-1)}>← Previous</button>
  <button onClick={()=>{reveal(!shown);root.current?.focus()}}>{shown?'Hide':'Reveal'} · Space</button>
  <button className="quiet" disabled={pos===entries.length-1} onClick={()=>next(1)}>Next →</button>
  {error&&<p role="alert">{error}</p>}
  <details key={pos}><summary>Performance feedback · V{i+1} ({count})</summary>
   <form key={count} onSubmit={e=>{
    e.preventDefault()
    const form=new FormData(e.currentTarget)
    save(j,{version:i,date:String(form.get('date')),audience:String(form.get('audience')),reaction:String(form.get('reaction')),notes:String(form.get('notes'))})
   }}>
    <label>Date<input name="date" type="date" required defaultValue={localDay()}/></label>
    <label>Audience or room<input name="audience" maxLength={500}/></label>
    <label>Reaction<input name="reaction" required maxLength={500}/></label>
    <label>Notes<textarea name="notes"/></label>
    <button disabled={busy}>Record feedback</button>
   </form>
   {j.feedback.filter(f=>f.version===i).map((f,k)=><p key={k}>{f.date} · {f.audience} · {f.reaction} · {f.notes}</p>)}
  </details>
 </div>
}


