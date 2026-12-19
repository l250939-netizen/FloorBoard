import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { createPolicy, planWorkspace } from './runner.mts'

type Read = Parameters<typeof createPolicy>[0]
type Inspect = Parameters<typeof createPolicy>[1]
type Tools = {
  now():number
  confirm(detail:string):Promise<boolean>
  openPath(path:string):Promise<string>
  openExternal(url:string):Promise<void>
  spawn(path:string,args:string[],options:{shell:false}):Promise<void>
}
export type Outcome = {step:string,label:string,started?:number,duration?:number,reason?:string,kind:string,status:'pending'|'running'|'skipped'|'handoff'|'failed'|'timer'|'unknown',end?:number}

const options = z.strictObject({
  key:z.uuid(), retry:z.strictObject({parent:z.uuid(),step:z.uuid()}).optional()
})
export type Options = z.infer<typeof options>
export type Run = Options & {id:string,revision:number,name:string,time:number,results:Outcome[]}

export class History {
  private db:DatabaseSync
  constructor(path:string) {
    this.db = new DatabaseSync(path)
    this.db.exec(`CREATE TABLE IF NOT EXISTS runs(
      key TEXT PRIMARY KEY, data TEXT NOT NULL, active TEXT UNIQUE, retry TEXT UNIQUE)`)
    for (const row of this.db.prepare('SELECT data FROM runs WHERE active IS NOT NULL').all()) {
      const run:Run = JSON.parse(String(row.data))
      for (const r of run.results) {
        if (r.status==='running') r.status='unknown'
        if (r.status==='pending') r.status='skipped'
      }
      this.save(run,true)
    }
  }
  list():Run[] {
    return this.db.prepare('SELECT data FROM runs ORDER BY rowid DESC').all()
      .map(row=>JSON.parse(String(row.data)))
  }
  get(key:string):Run|undefined {
    const row = this.db.prepare('SELECT data FROM runs WHERE key=?').get(key)
    return row && JSON.parse(String(row.data))
  }
  claim(run:Run) {
    this.db.prepare('INSERT INTO runs VALUES(?,?,?,?)').run(run.key,JSON.stringify(run),run.id,
      run.retry ? run.retry.parent+'/'+run.retry.step : null)
  }
  save(run:Run,done=false) {
    this.db.prepare('UPDATE runs SET data=?,active=? WHERE key=?')
      .run(JSON.stringify(run),done?null:run.id,run.key)
  }
  close(){this.db.close()}
}

export function launcher(read:Read, inspect:Inspect, tools:Tools, history=new History(':memory:')) {
  const active = new Map<string,{signature:string,promise:Promise<Outcome[]>}>()
  const cancelled=new Set<string>()
  async function execute(id:string, revision:number, opt:Options) {
    const prior = history.get(opt.key)
    if (prior) {
      if (prior.id!==id || prior.revision!==revision || JSON.stringify(prior.retry)!==JSON.stringify(opt.retry))
        throw Error('Request mismatch')
      return prior.results
    }
    const retry = opt.retry
    const parent = retry && history.get(retry.parent)
    const previous = parent?.results.find(r=>r.step===retry?.step)
    if (retry && (parent?.id!==id || parent.revision!==revision || !previous ||
        !['failed','unknown','skipped'].includes(previous.status))) throw Error('Invalid retry')
    const saved = read(id)
    if (!saved || saved.revision !== revision) throw Error('Reload workspace')
    const plan = planWorkspace(saved)
    if (retry) plan.steps = plan.steps.filter(s=>s.id===retry.step)
    if (!plan.steps.length) throw Error('No enabled steps')
    const missing = new Set<string>()
    const policy = createPolicy(key=>{
      const current = read(key)
      return current && {...current,steps:current.steps.filter(s=>
        (!retry || retry.step===s.id) && !missing.has(s.id))}
    },inspect)
    const registrations = plan.steps.map(s=>{
      if (s.kind==='timer') return null
      try { return policy.registration(id,s.resourceId) }
      catch (e) {
        if (s.kind!=='file' || !(e instanceof Error) ||
            (e.message!=='Missing or wrong type' && (e as NodeJS.ErrnoException).code!=='ENOENT')) throw e
        missing.add(s.id)
        return null
      }
    })
    const lines = plan.steps.map((s,i)=>{
      if (s.kind==='timer') return 'Timer · '+s.minutes+' min'
      if (missing.has(s.id)) return 'Unavailable file (will skip) '+JSON.stringify(s.target)
      const d = registrations[i]!.details
      return s.kind+' '+('hostname' in d ? d.hostname+' ' : '')+JSON.stringify(d.destination)
    })
    const detail = (previous?.status==='unknown'?'This may already have opened. Check before repeating.\n':'') + lines.join('\n')
    if (detail.length>1800 || /[\u202a-\u202e\u2066-\u2069]/.test(detail)) throw Error('Unsafe preview')
    if (!await tools.confirm(detail)) return []
    for (const registration of registrations) registration?.approve()
    const request = policy.prepare(id)
    if (request.preview.revision !== revision) throw Error('Workspace changed')
    const check = request.confirm()
    const attempts:Outcome[] = plan.steps.map(s=>({step:s.id,kind:s.kind,
      label:s.kind==='timer'?'Timer':s.label,status:'pending'}))
    const record:Run = {...opt,id,revision,name:saved.name,time:tools.now(),results:attempts}
    history.claim(record)
    for (const result of attempts) {
      if(cancelled.has(id)){
        result.status='skipped'; result.reason='Cancelled before handoff'; history.save(record);continue
      }
      result.started = tools.now()
      result.status = 'running'
      history.save(record)
      try {
        if (missing.has(result.step)) {
          result.reason='File missing or wrong type. Restore the original file and retry.'
          throw Error('Unavailable')
        }
        const step = check(result.step)
        if (step.kind==='timer') {
          result.end = tools.now()+step.minutes*60000
          result.status = 'timer'
        } else {
        if (step.kind==='website') await tools.openExternal(step.destination)
        else if (step.kind==='app') {
          if (!('executableId' in step) || step.executableId!=='editor' || step.args?.length!==0)
            throw Error('Invalid editor')
          await tools.spawn(step.destination,[],{shell:false})
        } else if (await tools.openPath(step.destination)) throw Error('Open failed')
        result.status = 'handoff'
        }
      } catch {
        result.status = 'failed'
        result.reason ??= 'Check the saved destination and permissions.'
      }
      result.duration = Math.max(0,tools.now()-result.started)
      history.save(record)
    }
    history.save(record,true)
    return attempts
  }
  const launch=(trusted:boolean,args:unknown[])=>{
    const [id,revision] = args
    if (!trusted || (args.length!==2 && args.length!==3) || typeof id!=='string' || !id || id.length>128 ||
        typeof revision!=='number' || !Number.isSafeInteger(revision) || revision<1)
      throw Error('Invalid run request')
    const opt = options.parse(args.length===2?{key:randomUUID()}:args[2])
    const pending = active.get(id)
    const signature = JSON.stringify([revision,args[2]])
    if (pending) {
      if (pending.signature!==signature) throw Error('Workspace busy')
      return pending.promise
    }
    const run = Promise.resolve().then(()=>execute(id,revision,opt)).finally(()=>{active.delete(id);cancelled.delete(id)})
    active.set(id,{signature,promise:run})
    return run
  }
  return Object.assign(launch,{cancel(id:string){if(active.has(id))cancelled.add(id)}})
}

