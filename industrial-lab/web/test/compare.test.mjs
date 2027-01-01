import test from 'node:test'
import assert from 'node:assert/strict'
import {compare,reference} from '../src/compare.mjs'
test('机组按身份回查',()=>{
  const power={generators:[{id:'generator-2',stable:0},{id:'generator-1',stable:60}]}
  assert.equal(reference({power},'$.power.generators.1.stable'),'power.generators.0.stable')
})

test('W05 输入、坐标、稳定身份、歧义和手动配对',()=>{
  const o={block:'炉',id:'a',x:1,y:2}
  const a={conditions:{输入:'a'},frame:'f',objects:[o]}
  const b={...a,build:'new',objects:[{...o,x:3}]}
  assert.equal(compare(a,b).comparable,true)
  assert.equal(compare(a,b).changes[0].type,'移动')
  assert.equal(compare(a,{...b,frame:'g'}).comparable,false)
  b.objects=[{...o,id:'b'},{...o,id:'c',x:3}]
  assert.equal(compare(a,b).changes[0].candidates.length,2)
  assert.equal(compare(a,b,{a:'c'}).changes[0].type,'移动')
  assert.equal(o.id,'a')
  assert.equal(compare(a,{...b,conflict:true}).comparable,false)
})
