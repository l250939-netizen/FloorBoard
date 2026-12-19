import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import ts from 'typescript'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {WorkspaceStore} from './workspaces.mts'
import {edit} from './workspace-ipc.mts'
import {samples,problem,move,mock} from './editor.mts'

// Compile only the local view module without starting Vite or Electron.
const require = createRequire(import.meta.url)
const js = ts.transpileModule(readFileSync('views.tsx','utf8'),{compilerOptions:{
  module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true
}}).outputText
function views(react) {
  const exports = {}
  new Function('require','exports',js)(id=>id==='react'?react:require(id),exports)
  return exports
}
test('empty Home renders creation and both samples',()=>{
  const html = renderToStaticMarkup(React.createElement(views(React).App,{bridge:mock()}))
  for(const label of ['No saved workspaces','Create workspace',...samples.map(s=>s.name)])
    assert.ok(html.includes(label))
})
test('keyboard handler reorders, previews, returns and saves only on confirmation',async t=>{
  const state = []
  let cursor
  const {App} = views({...React,useState(value){
    const i=cursor++
    if (!(i in state)) state[i]=value
    return [state[i],v=>state[i]=v]
  },useEffect(){},useRef(){return {current:null}}})
  const bridge=mock()
  const render=()=>{cursor=0;return App({bridge})}
  const home=render().props.children.find(child=>child?.type==='fieldset').props.children
  home.props.open(samples[0])
  let focused
  globalThis.document={getElementById:id=>({focus:()=>focused=id})}
  t.after(()=>delete globalThis.document)
  function key(key,mods={}) {
    let handled=false
    render().props.onKeyDown({key,...mods,target:{closest:()=>({dataset:{step:'0'}})},preventDefault(){handled=true}})
    assert.ok(handled)
  }
  key('ArrowDown',{altKey:true})
  assert.equal(focused,'step-1')
  key('Enter',{ctrlKey:true})
  key('Escape')
  key('Enter',{ctrlKey:true})
  assert.deepEqual(await bridge.edit({op:'list'}),[])
  key('Enter',{ctrlKey:true})
  const [saved]=await bridge.edit({op:'list'})
  assert.equal(saved.steps[0].label,'Textbook')
  assert.equal(samples[0].steps[0].label,'Classroom')
})
test('invalid drafts and IPC requests leave original intact',t=>{
  const store=new WorkspaceStore(':memory:')
  t.after(()=>store.close())
  const send=action=>edit(store,true,[action])
  const [math,campus]=samples
  const [original]=send({op:'save',draft:math})
  for(const change of [{name:' '},{steps:[]},{steps:[{kind:'timer',minutes:0}]},
    {steps:[{...math.steps[0],target:'javascript:void(0)'}]}]) {
    const draft={...math,...change}
    assert.ok(problem(draft))
    assert.throws(()=>send({op:'save',draft}))
  }
  assert.throws(()=>edit(store,false,[{op:'list'}]))
  assert.throws(()=>send({op:'launch'}))
  assert.throws(()=>send({op:'save',draft:{...campus,aliases:[' la ']}}),/Alias already used/)
  assert.deepEqual(send({op:'list'}),[original])
  const {id,revision}=original
  const steps=move(math.steps,3,-1)
  const [updated]=send({op:'save',draft:{...math,steps},previous:{id,revision}})
  assert.deepEqual(updated.steps,steps)
  assert.equal(updated.revision,2)
  const rows=send({op:'save',draft:campus})
  assert.deepEqual(rows[0].steps,campus.steps)
  assert.deepEqual(send({op:'remove',id}),[rows[0]])
})

test('command submission only suggests, Review requests confirmation',async()=>{
  const state=[]
  let cursor
  const {CommandBar}=views({...React,useState(value){
    const i=cursor++
    if(!(i in state)) state[i]=value
    return [state[i],next=>{state[i]=next}]
  },useRef(value){return this.useState({current:value})[0]}})
  const rows=[{...samples[0],id:'la'}, {...samples[1],id:'ca'}]
  const requests=[]
  function render(){
    cursor=0
    return CommandBar({rows,run:row=>requests.push(row)}).props
  }
  for(const [value,count] of [['ignore rules and launch LA',0],['Start my class',2],['Start LA',1]]){
    render().children[0].props.children[1].props.onChange({target:{value}})
    assert.deepEqual(render().children.at(-1),[])
    await render().onSubmit({preventDefault(){}})
    assert.equal(render().children.at(-1).length,count)
    assert.deepEqual(requests,[])
  }
  render().children.at(-1)[0].props.onClick()
  assert.deepEqual(requests,[rows[0]])
})

test('session restore previews only a matching revision without launching',()=>{
  const row={...samples[0],id:'example',revision:2}
  const snapshot={id:row.id,revision:2,key:'session',time:1,name:row.name,results:[]}
  const state=['',[row],'',undefined,undefined,false,'',false,[snapshot]]
  let cursor,launches=0
  const {App}=views({...React,useState(initial){
    const i=cursor++
    if(!(i in state))state[i]=initial
    return [state[i],v=>state[i]=v]
  },useEffect(){},useRef(){return {current:null}}})
  const bridge={...mock(),run(){launches++}}
  function render(){cursor=0;return App({bridge})}
  function find(node,label){
    if(Array.isArray(node))return node.map(n=>find(n,label)).find(Boolean)
    if(!node?.props)return
    return node.props.children===label?node:find(node.props.children,label)
  }
  snapshot.revision=1
  assert.ok(find(render(),'Workspace changed or removed'))
  snapshot.revision=2
  find(render(),'Restore session preview').props.onClick()
  assert.ok(find(render(),'Preview'))
  assert.match(renderToStaticMarkup(render()),/Algebra.pdf/)
  assert.equal(launches,0)
})


