/** @jsxImportSource preact */
import {raw,bill} from './inspector.jsx'
export function Differences({models,comparison,locate,match}) {
  const [a,b]=models
  const {sync,conditions,changes,comparable}=comparison
  return <aside>
    <strong>{a.conflict||b.conflict?'△ 两路冲突 · 禁作基准':comparable?'同条件版本对照':'条件不同 · 不作回归判定'}</strong>
    <span>　{sync?'视口联动':'坐标不可比'}　{conditions.join(' / ')}</span>
    <button onClick={()=>{const change=changes.find(x=>x.a||x.b);if(change) locate(change)}}>物流成本 {bill(a.cost)} → {bill(b.cost)}　差异 {changes.length} 处</button>
    {comparison.readings.map(c=><button onClick={()=>locate(c)}>{c.label} {c.left??'未知'} → {c.right??'未知'}</button>)}
    {!!changes.length && <details><summary>定位设施差异与临时配对</summary>
      {changes.map(c=><div><button onClick={()=>locate(c)}>{c.type} · {(c.a??c.b).id}</button>
        {!!c.candidates?.length && <select onChange={e=>match(c.a.id,e.target.value)}><option value="">选择候选</option>
          {c.candidates.map(o=><option value={o.id}>{o.id} ({o.x},{o.y})</option>)}</select>}</div>)}
    </details>}
    {(a.conflict||b.conflict) && raw('对齐差异 · 原始引用缺失标 null，expected 为观察投影',a.differences.length?a.differences:b.differences)}
  </aside>
}
