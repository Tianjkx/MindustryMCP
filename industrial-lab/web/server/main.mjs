import {createServer} from 'node:http'
import {spawn,spawnSync} from 'node:child_process'
import {existsSync,mkdtempSync,readFileSync,realpathSync,readdirSync} from 'node:fs'
import {dirname,join,resolve,relative} from 'node:path'
import {homedir,tmpdir} from 'node:os'
import {parseArgs} from 'node:util'
import {randomBytes} from 'node:crypto'
import {lab,repo,regular,within,childEnv} from '../../src/build.mjs'
import {readBatch,validId,fail} from './records.mjs'
import {cache} from './view-model.mjs'

const cli=join(lab,'src','cli.mjs')
const web=join(lab,'web')
const daily=()=>resolve(process.env.INDUSTRIAL_LAB_HOME || join(process.env.LOCALAPPDATA ||
  process.env.XDG_DATA_HOME || join(homedir(),'.local','share'),'MindustryMCP','industrial-lab'))
const quote=s=>"'"+s.replaceAll("'","''")+"'"
function checked(path) {
  const home=resolve(path)
  let parent=home
  while (!existsSync(parent)) {
    if (parent===dirname(parent)) fail(400,'数据卷不可用')
    parent=dirname(parent)
  }
  const real=realpathSync(regular(parent,true))
  if (relative(real,parent) || within(realpathSync(repo),resolve(real,relative(parent,home)))) fail(400,'请指定工作区外的独立目录')
  return home
}

export function replay(home,batch,id) {
  if (!validId(batch) || !/^[a-z][a-z0-9-]{0,63}$/.test(id)) fail(400,'编号错误')
  const code='process.env.INDUSTRIAL_LAB_HOME=process.argv[1];process.exit(require("node:child_process").spawnSync(process.execPath,process.argv.slice(2),{stdio:"inherit"}).status??2)'
  return '& '+[process.execPath,'-e',code,home,cli,'replay','--batch',batch,'--case',id].map(quote).join(' ')
}

export function demo(base=tmpdir()) {
  if (within(daily(),checked(base))) fail(400,'演示目录与日常根重叠')
  const home=mkdtempSync(join(base,"工业 实验'演示-"))
  function run(...args) {
    const child=spawnSync(process.execPath,[cli,...args],{encoding:'utf8',windowsHide:true,
      env:{...childEnv(),INDUSTRIAL_LAB_HOME:home}})
    if (child.status!==0) throw Object.assign(new Error(home+' '+(child.stderr||child.stdout||child.error)),{exit:child.status||2})
    return child.stdout.trim().split(/\r?\n/).map(line=>JSON.parse(line))
  }
  const [ready]=run('prepare')
  const events=run('verify','--suite','smoke','--build',ready.build)
  const last=events.at(-1)
  const data=readBatch(home,last.batch)
  if (ready.event!=='prepared' || ready.selected || last.event!=='finished' || last.exitCode!==0 ||
    data.build!==ready.build || last.build!==ready.build || data.total!==4 || data.verified!==4 ||
    events.filter(t=>t.event==='case').length!==4 || !data.rows.every(t=>t.hit===true)) fail(422,'演示校验失败 '+home)
  return {home,batch:data.batch,build:data.build}
}

export async function serve({home=daily(),batch,baseline}={}) {
  home=checked(home)
  if ([batch,baseline].some(x=>x!==undefined && !validId(x))) fail(400,'批次编号无效')
  const dist=regular(join(web,'dist'),true)
  const assets=regular(join(dist,'assets'),true)
  const files=new Map([['/',[join(dist,'index.html'),'text/html']]])
  for (const f of readdirSync(assets)) if (/^[\w-]+\.(css|js)$/.test(f)) {
    files.set('/assets/'+f,[join(assets,f),f.endsWith('.js')?'text/javascript':'text/css'])
  }
  let secret=randomBytes(32).toString('hex'),origin
  const views=cache()
  const server=createServer((req,res)=>{
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Content-Type-Options','nosniff')
    const json=(code,obj)=>{
      res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'})
      res.end(JSON.stringify(obj))
    }
    try {
      const h=req.headers
      if (req.method!=='GET') fail(405,'仅允许读取')
      if ('http://'+h.host!==origin || (h.origin && h.origin!==origin) ||
        (h['sec-fetch-site'] && !['same-origin','none'].includes(h['sec-fetch-site']))) fail(403,'来源无效')
      if (files.has(req.url)) {
        const [file,mime]=files.get(req.url)
        const content=readFileSync(regular(file))
        res.writeHead(200,{'Content-Type':mime+'; charset=utf-8'})
        return res.end(content)
      }
      if (!secret || h.authorization!=='Bearer '+secret) fail(403,'请重新打开启动链接')
      const match=/^\/api\/v1\/batches\/([a-f0-9]{24})(?:\/cases\/([a-z][a-z0-9-]{0,63}))?$/.exec(req.url)
      if (!match) fail(400,'非法路径或编号')
      const [,id,caseId]=match
      const data=readBatch(checked(home),id)
      if (!caseId) return json(200,{...data,rows:data.rows.map(({record,...row})=>row)})
      const row=data.rows.find(t=>t.id===caseId)
      if (!row) fail(404,'题号不存在')
      if (!row.record) fail(row.status==='damaged'?422:409,row.diagnostic??'暂无可用结论')
      const routes=row.record.calls.direct?['adapter','direct']:['adapter']
      json(200,{...Object.fromEntries(routes.map(k=>[k,views.get(home,row,k)])),
        recordDigest:row.recordDigest,command:replay(home,id,caseId)})
    } catch (e) {
      views.clear()
      json(e.status??422,{error:e.status?e.message:'无法解析证据'})
    }
  })
  await new Promise((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok))
  origin='http://127.0.0.1:'+server.address().port
  const url=origin+'/#'+[secret,batch,baseline].join(':')
  return {url,origin,close:()=>new Promise(done=>{
    secret=null
    views.clear()
    server.close(done)
    server.closeAllConnections()
  })}
}

if (import.meta.main) {
  try {
    const {values}=parseArgs({options:{demo:{type:'boolean'},home:{type:'string'},batch:{type:'string'},baseline:{type:'string'}}})
    if (values.demo && Object.keys(values).length!==1) fail(400,'演示不能指定已有数据')
    const opts=values.demo?demo():values
    const app=await serve(opts)
    if (values.demo) console.log('离线机制题 · 四题命中',opts.build,'\nnpm.cmd --prefix industrial-lab/web start -- --home '+quote(opts.home)+' --batch '+quote(opts.batch))
    console.log('只读服务',app.origin,'按 Ctrl+C 停止')
    if (process.stdout.isTTY) console.log('仅在本机打开，请勿分享',app.url)
    const open=spawn(process.platform==='win32'?'explorer.exe':process.platform==='darwin'?'open':'xdg-open',[app.url],{stdio:'ignore'})
    open.on('error',()=>console.error('请在交互终端打开启动链接'))
    for (const sig of ['SIGINT','SIGTERM']) process.once(sig,()=>app.close())
  } catch (e) { console.error(e.message); process.exitCode=e.exit??2 }
}
