/** @jsxImportSource preact */
import {render} from 'preact'
import {useEffect,useRef,useState,useMemo} from 'preact/hooks'
import {Experiments,title,status} from './panels/experiments.jsx'
import {Inspector} from './panels/inspector.jsx'
import {Differences} from './panels/differences.jsx'
import {mount} from './map/viewport.mjs'
import {compare} from './compare.mjs'
import './workbench.css'

const [secret,initial,baseline]=location.hash.slice(1).split(':')
history.replaceState(null,'','/')
async function get(id,signal) {
  const response=await fetch('/api/v1/batches/'+id,{signal,headers:{Authorization:'Bearer '+secret}})
  const data=await response.json()
  if (!response.ok) throw Error(data.error)
  return data
}

function Maps({entries}) {
  const refs=useRef([]),view=useRef()
  const [selection,set]=useState([]),[load,toggle]=useState(true),[manual,pair]=useState({})
  const models=useMemo(()=>entries.map(t=>t[t.side]),[entries])
  const comparison=useMemo(()=>compare(...models,manual),[models,manual])
  useEffect(()=>{
    set([])
    pair({})
    const instance=mount([...refs.current],models,comparison.sync,(i,p,b)=>set(prev=>{
      const next=[...prev]
      next[i]=[p,b]
      return comparison.sync?[[p,b],[p,b]]:next
    }))
    view.current=instance
    return ()=>instance.destroy()
  },[models])
  useEffect(()=>view.current.style(load,['a','b'].map(k=>comparison.sync?comparison.changes.map(c=>c[k]).filter(Boolean):[])),[comparison,load])
  return <>
    <div class="toolbar">
      <span>◆ 矿层　▣ 拟建　<span class="belt">▶ 物流</span>　<span class="power">━ 电网</span>　△ 限制　□ 差异</span>
      <span>滚轮缩放 · 拖动平移 · Shift 框选 · Esc 清除</span>
      <button onClick={()=>toggle(!load)}>负载 {load?'开':'关'}</button><button onClick={()=>view.current.fit()}>适应画面</button>
    </div>
    <div class="maps">{models.map((m,i)=><section class="sheet">
      <header><b>{i?'B':'A'}</b><h2>{title(m.id)}</h2>
        <span>{m.route==='direct'?'直调':'适配器'} · {m.hit==null?'无预期':m.hit?'命中预期':'预期不符'}</span>
        <strong class={m.checks?.inputs==='met'?'ok':'bad'}>供料与电力 {status(m.checks?.inputs)}</strong>
      </header>
      <div class="map" ref={el=>refs.current[i]=el}/>
      <Inspector m={m} entry={entries[i]} focus={selection[i]?.[0]} box={selection[i]?.[1]}
        locate={p=>p && view.current.choose(i,p,null,true)}/>
    </section>)}</div>
    <Differences models={models} comparison={comparison} match={(id,k)=>pair({...manual,[id]:k})}
      locate={c=>{if(c.a)view.current.choose(0,c.a,null,true);if(c.b)view.current.choose(1,c.b,null,true)}}/>
  </>
}

function App() {
  const [batch,open]=useState(initial),[data,list]=useState(),[pair,choose]=useState([]),[entries,show]=useState(),[error,report]=useState('')
  const cancel=useRef()
  async function request(id,wanted) {
    cancel.current?.abort()
    const controller=cancel.current=new AbortController()
    const {signal}=controller
    report('')
    show(null)
    if (!wanted) list(null)
    try {
      const d=await get(id,signal)
      if (signal.aborted) return
      list(d)
      const valid=d.rows.filter(r=>r.recordDigest)
      if (!valid.length) return
      const option=(r,side='adapter',root=id)=>({root,id:r.id,side})
      if (!wanted) {
        const conflict=valid.find(r=>r.conflict)
        const first=valid[0]
        wanted=conflict?[option(conflict,'direct'),option(conflict)]:[option(first),option(valid[1]??first)]
        if (!conflict && baseline && id===initial) {
          const base=await get(baseline,signal)
          const peer=base.rows.find(r=>r.recordDigest && !r.conflict && r.id===first.id)
          if (peer) wanted=[option(peer,'adapter',baseline),option(first)]
        }
      }
      const results=await Promise.all(wanted.map(async p=>({...await get(p.root+'/cases/'+p.id,signal),side:p.side})))
      if (signal.aborted) return
      if (results.some((r,i)=>wanted[i].root===id && d.rows.find(t=>t.id===wanted[i].id)?.recordDigest!==r.recordDigest)) throw Error('状态已更新，请重新打开批次')
      choose(wanted)
      show(results)
    } catch (e) { if (!signal.aborted) {list(null);report(e.message)} }
  }
  useEffect(()=>{if (initial) request(initial); return ()=>cancel.current?.abort()},[])
  function select(i,id) {
    const next=[...pair]
    if (!next.length) return
    next[i]={root:data.batch,id,side:'adapter'}
    request(data.batch,next)
  }
  return <>
    <nav><div class="logo">▥</div><h1>工业规划实验室</h1><span>双图对照　/　只读 · 离线机制题</span>
      <form onSubmit={e=>{e.preventDefault();request(batch)}}><input aria-label="批次编号" placeholder="24 位批次编号" pattern="[a-f0-9]{24}" required value={batch} onInput={e=>open(e.target.value)}/><button>打开批次</button></form>
    </nav>
    {error && <article role="alert">{error}</article>}
    {!data && !error && <article>{initial?'正在核验证据…':'输入批次编号，或从仓库根运行 npm.cmd --prefix industrial-lab/web run demo'}</article>}
    {data && <>
      <Experiments data={data} select={select} pair={pair}/>
      <div class="switch">{['copper','silicon'].map((id,i)=>{
        const both=['positive','negative'].map(k=>({root:data.batch,id:id+'-'+k,side:'adapter'}))
        return <button disabled={!both.every(p=>data.rows.some(r=>r.id===p.id && r.recordDigest))} onClick={()=>request(data.batch,both)}>{i?'硅线':'铜线'}正反例</button>
      })}<code>构建 {data.build.slice(0,12)}　{data.suite}</code></div>
    </>}
    {entries && <Maps entries={entries}/>}
  </>
}
render(<App/>,document.getElementById('app'))
