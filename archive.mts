import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { z } from 'zod'

const draft=z.strictObject({
  kind:z.enum(['Note','Joke','Memory','Story draft']),
  title:z.string().trim().min(1).max(200), body:z.string().max(200000),
  due:z.int().min(0).max(8640000000000000).optional()
})
const photo=z.strictObject({id:z.uuid(),data:z.string().max(7000000).regex(/^data:image\/(png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)[A-Za-z0-9+/=]+$/)})
const entry=draft.extend({id:z.uuid(),created:z.int(),updated:z.int(),photo:photo.optional()})
const backup=z.strictObject({version:z.literal(1),entries:z.array(entry)})
const action=z.discriminatedUnion('op',[
  z.strictObject({op:z.enum(['list','export','restore'])}),
  z.strictObject({op:z.literal('timer'),minutes:z.int().min(1).max(1440).optional()}),
  z.strictObject({op:z.literal('save'),id:z.uuid().optional(),draft}),
  z.strictObject({op:z.enum(['delete','attach','detach']),id:z.uuid()})
])
export type ArchiveAction=z.infer<typeof action>
export type Entry=z.infer<typeof entry>
export type Report={entries:Entry[],minutes?:number}
function read(file:string,limit:number){
  const info=statSync(file)
  if(!info.isFile() || info.size>limit) throw Error('Invalid size')
  return readFileSync(file)
}
export class Archive {
  db:DatabaseSync
  constructor(file:string){
    this.db=new DatabaseSync(file)
    this.db.exec('CREATE TABLE IF NOT EXISTS journal(id TEXT PRIMARY KEY,data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS preferences(key TEXT PRIMARY KEY,value INTEGER)')
  }
  list():Report{
    const entries=this.db.prepare('SELECT data FROM journal ORDER BY rowid DESC').all().map(r=>entry.parse(JSON.parse(String(r.data))))
    const minutes=this.db.prepare("SELECT value FROM preferences WHERE key='minutes'").get()?.value
    return {entries,minutes:minutes===undefined?undefined:Number(minutes)}
  }
  async run(input:unknown,pick:(op:string)=>Promise<string|undefined>,now=Date.now()):Promise<Report>{
    const a=action.parse(input)
    const file=['attach','restore','export'].includes(a.op)?await pick(a.op):''
    if(file===undefined) throw Error('Cancelled')
    const {entries}=this.list()
    const old='id' in a?entries.find(e=>e.id===a.id):undefined
    if('id' in a && a.id && !old) throw Error('Missing entry')
    if(a.op==='timer'){
      if(a.minutes)this.db.prepare("INSERT OR REPLACE INTO preferences VALUES('minutes',?)").run(a.minutes)
      else this.db.exec("DELETE FROM preferences WHERE key='minutes'")
    }else if(a.op==='export'){
      if(!/\.fbjournal$/i.test(file))throw Error('Use .fbjournal')
      writeFileSync(file,JSON.stringify({version:1,entries}),{flag:'wx'})
    }else if(a.op==='restore'){
      if(entries.length)throw Error('Restore into empty archive')
      const data=backup.parse(JSON.parse(read(file,32000000).toString()))
      this.db.exec('BEGIN')
      try{
        const insert=this.db.prepare('INSERT INTO journal VALUES(?,?)')
        for(const item of data.entries.reverse())insert.run(item.id,JSON.stringify(item))
        this.db.exec('COMMIT')
      }catch(error){this.db.exec('ROLLBACK');throw error}
    }else if(a.op==='delete'){
      this.db.prepare('DELETE FROM journal WHERE id=?').run(a.id)
    }else if(a.op==='save'||a.op==='attach'||a.op==='detach'){
      // Stage bytes in memory. Commit photo and reference in one SQLite statement.
      const next=old?{...old,updated:now}:{id:randomUUID(),created:now,updated:now}
      if(a.op==='attach'){
        const bytes=read(file,5000000)
        Object.assign(next,{photo:{id:randomUUID(),data:'data:image/'+(bytes[0]===255?'jpeg':'png')+';base64,'+bytes.toString('base64')}})
      }else if(a.op==='detach')Object.assign(next,{photo:undefined})
      else if(a.op==='save') Object.assign(next,a.draft)
      const item=entry.parse(next)
      if(Buffer.byteLength(JSON.stringify([item,...entries.filter(e=>e.id!==item.id)]))>31999000)throw Error('Archive full')
      this.db.prepare('INSERT OR REPLACE INTO journal VALUES(?,?)').run(item.id,JSON.stringify(item))
    }
    return this.list()
  }
}

