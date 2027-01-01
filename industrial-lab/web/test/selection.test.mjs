import test from 'node:test'
import assert from 'node:assert/strict'
import {cell,screen,footprint,direction} from '../src/map/coordinates.mjs'
import {select} from '../src/selection.mjs'
test('非零原点、奇偶、角接和方向',()=>{
  const c={x:8,y:-2,z:17,left:2,top:6,height:15}
  for(const p of [{x:9,y:4},{x:8,y:-2}]) assert.deepEqual(cell(c,screen(c,p)),p)
  assert.deepEqual(footprint({x:2,y:2,size:2})[3],{x:3,y:3})
  assert.deepEqual(footprint({x:2,y:2,size:3})[0],{x:1,y:1})
  assert.deepEqual([[1,0],[0,1],[-1,0],[0,-1],[1,1]].map(([x,y])=>direction({x:0,y:0},{x,y})),[0,1,2,3,-1])
})
test('跨界不分摊，重复进出独立计量',()=>{
  const a=select({objects:[{id:'a',x:2,y:2,size:3,cost:{cu:5}}],tiles:[],paths:[
    {rate:2,points:[{x:0,y:1},{x:1,y:1},{x:1,y:0},{x:2,y:0},{x:2,y:1}]}]}, {x:1,y:1},{x:2,y:2})
  assert.deepEqual([a.area,a.cross[0].size**2,a.cost,a.inclusive,a.enter,a.leave,a.net,a.edges.length],[4,9,{}, {cu:5},4,2,2,3])
})

test('W06 混矿有效格必须来自证据',()=>{
  const drill={x:0,y:0,size:2,block:'drill',effective:['0,0','1,0','0,1']}
  const belts=[2,3,4,5].map(x=>({x,y:0,size:1,old:x===2}))
  const tiles=[...footprint(drill),...belts.slice(0,3)].map((p,i)=>({...p,oreName:i===3?'lead':'copper'}))
  const m={objects:[drill,...belts],tiles,paths:[]}
  const a=select(m,drill,{x:5,y:2})
  assert.deepEqual(a.ores,{'有效 · 新增 · copper':3,'覆盖未采 · 新增 · lead':1,'其他占用 · 原有 · copper':1,'其他占用 · 新增 · copper':2})
  assert.equal(a.unknown,1)
  assert.equal(select({...m,tiles:[]},drill,{x:5,y:2}).unknown,8)
})
