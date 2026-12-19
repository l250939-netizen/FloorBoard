export const statuses=['Raw','Draft','Polished','Tested','Retired'] as const
export type Version={text:string,structured:boolean,premise:string,setup:string,beat:string,punchline:string,follow:string,notes:string}
export const blank=(text:string):Version=>({text,structured:false,premise:'',setup:'',beat:'',punchline:'',follow:'',notes:''})
export type Feedback={version:number,date:string,audience:string,reaction:string,notes:string}
export type Joke={id:string,rev:number,original:string,sourceId?:string,status:string,topic:string,tags:string,language:string,collection:string,pin:boolean,favorite:boolean,folder:'Active'|'Archive'|'Trash',versions:Version[],preferred:number,updated:number,feedback:Feedback[]}
export type Slot={id:string,version:number}
export type Library={rows:Joke[],set:Slot[],id?:string}
export function line(v:Version){
  return v.structured?[v.setup,v.beat,v.punchline,v.follow].filter(Boolean).join('\n\n'):v.text
}
export function copy(j:Joke,i:number,writer=false){
  const v=j.versions[i]
  if(!writer)return line(v)
  return [line(v),v.premise&&'Premise\n'+v.premise,v.notes&&'Delivery\n'+v.notes,
    ...j.feedback.filter(f=>f.version===i).map(f=>[f.date,f.audience,f.reaction,f.notes].join(' · '))].filter(Boolean).join('\n\n')
}
export function match(j:Joke,query:string){
  const q=query.toLowerCase().trim()
  if(!q)return 'All'
  for(const [name,value] of Object.entries({Original:j.original,Tags:j.tags,Topic:j.topic,Language:j.language,Collection:j.collection,Status:j.status}))
    if(value.toLowerCase().includes(q))return name
  for(const [i,v] of j.versions.entries())
    for(const [name,value] of Object.entries(v))
      if(typeof value==='string'&&value.toLowerCase().includes(q))return 'V'+(i+1)+' · '+name
  return ''
}
