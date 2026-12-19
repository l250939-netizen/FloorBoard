import {spawn} from 'node:child_process'

export function wav(pcm:Int16Array){
  if(!(pcm instanceof Int16Array)||!pcm.length||pcm.length>160000)throw Error('Invalid clip')
  const bytes=Buffer.alloc(44+pcm.byteLength)
  bytes.write('RIFF')
  bytes.writeUInt32LE(bytes.length-8,4)
  bytes.write('WAVEfmt ',8)
  bytes.writeUInt32LE(16,16)
  bytes.writeUInt16LE(1,20)
  bytes.writeUInt16LE(1,22)
  bytes.writeUInt32LE(16000,24)
  bytes.writeUInt32LE(32000,28)
  bytes.writeUInt16LE(2,32)
  bytes.writeUInt16LE(16,34)
  bytes.write('data',36)
  bytes.writeUInt32LE(pcm.byteLength,40)
  pcm.forEach((value,i)=>bytes.writeInt16LE(value,44+i*2))
  return bytes
}

export function whisper(exe:string,model:string,launch=spawn,limit=20000){
  let abort:(()=>void)|undefined
  return {
    cancel(){abort?.()},
    async decode(pcm:Int16Array){
      if(abort)throw Error('Busy')
      const input=wav(pcm)
      return new Promise<string>((resolve,reject)=>{
        const child=launch(exe,['-m',model,'-ng','-t','2','-nt','-np','-f','-'],{windowsHide:true})
        let output=''
        function finish(ok=false){
          if(abort!==fail)return
          abort=undefined
          clearTimeout(timer)
          const text=output.trim().replace(/\s+/g,' ')
          if(ok&&text&&text.length<=300)resolve(text)
          else {child.kill();reject(Error('Transcription failed'))}
        }
        const fail=()=>finish()
        abort=fail
        const timer=setTimeout(fail,limit)
        child.on('error',fail)
        child.on('close',code=>finish(code===0))
        child.stderr.on('error',fail).resume()
        child.stdout.on('error',fail).setEncoding('utf8').on('data',chunk=>{
          output+=chunk
          if(output.length>4096)fail()
        })
        child.stdin.on('error',fail).end(input)
      })
    }
  }
}
