import test from 'node:test'
import assert from 'node:assert/strict'
import {initial,left,restoreClock,transition} from './study-clock.mts'

test('focus pauses across restart and resumes with the original remainder',()=>{
  const start=transition(initial,100,'start')
  const paused=transition(start,600,'pause')
  const restored=restoreClock(JSON.stringify(paused))
  assert.equal(left(restored,9000000),1499500)
  const resumed=transition(restored,9000000,'start')
  assert.equal(left(resumed,9000100),1499400)
  assert.deepEqual(transition(resumed,9000200,'start'),resumed)
})
test('sleep and restart retain overdue reminders until explicit phase changes',()=>{
  const active=restoreClock(JSON.stringify(transition(initial,100,'start')))
  const wake=10000000
  assert.equal(left(active,wake),0)
  assert.equal(transition(active,wake,'pause'),active)
  const rest=transition(active,wake,'next')
  assert.equal(rest.phase,'Break')
  assert.equal(left(rest,wake),300000)
  assert.equal(transition(rest,wake+1,'next'),rest)
  assert.equal(transition(rest,wake+300000,'next').phase,'Focus')
  assert.deepEqual(transition(rest,wake,'reset'),initial)
})
test('timer rejects malformed or private extra fields and bounds backwards clock shifts',()=>{
  assert.throws(()=>restoreClock('{'))
  assert.throws(()=>restoreClock(JSON.stringify({...initial,notes:'private'})))
  assert.equal(left(transition(initial,5000,'start'),0),1500000)
})
