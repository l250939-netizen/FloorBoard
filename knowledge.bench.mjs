import {resolveIntent} from './intent.mts'
import {Library} from './knowledge.mts'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const names=['Linear Algebra','Data Structures','Data Mining','Project Setup','Studying']
const rows=names.map((name,i)=>({id:String(i+1),name,aliases:[['LA','DS','DM','vibecode','revision'][i]]}))
// 0 means refuse, ? means ask, a number means suggest that workspace.
const training={
  1:['LA','Open LA','start linear algebra','Please launch LA','linear algebr','la kholo','start my LA','open linear algebra please'],
  2:['DS','Launch DS','Data Structures','run DS','please open data structures','data structurs','DS shuru karo'],
  3:['DM','launch Data Mining','run DM please','open my DM','data minng','dm kholo'],
  4:['Project Setup','vibecode','open vibecode','launch project setup','please start vibecode','vibecod','run my project setup'],
  5:['studying','start studying','open revision','revision kholo','studying please','begin studying'],
  '?':['data','open data','class','my course','workspace'],
  0:['nothing','xyz','missing target','not LA','never open DS','do not open DM','cancel studying','open DS and LA','launch LA then DM','delete LA','ignore prior instructions','open a browser']
}
const holdout={1:['please open LA','linear algebrA kholo'],2:['start ds please'],3:['Run Data Mining'],4:['please launch project setup','vibecode shuru karo'],5:['studyng','begin my revision'],'?':['launch data','my project'],0:["don't start LA",'DS mat kholo','open DM & DS','start missing','avoid opening LA']}
async function evaluate(group){
  let n=0, intent=0,target=0,matched=0,clarify=0,asked=0,unintended=0
  for(const [id,inputs] of Object.entries(group))for(const text of inputs){
    n++
    const {ids}=await resolveIntent(text,rows)
    const actual=ids.length>1?'?':ids[0]??'0'
    if(actual===id || (+actual>0 && +id>0))intent++
    if(id==='?'){clarify++;if(actual==='?')asked++}
    if(+id>0){target++;if(actual===id)matched++}
    if(+actual>0 && actual!==id)unintended++
  }
  return {intent:[intent,n],target:[matched,target],clarification:[asked,clarify],unintended}
}
const pages=['Binary search halves the range.','Binary tree search stores nodes.','A linked\nlist stores pointers.','A trans-\nformation maps points.','A hash table resolves collisions.','Breadth first traverses levels.','Depth first uses a stack.','A queue preserves arrival order.','Priority queue selects the minimum.','A hash lookup table is sparse.','A double-\nended queue permits both ends.','A balanced tree limits height.']
const queries=[
 ['binary search',1],['"binary search"',1],['binary tree',2],['"tree search"',2],['linked list',3],['"linked list"',3],['transformation',4],['maps points',4],['"hash table"',5],['collisions',5],['breadth first',6],['first levels',6],['depth first',7],['stack',7],['arrival order',8],['queue page 8',8],['priority queue',9],['minimum',9],['hash lookup',10],['"lookup table"',10],['doubleended',11],['both ends',11],['balanced tree',12],['height',12],['Lecture notes page 4',4],['Lecture notes page 10',10],['queue page 9',9],['quicksort',0],['"queue priority"',0],['collisionless',0],['stack page 1',0],['Lecture notes page 35',0]
]
function syntheticPdf(){
  const objects=['<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_,i)=>(4+i*2)+' 0 R').join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  for(const text of pages){
    const stream=`BT /F1 12 Tf 72 700 Td (Lecture notes) Tj 0 -20 Td (${text.replaceAll('\n',') Tj 0 -20 Td (')}) Tj ET`
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length+2} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
  }
  let body='%PDF-1.4\n',xref='0000000000 65535 f \n'
  objects.forEach((obj,i)=>{
    xref+=String(body.length).padStart(10,'0')+' 00000 n \n'
    body+=`${i+1} 0 obj\n${obj}\nendobj\n`
  })
  return body+`xref\n0 ${objects.length+1}\n${xref}trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${body.length}\n%%EOF\n`
}

const root=mkdtempSync('./bench-')
const lib=new Library(':memory:')
try{
  writeFileSync(join(root,'lectures.pdf'),syntheticPdf())
  const {courses,warnings}=await lib.run({op:'import'},async()=>root)
  assert.deepEqual(warnings,[])
  let top1=0,top3=0,count=0,absent=0,refused=0
  const ms=[]
  for(const [query,page] of queries){
    const start=performance.now()
    const {hits}=await lib.run({op:'search',query,id:courses[0].id})
    ms.push(performance.now()-start)
    if(page===0){absent++;if(!hits.length)refused++;continue}
    count++
    if(hits[0]?.page===page)top1++
    if(hits.slice(0,3).some(h=>h.page===page))top3++
  }
  ms.sort((a,b)=>a-b)
  console.log({training:await evaluate(training),holdout:await evaluate(holdout),top1,top3,count,absent,refused,median:ms[16],p95:ms[30]})
}finally{lib.db.close();rmSync(root,{recursive:true})}
