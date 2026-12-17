import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

function luminance(hex) {
  return hex.match(/[0-9a-f]{2}/gi).map(pair=>parseInt(pair,16)/255)
    .map(value=>value<=0.04045?value/12.92:((value+0.055)/1.055)**2.4)
    .reduce((sum,value,i)=>sum+value*[0.2126,0.7152,0.0722][i],0)
}
function contrast(one,two){
  const [light,dark]=[luminance(one),luminance(two)].sort((a,b)=>b-a)
  return (light+0.05)/(dark+0.05)
}

test('Q06: representative normal-text design tokens meet the SRS contrast target',async()=>{
  const css=await readFile(new URL('../src/style.css',import.meta.url),'utf8')
  const map=Object.fromEntries([...css.matchAll(/--([a-z]+):#([0-9a-f]{3}|[0-9a-f]{6})[;}]/gi)]
    .map(([,name,hex])=>[name,hex.length===3?[...hex].map(x=>x+x).join(''):hex]))
  const pairs=[
    ['ink','paper'],['ink','sheet'],['ink','primary'],['ink','wash'],
    ['muted','paper'],['muted','sheet'],['muted','soft'],
    ['accent','paper'],['good','paper'],['bad','paper']
  ]
  for(const [fg,bg] of pairs){
    assert(map[fg]&&map[bg],'Both palette tokens must still exist')
    assert(contrast(map[fg],map[bg])>=4.5,fg+' on '+bg)
  }
  // This is a stable palette regression, not a WCAG audit of every state,
  // overlay, forced-colors setting, full keyboard flow, or SVG annotation.
})
