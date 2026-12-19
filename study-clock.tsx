import React,{useEffect,useState} from 'react'
import {clockKey,initial,left,restoreClock,transition,type Clock} from './study-clock.mts'

function read(){
  try{return {clock:restoreClock(localStorage.getItem(clockKey)),warning:false}}
  catch{return {clock:initial,warning:true}}
}

export function StudyClock(){
  const [{clock,warning},set]=useState(read)
  const [now,tick]=useState(Date.now)
  const remaining=left(clock,now)
  const seconds=Math.ceil(remaining/1000)
  const idle=clock.remaining===null && clock.deadline===null
  const running=clock.deadline!==null && remaining>0
  function save(clock:Clock){
    let warning=false
    try{localStorage.setItem(clockKey,JSON.stringify(clock))}catch{warning=true}
    tick(Date.now())
    set({clock,warning})
  }
  function change(action:Parameters<typeof transition>[2]){
    save(transition(clock,Date.now(),action))
  }
  useEffect(()=>{
    if(!running)return
    const sync=()=>tick(Date.now())
    const timer=setInterval(sync,500)
    document.addEventListener('visibilitychange',sync)
    window.addEventListener('focus',sync)
    return ()=>{
      clearInterval(timer)
      document.removeEventListener('visibilitychange',sync)
      window.removeEventListener('focus',sync)
    }
  },[running])
  const reminder=clock.phase==='Focus'?'Focus complete. Take a five-minute break.':'Break complete. Ready to focus?'
  return <section aria-label="Study timer" style={{borderBlock:'1px solid var(--line)',paddingBlock:12,marginBlock:16}}>
    <div style={{display:'flex',alignItems:'center',flexWrap:'wrap',gap:12}}>
      <div style={{minWidth:110,marginRight:'auto'}}>
        <div className="muted">{clock.phase}{remaining&&!idle&&!running?' · Paused':''}</div>
        <div role="timer" aria-label="Time remaining" style={{fontVariantNumeric:'tabular-nums',fontSize:28,lineHeight:1.2,fontWeight:600}}>
          {String(Math.floor(seconds/60)).padStart(2,'0')}:{String(seconds%60).padStart(2,'0')}
        </div>
      </div>
      {idle&&<label style={{display:'flex',alignItems:'center',gap:8,margin:0}}>Minutes
        <select style={{width:'auto',margin:0}} value={clock.minutes} onChange={e=>save({...clock,minutes:Number(e.target.value)})}>
          {[1,5,10,15,20,25,30,45,50,60,90,120,180].map(n=><option key={n}>{n}</option>)}
        </select>
      </label>}
      <button type="button" onClick={()=>change(!remaining?'next':running?'pause':'start')}>
        {!remaining?(clock.phase==='Focus'?'Start break':'Start focus'):running?'Pause':idle?'Start focus':'Resume'}
      </button>
      {!idle&&<button type="button" className="quiet" onClick={()=>change('reset')}>Reset</button>}
    </div>
    <div role="status" style={{fontWeight:600,color:'var(--accent)'}}>{!remaining?reminder:''}</div>
    {warning&&<p role="alert">Timer storage unavailable. Check the timer before closing.
      <button type="button" className="quiet" onClick={()=>save(clock)}>Retry save</button></p>}
  </section>
}
