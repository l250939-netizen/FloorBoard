import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,unlinkSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {Archive} from './archive.mts'
import {Library} from './knowledge.mts'
import {search} from './editor.mts'

const draft={kind:'Joke',title:'quartz',body:'private punchline',due:500}
function setup(t){
  const dir=mkdtempSync('./archive-')
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return name=>join(dir,name)
}
test('journal deletion and course isolation even beside journal and export',async t=>{
  const path=setup(t)
  const a=new Archive(path('private.sqlite'))
  const lib=new Library(':memory:',async()=>[])
  try{
    const {entries}=await a.run({op:'save',draft})
    await a.run({op:'export'},async()=>path('copy.fbjournal'))
    writeFileSync(path('course.md'),'quartz mineral')
    const {courses}=await lib.run({op:'import'},async()=>path('.'))
    const find=async query=>(await lib.run({op:'search',id:courses[0].id,query})).hits
    assert.deepEqual((await find('quartz')).map(h=>h.file),['course.md'])
    assert.deepEqual(await find('punchline'),[])
    assert.equal(search(entries,'Quartz').length,1)
    const result=await a.run({op:'delete',id:entries[0].id})
    assert.deepEqual(search(result.entries,'quartz'),[])
    assert.equal((await find('quartz')).length,1)
  }finally{lib.db.close();a.db.close()}
})
test('photo survives stale source and recovery, duplicate import rolls back',async t=>{
  const path=setup(t)
  const source=path('photo.png'),file=path('copy.fbjournal')
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
  writeFileSync(source,png)
  const a=new Archive(path('a.sqlite')),b=new Archive(path('b.sqlite'))
  try{
    await a.run({op:'timer',minutes:25})
    const id=(await a.run({op:'save',draft})).entries[0].id
    const attach=()=>a.run({op:'attach',id},async()=>source)
    const original=(await attach()).entries[0]
    assert.deepEqual(readFileSync(source),png)
    unlinkSync(source)
    await assert.rejects(attach)
    writeFileSync(source,'invalid')
    await assert.rejects(attach)
    assert.deepEqual(a.list().entries,[original])
    await a.run({op:'export'},async()=>file)
    writeFileSync(path('bad'),JSON.stringify({version:1,entries:[original,original]}))
    await assert.rejects(b.run({op:'restore'},async()=>path('bad')))
    assert.equal(b.list().entries.length,0)
    const restored=await b.run({op:'restore'},async()=>file)
    assert.equal(restored.minutes,undefined)
    assert.deepEqual(restored.entries,[original])
    assert.deepEqual(Buffer.from(restored.entries[0].photo.data.split(',')[1],'base64'),png)
    await assert.rejects(b.run({op:'restore'},async()=>file))
  }finally{a.db.close();b.db.close()}
})
test('explicit defaults persist independently of edits and can be forgotten',async t=>{
  const file=setup(t)('archive.sqlite')
  let a=new Archive(file)
  try{
    await a.run({op:'timer',minutes:20})
    await assert.rejects(a.run({op:'timer',minutes:-1}))
    const {id}= (await a.run({op:'save',draft},undefined,100)).entries[0]
    for(const kind of ['Story draft','Note','Memory'])await a.run({op:'save',id,draft:{...draft,kind}},undefined,200)
    a.db.close()
    a=new Archive(file)
    assert.equal(a.list().minutes,20)
    const result=await a.run({op:'timer'})
    assert.equal(result.minutes,undefined)
    assert.deepEqual(result.entries,[{...draft,id,kind:'Memory',created:100,updated:200}])
  }finally{a.db.close()}
})
