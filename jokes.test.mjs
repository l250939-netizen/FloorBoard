import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {JokesStore} from './jokes.mts'
import {blank,copy,match} from './jokes-model.mts'
test('jokes preserve original, set order, versioned feedback and clean stage export after restart',t=>{
 const root=mkdtempSync(join(process.cwd(),'fixture-jokes-')),path=join(root,'jokes.db')
 let db=new JokesStore(path)
 t.after(()=>{db.close();rmSync(root,{recursive:true,force:true})})
 const text='  کیا؟\r\nPunctuation!  ',sourceId=randomUUID()
 const {id}=db.run({op:'create',text,sourceId})
 const version={...blank(''),structured:true,premise:'private',setup:'setup',punchline:'first',notes:'secret'}
 db.run({op:'edit',id,rev:1,version})
 assert.throws(()=>db.run({op:'edit',id,rev:1,version}),/Stale/)
 db.run({op:'edit',id,rev:2,version:{...version,punchline:'second'}})
 const other=db.run({op:'create',text:'new joke'}).id
 const set=[{id,version:1},{id:other,version:0}]
 db.run({op:'set',set,previous:[]})
 db.run({op:'set',set:[...set].reverse(),previous:set})
 assert.throws(()=>db.run({op:'set',set:[],previous:set}))
 db.run({op:'feedback',id,rev:3,feedback:{version:1,date:'2026-01-01',audience:'sample audience',reaction:'laughter',notes:'private notes'}})
 db.close();db=new JokesStore(path)
 const out=db.run({op:'list'}),j=out.rows.find(x=>x.id===id)
 assert.deepEqual(out.set,[...set].reverse())
 assert.equal(j.original,text);assert.equal(j.sourceId,sourceId)
 assert.equal(j.versions[0].text,text)
 assert.equal(copy(j,1),'setup\n\nfirst')
 assert.match(copy(j,1,true),/laughter/)
 assert.doesNotMatch(copy(j,2,true),/laughter/)
 assert.equal(match(j,'second'),'V3 · punchline')
 assert.equal(j.preferred,2)
})
test('legacy import idempotent, restore, trash cascade and no resurrection',()=>{
 const db=new JokesStore(':memory:')
 const id=randomUUID(),entries=[{id,kind:'Joke',title:'Test',body:'legacy',updated:42}]
 db.importLegacy(entries);db.importLegacy(entries)
 assert.equal(db.run({op:'list'}).rows.length,1)
 db.run({op:'set',previous:[],set:[{id,version:0}]})
 assert.throws(()=>db.run({op:'delete',rev:1,id}))
 assert.deepEqual(db.run({op:'edit',id,rev:1,meta:{folder:'Trash'}}).set,[])
 db.run({op:'edit',id,rev:2,meta:{folder:'Active'}})
 db.run({op:'edit',id,rev:3,meta:{folder:'Trash'}})
 db.run({op:'delete',id,rev:4})
 db.importLegacy(entries)
 assert.equal(db.run({op:'list'}).rows.length,0)
 db.close()
})
