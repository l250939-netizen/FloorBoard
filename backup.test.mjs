import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,existsSync,readdirSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {transfer} from './backup.mts'

function setup(t){
  const root=mkdtempSync('./recovery-')
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const src=join(root,'fixture'),out=join(root,'backup'),dest=join(root,'restored')
  mkdirSync(src)
  for(const file of ['private.sqlite','workspaces.sqlite','intent.sqlite','editors.sqlite','courses.sqlite','jokes.sqlite','runs.sqlite']){
    const db=new DatabaseSync(join(src,file))
    db.exec("PRAGMA user_version=2; CREATE TABLE data(id TEXT PRIMARY KEY,photo BLOB); INSERT INTO data VALUES('یاد',x'0001FF')")
    if(file==='courses.sqlite')db.exec("CREATE VIRTUAL TABLE notes USING fts5(body); INSERT INTO notes VALUES('sample')")
    db.close()
  }
  return {root,src,out,dest}
}
test('backup across processes retains SQLite attachments, search and approvals, excludes credentials',async t=>{
  const {src,out,dest}=setup(t)
  for(const args of [['backup',src,out],['restore',out,dest]]){
    const result=spawnSync(process.execPath,['backup.mts',...args],{encoding:'utf8'})
    assert.equal(result.status,0,result.stderr)
  }
  assert.equal(readdirSync(dest).length,6)
  assert.equal(existsSync(join(dest,'intent.sqlite')),false)
  for(const file of readdirSync(dest)){
    const db=new DatabaseSync(join(dest,file),{readOnly:true})
    assert.equal(db.prepare("SELECT hex(photo) AS value FROM data WHERE id='یاد'").get().value,'0001FF')
    if(file==='courses.sqlite')assert.equal(db.prepare("SELECT body FROM notes WHERE notes MATCH 'sample'").get().body,'sample')
    db.close()
  }
  await assert.rejects(transfer('restore',out,dest),/new destination/)
  await assert.rejects(transfer('backup',src,join(src,'nested')),/new destination/)
})
test('reject corrupt, redirected and inconsistent backups without publishing partial files',async t=>{
  const {root,src,out,dest}=setup(t)
  assert.equal(await transfer('backup',src,out),6)
  const file=join(out,'manifest.json'), original=readFileSync(file,'utf8')
  for(const change of [{schema:12},{name:'../private.sqlite'},{name:'intent.sqlite'},{name:'runs.sqlite'}]){
    const manifest=JSON.parse(original)
    Object.assign(manifest.databases.at(-1),change)
    writeFileSync(file,JSON.stringify(manifest))
    await assert.rejects(transfer('restore',out,dest))
    assert.equal(existsSync(dest),false)
  }
  writeFileSync(file,original)
  writeFileSync(join(out,'jokes.sqlite'),'broken')
  await assert.rejects(transfer('restore',out,dest),/checksum/)
  assert.deepEqual(readdirSync(root).sort(),['backup','fixture'])
})
