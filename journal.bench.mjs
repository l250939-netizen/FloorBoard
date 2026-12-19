import {DatabaseSync} from 'node:sqlite'
import {Archive} from './archive.mts'
import {JournalStore} from './journal-store.mts'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {performance} from 'node:perf_hooks'
import assert from 'node:assert/strict'

const dir=mkdtempSync(join(tmpdir(),'notebook-bench-'))
const archive=new Archive(join(dir,'old.sqlite'))
const db=new DatabaseSync(join(dir,'new.sqlite'))
const journal=new JournalStore(db)
const count=1000
const timing=async(fn)=>{
  const start=performance.now()
  await fn()
  return performance.now()-start
}
async function compare(legacy){
 const title='Notebook sample'
 const save=body=>legacy?archive.run({op:'save',draft:{kind:'Memory',title,body}}):journal.run({op:'capture',title,body})
 const find=async query=>legacy?archive.list().entries.filter(e=>e.body.includes(query)).length:
  (await journal.run({op:'list',query})).cards.length
 const q='research desk no. 997.'
 const saves=[],search=[]
 for(let i=0;i<count;i++)saves.push(await timing(()=>save('A fictional field note at research desk no. '+i+'. '+('Ink on paper. '.repeat(20)))))
 for(let i=0;i<30;i++)search.push(await timing(async()=>assert.equal(await find(q),1)))
 const p95=arr=>arr.sort((a,b)=>a-b)[Math.ceil(.95*arr.length)-1].toFixed(2)
 console.log(legacy?'Legacy':'Notebook',count,'entries. p95 insert',p95(saves),'ms / p95 search',p95(search),'ms')
}
try{await compare(true);await compare(false)}finally{db.close();archive.db.close();rmSync(dir,{recursive:true,force:true})}
