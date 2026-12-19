import React,{useState as state,useEffect as effect,useRef as ref} from 'react'
import {blank,dayOf,heading,type Writing,type Card} from './journal-model.mts'
import type {JournalSend} from './journal-store.mts'
import './journal.css'

type Props={send:JournalSend,onJoke:(text:string,sourceId:string)=>void,openId?:string,capture?:string}
const templates={'Blank':'','Daily reflection':'What stayed with me today?\n\n\nWhat will I do differently tomorrow?\n','Study recap':'What I learned\n\n\nWhat I still want to understand\n','Memory':'Where we were\n\n\nThe moment I want to remember\n'}
const none={query:'',tag:'',mood:'',from:'',to:'',photos:false,star:false,bin:'active'}
const dates=(day:string)=>new Date(day+'T12:00').toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric',year:'numeric'})
function meaningful(page:Writing){
 return !!(page.title.trim()||page.body.trim()||page.scenes.trim()||page.notes.trim()||page.ending.trim()||page.photos.length)
}
function photo(file:File){
 return new Promise<{id:string,data:string,caption:string}>((resolve,reject)=>{
   if(file.size>5_000_000||!['image/jpeg','image/png'].includes(file.type))return reject()
   const r=new FileReader()
   r.onload=()=>resolve({id:crypto.randomUUID(),data:String(r.result),caption:''})
   r.onerror=reject;r.readAsDataURL(file)
 })
}
function prose(text:string){
 return text.split('\n').map((line,i)=>{
  const parts=line.replace(/^## |^> /,'').replace(/^- \[ \] /,'☐ ').replace(/^- \[x\] /,'☑ ').replace(/^- /,'• ').split(/(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\(https:\/\/[^)]+\))/g)
  const body=parts.map((s,j)=>s.startsWith('**')?<strong key={j}>{s.slice(2,-2)}</strong>:s.startsWith('*')?<em key={j}>{s.slice(1,-1)}</em>:s.startsWith('[')&&s.includes('](https://')?<u key={j} title={s}>{s.slice(1,s.indexOf(']'))}</u>:s)
  return line.startsWith('## ')?<h3 key={i}>{body}</h3>:line.startsWith('> ')?<blockquote key={i}>{body}</blockquote>:<div key={i}>{line?body:<br/>}</div>
 })
}
export function Journal({send,onJoke,openId,capture}:Props){
 const [cards,setCards]=state<Card[]>([]),[drafts,setDrafts]=state<Writing[]>([]),[filters,setFilters]=state(none)
 const [entry,setEntry]=state<Writing>(),[status,setStatus]=state(''),[notice,notify]=state(''),[loading,load]=state(true)
 const [calendar,calendarMode]=state(false),[month,setMonth]=state(dayOf().slice(0,7)),[focus,focusMode]=state(false),[size,font]=state(19),[read,reading]=state(false)
 const [versions,setVersions]=state<Writing[]>([]),[modal,show]=state(''),[viewer,view]=state(''),[removed,undoPhoto]=state<Writing['photos'][number]>()
 const [selection,select]=state<string[]>([]),[meta,include]=state(false),[format,choose]=state<'txt'|'md'|'pdf'|'folder'>('md'),[preview,setPreview]=state(''),[expected,expect]=state<number[]>()
 const [memory,remember]=state(false),[matches,match]=state<string[]>(),[working,busy]=state(false)
 const [limit,showMore]=state(60)
 const checkpoint=ref(0)
 const current=ref<Writing|undefined>(undefined),dirty=ref(false),queue=ref(Promise.resolve()),timer=ref(0),input=ref<HTMLTextAreaElement>(null),last=ref<HTMLElement|null>(null),dialog=ref<HTMLDialogElement>(null),lock=ref(false)
 const undo=ref<Writing[]>([]),redo=ref<Writing[]>([])
 const filter=(v:Partial<typeof none>)=>setFilters(f=>({...f,...v}))
 const refresh=async()=>{const result=await send({op:'list'});setCards(result.cards!);setDrafts(result.drafts!);load(false)}
 function action(fn:()=>Promise<void>){
  if(lock.current)return
  lock.current=true;busy(true);notify('')
  fn().catch(()=>notify('Could not complete this action. Check the entry, available space and destination, then retry.')).finally(()=>{lock.current=false;busy(false)})
 }
 function flush(){
   clearTimeout(timer.current)
   clearTimeout(checkpoint.current)
   checkpoint.current=0
   const run=queue.current.then(async()=>{
    while(dirty.current&&current.current){
    const snapshot:Writing=current.current
    if(!snapshot.revision&&!meaningful(snapshot)){
      await send({op:'discard',id:snapshot.id})
      if(snapshot!==current.current)continue
      dirty.current=false;setStatus('');return
    }
    setStatus('Saving…')
    try{
     const {entry:saved}=await send({op:'save',entry:snapshot})
     if(current.current?.id!==snapshot.id)return
     const more=current.current!==snapshot
     current.current={...current.current,revision:saved!.revision}
     setEntry(current.current);dirty.current=more;setStatus(more?'Unsaved':'Saved')
     if(!more)await refresh()
    }catch(e){setStatus('Retry');notify(String(e).includes('conflict')?'Another edit was saved. Save a copy to keep both.':'Save failed. Keep this draft open and retry or save a copy.');throw e}
    }
   })
   queue.current=run.catch(()=>{})
   return run
 }
 function schedule(){
   dirty.current=true
   setStatus('Unsaved')
   clearTimeout(timer.current)
   // Periodically checkpoint continuous typing even before the idle commit.
   if(!checkpoint.current)checkpoint.current=window.setTimeout(()=>{
     checkpoint.current=0
     queue.current=queue.current.then(async()=>{
       const e=current.current
       if(!e||!dirty.current||!meaningful(e))return
       await send({op:'draft',entry:e})
     }).catch(()=>{if(dirty.current)setStatus('Unsaved')})
   },400)
   timer.current=window.setTimeout(()=>void flush().catch(()=>{}),900)
 }
 function replace(e?:Writing,changed=false){
   current.current=e;setEntry(e);dirty.current=false;setStatus(e?.revision?'Saved':'');notify('')
   undo.current=[];redo.current=[];undoPhoto(undefined);reading(false);focusMode(false)
   if(changed)schedule()
   requestAnimationFrame(()=>{if(e)input.current?.focus();else last.current?.focus()})
 }
 function patch(values:Partial<Writing>,record=true){
   const old=current.current;if(!old)return
   if(record){undo.current=[...undo.current.slice(-29),old];redo.current=[]}
   current.current={...old,...values};setEntry(current.current);schedule()
 }
 function travel(back:boolean){
   const from=back?undo:redo,to=back?redo:undo,previous=from.current.pop()
   if(!previous||!current.current)return
   to.current.push(current.current);patch({...previous,revision:current.current.revision},false)
 }
 function open(id:string){action(async()=>{
  await flush()
   if(!drafts.some(d=>d.id===id))replace((await send({op:'get',id})).entry)
  else notify('A recoverable draft exists. Recover or discard it first.')
 })}
 function fresh(body='',day=dayOf()){action(async()=>{await flush();replace(blank(body,day),!!body)})}
 function back(){action(async()=>{await flush();replace()})}
 effect(()=>{
   refresh().then(()=>{if(openId)open(openId);else if(capture!==undefined)fresh(capture)})
    .catch(()=>{load(false);notify('Journal unavailable. Retry loading your entries.')})
   const listener=(event:Event)=>{if(lock.current){event.preventDefault();return}(event as CustomEvent).detail.waitUntil(flush())}
   window.addEventListener('floorboard-flush',listener)
   const unload=(e:BeforeUnloadEvent)=>{if(dirty.current){e.preventDefault();e.returnValue=true}}
   window.addEventListener('beforeunload',unload)
   return ()=>{window.removeEventListener('beforeunload',unload);window.removeEventListener('floorboard-flush',listener);void flush().catch(()=>{})}
 },[openId,capture])
 effect(()=>{
  let live=true
  if(!filters.query){match(undefined);return}
  const t=setTimeout(()=>send({op:'list',query:filters.query}).then(r=>{if(live)match(r.cards!.map(c=>c.id))}).catch(()=>notify('Search failed. Retry.')),180)
  return ()=>{live=false;clearTimeout(t)}
 },[filters.query,cards])
 effect(()=>{
   function keys(e:KeyboardEvent){
     if(e.isComposing||e.repeat||modal||!current.current||document.querySelector('dialog[open]'))return
     if(e.ctrlKey&&(e.key.toLowerCase()==='s'||e.key==='Enter')){
       e.preventDefault();if(e.key==='Enter')back();else action(flush)
     }else if(e.key==='Escape'){e.preventDefault();if(focus)focusMode(false);else back()}
   }
   window.addEventListener('keydown',keys)
   return ()=>window.removeEventListener('keydown',keys)
 })
 effect(()=>{if(modal)dialog.current?.showModal();else dialog.current?.close()},[modal])
 const visible=cards.filter(c=>c.state===filters.bin&&(!matches||matches.includes(c.id))&&
    (!filters.from||c.day>=filters.from)&&(!filters.to||c.day<=filters.to)&&(!filters.photos||c.images)&&(!filters.star||c.favorite)&&
    c.tags.toLowerCase().includes(filters.tag.toLowerCase())&&c.mood.toLowerCase().includes(filters.mood.toLowerCase()))
   .sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.day.localeCompare(a.day)||b.updated-a.updated)
 const ids=selection.length?selection:entry?[entry.id]:[]
 const m=new Date(month+'-01T12:00'),days=new Date(m.getFullYear(),m.getMonth()+1,0).getDate()
 function attach(files:File[]){
  action(async()=>{
   const e=current.current!
   if(files.length+e.photos.length>12)throw Error()
   const added=await Promise.all(files.map(photo))
   patch({photos:[...current.current!.photos,...added]})
  })
 }
 function move(index:number,by:number){
   const p=[...entry!.photos];p.splice(index+by,0,...p.splice(index,1));patch({photos:p})
 }
 function wrap(prefix:string,suffix=''){
   const area=input.current;if(!area||!entry)return
   const {selectionStart:a,selectionEnd:b}=area
   const body=entry.body
   patch({body:body.slice(0,a)+prefix+body.slice(a,b)+suffix+body.slice(b)})
   requestAnimationFrame(()=>{area.focus();area.setSelectionRange(a+prefix.length,b+prefix.length)})
 }
 function changeState(value:Writing['state']){
   action(async()=>{patch({state:value});await flush();replace();notify(value==='trash'?'Moved to trash. Restore it from the Trash filter.':'Entry updated.')})
 }
 function exportDialog(){action(async()=>{await flush();setPreview('');include(false);show('Export')})}
 const today=dayOf()
 const onDay=cards.filter(c=>c.state==='active'&&c.day!==today&&c.day.slice(5)===today.slice(5))
 return <div className={'jr'+(entry?' has-entry':'')+(focus?' focus':'')}>
  {notice&&<div role="alert" className="jr-alert">{notice} <button onClick={()=>notify('')}>Dismiss</button></div>}
  <aside className="jr-list">
   <div className="jr-row"><h1>Journal</h1><button data-journal-new onClick={()=>fresh()}>+ New entry</button></div>
   <input type="search" aria-label="Search journal" placeholder="Search your entries" value={filters.query} maxLength={500} onChange={e=>filter({query:e.target.value})}/>
   <div className="jr-row"><button aria-pressed={!calendar} onClick={()=>calendarMode(false)}>Timeline</button><button aria-pressed={calendar} onClick={()=>calendarMode(true)}>Calendar</button>
    <button onClick={()=>{setMonth(today.slice(0,7));setFilters({...none,from:today,to:today})}}>Today</button></div>
   {calendar&&<div className="jr-calendar"><input type="month" aria-label="Jump to month" value={month} onChange={e=>e.target.value&&setMonth(e.target.value)}/>
    <div>{['Su','Mo','Tu','We','Th','Fr','Sa'].map(d=><small key={d}>{d}</small>)}{Array.from({length:days},(_,i)=>{
     const day=month+'-'+String(i+1).padStart(2,'0')
     return <button key={day} style={i?{}:{gridColumnStart:m.getDay()+1}} className={cards.some(c=>c.day===day&&c.state===filters.bin)?'written':''} aria-pressed={filters.from===day&&filters.to===day} onClick={()=>filter({from:day,to:day})}>{i+1}</button>
    })}</div><button onClick={()=>fresh('',filters.from||today)}>Write on {filters.from||today}</button></div>}
   <details><summary>Filters · {filters.bin}</summary>
     <select aria-label="Folder" value={filters.bin} onChange={e=>filter({bin:e.target.value})}><option value="active">Active</option><option value="archived">Archived</option><option value="trash">Trash</option></select>
     {(['tag','mood','from','to'] as const).map(k=><label key={k}>{k}<input type={k==='from'||k==='to'?'date':'text'} value={filters[k]} onChange={e=>filter({[k]:e.target.value})}/></label>)}
     <label><input type="checkbox" checked={filters.photos} onChange={e=>filter({photos:e.target.checked})}/> With photos</label>
     <label><input type="checkbox" checked={filters.star} onChange={e=>filter({star:e.target.checked})}/> Favorites</label>
     <label><input type="checkbox" checked={memory} onChange={e=>remember(e.target.checked)}/> On this day</label>
   </details>
   {(JSON.stringify(filters)!==JSON.stringify(none)||selection.length>0)&&<button onClick={()=>{setFilters(none);select([])}}>Clear filters and selection</button>}
   {memory&&onDay.length>0&&<section><b>On this day</b><button onClick={()=>remember(false)}>Hide</button>{onDay.map(c=><button key={c.id} onClick={()=>open(c.id)}>{heading(c)}</button>)}</section>}
   {selection.length>0&&<button onClick={exportDialog}>Export selected ({selection.length})</button>}
   {drafts.map(d=><section key={d.id}><b>Interrupted draft · {d.day}</b>
    <button onClick={()=>action(async()=>{await flush();replace(d,true)})}>Recover</button>
    <button onClick={()=>action(async()=>{if(confirm('Discard the interrupted draft?')){await send({op:'discard',id:d.id});await refresh()}})}>Discard</button></section>)}
   {loading?<p>Opening journal…</p>:!visible.length?<p>{cards.length?'No matching entries.':'Your first page is ready.'}</p>:null}
   {visible.slice(0,limit).map((c,i)=><React.Fragment key={c.id}>
     {(!i||visible[i-1].day!==c.day||visible[i-1].pinned!==c.pinned)&&<h3>{c.pinned?'Pinned · ':''}{dates(c.day)}</h3>}
     <div className="jr-item">
       <button data-journal-entry aria-current={entry?.id===c.id} onClick={e=>{last.current=e.currentTarget;open(c.id)}}>
         <strong dir="auto">{c.favorite?'★ ':''}{heading(c)}</strong>
         {c.title&&<span dir="auto">{c.excerpt}</span>}
         <small>{[c.kind,c.mood,c.images?c.images+' photos':'',c.due?'Due '+c.due.replace('T',' '):''].filter(Boolean).join(' · ')}</small>
       </button>
       {c.state!=='trash'&&<input type="checkbox" aria-label={'Select '+heading(c)+' for export'} checked={selection.includes(c.id)} onChange={e=>select(e.target.checked?[...selection,c.id]:selection.filter(id=>id!==c.id))}/>}
     </div>
   </React.Fragment>)}
   {limit<visible.length&&<button onClick={()=>showMore(n=>n+60)}>Show more · {visible.length-limit} remaining</button>}
  </aside>
  <section className="jr-paper">
  {!entry?<div className="jr-empty"><p>{dates(today)}</p><h2>A page for today</h2><p>Start with a line or choose a prompt.</p>
   {Object.entries(templates).map(([k,v])=><button key={k} onClick={()=>fresh(v)}>{k}</button>)}</div>:
   <div className="jr-sheet" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(e.dataTransfer.files.length)attach(Array.from(e.dataTransfer.files))}}>
    <div className="jr-row jr-top"><button onClick={back}>← Back</button><span role="status">{status}</span>
     <button disabled={working||!dirty.current} onClick={()=>action(flush)}>{status==='Retry'?'Retry':'Save'}</button>
     <button aria-pressed={focus} onClick={()=>focusMode(!focus)}>{focus?'Exit focus':'Focus'}</button>
     <button onClick={()=>font(Math.max(16,size-1))} aria-label="Decrease font">A−</button>
     <button onClick={()=>font(Math.min(30,size+1))} aria-label="Increase font">A+</button>
    </div>
    {status==='Retry'&&<button onClick={()=>replace({...entry,id:crypto.randomUUID(),revision:0},true)}>Save a copy</button>}
    <div className="jr-row">
     <input type="date" aria-label="Entry day" value={entry.day} onChange={e=>e.target.value&&patch({day:e.target.value})}/>
     <button aria-pressed={entry.favorite} onClick={()=>patch({favorite:!entry.favorite})}>{entry.favorite?'★ Favorite':'☆ Favorite'}</button>
     <button aria-pressed={entry.pinned} onClick={()=>patch({pinned:!entry.pinned})}>{entry.pinned?'Pinned':'Pin'}</button>
     <button aria-pressed={read} onClick={()=>reading(!read)}>{read?'Edit':'Read'}</button>
    </div>
    <input className="jr-title" aria-label="Entry title" dir="auto" placeholder="Untitled" value={entry.title} maxLength={1000} onChange={e=>patch({title:e.target.value})}/>
    {read?<div className="jr-prose" dir="auto" style={{fontSize:size}}>{prose(entry.body)}</div>:<>
      <div className="jr-row jr-commands">
       {([['Heading','## '],['Bold','**','**'],['Italic','*','*'],['List','- '],['Task','- [ ] '],['Quote','> '],['Link','[','](https://)']] as const).map(([label,p,s])=><button key={label} onClick={()=>wrap(p,s)}>{label}</button>)}
       <button disabled={!undo.current.length} onClick={()=>travel(true)}>Undo</button><button disabled={!redo.current.length} onClick={()=>travel(false)}>Redo</button>
      </div>
      <textarea ref={input} data-journal-body className="jr-prose" aria-label="Entry text" dir="auto" maxLength={200000} placeholder="What do you want to remember?" style={{fontSize:size}} value={entry.body}
       onPaste={e=>{if(e.clipboardData.files.length){e.preventDefault();attach(Array.from(e.clipboardData.files))}}}
       onChange={e=>patch({body:e.target.value})}/>
    </>}
    <div className="jr-row"><small>{entry.body.trim()?entry.body.trim().split(/\s+/).length:0} words</small>
    <label className="jr-photo">Add photos<input aria-label="Add photos" type="file" multiple accept="image/jpeg,image/png" onChange={e=>{attach(Array.from(e.target.files||[]));e.target.value=''}}/></label>
    <small>Paste or drop · PNG or JPEG · 5 MB each</small></div>
    {entry.photos.map((p,i)=><div className="jr-row" key={p.id}>
     {p.data?<button onClick={()=>{view(p.data!);show('Photo')}}><img loading="lazy" width={72} alt={p.caption||'View photo'} src={p.data}/></button>:<span>Photo unavailable</span>}
     <input aria-label={'Caption '+(i+1)} placeholder="Caption" value={p.caption} maxLength={1000} onChange={e=>patch({photos:entry.photos.map(item=>item===p?{...p,caption:e.target.value}:item)})}/>
     <button disabled={!i} onClick={()=>move(i,-1)}>Earlier</button><button disabled={i===entry.photos.length-1} onClick={()=>move(i,1)}>Later</button>
     <button onClick={()=>{undoPhoto(p);patch({photos:entry.photos.filter(x=>x!==p)})}}>Remove</button>
    </div>)}
    {removed&&!entry.photos.some(p=>p.id===removed.id)&&<button onClick={()=>{patch({photos:[...entry.photos,removed]});undoPhoto(undefined)}}>Undo removal</button>}
    {entry.link&&<button onClick={()=>open(entry.link!)}>Open linked entry</button>}
    <details><summary>Details, tags and reminder {entry.mood&&' · '+entry.mood}</summary>
      <label>Type<select value={entry.kind} onChange={e=>patch({kind:e.target.value as Writing['kind']})}>{['Memory','Note','Story draft'].map(k=><option key={k}>{k}</option>)}</select></label>
      {(['tags','mood','place','people','context','reference','due'] as const).map(k=><label key={k}>{k==='due'?'Reminder':k==='reference'?'PDF or study reference':k}<input type={k==='due'?'datetime-local':'text'} value={entry[k]} maxLength={1000} onChange={e=>patch({[k]:e.target.value})}/></label>)}
      <label>Related memory<select value={entry.link||''} onChange={e=>patch({link:e.target.value||undefined})}><option value="">None</option>{cards.filter(c=>c.id!==entry.id&&c.state!=='trash').map(c=><option key={c.id} value={c.id}>{heading(c)}</option>)}</select></label>
    </details>
    {entry.kind==='Story draft'&&(['scenes','ending','notes'] as const).map(k=><label key={k}>{k==='scenes'?'Scene blocks':k==='ending'?'Alternate endings':'Production notes'}<textarea value={entry[k]} maxLength={50000} onChange={e=>patch({[k]:e.target.value})}/></label>)}
    <div className="jr-row">
     <button disabled={!meaningful(entry)} onClick={()=>action(async()=>{await flush();replace({...blank(entry.body),title:entry.title.slice(0,960)+' · Director’s Cut',kind:'Story draft',link:entry.id},true)})}>Create Director’s Cut</button>
     <button onClick={()=>{const el=input.current;const passage=el?.value.slice(el.selectionStart,el.selectionEnd);if(!passage?.trim()){notify('Select a passage in Edit mode first.');return}action(async()=>{await flush();onJoke(passage,entry.id)})}}>Turn selection into joke</button>
    </div>
    <div className="jr-row">
     <button disabled={!entry.revision} onClick={()=>action(async()=>{await flush();setVersions((await send({op:'history',id:entry.id})).history!);show('Revision history')})}>History</button>
     <button disabled={entry.state==='trash'||(!meaningful(entry)&&!selection.length)} onClick={exportDialog}>{selection.length?'Export selected':'Export'}</button>
     {entry.state==='active'?<><button disabled={!meaningful(entry)} onClick={()=>changeState('archived')}>Archive</button><button disabled={!meaningful(entry)} onClick={()=>changeState('trash')}>Trash</button></>:<button onClick={()=>changeState('active')}>Restore</button>}
     {entry.state==='trash'&&<button onClick={()=>action(async()=>{if(confirm('Permanently delete this journal entry, photos and revisions?')){await flush();await send({op:'purge',id:entry.id,revision:current.current!.revision});replace();await refresh()}})}>Delete forever</button>}
     {(!entry.revision||dirty.current)&&<button onClick={()=>action(async()=>{if(confirm('Discard unsaved changes?')){clearTimeout(timer.current);await queue.current;await send({op:'discard',id:entry.id});replace();await refresh()}})}>Discard draft</button>}
    </div>
   </div>}
  </section>
  <dialog ref={dialog} aria-label={modal||'Journal'} onClose={()=>show('')}>
    <div className="jr-row"><h2>{modal}</h2><button onClick={()=>show('')}>Close</button></div>
    {modal==='Photo'&&<img style={{maxHeight:'70vh',maxWidth:'100%'}} alt="Full photo" src={viewer}/>}
    {modal==='Revision history'&&<>{!versions.length&&<p>No earlier revisions.</p>}{versions.map(v=><details key={v.revision}><summary>Revision {v.revision} · {v.day}</summary><pre>{v.title}{'\n'}{v.body}</pre><button onClick={()=>action(async()=>{
      const restored={...v,photos:v.photos.map(p=>({...p,data:entry?.photos.find(x=>x.id===p.id)?.data}))}
      patch({...restored,revision:current.current!.revision});await flush();replace((await send({op:'get',id:v.id})).entry);show('')
    })}>Restore as new revision</button></details>)}</>}
    {modal==='Export'&&<>
     <select aria-label="Export format" value={format} onChange={e=>{choose(e.target.value as typeof format);setPreview('')}}><option value="md">Markdown</option><option value="txt">Plain text</option><option value="pdf">Printable PDF</option><option value="folder">Markdown folder with photos and captions</option></select>
     <label><input type="checkbox" checked={meta} onChange={e=>{include(e.target.checked);setPreview('')}}/> Include private metadata and production notes</label>
     <p>{ids.length} selected · {format==='folder'?'Includes original images and embedded metadata.':'No photos or captions.'} Choose a new destination.</p>
     <pre>{preview}</pre>
     <button disabled={working} onClick={()=>action(async()=>{
       const r=await send({op:'export',ids,format,meta,preview:!preview,expected})
       if(r.preview){setPreview(r.preview);expect(r.versions)}else if(!r.cancelled){show('');notify('Export saved.')}
     })}>{preview?'Save export':'Preview contents'}</button>
    </>}
    {notice&&<p role="alert">{notice}</p>}
  </dialog>
 </div>
}
