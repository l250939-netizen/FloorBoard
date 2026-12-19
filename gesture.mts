import type {ChildProcessWithoutNullStreams} from 'node:child_process'

export type GestureSend=(op:'start'|'next'|'stop')=>Promise<number|null>
type Point=[number,number]
export function motion(){
  let count=0, origin=0, filtered=0
  return (points:Point[])=>{
    const [wrist,thumb,index,middle]=points
    const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1])
    const scale=distance(wrist,middle)
    if(scale<0.04||distance(thumb,index)>scale*0.3){
      count=filtered=0
      return 0
    }
    if(++count<=3){
      origin=middle[1]
      return 0
    }
    const delta=(middle[1]-origin)/scale
    if(Math.abs(delta)<=0.15)return filtered=0
    const target=Math.sign(delta)*Math.min(24,(Math.abs(delta)-0.15)*40)
    return filtered=(filtered+target)/2
  }
}

// One outstanding frame at a time. EOF or cancellation ends capture.
export function camera(launch:()=>ChildProcessWithoutNullStreams,focused:()=>boolean,timeout=8000){
  let active:ReturnType<typeof session>|undefined
  function session(){
    const child=launch(), step=motion()
    let id=0, buffer='', last=-Infinity
    let pending:((value:number|null)=>void)|undefined
    let watchdog=setTimeout(close,timeout)
    const lifetime=setTimeout(close,300000)
    function close(){
      clearTimeout(lifetime)
      clearTimeout(watchdog)
      if(active?.close===close)active=undefined
      pending?.(null)
      pending=undefined
      child.stdin.end()
      if(!child.killed)child.kill()
    }
    child.once('error',close)
    child.once('exit',close)
    child.stdin.on('error',close)
    child.stdout.on('error',close)
    child.stderr.resume()
    child.stdout.on('data',chunk=>{
      buffer+=chunk
      if(!pending||buffer.length>1024||!focused())return close()
      if(!buffer.includes('\n'))return
      try{
        const r=JSON.parse(buffer)
        buffer=''
        if(r.id!==id||r.op!=='frame'||r.status!=='ok'||!Array.isArray(r.points)||
          r.points.length!==4||!r.points.every((p:unknown)=>Array.isArray(p)&&p.length===2&&
            p.every(n=>Number.isFinite(n)&&n>=0&&n<=1)))return close()
        const now=performance.now()
        const pixels=step(r.points)
        const elapsed=Math.min(1,(now-last)/80)
        last=now
        pending(pixels*elapsed)
        pending=undefined
        clearTimeout(watchdog)
        watchdog=setTimeout(close,1500)
      }catch{close()}
    })
    function next(){
      if(pending){close();return null}
      return new Promise<number|null>(resolve=>{
        pending=resolve
        child.stdin.write(JSON.stringify({id:++id,op:'frame'})+'\n')
      })
    }
    return {close,next}
  }
  const send:GestureSend=async op=>{
    if(op!=='next'||!focused())active?.close()
    if(!focused())return null
    if(op==='start'){
      try{active=session()}catch{return null}
    }
    return active?.next()??null
  }
  return {send,stop:()=>active?.close()}
}

export const script=String.raw`
import json, sys
import cv2
import mediapipe as mp
cv2.setNumThreads(1)
with mp.solutions.hands.Hands(max_num_hands=1, model_complexity=0) as hands:
    cap = cv2.VideoCapture(0)
    try:
        cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
        cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
        tracking = False
        for line in sys.stdin:
            req = json.loads(line)
            ok, frame = cap.read()
            status, points = "denied", []
            if ok:
                found = hands.process(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)).multi_hand_landmarks
                if found:
                    tracking = True
                    marks = found[0].landmark
                    points = [[marks[i].x, marks[i].y] for i in (0,4,8,9)]
                    status = "ok"
                elif not tracking:
                    status = "ok"
                    points = [[0,0]] * 4
                else:
                    status = "lost"
            print(json.dumps(dict(id=req["id"], op="frame", status=status, points=points)), flush=True)
            if status != "ok":
                break
    finally:
        cap.release()
`
