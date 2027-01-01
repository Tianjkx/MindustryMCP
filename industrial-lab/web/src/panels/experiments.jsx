/** @jsxImportSource preact */
import {useState} from 'preact/hooks'
export const title=id=>({'copper-positive':'铜线 · 正例','copper-negative':'铜线 · 反例','silicon-positive':'硅线 · 正例','silicon-negative':'硅线 · 反例'}[id]??id)
export const status=v=>({not_applicable:'不适用',met:'达标',unmet:'未达标',unknown:'未知',pending:'待跑',running:'在跑',not_run:'未跑',cancelled:'取消',failed:'失败',damaged:'损坏'}[v]??v??'未知')
export function Experiments({data,select,pair}) {
  const [filter,set]=useState('全部')
  const tags=r=>r.conflict?'两路冲突':!r.recordDigest?status(r.status):r.hit===false?'预期不符':r.inputs==='unmet'?'工程反例':r.hit===null?'无独立预期':'命中'
  return <section class="experiments">
    <div><strong>可核验 {data.verified}/{data.total}</strong> {data.verified<data.total && '证据不完整'}
      <select aria-label="异常筛选" value={filter} onChange={e=>set(e.target.value)}>
        {['全部',...new Set(data.rows.map(tags))].map(x=><option>{x}</option>)}
      </select></div>
    {data.rows.filter(r=>filter==='全部'||tags(r)===filter).map(r=><div class="row" title={r.diagnostic??r.phase}>
      <span>{title(r.id)} <small>{tags(r)}</small></span>
      {[0,1].map(i=><button disabled={!r.recordDigest} class={pair[i]?.id===r.id?'active':''} onClick={()=>select(i,r.id)}>{i?'右':'左'}</button>)}
    </div>)}
  </section>
}
