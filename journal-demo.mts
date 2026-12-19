import {deflateSync,crc32} from 'node:zlib'
import {blank} from './journal-model.mts'
import type {JournalStore} from './journal-store.mts'

// Small geometric sunset print for the fictional demo. No filesystem or network input.
function sunset(){
 const w=720,h=400,pixels=Buffer.alloc((w*3+1)*h)
 function paint(x:number,y:number,rgb:number){
   if(x<0||x>=w||y<0||y>=h)return
   pixels.writeUIntBE(rgb,y*(w*3+1)+1+x*3,3)
 }
 function block(x:number,y:number,a:number,b:number,color:number){
   for(let i=0;i<a;i++)for(let j=0;j<b;j++)paint(x+i,y+j,color)
 }
 const navy=0x15343d,cream=0xffedbb
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const sky=(195+Math.round(y/7))*65536+(123+Math.round(y/4))*256+117
  paint(x,y,(x-529)**2+(y-119)**2<64**2?cream:sky)
  if(y>194+22*Math.sin(x*.014)+14*Math.cos(x*.029))paint(x,y,0xb16957)
  if(y>224+28*Math.cos(x*.012))paint(x,y,0x75554d)
 }
 for(let n=0;n<23;n++){
   const x=n*34,y=190+(n*73)%60
   block(x,y,35,105,0x3a4c4e)
   for(let i=1;i<5;i++)if((i+n)%3)block(x+6,y+i*14,6,7,0xffcc86)
 }
 block(0,280,w,120,navy)
 for(const x of [80,615]){block(x,56,5,248,navy);block(x-20,70,45,4,navy)}
 for(let x=0;x<w;x++)for(const offset of [0,12])block(x,Math.round(75+offset+16*Math.sin((x-80)*Math.PI/535)),1,2,navy)
 for(let i=0;i<72;i++){
   block(337+i,98+i,6,2,navy)
   block(337-i,98+i,6,2,navy)
 }
 block(180,157,318,138,navy)
 block(186,164,306,118,0xd96c43)
 block(186,173,306,75,cream)
 for(let i=0;i<7;i++){
   block(195+i*42,183,36,55,navy)
   block(198+i*42,186,30,49,i%3?0xffbc62:0x4e7073)
 }
 block(192,263,294,4,cream)
 for(let i=0;i<5;i++)block(0,307+i*22,w,2,0x416565)
 return Buffer.concat([
  Buffer.from('89504e470d0a1a0a','hex'),
  chunk('IHDR',Buffer.concat([uint(w),uint(h),Buffer.from([8,2,0,0,0])])),
  chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))
 ]).toString('base64')
}
function uint(n:number){const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
function chunk(kind:string,bytes:Buffer){
 const content=Buffer.concat([Buffer.from(kind),bytes])
 return Buffer.concat([uint(bytes.length),content,uint(crc32(content))])
}
export async function seedJournalPhoto(journal:JournalStore){
 const title='The last tram'
 const existing=(await journal.run({op:'list'})).cards?.find(c=>c.title===title)
 if(existing?.images)return
 const page=existing?(await journal.run({op:'get',id:existing.id})).entry:{...blank('The cello took the window seat.'),title}
 if(page)await journal.run({op:'save',entry:{...page,photos:[{id:crypto.randomUUID(),caption:'An empty carriage at sunset',data:'data:image/png;base64,'+sunset()}]}})
}

