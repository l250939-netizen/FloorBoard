import test from 'node:test'
import assert from 'node:assert/strict'
import { WorkspaceStore } from './workspaces.mts'
import { createPolicy, planWorkspace } from './runner.mts'

function fixture(t,kind='file',target='C:/Demo/book.pdf') {
  const db = new WorkspaceStore(':memory:')
  t.after(()=>db.close())
  const draft = {name:'Demo',aliases:[],steps:[
    {kind,label:'Example',target,enabled:true},
    {kind:'file',label:'Skipped',target:'C:/bad.cmd',enabled:false},
    {kind:'timer',minutes:45}
  ]}
  const saved = db.create(draft)
  const entry = {canonical:target,type:kind==='folder'?'folder':'file'}
  const policy = createPolicy(id=>db.get(id),()=>entry.canonical ? entry : undefined)
  const [first] = saved.steps
  const register = ()=>policy.registration(saved.id,first.resourceId)
  const prepare = ()=>policy.prepare(saved.id)
  return {db,draft,saved,entry,policy,first,register,prepare}
}

test('ordered pure preview omits disabled resources and retains IDs',t=>{
  const {saved,first,register,prepare} = fixture(t)
  const before = structuredClone(saved)
  const plan = planWorkspace(saved)
  assert.deepEqual(plan.steps.map(s=>s.kind),['file','timer'])
  assert.equal(plan.steps[0].resourceId,first.resourceId)
  assert.deepEqual(saved,before)
  register().approve()
  const request = prepare()
  const check = request.confirm()
  assert.equal(check(first.id).destination,first.target)
  assert.equal(check(saved.steps[2].id).minutes,45)
  assert.throws(()=>check(saved.steps[1].id),/Unknown/)
  assert.throws(()=>request.confirm(),/Already/)
})

test('rejects scripts, shortcuts, streams, command strings and invalid links',t=>{
  for (const name of ['x.cmd','x.ps1','x.bat','x.lnk','x.exe','x.cmd:a.pdf','../a.pdf'])
    assert.throws(fixture(t,'file','C:/Demo/'+name).register,/Blocked|Unsafe/)
  for (const target of ['C:/cmd.exe','C:/Code.exe --run'])
    assert.throws(fixture(t,'app',target).register,/Unsupported/)
  for (const url of ['javascript:alert(1)','http://example.org','https://user@example.org'])
    assert.throws(fixture(t,'website',url).register,/HTTPS/)
})

test('HTTPS requires exact approval and ownership, supports revocation',t=>{
  const {register,prepare,db,policy,first} = fixture(t,'website','https://EXAMPLE.org/course')
  assert.throws(prepare,/Unapproved/)
  const other = db.create({name:'Other',aliases:[],steps:[]})
  assert.throws(()=>policy.registration(other.id,first.resourceId),/Unknown/)
  register().approve()
  const request = prepare()
  assert.equal(request.preview.steps[0].hostname,'example.org')
  const check = request.confirm()
  policy.revoke(first.resourceId)
  assert.throws(()=>check(first.id),/Unapproved/)
})

test('recheck canonical destination at registration and before use',t=>{
  const {entry,register,prepare,first} = fixture(t)
  const pending = register()
  entry.canonical = 'C:/other.pdf'
  assert.throws(pending.approve,/changed/)
  register().approve()
  const check = prepare().confirm()
  entry.canonical = 'C:/new.pdf'
  assert.throws(()=>check(first.id),/changed/)
  entry.canonical = 'C:/bad.cmd'
  assert.throws(()=>check(first.id),/Blocked/)
  entry.canonical = ''
  assert.throws(()=>check(first.id),/Missing/)
})

test('revision invalidates even an otherwise identical reapproved draft',t=>{
  const {register,prepare,db,saved,draft,policy} = fixture(t)
  register().approve()
  const request = prepare()
  const updated = db.update(saved.id,draft,saved.revision)
  policy.registration(saved.id,updated.steps[0].resourceId).approve()
  assert.throws(request.confirm,/Preview changed/)
})

test('cancellation before and after confirmation is terminal',t=>{
  const {register,prepare,first} = fixture(t,'app','C:/Demo/Code.exe')
  register().approve()
  const pending = prepare()
  pending.cancel()
  assert.throws(pending.confirm,/Cancelled/)
  const request = prepare()
  const check = request.confirm()
  assert.deepEqual(check(first.id).args,[])
  request.cancel()
  assert.throws(()=>check(first.id),/Cancelled/)
})

import {launcher} from './execution.mts'

function demo(t) {
  const db = new WorkspaceStore(':memory:')
  t.after(()=>db.close())
  const saved = db.create({name:'Synthetic',aliases:[],steps:[
    ...['https://EXAMPLE.org/class','C:/book.pdf','C:/Repo','C:/Code.exe'].map((target,i)=>({
      kind:['website','file','folder','app'][i],target,label:'Test',enabled:true
    })),{kind:'timer',minutes:45}
  ]})
  const calls = []
  const state = {time:100,identity:'original',accept:true}
  const tools = {
    now:()=>state.time,
    confirm:async detail=>{state.detail=detail;return state.accept},
    openExternal:async url=>{calls.push(url)},
    openPath:async path=>{calls.push(path);return ''},
    spawn:async (...args)=>{calls.push(args)}
  }
  const run = launcher(id=>db.get(id),path=>({
    canonical:path,identity:state.identity,type:path.endsWith('Repo')?'folder':'file'
  }),tools)
  const args = [saved.id,saved.revision]
  return {db,run,args,start:()=>run(true,args),calls,state,tools}
}

test('one approved preview dispatches in order with fixed args and absolute deadline',async t=>{
  const {start,calls,state}=demo(t)
  const first=start()
  assert.equal(start(),first)
  const report=await first
  assert.match(state.detail,/example.org .*https:\/\/example.org\/class/)
  assert.deepEqual(calls,['https://example.org/class','C:/book.pdf','C:/Repo',['C:/Code.exe',[],{shell:false}]])
  assert.deepEqual(report.map(r=>r.status),['handoff','handoff','handoff','handoff','timer'])
  state.time+=40*60000
  assert.equal(report[4].end-state.time,300000)
})
test('reject invalid IPC, stale revision and cancelled confirmation without effects',async t=>{
  const {run,args,start,state,calls}=demo(t)
  assert.throws(()=>run(false,args))
  assert.throws(()=>run(true,[...args,'extra']))
  await assert.rejects(run(true,[args[0],99]))
  state.accept=false
  assert.deepEqual(await start(),[])
  assert.deepEqual(calls,[])
})
test('OS error string and spawn failure leave independent steps running',async t=>{
  const {start,tools}=demo(t)
  tools.openPath=async path=>path.endsWith('.pdf')?'Missing PDF':''
  tools.spawn=async ()=>{throw Error('launch failed')}
  assert.deepEqual((await start()).map(r=>r.status),['handoff','failed','handoff','failed','timer'])
})
test('identity replacement during handoff blocks changed resources',async t=>{
  const {start,state,tools,calls}=demo(t)
  tools.openExternal=async ()=>{state.identity='replacement'}
  assert.deepEqual((await start()).map(r=>r.status),['handoff','failed','failed','failed','timer'])
  assert.deepEqual(calls,[])
})

import {History} from './execution.mts'
import {randomUUID} from 'node:crypto'
import {unlinkSync} from 'node:fs'

function durable(t){
  const {db,args,state,tools,calls}=demo(t)
  const path='./fixture-'+randomUUID()+'.sqlite'
  let history
  t.after(()=>{history.close();unlinkSync(path)})
  function reopen(){
    history?.close()
    history=new History(path)
    const launch=launcher(id=>db.get(id),p=>state.missing && p.endsWith('.pdf')?undefined:
      {canonical:p,type:p.endsWith('Repo')?'folder':'file'},tools,history)
    return {history,start:opt=>launch(true,[...args,opt])}
  }
  return {reopen,state,tools,calls,opt:{key:randomUUID()}}
}

test('missing textbook, persisted duplicate, timer restoration and single linked retry',async t=>{
  const {reopen,state,calls,opt}=durable(t)
  state.missing=true
  const first=reopen()
  const result=await first.start(opt)
  assert.deepEqual(result.map(r=>r.status),['handoff','failed','handoff','handoff','timer'])
  assert.match(result[1].reason,/Restore/)
  state.time+=600000
  state.missing=false
  calls.length=0
  const {history,start}=reopen()
  assert.deepEqual(await start(opt),result)
  const retry={parent:opt.key,step:result[1].step}
  await assert.rejects(start({key:randomUUID(),retry:{...retry,step:result[0].step}}))
  assert.equal((await start({key:randomUUID(),retry}))[0].status,'handoff')
  await assert.rejects(start({key:randomUUID(),retry}))
  assert.deepEqual(calls,['C:/book.pdf'])
  assert.equal(history.list()[1].results[4].end-state.time,2100000)
  assert.deepEqual(history.list()[0].retry,retry)
})

test('interrupted handoff is unknown on reopen and needs explicit review',async t=>{
  const {reopen,state,tools,opt}=durable(t)
  const first=reopen()
  const entered=Promise.withResolvers()
  tools.openExternal=()=>{entered.resolve();return new Promise(()=>{})}
  void first.start(opt)
  await entered.promise
  assert.equal(first.history.list()[0].results[0].status,'running')
  const {start,history}=reopen()
  const recovered=await start(opt)
  assert.deepEqual(recovered.map(r=>r.status),['unknown','skipped','skipped','skipped','skipped'])
  state.accept=false
  assert.deepEqual(await start({key:randomUUID(),retry:{parent:opt.key,step:recovered[0].step}}),[])
  assert.match(state.detail,/Check before repeating/)
  assert.equal(history.list().length,1)
})

import { EditorTrust, inspectLocal } from './editor-trust.mts'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
test('editor trust survives restart but rejects changed or unapproved files', t=>{
  const dir=mkdtempSync(join(tmpdir(),'floorboard-trust-'))
  const db=join(dir,'editors.sqlite'), file=join(dir,'Code.exe')
  let trust=new EditorTrust(db)
  t.after(()=>{trust.close();rmSync(dir,{recursive:true,force:true})})
  writeFileSync(file,'fixture')
  assert.throws(()=>trust.inspect(file,'app'),/approval required/)
  trust.approve(inspectLocal(file))
  trust.close()
  trust=new EditorTrust(db)
  assert.equal(trust.inspect(file,'app').identity,inspectLocal(file).identity)
  writeFileSync(file,'modified fixture')
  assert.throws(()=>trust.inspect(file,'app'),/approval required/)
})

test('arbitrary approved local application survives reopen and cannot be substituted',t=>{
  const dir=mkdtempSync(join(tmpdir(),'floorboard-app-'))
  const db=join(dir,'trust.sqlite'), file=join(dir,'My Drawing Tool.exe')
  let trust=new EditorTrust(db)
  t.after(()=>{trust.close();rmSync(dir,{recursive:true,force:true})})
  writeFileSync(file,'fake executable')
  const original=inspectLocal(file)
  trust.approve(original)
  trust.close()
  trust=new EditorTrust(db)
  assert.equal(trust.inspect(file,'app').canonical,original.canonical)
  for(const name of ['cmd.exe','pwsh.exe','tool.bat','thing.lnk','app.exe --arg','tool.ps1']){
    const target=join(dir,name)
    writeFileSync(target,'fake')
    assert.throws(()=>trust.approve(inspectLocal(target)),/Unsupported/)
  }
  writeFileSync(file,'different executable')
  assert.throws(()=>trust.approve(original),/changed/)
  assert.throws(()=>trust.inspect(file,'app'),/approval required/)
})

test('cancellation between handoffs skips all remaining actions',async t=>{
  const {start,tools,run,args,calls}=demo(t)
  tools.openExternal=async url=>{calls.push(url);run.cancel(args[0])}
  const report=await start()
  assert.equal(calls.length,1)
  assert.equal(report[0].status,'handoff')
  assert.ok(report.slice(1).every(r=>r.status==='skipped'))
})
test('revocation persists across app restarts',t=>{
  const dir=mkdtempSync(join(tmpdir(),'floorboard-revoke-'))
  const db=join(dir,'trust.sqlite'),file=join(dir,'Note Desk.exe')
  let trust=new EditorTrust(db)
  t.after(()=>{trust.close();rmSync(dir,{recursive:true,force:true})})
  writeFileSync(file,'fixture')
  trust.approve(inspectLocal(file))
  assert.equal(trust.paths().length,1)
  trust.revoke(trust.paths()[0]);trust.close()
  trust=new EditorTrust(db)
  assert.deepEqual(trust.paths(),[])
  assert.throws(()=>trust.inspect(file,'app'),/approval required/)
})
