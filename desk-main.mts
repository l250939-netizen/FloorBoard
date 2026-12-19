import {seedJournalPhoto} from './journal-demo.mts'
import {app,BrowserWindow,dialog,ipcMain} from 'electron'
import {mkdir,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {z} from 'zod'
import {JournalStore} from './journal-store.mts'
import {JokesStore} from './jokes.mts'
import type {Archive} from './archive.mts'
import type {WorkspaceStore} from './workspaces.mts'
import type {Library} from './knowledge.mts'
import type {EditorTrust} from './editor-trust.mts'
import {syntheticPdf} from './demo-pdf.mts'

const documentSchema=z.strictObject({title:z.string().max(300),text:z.string().max(2000000),format:z.enum(['md','txt','pdf'])})
async function save(win:BrowserWindow,input:unknown){
  const {text,format}=documentSchema.parse(input)
  const result=await dialog.showSaveDialog(win,{defaultPath:'FloorBoard.'+format,filters:[{name:format.toUpperCase(),extensions:[format]}]})
  if(result.canceled||!result.filePath)return false
  if(path.extname(result.filePath).toLowerCase()!=='.'+format)throw Error('Incorrect extension')
  let bytes:Buffer=Buffer.from(text)
  if(format==='pdf'){
    const printer=new BrowserWindow({show:false,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,javascript:false}})
    try{
      const html='<meta charset=utf-8><style>body{white-space:pre-wrap;overflow-wrap:anywhere;font:14pt/1.6 Georgia}</style><body dir=auto>'+text.replaceAll('&','&amp;').replaceAll('<','&lt;')
      await printer.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html))
      bytes=await printer.webContents.printToPDF({pageSize:'A4'})
    }finally{printer.destroy()}
  }
  await writeFile(result.filePath,bytes,{flag:'wx'})
  return true
}
export async function installDesk(win:BrowserWindow,archive:Archive,store:WorkspaceStore,library:Library,trust:EditorTrust,smoke:boolean,demo:boolean){
  const root=app.getPath('userData')
  const journal=new JournalStore(archive.db)
  const jokes=new JokesStore(smoke?':memory:':path.join(root,'jokes.sqlite'))
  app.once('will-quit',()=>jokes.close())
  const legacy=archive.db.prepare('SELECT id,data FROM journal').all().map(row=>{
    const e=JSON.parse(String(row.data))
    return {id:String(row.id),kind:e.kind,title:e.title??'',body:e.body??'',updated:e.updated??e.created??Date.now()}
  })
  jokes.importLegacy(legacy)
  function handle(name:string,fn:(input:unknown)=>unknown){
    ipcMain.handle('desk:'+name,(e,...args)=>{
      if(e.senderFrame!==win.webContents.mainFrame||args.length!==1)throw Error('Invalid request')
      return fn(args[0])
    })
  }
  handle('journal',input=>journal.run(input,win))
  handle('jokes',input=>jokes.run(input))
  handle('export',input=>save(win,input))
  handle('permissions',input=>{
    if(input!==undefined)trust.revoke(z.string().max(32767).parse(input))
    return trust.paths()
  })
  if(demo && !archive.db.prepare("SELECT 1 FROM preferences WHERE key='demoSeeded'").get()){
    const day=new Date()
    if(!store.list().length)store.create({name:'Reading hour',aliases:['read'],steps:[{kind:'timer',minutes:25}]})
    if(!(await journal.run({op:'list'})).cards?.length){
      for(const [title,body,mood,tags] of [
        ['The last tram','The tram was almost empty. At the next stop a woman got on with a cello and bought two tickets.\n\nI spent the ride wondering what the cello would have played if someone offered it a seat.','Curious','travel, scenes'],
        ['In the library','بارش کی آواز\nThe sound of rain against the skylight made the reading room feel like a train.','Calm','study'],
        ['First open mic','I wrote the last line on a bus ticket. It got a laugh before I even unfolded it.','Bright','stage']]){
        await journal.run({op:'capture',title,body,kind:'Memory',day:day.toLocaleDateString('sv-SE'),mood,tags})
        day.setDate(day.getDate()-1)
      }
    }
    await seedJournalPhoto(journal)
    if(!jokes.run({op:'list'}).rows.length)jokes.seedDemo()
    const folder=path.join(root,'Linear algebra')
    await mkdir(folder,{recursive:true})
    await writeFile(path.join(folder,'Lecture.pdf'),syntheticPdf(),{flag:'wx'}).catch(e=>{if(e.code!=='EEXIST')throw e})
    if(!(await library.run({op:'list'},async()=>undefined)).courses.length)
      await library.run({op:'import'},async()=>folder)
  }
  if(demo)archive.db.exec("INSERT OR IGNORE INTO preferences VALUES ('demoSeeded',1)")
  let closing=false,permit=false
  win.on('close',e=>{
    if(permit||smoke||win.webContents.isCrashed())return
    e.preventDefault()
    if(closing)return
    closing=true
    win.webContents.send('desk:closing')
    setTimeout(()=>{if(closing&&!permit&&!win.isDestroyed()){
      closing=false
      void dialog.showMessageBox(win,{message:'The editor did not respond. Your window remains open. Try saving again.'})
    }},15000)
  })
  ipcMain.on('desk:closed',(event,success)=>{
    if(event.senderFrame!==win.webContents.mainFrame||!closing)return
    closing=false
    if(success===true){permit=true;win.close()}
    else void dialog.showMessageBox(win,{message:'Changes could not be saved. Retry before closing.'})
  })
}

