import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {JournalStore} from './journal-store.mts'
import {blank} from './journal-model.mts'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
const photo={id:randomUUID(),caption:'sensitive caption',data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}
const body='  اردو\n\nWords & <script> \r\n'
test('journal migrates old text and photo exactly once, skips jokes and rolls back malformed import',async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close())
 db.exec('CREATE TABLE journal(id TEXT PRIMARY KEY,data TEXT NOT NULL)')
 const id=randomUUID()
 for(const k of ['Memory','Joke'])db.prepare('INSERT INTO journal VALUES (?,?)').run(k==='Joke'?randomUUID():id,JSON.stringify({kind:k,body,title:null,due:null,created:0,photo:{id:photo.id,data:photo.data}}))
 db.exec("INSERT INTO journal VALUES ('bad','invalid')")
 assert.throws(()=>new JournalStore(db))
 assert.equal(db.prepare("SELECT * FROM sqlite_master WHERE name='notebook'").get(),undefined)
 db.exec("DELETE FROM journal WHERE id='bad'")
 new JournalStore(db)
 const s=new JournalStore(db)
 assert.equal((await s.run({op:'list'})).cards.length,1)
 const {entry}=await s.run({op:'get',id})
 assert.equal(entry.body,body)
 assert.equal(entry.photos[0].data,photo.data)
 assert.equal(db.prepare('SELECT count(*) AS n FROM journal').get().n,2)
})
test('backdate, same-day search, history, linked story, photo and private export after reopen',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'journal-')),path=join(dir,'test.sqlite')
 let db=new DatabaseSync(path),s=new JournalStore(db)
 t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})})
 const entry={...blank(body,'2022-11-06'),photos:[photo],tags:'lakeside',mood:'calm',people:'private'}
 const {entry:saved}=await s.run({op:'save',entry})
 await s.run({op:'capture',body:'other',day:entry.day})
 const {entry:next}=await s.run({op:'save',entry:{...saved,body:'new'}})
 await assert.rejects(s.run({op:'save',entry:saved}),/conflict/)
 db.close();db=new DatabaseSync(path);s=new JournalStore(db)
 const {id}=saved
 assert.equal((await s.run({op:'list'})).cards.filter(c=>c.day===entry.day).length,2)
 assert.equal((await s.run({op:'list',query:'lakeside'})).cards[0].id,id)
 const original=(await s.run({op:'history',id})).history[0]
 assert.equal(original.body,body)
 await s.run({op:'save',entry:{...original,revision:next.revision}})
 const restored=(await s.run({op:'get',id})).entry
 assert.deepEqual(restored.photos,[photo]);assert.equal(restored.revision,3)
 const story=(await s.run({op:'save',entry:{...blank('scene'),kind:'Story draft',link:id}})).entry
 assert.equal(story.link,id)
 const options={op:'export',format:'md',ids:[id],meta:false,preview:true}
 const {preview}=await s.run(options)
 assert.ok(preview.includes(body))
 for(const hidden of ['private','lakeside',photo.caption,photo.data])assert.ok(!preview.includes(hidden))
 assert.ok((await s.run({...options,format:'folder'})).preview.includes(photo.id+'.png'))
 await assert.rejects(s.run({op:'purge',id,revision:3}))
 await s.run({op:'save',entry:{...restored,state:'trash'}})
 await s.run({op:'purge',id,revision:4})
 await assert.rejects(s.run({op:'get',id}))
 assert.equal(db.prepare('SELECT count(*) n FROM notebook_media').get().n,0)
})
test('failed save retains draft and previous revisions; history limited to twenty',async t=>{
 const db=new DatabaseSync(':memory:'),s=new JournalStore(db)
 t.after(()=>db.close())
 let {entry}=await s.run({op:'capture',body:'source'})
 const {id}=entry
 db.exec("CREATE TRIGGER stop BEFORE UPDATE ON notebook BEGIN SELECT RAISE(ABORT,'disk full'); END;")
 await assert.rejects(s.run({op:'save',entry:{...entry,body:'recover me'}}))
 assert.equal((await new JournalStore(db).run({op:'list'})).drafts[0].body,'recover me')
 assert.equal((await s.run({op:'get',id})).entry.body,'source')
 db.exec('DROP TRIGGER stop')
 for(let i=0;i<24;i++)entry=(await s.run({op:'save',entry:{...entry,body:'revision '+i}})).entry
 assert.equal((await s.run({op:'history',id})).history.length,20)
 assert.deepEqual((await s.run({op:'list'})).drafts,[])
 await assert.rejects(s.run({op:'save',entry:{...entry,photos:[{...photo,data:'data:image/svg+xml,unsafe'}]}}))
})

import {seedJournalPhoto} from './journal-demo.mts'
test('demo artwork is local, attached once and readable after reopening', async t=>{
 const db=new DatabaseSync(':memory:'),journal=new JournalStore(db)
 t.after(()=>db.close())
 await journal.run({op:'capture',title:'The last tram',body})
 await seedJournalPhoto(journal)
 await seedJournalPhoto(journal)
 const {cards}=await journal.run({op:'list'})
 assert.equal(cards.length,1)
 assert.equal(cards[0].images,1)
 const {entry}=await new JournalStore(db).run({op:'get',id:cards[0].id})
 assert.equal(entry.body,body)
 assert.ok(entry.photos[0].data.startsWith('data:image/png;base64,iVBORw0KGgo'))
})
