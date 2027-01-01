import {key,footprint,inside,direction} from './map/coordinates.mjs'

export function sum(items) {
  const total = {}
  for (const item of items) {
    if (!item.cost) return null
    for (const [id,n] of Object.entries(item.cost)) total[id]=(total[id]??0)+n
  }
  return total
}

export function select(model,a,b=a) {
  const tiles=new Map(model.tiles.map(t=>[key(t),t]))
  const occupied=new Set(), complete=[], cross=[], objects=[], ores={}, edges=[]
  let enter=0,leave=0,unknown=0,missing=false
  for (const o of model.objects) {
    const cells=footprint(o), hits=cells.filter(p=>inside(p,a,b))
    if (!hits.length) continue
    objects.push(o)
    if (!o.old) (hits.length===cells.length?complete:cross).push(o)
    for (const p of hits) {
      const k=key(p)
      if (occupied.has(k)) continue
      occupied.add(k)
      const ore=tiles.get(k)?.oreName
      if (ore===undefined || (ore && o.block?.includes('drill') && !o.effective)) { unknown++; continue }
      if (!ore) continue
      const type=o.effective?.includes(k)?'有效':o.effective?'覆盖未采':'其他占用'
      const label=[type,o.old?'原有':'新增',ore].join(' · ')
      ores[label]=(ores[label]??0)+1
    }
  }
  for (const path of new Set(model.paths)) {
    const {points,rate}=path
    if (points.length<2 || path.broken) missing=true
    for (let i=1;i<points.length;i++) {
      const from=points[i-1],to=points[i]
      if (!from || !to || direction(from,to)<0) { missing=true; continue }
      const incoming=inside(to,a,b)
      if (incoming===inside(from,a,b)) continue
      if (!Number.isFinite(rate)) missing=true
      else if (incoming) enter+=rate
      else leave+=rate
      edges.push({from,to,incoming,rate})
    }
  }
  return {area:occupied.size,cost:sum(complete),inclusive:sum([...complete,...cross]),cross,objects,ores,unknown,edges,
    enter:missing?null:enter,leave:missing?null:leave,net:missing?null:enter-leave}
}

export function trace(model,p) {
  const hit=model.objects.find(o=>footprint(o).some(t=>key(t)===key(p)))
  return model.paths.filter(path=>path.ids.includes(hit?.id) || path.points.some(t=>t && key(t)===key(p)))
}
