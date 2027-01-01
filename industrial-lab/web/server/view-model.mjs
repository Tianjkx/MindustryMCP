import {digest} from '../../src/build.mjs'
import {footprint,key,direction} from '../src/map/coordinates.mjs'
import {reference} from '../src/compare.mjs'
import {sum} from '../src/selection.mjs'

const at=(a,b)=>a && b && key(a)===key(b)
const pick=(obj,keys)=>Object.fromEntries(keys.split(' ').map(k=>[k,obj?.[k]]))
const fields='targetRate supplyRate deliveredRate gapRate targetStatus newConstruction additionalFootprintTiles ranking bottlenecks'
function costOf(fact,multiplier) {
  if (!fact?.baseCost || !Number.isFinite(multiplier)) return null
  const cost={}
  for (const [id,base] of Object.entries(fact.baseCost)) {
    const n=Math.round(Math.fround(Math.fround(base)*Math.fround(multiplier)))
    if (!Number.isSafeInteger(n) || n<0) return null
    if (n) cost[id]=n
  }
  return cost
}
function endpoint(o,p) {
  return o && p ? footprint(o).find(q=>direction(q,p)>=0) : null
}

export function project(record,route='adapter') {
  const {scenario,config,calls}=record
  const {input,source,inputDigest}=scenario
  const s=input.snapshot, result=calls[route].result
  const facts=new Map(s.blockFacts?.map(f=>[f.blockId,f]))
  for (const o of [...facts.values(),...(s.buildings??[])]) {
    if (!Number.isSafeInteger(o.size) || o.size<1 || o.size>Math.max(s.bounds.width,s.bounds.height,1) || o.size>256) throw Error('无效设施足迹')
  }
  const byId=new Map(), paths=[], branches=[], gates=new Map(), limits=[]
  const prefix='calls.'+route+'.result.'
  const invalid=source.invalidatedRoutes??[]
  let balanced=true
  for (const b of s.buildings??[]) {
    byId.set(b.core?'core':String(b.id),{...pick(b,'x y rotation size block'),old:true,id:b.core?'core':String(b.id)})
  }
  const candidates=result.routes?.candidates??[]
  const seen=new Map()
  for (const [index,c] of candidates.entries()) {
    const f=c.fragment, id=f.demandId, stale=invalid.includes(id+'@'+(f.consumerIndex??0))
    const ref=prefix+'routes.candidates.'+index
    const items=[]
    for (const p of f.layout?.placements??[]) {
      const block=p.blockId, fact=facts.get(block)
      const site=s.drillSites?.find(t=>at(t,p.position) && t.drillBlockId===block && t.resourceId===p.resourceId)
      const o={...p.position,id:p.facilityId,block,branch:id,rotation:p.rotation,size:fact?.size??1,
        old:!!p.reusedExisting,effective:stale?undefined:site?.effectiveOreTiles?.map(key),cost:costOf(fact,s.buildCostMultiplier)}
      const prior=byId.get(o.id)
      for (const t of footprint(o)) {
        if (seen.has(key(t)) && seen.get(key(t))!==o.id) balanced=false
        seen.set(key(t),o.id)
      }
      if (!fact || (prior && (!at(prior,o) || prior.block!==block || prior.rotation!==o.rotation))) balanced=false
      byId.set(o.id,o)
      if (!o.old) items.push(o)
    }
    const bill=c.newConstruction?.map(t=>[t.materialId,t.amount])
    balanced &&= !!bill && digest(Object.fromEntries(bill))===digest(sum(items)) &&
      items.reduce((n,o)=>n+o.size**2,0)===c.additionalFootprintTiles
    branches.push({id,ref,stale,receiver:c.destination?.facilityId,...(stale?{}:pick(c,fields))})
    if (stale) continue
    for (const [j,p] of (c.paths??[]).entries()) {
      const ids=[p.drillId,...(p.transportIds??[]),p.receiverId]
      const mid=ids.slice(1,-1).map(id=>byId.get(id))
      const points=[endpoint(byId.get(p.drillId),mid[0]),...mid,endpoint(byId.get(p.receiverId),mid.at(-1))]
      const broken=!at(p.outlet,mid[0]) || !at(p.receiveTile,mid.at(-1)) ||
        points.some((v,i)=>!v || (i>0 && (direction(points[i-1],v)<0 || (i>1 && points[i-1].rotation!==direction(points[i-1],v)))))
      paths.push({id,ids,points:points.map(t=>t && pick(t,'x y')),broken,rate:p.assignedRate?.value,ref:ref+'.paths.'+j})
    }
    for (const [j,g] of (c.capacityResources??[]).entries()) {
      const pos=g.key?.position
      if (pos) gates.set(key(pos),{...pos,ref:ref+'.capacityResources.'+j,intent:g.intentDemandRate?.value,
        assigned:g.assignedRate?.value,capacity:g.usableCapacityRate?.value})
    }
    for (const l of c.bottlenecks??[]) limits.push({...l,id})
  }
  // 未被正式接受的候选只保留轮廓。
  for (const f of input.routes??[]) for (const p of f.layout?.placements??[]) {
    if (!byId.has(p.facilityId)) {
      balanced=false
      byId.set(p.facilityId,{...p.position,id:p.facilityId,block:p.blockId,size:facts.get(p.blockId)?.size??1,proposed:true})
    }
  }
  const logistics=[...byId.values()].filter(o=>!o.old)
  if (!balanced || !candidates.length) for (const o of logistics) o.cost=null
  const confirmed=new Set()
  for (const p of input.power?.placements??[]) {
    const accepted=result.powerEvidence?.placements?.some(q=>q.id===p.id && q.block===p.block && at(q,p))
    const prior=byId.get(p.id)
    if (!prior) byId.set(p.id,{...pick(p,'x y id block'),size:facts.get(p.block)?.size??1,proposed:!accepted})
    if (accepted && (!prior || (at(prior,p) && prior.block===p.block))) confirmed.add(p.id)
  }
  const links=(result.power?.links??[]).filter(l=>confirmed.has(l.from) && confirmed.has(l.to))
  const objects=[...byId.values()]
  const metrics=branches.flatMap(b=>['targetRate','supplyRate','deliveredRate','gapRate'].map(k=>({
    branch:b.id,field:k,value:b[k]?.value??null,unit:b[k]?.unit??'item/s',status:b[k]?.state??'unknown',
    source:b.stale?'失效':'原件',path:b.ref+'.'+k+'.value'
  })))
  const area=list=>new Set(list.flatMap(o=>footprint(o).map(key))).size
  const differences=record.differences.map(d=>({...pick(d,'path direct adapter expected'),
    refs:['direct','adapter'].map(k=>reference(calls[k]?.result,d.path))}))
  return {viewVersion:1,id:record.id,batch:record.batch,attempt:1,build:record.build,route,inputDigest,
    conditions:{输入:inputDigest,配置:digest(config),规则:s.rulesFingerprint,目标:digest(input.request??null),
      场景:digest(s),模式:config.mode,预算:config.budget,种子:config.seed},
    frame:s.mapFingerprint && digest([source.kind==='synthetic' && source.template?.digest || s.mapFingerprint,s.bounds]),bounds:s.bounds,
    tiles:(s.tiles??[]).map(t=>pick(t,'x y oreName floor solid staticObstacle')),source:pick(source,'kind terrainEdits invalidatedRoutes patch'),
    objects,paths,branches,metrics,gates:[...gates.values()],limits,links,accepted:!!result.routes?.layout,
    proposedPower:input.power?.placements,confirmedPower:result.powerEvidence?.placements,
    cost:balanced && logistics.length?sum(logistics):null,area:area(logistics),allArea:area(objects.filter(o=>!o.old)),
    allCost:balanced && logistics.length?sum(objects.filter(o=>!o.old)):null,expected:record.expected,hit:record.hit,differences,
    conflict:differences.some(d=>!d.path.startsWith('$.expected')),
    ...pick(result,'coverage checks power deliveries supply upstream assumedUpstream')}
}

export function cache() {
  const entries=new Map()
  return {clear:()=>entries.clear(),get(home,row,route,version=1) {
    const r=row.record
    const k=digest([home,r.batch,r.id,1,row.recordDigest,route,version])
    if (!entries.has(k)) {
      if (entries.size>=16) entries.delete(entries.keys().next().value)
      entries.set(k,project(r,route))
    }
    return entries.get(k)
  }}
}
