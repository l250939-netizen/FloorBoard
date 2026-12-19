import {z} from 'zod'
export function dayOf(date=new Date()) {
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')
}
export const kind=z.enum(['Note','Memory','Story draft'])
export const image=z.string().max(6700000).regex(/^data:image\/(png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)[A-Za-z0-9+/=]+$/)
const text=z.string().max(1000)
export const writing=z.strictObject({
  id:z.uuid(),revision:z.int().nonnegative(),day:z.iso.date(),kind,
  title:text,body:z.string().max(200000),tags:text,mood:text,place:text,people:text,context:text,
  due:z.string().max(24),favorite:z.boolean(),pinned:z.boolean(),state:z.enum(['active','archived','trash']),
  link:z.uuid().optional(),reference:text,scenes:z.string().max(50000),ending:z.string().max(50000),notes:z.string().max(50000),
  photos:z.array(z.strictObject({id:z.uuid(),caption:text,data:image.optional()})).max(12)
})
export type Writing=z.infer<typeof writing>
export type Card=Pick<Writing,'id'|'revision'|'day'|'kind'|'title'|'tags'|'mood'|'favorite'|'pinned'|'state'|'due'|'link'> & {excerpt:string,images:number,created:number,updated:number}
export function blank(body='',day=dayOf(),id=crypto.randomUUID() as string):Writing{
  return {id,revision:0,day,kind:'Memory',title:'',body,tags:'',mood:'',place:'',people:'',context:'',due:'',favorite:false,pinned:false,state:'active',reference:'',scenes:'',ending:'',notes:'',photos:[]}
}
export function heading(e:Pick<Card,'title'|'excerpt'>){return e.title.trim()||e.excerpt.trim().split('\n')[0].slice(0,54)||'Untitled'}
export function printable(e:Writing,meta:boolean,photos:boolean,markdown=false){
  const fields=meta?[e.tags,e.mood,e.place,e.people,e.context,e.reference,e.due,e.notes].filter(Boolean):[]
  return [(markdown?'# ':'')+(e.title||e.day),e.title&&e.day,e.body,e.scenes,e.ending,...fields,
    ...photos?e.photos.map(p=>'!['+p.caption.replace(/[\[\]\\]/g,'')+']('+p.id+(p.data?.startsWith('data:image/png')?'.png':'.jpg')+')'):[]
  ].filter(Boolean).join('\n\n')
}
