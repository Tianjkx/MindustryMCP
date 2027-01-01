import {mkdtempSync,rmSync,cpSync,readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {digest,readJson} from '../../src/build.mjs'
import {summarize} from '../../src/report.mjs'
import {demo} from '../server/main.mjs'
import {readBatch} from '../server/records.mjs'
export const evidence=process.env.BEN_EVIDENCE || mkdtempSync(join(tmpdir(),'lab-proof-'))
export function fixture() {
  const root=mkdtempSync(join(tmpdir(),'lab-test-'))
  const {home,batch,build}=demo(root)
  const dir=join(home,'batches',batch)
  function copy(edit) {
    const path=mkdtempSync(join(root,'copy-'))
    const dest=join(path,'batches',batch)
    cpSync(dir,dest,{recursive:true})
    const change=(file,fn)=>{
      const f=join(dest,file+'.json')
      const obj=readJson(f)
      fn(obj)
      writeFileSync(f,JSON.stringify(obj))
      return digest(obj)
    }
    change('state',s=>edit(s,(i,fn)=>{
      s.tasks[i].recordDigest=change('task-'+(i+1)+'-attempt-1',fn)
    },fn=>{s.manifestDigest=change('manifest',fn)},dest))
    return {home:path,batch,dir:dest,read:fn=>readBatch(path,batch,fn)}
  }
  return {root,home,batch,build,dir,copy,read:()=>readBatch(home,batch),clean:()=>rmSync(root,{recursive:true,force:true,maxRetries:3})}
}
export const snapshot=path=>digest(readdirSync(path,{recursive:true,withFileTypes:true}).filter(f=>f.isFile())
  .map(f=>[f.parentPath,f.name,digest(readFileSync(join(f.parentPath,f.name)))]))
export function finish(s,status,exitCode) {
  Object.assign(s,{status,exitCode,summary:summarize(s.tasks)})
}
export const channel=()=>{
  const i=process.argv.indexOf('--channel')
  if (i<0 || !['msedge','chrome'].includes(process.argv[i+1])) throw Error('请指定已安装的浏览器通道')
  return process.argv[i+1]
}

// 只在 Playwright 的请求拦截器内使用，日常服务没有样本入口。
export function synthetic(width,side,seed) {
  const height=width===512?512:64, mining=width===256
  const tiles=[],candidates=[],placements=[],links=[],routes=[]
  const bounds={x:0,y:0,width,height}
  const size=mining?240:24
  const oreCount=width*height/8
  for (let i=0;i<width*height;i++) {
    tiles.push({x:i%width,y:Math.floor(i/width),oreName:(i*137+seed)%(width*height)<oreCount?'copper':null})
  }
  for(let y=1;y<height;y+=mining?16:4) for(let x=2;x<width;x+=mining?256:32) {
    const id='line-'+x+'-'+y
    const source={facilityId:id+'-source',blockId:'mechanical-drill',position:{x,y},rotation:0}
    const receiver={facilityId:id+'-end',blockId:'silicon-smelter',position:{x:x+2+size,y},rotation:0}
    const belts=Array.from({length:size},(_,j)=>({facilityId:id+'-'+j,blockId:'conveyor',position:{x:x+2+j,y},rotation:0}))
    const fragment={demandId:id,layout:{placements:[source,...belts,receiver]}}
    routes.push(fragment)
    const limited=((candidates.length+seed+side)%4===0)
    const rate=limited?2:3
    candidates.push({fragment,destination:receiver,paths:[{drillId:source.facilityId,transportIds:belts.map(t=>t.facilityId),
      receiverId:receiver.facilityId,outlet:belts[0].position,receiveTile:belts.at(-1).position,assignedRate:{value:rate}}],
      targetRate:{value:3},deliveredRate:{value:rate},supplyRate:{value:3},gapRate:{value:3-rate},
      bottlenecks:limited?[{reasonCode:'SYNTHETIC',position:belts[10].position}]:[],
      capacityResources:belts.map(t=>({key:{position:t.position},usableCapacityRate:{value:3},assignedRate:{value:rate}}))})
    if (!mining) {
      for (const p of [source,receiver]) placements.push({id:p.facilityId,block:p.blockId,...p.position})
      links.push({from:source.facilityId,to:receiver.facilityId})
    }
  }
  const snapshot={bounds,tiles,mapFingerprint:'synthetic-'+width,blockFacts:['mechanical-drill','silicon-smelter','conveyor']
    .map((blockId,i)=>({blockId,size:i===2?1:2}))}
  const result={routes:{candidates,layout:{}},power:{links},powerEvidence:{placements},checks:{}}
  return {id:'sample-'+side,config:{seed},scenario:{source:{kind:'合成性能样本'},inputDigest:digest(routes),
    input:{snapshot,routes,power:{placements}}},calls:{adapter:{result}},differences:[]}
}
