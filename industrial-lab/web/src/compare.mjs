// 与 verify.align 的身份优先级一致，只对索引副本排序。
const identity = r => r?.candidateId ?? r?.id ?? r?.facilityId ?? r?.drillId ?? r?.materialId
  ?? (r?.code ? [r.code,r.subject,r.position] : r?.demandId ? [r.demandId,r.consumerIndex] :
    r?.fromFacilityId ? [r.fromFacilityId,r.toFacilityId,r.resourceId] : r?.resourceId)
export function reference(value,path) {
  if (path.startsWith('$.expected')) return null
  const result=[]
  for (let part of path.split('.').slice(1)) {
    if (Array.isArray(value) && value.every(r=>identity(r)!=null)) {
      const keys=value.map(r=>JSON.stringify(identity(r)))
      const i=keys.map((_,i)=>i).sort((a,b)=>keys[a].localeCompare(keys[b]))[part]
      if (i==null || keys.indexOf(keys[i])!==keys.lastIndexOf(keys[i])) return null
      part=i
    }
    if (value==null || !Object.hasOwn(value,part)) return null
    value=value[part]
    result.push(part)
  }
  return result.join('.')
}
export function compare(a,b,manual={}) {
  const conditions=Object.keys({...a.conditions,...b.conditions}).filter(k=>a.conditions[k]!==b.conditions[k])
  const sync=!!a.frame && a.frame===b.frame
  const comparable=sync && !conditions.length && !a.conflict && !b.conflict
  const changes=[], used=new Set()
  const readings=[]
  for (const branch of a.branches??[]) {
    const other=b.branches.find(p=>p.id===branch.id)
    if (!other) continue
    for (const [field,label] of [['supplyRate','上游'],['deliveredRate','送达'],['gapRate','缺口']]) {
      const left=branch[field]?.value,right=other[field]?.value
      if (left!==right) readings.push({label:branch.id+' '+label,left,right,
        a:a.objects.find(o=>o.id===branch.receiver),b:b.objects.find(o=>o.id===other.receiver)})
    }
  }
  const byId=new Map(b.objects.map(o=>[o.id,o]))
  for (const o of a.objects) {
    const peer=byId.get(manual[o.id]??o.id)
    if (!peer || peer.block!==o.block) {
      const candidates=b.objects.filter(p=>p.block===o.block && (!o.branch || p.branch===o.branch))
        .sort((u,v)=>Math.hypot(u.x-o.x,u.y-o.y)-Math.hypot(v.x-o.x,v.y-o.y))
      changes.push({type:'移除 / 待配对',a:o,candidates})
      continue
    }
    used.add(peer)
    if (sync && (peer.x!==o.x || peer.y!==o.y)) changes.push({type:'移动',a:o,b:peer})
    if (peer.rotation!==o.rotation) changes.push({type:'换向',a:o,b:peer})
  }
  for (const o of b.objects) if (!used.has(o)) changes.push({type:'新增',b:o})
  return {conditions,sync,comparable,changes,readings}
}
