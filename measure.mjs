import {randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {release,cpus,totalmem} from 'node:os'
import assert from 'node:assert/strict'
import {Archive} from './archive.mts'
import {JournalStore} from './journal-store.mts'
import {JokesStore} from './jokes.mts'
import {match} from './jokes-model.mts'
const dir=fileURLToPath(new URL('.',import.meta.url))
const mode=process.argv[2]
if(!mode){
 console.log(process.version,process.platform,release(),cpus()[0].model,Math.round(totalmem()/2**30),'GiB')
 for(const name of ['legacy','current']){
  const child=spawnSync(process.execPath,['--expose-gc',fileURLToPath(import.meta.url),name],{stdio:'inherit',timeout:120000})
  if(child.status!==0)throw Error('Benchmark failed')
 }
}else{
 assert.ok(['legacy','current'].includes(mode))
 const temp=mkdtempSync(join(dir,'fixture-measure-'))
 const archive=new Archive(join(temp,'private.sqlite'))
 let jokes
 try{
  const insert=archive.db.prepare('INSERT INTO journal VALUES(?,?)')
  archive.db.exec('BEGIN')
  for(const kind of ['Memory','Joke'])for(let n=0;n<1000;n++){
   const id=randomUUID()
   const body='On my walk I found a bench. It was taking a break. '+n+' '+(n%100===0?'sundial':'')+'\n'+('Synthetic notebook text. '.repeat(6))
   insert.run(id,JSON.stringify({id,kind,body,title:'Example '+n,created:1750000000000+n,updated:1750000000000+n}))
  }
  archive.db.exec('COMMIT')
  const current=mode==='current'
  const journal=current?new JournalStore(archive.db):undefined
  if(current){
   jokes=new JokesStore(join(temp,'jokes.sqlite'))
   jokes.importLegacy(archive.list().entries)
  }
  const list=()=>jokes.run({op:'list'}).rows
  const first=performance.now()
  const cache=current?list():archive.list().entries
  if(current)assert.equal((await journal.run({op:'list'})).cards.length,1000)
  assert.equal(cache.length,current?1000:2000)
  console.log(mode,'first combined read (ms)',(performance.now()-first).toFixed(1))
  const measure=async(label,fn)=>{
   const times=[]
   for(let i=0;i<22;i++){
    const start=performance.now()
    await fn()
    if(i>=2)times.push(performance.now()-start)
   }
   times.sort((a,b)=>a-b)
   console.log(label,((times[9]+times[10])/2).toFixed(2),times[18].toFixed(2))
  }
  for(const kind of ['Memory','Joke']){
   const body='A fictional sentence for quick capture.'
   await measure(kind+' capture',()=>current?kind==='Memory'?journal.run({op:'capture',body}):jokes.run({op:'create',text:body}):archive.run({op:'save',draft:{kind,title:'Fixture',body}},async()=>undefined))
   await measure(kind+' search',async()=>{
    const results=current?kind==='Memory'?(await journal.run({op:'list',query:'sundial'})).cards:cache.filter(j=>match(j,'sundial')):cache.filter(r=>r.kind===kind&&r.body.toLowerCase().includes('sundial'))
    assert.equal(results.length,10)
   })
  }
  await new Promise(r=>setTimeout(r,750))
  global.gc?.()
  console.log('idle process RSS MiB',(process.memoryUsage().rss/2**20).toFixed(1))
 }finally{jokes?.close();archive.db.close();rmSync(temp,{recursive:true,force:true})}
}
