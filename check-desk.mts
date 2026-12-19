import type {BrowserWindow} from 'electron'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
const delay=(ms:number)=>new Promise(r=>setTimeout(r,ms))
export async function checkDesk(win:BrowserWindow,root:string){
 const js=(s:string)=>win.webContents.executeJavaScript(s)
 const wait=async(selector:string)=>{
   for(let i=0;i<120;i++){
     if(await js('!!document.querySelector('+JSON.stringify(selector)+')'))return
     await delay(100)
   }
   throw Error('Missing element '+selector)
 }
 const click=async(selector:string)=>{
   await wait(selector)
   await js('document.querySelector('+JSON.stringify(selector)+').click()')
   await delay(300)
 }
 const route=async(name:string)=>{await click('[data-route='+name+']');await wait('[data-page='+name+']')}
 const button=async(label:string)=>{
   if(!await js("(()=>{const b=[...document.querySelectorAll('.desk-page button')].find(b=>b.textContent.trim().startsWith("+JSON.stringify(label)+"));b?.click();return !!b})()")) throw Error('Missing button '+label)
   await delay(300)
 }
 const shot=async(name:string)=>{
   await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))')
   win.webContents.invalidate()
   await delay(450)
   console.log('View',name,'overflow',await js('document.documentElement.scrollWidth-innerWidth'))
   const image=await win.webContents.capturePage()
   await writeFile(join(root,name+'.png'),image.resize({width:Math.min(1280,image.getSize().width)}).toPNG())
 }
 const type=async(sel:string,text:string)=>{
   const start=performance.now()
   await js(`(()=>{const el=document.querySelector(${JSON.stringify(sel)}); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,${JSON.stringify(text)});el.dispatchEvent(new Event('input',{bubbles:true}))})()`)
   console.log('Input dispatch ms',Math.round(performance.now()-start))
 }
 await wait('.today')
 console.log('Startup ms to Today',Math.round(process.uptime()*1000))
 if(!await js("window.floorboard.demo"))throw Error('Demo isolation missing')
 win.setContentSize(1280,720)
 await shot('today')
 await js("document.documentElement.dataset.theme='light'")
 await route('Journal')
 await wait('[data-journal-entry]')
 await shot('timeline')
 await click('[data-journal-entry]')
 await wait('[data-journal-body]')
 await shot('journal')
 await button('Focus')
 await shot('writing')
 await js("document.documentElement.dataset.theme='dark'")
 await route('Jokes')
 await click('[data-joke-open]')
 await wait('[data-compare]')
 await shot('jokes')
 await click('[data-compare]')
 await shot('compare')
 await click('[data-rehearse]')
 await wait('.jk-stage')
 await shot('rehearsal')
 await js("document.querySelector('.jk-stage').dispatchEvent(new KeyboardEvent('keydown',{key:' ',code:'Space',bubbles:true}))")
 await delay(200)
 if(!await js("document.querySelector('.jk-end').textContent.includes('updates')"))throw Error('Reveal failed')
 await shot('reveal')
 await js("document.querySelector('.jk-stage').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
 await delay(150)
 await route('Study')
 const selector='input[aria-label="Course question or keywords"]'
 await wait(selector)
 await type(selector,'kernel')
 await button('Search')
 await wait('article mark,article blockquote')
 await js("window.scrollTo(0,document.documentElement.scrollHeight)")
 await shot('study')
 await button('View Lecture.pdf')
 await wait('article section')
 await js("window.scrollTo(0,document.documentElement.scrollHeight)")
 await shot('source')
 await route('Workflows')
 await shot('workflows')
 await button('Edit and preview')
 await button('Preview')
 await shot('preview')
 await button('Cancel')
 await route('Today')
 await js("window.dispatchEvent(new KeyboardEvent('keydown',{ctrlKey:true,key:'n'}))")
 await wait('.capture textarea')
 await type('.capture textarea','Night reading\nبارش اور کتابیں')
 await shot('capture')
 await js("window.dispatchEvent(new KeyboardEvent('keydown',{ctrlKey:true,key:'Enter'}))")
 await click('.receipt button')
 await wait('[data-journal-body]')
 if(!await js("document.querySelector('[data-journal-body]').value.includes('Night reading')"))throw Error('Capture mismatch')
 const linked=await js(`(async()=>{
   const b=window.floorboard
   const [entry]=(await b.journal({op:'list',query:'Night reading'})).cards
   const joke=await b.jokes({op:'create',text:'My train misses me.',sourceId:entry.id})
   const material=(await b.jokes({op:'list'})).rows.find(j=>j.id===joke.id)
   const copy=await b.journal({op:'export',ids:[entry.id],format:'txt',meta:false,preview:true})
   return material.sourceId===entry.id && copy.preview.includes('Night reading') && copy.preview.includes('کتابیں')
 })()`)
 if(!linked)throw Error('Link or export preview failed')
 await route('Settings')
 for(const key of ['journal','jokes']){
   if(!await js("window.floorboard."+key+"({op:'bad'}).then(()=>false,()=>true)"))throw Error('Invalid IPC accepted')
 }
 await shot('settings')
 await js("document.documentElement.dataset.theme='light'")
 for(const [width,height] of [[1366,768],[1920,1080],[390,720],[360,520]]){
   win.setContentSize(width,height)
   await route('Journal')
   await shot('journal-'+width)
   await route('Jokes')
   await shot('jokes-'+width)
 }
 win.setContentSize(1280,720)
 win.webContents.setZoomFactor(2)
 await route('Today')
 await shot('zoom')
 win.webContents.setZoomFactor(1)
 console.log('Desk checks completed')
}
