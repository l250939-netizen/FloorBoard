export type VoiceRequest = {op:'arm'|'cancel'} | {op:'decode',pcm:Int16Array}
export type VoiceSend = (request:VoiceRequest)=>Promise<string>

export function microphone(stream:MediaStream, lost:()=>void) {
  const context=new AudioContext({sampleRate:16000})
  try {
    const source=context.createMediaStreamSource(stream)
    const node=context.createScriptProcessor(2048,1,1)
    const samples=new Int16Array(160000)
    let size=0
    node.onaudioprocess=e=>{
      for(const value of e.inputBuffer.getChannelData(0)){
        if(size===samples.length)break
        samples[size++]=Math.round(Math.max(-1,Math.min(1,value))*32767)
      }
    }
    source.connect(node)
    node.connect(context.destination)
    stream.getTracks().forEach(track=>track.onended=lost)
    return ()=>{
      node.onaudioprocess=null
      source.disconnect()
      node.disconnect()
      void context.close()
      return samples.subarray(0,size)
    }
  }catch(error){void context.close();throw error}
}

export function speech(send:VoiceSend, status:(message:string)=>void, edit:(text:string)=>void,
  acquire=()=>navigator.mediaDevices.getUserMedia({audio:true,video:false}), record=microphone){
  let phase:'idle'|'waiting'|'recording'|'working'='idle'
  let generation=0
  let finish:(()=>Int16Array)|undefined
  let timer:ReturnType<typeof setTimeout>
  function cancel(message='Voice cancelled'){
    if(phase==='idle')return
    generation++
    clearTimeout(timer)
    finish?.()
    finish=undefined
    phase='idle'
    void send({op:'cancel'}).catch(()=>{})
    status(message)
  }
  async function release(){
    if(phase==='waiting')return cancel()
    if(phase!=='recording'||!finish)return
    clearTimeout(timer)
    const pcm=finish()
    finish=undefined
    phase='working'
    const token=generation
    status('Transcribing locally…')
    try{
      if(!pcm.length)throw Error()
      const text=await send({op:'decode',pcm})
      if(token!==generation)return
      if(!text.trim()||text.length>300)throw Error()
      phase='idle'
      edit(text)
      status('Edit the command above, then choose Find.')
    }catch{if(token===generation)cancel('No transcript. Try again or type.')}
  }
  async function start(){
    if(phase!=='idle')return
    const token=++generation
    phase='waiting'
    status('Requesting microphone…')
    timer=setTimeout(()=>cancel('Microphone timed out.'),10000)
    try{
      if(await send({op:'arm'})!=='ready'){
        if(token===generation)cancel('Local whisper.cpp unavailable. Type instead.')
        return
      }
      if(token!==generation)return
      const stream=await acquire()
      const stop=()=>stream.getTracks().forEach(track=>track.stop())
      if(token!==generation)return stop()
      try{
        const read=record(stream,()=>{if(token===generation)cancel('Microphone disconnected.')})
        finish=()=>{stop();return read()}
      }catch(error){stop();throw error}
      phase='recording'
      status('● Recording · release to transcribe')
      clearTimeout(timer)
      timer=setTimeout(release,10000)
    }catch{if(token===generation)cancel('Microphone denied or unavailable. Type instead.')}
  }
  return {start,release,cancel}
}
