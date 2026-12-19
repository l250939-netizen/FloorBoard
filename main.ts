import {checkDesk} from './check-desk.mts'
import {installDesk} from './desk-main.mts'
import {mkdirSync} from 'node:fs'
import {Menu} from 'electron'
import {checkPath} from './runner.mts'
import {EditorTrust} from './editor-trust.mts'
import {arrange,uniqueEditor} from './layout.mts'
import {pathToFileURL} from 'node:url'
import {Library,pdfReader} from './knowledge.mts'
import {CloudIntent} from './cloud.mts'
import {resolveIntent} from './intent.mts'
import {safeStorage} from 'electron'
import {fstatSync,realpathSync,statSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {launcher,History} from './execution.mts'
import {shell} from 'electron'

import { dialog, app, BrowserWindow, ipcMain } from 'electron'
import {CodePack} from './codepack.mts'
import {existsSync} from 'node:fs'
import {whisper} from './whisper.mts'
import {camera,script} from './gesture.mts'
import {Archive} from './archive.mts'
import path from 'node:path'
import { validateVersion } from './guard.mts'
import { WorkspaceStore } from './workspaces.mts'
import { edit } from './workspace-ipc.mts'
import { workspaceChannel, versionChannel } from './bridge'
declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string
declare const MAIN_WINDOW_VITE_NAME: string
const demo=process.argv.includes('--floorboard-demo')
const smoke=process.env.FLOORBOARD_SMOKE==='1'
if(demo||smoke){
  const isolated=path.join(app.getPath('userData'),smoke?'Verification':'FloorBoard Demo')
  mkdirSync(isolated,{recursive:true})
  app.setPath('userData',isolated)
  app.setPath('sessionData',isolated)
}
const lifecycle=process.argv[1]
if (app.isPackaged&&/^--squirrel-(install|updated|uninstall|obsolete)$/.test(lifecycle)){
  const updater=path.resolve(path.dirname(process.execPath),'..','Update.exe')
  if(lifecycle!=='--squirrel-obsolete' && existsSync(updater)){
    const op=lifecycle==='--squirrel-uninstall'?'--removeShortcut':'--createShortcut'
    const child=spawn(updater,[op,path.basename(process.execPath)],{shell:false,windowsHide:true})
    child.once('error',()=>app.quit());child.once('exit',()=>app.quit())
  }else app.quit()
}
else if (!app.requestSingleInstanceLock()) app.quit()
else app.whenReady().then(async () => {

  const setup = process.argv.includes('--configure-intent')
  const win = new BrowserWindow({ width:1280,height:850,minWidth:360,minHeight:520,autoHideMenuBar:true,backgroundColor:'#f6f6ef', show: !smoke && !setup, webPreferences: {
    backgroundThrottling:!smoke,additionalArguments:demo?['--desk-demo']:[],preload: path.join(__dirname,'preload.js'), contextIsolation:true, sandbox:true, nodeIntegration:false
  }})
  if(smoke)win.webContents.on('console-message',(e)=>{if(e.level==='error')console.error('Isolated renderer error',e.message.slice(0,180))})
  win.webContents.setWindowOpenHandler(() => ({action:'deny'}))
  win.webContents.on('will-navigate', e => e.preventDefault())
  ipcMain.handle(versionChannel, (event,...args): string => {
    validateVersion(event.senderFrame === win.webContents.mainFrame, args)
    return app.getVersion()
  })
  const packs=new CodePack()
  const python=path.join(app.isPackaged?process.resourcesPath:app.getAppPath(),'gesture','Scripts','python.exe')
  const gestures=camera(()=>spawn(python,['-I','-u','-c',script],{windowsHide:true}),
    ()=>!win.isDestroyed()&&win.isFocused()&&win.isVisible())
  win.on('blur',gestures.stop)
  win.on('hide',gestures.stop)
  win.on('closed',gestures.stop)
  win.webContents.on('render-process-gone',gestures.stop)
  win.webContents.on('did-start-navigation',gestures.stop)
  ipcMain.handle('gesture:local',(event,op)=>{
    if(smoke||demo||setup||event.senderFrame!==win.webContents.mainFrame||
      !['start','next','stop'].includes(op))return null
    return gestures.send(op)
  })
  const folder=path.join(app.isPackaged?process.resourcesPath:app.getAppPath(),'voice')
  const exe=path.join(folder,'whisper-cli.exe')
  const model=path.join(folder,'ggml-base.en.bin')
  const worker=whisper(exe,model)
  let armedUntil=0
  function stopVoice(){armedUntil=0;worker.cancel()}
  win.on('blur',stopVoice)
  win.on('closed',stopVoice)
  win.webContents.on('render-process-gone',stopVoice)
  win.webContents.on('did-start-navigation',stopVoice)
  win.webContents.session.setPermissionRequestHandler((sender,permission,reply,details)=>{
    reply(permission==='media' && details.isMainFrame && sender===win.webContents &&
      win.isFocused() && Date.now()<armedUntil &&
      'mediaTypes' in details && details.mediaTypes?.length===1 && details.mediaTypes[0]==='audio')
  })
  ipcMain.handle('voice:local',async(event,...args)=>{
    if(event.senderFrame!==win.webContents.mainFrame||args.length!==1||smoke||demo||setup)return ''
    const request=args[0]
    if(request?.op==='cancel'){stopVoice();return ''}
    if(!win.isFocused())return ''
    if(request?.op==='arm'&&existsSync(exe)&&existsSync(model)){
      armedUntil=Date.now()+21000
      return 'ready'
    }
    if(request?.op==='decode'&&Date.now()<armedUntil){
      armedUntil=0
      return worker.decode(request.pcm).catch(()=>'')
    }
    return ''
  })
  ipcMain.handle('codepack:local',async(event,...args)=>{
    if(event.senderFrame!==win.webContents.mainFrame || args.length!==1)throw Error('Invalid request')
    try{
      return await packs.run(args[0],async saving=>{
        if(smoke)return
        if(saving)return (await dialog.showSaveDialog(win,{defaultPath:'CodePack.md',filters:[{name:'Markdown',extensions:['md']}]})).filePath
        return (await dialog.showOpenDialog(win,{title:'Preview project source locally',properties:['openDirectory']})).filePaths[0]
      })
    }catch{throw Error('CodePack failed')}
  })
  const archive=new Archive(smoke?':memory:':path.join(app.getPath('userData'),'private.sqlite'))
  app.once('will-quit',()=>archive.db.close())
  ipcMain.handle('private:archive',async(event,...args)=>{
    if(event.senderFrame!==win.webContents.mainFrame || args.length!==1)throw Error('Invalid request')
    try{
      return await archive.run(args[0],async op=>{
        if(smoke)return
        const filters=[{name:op==='attach'?'Photo':'Journal',extensions:op==='attach'?['png','jpg','jpeg']:['fbjournal']}]
        if(op==='export')return (await dialog.showSaveDialog(win,{filters,defaultPath:'journal.fbjournal'})).filePath
        return (await dialog.showOpenDialog(win,{filters,properties:['openFile']})).filePaths[0]
      })
    }catch{throw Error('Archive action failed')}
  })
  const library=new Library(smoke?':memory:':path.join(app.getPath('userData'),'courses.sqlite'),
    pdfReader(pathToFileURL(path.join(app.isPackaged ? app.getAppPath()+'.unpacked' : app.getAppPath(),
      'node_modules/pdfjs-dist/legacy/build/pdf.mjs')).href))
  app.once('will-quit',()=>library.db.close())
  ipcMain.handle('course:index',async(event,...args)=>{
    if(event.senderFrame!==win.webContents.mainFrame || args.length!==1) throw Error('Invalid request')
    return library.run(args[0],async()=>{
      const result=await dialog.showOpenDialog(win,{title:'Index PDFs and Markdown in this folder',properties:['openDirectory']})
      return result.canceled?undefined:result.filePaths[0]
    })
  })
  const store = new WorkspaceStore(smoke ? ':memory:' : path.join(app.getPath('userData'),'workspaces.sqlite'))
  app.once('will-quit', () => store.close())
  ipcMain.handle(workspaceChannel, (event,...args) =>
    edit(store,event.senderFrame === win.webContents.mainFrame,args))
  const cloud=!demo && !smoke && process.platform==='win32' ? new CloudIntent(path.join(app.getPath('userData'),'intent.sqlite'),{
    vault:safeStorage,transport:fetch,now:()=>new Date(),
    approve:async detail=>(await dialog.showMessageBox(win,{message:'Allow one paid interpretation?',detail,
      buttons:['Cancel','Send once'],defaultId:0,cancelId:0})).response===1
  }) : undefined
  app.once('will-quit',()=>cloud?.close())
  if(setup){
    // Accept only a private pipe. Never put the credential in argv or logs.
    try {
      if(!cloud || !fstatSync(0).isFIFO() && !fstatSync(0).isSocket()) throw Error()
      let input=''
      for await(const chunk of process.stdin.setEncoding('utf8')){
        input+=chunk
        if(input.length>4096) throw Error()
      }
      cloud.configure(JSON.parse(input))
      app.quit()
    } catch {console.error('Intent configuration failed');app.exit(1)}
    return
  }
  ipcMain.handle('workspace:resolve',async(event,...args)=>{
    if(event.senderFrame!==win.webContents.mainFrame || args.length!==1 ||
      typeof args[0]!=='string' || args[0].length>300) throw Error('Invalid command')
    const rows=store.list().map(({id})=>store.get(id)!)
    return resolveIntent(args[0],rows,cloud?.enabled()?cloud:undefined)
  })
  const editors = new EditorTrust(smoke?':memory:':path.join(app.getPath('userData'),'editors.sqlite'))
  app.once('will-quit',()=>editors.close())
  function inspect(target:string,kind:string) {
    return editors.inspect(target,kind)
  }
  const history = new History(smoke ? ':memory:' : path.join(app.getPath('userData'),'runs.sqlite'))
  app.once('will-quit',()=>history.close())
  ipcMain.handle('workspace:history',(event,...args)=>{
    if (event.senderFrame!==win.webContents.mainFrame || args.length) throw Error('Invalid history request')
    return history.list()
  })
  const editorsRunning=new Set<ReturnType<typeof spawn>>()
  if(process.platform==='win32'&&!smoke&&!setup){
    let busy=false
    win.setMenu(Menu.buildFromTemplate([
      {role:'fileMenu'},{role:'editMenu'},{role:'viewMenu'},
      {label:'Layout',submenu:[{label:'Move launched editor to right half',click:async()=>{
        if(busy)return
        busy=true
        const child=uniqueEditor(editorsRunning)
        const active=()=>!win.isDestroyed()&&win.isFocused()&&!!child&&
          uniqueEditor(editorsRunning)===child
        try{
          const moved=child?.pid && await arrange(child.pid,active).catch(()=>false)
          if(!moved&&!win.isDestroyed()&&win.isFocused())
            await dialog.showMessageBox(win,{message:'Layout skipped',detail:'Use one running editor launched by FloorBoard with one visible, restored window. Windows must also confirm its owner and display scaling.'})
        }finally{busy=false}
      }}]}
    ]))
  }
  const run = launcher(id=>store.get(id), inspect, {
    now:Date.now,
    async confirm(detail) {
      if (smoke || demo && !/^Timer · [0-9]+ min$/.test(detail)) return false
      const answer = await dialog.showMessageBox(win,{type:'question',message:'Run these steps in order?',
        detail,buttons:['Cancel','Run'],defaultId:0,cancelId:0})
      return answer.response===1
    },
    openPath:path=>shell.openPath(path),
    openExternal:url=>shell.openExternal(url),
    spawn:(path,args,options)=>new Promise<void>((resolve,reject)=>{
      const child = spawn(path,args,{...options,stdio:'ignore'})
      child.once('error',reject)
      child.once('spawn',()=>{
        if (/^(code|editor)\.exe$/i.test(path.split(/[\\/]/).pop()??'')) editorsRunning.add(child)
        child.once('exit',()=>editorsRunning.delete(child))
        child.unref()
        resolve()
      })
    })
  },history)
  ipcMain.handle('workspace:cancel',(event,...args)=>{
    if(event.senderFrame!==win.webContents.mainFrame||args.length!==1||typeof args[0]!=='string')throw Error('Invalid request')
    run.cancel(args[0])
  })
  ipcMain.handle('workspace:run',(event,...args)=>run(args.length===3 && event.senderFrame===win.webContents.mainFrame,args))
  ipcMain.handle('workspace:pick', async (event,...args) => {
    if (event.senderFrame !== win.webContents.mainFrame || args.length !== 1 ||
        !['file','folder','app'].includes(args[0])) throw Error('Invalid picker request')
    const result = await dialog.showOpenDialog(win, {
      properties:[args[0] === 'folder' ? 'openDirectory' : 'openFile'],
      filters:args[0] === 'app' ? [{name:'Application',extensions:['exe']}] : undefined
    })
    if (result.canceled) return
    if (args[0]==='app') {
      checkPath(result.filePaths[0],'app')
      const entry = inspect(result.filePaths[0],'picker')
      if (!entry || entry.type!=='file') throw Error('Invalid editor')
      checkPath(entry.canonical,'app')
      const approval=await dialog.showMessageBox(win,{type:'question',
        message:'Remember this application?',detail:entry.canonical+'\n\nApprove only apps you trust. FloorBoard will ask again if the executable changes. You will still review each run.',
        buttons:['Cancel','Approve app'],defaultId:0,cancelId:0})
      if(approval.response!==1 || event.senderFrame!==win.webContents.mainFrame) return
      editors.approve(entry)
      return entry.canonical
    }
    return result.filePaths[0]
  })
  await installDesk(win,archive,store,library,editors,smoke,demo)
  const loadHome = () => MAIN_WINDOW_VITE_DEV_SERVER_URL
    ? win.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL)
    : win.loadFile(path.join(__dirname,'../renderer',MAIN_WINDOW_VITE_NAME,'index.html'))
  if(smoke && demo){
    await loadHome()
    await checkDesk(win,app.getPath('userData'))
    app.exit(0)
  } else if (smoke) {
    if(process.env.FLOORBOARD_LAYOUT_TEST==='1'){
      for(const name of ['Project Setup','Studying']) store.create({name,aliases:name==='Studying'?[]:['vibecode'],
        steps:['ChatGPT','YouTube',name==='Studying'?'Course notes':'Visual Studio Code'].map((label,i)=>({
          label,kind:i<2?'website':name==='Studying'?'file':'app',target:i<2?'https://example.invalid/':'C:/Fixtures/sample',enabled:true
        }))})
    }
    for (const width of [1280, 390]) {
      win.setContentSize(width, 720)
      await loadHome()
      if(process.env.FLOORBOARD_LAYOUT_TEST==='1'){
        await win.webContents.executeJavaScript('new Promise(r=>setTimeout(r,450))')
        const frame=await win.webContents.capturePage()
        await import('node:fs/promises').then(fs=>fs.writeFile(path.join(app.getPath('userData'),'layout-'+width+'.png'),frame.toPNG()))
      }
      await win.webContents.executeJavaScript("document.querySelector('[data-route=Workflows]').click(); new Promise(r=>setTimeout(r,250))")
      const version = await win.webContents.executeJavaScript(`(async () => {
        if ('require' in window || 'process' in window || 'ipcRenderer' in window)
          throw Error('Node or IPC exposed')
        if (await window.floorboard.version({}).then(() => true, () => false))
          throw Error('Malformed payload accepted')
        const status = document.querySelector('header [role=status]')
        document.querySelector('#version').click()
        for (let i = 0; i < 100 && !status.textContent; i++)
          await new Promise(resolve => setTimeout(resolve, 20))
        if (document.documentElement.scrollWidth > innerWidth || innerWidth !== ${width})
          throw Error('Unexpected layout width ' + innerWidth)
        const create = [...document.querySelectorAll('button')].find(b=>b.textContent==='Create workspace')
        if (!create) throw Error('Workspace home missing')
        create.click()
        await new Promise(resolve => setTimeout(resolve, 100))
        if (document.querySelector('fieldset h1')?.textContent !== 'Workspace editor') throw Error('Editor unavailable')
        return status.textContent
      })()`)
      console.log('FloorBoard smoke', width, version)
      if (version !== app.getVersion()) throw Error('Wrong version')
    }
    app.exit(0)
  } else await loadHome()
}).catch(error => {
  console.error(error)
  app.exit(1)
})
app.on('window-all-closed', () => app.quit())











