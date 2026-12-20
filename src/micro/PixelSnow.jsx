// React Bits Pixel Snow, adapted to a matte canvas behind the board.
// Use the snowflake atlas and five depth planes without lights or bloom.
import React,{useEffect,useRef} from 'react'
const flakes = [
    ['@'],
    ['.x.', 'x@x', '.x.'],
    ['..x..', 'x.o.x', '.o@o.', 'x.o.x', '..x..'],
    ['...x...', '.x.o.x.', '..ooo..', 'xoo@oox', '..ooo..', '.x.o.x.', '...x...'],
    [
      '....x....',
      '.x..o..x.',
      '..o.o.o..',
      '...ooo...',
      'xooo@ooox',
      '...ooo...',
      '..o.o.o..',
      '.x..o..x.',
      '....x....'
    ],
    ['x...x', '.o.o.', '..@..', '.o.o.', 'x...x'],
    ['x..x..x', '.o.o.o.', '..ooo..', 'xoo@oox', '..ooo..', '.o.o.o.', 'x..x..x'],
    [
      'x...x...x',
      '.o..o..o.',
      '..o.o.o..',
      '...ooo...',
      'xooo@ooox',
      '...ooo...',
      '..o.o.o..',
      '.o..o..o.',
      'x...x...x'
    ]
  ]
const LEVEL_WEIGHTS = [0.46, 0.27, 0.15, 0.08, 0.04];
const LEVEL_FALL = [16, 24, 34, 48, 66];
const LEVEL_LIGHT = [0.42, 0.58, 0.76, 0.92, 1];
const seeded = seed => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
function sprite(rows) {
  const image=document.createElement('canvas')
  image.width=image.height=rows.length
  const ctx=image.getContext('2d')
  ctx.fillStyle='#fff0e2'
  rows.forEach((row,y)=>[...row].forEach((ch,x)=>{
    if(ch==='.')return
    ctx.globalAlpha=ch==='x'?.68:1
    ctx.fillRect(x,y,1,1)
  }))
  return image
}

export default function PixelSnow({density}){
  const ref=useRef(null),latest=useRef(density),refresh=useRef(null)
  useEffect(()=>{latest.current=density;refresh.current?.()},[density])
  useEffect(()=>{
    const canvas=ref.current,ctx=canvas.getContext('2d')
    if(!ctx)return
    const atlas=flakes.map(sprite)
    const reduce=matchMedia('(prefers-reduced-motion: reduce)')
    const random=seeded(20261219)
    const particles=Array.from({length:560},()=>{
      let p=random(),plane=0
      while(plane<4&&p>LEVEL_WEIGHTS[plane])p-=LEVEL_WEIGHTS[plane++]
      const flake=atlas[plane+(random()<.5?1:2)]
      return {flake,x:random(),y:random(),t:random()*6.28,
        alpha:LEVEL_LIGHT[plane]*(.54+random()*.42),size:(2+plane*1.95+random()*1.9),
        fall:LEVEL_FALL[plane]*(.64+random()*.36)}
    })
    let last=0,frame=0,w=0,h=0
    function paint(now){
      if(document.hidden)return
      if(last&&now-last<32&&!reduce.matches){
        frame=requestAnimationFrame(paint);return
      }
      const dt=last?Math.min(.06,(now-last)/1000):0
      last=now
      const count=Math.min(particles.length,Math.round(w*h*latest.current/390000))
      ctx.clearRect(0,0,w,h)
      for(let i=0;i<count;i++){
        const s=particles[i]
        s.t+=dt*.66
        s.x=(s.x+(Math.cos(s.t)*.49-.26)*s.fall*dt/(w+40)+1)%1
        s.y=(s.y+s.fall*dt/(h+40))%1
        ctx.globalAlpha=s.alpha
        ctx.drawImage(s.flake,s.x*(w+40)-20,s.y*(h+40)-20,s.size,s.size)
      }
      if(!reduce.matches)frame=requestAnimationFrame(paint)
    }
    function start(){
      cancelAnimationFrame(frame)
      last=0
      paint(performance.now())
    }
    function resize(){
      w=canvas.clientWidth;h=canvas.clientHeight
      const dpr=Math.min(devicePixelRatio||1,1.5)
      canvas.width=w*dpr
      canvas.height=h*dpr
      ctx.setTransform(dpr,0,0,dpr,0,0)
      start()
    }
    resize()
    refresh.current=start
    const observer=new ResizeObserver(resize)
    observer.observe(canvas)
    reduce.addEventListener('change',start)
    document.addEventListener('visibilitychange',start)
    return ()=>{
      observer.disconnect()
      refresh.current=null
      cancelAnimationFrame(frame)
      reduce.removeEventListener('change',start)
      document.removeEventListener('visibilitychange',start)
    }
  },[])
  return <canvas aria-hidden="true" ref={ref} className="pixel-snow"/>
}
