import {z} from 'zod'
import type {Report} from './knowledge.mts'
import type {Outcome} from './execution.mts'

const action=z.enum(['workspace','retrieve','study'])
type Action=z.infer<typeof action>
const graph=z.array(z.strictObject({action,after:z.array(action).max(2)})).min(1).max(3)
export function order(input:unknown){
  const pending=graph.parse(input)
  const sorted:Action[]=[]
  while(pending.length){
    const index=pending.findIndex(node=>node.after.every(dep=>sorted.includes(dep)))
    if(index<0) throw Error('Cycle or missing dependency')
    const [node]=pending.splice(index,1)
    if(sorted.includes(node.action)||node.action==='study'&&!node.after.includes('retrieve')) throw Error('Invalid graph')
    sorted.push(node.action)
  }
  return sorted
}
const source=z.strictObject({id:z.uuid(),page:z.int().positive(),excerpt:z.string().trim().min(1).max(500)})
type Source=z.infer<typeof source>
const questions=z.array(z.strictObject({id:z.uuid(),question:z.string().trim().min(1).max(600)})).max(5)
type Generator=(sources:Source[],signal:AbortSignal)=>Promise<unknown>
const prompts=[
  'How would you explain this passage in your own words?',
  'Which terms are essential here, and what do they mean?',
  'What is the main claim, and which words support your reading?',
  'What could someone misunderstand here, and how would you correct it?',
  'How would you summarize the key idea in one sentence?'
]
const offline:Generator=async sources=>sources
  .filter((s,i)=>sources.findIndex(other=>other.excerpt===s.excerpt)===i)
  .map(({id,excerpt},i)=>({
  id,question:prompts[i]+' “'+excerpt+'”'
}))
type Options={
  search:()=>Promise<Report>
  workspace?:()=>Promise<Outcome[]>
  generate?:Generator
  signal?:AbortSignal
  limits?:{ms:number,steps:number,budget:number,estimate:number}
}
export type StudyRun={
  id:string, history:string[], sources:Source[], drafts:z.infer<typeof questions>, reserved:number
}
export async function coordinate(options:Options):Promise<StudyRun>{
  const limits=z.strictObject({ms:z.int().min(1).max(120000),steps:z.int().min(1).max(3),
    budget:z.int().nonnegative(),estimate:z.int().nonnegative()})
    .parse(options.limits??{ms:60000,steps:3,budget:0,estimate:0})
  const queue=order([...(options.workspace?[{action:'workspace',after:[]}]:[]),
    {action:'retrieve',after:[]},{action:'study',after:['retrieve']}])
  const result:StudyRun={id:crypto.randomUUID(),history:[],sources:[],drafts:[],reserved:0}
  const controller=new AbortController()
  const deadline=performance.now()+limits.ms
  const cancel=()=>controller.abort('cancelled')
  options.signal?.addEventListener('abort',cancel)
  const timer=setTimeout(()=>controller.abort('timeout'),limits.ms)
  const signal=controller.signal
  const check=()=>{
    if(options.signal?.aborted) cancel()
    if(performance.now()>=deadline) controller.abort('timeout')
    signal.throwIfAborted()
  }
  async function bounded<T>(work:Promise<T>){
    const value=await Promise.race([work,new Promise<never>((_,reject)=>{
      if(signal.aborted) reject(signal.reason)
      else signal.addEventListener('abort',()=>reject(signal.reason),{once:true})
    })])
    check()
    return value
  }
  let stopped=false
  try{
    for(const [index,step] of queue.entries()){
      if(stopped){result.history.push(step+' skipped');continue}
      try{
        check()
        if(index>=limits.steps) throw 'step limit'
        if(step==='workspace'){
          const outcomes=await bounded(options.workspace!())
          if(!outcomes.length) throw 'cancelled'
          result.history.push('workspace '+outcomes.map(o=>o.status).join(', '))
        }else if(step==='retrieve'){
          const report=await bounded(options.search())
          result.sources=report.hits.slice(0,5).map(h=>source.parse({
            id:h.chunk,page:h.page,excerpt:h.snippet.slice(0,500)
          }))
          if(!result.sources.length) throw 'no matching passages'
          result.history.push('retrieve succeeded')
        }else{
          if(result.reserved+limits.estimate>limits.budget) throw 'budget limit'
          result.reserved+=limits.estimate
          const raw=await bounded((options.generate??offline)(structuredClone(result.sources),signal))
          const drafts=questions.parse(raw)
          if(drafts.some(d=>!result.sources.some(s=>s.id===d.id))||
            new Set(drafts.map(d=>d.question)).size!==drafts.length) throw Error()
          result.drafts=drafts
          result.history.push(drafts.length===5?'study succeeded':
            'study partial — '+drafts.length+'/5 distinct questions supported. Try more passages.')
        }
      }catch(error){
        const reason=typeof error==='string'&&['timeout','cancelled','step limit','budget limit','no matching passages'].includes(error)?error:'failed'
        result.history.push(step+' '+reason)
        stopped=step!=='workspace'||signal.aborted||reason==='cancelled'
      }
    }
  }finally{
    clearTimeout(timer)
    options.signal?.removeEventListener('abort',cancel)
  }
  return result
}

