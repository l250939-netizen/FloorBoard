import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {unlinkSync} from 'node:fs'
import {samples, problem} from './editor.mts'
import {WorkspaceStore} from './workspaces.mts'
import {History, launcher} from './execution.mts'

for (const preset of samples) {
  for (let trial=1; trial<=6; trial++) {
    const offline = trial===6
    test(preset.name+' / '+(offline?'browser unavailable':'clean trial '+trial), async t=>{
      const path = './fixture-'+randomUUID()+'.sqlite'
      let db = new WorkspaceStore(path)
      const history = new History(':memory:')
      t.after(()=>{history.close(); db.close(); unlinkSync(path)})
      const calls = []
      let preview
      const run = launcher(id=>db.get(id), target=>({
        canonical:target, identity:'mock', type:target.endsWith('CampusArena')?'folder':'file'
      }), {
        now:()=>1000,
        confirm:async detail=>{preview=detail; return true},
        openExternal:async url=>{calls.push(url); if(offline) throw Error('No browser')},
        openPath:async target=>{calls.push(target); return ''},
        spawn:async (...args)=>{calls.push(args)}
      },history)
      assert.equal(problem(preset),undefined)
      const saved = db.create(preset)
      for(let i=0;i<2;i++){
        db.close()
        db = new WorkspaceStore(path)
        assert.deepEqual(db.get(saved.id),saved)
      }
      assert.deepEqual(calls,[])
      assert.deepEqual(history.list(),[])
      const args = [saved.id,saved.revision,{key:randomUUID()}]
      const pending = run(true,args)
      assert.equal(run(true,args),pending)
      const results = await pending
      assert.equal(history.list().length,1)
      const study = preset.name==='Linear Algebra'
      assert.deepEqual(calls,study ? [
        'https://classroom.example.invalid/','C:/Samples/Algebra.pdf','C:/Samples/Notes.md'
      ] : [
        'C:/Samples/CampusArena',['C:/Samples/Editor.exe',[],{shell:false}],'https://docs.example.invalid/'
      ])
      const web = offline?'failed':'handoff'
      assert.deepEqual(results.map(r=>r.status),study ?
        [web,'handoff','handoff','timer'] : ['handoff','handoff',web])
      if(study) assert.equal(results[3].end,1000+45*60000)
      const lines = preview.split('\n')
      assert.equal(lines.length,preset.steps.length)
      preset.steps.forEach((step,i)=>assert.ok(lines[i].includes(step.target ?? '45 min')))
    })
  }
}
