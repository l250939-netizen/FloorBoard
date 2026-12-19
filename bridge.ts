import type { WorkspaceDraft } from './workspaces.mts'
export type Saved = WorkspaceDraft & {id:string, revision:number}
export type Request = {op:'list'} | {op:'remove',id:string} |
  {op:'save',draft:WorkspaceDraft, previous?:{id:string,revision:number}}
export const workspaceChannel = 'workspace:edit'
export const versionChannel = 'app:version'
export interface Bridge {
  journal?:import('./journal-store.mts').JournalSend
  jokes?:import('./jokes.mts').JokesSend
  exportWriting?:(draft:{title:string,text:string,format:'txt'|'md'|'pdf'})=>Promise<boolean>
  cancelRun?:(id:string)=>Promise<void>
  demo?:boolean
  permissions?:(revoke?:string)=>Promise<string[]>
  onClose?:(flush:()=>Promise<void>)=>()=>void
  gesture?:import('./gesture.mts').GestureSend
  voice?:import('./voice.mts').VoiceSend
  codePack?(action:string):Promise<import('./codepack.mts').Pack|'saved'|undefined>
  archive?(action:import('./archive.mts').ArchiveAction):Promise<import('./archive.mts').Report>
  library?(action:import('./knowledge.mts').Action):Promise<import('./knowledge.mts').Report>
  resolve?(input:string):Promise<import('./intent.mts').Resolution>
  history():Promise<import('./execution.mts').Run[]>
  run(id:string,revision:number,options:import('./execution.mts').Options):Promise<import('./execution.mts').Outcome[]>
  version():Promise<string>
  edit(request:Request):Promise<Saved[]>
  pick(kind:'file'|'folder'|'app'):Promise<string|undefined>
}




