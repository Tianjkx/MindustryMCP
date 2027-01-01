import test from 'node:test'
import assert from 'node:assert/strict'
import {project} from '../server/view-model.mjs'
test('缺少场景不能画图',()=>assert.throws(()=>project({})))

import {fixture} from './fixtures.mjs'
import {cache} from '../server/view-model.mjs'
import {trace,select} from '../src/selection.mjs'
const f=fixture()
test.after(f.clean)
const rows=f.read().rows
test('W01 W02 铜线两题与瓶颈',()=>{
  assert.ok(rows.length===4 && rows.every(r=>r.hit))
  for(const [i,row] of rows.slice(0,2).entries()){
    const m=project(row.record),b=m.branches[0]
    assert.deepEqual([b.targetRate.value,b.supplyRate.value,b.deliveredRate.value,b.gapRate.value,m.cost['item:copper'],m.area],
      [5,6,i?4:6,i,14-i,16-i])
    assert.deepEqual(m.paths.map(p=>p.rate),[3-i,3-i])
  }
  const m=project(rows[1].record),p={x:12,y:6}
  const g=m.gates.find(t=>t.x===12 && t.y===6)
  assert.deepEqual([g.intent,g.capacity,g.assigned],[6,4,4])
  assert.equal(m.limits[0].reasonCode,'SHARED_SEGMENT_CAPACITY_EXCEEDED')
  assert.equal(trace(m,p).length,2)
  assert.equal(select(m,p).enter,4)
  assert.deepEqual(trace(m,{x:12,y:10})[0].points.slice(1,6),[9,8,7,6,6].map((y,i)=>({x:i===4?13:12,y})))
})
test('W03 机组、节点、共享硅炉及缺账',()=>{
  for(const [i,row] of rows.slice(2).entries()) {
    const m=project(row.record),g=m.power.generators
    assert.equal(m.branches.length,4)
    assert.equal(new Set(m.branches.map(b=>b.receiver)).size,3)
    assert.deepEqual(m.branches.slice(2).map(b=>[b.supplyRate.value,b.deliveredRate.value]),i?[[.7,.5],[.3,.3]]:[[.5,.5],[.5,.5]])
    assert.deepEqual(g.map(x=>[x.requiredCoalPerSec,x.availableCoalPerSec,x.stablePowerPerSec]),[[.5,.5,60],[.5,i?.3:.5,i?0:60]])
    if (i) assert.deepEqual(m.power.issues[0],{code:'INSUFFICIENT_COAL',subject:'generator-2-coal',status:'unmet'})
    assert.equal(m.checks.delivery,'unknown')
    assert.equal(m.objects.find(o=>o.x===9 && o.y===7).id,'node')
    assert.deepEqual(m.links.map(l=>l.to),['generator-1','generator-2','smelter'])
    assert.deepEqual([m.branches.reduce((n,b)=>n+b.newConstruction[0].amount,0),
      m.branches.reduce((n,b)=>n+b.additionalFootprintTiles,0),m.cost['item:copper'],m.area,m.allArea,m.allCost],[40,46,37,42,43,null])
  }
})
test('W04 失效与材料证据缺失，W08 规则更新',()=>{
  const r=structuredClone(rows[2].record)
  r.scenario.source.invalidatedRoutes=['smelter-coal@0']
  r.scenario.source.terrainEdits=[{x:1,y:11}]
  delete r.calls.adapter.result.routes.candidates[1].newConstruction
  const m=project(r)
  assert.equal(m.cost,null)
  assert.equal(m.branches[0].deliveredRate,undefined)
  assert.equal(m.paths.length,3)
  const c=cache()
  assert.notEqual(c.get(f.home,rows[0],'adapter'),c.get(f.home,rows[0],'adapter',2))
})

import {spawnSync} from 'node:child_process'
import {join} from 'node:path'
import {writeFileSync} from 'node:fs'
import {lab,readJson,childEnv} from '../../src/build.mjs'
import {readBatch} from '../server/records.mjs'
test('W04 实际自定义删沙、改矿记录',()=>{
  const file=join(f.root,'input.json')
  function cli(...args) {
    const c=spawnSync(process.execPath,[join(lab,'src','cli.mjs'),...args,'--build',f.build],
      {windowsHide:true,encoding:'utf8',env:{...childEnv(),INDUSTRIAL_LAB_HOME:f.home}})
    assert.equal(c.status,0,c.stderr)
    return JSON.parse(c.stdout.trim().split(/\r?\n/).at(-1))
  }
  cli('export','--suite','smoke','--case','silicon-positive','--full','--out',file)
  for (const mode of ['sand','ore']) {
    const doc=readJson(file)
    if (mode==='sand') doc.input.routes.splice(1,1)
    else {
      doc.input=rows[2].record.scenario.input
      doc.terrainEdits=[{x:1,y:11,oreName:null,oreHardness:null}]
    }
    writeFileSync(file,JSON.stringify(doc))
    const x=cli('run','--input',file)
    const data=readBatch(f.home,x.batch)
    const m=project(data.rows[0].record)
    assert.equal(m.hit,null)
    assert.notEqual(m.checks.inputs,'met')
    if (mode==='sand') assert.deepEqual(m.coverage.missing,['smelter-sand'])
    else assert.ok(m.branches.some(b=>b.stale && !b.deliveredRate))
  }
})
