import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { copyFileSync, unlinkSync } from 'node:fs'
import { WorkspaceStore } from './workspaces.mts'

function database(t) {
  const path = randomUUID() + '.sqlite'
  t.after(() => unlinkSync(path))
  return path
}
const resource = (kind,label,target) => ({kind,label,target,enabled:true})
const math = {name:'Linear Algebra', aliases:['LA','Matrix class'], steps:[
  resource('website','Classroom','https://example.invalid/class'),
  resource('file','Book','C:/Synthetic/book.pdf'),
  {...resource('file','Notes','C:/Synthetic/notes.txt'),enabled:false},
  {kind:'timer',minutes:45}
]}
const campus = {name:'CampusArena',aliases:['CA'],steps:[
  resource('folder','Repo','C:/Synthetic/repo'),
  resource('app','Editor','C:/Synthetic/editor.exe'),
  resource('website','Docs','https://example.invalid/docs')
]}

test('CRUD, ordering, revision and two reopens', t => {
  const path = database(t)
  let db = new WorkspaceStore(path)

  assert.deepEqual(db.list(),[])
  const a = db.create(math)
  const b = db.create(campus)
  for (const [record,input] of [[a,math],[b,campus]]) {
    assert.equal(record.name,input.name)
    assert.deepEqual(record.aliases,input.aliases)
    assert.deepEqual(record.steps.map(({id,resourceId,approvedAt,...fields}) => fields),input.steps)
  }
  for (let i=0;i<2;i++) {
    db.close()
    db = new WorkspaceStore(path)
    assert.deepEqual(db.get(a.id),a)
    assert.deepEqual(db.get(b.id),b)
  }
  const edited = db.update(a.id,{name:"Sam's class",aliases:['Study'],steps:math.steps.toReversed()},1)
  assert.equal(edited.revision,2)
  assert.equal(edited.name,"Sam's class")
  assert.deepEqual(edited.steps.map(s=>s.target),math.steps.map(s=>s.target).reverse())
  assert.throws(()=>db.update(a.id,math,1),/changed/)
  assert.equal(db.delete(b.id),true)
  db.close()
  db = new WorkspaceStore(path)
  assert.deepEqual(db.get(a.id),edited)
  assert.equal(db.get(b.id),undefined)
  db.create(campus)
  db.close()
})

test('invalid drafts, alias collisions and late insert failure preserve records', t => {
  const path = database(t)
  const db = new WorkspaceStore(path)
  const a = db.create(math)
  const b = db.create(campus)
  assert.throws(()=>db.create({...math,aliases:['x',' X ']}),/Alias already used/)
  assert.throws(()=>db.update(a.id,{...math,aliases:['new',' ca ']},1),/Alias already used/)
  assert.throws(()=>db.update(a.id,{...math,name:'  '},1),/name/)
  assert.throws(()=>db.create({...campus,steps:[{kind:'timer',minutes:0}]}),/minutes/)
  const raw = new DatabaseSync(path)
  raw.exec(`CREATE TRIGGER fail_step BEFORE INSERT ON steps WHEN NEW.position=1
    BEGIN SELECT RAISE(ABORT,'synthetic step failure'); END`)
  raw.close()
  assert.throws(()=>db.update(a.id,{...campus,aliases:['new']},1),/synthetic step failure/)
  db.close()
  const reopened = new WorkspaceStore(path)
  assert.equal(reopened.list().length,2)
  assert.deepEqual(reopened.get(a.id),a)
  assert.deepEqual(reopened.get(b.id),b)
  reopened.close()
})

test('failed migration rolls back schema and version, preserves existing data', t => {
  const path = database(t)
  const seed = new DatabaseSync(path)
  seed.exec("CREATE TABLE steps(value TEXT); INSERT INTO steps VALUES('keep')")
  seed.close()
  assert.throws(()=>new WorkspaceStore(path),/steps already exists/)
  const raw = new DatabaseSync(path)
  assert.equal(raw.prepare('PRAGMA user_version').get().user_version,0)
  assert.equal(raw.prepare('SELECT value FROM steps').get().value,'keep')
  assert.deepEqual(raw.prepare('SELECT name FROM sqlite_master').all().map(r=>r.name),['steps'])
  raw.close()
})

test('restore a closed workspace backup after an interrupted schema change', t => {
  const live = database(t)
  const backup = database(t)
  const restored = database(t)
  const db = new WorkspaceStore(live)
  const saved = [db.create(math), db.create(campus)]
  db.close()
  copyFileSync(live, backup)
  const raw = new DatabaseSync(live)
  try {
    raw.exec('BEGIN IMMEDIATE; CREATE TABLE incomplete(id INTEGER); PRAGMA user_version=999')
  } finally {
    raw.close() // leave transaction uncommitted
  }
  for (const file of [live, restored]) {
    if (file === restored) copyFileSync(backup, restored)
    const reopened = new WorkspaceStore(file)
    try {
      for (const row of saved) assert.deepEqual(reopened.get(row.id), row)
    } finally {
      reopened.close()
    }
  }
})
