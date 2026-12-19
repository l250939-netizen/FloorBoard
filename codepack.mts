import {lstat,open,opendir,realpath,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {randomUUID} from 'node:crypto'

const fileLimit=64*1024
const packLimit=1024*1024
const excluded=/^(node_modules|vendor|deps|dependencies|third_party|venv|env|dist|build|target|coverage|out|bower_components|site-packages|packages-lock|__pycache__)$|(?:^|[._-])env(?:[._-]|$)|secret|credential|password|passwd|token|private|key|auth|cookie|id_rsa|id_ed25519|^codepack.*\.md$/i
const source=/\.(?:[cm]?[jt]sx?|py|rs|go|java|cpp|c|h|cs|css|html|md|rb|swift|kt|sql)$/i
const sensitive=/-----BEGIN [A-Z0-9 -]{0,40}PRIVATE KEY|(?:password|passwd|secret|token|api[_-]?key|authorization)["']?\s*[:=]|\b(?:AKIA[A-Z0-9]{16}|gh[pousr]_|sk-|Bearer\s+)|:\/\/[^/\s]+:[^/\s]+@/i

export async function preview(folder:string){
  if(!(await lstat(folder)).isDirectory() || excluded.test(path.basename(folder)))throw Error('Invalid project')
  const root=await realpath(folder)
  let markdown='# CodePack\n', bytes=Buffer.byteLength(markdown), visited=0, skipped=0
  const files:string[]=[]
  async function walk(dir:string,depth:number){
    for await(const entry of await opendir(dir)){
      if(++visited>5000)throw Error('Project too large')
      const name=entry.name
      if(!/^[a-z0-9][a-z0-9._ -]*$/i.test(name)||excluded.test(name)){skipped++;continue}
      const file=path.join(dir,name)
      const stat=await lstat(file,{bigint:true})
      if(stat.isSymbolicLink() || await realpath(file)!==file){skipped++;continue}
      if(stat.isDirectory() && depth<12){await walk(file,depth+1);continue}
      if(!stat.isFile() || stat.nlink!==1n || !source.test(name) || stat.size>fileLimit){skipped++;continue}
      const handle=await open(file,'r')
      let content:string
      try{
        const actual=await handle.stat({bigint:true})
        if(actual.ino!==stat.ino || actual.dev!==stat.dev || actual.nlink!==1n || await realpath(file)!==file)
          throw Error('Source changed')
        const buffer=Buffer.alloc(fileLimit+1)
        let size=0
        while(size<buffer.length){
          const {bytesRead}=await handle.read(buffer,size,buffer.length-size,null)
          if(!bytesRead)break
          size+=bytesRead
        }
        if(size>fileLimit){skipped++;continue}
        try{content=new TextDecoder('utf8',{fatal:true}).decode(buffer.subarray(0,size))}
        catch{skipped++;continue}
      }finally{await handle.close()}
      if(/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(content.replaceAll('\r\n','\n')) || sensitive.test(content)){
        skipped++;continue
      }
      const relative=path.relative(root,file).split(path.sep).join('/')
      const section='\n## '+relative+'\n\n'+content.replace(/\r\n/g,'\n').replace(/^/gm,'    ')+'\n'
      bytes+=Buffer.byteLength(section)
      if(bytes>packLimit)throw Error('Pack too large')
      markdown+=section
      files.push(relative)
    }
  }
  await walk(root,0)
  return {id:randomUUID(),markdown,files,bytes,skipped}
}

export type Pack=Awaited<ReturnType<typeof preview>>
export class CodePack {
  private pending?:Pack
  private busy=false
  async run(action:unknown,pick:(saving:boolean)=>Promise<string|undefined>){
    if(this.busy)throw Error('Busy')
    this.busy=true
    try{
      const pack=this.pending
      this.pending=undefined
      if(action==='preview'){
        const folder=await pick(false)
        if(folder)return this.pending=await preview(folder)
        return
      }
      if(action==='discard')return
      if(!pack?.files.length || action!==pack.id)throw Error('Preview required')
      const destination=await pick(true)
      if(!destination)return
      if(!/\.md$/i.test(destination)||path.basename(destination).includes(':'))throw Error('Expected Markdown')
      await writeFile(destination,pack.markdown,{flag:'wx',mode:0o600})
      return 'saved' as const
    }finally{this.busy=false}
  }
}

