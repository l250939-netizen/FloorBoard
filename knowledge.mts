import {DatabaseSync} from 'node:sqlite'
import {createHash,randomUUID} from 'node:crypto'
import {readdir,realpath,readFile,stat} from 'node:fs/promises'
import {join,basename} from 'node:path'
import {Worker} from 'node:worker_threads'
import {z} from 'zod'

export const operation=z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('list')}),
  z.strictObject({op:z.literal('import')}),
  z.strictObject({op:z.literal('delete'),id:z.uuid()}),
  z.strictObject({op:z.literal('reindex'),id:z.uuid()}),
  z.strictObject({op:z.literal('search'),id:z.uuid(),query:z.string().trim().min(1).max(300),open:z.uuid().optional()})
])
export type Action=z.infer<typeof operation>
type Hit={document:string,file:string,page:number,chunk:string,snippet:string}
type Passage=Hit & {body:string}
type Answer={chunk:string,quote:string}
export type Report={courses:{id:string,name:string}[],hits:Hit[],warnings:string[],answer?:Answer,source?:{chunk:string,text:string}}

// Only accept a complete extract from one of this question's ranked passages.
export function validateCitation(candidate:unknown, passages:Passage[], terms:string[]):Answer|undefined {
  const parsed=z.strictObject({chunk:z.uuid(),quote:z.string().min(1).max(800)}).safeParse(candidate)
  if(!parsed.success || !terms.length) return
  const {chunk,quote}=parsed.data
  const passage=passages.find(p=>p.chunk===chunk)
  if(!passage?.body.split(/(?<=[.!?])\s+/u).includes(quote) || quote.endsWith('?')) return
  const words=new Set(quote.toLowerCase().match(/[\p{L}\p{N}]+/gu))
  if(words.size>new Set(terms).size && terms.every(term=>words.has(term))) return parsed.data
}

export function pdfReader(moduleUrl:string){
  return function extract(bytes:Uint8Array):Promise<string[]> {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(`
      const {workerData,parentPort}=require('node:worker_threads')
      import(workerData.moduleUrl).then(async ({getDocument})=>{
        const pdf=await getDocument({data:workerData.bytes,isEvalSupported:false,useSystemFonts:false}).promise
        const pages=[]
        for(let i=1;i<=pdf.numPages;i++){
          const page=await pdf.getPage(i)
          const content=await page.getTextContent()
          pages.push(content.items.map(item=>(item.str || '')+(item.hasEOL?'\\n':'')).join(' ')
            .replace(/(\\p{L})-\\s*\\n\\s*(?=\\p{Ll})/gu,'$1'))
          page.cleanup()
        }
        parentPort.postMessage(pages)
      }).catch(()=>parentPort.postMessage(null))
    `,{eval:true,workerData:{moduleUrl,bytes:new Uint8Array(bytes)},resourceLimits:{maxOldGenerationSizeMb:256}})
    const timeout=setTimeout(()=>void worker.terminate(),60000)
    worker.once('exit',()=>{clearTimeout(timeout);reject(Error('PDF worker stopped'))})
    worker.once('error',reject)
    worker.once('message',pages=>{
      void worker.terminate()
      if(pages) resolve(pages)
      else reject(Error('PDF extraction failed'))
    })
  })
  }
}

const extract=pdfReader(new URL("./node_modules/pdfjs-dist/legacy/build/pdf.mjs",import.meta.url).href)

function* chunks(text:string){
  const words=text.trim().split(/\s+/u)
  for(let start=0;start<words.length;){
    let end=Math.min(start+450,words.length)
    if(end<words.length){
      for(let i=end;i>start+350;i--) if(/[.!?]$/.test(words[i-1]) || words[i].startsWith('#')){end=i;break}
    }
    yield words.slice(start,end).join(' ')
    if(end===words.length) break
    start=end-50
  }
}

type Doc={id:string,file:string,hash:string}
const stopWords = new Set('what is a the of how do i an does where are in which to'.split(' '))
// Assemble MATCH exclusively from tokens. Never pass raw FTS operators through.
function searchSpec(query:string) {
  const plain=query.toLowerCase().trim()
  const scope=plain.match(/(?:^|\s)page\s+(\d{1,8})$/)
  const text=scope?plain.slice(0,scope.index):plain
  const terms:string[]=[],clauses:string[]=[]
  for(const part of text.matchAll(/"([^"]+)"|[\p{L}\p{N}]+/gu)){
    const words=(part[1]??part[0]).match(/[\p{L}\p{N}]+/gu)??[]
    if(!words.length || (!part[1]&&stopWords.has(words[0]!)))continue
    terms.push(...words)
    clauses.push('"'+words.join(' ')+'"')
  }
  return {terms,match:clauses.join(' AND '),page:scope?Number(scope[1]):null}
}
export class Library {
  db:DatabaseSync
  pdf:typeof extract
  busy=false
  constructor(path:string,pdf=extract){
    this.pdf=pdf
    this.db=new DatabaseSync(path)
    this.db.exec(`
      PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS courses(id TEXT PRIMARY KEY,root TEXT UNIQUE);
      CREATE TABLE IF NOT EXISTS docs(id TEXT PRIMARY KEY,course TEXT REFERENCES courses ON DELETE CASCADE,file TEXT,hash TEXT,UNIQUE(course,file));
      CREATE TABLE IF NOT EXISTS pages(document TEXT REFERENCES docs ON DELETE CASCADE,page INTEGER,body TEXT,ocr INTEGER,PRIMARY KEY(document,page));
    `)
  }
  transaction(fn:()=>void){
    this.db.exec('BEGIN IMMEDIATE')
    try{fn();this.db.exec('COMMIT')}catch(e){this.db.exec('ROLLBACK');throw e}
  }
  async run(input:unknown,pick:()=>Promise<string|undefined>):Promise<Report>{
    const action=operation.parse(input)
    if(this.busy) throw Error('Index busy')
    this.busy=true
    const warnings:string[]=[],hits:Hit[]=[]
    let answer:Answer|undefined,source:Report['source']
    const db=this.db
    try{
      let id='id' in action?action.id:undefined
      if(action.op==='import'){
        const path=await pick()
        if(path){
          const root=await realpath(path)
          id=db.prepare('SELECT id FROM courses WHERE root=?').get(root)?.id as string|undefined
          if(!id){
            const key=randomUUID()
            this.transaction(()=>{
              db.prepare('INSERT INTO courses VALUES(?,?)').run(key,root)
              db.exec(`CREATE VIRTUAL TABLE "fts_${key}" USING fts5(document UNINDEXED,page UNINDEXED,chunk UNINDEXED,body)`)
            })
            id=key
          }
        }
      }
      if(id){
        const root=db.prepare('SELECT root FROM courses WHERE id=?').get(id)?.root
        if(typeof root!=='string') throw Error('Unknown course')
        const table='"fts_'+id+'"'
        if(action.op==='delete'){
          this.transaction(()=>{
            db.exec('DROP TABLE '+table)
            db.prepare('DELETE FROM courses WHERE id=?').run(id!)
          })
        }else{
          await this.refresh(root,id,table,warnings,action.op==='reindex')
          if(action.op==='search'){
            const {terms,match,page}=searchSpec(action.query)
            const passages=match ? db.prepare(`
              SELECT document,file,page,chunk,body,snippet(${table},3,'[',']','...',24) snippet
              FROM ${table} JOIN docs ON docs.id=document
              WHERE ${table} MATCH ? AND course=? AND (? IS NULL OR page=?)
              ORDER BY rank,${table}.rowid ASC LIMIT 5
            `).all(match,id,page,page) as Passage[] : []
            for(const {body,...hit} of passages){
              hits.push(hit)
              if(!answer) for(const quote of body.split(/(?<=[.!?])\s+/u)){
                answer=validateCitation({chunk:hit.chunk,quote},passages,terms??[])
                if(answer) break
              }
            }
            if(action.open){
              const hit=hits.find(h=>h.chunk===action.open)
              if(hit){
                const row=db.prepare('SELECT body FROM pages WHERE document=? AND page=?').get(hit.document,hit.page)
                if(typeof row?.body==='string') source={chunk:hit.chunk,text:row.body}
              }
              if(!source) warnings.push('That citation is no longer available. Review the refreshed results.')
            }
          }
        }
      }
      return {hits,warnings,answer,source,courses:db.prepare('SELECT id,root FROM courses').all().map(r=>({id:String(r.id),name:basename(String(r.root))}))}
    }finally{this.busy=false}
  }
  async refresh(root:string,id:string,table:string,warnings:string[],reindex=false){
    const db=this.db
    const old=db.prepare('SELECT * FROM docs WHERE course=?').all(id) as Doc[]
    const stale=new Map(old.map(d=>[d.file,d]))
    const remove=(doc:Doc)=>{
      db.prepare('DELETE FROM '+table+' WHERE document=?').run(doc.id)
      db.prepare('DELETE FROM docs WHERE id=?').run(doc.id)
    }
    const files:string[]=[]
    try{
      if(await realpath(root)!==root) throw Error()
      for(const entry of await readdir(root,{withFileTypes:true}))
        if(entry.isFile() && /\.(pdf|md|markdown)$/i.test(entry.name)) files.push(entry.name)
    }catch{warnings.push('Folder unavailable. Index cleared.')}
    for(const file of files){
      const path=join(root,file),prev=stale.get(file)
      const pdf=/\.pdf$/i.test(file)
      try{
        if(await realpath(path)!==path || (await stat(path)).size>32*1024*1024) throw Error()
        const bytes=await readFile(path)
        const hash=createHash('sha256').update(bytes).digest('hex')
        if(prev?.hash===hash && !(pdf&&reindex)){stale.delete(file);continue}
        const pages=pdf?await this.pdf(bytes):[new TextDecoder('utf8',{fatal:true}).decode(bytes)]
        if(prev?.hash===hash){
          const original=db.prepare('SELECT body FROM pages WHERE document=? ORDER BY page').all(prev.id)
          if(original.length===pages.length && original.every((r,i)=>r.body===pages[i])){
            stale.delete(file)
            continue
          }
        }
        const key=prev?.id??randomUUID()
        this.transaction(()=>{
          if(prev) remove(prev)
          db.prepare('INSERT INTO docs VALUES(?,?,?,?)').run(key,id,file,hash)
          const insert=db.prepare('INSERT INTO '+table+' VALUES(?,?,?,?)')
          pages.forEach((body,i)=>{
            const useful=/[\p{L}\p{N}]/u.test(body)
            db.prepare('INSERT INTO pages VALUES(?,?,?,?)').run(key,i+1,body,Number(pdf&&!useful))
            if(useful) for(const chunk of chunks(body)) insert.run(key,i+1,randomUUID(),chunk)
          })
        })
        stale.delete(file)
      }catch{warnings.push(file+' skipped. Check access, format, 32 MiB limit'+(pdf?' and PDF.js installation.':'.'))}
    }
    this.transaction(()=>stale.forEach(remove))
    for(const row of db.prepare('SELECT file,page FROM pages JOIN docs ON document=id WHERE course=? AND ocr=1').all(id))
      warnings.push(row.file+' page '+row.page+' needs OCR')
  }
}
