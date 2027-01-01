import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const schema = JSON.parse(readFileSync(new URL('../schemas/industrial-observation-v1.schema.json', import.meta.url)))
const limit = 64 * 1024 ** 2
const check = (ok, reason) => { if (!ok) throw Error(reason) }

// 仅解释本合同使用的关键字。
function compile(s) {
  if (s.$ref) return compile(schema.$defs[s.$ref.split('/').at(-1)])
  if (s.anyOf) {
    const choices = s.anyOf.map(compile)
    return x => choices.some(test => test(x))
  }
  if (s.enum) return x => s.enum.includes(x)
  if ('const' in s) return x => x === s.const
  switch (s.type) {
    case 'null': return x => x === null
    case 'boolean': return x => typeof x === 'boolean'
    case 'integer': return x => Number.isSafeInteger(x) && x >= s.minimum && x <= s.maximum
    case 'string': {
      const re = new RegExp(s.pattern)
      return x => typeof x === 'string' && x.length <= s.maxLength && re.test(x)
    }
    case 'array': {
      const test = compile(s.items)
      return x => Array.isArray(x) && x.length >= s.minItems && x.length <= s.maxItems && x.every(test)
    }
    case 'object': {
      const fields = Object.entries(s.properties).map(([k, v]) => [k, compile(v)])
      assert.deepEqual(s.required, Object.keys(s.properties))
      assert.equal(s.additionalProperties, false)
      return x => x !== null && typeof x === 'object' && !Array.isArray(x) &&
        Object.keys(x).length === fields.length && fields.every(([k, test]) => Object.hasOwn(x, k) && test(x[k]))
    }
    default: throw Error('schema')
  }
}
const valid = compile(schema)
const canonical = x => JSON.stringify(x, (_, v) =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v)
const digest = body => createHash('sha256').update(canonical(body)).digest('hex')
const seal = body => ({ body, tail: { count: body.samples.length, sha256: digest(body), sealed: true } })

// 线上仅允许规范 ASCII，解析前限制嵌套和记录数，重编码拒绝重复键和有损数字。
function parse(bytes) {
  check(bytes.length <= limit, 'size')
  const raw = bytes.toString('latin1')
  check(!/[^ -~]|\\/.test(raw), 'text')
  let depth = 0, quoted = false, objects = 0
  const arrayCounts = []
  for (const c of raw) {
    if (c === '"') quoted = !quoted
    if (quoted) continue
    if (c === '[') arrayCounts[depth + 1] = 1
    if (c === '{') arrayCounts[depth + 1] = 0
    if (c === ',' && arrayCounts[depth]) check(++arrayCounts[depth] <= 120001, 'entries')
    if (c === '{') check(++objects <= 1500000, 'objects')
    if (c === '{' || c === '[') check(++depth <= 12, 'depth')
    if (c === '}' || c === ']') check(--depth >= 0, 'depth')
  }
  const p = JSON.parse(raw)
  check(valid(p), 'shape')
  check(raw === canonical(p), 'encoding')
  check(p.tail.count === p.body.samples.length && p.tail.sha256 === digest(p.body), 'tail')
  return p
}

// 统一以 2^-1074 tick 为整数单位，比较前绝不先相减两个浮点数。
const unit = 1n << 1074n
function time(p) {
  const bits = BigInt('0x' + p.tickBits)
  const value = Buffer.from(p.tickBits, 'hex').readDoubleBE()
  check(value >= 0 && value < 2 ** 53 - 72000 && !Object.is(value, -0) &&
    String(value) === p.tick && BigInt(p.update) <= 9223372036854775807n, 'clock')
  const exponent = Number(bits >> 52n)
  return exponent ? ((bits & ((1n << 52n) - 1n)) | (1n << 52n)) << BigInt(exponent - 1) : bits
}
const span = (a, b) => time(b) - time(a)
const steps = (a, b) => BigInt(b.update) - BigInt(a.update)
function interval(a, b, max) {
  const n = steps(a, b), d = span(a, b)
  check(n === 0n ? d === 0n : n > 0n && d > 0n && d <= n * max, 'sequence')
  return d
}
function minimum(rate, ticks) {
  const den = 60n * BigInt(rate.d) * unit
  return ((BigInt(rate.n) * ticks + den - 1n) / den).toString()
}
function boundary(a, b, s, warm, frame) {
  const p = s.previous, lo = s.peakStart, hi = s.peakEnd
  const threshold = (warm ? 1200n : 1800n) * unit
  const peak = span(lo, hi)
  check(s.continuous && steps(a, b) === BigInt(s.checked) && steps(p, b) === 1n &&
    steps(lo, hi) === 1n && peak > 0n && (!frame || peak <= 6n * unit), 'coverage')
  const d = interval(a, b, peak)
  interval(a, lo, peak)
  interval(hi, b, peak)
  interval(a, p, peak)
  interval(p, b, peak)
  if (steps(hi, b) === 0n) interval(lo, p, peak)
  else interval(hi, p, peak)
  check(frame ? span(a, p) < threshold && d >= threshold && d < threshold + 6n * unit
    : time(b) % unit === 0n && (warm ? d >= threshold : d === threshold), 'boundary')
  return d
}

function index(rows, key) {
  const byKey = new Map(rows.map(row => [row[key], row]))
  check(byKey.size === rows.length, 'duplicate')
  return byKey
}
const total = s => s.ordinary + s.inTransit + s.slots
const sum = values => values.reduce((a, b) => a + b, 0)
function topology(b) {
  const members = index(b.members, 'entity')
  check(new Set(b.members.map(m => m.x + ',' + m.y)).size === b.members.length, 'position')
  const pools = new Map()
  for (const m of b.members) {
    const prior = pools.get(m.pool)
    check(!prior || (prior.kind === 'core' && m.kind === 'core'), 'pool')
    pools.set(m.pool, m)
  }
  const edges = b.edges.map(e => {
    const from = members.get(e.from), to = members.get(e.to)
    check(from && to && from.pool !== to.pool && from.kind !== 'core', 'edge')
    return [from.pool, to.pool]
  })
  check(new Set(b.edges.map(e => e.from + e.to)).size === edges.length, 'duplicate')
  if (b.mode === 'daily') {
    const neighbors = new Map(b.members.map(m => [m.entity, new Set()]))
    for (const e of b.edges) {
      neighbors.get(e.from).add(e.to)
      neighbors.get(e.to).add(e.from)
    }
    check([...neighbors.values()].every(set => set.size <= 4), 'daily')
  }
  return { members, pools, edges }
}
function snapshot(row, graph, mode, initial) {
  const stocks = index(row.stocks, 'pool')
  for (const s of stocks.values()) {
    const m = graph.pools.get(s.pool)
    check(m && (m.kind !== 'core' || !s.inTransit) && s.ordinary <= s.capacity && (!s.slots || m.kind === 'bridge'), 'stock')
  }
  if (mode !== 'daily') check(stocks.size === graph.pools.size, 'coverage')
  for (const c of index(row.conditions, 'pool').values()) {
    check(stocks.has(c.pool) && (!c.slotsFull || stocks.get(c.pool).slots > 0) &&
      !(c.emptySource && c.waiting), 'condition')
  }
  for (const p of index(row.production, 'entity').values()) {
    check(['drill','factory'].includes(graph.members.get(p.entity)?.kind), 'source')
  }
  for (const f of index(row.flows, 'edge').values()) {
    check(graph.edges[f.edge] && (f.items === null) === (f.grade === 'unknown'), 'flow')
    const proofs = { direct: ['native','uniqueUpdate'], derived: ['balance'],
      estimate: ['model'], unknown: ['missing','multiple','interference','stale'] }
    check(proofs[f.grade].includes(f.proof) && (f.grade !== 'estimate' || mode === 'daily'), 'grade')
  }
  if (initial && mode !== 'daily') check(!row.flows.length && !row.production.length, 'initial')
  return stocks
}

// 已知交接先抵销，剩余边只有在节点方程能唯一解出时才接受推导值。
function balance(row, graph, prev, curr, formal) {
  const residual = new Map()
  for (const [k, s] of curr) {
    check(s.capacity === prev.get(k).capacity, 'replacement')
    residual.set(k, total(s) - total(prev.get(k)))
  }
  const add = (k, v) => residual.set(k, residual.get(k) + v)
  const sources = [...graph.members.values()].filter(m => ['drill','factory'].includes(m.kind))
  const covered = sources.length === row.production.length && graph.edges.length === row.flows.length
  const derived = row.flows.filter(f => f.grade === 'derived')
  check(covered, 'missing')
  const unknown = row.flows.some(f => f.grade === 'unknown')
  check(!unknown || (!formal && !derived.length), 'missing')
  for (const p of row.production) add(graph.members.get(p.entity).pool, -p.items)
  const pending = new Map([...curr.keys()].map(k => [k, new Set()]))
  function apply(f) {
    const [a, b] = graph.edges[f.edge]
    add(a, f.items)
    add(b, -f.items)
    pending.get(a).delete(f)
    pending.get(b).delete(f)
  }
  for (const f of row.flows) {
    if (f.grade === 'direct') apply(f)
    else for (const k of graph.edges[f.edge]) pending.get(k).add(f)
  }
  // 未知流量不能豁免整线守恒，也不能掩盖已完全观测节点的错误。
  if (unknown) {
    check(sum([...residual.values()]) === 0 &&
      [...residual].every(([k, v]) => pending.get(k).size || v === 0), 'balance')
    return
  }
  const queue = [...pending.keys()]
  while (queue.length) {
    const k = queue.pop(), set = pending.get(k)
    if (set.size !== 1) continue
    const [f] = set
    apply(f)
    queue.push(...graph.edges[f.edge])
  }
  check([...pending.values()].every(set => !set.size), 'multiple')
  check([...residual.values()].every(v => v === 0), 'balance')
}

function verify(p, size) {
  const b = p.body, c = b.context, rows = b.samples
  const formal = b.mode === 'formal', daily = b.mode === 'daily'
  check(b.complete === !b.firstError, 'firstError')
  if (b.firstError) time(b.firstError.at)
  check(b.complete, 'incomplete')
  check(formal ? ['frame','exact'].includes(b.clock) && c.anchor === 'B0' && b.target &&
    rows.length === 5 && b.segments.length === 4 && b.windows.length === 3 && c.identity && c.basis
    : !b.windows.length && !b.segments.length && (daily ? b.clock === 'sparse' && c.anchor === 'selection'
      : b.clock === 'native' && ['start','jam'].includes(c.anchor)), 'mode')
  const variants = { boards: ['ranking','target','throughput','economy','utilization'],
    parent: ['materials','C','L','CL'], single: ['none','fixed'] }[c.experiment]
  check(c.allowed === variants[0] && variants.slice(1).includes(c.variant), 'experiment')
  if (c.experiment === 'parent') check(['copper','lead'].includes(c.material) &&
    (c.variant === 'CL' || c.variant === (c.material === 'copper' ? 'C' : 'L')), 'projection')
  if (formal && c.experiment === 'boards') {
    check(c.variant === 'target' ? BigInt(b.target.n) >= BigInt(b.target.d)
      : BigInt(b.target.n) === BigInt(b.target.d), 'target')
  }
  if (daily) check(size <= 65536 && rows.length <= 60 && b.members.length <= 256 &&
    b.edges.length <= 1024 && rows.every(r => r.stocks.length <= 32 && r.flows.length <= 128), 'daily')
  const graph = topology(b)
  const cores = [...graph.pools.values()].filter(m => m.kind === 'core')
  if (formal) check(cores.length === 1 && graph.edges.length && b.members.some(m =>
    ['drill','factory'].includes(m.kind)), 'core')
  const duration = span(rows[0].at, rows.at(-1).at)
  if (formal) check(duration <= 72000n * unit && steps(rows[0].at, rows.at(-1).at) <= 120000n, 'timeout')
  if (b.mode === 'deep') check(rows.length >= 2 && duration <= 7200n * unit &&
    b.wallMs <= 600000 && b.queueBytes <= 8 * 1024 ** 2, 'budget')
  let prev
  const results = []
  for (const [i, r] of rows.entries()) {
    check(r.seq === i && r.clean && r.ownership, 'invalidated')
    const curr = snapshot(r, graph, b.mode, !i)
    if (i) {
      const a = rows[i - 1].at
      check(steps(a, r.at) > 0n && span(a, r.at) > 0n, 'sequence')
      if (b.mode === 'deep') check(steps(a, r.at) === 1n, 'gap')
      if (!daily) balance(r, graph, prev, curr, formal)
      if (formal) {
        const s = b.segments[i - 1]
        const d = boundary(a, r.at, s, i === 1, b.clock === 'frame')
        check(s.running && s.supplied && s.unblocked, 'operating')
        if (i > 1) {
          const k = cores[0].pool
          const received = curr.get(k).ordinary - prev.get(k).ordinary
          const gross = sum(r.production.map(x => x.items))
          const required = minimum(b.target, d)
          const met = BigInt(received) >= BigInt(required)
          const w = { start: i - 2, end: i - 1, received, gross, minimum: required, met }
          check(canonical(w) === canonical(b.windows[i - 2]), 'window')
          results.push({ ...w, rate: Number(received) * 60 / (Number(d >> 1022n) / 2 ** 52) })
        }
      }
    }
    prev = curr
  }
  return { complete: true, windows: results, targetMet: formal ? results.every(w => w.met) : null,
    official: false }
}

export function inspect(bytes) {
  const p = parse(bytes)
  return verify(p, bytes.length)
}

// 信任由调用者在包外绑定到具体摘要。此函数只判断比较资格，不签发成绩。
export function compare(left, right, trusted = new Set()) {
  const [p, q] = [left, right].map(bytes => {
    const pkg = parse(bytes)
    verify(pkg, bytes.length)
    return pkg
  })
  const a = p.body, b = q.body, x = a.context, y = b.context
  const locate = x.scene === y.scene
  const align = a.mode !== 'daily' && a.mode === b.mode && x.anchor === y.anchor
  // 同世界直接核别名，跨局按受信映射和实际位置、方向、连边核对。
  function layout(v) {
    const locations = new Map(v.members.map(m => [m.entity, [m.x, m.y]]))
    const members = v.members.map(m => canonical(x.instance === y.instance && x.world === y.world
      ? m : [m.x, m.y, m.kind, m.direction])).sort()
    const edges = v.edges.map(e => canonical([locations.get(e.from), locations.get(e.to)])).sort()
    return canonical({ members, edges })
  }
  const differentWinner = x.experiment === 'boards' && x.variant !== y.variant
  const comparable = locate && align && a.mode === 'formal' && a.clock === b.clock &&
    [p,q].every(v => v.body.source === 'measured' && trusted.has(v.tail.sha256)) &&
    x.capture !== y.capture && x.experiment === y.experiment && x.load === y.load &&
    x.material === y.material && x.basis === y.basis && x.identity === y.identity &&
    (differentWinner || (x.topology === y.topology && layout(a) === layout(b))) &&
    (x.experiment !== 'single' || x.scope === y.scope)
  return { locate, align, comparable }
}

// 条件属于 (前帧, 当前帧]。缺任一帧证据，不用剩余帧重归一化。
export function diagnose(bytes, pool) {
  const p = parse(bytes)
  verify(p, bytes.length)
  if (p.body.mode !== 'deep') return null
  const rows = p.body.samples, windows = []
  let start = rows[0].at, lengths = {}
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i], c = row.conditions.find(v => v.pool === pool)
    if (!c) return null
    const stock = row.stocks.find(v => v.pool === pool)
    const flags = {
      backlog: stock.ordinary * 10 >= stock.capacity * 9 && c.blocked,
      receiving: c.waiting && (c.receiverFull || c.refused) && c.downstreamOpen,
      pressure: c.refused && !c.downstreamOpen,
      shortage: c.emptySource && c.channelOpen,
      waitingFull: c.waiting && c.slotsFull
    }
    const delta = span(rows[i - 1].at, row.at)
    for (const [key, flag] of Object.entries(flags)) lengths[key] = (lengths[key] ?? 0n) + (flag ? delta : 0n)
    const d = span(start, row.at)
    if (d < 600n * unit) continue
    windows.push(Object.fromEntries(Object.entries(lengths).map(([k, v]) => [k, v * 10n >= d * 9n])))
    if (windows.length === 2) return windows
    start = row.at
    lengths = {}
  }
  return null
}

function selftest() {
  const f = JSON.parse(readFileSync(new URL('../evaluation/fixtures/industrial-observation-v1.json', import.meta.url)))
  assert.deepEqual([f.formal.body.source, f.deep.body.source, f.daily.body.source], Array(3).fill('sample'))
  const { measured: m, derived: d } = f.historical
  assert.deepEqual([f.historical.source, f.historical.formalEvidence, m.perWindow.length,
    m.drills, m.belts, d.layoutBridges, m.gross, m.received, m.bufferChange],
    ['history', null, 10, 29, 159, 2, 812, 786, 26])
  assert.deepEqual([d.layoutDrills, d.layoutBelts, d.sum, d.residual],
    [m.drills, m.belts, sum(m.perWindow), m.gross - m.received])
  assert.equal(d.sum, sum(Object.values(m.inputs)))
  assert.equal(d.sum, m.received)
  assert.equal(d.residual, m.bufferChange)
  const wire = p => Buffer.from(canonical(p))
  const encode = body => wire(seal(body))
  assert.deepEqual(m.perWindow, [78,77,77,80,79,77,80,77,80,81])
  assert.deepEqual(m.inputs, { west:276, east:475, north:35 })
  const formal = wire(f.formal), deep = wire(f.deep), daily = wire(f.daily)
  const result = inspect(formal)
  assert.deepEqual(result.windows.map(w => [w.minimum, w.met]), [['180',true],['181',false],['180',true]])
  assert(result.complete && !result.targetMet && !result.official)
  for (const input of [daily, deep]) assert.equal(inspect(input).targetMet, null)
  const pool = f.deep.body.members[1].pool
  assert.equal(diagnose(deep, pool), null)
  function point(t, update = t) {
    const v = Buffer.alloc(8)
    v.writeDoubleBE(t)
    return { tick: String(t), tickBits: v.toString('hex'), update: String(update) }
  }
  for (const [start, sign] of [[1200.2,-1], [1200.3,1], [1200.25,0]]) {
    const diff = span(point(start, 0), point(Number('3000.' + String(start).split('.')[1]), 1)) - 1800n * unit
    assert.equal(diff === 0n ? 0 : diff > 0n ? 1 : -1, sign)
  }
  assert.equal(minimum({ n:'300239975158033', d:'1' }, 1802n * unit), '9017207253912925')
  const exact = structuredClone(f.formal.body)
  exact.clock = 'exact'
  for (let i = 3; i <= 4; i++) {
    const t = 1200 + (i - 1) * 1800
    exact.samples[i].at = point(t)
    Object.assign(exact.segments[i - 1], { previous: point(t - 1), peakStart: point(t - 1800),
      peakEnd: point(t - 1799), checked: 1800 })
  }
  Object.assign(exact.windows[1], { minimum: '180', met: true })
  assert(inspect(encode(exact)).targetMet)
  let rejected = 0
  function reject(bytes, reason) {
    assert.throws(() => inspect(bytes), e => e.message === reason)
    rejected++
  }
  function bad(pkg, reason, mutate) {
    const b = structuredClone(pkg.body)
    mutate(b)
    reject(encode(b), reason)
  }
  for (const [reason, mutate] of [
    ['shape', b => b.version++], ['shape', b => b.units.rate = 'items/min'],
    ['shape', b => b.context.owner = '<script>'], ['shape', b => b.path = '../file'],
    ['shape', b => b.context.line = 'https://example.invalid'],
    ['shape', b => b.target.n = '0'], ['mode', b => b.context.identity = null],
    ['invalidated', b => b.samples[1].clean = false], ['invalidated', b => b.samples[1].ownership = false],
    ['invalidated', b => b.samples[2].seq--], ['clock', b => b.samples[1].at.tick = '1201'],
    ['coverage', b => b.segments[1].checked--], ['coverage', b => b.segments[1].continuous = false],
    ['coverage', b => b.segments[1].previous.update = '2998'],
    ['coverage', b => b.segments[1].peakEnd = point(1206.1, 1201)],
    ['boundary', b => b.clock = 'exact'], ['operating', b => b.segments[2].running = false],
    ['window', b => b.windows[1].met = true], ['window', b => b.windows[1].minimum = '180'],
    ['balance', b => b.samples[2].stocks[2].ordinary++], ['duplicate', b => b.members.push(b.members[0])],
    ['missing', b => b.samples[2].flows.pop()], ['grade', b => b.samples[2].flows[0].proof = 'model'],
    ['firstError', b => b.complete = false]
  ]) bad(f.formal, reason, mutate)
  for (const [reason, mutate] of [
    ['missing', b => b.samples[1].flows.pop()],
    ['stock', b => b.samples[1].stocks[2].inTransit++],
    ['gap', b => b.samples[2].at.update = '103'], ['sequence', b => b.samples[2].at = point(1,102)],
    ['budget', b => b.queueBytes = 8388609], ['budget', b => b.wallMs = 600001],
    ['budget', b => b.samples[2].at = point(7201,102)], ['balance', b => b.samples[1].stocks[1].slots++],
    ['incomplete', b => {
      b.complete = false
      b.firstError = { reason:'write', at:b.samples[2].at, entity:null, before:null, after:null }
    }]
  ]) bad(f.deep, reason, mutate)
  reject(wire({ body: f.deep.body }), 'shape')
  reject(wire({ ...f.deep, tail: { ...f.deep.tail, count: 2 } }), 'tail')
  reject(wire({ ...f.deep, tail: { ...f.deep.tail, sealed: false } }), 'shape')
  reject(Buffer.from(deep.toString().replace('"known"', '"unknown"')), 'tail')
  reject(Buffer.from('{"body":null,' + deep.toString().slice(1)), 'encoding')
  reject(Buffer.from('['.repeat(13)), 'depth')
  reject(Buffer.from('[' + '0,'.repeat(120001) + '0]'), 'entries')
  reject(Buffer.alloc(limit + 1), 'size')
  reject(Buffer.from([0xff]), 'text')
  const ambiguous = structuredClone(f.deep.body)
  ambiguous.edges.push({ from: ambiguous.members[0].entity, to: ambiguous.members[2].entity })
  for (const r of ambiguous.samples.slice(1)) {
    Object.assign(r.flows[0], { grade:'derived', proof:'balance' })
    r.flows.push({ edge:2, items:0, grade:'derived', proof:'balance' })
  }
  reject(encode(ambiguous), 'multiple')
  for (const r of ambiguous.samples.slice(1)) {
    for (const flow of r.flows) Object.assign(flow, { grade:'unknown', items:null, proof:'multiple' })
  }
  assert(inspect(encode(ambiguous)).complete)
  const damaged = structuredClone(ambiguous)
  damaged.samples[2].stocks[2].ordinary++
  reject(encode(damaged), 'balance')
  const trace = structuredClone(f.deep.body)
  trace.samples = [trace.samples[0]]
  for (let i = 1; i <= 400; i++) {
    const r = structuredClone(f.deep.body.samples[1])
    r.seq = i
    r.at = point(i * 3, 100 + i)
    r.stocks[2].ordinary = i
    r.stocks[1].slots = 1
    r.production[0].items = r.flows[0].items = i === 1 ? 2 : 1
    r.conditions[0].waiting = i <= 180 || (i > 200 && i <= 379)
    trace.samples.push(r)
  }
  assert.deepEqual(diagnose(encode(trace), pool).map(x => x.waitingFull), [true,false])
  // 180 帧仍为真，但其中一帧缩短，实际加权时长低于九成。
  trace.samples[180].at = point(539, 280)
  assert.equal(diagnose(encode(trace), pool)[0].waitingFull, false)
  trace.samples[1].conditions = []
  assert.equal(diagnose(encode(trace), pool), null)
  assert.deepEqual(compare(formal, deep), { locate:true, align:false, comparable:false })
  assert(!compare(formal, formal).comparable)
  const a = structuredClone(f.formal.body)
  a.source = 'measured'
  const b = structuredClone(a)
  b.context.capture = '1'.repeat(16)
  const pair = v => compare(encode(a), encode(v), new Set([digest(a),digest(v)]))
  assert(!compare(encode(a), encode(b)).comparable)
  assert(pair(b).comparable)
  const replaced = structuredClone(b)
  replaced.members[1].entity = '9'.repeat(16)
  replaced.edges[0].to = replaced.edges[1].from = replaced.members[1].entity
  assert(!pair(replaced).comparable)
  const late = structuredClone(f.formal.body)
  late.segments[2].previous = point(4800, 4800)
  reject(encode(late), 'boundary')
  const six = structuredClone(f.formal.body)
  six.segments[1].peakEnd = point(1206, 1201)
  assert(inspect(encode(six)).complete)
  for (const field of ['identity','basis','scene','load']) {
    const other = structuredClone(b)
    other.context[field] = '0'.repeat(64)
    assert(!pair(other).comparable)
  }
  assert(!pair({ ...exact, source:'measured', context:b.context }).comparable)
  console.log(JSON.stringify({ history: d.sum, ...result, rejected, selftest:'PASS' }))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  if (args.length === 1 && args[0] === '--selftest') selftest()
  else if (args.length === 2 && args[0] === '--file') {
    try {
      const stat = statSync(args[1])
      check(stat.isFile() && stat.size <= limit, 'size')
      console.log(JSON.stringify(inspect(readFileSync(args[1]))))
    } catch {
      console.error('REJECTED')
      process.exitCode = 1
    }
  } else {
    console.error('Usage: --selftest | --file <package>')
    process.exitCode = 2
  }
}
