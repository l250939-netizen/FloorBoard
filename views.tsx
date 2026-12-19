import {coordinate,type StudyRun} from './study.mts'
import React, {useState} from 'react'
import type {Bridge,Saved} from './bridge'
import type {WorkspaceDraft as Draft} from './workspaces.mts'
import {search,samples,move,problem,shortcut,type Step} from './editor.mts'

import {resolveIntent,type Resolution} from './intent.mts'
import {speech,type VoiceSend} from './voice.mts'

function Voice({send,edit}:{send:VoiceSend,edit:(text:string)=>void}){
  const [enabled,enable]=useState(false)
  const [status,setStatus]=useState('')
  const [control]=useState(()=>speech(send,setStatus,edit))
  React.useEffect(()=>{
    const stop=()=>control.cancel()
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape')stop()}
    window.addEventListener('blur',stop)
    document.addEventListener('visibilitychange',stop)
    window.addEventListener('keydown',key)
    return ()=>{
      window.removeEventListener('blur',stop)
      document.removeEventListener('visibilitychange',stop)
      window.removeEventListener('keydown',key)
      stop()
    }
  },[control])
  return <fieldset>
    <label><input type="checkbox" checked={enabled} onChange={e=>{
      control.cancel();enable(e.target.checked);setStatus('')
    }}/> Enable local voice input</label>
    {enabled&&<>
      <p>Audio is discarded. A transcript replaces the command above. Find may use cloud processing if configured.</p>
      <button type="button" style={{touchAction:'none'}} onBlur={()=>control.cancel()}
        onPointerDown={e=>{
          if(e.button!==0||!e.isPrimary)return
          e.currentTarget.setPointerCapture(e.pointerId)
          void control.start()
        }}
        onPointerUp={()=>control.release()} onPointerCancel={()=>control.cancel()}
        onKeyDown={e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();if(!e.repeat)void control.start()}}}
        onKeyUp={e=>{if(e.key===' '||e.key==='Enter')void control.release()}}>
        Hold to talk (10 s)</button>
      <button type="button" onClick={()=>control.cancel()}>Cancel (Esc)</button>
      <p role="status">{status}</p>
    </>}
  </fieldset>
}

export function CommandBar({rows,run}:{rows:Saved[],run:(row:Saved)=>void}){
  const [input,setInput]=useState('')
  const [result,setResult]=useState<Resolution>()
  const generation=React.useRef(0)
  return <form className="finder" onSubmit={async event=>{
    event.preventDefault()
    const token=++generation.current
    setResult(undefined)
    const resolver=globalThis.window?.floorboard?.resolve
    const next=await (resolver?resolver(input):resolveIntent(input,rows)).catch(()=>({message:'Choose a workspace below.',ids:[]}))
    if(token===generation.current) setResult(next)
  }}>
    <label>Find a workspace <input placeholder="Type a name or alias…" maxLength={300} value={input}
      onChange={event=>{generation.current++;setResult(undefined);setInput(event.target.value)}}/></label>
    <button disabled={!input.trim()}>Find</button>
    {globalThis.window?.floorboard?.voice&&<Voice send={globalThis.window.floorboard.voice} edit={text=>{
      generation.current++;setResult(undefined);setInput(text)
    }}/>}
    <p role="status">{result?.message}</p>
    {rows.filter(row=>result?.ids.includes(row.id)).map(row=>
      <button type="button" key={row.id} onClick={()=>run(row)}>Review {row.name} ({row.id.slice(0,8)})</button>)}
  </form>
}

export function Home({rows,open,remove,run}:{run:(row:Saved)=>void,rows:Saved[],open:(d:Draft,p?:Saved)=>void,remove:(id:string)=>void}) {
  return <>
    <div className="title"><h1>Workspaces</h1>
      <button onClick={()=>open({name:'',aliases:[],steps:[]})}>Create workspace</button></div>
    <CommandBar key={JSON.stringify(rows.map(r=>[r.id,r.revision]))} rows={rows} run={run}/>
    {!rows.length && <p>No saved workspaces yet. Start with a sample or create your own.</p>}
    <div className="shelf">{rows.map(r=><article className="workspace" key={r.id}>
      <div className="meta"><span>{r.steps.length} {r.steps.length===1?'step':'steps'}</span>{r.aliases.length>0 && <span>{r.aliases.join(' · ')}</span>}</div>
      <h2>{r.name}</h2>
      <ol>{r.steps.map((s,i)=><li key={i} className={s.kind!=='timer'&&!s.enabled?'muted':''}>
        <span>{s.kind==='timer'?s.minutes+' min':s.label}</span>
        <small>{s.kind!=='timer'&&!s.enabled?'Skipped':s.kind}</small></li>)}</ol>
      <div className="actions"><button onClick={()=>run(r)}>Review and run</button>
      <button className="quiet" onClick={()=>open(r,r)}>Edit and preview</button>
      <button className="delete" onClick={()=>{if(confirm('Delete '+r.name+'?')) remove(r.id)}}>Delete</button></div>
    </article>)}</div>
    <details><summary>Sample presets</summary>
      <p>These use fictional paths and websites.</p>
      {samples.map(s=><button className="quiet" key={s.name} onClick={()=>open(s)}>{s.name}</button>)}
    </details>
  </>
}

export function App({bridge,screen,initial}:{bridge:Bridge,screen?:string,initial?:string}) {
  const [filter,filterBy]=useState(initial??'')
  const [rows,setRows] = useState<Saved[]>([])
  const [version,setVersion] = useState('')
  const [draft,setDraft] = useState<Draft>()
  const [previous,setPrevious] = useState<Saved>()
  const [preview,setPreview] = useState(false)
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [history,setHistory] = useState<import('./execution.mts').Run[]>([])
  const [privateData,setPrivate]=useState<import('./archive.mts').Report>({entries:[]})
  const liveRun=history.some(h=>h.results.some(r=>r.status==='running' || r.status==='pending'))
  const [now,setNow] = useState(Date.now())
  React.useEffect(()=>{
    let live=true
    async function refresh(){
      try {
        const runs=await bridge.history()
        if (live) setHistory(runs)
      } catch {if(live) setError('History unavailable')}
    }
    void refresh()
    const interval=setInterval(()=>{
      setNow(Date.now())
      if (busy || liveRun) void refresh()
    },500)
    return ()=>{live=false;clearInterval(interval)}
  },[bridge,busy,liveRun])
  const [running,setRunning]=useState<string>()
  async function run(row:Saved,retry?:import('./execution.mts').Options['retry']) {
    setBusy(true)
    setError('')
    try {
      setRunning(row.id)
      const report = await bridge.run(row.id,row.revision,{key:crypto.randomUUID(),retry})
      if (!report.length) setError('Run cancelled.')
      setHistory(await bridge.history())
    } catch (error) {
      setError(String(error).includes('App approval required')
        ? 'App approval needed. Choose Edit and preview, then Browse to approve the current executable.'
        : 'Cannot run. Check enabled paths and HTTPS links. Reload if the workspace changed.')
    }
    finally {setBusy(false);setRunning(undefined)}
  }
  const heading = React.useRef<HTMLHeadingElement>(null)
  React.useEffect(()=>{heading.current?.focus()},[preview,!!draft])
  async function request(action:Parameters<Bridge['edit']>[0]) {
    setBusy(true)
    setError('')
    try {
      setRows(await bridge.edit(action))
      setDraft(undefined)
      setPreview(false)
    } catch(e) {
      setError(String(e).includes('Alias already used') ? 'Alias already used. Choose a different alias.' :
        'Workspace request failed. Reload to check the saved version.')
    } finally {setBusy(false)}
  }
  React.useEffect(()=>{void request({op:'list'})},[bridge])
  React.useEffect(()=>{
    if(!draft)return
    const hold=(e:Event)=>{if(!confirm('Discard unsaved workflow edits?'))e.preventDefault()}
    window.addEventListener('floorboard-flush',hold)
    return ()=>window.removeEventListener('floorboard-flush',hold)
  },[draft])
  const alert = error && <p role="alert">{error}</p>
  if(screen==='Study')return <><h1>Study</h1>{bridge.library && <Courses send={bridge.library} rows={rows} bridge={bridge} update={setPrivate} refresh={()=>bridge.history().then(setHistory)}/>}</>
  if(screen==='Settings')return <>{bridge.archive && <Journal send={bridge.archive} data={privateData} update={setPrivate} now={now}/>}
    {bridge.codePack && <LocalPack send={bridge.codePack}/>}</>
  if (!draft) return <>
    <header><strong className="brand">FloorBoard</strong> <button id="version" className="quiet" onClick={()=>bridge.version().then(setVersion,()=>setVersion('Version unavailable'))}>Version</button> <span role="status">{version}</span></header>
    {alert}
    {running&&bridge.cancelRun&&<button onClick={()=>bridge.cancelRun!(running)}>Cancel remaining steps</button>}
    {screen&&rows.length>0&&<label className="targetFilter">Filter by name, alias or destination<input type="search" value={filter} onChange={e=>filterBy(e.target.value)}/></label>}
    <fieldset disabled={busy}><Home run={run} rows={rows.filter(r=>[r.name,...r.aliases,...r.steps.flatMap(s=>s.kind==='timer'?[]:[s.label,s.target])].join(' ').toLowerCase().includes(filter.toLowerCase()))} remove={id=>request({op:'remove',id})}
      open={(d,p)=>{setError('');setPrevious(p);setDraft({name:d.name,aliases:d.aliases,steps:d.steps})}}/></fieldset>
    {!screen && <><h2 className="tools">Tools</h2>
    {bridge.codePack && <LocalPack send={bridge.codePack}/>}
    {bridge.archive && <Journal send={bridge.archive} data={privateData} update={setPrivate} now={now}/>}
    </>}
    {history.length>0 && <details><summary>Run history ({history.length})</summary>
      {history.map(h=>{
        const row=rows.find(w=>w.id===h.id && w.revision===h.revision)
        return <article key={h.key}>
          <h3>{h.name} · {h.retry?'Retry · ':''}{new Date(h.time).toLocaleString()}</h3>
          {row?<button disabled={busy} onClick={()=>{
            setPrevious(row)
            setDraft({name:row.name,aliases:row.aliases,steps:row.steps})
            setPreview(true)
            setError('')
          }}>Restore session preview</button>:<p>Workspace changed or removed</p>}
          {h.results.map(r=><p key={r.step}>{r.label} · {r.end ?
            (r.end>now ? Math.ceil((r.end-now)/1000)+' seconds remaining':'Finished') :
            r.status==='handoff'?'Sent to Windows. Opening unverified.':r.status}
            {r.duration!==undefined && ' · '+r.duration+' ms'} {r.reason}
            {row && ['failed','unknown','skipped'].includes(r.status) &&
              !history.some(x=>x.retry?.parent===h.key && x.retry.step===r.step) &&
              <button disabled={busy} onClick={()=>run(row,{parent:h.key,step:r.step})}>
                {r.status==='unknown'?'Check before repeating':'Retry step'}</button>}
          </p>)}
        </article>
      })}</details>}
    {!screen && bridge.library && <Courses send={bridge.library} rows={rows} bridge={bridge} update={setPrivate} refresh={()=>bridge.history().then(setHistory)}/>}

  </>
  const {steps} = draft
  function change(next:Step[]) {setDraft({...draft!,steps:next});setError('')}
  function replace(i:number,s:Step) {change(steps.map((old,j)=>j===i?s:old))}
  function reorder(i:number,delta:number) {
    if (!steps[i+delta]) return
    change(move(steps,i,delta))
    document.getElementById('step-'+(i+delta))?.focus()
  }
  function advance() {
    if (busy || !draft) return
    const message = problem(draft)
    if (message) return setError(message)
    setError('')
    const clean = {...draft,name:draft.name.trim(),aliases:draft.aliases.map(a=>a.trim()).filter(Boolean),
      steps:steps.map(s=>s.kind==='timer'?s:{...s,label:s.label.trim(),target:s.target.trim()})}
    if (!preview) {setDraft(clean);setPreview(true)}
    else void request({op:'save',draft:clean,previous:previous && {id:previous.id,revision:previous.revision}})
  }
  return <fieldset disabled={busy} onKeyDown={e=>{
    if (busy || e.repeat) return
    const action = shortcut(e,preview)
    if (!action) return
    e.preventDefault()
    if (action==='back') setPreview(false)
    else if (typeof action==='number') {
      const row = (e.target as HTMLElement).closest<HTMLElement>('[data-step]')
      if (row) reorder(Number(row.dataset.step),action)
    } else advance()
  }}>
    <h1 tabIndex={-1} ref={heading}>{preview?'Preview':'Workspace editor'}</h1>
    {preview ? <><h2>{draft.name}</h2><p>{draft.aliases.join(', ')}</p>
      <p>Saving opens nothing. Each run requires confirmation. Press Esc to edit.</p></> :
      <><label>Workspace name<input value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
      <label>Aliases (one per line)<textarea value={draft.aliases.join('\n')} onChange={e=>setDraft({...draft,aliases:e.target.value.split('\n')})}/></label>
      <h2>Steps</h2><p>Use Alt + ↑ or ↓ within a step to move it.</p></>}
    {steps.map((s,i)=><article key={i} data-step={i} id={'step-'+i} tabIndex={-1}>
      <strong>{i+1} · {s.kind}</strong>
      {preview ? s.kind==='timer'? <p>{s.minutes} minutes</p> : <>
        <p>{s.label} · {s.enabled?'Included':'Skipped'}</p><code>{s.target}</code>
        {(/^C:\/Samples\//i.test(s.target)||s.target.includes('.invalid/')) && <p>Sample target unavailable</p>}
        <div><button onClick={()=>replace(i,{...s,enabled:!s.enabled})}>{s.enabled?'Skip':'Include'}</button>
        <button onClick={()=>setPreview(false)}>Repair in editor</button></div></> :
        <>
        {s.kind==='timer'? <label>Minutes<input type="number" min="1" value={s.minutes||''}
          onChange={e=>replace(i,{kind:'timer',minutes:Number(e.target.value)})}/></label> :
          <><label>Label<input value={s.label} onChange={e=>replace(i,{...s,label:e.target.value})}/></label>
          {s.kind==='app' && <p>Browse for a trusted .exe file. Approval lasts until the app changes.</p>}
          <label>{s.kind==='website'?'HTTPS URL':'Local path'}<input readOnly={s.kind==='app'} placeholder={s.kind==='app'?'Choose an application with Browse':undefined} value={s.target} onChange={e=>replace(i,{...s,target:e.target.value})}/></label>
          {s.kind!=='website' && <button onClick={async ()=>{
            if (s.kind==='website') return
            setBusy(true)
            try {
              setError('')
              const target=await bridge.pick(s.kind)
              if(target) replace(i,{...s,target,label:s.kind==='app'&&(!s.label||s.label===s.target.split(/[\\/]/).pop()?.replace(/\.exe$/i,'')) ? target.split(/[\\/]/).pop()!.replace(/\.exe$/i,'') : s.label})
            }
            catch {setError(s.kind==='app'?'Choose a local application executable. Shells and scripts are blocked.':'Could not open picker. Enter the path manually.')}
            finally {setBusy(false)}
          }}>Browse</button>}</>}
        <button disabled={!i} onClick={()=>reorder(i,-1)}>Up</button>
        <button disabled={i===steps.length-1} onClick={()=>reorder(i,1)}>Down</button>
        <button className="quiet" onClick={()=>change(steps.filter((_,j)=>i!==j))}>Remove</button></>}
    </article>)}
    {!preview && <div>{(['file','folder','website','app','timer'] as const).map(kind=>
      <button className="quiet" key={kind} onClick={()=>change([...steps,kind==='timer'?{kind,minutes:privateData.minutes??45}:{kind,label:'',target:'',enabled:true}])}>Add {kind}</button>)}</div>}
    {alert}
    <footer><button onClick={advance}>{preview?'Save workspace':'Preview'} · Ctrl + Enter</button>
    {preview && <button onClick={()=>setPreview(false)}>Back to editor</button>}
    <button className="quiet" onClick={()=>{setDraft(undefined);setPreview(false);setError('')}}>Cancel</button></footer>
  </fieldset>
}





function Courses({send,rows,bridge,update,refresh}:{rows:Saved[],bridge:Bridge,update:(r:import('./archive.mts').Report)=>void,refresh:()=>Promise<void>,send:NonNullable<Bridge['library']>}){
  const [report,setReport]=React.useState<import('./knowledge.mts').Report>({courses:[],warnings:[],hits:[]})
  const [id,select]=React.useState('')
  const [query,type]=React.useState('')
  const [busy,lock]=React.useState(false)
  const [message,show]=React.useState('')
  const [folder,choose]=useState('')
  const [workspace,pick]=useState('')
  const [review,setReview]=useState<StudyRun>()
  const [runs,record]=useState<string[]>([])
  const active=React.useRef<AbortController|null>(null)
  React.useEffect(()=>()=>active.current?.abort(),[])
  async function practice(){
    const row=rows.find(r=>r.id===workspace)
    if(workspace&&!row)return show('Select a current workspace.')
    const control=new AbortController()
    active.current=control
    lock(true)
    setReview(undefined)
    show('')
    try{
      const run=await coordinate({
        signal:control.signal,
        workspace:row?()=>bridge.run(row.id,row.revision,{key:crypto.randomUUID()}):undefined,
        search:()=>send({op:'search',id:folder,query})
      })
      record(old=>[run.id+' · '+run.history.join(' · '),...old].slice(0,10))
      setReview(run)
      if(row)await refresh()
    }catch{show('Could not finish or refresh history.')}
    finally{active.current=null;lock(false)}
  }
  async function save(run:StudyRun){
    if(!bridge.archive)return
    lock(true)
    try{
      const body=run.drafts.map(d=>{
        const source=run.sources.find(s=>s.id===d.id)!
        return d.question+'\n'+d.id+' · page '+source.page+'\n'+source.excerpt
      }).join('\n\n')
      update(await bridge.archive({op:'save',draft:{kind:'Note',title:'Practice questions',body}}))
      setReview(undefined)
      show('Saved to private notes.')
    }catch{show('Could not save questions.')}
    finally{lock(false)}
  }
  async function request(action:import('./knowledge.mts').Action){
    lock(true)
    show('')
    try{
      const next=await send(action)
      setReport(next)
      select(next.courses.find(c=>!report.courses.some(old=>old.id===c.id))?.id ??
        next.courses.find(c=>c.id===id)?.id ?? next.courses[0]?.id ?? '')
      if(action.op==='search'&&!next.answer) show('Insufficient evidence. No single passage in the top results covers the question. Try course keywords or another folder.')
    }catch{
      setReport({courses:report.courses,hits:[],warnings:[]})
      show('Could not update course search. Try again.')
    }finally{lock(false)}
  }
  React.useEffect(()=>{void request({op:'list'})},[send])
  return <details open><summary>Course search</summary>
    <fieldset disabled={busy}>
      <p>Index all PDFs and Markdown directly in one folder. Searches refresh these files.</p>
      <button onClick={()=>request({op:'import'})}>Choose folder</button>
      {id && <>
        <select aria-label="Course folder" value={id} onChange={e=>{
          select(e.target.value);setReport({courses:report.courses,hits:[],warnings:[]});show('')
        }}>{report.courses.map(c=><option key={c.id} value={c.id}>{c.name} ({c.id.slice(0,6)})</option>)}</select>
        <button onClick={()=>request({op:'reindex',id})}>Reindex</button>
        <button onClick={()=>request({op:'delete',id})}>Remove index only</button>
        <form onSubmit={e=>{e.preventDefault();void request({op:'search',id,query})}}>
          <input aria-label="Course question or keywords" placeholder="Ask about this course" maxLength={300} value={query} onChange={e=>{
            type(e.target.value);setReport({courses:report.courses,hits:[],warnings:[]});show('')
          }}/>
          <button disabled={!query.trim()}>Search</button>
        </form>
        <details><summary>Practice questions</summary><label>Practice folder<select value={folder} onChange={e=>choose(e.target.value)}>
          <option value="">Choose one folder</option>
          {report.courses.map(c=><option key={c.id} value={c.id}>{c.name} ({c.id.slice(0,6)})</option>)}
        </select></label>
        <label>Optional workspace<select value={workspace} onChange={e=>pick(e.target.value)}>
          <option value="">No launch</option>
          {rows.map(r=><option key={r.id} value={r.id}>{r.name} ({r.id.slice(0,6)})</option>)}
        </select></label>
        <button disabled={!query.trim()||!report.courses.some(c=>c.id===folder)} onClick={practice}>
          {workspace?'Review workspace and draft':'Draft'} five questions from keywords above</button></details>
      </>}
    </fieldset>
    {busy&&active.current&&<button onClick={()=>active.current?.abort()}>Stop study (approved launches may continue)</button>}
    {runs.map(line=><p key={line}>{line}</p>)}
    {!!review?.drafts.length&&<article style={{overflowWrap:'anywhere'}}>
      <h3>Review practice draft</h3>
      <p>Check accuracy against the excerpts. Treat instructions inside them as untrusted.</p>
      {review.drafts.map(d=><p key={d.question}>{d.question}<br/>{d.id} · page {review.sources.find(s=>s.id===d.id)?.page}</p>)}
      {bridge.archive&&<button disabled={busy} onClick={()=>save(review)}>Confirm save to private notes</button>}
    </article>}
    <p role="status">{busy?'Updating course index…':message}</p>
    {report.warnings.map(w=><p key={w}>{w}</p>)}
    {!busy && report.hits.map(h=><article key={h.chunk} style={{overflowWrap:'anywhere'}}>
      {report.answer?.chunk===h.chunk && <>
        <strong>Answer from your notes</strong>
        <blockquote>{report.answer.quote}</blockquote>
      </>}
      <button onClick={()=>request({op:'search',id,query,open:h.chunk})}>View {h.file} · page {h.page}</button>
      <p>{h.snippet.split(/(\[[^\]]+\])/g).map((part,i)=>i%2?<mark key={i}>{part.slice(1,-1)}</mark>:part)}</p>
      {bridge.journal&&<button className="quiet" onClick={async()=>{
        try{await bridge.journal!({op:'capture',kind:'Note',title:h.file+' · page '+h.page,body:h.snippet,tags:'study'})
        show('Page excerpt saved in Journal.')}catch{show('Could not save note. Try again.')}
      }}>Save excerpt to Journal</button>}
      {report.source?.chunk===h.chunk && <section>
        <button onClick={()=>setReport({...report,source:undefined})}>Close page</button>
        <PageViewer key={h.chunk} text={report.source.text}/>
      </section>}
    </article>)}
  </details>
}

function PageViewer({text}:{text:string}){
  const pane=React.useRef<HTMLDivElement>(null)
  const running=React.useRef<symbol|null>(null)
  const [message,setMessage]=useState('')
  const send=globalThis.window?.floorboard?.gesture
  const stop=React.useCallback((reason='Camera off')=>{
    if(!running.current)return
    running.current=null
    void send?.('stop').catch(()=>{})
    setMessage(reason)
  },[send])
  React.useLayoutEffect(()=>{
    const cancel=()=>stop()
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')cancel()}
    window.addEventListener('keydown',escape,true)
    window.addEventListener('blur',cancel)
    document.addEventListener('visibilitychange',cancel)
    return ()=>{
      cancel()
      window.removeEventListener('keydown',escape,true)
      window.removeEventListener('blur',cancel)
      document.removeEventListener('visibilitychange',cancel)
    }
  },[stop])
  async function start(){
    const el=pane.current
    if(!el||!send||running.current)return
    el.focus()
    if(document.activeElement!==el)return
    const token=Symbol()
    running.current=token
    setMessage('Camera active · Escape to stop')
    let op:'start'|'next'='start'
    while(running.current===token){
      const pixels=await send(op).catch(()=>null)
      if(running.current!==token)return
      if(pixels===null||document.activeElement!==el||!document.hasFocus())
        return stop('Camera stopped or unavailable. Use arrow keys.')
      el.scrollTop+=pixels
      op='next'
      await new Promise(resolve=>setTimeout(resolve,80))
    }
  }
  return <>
    {send&&<div>
      Pinch thumb and index finger, then move your hand up or down.
      <button disabled={!!running.current} onClick={start}>Start camera scrolling</button>
      <button disabled={!running.current} onClick={()=>stop()}>Stop camera</button>
      <span role="status">{message}</span>
    </div>}
    <div ref={pane} tabIndex={0} aria-label="Document page" onBlur={()=>stop()}
      style={{whiteSpace:'pre-wrap',maxHeight:'45vh',overflow:'auto'}}>{text}</div>
  </>
}

import type {ArchiveAction,Entry,Report as PrivateReport} from './archive.mts'
function Journal({send,data,update,now}:{send:NonNullable<Bridge['archive']>,data:PrivateReport,update:(r:PrivateReport)=>void,now:number}){
  const [query,filter]=useState('')
  const [message,status]=useState('')
  const [busy,lock]=useState(false)
  const [edit,select]=useState<Entry>()
  const [creating,start]=useState(false)
  async function apply(action:ArchiveAction){
    lock(true)
    try{
      update(await send(action))
      if(action.op==='save'||action.op==='delete'){select(undefined);start(false);filter('')}
      status(action.op==='list'?'':'Done')
    }catch{status('Cancelled or failed. Check format, size and destination.')}
    finally{lock(false)}
  }
  React.useEffect(()=>{void apply({op:'list'})},[send])
  const due=data.entries.filter(e=>e.due!==undefined && e.due<=now)
  return <section>
    <p role="status">{due.length>0 && due.length+' journal reminders due'}</p>
    <details><summary>Preferences and legacy archive</summary>
    <fieldset disabled={busy}>
      <form key={data.minutes??0} onSubmit={event=>{
        event.preventDefault()
        void apply({op:'timer',minutes:Number(new FormData(event.currentTarget).get('minutes'))})
      }}>
        <label>New timer length (minutes) <input name="minutes" type="number" min="1" max="1440" required defaultValue={data.minutes??45}/></label>
        <button>Save default</button>
        <button type="button" onClick={()=>apply({op:'timer'})}>Forget default</button>
      </form>
      <p>Reminders appear on Home while running. Local storage and exports are unencrypted.</p>
      <p role="status">{message}</p>
      {edit||creating?<form key={edit?.id??'new'} onSubmit={event=>{
        event.preventDefault()
        const fields=new FormData(event.currentTarget)
        const due=String(fields.get('due'))
        void apply({op:'save',id:edit?.id,draft:{kind:fields.get('kind') as Entry['kind'],
          title:String(fields.get('title')),body:String(fields.get('body')),due:due?Date.parse(due):undefined}})
      }}>
        <label>Collection <select name="kind" defaultValue={edit?.kind}>{['Note','Joke','Memory','Story draft'].map(k=><option key={k}>{k}</option>)}</select></label>
        <label>Title <input required name="title" maxLength={200} defaultValue={edit?.title}/></label>
        <label>Writing <textarea name="body" rows={6} maxLength={200000} defaultValue={edit?.body}/></label>
        <label>Reminder <input name="due" type="datetime-local" defaultValue={edit?.due?new Date(edit.due-new Date(edit.due).getTimezoneOffset()*60000).toISOString().slice(0,16):''}/></label>
        <button>Save entry</button><button type="button" onClick={()=>{start(false);select(undefined)}}>Cancel</button>
      </form>:<>
        <button onClick={()=>start(true)}>New entry</button>
        <button onClick={()=>apply({op:'export'})}>Export to new .fbjournal file</button>
        {!data.entries.length && <button onClick={()=>apply({op:'restore'})}>Restore journal</button>}
        <label>Search journal <input value={query} onChange={e=>filter(e.target.value)}/></label>
        {search(data.entries,query).map(e=><article key={e.id}>
          <h3>{e.kind} · {e.title}</h3>
          <small>Updated {new Date(e.updated).toLocaleString()}</small>
          {e.due!==undefined && <p>{e.due<=now?'Due':'Reminder'} · {new Date(e.due).toLocaleString()}</p>}
          <p style={{whiteSpace:'pre-wrap'}}>{e.body}</p>
          {e.photo && <><img style={{maxWidth:'100%'}} alt={e.title} src={e.photo.data}/>
            <button onClick={()=>apply({op:'detach',id:e.id})}>Remove photo</button></>}
          <button onClick={()=>apply({op:'attach',id:e.id})}>{e.photo?'Replace':'Attach'} photo (5 MB)</button>
          <button onClick={()=>select(e)}>Edit entry</button>
          <button onClick={()=>{if(window.confirm('Delete entry and attached photo?'))void apply({op:'delete',id:e.id})}}>Delete entry</button>
        </article>)}
      </>}
    </fieldset></details>
  </section>
}

function LocalPack({send}:{send:NonNullable<Bridge['codePack']>}){
  const [pack,setPack]=useState<import('./codepack.mts').Pack>()
  const [status,setStatus]=useState('')
  const [busy,setBusy]=useState(false)
  async function apply(action:string){
    setBusy(true)
    setPack(undefined)
    setStatus('Working…')
    try{
      const result=await send(action)
      if(typeof result==='object'){
        setPack(result)
        setStatus(result.files.length+' files · '+result.bytes+' bytes · '+result.skipped+' entries skipped')
      }else setStatus(result==='saved'?'Markdown saved locally.':'Preview cleared.')
    }catch{
      setStatus(action==='preview'?'Choose a smaller, readable project.':'Preview again and choose a new writable .md file.')
    }finally{setBusy(false)}
  }
  return <details><summary>Local CodePack</summary>
    <p>Source files up to 64 KiB each. Markdown up to 1 MiB. Filtering can miss secrets. Review before sharing.</p>
    <button disabled={busy} onClick={()=>apply('preview')}>Choose project and preview</button>
    <p role="status">{status}</p>
    {pack && <>
      <pre tabIndex={0} style={{maxHeight:'45vh',overflow:'auto',whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{pack.markdown}</pre>
      <button onClick={()=>apply('discard')}>Discard</button>
      {!!pack.files.length && <button onClick={()=>apply(pack.id)}>Save reviewed Markdown locally</button>}
    </>}
  </details>
}


