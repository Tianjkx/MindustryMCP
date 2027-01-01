import test from 'node:test'
import assert from 'node:assert/strict'
import {serve} from '../server/main.mjs'
test('拒绝在工作区读取',async()=>assert.rejects(serve({home:process.cwd()})))

import {fixture,snapshot} from './fixtures.mjs'
import {spawnSync} from 'node:child_process'
import {join} from 'node:path'
import {existsSync,renameSync} from 'node:fs'
const f=fixture()
test.after(f.clean)
test('W09 本地边界、只读、副作用、凭据和退出',async()=>{
  const before=snapshot(f.home)
  const app=await serve(f)
  const url=app.origin+'/api/v1/batches/'
  const headers={Authorization:'Bearer '+new URL(app.url).hash.slice(1).split(':')[0]}
  try {
    for(const [path,code,opts] of [[f.batch,200],[f.batch,403,{headers:{}}],[f.batch,403,{headers:{...headers,Origin:'https://invalid.example'}}],
      [f.batch,405,{method:'POST'}],['bad',400],['0'.repeat(24),404],[f.batch+'/cases/other',404],['%2e%2e%2f',400],
      [f.batch+'/cases/copper-positive?path=x',400]]) {
      const r=await fetch(url+path,{headers,...opts})
      assert.equal(r.status,code)
      assert.ok(!(await r.text()).includes(process.env.USERPROFILE))
    }
    assert.equal((await fetch(app.origin+'/src/main.jsx',{headers})).status,400)
  } finally {await app.close()}
  await assert.rejects(fetch(url+f.batch,{headers}))
  assert.equal(snapshot(f.home),before)
})
test('W01 W09 复制命令含中文空格单引号，成功及失败保留环境与退出码',async()=>{
  const app=await serve(f)
  const daily=process.env.INDUSTRIAL_LAB_HOME
  const initial=daily && existsSync(daily)
  try {
    const headers={Authorization:'Bearer '+new URL(app.url).hash.slice(1).split(':')[0]}
    const {command}=await (await fetch(app.origin+'/api/v1/batches/'+f.batch+'/cases/copper-positive',{headers})).json()
    assert.ok(command.includes("实验''演示"))
    const exe=join(process.env.ProgramFiles,'PowerShell','7','pwsh.exe')
    const run=()=>{
      const code=`if($PSVersionTable.PSEdition -ne 'Core' -or $PSVersionTable.PSVersion.Major -lt 7 -or (Get-Process -Id $PID).Path -ne '${exe}'){throw 'shell'}
$before=$env:INDUSTRIAL_LAB_HOME
${command}
if($env:INDUSTRIAL_LAB_HOME -ne $before){exit 91}
exit $LASTEXITCODE`
      return spawnSync(exe,['-NoProfile','-NoLogo','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8'})
    }
    const ok=run()
    assert.equal(ok.status,0,ok.stderr)
    const batch=JSON.parse(ok.stdout.trim().split(/\r?\n/).at(-1)).batch
    const {readBatch}=await import('../server/records.mjs')
    assert.equal(readBatch(f.home,batch).verified,1)
    const {readJson}=await import('../../src/build.mjs')
    assert.equal(readJson(join(f.home,'batches',batch,'manifest.json')).parent.batch,f.batch)
    renameSync(join(f.home,'builds'),join(f.home,'offline'))
    assert.equal(run().status,2)
    assert.equal(process.env.INDUSTRIAL_LAB_HOME,daily)
    assert.equal(daily && existsSync(daily),initial)
  } finally {await app.close()}
})
