import assert from 'node:assert/strict'

export async function watchArrival(page){
  await page.addInitScript(()=>{
    window.brandFlights=[]
    window.arrivalPhases=[]
    const observe=new MutationObserver(()=>{
      const phase=document.querySelector('.tb-brand-arrival')?.dataset.phase
      if(phase&&window.arrivalPhases.at(-1)?.phase!==phase){
        const workspace=[...document.querySelectorAll('.tb-arrival-content')]
        window.arrivalPhases.push({phase,covered:workspace.length>0&&workspace.every(el=>
          el.inert&&getComputedStyle(el).visibility==='hidden')})
      }
    })
    observe.observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:['data-phase']})
    const original=Element.prototype.animate
    Element.prototype.animate=function(frames,opts){
      if(this.matches('.tb-brand-arrival .trace-mark')){
        const bounds=this.getBoundingClientRect()
        const dock=document.querySelector('.tb-board-brand .trace-mark')?.getBoundingClientRect()
        window.brandFlights.push({frames,duration:opts.duration,bounds,dock})
      }
      return original.call(this,frames,opts)
    }
  })
}

export async function checkArrival(page,reduced){
  const dock=page.locator('header.top .tb-board-brand .trace-mark')
  await dock.waitFor()
  await page.locator('.tb-brand-arrival').waitFor({state:'detached'})
  const bound=await dock.boundingBox()
  assert(bound&&bound.x<90&&bound.y<90,'logo docks at the top left, including on phones')
  const {motions,phases}=await page.evaluate(()=>({motions:window.brandFlights,phases:window.arrivalPhases}))
  if(reduced){assert.deepEqual(motions,[]);assert.deepEqual(phases,[]);return}
  assert.deepEqual(phases.map(p=>p.phase).filter(p=>p!=='wait'),['slide','rotate','dock','reveal'])
  assert(phases.filter(p=>p.phase!=='reveal').every(p=>p.covered),'workspace is hidden and inert until the logo lands')
  assert.equal(phases.at(-1).covered,false,'workspace becomes visible only in the reveal phase')
  assert.equal(motions.length,1,'authentication plays one flight in this document')
  const {bounds,dock:target,frames,duration}=motions[0]
  const {width,height}=page.viewportSize()
  const x=bounds.x+bounds.width/2,y=bounds.y+bounds.height/2
  assert(Math.abs(x-width/2)<1&&Math.abs(y-height/2)<1,'flight begins at viewport center')
  const end=frames[1].transform.match(/translate\(([-.\d]+)px, ([-.\d]+)px\) scale\(([-.\d]+)\)/)
  assert(end&&duration>300,'flight moves and scales rather than snapping')
  assert(Math.abs(x+Number(end[1])-(target.x+target.width/2))<1,'flight lands on the header logo horizontally')
  assert(Math.abs(y+Number(end[2])-(target.y+target.height/2))<1,'flight lands on the header logo vertically')
  assert(Math.abs(bounds.width*Number(end[3])-target.width)<1,'flight lands at the header logo’s size')
}
