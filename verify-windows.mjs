import {spawnSync} from 'node:child_process'
import {readFileSync,existsSync,mkdirSync,mkdtempSync} from 'node:fs'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'
const exe=resolve('out/windows/FloorBoard-win32-x64/FloorBoard.exe')
assert.ok(existsSync(exe),'Run npm run build first')
const root=mkdtempSync(resolve('out/Desk verification Ω '))
const userDir=join(root,'Verification')
mkdirSync(userDir)
console.log('Fictional evidence:',userDir)
for(const demo of [false,true]){
 const run=spawnSync(exe,['--user-data-dir='+root,...demo?['--floorboard-demo']:[]],{
   env:{...process.env,FLOORBOARD_SMOKE:'1'},encoding:'utf8',windowsHide:true,timeout:300000
 })
 console.log(run.stdout)
 if(run.stderr)console.error(run.stderr)
 assert.equal(run.status,0,String(run.error||'Failed desktop check'))
 assert.ok(run.stdout.includes(demo?'Desk checks completed':'FloorBoard smoke 390'))
 if(demo){
  for(const name of ['today','timeline','journal','jokes','compare','rehearsal','study','preview','capture','zoom']){
   assert.ok(readFileSync(join(userDir,name+'.png')).length>4000)
  }
  for(const line of run.stdout.matchAll(/overflow (-?\d+)/g))assert.ok(+line[1]<=0,'Page overflow')
 }
}
