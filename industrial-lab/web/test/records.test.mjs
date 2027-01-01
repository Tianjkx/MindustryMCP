import test from 'node:test'
import assert from 'node:assert/strict'
import { readBatch } from '../server/records.mjs'
test('拒绝越界编号', () => assert.throws(() => readBatch('.', '../')))

import {fixture,finish} from './fixtures.mjs'
import {writeFileSync,readFileSync,unlinkSync,linkSync} from 'node:fs'
import {join} from 'node:path'
import {digest} from '../../src/build.mjs'
import {verifyPair} from '../../src/verify.mjs'
import {project} from '../server/view-model.mjs'
const f=fixture()
test.after(f.clean)
const invalid=x=>assert.throws(()=>x.read(),{status:422})
test('W08 无构建、原件损坏、摘要有效但缺一路',()=>{
  const old=f.copy(()=>{})
  assert.equal(old.read().verified,4)
  const file=join(old.dir,'task-2-attempt-1.json')
  writeFileSync(file,'{')
  assert.equal(old.read().verified,3)
  unlinkSync(file)
  assert.equal(old.read().verified,3)
  linkSync(join(f.dir,'task-2-attempt-1.json'),file)
  assert.equal(old.read().verified,3)
  unlinkSync(file)
  for(const edit of [r=>delete r.calls.direct,r=>r.calls.adapter.build='other',r=>r.batch='other',r=>r.scenario.inputDigest='0']) {
    const d=f.copy((s,change)=>change(1,edit)).read()
    assert.deepEqual([d.total,d.verified,d.rows[1].status],[4,3,'damaged'])
  }
})
test('W08 状态冲突整批隔离',()=>{
  for (const edit of [
    s=>{s.tasks[1].inputs='met';finish(s,'completed',0)},
    s=>s.tasks[1].hit=false,s=>s.tasks[1].delivery='met',s=>s.summary.hits=2,
    (s,_,manifest)=>{s.tasks.reverse();manifest(m=>m.tasks.reverse())},
    s=>s.exitCode=2,s=>s.tasks[0].attempts=2,s=>s.manifestDigest='bad',
    (s,_,manifest)=>manifest(m=>m.tasks[0].id=m.tasks[1].id)
  ]) invalid(f.copy(edit))
})
test('W07 单路、输入失败、执行中取消与题间取消',()=>{
  const custom=f.copy((s,change,manifest)=>{
    s.tasks.length=1
    manifest(m=>{m.tasks.length=1;m.suite='custom';m.tasks[0].expected=null;m.tasks[0].expectedDigest=digest(null)})
    change(0,r=>{delete r.calls.direct;r.hit=r.expected=null})
    s.tasks[0].hit=null
    finish(s,'completed',0)
  }).read()
  assert.equal(custom.rows[0].hit,null)
  for(const kind of ['failed','cancelled','between']) {
    const d=f.copy((s,change)=>{
      if(kind!=='between') {
        change(1,r=>{
          r.status=kind;r.hit=null;r.calls={}
          if(kind==='failed'){r.scenario=null;r.failure={phase:'input'}}
        })
        Object.assign(s.tasks[1],{status:kind,hit:null})
        delete s.tasks[1].inputs
        delete s.tasks[1].delivery
      }
      if(kind!=='failed') for(let i=kind==='between'?1:2;i<4;i++) s.tasks[i]={id:s.tasks[i].id,attempts:0,status:'not_run'}
      finish(s,kind==='failed'?'failed':'cancelled',kind==='failed'?1:3)
    }).read()
    assert.equal(d.rows[1].status,kind==='between'?'not_run':kind)
    assert.equal(d.rows[1].record,undefined)
  }
})
test('W07 运行中无汇总，版本改变重读，连续改变仅报更新中',()=>{
  const copy=f.copy(s=>{
    s.status='running';delete s.summary;delete s.exitCode
    s.tasks=s.tasks.map(({id},i)=>({id,attempts:+!i,status:i?'pending':'running'}))
  })
  const state=join(copy.dir,'state.json')
  let n=0
  const change=()=>writeFileSync(state,JSON.stringify({...JSON.parse(readFileSync(state)),coordinator:++n}))
  assert.equal(copy.read(()=>{if (!n) change()}).verified,0)
  assert.throws(()=>copy.read(change),{status:409})
})
test('W07 真实对齐路径与两路独立回查',()=>{
  const data=f.copy((s,change)=>{
    change(3,r=>{
      const a=r.calls.adapter.result,d=r.calls.direct.result
      a.power.generators.reverse()
      assert.equal(verifyPair(d,a,r.expected).hit,true)
      a.power.generators[0].stablePowerPerSec=1
      Object.assign(r,verifyPair(d,a,r.expected),{status:'mismatch'})
    })
    Object.assign(s.tasks[3],{status:'mismatch',hit:false})
    finish(s,'failed',1)
  }).read()
  const m=project(data.rows[3].record)
  assert.equal(m.conflict,true)
  assert.deepEqual(m.differences.find(d=>d.path==='$.power.generators.1.stablePowerPerSec').refs,
    ['power.generators.1.stablePowerPerSec','power.generators.0.stablePowerPerSec'])
  assert.ok(m.differences.some(d=>d.path.startsWith('$.expected')))
})
