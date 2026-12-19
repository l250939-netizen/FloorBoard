import test from 'node:test'
import assert from 'node:assert/strict'
import {CloudIntent} from './cloud.mts'
import {resolveIntent} from './intent.mts'
import {mkdtempSync,readFileSync,unlinkSync,rmdirSync} from 'node:fs'

const rows=[{id:'la',name:'Math',aliases:['LA'],steps:[{target:'private.pdf'}]}]
const config={enabled:true,key:'synthetic-secret',dailyCap:10,maxCharge:6,timeoutMs:1000}
const reply=value=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]})
const ok={intent:'start_workspace',workspaceId:'la'}
function fixture(t,file=':memory:'){
  const calls=[]
  const deps={
    vault:{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s).reverse(),decryptString:b=>b.reverse().toString()},
    approve:async()=>true,now:()=>new Date('2026-01-01Z'),
    transport:async(...args)=>{calls.push(args);return reply(ok)}
  }
  const cloud=new CloudIntent(file,deps)
  t.after(()=>cloud.close())
  return {cloud,deps,calls,ask:(s='prepare revision')=>resolveIntent(s,rows,cloud)}
}
test('off, invalid pricing or cap, unavailable vault and refusal fail closed',async t=>{
  const {cloud,deps,calls,ask}=fixture(t)
  await ask()
  for(const patch of [{enabled:false},{dailyCap:0},{maxCharge:undefined},{timeoutMs:-1}]){
    assert.throws(()=>cloud.configure({...config,...patch}))
  }
  cloud.configure(config)
  deps.vault.isEncryptionAvailable=()=>false
  await ask()
  deps.vault.isEncryptionAvailable=()=>true
  deps.approve=async()=>false
  await ask()
  assert.equal(calls.length,0)
})
test('local commands and path stay offline, one bounded minimal request and UTC rollover',async t=>{
  const {cloud,deps,calls,ask}=fixture(t)
  cloud.configure(config)
  for(const s of ['Start LA','my class','open C:\\private.pdf']) await ask(s)
  assert.equal(calls.length,0)
  assert.deepEqual((await ask()).ids,['la'])
  await ask()
  assert.equal(calls.length,1)
  const [,options]=calls[0]
  assert.equal(options.redirect,'error')
  assert.equal(options.headers.Authorization,'Bearer '+config.key)
  const body=JSON.parse(options.body)
  assert.equal(body.max_completion_tokens,128)
  assert.deepEqual(JSON.parse(body.messages[1].content),{request:'prepare revision',catalog:[{id:'la',label:'Math'}]})
  deps.now=()=>new Date('2026-01-02Z')
  await ask()
  assert.equal(calls.length,2)
})
test('timeout aborts, concurrent and subsequent calls cannot overspend',async t=>{
  const {cloud,deps,ask}=fixture(t)
  cloud.configure({...config,timeoutMs:10})
  const signals=[]
  deps.transport=(_,o)=>{signals.push(o.signal);return new Promise(()=>{})}
  await Promise.all([ask(),ask()])
  await ask()
  assert.equal(signals.length,1)
  assert.ok(signals[0].aborted)
})
test('strict output, HTTP failures and transport errors return manual fallback',async t=>{
  const {cloud,deps,ask}=fixture(t)
  cloud.configure({...config,dailyCap:100})
  for(const response of [reply({...ok,execute:true}),reply({...ok,workspaceId:'other'}),new Response('bad'),new Response('',{status:429}),null]){
    deps.transport=async()=>{if(!response)throw Error(config.key);return response}
    const result=await ask()
    assert.deepEqual(result.ids,[])
    assert.ok(!result.message.includes(config.key))
  }
})
test('sealed config and reservation survive reopen and disable',async t=>{
  const dir=mkdtempSync('./intent-test-'),file=dir+'/test.sqlite'
  t.after(()=>{unlinkSync(file);rmdirSync(dir)})
  const {deps,calls}=fixture(t)
  const first=new CloudIntent(file,deps)
  first.configure(config)
  await resolveIntent('prepare',rows,first)
  first.close()
  assert.ok(!readFileSync(file).includes(config.key))
  const second=new CloudIntent(file,deps)
  assert.ok(second.enabled())
  await resolveIntent('prepare',rows,second)
  second.configure(null)
  assert.equal(second.enabled(),false)
  second.close()
  assert.equal(calls.length,1)
})
test('cancelled preview and rejected key cannot produce actions',async t=>{
  const {cloud,deps,calls,ask}=fixture(t)
  cloud.configure(config)
  let preview=''
  deps.approve=async value=>{preview=value;return false}
  assert.deepEqual((await ask()).ids,[])
  assert.equal(calls.length,0)
  assert.ok(preview.includes('prepare revision')&&!preview.includes('private.pdf')&&!preview.includes(config.key))
  deps.approve=async()=>true
  deps.transport=async()=>new Response('invalid key',{status:401})
  assert.deepEqual((await ask()).ids,[])
})
