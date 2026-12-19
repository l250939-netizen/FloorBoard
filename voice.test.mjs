import test from 'node:test'
import assert from 'node:assert/strict'
import {PassThrough} from 'node:stream'
import {EventEmitter} from 'node:events'
import {speech} from './voice.mts'
import {whisper,wav} from './whisper.mts'

const pcm=Int16Array.of(-100,200)
function fixture(options={}){
  const calls=[], edits=[], messages=[]
  let stops=0
  const stream={getTracks:()=>[{stop(){stops++}}]}
  const control=speech(async request=>{
    calls.push(request.op)
    if(request.op==='arm')return options.arm??'ready'
    if(request.op==='decode')return options.result??'Start LA'
    return ''
  },x=>messages.push(x),x=>edits.push(x),options.acquire??(async()=>stream),()=>()=>pcm)
  return {control,calls,edits,messages,stream,stops:()=>stops}
}
test('idle by default, release stops before editable text, no submit',async()=>{
  const f=fixture()
  assert.deepEqual(f.calls,[])
  await f.control.start()
  await f.control.start()
  await f.control.release()
  assert.equal(f.stops(),1)
  assert.deepEqual(f.calls,['arm','decode'])
  assert.deepEqual(f.edits,['Start LA'])
})
test('missing adapter and denied microphone',async()=>{
  for(const arm of ['','ready']){
    let attempts=0
    const f=fixture({arm,acquire:async()=>{attempts++;throw Error()}})
    await f.control.start()
    assert.equal(attempts,Number(Boolean(arm)))
    assert.match(f.messages.at(-1),/unavailable/)
    assert.deepEqual(f.edits,[])
  }
})
test('release during permission immediately stops late stream',async()=>{
  const gate=Promise.withResolvers()
  const f=fixture({acquire:()=>gate.promise})
  const pending=f.control.start()
  await Promise.resolve()
  await f.control.release()
  gate.resolve(f.stream)
  await pending
  assert.equal(f.stops(),1)
  assert.deepEqual(f.calls,['arm','cancel'])
})
test('focus loss cancellation during capture or pending decode ignores late result',async()=>{
  for(const working of [false,true]){
    const gate=Promise.withResolvers()
    const f=fixture({result:gate.promise})
    await f.control.start()
    const pending=working&&f.control.release()
    f.control.cancel()
    gate.resolve('Launch')
    await pending
    assert.equal(f.stops(),1)
    assert.equal(f.calls.at(-1),'cancel')
    assert.deepEqual(f.edits,[])
  }
})
test('ten second limit releases capture',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const f=fixture()
  await f.control.start()
  t.mock.timers.tick(10000)
  assert.equal(f.stops(),1)
  assert.equal(f.calls.at(-1),'decode')
})
function fake(){
  const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough(),kill(){this.killed=true}})
  return {child,worker:whisper('fixed.exe','model',()=>child)}
}
test('bounded mono WAV over stdin, transcript on clean exit',async()=>{
  assert.throws(()=>wav(new Int16Array(160001)))
  assert.throws(()=>wav([1]))
  const {worker,child}=fake()
  const result=worker.decode(pcm)
  const data=child.stdin.read()
  assert.equal(data.readUInt32LE(24),16000)
  assert.equal(data.readUInt16LE(22),1)
  assert.equal(data.readInt16LE(44),-100)
  child.stdout.write(' Start LA\n')
  child.emit('close',0)
  assert.equal(await result,'Start LA')
})
for(const failure of ['death','cancel','timeout','overflow','spawn'])test(failure,async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {worker,child}=fake()
  const result=worker.decode(pcm)
  if(failure==='death')child.emit('close',1)
  if(failure==='cancel')worker.cancel()
  if(failure==='timeout')t.mock.timers.tick(20000)
  if(failure==='overflow')child.stdout.write('x'.repeat(4097))
  if(failure==='spawn')child.emit('error',Error())
  await assert.rejects(result,/Transcription failed/)
  assert.equal(child.killed,true)
})
