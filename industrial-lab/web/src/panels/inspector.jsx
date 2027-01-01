/** @jsxImportSource preact */
import {key} from '../map/coordinates.mjs'
import {select,trace} from '../selection.mjs'
import {status} from './experiments.jsx'
export const fmt=x=>typeof x==='number'?Number(x.toFixed(6)):x??'未知'
export const bill=c=>c?Object.entries(c).map(([k,n])=>(k==='item:copper'?'铜':k)+' '+n).join(' · ')||'0':'未知'
export const raw=(label,data)=><details onToggle={e=>{const el=e.currentTarget;el.lastChild.textContent=el.open?JSON.stringify(data,null,2):''}}><summary>{label}</summary><pre/></details>

export function Inspector({m,focus,box,locate,entry}) {
  const s=focus && select(m,focus,box??focus)
  const g=focus && m.gates.find(t=>key(t)===key(focus))
  return <section class="inspector">
    {s && <article><b>选区 ({key(focus)}) {box && '至 ('+key(box)+')'} · 占地 {s.area} 格</b>
      <p>{s.objects.map(o=>o.id+(o.block==='conveyor'?' · 向'+['东','北','西','南'][o.rotation]:'')).join(' / ')||'无已知设施'}</p>
      {g && <strong>意向 {fmt(g.intent)} · 容量 {fmt(g.capacity)} · 分配 {fmt(g.assigned)}</strong>}
      <p>区内 {bill(s.cost)}　含跨界 {bill(s.inclusive)}　矿层或有效格未知 {s.unknown}</p>
      {s.cross.map(o=><div>跨界 {o.id} · {o.size**2} 格 · {bill(o.cost)}</div>)}
      {Object.entries(s.ores).map(([k,n])=><span>{k} × {n}　</span>)}
      <p>流入 {fmt(s.enter)}　流出 {fmt(s.leave)}　净入 {fmt(s.net)} 件/秒</p>
      {s.edges.map(e=><button onClick={()=>locate(e.to)}>{key(e.from)} → {key(e.to)} · {fmt(e.rate)}</button>)}
      {trace(m,focus).map(p=><p title={p.ref}>{p.ids[0]} → {p.ids.at(-1)} · 分配 {fmt(p.rate)} {p.broken?'证据中断':p.points.map(key).join(' → ')}</p>)}
    </article>}
    {m.accepted===false && <p class="warning">仅拟建候选 · 未确认组合</p>}
    {m.coverage?.missing?.length>0 && <p class="warning">缺少接收支路 {m.coverage.missing.join('、')}</p>}
    {m.source.invalidatedRoutes?.length>0 && <p class="warning">改矿后证据失效 {m.source.invalidatedRoutes.join('、')}</p>}
    {m.limits.slice(0,8).map(l=><button class="warn" disabled={!l.position} title={l.reasonCode} onClick={()=>locate(l.position)}>△ {l.position?key(l.position):l.id} {l.reasonCode==='SHARED_SEGMENT_CAPACITY_EXCEEDED'?'共享段限流':l.reasonCode}</button>)}
    {m.power?.issues?.map(t=><p class="warning">△ {t.code} · {t.subject}</p>)}
    {m.power?.generators?.map(g=><button class="generator" onClick={()=>locate(m.objects.find(o=>o.id===g.id))}>
      机组 {g.id.split('-').at(-1)}　煤 {g.availableCoalPerSec} / {g.requiredCoalPerSec}　缺 {fmt(g.requiredCoalPerSec-g.availableCoalPerSec)}　{g.stablePowerPerSec} power/s</button>)}
    <table><thead><tr>{['需求支路','目标','上游','分配','送达','缺口'].map(v=><th>{v}</th>)}</tr></thead>
      <tbody>{m.branches.map(b=><tr title={b.ref}><td><button onClick={()=>locate(m.objects.find(o=>o.id===b.receiver))}>{b.id}</button></td>
        {b.stale?<td colSpan="5">改矿失效 · 未知</td>:[b.targetRate?.value,b.supplyRate?.value,m.paths.filter(p=>p.id===b.id).map(p=>fmt(p.rate)).join('+')||null,b.deliveredRate?.value,b.gapRate?.value].map(x=><td>{fmt(x)}</td>)}</tr>)}</tbody>
    </table>
    <p>物流推导 {bill(m.cost)} / {m.area} 格　全部拟建 {bill(m.allCost)} / {m.allArea} 格</p>
    <p>供电 {status(m.power?.status)}　确认连接 {m.links.length}　离线入核 {status(m.checks?.delivery)}　实机待测</p>
    {m.proposedPower?.some(o=>o.block==='power-node') && <p>独立电力节点 · 建材原账未知　接收实例 {m.coverage?.matched?.length??'未知'} / {m.coverage?.slots?.length??'未知'}</p>}
    {raw('指标来源与核验摘要',{batch:m.batch,build:m.build,input:m.inputDigest,attempt:m.attempt,record:entry.recordDigest,metrics:m.metrics,供给:m.supply,预制上游:m.upstream,手填假设:m.assumedUpstream,正式送达:m.deliveries,未接入:m.checks?.unconnected})}
    {raw('原始读数与字段路径 · 件/游戏秒', {来源:'calls.'+m.route+'.result',...m})}
    {raw('独立预期与差异',{expected:m.expected,differences:m.differences,recordDigest:entry.recordDigest})}
    <details><summary>复跑命令 · 需保留原构建，运行会生成新批次</summary>
      <textarea readOnly value={entry.command}/><button onClick={e=>navigator.clipboard.writeText(entry.command).then(()=>e.target.textContent='已复制').catch(()=>e.target.textContent='请手动复制')}>复制命令</button>
    </details>
  </section>
}
