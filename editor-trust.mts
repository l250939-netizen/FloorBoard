import { DatabaseSync } from 'node:sqlite'
import { realpathSync, statSync } from 'node:fs'
import { checkPath } from './runner.mts'

export function inspectLocal(target:string) {
  const canonical = realpathSync.native(target)
  const stat = statSync(canonical,{bigint:true})
  if (!stat.isFile() && !stat.isDirectory()) return
  const identity = [stat.dev,stat.ino,stat.size,stat.ctimeNs].join('-')
  return {canonical,identity,type:stat.isFile()?'file' as const:'folder' as const}
}

export class EditorTrust {
  private db: DatabaseSync
  constructor(file:string) {
    this.db = new DatabaseSync(file)
    this.db.exec('CREATE TABLE IF NOT EXISTS editors(path TEXT PRIMARY KEY, identity TEXT NOT NULL) STRICT')
  }
  approve(entry:NonNullable<ReturnType<typeof inspectLocal>>) {
    checkPath(entry.canonical,'app')
    if(entry.type!=='file'||inspectLocal(entry.canonical)?.identity!==entry.identity)
      throw Error('Application changed')
    this.db.prepare('INSERT OR REPLACE INTO editors VALUES(?,?)').run(entry.canonical,entry.identity)
  }
  inspect(target:string,kind:string) {
    if(kind==='app') checkPath(target,'app')
    const entry=inspectLocal(target)
    if(kind==='app' && entry) checkPath(entry.canonical,'app')
    if(kind==='app' && (!entry || !this.db.prepare('SELECT 1 FROM editors WHERE path=? AND identity=?')
      .get(entry.canonical,entry.identity))) throw Error('App approval required')
    return entry
  }
  paths(){return this.db.prepare('SELECT path FROM editors ORDER BY path').all().map(r=>String(r.path))}
  revoke(path:string){this.db.prepare('DELETE FROM editors WHERE path=?').run(path)}
  close(){this.db.close()}
}
