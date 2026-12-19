import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {blank,line,type Joke,type Library,type Slot} from './jokes-model.mts'
const short=z.string().max(500), text=z.string().max(200000)
const index=z.int().nonnegative(),id=z.uuid(),base={id,rev:index}
const version=z.strictObject({text,structured:z.boolean(),premise:text,setup:text,beat:text,punchline:text,follow:text,notes:text})
const metadata=z.strictObject({status:short,topic:short,language:short,collection:short,tags:short,pin:z.boolean(),favorite:z.boolean(),folder:z.enum(['Active','Archive','Trash'])})
const slot=z.strictObject({id,version:index})
const action=z.discriminatedUnion('op',[
 z.strictObject({op:z.literal('list')}),
 z.strictObject({op:z.literal('create'),text,sourceId:id.optional()}),
 z.strictObject({op:z.literal('edit'),...base,version:version.optional(),meta:metadata.partial().optional(),preferred:index.optional()}),
 z.strictObject({op:z.literal('delete'),...base}),
 z.strictObject({op:z.literal('feedback'),...base,feedback:z.strictObject({version:index,date:z.iso.date(),audience:short,reaction:short,notes:text})}),
 z.strictObject({op:z.literal('set'),set:z.array(slot).max(500),previous:z.array(slot).max(500)})
])
export type JokesSend=(request:z.infer<typeof action>)=>Promise<Library>
export class JokesStore{
 private db:DatabaseSync
 constructor(file:string){
  this.db=new DatabaseSync(file,{enableForeignKeyConstraints:true})
  const v=this.db.prepare('PRAGMA user_version').get()!.user_version
  if(v===0)this.db.exec(`BEGIN;
   CREATE TABLE jokes (id TEXT PRIMARY KEY, data TEXT NOT NULL);
   CREATE TABLE lineup (position INTEGER PRIMARY KEY,id TEXT REFERENCES jokes(id) ON DELETE CASCADE,version INTEGER NOT NULL);
   CREATE TABLE imported (id TEXT PRIMARY KEY);
   PRAGMA user_version=1;COMMIT;`)
  else if(v!==1){this.close();throw Error('Unsupported notebook')}
 }
 close(){this.db.close()}
 private add(original:string,sourceId?:string,key:string=randomUUID(),updated=Date.now(),title=''){
  const j:Joke={id:key,rev:1,original,sourceId,status:'Raw',topic:title,tags:'',language:'',collection:'',pin:false,favorite:false,folder:'Active',versions:[blank(original)],preferred:0,updated,feedback:[]}
  this.db.prepare('INSERT INTO jokes VALUES(?,?)').run(key,JSON.stringify(j))
  return key
 }
 importLegacy(entries:{id:string,kind:string,title:string,body:string,updated:number}[]){
  this.tx(()=>{
   for(const e of entries)if(e.kind==='Joke'&&this.db.prepare('INSERT OR IGNORE INTO imported VALUES(?)').run(id.parse(e.id)).changes)
    this.add(e.body,undefined,e.id,e.updated,e.title)
  })
 }
 private tx(fn:()=>void){
  this.db.exec('BEGIN IMMEDIATE')
  try{fn();this.db.exec('COMMIT')}catch(e){this.db.exec('ROLLBACK');throw e}
 }
 private get(key:string):Joke{
  const row=this.db.prepare('SELECT data FROM jokes WHERE id=?').get(key)
  if(!row)throw Error('Missing joke')
  return JSON.parse(String(row.data))
 }
 private lineup(){return this.db.prepare('SELECT id,version FROM lineup ORDER BY position').all().map(row=>({id:String(row.id),version:Number(row.version)})) as Slot[]}
 run(input:unknown):Library{
  const a=action.parse(input)
  let key:string|undefined
  if(a.op!=='list')this.tx(()=>{
   if(a.op==='create'){
    if(!a.text.trim())throw Error('Empty joke')
    key=this.add(a.text,a.sourceId)
   }else if(a.op==='set'){
    if(JSON.stringify(this.lineup())!==JSON.stringify(a.previous))throw Error('Set changed')
    this.db.exec('DELETE FROM lineup')
    a.set.forEach((s,i)=>{
     const j=this.get(s.id)
     if(j.folder!=='Active'||!j.versions[s.version])throw Error('Missing version')
     this.db.prepare('INSERT INTO lineup VALUES(?,?,?)').run(i,s.id,s.version)
    })
   }else{
    const j=this.get(a.id)
    if(a.rev!==j.rev)throw Error('Stale revision')
    if(a.op==='delete'){
     if(j.folder!=='Trash')throw Error('Move to trash first')
     this.db.prepare('DELETE FROM jokes WHERE id=?').run(a.id)
     return
    }
    key=j.id
    if(a.op==='feedback'){
     if(!j.versions[a.feedback.version])throw Error('Missing version')
     j.feedback.push(a.feedback)
    }else{
     if(a.meta)Object.assign(j,a.meta)
     if(j.folder!=='Active')this.db.prepare('DELETE FROM lineup WHERE id=?').run(j.id)
     if(a.preferred!==undefined){
      if(!j.versions[a.preferred])throw Error('Missing version')
      j.preferred=a.preferred
     }
     if(a.version){
      if(!line(a.version).trim())throw Error('Empty joke')
      if(JSON.stringify(j.versions[j.preferred])!==JSON.stringify(a.version))
        j.preferred=j.versions.push(a.version)-1
     }
    }
    j.rev++
    j.updated=Date.now()
    this.db.prepare('UPDATE jokes SET data=? WHERE id=?').run(JSON.stringify(j),j.id)
   }
  })
  return {id:key,rows:this.db.prepare('SELECT data FROM jokes ORDER BY rowid DESC').all().map(r=>JSON.parse(String(r.data))),set:this.lineup()}
 }
 seedDemo(){
  if(this.run({op:'list'}).rows.length)return
  this.tx(()=>{
   const first=this.add('My laptop and I agreed to sleep earlier. It went first.')
   const j=this.get(first)
   j.versions.push({...blank(''),structured:true,setup:'My laptop and I agreed to sleep earlier.',beat:'At 10 sharp…',punchline:'It closed its eyes in the middle of my presentation.',notes:'Pause before the reveal.',premise:'Better boundaries with technology'})
   j.versions.push({...j.versions[1],punchline:'It tucked itself in and left me the updates.'})
   j.preferred=2;j.status='Polished';j.tags='work, tech';j.pin=true
   this.db.prepare('UPDATE jokes SET data=? WHERE id=?').run(JSON.stringify(j),first)
   const second=this.add('I asked the library for a little space. They gave me a margin.')
   this.add('My calendar has a better social life than I do.')
   this.db.prepare('INSERT INTO lineup VALUES(0,?,2),(1,?,0)').run(first,second)
  })
 }
}

