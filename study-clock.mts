import {z} from 'zod'

const state=z.strictObject({
  phase:z.enum(['Focus','Break']),
  minutes:z.int().min(1).max(180),
  deadline:z.int().positive().nullable(),
  remaining:z.int().min(0).max(180*60000).nullable()
}).refine(s=>s.deadline===null||s.remaining===null)
export type Clock=z.infer<typeof state>
export const clockKey='floorboard.study-clock.v1'
export const initial:Clock={phase:'Focus',minutes:25,deadline:null,remaining:null}
export function restoreClock(json:string|null):Clock {
  return json===null?initial:state.parse(JSON.parse(json))
}
export function left(clock:Clock,now:number){
  const total=(clock.phase==='Focus'?clock.minutes:5)*60000
  return clock.deadline===null?clock.remaining??total:Math.min(total,Math.max(0,clock.deadline-now))
}
export function transition(clock:Clock,now:number,action:'start'|'pause'|'reset'|'next'):Clock {
  const remaining=left(clock,now)
  if(action==='reset')return {...initial,minutes:clock.minutes}
  if(action==='next'){
    if(remaining>0)return clock
    const phase=clock.phase==='Focus'?'Break':'Focus'
    return {phase,minutes:clock.minutes,remaining:null,deadline:now+(phase==='Break'?5:clock.minutes)*60000}
  }
  if(!remaining)return clock
  if(action==='pause')return clock.deadline===null?clock:{...clock,deadline:null,remaining}
  return clock.deadline===null?{...clock,deadline:now+remaining,remaining:null}:clock
}
