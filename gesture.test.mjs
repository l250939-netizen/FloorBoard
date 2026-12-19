import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import {camera,motion} from './gesture.mts'

const hand=(y,pinch=true)=>[[.5,y+.1],[.45,y],[pinch?.46:.6,y],[.5,y]]
test('three pinch frames, hand-relative dead zone, smoothing, cap and release',()=>{
  const step=motion()
  assert.deepEqual([.3,.5,.4,.41].map(y=>step(hand(y))),[0,0,0,0])
  assert.equal(step(hand(.6)),12)
  assert.equal(step(hand(.6)),18)
  for(let i=0;i<100;i++)assert.ok(step(hand(.6))<=24)
  assert.equal(step(hand(.4)),0)
  assert.equal(step(hand(.2)),-12)
  assert.equal(step(hand(.2,false)),0)
  assert.equal(step(hand(.7)),0)
})
function fixture(){
  let focused=true
  const child=Object.assign(new EventEmitter(),{
    stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough(),
    kill(){this.killed=true}
  })
  const worker=camera(()=>child,()=>focused,100)
  function reply(status='ok',id=1,points=hand(.4)){
    child.stdout.write(JSON.stringify({id,op:'frame',status,points})+'\n')
  }
  return {child,worker,reply,blur(){focused=false}}
}
for(const reason of ['denied','lost','exit','error','cancel','blur','timeout','wrong id','bad point']){
  test(reason,async()=>{
    const {child,worker,reply,blur}=fixture()
    const frame=worker.send('start')
    assert.deepEqual(JSON.parse(child.stdin.read().toString()),{id:1,op:'frame'})
    switch(reason){
      case 'exit':case 'error':child.emit(reason);break
      case 'cancel':await worker.send('stop');break
      case 'blur':blur();reply();break
      case 'timeout':break
      case 'wrong id':reply('ok',2);break
      case 'bad point':reply('ok',1,[[2,0]]);break
      default:reply(reason)
    }
    assert.equal(await frame,null)
    assert.ok(child.killed)
    assert.equal(await worker.send('next'),null)
  })
}
test('active session ends on loss and cannot restart unfocused',async()=>{
  const {worker,reply,blur,child}=fixture()
  const first=worker.send('start')
  reply()
  assert.equal(await first,0)
  const next=worker.send('next')
  reply('lost',2)
  assert.equal(await next,null)
  assert.ok(child.killed)
  blur()
  assert.equal(await worker.send('start'),null)
})
