import { volumeKey } from './stage.js'
﻿import { layer,stack,fillingOf,rises } from './lib/drawing.js'
import { sheet } from './lib/render.js'
import { pageOf } from './lib/rules.js'
import { BOXES } from './lib/color.js'
export function volumeItems(turns,state){
 const box=turns[0].box
 const list=stack(state.territories),rise=rises(list)
 return list.map((t,i)=>{
  const points=t.line||[]
  return {n:t.n,key:volumeKey(t,turns),rise:rise[i],points,phi:t.phi,color:BOXES[box].dark,
   form:t.pen&&points.length>1?window.volumeForm(points):'Blob',
   surface:()=>{
     const h=pageOf(turns)
     const field=t.phi.map((_,k)=>{
       const x=k%271*4-40,y=Math.floor(k/271)*4-40
       // distance(phi) considers negative samples interior, including the old holes.
       return -Math.min(x+32,1032-x,y+32,h+32-y)
     })
     return sheet(box,fillingOf(t,turns,'skin'+i,field),BOXES[box].paper,h)
   },
   svg:sheet(box,layer(t,turns,'vol'+i,false),'none',pageOf(turns))}
 })
}
