import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {serve} from '../server/main.mjs'
import {fixture,channel,evidence,snapshot} from './fixtures.mjs'
import {join} from 'node:path'
import {rmSync} from 'node:fs'

const f=fixture(), errors=[]
const services=[]
let browser
try {
  browser=await chromium.launch({channel:channel()})
  console.log(browser.version())
  const page=await browser.newPage({viewport:{width:1480,height:1030}})
  page.setDefaultTimeout(6000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if (m.type()==='error' && !m.text().includes('422')) errors.push(m.text())})
  page.on('requestfailed',r=>{if (!r.failure().errorText.includes('ABORTED')) errors.push(r.failure().errorText)})
  const open=async x=>{
    const app=await serve(x)
    services.push(app)
    await page.route('**/*',async route=>{
      const u=new URL(route.request().url())
      if (u.origin!==app.origin) { errors.push(u.hostname);return route.abort() }
      return route.continue()
    })
    await page.goto(app.url)
    await page.waitForFunction(()=>!location.hash)
  }
  const before=snapshot(f.home)
  await open(f)
  const maps=page.locator('.map'),right=maps.nth(1),body=page.locator('body')
  const ready=async()=>page.waitForFunction(()=>document.querySelectorAll('.map[data-zoom] canvas').length===2)
  await ready()
  const text=async s=>page.getByText(s,{exact:false}).first().waitFor()
  const click=async s=>page.getByRole('button',{name:s,exact:true}).click()
  const painted=async highlight=>assert.ok(await maps.evaluateAll((els,hot)=>els.every(el=>{
    const canvas=el.querySelector('canvas')
    const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
    let count=0
    for(let i=0;i<pixels.length;i+=4) if (hot?pixels[i]>245 && pixels[i+1]>230 && pixels[i+2]<135:pixels[i+1]>130) count++
    return count>25
  }),highlight))
  await painted(false)
  await page.screenshot({path:join(evidence,'copper.png'),fullPage:true})
  const point=async(x,y)=>{
    const b=await right.boundingBox(),z=Number(await right.getAttribute('data-zoom'))
    return [b.x+b.width/2+(x-9)*z,b.y+b.height/2+(7-y)*z]
  }
  await page.mouse.click(...await point(12,6))
  await text('意向 6 · 容量 4 · 分配 4')
  await page.waitForFunction(()=>document.querySelectorAll('[data-focus="12,6"]').length===2)
  await painted(true)
  await page.mouse.click(...await point(12,10))
  await text('12,9 → 12,8')
  await page.mouse.move(...await point(9,7))
  const z=await right.getAttribute('data-zoom')
  await page.mouse.wheel(0,-180)
  await page.waitForFunction(z=>[...document.querySelectorAll('.map')].every(e=>+e.dataset.zoom>+z),z)
  await page.mouse.click(...await point(12,6))
  await text('意向 6 · 容量 4')
  await page.keyboard.down('Shift')
  await page.mouse.move(...await point(11,6))
  await page.mouse.down()
  await page.mouse.move(...await point(14,6),{steps:5})
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await text('占地 4 格')
  await page.keyboard.press('Escape')
  await page.mouse.move(...await point(12,6))
  await page.mouse.down()
  await page.mouse.move(...await point(13,6),{steps:4})
  await page.mouse.up()
  await page.mouse.click(...await point(13,6))
  await text('意向 6 · 容量 4')
  await click('硅线正反例')
  await ready()
  await page.locator('.sheet').last().locator('.generator').last().click()
  await text('INSUFFICIENT_COAL')
  await text('缺 0.2')
  await page.waitForFunction(()=>document.querySelectorAll('[data-focus="7,7"]').length===2)
  await painted(true)
  await page.screenshot({path:join(evidence,'silicon.png'),fullPage:true})
  await page.route('**/cases/copper-positive',async r=>{await new Promise(done=>setTimeout(done,250));await r.continue()})
  await click('铜线正反例')
  await click('硅线正反例')
  await ready()
  await page.waitForTimeout(350)
  assert.match(await body.innerText(),/INSUFFICIENT_COAL/)
  assert.equal(await page.locator('canvas').count(),2)
  assert.equal(snapshot(f.home),before)
  const old=f.copy((s,change)=>change(0,r=>{r.calls.adapter.result.checks.unconnected=['<img src=x onerror=alert(1)>']}))
  await open(old)
  await ready()
  await page.getByText('指标来源与核验摘要').first().click()
  await text('<img src=x onerror=alert(1)>')
  assert.equal(await page.locator('img').count(),0)
  rmSync(join(old.dir,'task-2-attempt-1.json'))
  await click('打开批次')
  await text('可核验 3/4')
  await click('硅线正反例')
  await ready()
  rmSync(join(old.dir,'manifest.json'))
  await click('打开批次')
  await text('仅可诊断')
  assert.equal(await maps.count(),0)
  assert.deepEqual(errors,[])
  console.log('Edge 双图、交互、离线资源、迟到响应与旧档通过',evidence)
} finally {
  await browser?.close()
  for (const app of services) await app.close()
  f.clean()
}
