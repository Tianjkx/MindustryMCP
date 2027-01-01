import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { digest, regular, readJson } from '../../src/build.mjs'
import { attemptName, batchDir, loadBatch, loadAttempt, summarize } from '../../src/report.mjs'

export function fail(status, message) {
  throw Object.assign(new Error(message), {status})
}
const check = ok => { if (!ok) fail(422, '清单、状态或原件不一致') }
const smoke = ['copper-positive','copper-negative','silicon-positive','silicon-negative']
const progress = ['pending','running','not_run']
const normal = status => ['completed','mismatch'].includes(status)
export const validId = id => /^[a-f0-9]{24}$/.test(id)
const hash = s => /^[a-f0-9]{64}$/.test(s)

function validate(m, s) {
  const ids = m.tasks.map(t => t.id)
  check(m.version === '1.0' && hash(m.build.id) && hash(m.suiteDigest) && m.config &&
    new Set(ids).size === ids.length && ['smoke','custom'].includes(m.suite))
  if (m.parent) check(validId(m.parent.batch) && ids.length === 1 && ids[0] === m.parent.caseId)
  if (m.suite === 'smoke') check(m.parent ? smoke.includes(ids[0]) : digest(ids)===digest(smoke))
  else check(ids.length===1)
  for (const [i,row] of s.tasks.entries()) {
    check(m.suite === 'custom' ? m.tasks[i].expected === null : !!m.tasks[i].expected)
    check([...progress,'completed','mismatch','failed','cancelled'].includes(row.status))
    check(row.attempts === Number(!['pending','not_run'].includes(row.status)))
    if (progress.includes(row.status)) check(!row.recordDigest && row.hit == null && row.inputs==null && row.delivery==null)
    else if (normal(row.status)) check((m.suite==='custom' ? row.hit===null && row.status==='completed' : row.hit===(row.status==='completed')) &&
      ['met','unmet','unknown','invalid'].includes(row.inputs) && ['met','unmet','unknown'].includes(row.delivery))
    else check(row.hit===null && row.inputs==null && row.delivery==null)
  }
  if (s.status === 'running') return check(s.exitCode == null && !s.summary && s.tasks.filter(t=>t.status==='running').length<=1)
  check(!s.tasks.some(t => ['pending','running'].includes(t.status)))
  check(digest(s.summary) === digest(summarize(s.tasks)))
  const code = s.fatal ? 2 : s.status === 'cancelled' ? 3 : Number(s.tasks.some(t => t.status !== 'completed'))
  check(s.status === ['completed','failed','invalid','cancelled'][code] && s.exitCode === code)
}

function original(dir,m,row,i) {
  const task = m.tasks[i]
  // 先核验原件归属，再将状态冲突提升为整批错误。
  const file = regular(attemptName(dir,i))
  const raw = readJson(file)
  check(digest(raw) === row.recordDigest)
  const r = loadAttempt(dir,{...row,status:raw.status},i)
  check(r.batch === m.batch && r.build === m.build.id && digest(r.config) === digest(m.config)
    && digest(r.expected) === task.expectedDigest && r.calls && Array.isArray(r.differences))
  if (r.scenario) {
    const {input,source,inputDigest} = r.scenario
    check(input && inputDigest === digest({input,terrainEdits:source.terrainEdits}))
    for (const [key,c] of Object.entries(r.calls)) {
      check(['direct','adapter'].includes(key) && c.route === key)
      if (c.result) check(c.build === r.build && c.inputDigest === inputDigest && c.scenarioDigest === digest(r.scenario))
    }
  } else check(r.failure?.phase === 'input' && r.status === 'failed')
  if (normal(r.status)) {
    const bounds=r.scenario?.input?.snapshot?.bounds
    check(bounds && ['x','y','width','height'].every(k=>Number.isSafeInteger(bounds[k])) && bounds.width>0 && bounds.height>0)
    check(r.differences.every(d=>typeof d?.path==='string'))
    check(m.suite==='custom' ? r.hit===null : typeof r.hit==='boolean')
    check(r.scenario && r.calls.adapter?.result && (m.suite === 'custom' ? !r.calls.direct : r.calls.direct?.result))
  } else check(['failed','cancelled'].includes(r.status) && r.hit===null)
  return r
}

function collect({dir,manifest:m,state:s}) {
  validate(m,s)
  const rows = s.tasks.map((row,i) => {
    const {id,status} = row
    if (progress.includes(status)) return {id,status}
    let r
    try { r = original(dir,m,row,i) }
    catch { return {id,status:'damaged',diagnostic:'原件缺失、摘要、归属或调用不完整'} }
    check(row.status === r.status && row.hit === r.hit)
    if (!normal(status)) return {id,status,phase:r.failure?.phase,verified:true}
    const a = r.calls.adapter.result
    check((m.suite === 'custom' ? r.hit === null && status === 'completed' : r.hit === (status === 'completed'))
      && ['inputs','delivery'].every(k => row[k] === (a.checks?.[k] ?? 'unknown')))
    return {id,status,verified:true,hit:r.hit,inputs:row.inputs,delivery:row.delivery,
      conflict:r.differences.some(d => !d.path.startsWith('$.expected')),record:r,recordDigest:row.recordDigest}
  })
  return {batch:m.batch,build:m.build.id,configDigest:digest(m.config),suite:m.suite,status:s.status,
    total:rows.length,verified:rows.filter(r=>r.verified).length,rows}
}

export function readBatch(home,id,afterRead) {
  if (!validId(id)) fail(400,'批次编号无效')
  try {
    if (!existsSync(home)) fail(404,'数据根不存在')
    regular(home,true)
    const batches=join(home,'batches')
    if (!existsSync(batches) || !existsSync(join(regular(batches,true),id))) fail(404,'批次不存在')
    const dir = batchDir(home,id)
    const stamp = () => digest(['state','manifest'].map(name=>readJson(regular(join(dir,name+'.json')))))
    for (let n=0;n<3;n++) {
      const before = stamp()
      let result, error
      try { result = collect(loadBatch(home,id)) } catch (e) { error=e }
      afterRead?.()
      if (before !== stamp()) continue
      if (error) throw error
      return result
    }
    fail(409,'正在更新，请重试')
  } catch (e) {
    if ([404,409].includes(e.status)) throw e
    fail(422,'清单或状态不可信，仅可诊断')
  }
}
