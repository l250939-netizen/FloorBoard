import { DatabaseSync, backup } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'

const files=['workspaces.sqlite','runs.sqlite','courses.sqlite','editors.sqlite','private.sqlite','jokes.sqlite'] as const
const format=z.strictObject({
  format:z.literal(1), created:z.iso.datetime(), databases:z.array(z.strictObject({
    name:z.enum(files),schema:z.int().nonnegative(),sha256:z.string().regex(/^[0-9a-f]{64}$/)
  })).min(1).max(files.length)
})
type Entry=z.infer<typeof format>['databases'][number]
async function exists(path:string){
  try{return await lstat(path)}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e}
}
async function digest(file:string){
  const hash=createHash('sha256')
  for await (const part of createReadStream(file))hash.update(part)
  return hash.digest('hex')
}
async function regular(file:string) {
  const stat=await lstat(file)
  if(!stat.isFile() || stat.isSymbolicLink() || stat.nlink!==1) throw Error('Expected a regular, unlinked file')
}
function validate(db:DatabaseSync){
  db.exec('PRAGMA trusted_schema=OFF')
  if(db.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok' || db.prepare('PRAGMA foreign_key_check').get())
    throw Error('SQLite integrity check failed')
  if(!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table'").get())throw Error('Empty database')
  return Number(db.prepare('PRAGMA user_version').get()!.user_version)
}
async function snapshot(src:string,dest:string,expected?:Entry) {
  await regular(src)
  for(const suffix of ['-journal','-wal','-shm'])if(await exists(src+suffix))
    throw Error('SQLite sidecars present. Close FloorBoard cleanly before copying.')
  if(expected && expected.sha256!==await digest(src)) throw Error('Backup checksum mismatch')
  const db=new DatabaseSync(src,{readOnly:true})
  let schema:number
  try{
    schema=validate(db)
    if(expected && expected.schema!==schema)throw Error('Schema version mismatch')
    await backup(db,dest)
  }finally{db.close()}
  const copy=new DatabaseSync(dest,{readOnly:true})
  try{if(validate(copy)!==schema)throw Error('Copy verification failed')}
  finally{copy.close()}
  return schema
}

// All writers must be closed. SQLite snapshots are consistent per database, not across processes.
export async function transfer(op:'backup'|'restore',source:string,target:string){
  if(!['backup','restore'].includes(op)) throw Error('Invalid operation')
  const src=await realpath(source)
  const parent=await realpath(dirname(resolve(target)))
  const dest=join(parent,basename(resolve(target)))
  const rel=relative(src,dest)
  if(!rel || !(rel.startsWith('..'+sep)||rel==='..'||isAbsolute(rel)) || await exists(dest))
    throw Error('Choose a new destination outside the source directory')
  const stage=await mkdtemp(join(parent,'.floorboard-copy-'))
  try{
    const entries:Entry[]=[]
    if(op==='backup'){
      for(const name of files){
        const db=join(src,name),copy=join(stage,name)
        if(!await exists(db))continue
        const schema=await snapshot(db,copy)
        entries.push({name,schema,sha256:await digest(copy)})
      }
      const manifest=format.parse({format:1,created:new Date().toISOString(),databases:entries})
      await writeFile(join(stage,'manifest.json'),JSON.stringify(manifest,null,2),{flag:'wx'})
    }else{
      const file=join(src,'manifest.json')
      await regular(file)
      if((await lstat(file)).size>16384)throw Error('Invalid manifest size')
      const manifest=format.parse(JSON.parse(await readFile(file,'utf8')))
      for(const entry of manifest.databases){
        if(entries.some(v=>v.name===entry.name))throw Error('Duplicate database')
        await snapshot(join(src,entry.name),join(stage,entry.name),entry)
        entries.push(entry)
      }
    }
    if(await exists(dest))throw Error('Destination appeared during copy')
    await rename(stage,dest)
    return entries.length
  } catch(error) {
    await rm(stage,{recursive:true,force:true})
    throw error
  }
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const [op,source,target,...extra]=process.argv.slice(2)
  if((op!=='backup'&&op!=='restore')||!source||!target||extra.length){
    console.error('Close FloorBoard. Use node backup.mts backup|restore SOURCE NEW_DESTINATION')
    process.exitCode=2
  }else{
    try{console.log(await transfer(op,source,target),'databases verified. Excludes cloud credentials. Keep copies private.')}
    catch(e){
      console.error(e instanceof Error&&/^(Backup checksum|SQLite sidecars|Choose a new|Schema version)/.test(e.message)?e.message:'Copy failed. Check the manifest, file integrity and access.')
      process.exitCode=1
    }
  }
}

