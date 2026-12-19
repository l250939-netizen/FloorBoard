import { contextBridge, ipcRenderer } from 'electron'
import { workspaceChannel, versionChannel, type Bridge } from './bridge'
import { validateVersion } from './guard.mts'
const bridge: Bridge = {
  journal:request=>ipcRenderer.invoke('desk:journal',request),
  jokes:request=>ipcRenderer.invoke('desk:jokes',request),
  cancelRun:id=>ipcRenderer.invoke("workspace:cancel",id),
  demo:process.argv.includes('--desk-demo'),
  permissions:path=>ipcRenderer.invoke('desk:permissions',path),
  exportWriting:draft=>ipcRenderer.invoke('desk:export',draft),
  onClose:flush=>{
    const listener=()=>void flush().then(()=>ipcRenderer.send('desk:closed',true),()=>ipcRenderer.send('desk:closed',false))
    ipcRenderer.on('desk:closing',listener)
    return ()=>{ipcRenderer.removeListener('desk:closing',listener)}
  },
  gesture:op=>ipcRenderer.invoke('gesture:local',op),
  voice:request=>ipcRenderer.invoke('voice:local',request),
  codePack:action=>ipcRenderer.invoke('codepack:local',action),
  archive:action=>ipcRenderer.invoke('private:archive',action),
  library:action=>ipcRenderer.invoke('course:index',action),
  resolve:input=>ipcRenderer.invoke('workspace:resolve',input),
  history:()=>ipcRenderer.invoke('workspace:history'),
  run:(id,revision,options)=>ipcRenderer.invoke('workspace:run',id,revision,options),
  edit: request => ipcRenderer.invoke(workspaceChannel, request),
  pick: kind => ipcRenderer.invoke("workspace:pick", kind),
  async version(...args: unknown[]) {
    validateVersion(true, args)
    return ipcRenderer.invoke(versionChannel)
  }
}
contextBridge.exposeInMainWorld('floorboard', bridge)





