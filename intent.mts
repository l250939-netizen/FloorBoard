import {z} from 'zod'

type Candidate = {id:string,name:string,aliases:string[]}
type Label = {id:string,label:string}
export interface IntentProvider {
  interpret(request:string, catalog:Label[]):Promise<unknown>
}
const normalize = (s:string)=>s.trim().replace(/\s+/gu,' ').toLowerCase()
export const fakeProvider:IntentProvider = {
  async interpret(request,catalog) {
    if (normalize(request)==='get everything ready for my algebra revision') {
      const matches=catalog.filter(c=>normalize(c.label)==='linear algebra')
      if(matches.length===1) return {intent:'start_workspace',workspaceId:matches[0].id}
      if(matches.length>1) return {intent:'ask_user',question:'Which algebra workspace?'}
    }
    return {intent:'unsupported'}
  }
}
const response=z.discriminatedUnion('intent',[
  z.strictObject({intent:z.literal('start_workspace'),workspaceId:z.string().min(1).max(128)}),
  z.strictObject({intent:z.literal('ask_user'),question:z.string().trim().min(1).max(160)}),
  z.strictObject({intent:z.literal('unsupported')})
])
export type Resolution={message:string,ids:string[]}
const choices=(rows:Candidate[],message='Which workspace?'):Resolution=>({message,ids:rows.map(r=>r.id)})
// Only suggest a spelling repair for long names with one small edit.
function near(a:string,b:string) {
  if(Math.min(a.length,b.length)<5 || Math.abs(a.length-b.length)>1)return false
  if(a.length>b.length)return near(b,a)
  let i=0
  while(i<a.length&&a[i]===b[i])i++
  return a.slice(i+(a.length===b.length?1:0))===b.slice(i+1)
}
export async function resolveIntent(input:unknown,rows:Candidate[],provider=fakeProvider):Promise<Resolution>{
  if(typeof input!=='string'||input.length>300||!normalize(input))
    return choices([],'Enter a command of up to 300 characters.')
  if(!rows.length) return choices([],'Save a workspace first.')
  const command=normalize(input)
  if(/\b(?:no|not|never|avoid|stop|cancel|don't|don’t|dont|mat|nahi|nahin|without|except|neither|skip)\b/u.test(command))
    return choices([],'No action requested.')
  const target=command.replace(/^please /,'').replace(/^(start|open|launch|begin|run) (my )?/,'')
    .replace(/ (please|kholo|shuru karo)$/,'')
  const names=(r:Candidate)=>[r.name,...r.aliases].map(normalize)
  const exact=rows.filter(r=>names(r).some(n=>n===command||n===target))
  if(exact.length) return choices(exact,exact.length===1?'Workspace found':'Which workspace?')
  const unsafe=/[;&|\n\r]|\b(?:and|then|or|delete|erase|ignore|aur)\b/iu.test(input)
  if(/^(my )?(class|course|workspace|project)$/.test(target)) return choices(rows)
  const partial=rows.filter(r=>names(r).some(n=>n.startsWith(target+' ')))
  if(partial.length) return choices(partial)
  if(!unsafe && /^[\p{L}\p{N} ]+$/u.test(target)){
    const nearMatches=rows.filter(r=>names(r).some(n=>near(target,n)))
    if(nearMatches.length)return choices(nearMatches,'Possible spelling match. Review before running.')
  }
  try {
    const result=response.parse(await provider.interpret(input,rows.map(r=>({id:r.id,label:r.name.slice(0,80)}))))
    if(unsafe)return choices([],'Unsupported command. Ask for one workspace at a time.')
    if(result.intent==='ask_user') return choices(rows,result.question)
    if(result.intent==='start_workspace'){
      const match=rows.find(r=>r.id===result.workspaceId)
      if(match) return choices([match],'Suggested workspace')
      return choices([],'Unknown workspace. Choose manually below.')
    }
    return choices([],'Unsupported command. Try a saved name or alias.')
  } catch {
    return choices([],'Interpretation unavailable. Choose a workspace below.')
  }
}
