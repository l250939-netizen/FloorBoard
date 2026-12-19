import type {DatabaseSync} from 'node:sqlite'
import type {BrowserWindow} from 'electron'
import {z} from 'zod'
import {join} from 'node:path'
import {mkdir,writeFile} from 'node:fs/promises'
import {blank,writing,dayOf,printable,kind,type Writing,type Card} from './journal-model.mts'
const id=z.uuid()
const shape=z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('list'),query:z.string().max(500).optional()}),
  z.strictObject({op:z.enum(['get','history','discard']),id}),
  z.strictObject({op:z.literal('purge'),id,revision:z.int()}),
  z.strictObject({op:z.enum(['save','draft']),entry:writing}),
  z.strictObject({op:z.literal('capture'),body:z.string().max(200000),title:z.string().max(1000).optional(),day:z.iso.date().optional(),kind:kind.optional(),tags:z.string().max(1000).optional(),mood:z.string().max(1000).optional()}),
  z.strictObject({op:z.literal('export'),ids:z.array(id).min(1).max(40),format:z.enum(['md','txt','pdf','folder']),meta:z.boolean(),preview:z.boolean(),expected:z.array(z.int()).optional()})
])
export type JournalAction=z.infer<typeof shape>
export type JournalResult={id?:string,entry?:Writing,cards?:Card[],drafts?:Writing[],history?:Writing[],preview?:string,versions?:number[],cancelled?:boolean}
export type JournalSend=(a:JournalAction)=>Promise<JournalResult>
function card(e:Writing,created:number,updated:number):Card{
 const {id,revision,day,kind,title,tags,mood,favorite,pinned,state,due,link}=e
 return {id,revision,day,kind,title,tags,mood,favorite,pinned,state,due,link,created,updated,excerpt:e.body.slice(0,175),images:e.photos.length}
}
export class JournalStore{
 private db:DatabaseSync
 constructor(db:DatabaseSync){
   this.db=db
   if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='notebook_schema'").get()){
     if(!db.prepare('SELECT 1 FROM notebook_schema WHERE version=1').get())throw Error('Unsupported journal version')
     return
   }
   this.tx(()=>{
    db.exec(`
     CREATE TABLE notebook_schema(version INTEGER PRIMARY KEY);
     INSERT INTO notebook_schema VALUES(1);
     CREATE TABLE notebook(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL,summary TEXT NOT NULL,data TEXT NOT NULL);
     CREATE TABLE notebook_history(id TEXT REFERENCES notebook(id) ON DELETE CASCADE,revision INTEGER NOT NULL,data TEXT NOT NULL,PRIMARY KEY(id,revision));
     CREATE TABLE notebook_media(owner TEXT REFERENCES notebook(id) ON DELETE CASCADE,id TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(owner,id));
     CREATE TABLE notebook_drafts(id TEXT PRIMARY KEY,data TEXT NOT NULL);
    `)
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='journal'").get())
    for(const row of db.prepare('SELECT id,data FROM journal').all()){
      const old=JSON.parse(String(row.data))
      if(old.kind==='Joke')continue
      const date=new Date(old.created??Date.now())
      const e=writing.parse({...blank(old.body??'',dayOf(date),String(row.id)),title:old.title??'',kind:old.kind??'Note',
        due:old.due!=null?dayOf(new Date(old.due))+'T'+new Date(old.due).toTimeString().slice(0,5):'',
        photos:old.photo?[{...old.photo,caption:''}]:[]})
      this.commit(e,date.getTime(),old.updated??date.getTime())
    }
   })
 }
 private tx<T>(fn:()=>T):T{
   this.db.exec('BEGIN IMMEDIATE')
   try{const r=fn();this.db.exec('COMMIT');return r}catch(err){this.db.exec('ROLLBACK');throw err}
 }
 private read(data:unknown,media=true){
   const e=JSON.parse(String(data)) as Writing
   if(media)for(const p of e.photos){
     const r=this.db.prepare('SELECT data FROM notebook_media WHERE owner=? AND id=?').get(e.id,p.id)
     if(r)p.data=String(r.data)
   }
   return e
 }
 private get(key:string){
   const row=this.db.prepare('SELECT data FROM notebook WHERE id=?').get(key)
   if(!row)throw Error('Entry unavailable')
   return this.read(row.data)
 }
 private commit(e:Writing,created=Date.now(),updated=created){
   const db=this.db,old=db.prepare('SELECT * FROM notebook WHERE id=?').get(e.id)
   if((old?.revision??0)!==e.revision)throw Error('Journal revision conflict')
   if(old)created=Number(old.created)
   const next={...e,revision:e.revision+1}
   const data=JSON.stringify({...next,photos:e.photos.map(({id,caption})=>({id,caption}))})
   db.prepare('INSERT INTO notebook VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,updated=excluded.updated,summary=excluded.summary,data=excluded.data')
    .run(e.id,next.revision,created,updated,JSON.stringify(card(next,created,updated)),data)
   for(const p of e.photos){
     const saved=db.prepare('SELECT data FROM notebook_media WHERE owner=? AND id=?').get(e.id,p.id)
     if(!saved&&!p.data)throw Error('Missing photo')
     if(saved&&p.data&&saved.data!==p.data)throw Error('Photo ID already used')
     if(!saved)db.prepare('INSERT INTO notebook_media VALUES(?,?,?)').run(e.id,p.id,p.data!)
   }
   if(old)db.prepare('INSERT INTO notebook_history VALUES(?,?,?)').run(e.id,e.revision,old.data)
   db.prepare('DELETE FROM notebook_history WHERE id=? AND revision<?').run(e.id,next.revision-20)
   db.prepare(`DELETE FROM notebook_media WHERE owner=? AND id NOT IN (
     SELECT json_extract(value,'$.id') FROM (SELECT data FROM notebook WHERE id=? UNION ALL SELECT data FROM notebook_history WHERE id=?),json_each(data,'$.photos'))`).run(e.id,e.id,e.id)
   db.prepare('DELETE FROM notebook_drafts WHERE id=?').run(e.id)
   return {id:e.id,entry:next}
 }
 async run(input:unknown,win?:BrowserWindow):Promise<JournalResult>{
   const a=shape.parse(input),db=this.db
   switch(a.op){
    case 'capture':{
     const {op,...attrs}=a
     const e=writing.parse({...blank(),...attrs})
     if(!e.body.trim()&&!e.title.trim())throw Error('Empty')
     return this.tx(()=>this.commit(e))
    }
    case 'get': return {entry:this.get(a.id)}
    case 'history':return {history:db.prepare('SELECT data FROM notebook_history WHERE id=? ORDER BY revision DESC').all(a.id).map(r=>this.read(r.data,false))}
    case 'list':{
     const q=a.query?.trim().toLowerCase()
     const cards=db.prepare('SELECT summary'+(q?',data':'')+' FROM notebook ORDER BY updated DESC').all()
       .filter(r=>!q||Object.values(this.read(r.data,false)).some(s=>typeof s==='string'&&s.toLowerCase().includes(q)))
       .map(r=>JSON.parse(String(r.summary)) as Card)
     return {cards,drafts:db.prepare('SELECT data FROM notebook_drafts').all().map(r=>writing.parse(JSON.parse(String(r.data))))}
    }
    case 'discard':db.prepare('DELETE FROM notebook_drafts WHERE id=?').run(a.id);return {}
    case 'purge':return this.tx(()=>{
      const e=this.get(a.id)
      if(e.state!=='trash'||e.revision!==a.revision)throw Error('Only trashed entries may be deleted')
      for(const table of ['notebook_media','notebook_history','notebook_drafts','notebook'])db.prepare('DELETE FROM '+table+' WHERE '+(table==='notebook_media'?'owner':'id')+'=?').run(a.id)
      return {}
    })
    case 'draft':
    case 'save':{
      const e=a.entry
      if(!e.body.trim()&&!e.title.trim()&&!e.photos.length&&!e.scenes.trim()&&!e.ending.trim()&&!e.notes.trim())throw Error('Empty entry')
      const row=db.prepare('SELECT revision FROM notebook WHERE id=?').get(e.id)
      if((row?.revision??0)!==e.revision)throw Error('Journal revision conflict')
      db.prepare('INSERT OR REPLACE INTO notebook_drafts VALUES(?,?)').run(e.id,JSON.stringify(e))
      return a.op==='draft'?{}:this.tx(()=>this.commit(e))
    }
    case 'export':{
      const entries=a.ids.map(key=>this.get(key)),versions=entries.map(e=>e.revision)
      if(entries.some(e=>e.state==='trash'))throw Error('Restore before export')
      const folder=a.format==='folder', preview=entries.map(e=>printable(e,a.meta,folder,folder||a.format==='md')).join('\n\n---\n\n')
      if(a.preview)return {preview,versions}
      if(!win||JSON.stringify(versions)!==JSON.stringify(a.expected))throw Error('Review the updated entries')
      const {dialog,BrowserWindow}=await import('electron')
      const selection=await dialog.showSaveDialog(win,{defaultPath:folder?'Journal export':'Journal.'+a.format})
      if(selection.canceled||!selection.filePath)return {cancelled:true}
      const path=selection.filePath
      if(folder){
        await mkdir(path)
        for(const e of entries)for(const p of e.photos){
          if(!p.data)throw Error('Missing photo')
          await writeFile(join(path,p.id+(p.data.startsWith('data:image/png')?'.png':'.jpg')),Buffer.from(p.data.split(',')[1],'base64'),{flag:'wx'})
        }
        await writeFile(join(path,'Journal.md'),preview,{flag:'wx'})
      }else{
        if(!path.toLowerCase().endsWith('.'+a.format))throw Error('Use selected format')
        if(a.format==='pdf'){
          const w=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
          try{
            const html='<meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src '+ "'none'; style-src 'unsafe-inline'"+'"><article dir="auto" style="white-space:pre-wrap;overflow-wrap:anywhere;font:16px/1.65 Georgia">'+preview.replaceAll('&','&amp;').replaceAll('<','&lt;')+'</article>'
            await w.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html))
            await writeFile(path,await w.webContents.printToPDF({pageSize:'A4'}),{flag:'wx'})
          }finally{w.destroy()}
        }else await writeFile(path,preview,{flag:'wx'})
      }
      return {}
    }
   }
   throw Error('Unsupported operation')
 }
}

