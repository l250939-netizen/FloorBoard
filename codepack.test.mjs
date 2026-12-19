import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,readFile,symlink,link,rm} from 'node:fs/promises'
import path from 'node:path'
import {preview,CodePack} from './codepack.mts'

async function fixture(t){
  const base=await mkdtemp(path.resolve('fixture-'))
  t.after(()=>rm(base,{recursive:true,force:true}))
  const root=path.join(base,'project')
  await mkdir(root)
  async function put(name,data='EXCLUDED'){
    const file=path.join(root,name)
    await mkdir(path.dirname(file),{recursive:true})
    await writeFile(file,data)
    return file
  }
  return {root,put,base}
}

test('filters sensitive paths, embedded credentials, dependencies, binary data and escapes',async t=>{
  const {root,put,base}=await fixture(t)
  for(const name of ['.env','.env.local','env.ts','Secrets.ts','credentials.py','private.pem','id_rsa','api-key.js','node_modules/mod/main.js','lib/Vendor/util.rb','.git/msg.md','logo.png','build/out.js'])await put(name)
  await put('settings.ts','const apiKey = "EXCLUDED"')
  await put('example.md','-----BEGIN RSA PRIVATE KEY-----')
  await put('bad.js',Buffer.from([255]))
  await put('binary.py','abc\0def')
  await put('src/main.ts','hello\r\nworld')
  const outside=await put('../outside/leak.js')
  await link(outside,path.join(root,'linked.js'))
  const escape=path.join(root,'escape')
  await symlink(path.join(base,'outside'),escape,'junction')
  await assert.rejects(preview(escape))
  const pack=await preview(root)
  assert.deepEqual(pack.files,['src/main.ts'])
  assert.match(pack.markdown,/    hello\n    world/)
  assert.doesNotMatch(pack.markdown,/EXCLUDED/)
})

test('limits UTF-8 bytes per file and total formatted output',async t=>{
  const {root,put}=await fixture(t)
  const data='é'.repeat(32768)
  await put('ok.js',data)
  await put('large.js',data+'x')
  const pack=await preview(root)
  assert.deepEqual(pack.files,['ok.js'])
  assert.equal(pack.bytes,Buffer.byteLength(pack.markdown))
  for(let i=0;i<15;i++)await put(i+'.js',data)
  await assert.rejects(preview(root),/Pack too large/)
})

test('only a current reviewed snapshot saves once, without overwriting',async t=>{
  const {root,put,base}=await fixture(t)
  const service=new CodePack()
  const output=path.join(base,'result.md')
  const run=action=>service.run(action,async save=>save?output:root)
  await assert.rejects(run('save'),/Preview required/)
  await assert.rejects(run((await run('preview')).id),/Preview required/)
  await put('main.js','before')
  const stale=await run('preview')
  await run('discard')
  await assert.rejects(run(stale.id),/Preview required/)
  const pack=await run('preview')
  await put('main.js','after')
  assert.equal(await run(pack.id),'saved')
  await assert.rejects(run(pack.id),/Preview required/)
  await assert.rejects(run((await run('preview')).id),{code:'EEXIST'})
  assert.equal(await readFile(output,'utf8'),pack.markdown)
  const next=await run('preview')
  assert.equal(await service.run(next.id,async()=>undefined),undefined)
  await assert.rejects(run(next.id),/Preview required/)
})
