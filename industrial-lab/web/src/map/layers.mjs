import Konva from 'konva'
import {key,footprint,screen,inside} from './coordinates.mjs'
import {trace} from '../selection.mjs'

const colors={copper:'#ec9b61',coal:'#b2c3db',sand:'#ebd598',lead:'#b498ed'}
const names={'core-shard':'核心','mechanical-drill':'机钻','pneumatic-drill':'气钻','silicon-smelter':'硅炉','combustion-generator':'燃机','power-node':'节点'}
export function drawing(host,model,state) {
  const stage=new Konva.Stage({container:host,width:host.clientWidth,height:host.clientHeight})
  const layer=new Konva.Layer({listening:false})
  const indexed=new Map(model.objects.map(o=>[o.id,o]))
  const capacity=new Map(model.gates.map(g=>[key(g),g]))
  const chunks=new Map()
  for (const t of model.tiles) {
    const id=Math.floor(t.x/16)+','+Math.floor(t.y/16)
    if (!chunks.has(id)) chunks.set(id,[])
    chunks.get(id).push(t)
  }
  let visible=0
  function paint(ctx) {
    if (!state.camera) return
    const {camera:c,focus,box,load,diff}=state
    const z=c.z,w=stage.width(),h=stage.height()
    const pos=p=>screen(c,p)
    const show=(x,y,r=z)=>x>=-r && x<=w+r && y>=-r && y<=h+r
    const line=(a,b,color,width=1)=>{
      if (!a || !b) return
      ctx.strokeStyle=color
      ctx.lineWidth=width
      ctx.beginPath()
      ctx.moveTo(a.x,a.y)
      ctx.lineTo(b.x,b.y)
      ctx.stroke()
    }
    const label=(str,x,y,color,size=10)=>{
      ctx.font='bold '+size+'px system-ui'
      ctx.fillStyle=color
      ctx.textAlign='center'
      ctx.textBaseline='middle'
      ctx.fillText(str,x,y)
    }
    visible=0
    ctx.fillStyle='#0e1824'
    ctx.fillRect(0,0,w,h)
    for (const block of chunks.values()) {
      const anchor=pos(block[0])
      if (!show(anchor.x,anchor.y,17*z)) continue
      for (const t of block) {
        const {x,y}=pos(t)
        if (!show(x,y)) continue
        ctx.fillStyle=t.solid || t.staticObstacle?'#3e4958':'#192939'
        ctx.fillRect(x-z/2,y-z/2,z-(z>6?.7:0),z-(z>6?.7:0))
        if (t.oreName) {
          ctx.fillStyle=colors[t.oreName]??'#c47bfc'
          ctx.fillRect(x-z*.48,y-z*.48,z*.96,z*.96)
        }
      }
    }
    for (const o of model.objects) {
      const offset=o.size%2?0:.5
      const {x,y}=pos({x:o.x+offset,y:o.y+offset})
      const r=z*o.size/2
      if (!show(x,y,r)) continue
      visible++
      const belt=o.block==='conveyor', drill=o.block.includes('drill')
      const color=o.old?'#adbfdb':belt?'#57ddcf':drill?'#ffbf7b':'#bca5ff'
      const g=capacity.get(key(o))
      ctx.fillStyle=load && g?.capacity && g.assigned>=g.capacity?'#ab583a':belt?'#226365':drill?'#663f2d':o.old?'#364b63':'#4b4071'
      ctx.fillRect(x-r*.86,y-r*.86,1.72*r,1.72*r)
      if (!belt || z>=18) {
        ctx.strokeStyle=color
        ctx.lineWidth=1
        if (o.proposed) ctx.setLineDash([3,3])
        ctx.strokeRect(x-r*.86,y-r*.86,1.72*r,1.72*r)
        ctx.setLineDash([])
      }
      if (belt && z>=6) {
        ctx.save()
        ctx.translate(x,y)
        ctx.rotate(-o.rotation*Math.PI/2)
        line({x:-r*.3,y:-r*.5},{x:r*.3,y:0},'#b5fff2',Math.max(1,z*.08))
        line({x:-r*.3,y:r*.5},{x:r*.3,y:0},'#b5fff2',Math.max(1,z*.08))
        ctx.restore()
      } else if (!belt && r>10) {
        label(names[o.block]??'设施',x,y-(r>23?5:0),'white',Math.min(14,r*.77))
        if (r>23) label(key(o),x,y+10,color)
      }
    }
    for (const l of model.links) {
      const a=indexed.get(l.from),b=indexed.get(l.to)
      if (a && b) {
        const u=pos(a),v=pos(b),d=Math.hypot(u.x-v.x,u.y-v.y)
        const trim=(p,q)=>({x:p.x+(q.x-p.x)*z*.4/d,y:p.y+(q.y-p.y)*z*.4/d})
        if (d) line(trim(u,v),trim(v,u),'#d6bdff',2)
      }
    }
    for (const path of model.paths) {
      const p=path.points.at(-2)
      if (p && z>=18) label(path.broken?'?':'•',pos(p).x,pos(p).y-z*.4,'white',13)
    }
    const outline=(p,color,width=2)=>{
      const {x,y}=pos(p)
      ctx.strokeStyle=color
      ctx.lineWidth=width
      ctx.strokeRect(x-z/2,y-z/2,z,z)
    }
    for (const o of diff??[]) for (const t of footprint(o)) outline(t,'#72a8ff',1)
    for (const t of model.source.terrainEdits??[]) outline(t,'#ff84cb',3)
    for (const t of model.limits) if (t.position) {
      outline(t.position,'#ff805a',2)
      const {x,y}=pos(t.position)
      if (z>=12) label('!',x,y-z*.57,'#ffb08e',14)
    }
    for (const issue of model.power?.issues??[]) {
      const obj=indexed.get(model.branches.find(b=>b.id===issue.subject)?.receiver)
      if (obj) outline(obj,'#ff805a',3)
    }
    if (focus) {
      const paths=trace(model,focus)
      if (box) for (const path of model.paths) for (let i=1;i<path.points.length;i++) {
        const u=path.points[i-1],v=path.points[i]
        if (!path.broken && u && v && inside(u,focus,box)!==inside(v,focus,box)) {
          line(pos(u),pos(v),inside(v,focus,box)?'#61ff95':'#ff91b9',5)
        }
      }
      for (const path of paths) if (!path.broken) {
        for (let i=1;i<path.points.length;i++) line(pos(path.points[i-1]),pos(path.points[i]),'#ffe16a',3)
      }
      if (box) {
        const a=pos(focus),b=pos(box)
        ctx.fillStyle='#ffe16a30'
        ctx.fillRect(Math.min(a.x,b.x)-z/2,Math.min(a.y,b.y)-z/2,Math.abs(b.x-a.x)+z,Math.abs(b.y-a.y)+z)
      }
      outline(focus,'#fff36a',3)
      if (z>=12) {
        const {x,y}=pos(focus)
        label('('+key(focus)+')',x,y+z*.85,'#fff36a',12)
      }
    }
  }
  layer.add(new Konva.Shape({listening:false,sceneFunc:context=>paint(context._context)}))
  stage.add(layer)
  return {draw(){
    if (host.clientWidth!==stage.width() || host.clientHeight!==stage.height()) stage.size({width:host.clientWidth,height:host.clientHeight})
    layer.draw()
    return visible
  },destroy:()=>stage.destroy()}
}
