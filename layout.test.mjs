import test from 'node:test'
import assert from 'node:assert/strict'
import {PassThrough} from 'node:stream'
import {EventEmitter} from 'node:events'
import {placement,uniqueEditor,arrange} from './layout.mts'

test('one live editor only',()=>{
  const a={exitCode:null,signalCode:null}
  assert.equal(uniqueEditor(new Set()),undefined)
  assert.equal(uniqueEditor(new Set([a])),a)
  assert.equal(uniqueEditor(new Set([a,{...a}])),undefined)
  assert.equal(uniqueEditor(new Set([{...a,exitCode:0}])),undefined)
})
test('physical work areas at 100 and 150 percent, signed origin and odd width',()=>{
  assert.deepEqual(placement('96,96,0,0,1920,1040'),[960,0,960,1040])
  assert.deepEqual(placement('144,144,-2561,-100,0,1300'),[-1280,-100,1280,1400])
})
test('skip inconsistent DPI, tiny work area and malformed input',()=>{
  for(const s of ['96,144','0,0','144,144,0,0,1100,900','96,96,1,1,0,0','96,96,0,0,1920,1080,1','NaN,96'])
    assert.equal(placement(s.includes(',0,')||s.includes(',1,')?s:s+',0,0,1920,1080'),undefined)
})
for(const mode of ['move','blur','ambiguous windows','worker error','changed owner']){
  test(mode,async()=>{
    const w=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),exitCode:null,kill(){this.killed=true}})
    let focused=true
    const result=arrange(23,()=>focused,()=>w)
    assert.equal(w.stdin.read().toString(),'23\n')
    if(mode==='blur')focused=false
    if(mode==='worker error')w.emit('error',Error('denied'))
    else if(mode!=='ambiguous windows'){
      w.stdout.write('96,96,0,')
      w.stdout.write('0,1920,1040\r\n')
    }
    w.emit('close',mode==='move'?0:1)
    assert.equal(await result,mode==='move')
    assert.equal(w.stdin.read()?.toString(),['move','changed owner'].includes(mode)?'960,0,960,1040\n':undefined)
  })
}
test('inactive or invalid request starts nothing',async()=>{
  const fail=()=>assert.fail()
  assert.equal(await arrange(1,()=>false,fail),false)
  assert.equal(await arrange(-1,()=>true,fail),false)
})
