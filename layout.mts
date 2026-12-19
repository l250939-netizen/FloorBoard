import {spawn} from 'node:child_process'
import {win32} from 'node:path'

export function uniqueEditor<T extends {exitCode:number|null,signalCode:string|null}>(children:Set<T>){
  const [child]=children
  return children.size===1&&child.exitCode===null&&child.signalCode===null?child:undefined
}

export function placement(data:string){
  if(!/^-?\d+(,-?\d+){5}$/.test(data.trim()))return
  const [dpi,scale,l,t,r,b]=data.trim().split(',').map(Number)
  const width=Math.floor((r-l)/2)
  if(dpi!==scale||dpi<96||dpi>480||width<400*dpi/96||b-t<320*dpi/96||
    [l,t,r,b].some(n=>Math.abs(n)>1e7))return
  return [r-width,t,width,b-t]
}

// Keep the original HWND private and recheck the snapshot after approval.
const script=`
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Layout {
 delegate bool Callback(IntPtr w, IntPtr data);
 [DllImport("user32")] static extern bool EnumWindows(Callback cb,IntPtr data);
 [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr w,out uint pid);
 [DllImport("user32")] static extern bool IsWindowVisible(IntPtr w);
 [DllImport("user32")] static extern bool IsIconic(IntPtr w);
 [DllImport("user32")] static extern bool IsZoomed(IntPtr w);
 [DllImport("user32")] static extern IntPtr GetWindow(IntPtr w,int cmd);
 [DllImport("user32")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
 [DllImport("user32")] static extern uint GetDpiForWindow(IntPtr w);
 [DllImport("user32")] static extern IntPtr MonitorFromWindow(IntPtr w,int flags);
 [DllImport("shcore")] static extern int GetDpiForMonitor(IntPtr m,int type,out uint x,out uint y);
 [StructLayout(LayoutKind.Sequential)]
 struct Info { public int size,l,t,r,b,left,top,right,bottom,flags; }
 [DllImport("user32",EntryPoint="GetMonitorInfoW")] static extern bool GetInfo(IntPtr m,ref Info info);
 [DllImport("user32")] static extern bool SetWindowPos(IntPtr w,IntPtr after,int x,int y,int width,int height,uint flags);
 static IntPtr chosen;
 static string Read(uint target) {
   int count=0;
   chosen=IntPtr.Zero;
   if(!EnumWindows(delegate(IntPtr w,IntPtr data){
     uint owner;
     if(GetWindowThreadProcessId(w,out owner)!=0 && owner==target && IsWindowVisible(w)){
       count++; chosen=w;
     }
     return true;
   },IntPtr.Zero) || count!=1 || IsIconic(chosen) || IsZoomed(chosen) || GetWindow(chosen,4)!=IntPtr.Zero) return null;
   IntPtr m=MonitorFromWindow(chosen,0);
   Info i=new Info(); i.size=Marshal.SizeOf(i);
   uint x,y;
   if(!GetInfo(m,ref i) || GetDpiForMonitor(m,0,out x,out y)!=0 || x!=y) return null;
   return String.Join(",",GetDpiForWindow(chosen),x,i.left,i.top,i.right,i.bottom);
 }
 public static bool Run(uint target) {
   if(SetThreadDpiAwarenessContext(new IntPtr(-4))==IntPtr.Zero) return false;
   string before=Read(target);
   if(before==null) return false;
   IntPtr original=chosen;
   Console.WriteLine(before);
   string line=Console.ReadLine();
   if(line==null) return false;
   int[] a=Array.ConvertAll(line.Split(','),Int32.Parse);
   uint owner;
   return Read(target)==before && chosen==original &&
     GetWindowThreadProcessId(original,out owner)!=0 && owner==target &&
     SetWindowPos(original,IntPtr.Zero,a[0],a[1],a[2],a[3],0x14);
 }
}
'@
if (![Layout]::Run([uint][Console]::ReadLine())) { exit 1 }
`

function start(){
  const exe=win32.join(process.env.SystemRoot!,'System32','WindowsPowerShell','v1.0','powershell.exe')
  return spawn(exe,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
    {windowsHide:true,stdio:['pipe','pipe','ignore']})
}

export async function arrange(pid:number,active:()=>boolean,create=start):Promise<boolean>{
  if(!Number.isSafeInteger(pid)||pid<=0||pid>0xffffffff||!active())return false
  const worker=create()
  return new Promise(resolve=>{
    let sent=false,data='',finished=false
    const finish=(ok=false)=>{
      if(finished)return
      finished=true
      clearTimeout(timer)
      if(worker.exitCode===null)worker.kill()
      resolve(ok)
    }
    const timer=setTimeout(()=>finish(),6000)
    worker.once('error',()=>finish())
    worker.stdin.on('error',()=>finish())
    worker.stdout.on('error',()=>finish())
    worker.once('close',code=>finish(sent&&code===0))
    worker.stdout.on('data',chunk=>{
      data+=chunk
      if(sent||data.length>160)return finish()
      if(!data.includes('\n'))return
      const bounds=placement(data)
      if(!bounds||!active())return finish()
      sent=true
      worker.stdin.end(bounds.join(',')+'\n')
    })
    worker.stdin.write(pid+'\n')
  })
}

