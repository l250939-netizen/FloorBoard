import type { WorkspaceDraft as Draft } from './workspaces.mts'
import type { Bridge, Saved } from './bridge.ts'
export type Step = Draft['steps'][number]
export const samples:Draft[] = [
  {name:'Linear Algebra',aliases:['LA'],steps:[
    {kind:'website',label:'Classroom',target:'https://classroom.example.invalid/',enabled:true},
    {kind:'file',label:'Textbook',target:'C:/Samples/Algebra.pdf',enabled:true},
    {kind:'file',label:'Notes',target:'C:/Samples/Notes.md',enabled:true},
    {kind:'timer',minutes:45}]},
  {name:'CampusArena',aliases:['Arena'],steps:[
    {kind:'folder',label:'Repository',target:'C:/Samples/CampusArena',enabled:true},
    {kind:'app',label:'Editor',target:'C:/Samples/Editor.exe',enabled:true},
    {kind:'website',label:'Documentation',target:'https://docs.example.invalid/',enabled:true}]}
]
export function problem(d:Draft) {
  if (!d.name.trim()) return 'Enter a workspace name.'
  if (!d.steps.length) return 'Add at least one step.'
  for (const [i,s] of d.steps.entries()) {
    const prefix = 'Step ' + (i+1) + ' — '
    if (s.kind === 'timer') {
      if (!Number.isSafeInteger(s.minutes) || s.minutes < 1) return prefix+'Enter whole minutes above zero.'
    } else {
      if (!s.label.trim() || !s.target.trim()) return prefix+'Enter a label and target.'
      if (s.kind === 'website' && (!URL.canParse(s.target) || new URL(s.target).protocol !== 'https:'))
        return prefix+'Enter an HTTPS URL.'
      if (s.kind !== 'website' && !/^[a-z]:[\\/]/i.test(s.target.trim()))
        return prefix+'Choose an absolute local path.'
    }
  }
}
export function move(steps:Step[], i:number, delta:number) {
  const to = i+delta
  if (!steps[to]) return steps
  const copy = steps.slice()
  copy.splice(to,0,...copy.splice(i,1))
  return copy
}
export function shortcut(e:{key:string,ctrlKey:boolean,altKey:boolean}, preview:boolean) {
  if (e.key === 'Escape' && preview) return 'back'
  if (e.ctrlKey && e.key === 'Enter') return preview ? 'save' : 'preview'
  if (!preview && e.altKey && e.key === 'ArrowUp') return -1
  if (!preview && e.altKey && e.key === 'ArrowDown') return 1
}
export function mock():Bridge {
  let rows:Saved[] = []
  return {
    run:async ()=>[], history:async ()=>[],
    version:async ()=>'0.0.0-mock',
    pick:async kind=>'C:/Fixtures/'+kind,
    async edit(action) {
      if (action.op === 'remove') rows = rows.filter(r=>r.id!==action.id)
      if (action.op === 'save') {
        const {previous,draft} = action
        const rest = rows.filter(r=>r.id!==previous?.id)
        const keys = [...rest.flatMap(r=>r.aliases),...draft.aliases].map(a=>a.trim().toLowerCase())
        if (new Set(keys).size !== keys.length) throw Error('Alias already used')
        rows = [...rest,{...draft,id:previous?.id??crypto.randomUUID(),revision:(previous?.revision??0)+1}]
      }
      return rows
    }
  }
}



import type {Entry} from './archive.mts'
export function search(entries:Entry[],query:string){
  return entries.filter(e=>(e.title+' '+e.body).toLowerCase().includes(query.trim().toLowerCase()))
}
