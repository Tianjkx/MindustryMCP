import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {writeFileSync,readFileSync,mkdtempSync} from 'node:fs'
import {cpus,totalmem,freemem} from 'node:os'
import {join} from 'node:path'
import {channel,evidence,synthetic} from './fixtures.mjs'
import {project} from '../server/view-model.mjs'
import {serve} from '../server/main.mjs'
import {digest,sha} from '../../src/build.mjs'

const p95=values=>values.toSorted((a,b)=>a-b)[Math.ceil(.95*values.length)-1]
const gaps=times=>times.slice(1).map((t,i)=>t-times[i])
const summarize=frames=>p95(gaps(frames.map(f=>f.time)))
for(const shift of [0,16]) assert.equal(summarize([0,32,64].map(t=>({time:t+shift}))),32)
const seed=Number(process.argv[process.argv.indexOf('--seed')+1])
assert.equal(seed,93098)
const out=mkdtempSync(join(evidence,'perf-'))
console.log(out)
const save=(name,obj)=>writeFileSync(join(out,name+'.json'),JSON.stringify(obj))
const report={seed,version:1,kind:'合成性能样本 · 仅测绘制',node:process.version,cpu:cpus()[0].model,
  totalmem:totalmem(),free:freemem(),build:sha(readFileSync('dist/index.html')),groups:[],errors:[]}
const batch='1'.repeat(24)
const app=await serve({home:out,batch})
let browser,session,children=[]
const memory=async cdp=>{
  const processes=(await session.send('SystemInfo.getProcessInfo')).processInfo
  children=[...new Set([...children,...processes.map(p=>p.id)])]
  return {node:process.memoryUsage().rss,free:freemem(),processes,
    ...cdp && {...await cdp.send('Memory.getDOMCounters'),...await cdp.send('Runtime.getHeapUsage')}}
}
function alive(pid) {try{process.kill(pid,0);return true}catch{return false}}

// 每次更新均走正式指针或滚轮处理器，双图完成绘制后才由 mapdraw 记样。
async function motion(kind) {
  const host=document.querySelector('.map'),rect=host.getBoundingClientRect()
  const frames=[[],[]],next=()=>new Promise(resolve=>requestAnimationFrame(resolve))
  let interrupted=false
  const collect=e=>frames[e.detail.n].push(e.detail)
  document.addEventListener('mapdraw',collect)
  const start=performance.now()
  let n=0
  do {
    if (document.hidden || !document.hasFocus()) interrupted=true
    const x=rect.x+rect.width/2,y=rect.y+rect.height/2
    if (kind==='drag') host.dispatchEvent(new PointerEvent('pointermove',{clientX:x+Math.sin(n*.027)*rect.width*.28,clientY:y+Math.cos(n*.027)*30,buttons:1}))
    else host.dispatchEvent(new WheelEvent('wheel',{clientX:x,clientY:y,deltaY:n%120<60?-9:9,cancelable:true}))
    n++
    await next()
  } while(performance.now()-start<10100)
  const end=performance.now()
  document.removeEventListener('mapdraw',collect)
  return {frames,start,end,n,interrupted}
}
async function group(width) {
  const group={width,rounds:[],switches:[],samples:[],pass:true}
  report.groups.push(group)
  const page=await browser.newPage({viewport:null})
  const cdp=await page.context().newCDPSession(page)
  page.setDefaultTimeout(15000)
  page.on('pageerror',e=>group.error=e.message)
  page.on('console',e=>{if (e.type()==='error') group.error=e.text()})
  try {
    const cases=[0,1].map(i=>{
      const model=project(synthetic(width,i,seed))
      const sample={digest:digest(model),bounds:model.bounds,paths:model.paths.length,links:model.links.length,
        positions:model.objects.filter(o=>o.block!=='conveyor').map(o=>[o.id,o.x,o.y]),
        belts:model.objects.filter(o=>o.block==='conveyor').length,ore:model.tiles.filter(t=>t.oreName).length,limits:model.limits.length}
      group.samples.push(sample)
      assert.equal(sample.belts,width===64?768:width===256?960:49152)
      assert.equal(sample.ore,width*model.bounds.height/8)
      assert.ok(model.paths.every(p=>!p.broken))
      return JSON.stringify({adapter:model,recordDigest:sample.digest})
    })
    const rows=[0,1].map(i=>({id:'sample-'+i,recordDigest:group.samples[i].digest}))
    await page.route('**/api/v1/batches/**',r=>{
      const path=new URL(r.request().url()).pathname
      return r.fulfill({contentType:'application/json',body:path.endsWith(batch)?
        JSON.stringify({batch,rows,total:2,verified:2,build:report.build,suite:report.kind}):cases[Number(path.at(-1))]})
    })
    await page.addInitScript(()=>{
      window.draws=[]
      document.addEventListener('mapdraw',e=>{window.draws[e.detail.n]=e.detail})
      document.addEventListener('pointerdown',e=>{
        if (!e.target.closest('.map')) return
        window.clickStart=performance.now()
        window.latency=null
      },true)
      document.addEventListener('mapdraw',e=>{
        if (e.detail.n===1 && window.clickStart && window.draws.every(d=>d.focus && d.time>=window.clickStart)) {
          const start=window.clickStart
          window.clickStart=0
          requestAnimationFrame(()=>window.latency=performance.now()-start)
        }
      })
    })
    await page.goto(app.url)
    const ready=()=>page.waitForFunction(()=>document.querySelectorAll('.map[data-zoom] canvas').length===2)
    await ready()
    group.display=await page.evaluate(()=>({dpr:devicePixelRatio,screen:[screen.width,screen.height],
      window:[outerWidth,outerHeight],css:[innerWidth,innerHeight],scale:visualViewport.scale,draws:window.draws}))
    const host=page.locator('.map').first()
    await host.scrollIntoViewIfNeeded()
    const rect=await host.boundingBox()
    group.display.physical=[group.display.window[0]*group.display.dpr,group.display.window[1]*group.display.dpr]
    group.display.hz=await page.evaluate(async()=>{
      const ts=[]
      for(let i=0;i<90;i++) ts.push(await new Promise(ok=>requestAnimationFrame(ok)))
      return 89000/(ts.at(-1)-ts[0])
    })
    group.rect=rect
    const fit=async()=>{
      await page.getByText('适应画面',{exact:true}).click()
      await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok()))))
    }
    const hit=async i=>{
      const x=5+i%20,y=1
      const target=await page.evaluate(({x,y})=>{
        const c=window.draws[0].camera,b=document.querySelector('.map').getBoundingClientRect()
        return {x:b.x+c.left+(x+.5)*c.z,y:b.y+c.top+(c.height-y-.5)*c.z,c,top:b.top,left:b.left}
      },{x,y})
      await page.mouse.click(target.x,target.y)
      await page.waitForFunction(()=>window.latency!=null)
      const sample=await page.evaluate(()=>({ms:window.latency,focus:window.draws.map(d=>d.focus),active:!document.hidden && document.hasFocus()}))
      Object.assign(sample,{target,expected:[x,y]})
      if (sample.focus.some(k=>k!==x+','+y) || !sample.active) save(width+'-miss',sample)
      assert.deepEqual(sample.focus,[x+','+y,x+','+y])
      assert.ok(sample.active)
      return sample
    }
    assert.ok(group.display.draws.length===2 && group.display.draws.every(d=>d.count>0))
    if (width===512) {
      await page.screenshot({path:join(out,'explore.png')})
      return
    }
    await hit(0)
    assert.ok(await page.locator('.map canvas').evaluateAll(nodes=>nodes.length===2 && nodes.every(canvas=>{
      const data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
      let hot=0,warning=0
      for(let i=0;i<data.length;i+=4) {
        if(data[i]>245 && data[i+1]>210 && data[i+2]<140) hot++
        if(data[i]>220 && data[i+1]<165 && data[i+2]<130) warning++
      }
      return hot>50 && warning>5
    })))
    await page.screenshot({path:join(out,width+'.png')})
    await page.waitForTimeout(5000)
    for (let round=1;round<=3;round++) {
      const stats={round}
      group.rounds.push(stats)
      for(const kind of ['drag','zoom']) {
        await fit()
        await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2)
        if (kind==='drag') await page.mouse.down()
        const data=await page.evaluate(motion,kind)
        if (kind==='drag') await page.mouse.up()
        save([width,round,kind].join('-'),data)
        stats[kind]=data.frames.map(frames=>{
          const startWait=frames[0]?.time-data.start,endWait=data.end-frames.at(-1)?.time
          const span=frames.at(-1)?.time-frames[0]?.time
          const ms=summarize(frames)
          const pass=!data.interrupted && frames.length===data.n && span>=10000 && startWait<=100 && endWait<=100 &&
            frames.every((f,i)=>f.count>0 && (!i || f.seq>frames[i-1].seq)) && ms<=20
          group.pass &&= pass
          return {n:frames.length,startWait,endWait,span,p95:ms,pass}
        })
      }
      await fit()
      const clicks=[]
      for(let i=0;i<100;i++) {
        clicks.push(await hit(i))
        save(width+'-'+round+'-click',clicks)
      }
      stats.click=p95(clicks.map(c=>c.ms))
      group.pass &&= stats.click<=100
      console.log(width,JSON.stringify(stats))
      save('report',report)
    }
    const sample=async()=>{
      await cdp.send('HeapProfiler.collectGarbage')
      const counters=await memory(cdp)
      counters.canvas=await page.locator('canvas').count()
      assert.equal(counters.canvas,2)
      return counters
    }
    group.before=await sample()
    for(let i=0;i<30;i++) {
      await page.locator('.row').nth(i%2).getByText('右',{exact:true}).click()
      await ready()
      await page.waitForFunction(i=>document.querySelectorAll('h2')[1].textContent==='sample-'+i,i%2)
      group.switches.push(await sample())
    }
    group.after=group.switches.at(-1)
    group.peak=Math.max(...group.switches.map(m=>m.usedSize))
    assert.ok(group.after.jsEventListeners<=group.before.jsEventListeners+2)
    assert.ok(!group.switches.every((m,i,a)=>!i || m.usedSize>a[i-1].usedSize))
  } catch(e) {
    group.pass=false
    group.error=e.message.replace(/#[a-f0-9]{64}/g,'#redacted').slice(0,500)
  } finally {
    await page.goto('about:blank')
    await cdp.send('HeapProfiler.collectGarbage')
    group.unloaded={...await memory(cdp),canvas:await page.locator('canvas').count()}
    await page.close()
    group.closed=await memory()
    if (group.error) group.pass=false
    console.log(width,group.pass,group.error)
    save('report',report)
  }
}
try {
  browser=await chromium.launch({channel:channel(),headless:false,args:['--start-maximized']})
  report.browser=browser.version()
  session=await browser.newBrowserCDPSession()
  const {gpu}=await session.send('SystemInfo.getInfo')
  report.gpu={devices:gpu.devices,features:gpu.featureStatus}
  for (const width of [64,256,512]) await group(width)
  if (report.groups.slice(0,2).some(g=>!g.pass)) process.exitCode=1
} finally {
  await browser?.close()
  await app.close()
  report.shutdown=[]
  for(let second=1;second<=10;second++) {
    await new Promise(ok=>setTimeout(ok,1000))
    report.stopped={second,node:process.memoryUsage().rss,children:children.filter(alive)}
    report.shutdown.push(report.stopped)
    if (!report.stopped.children.length) break
  }
  save('report',report)
  if (report.stopped.children.length) process.exitCode=1
}
