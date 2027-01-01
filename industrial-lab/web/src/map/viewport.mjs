import {cell,key} from './coordinates.mjs'
import {drawing} from './layers.mjs'

export function mount(hosts,models,sync,onSelect) {
  const abort=new AbortController()
  const states=models.map(()=>({}))
  const views=hosts.map((el,i)=>drawing(el,models[i],states[i]))
  let raf=0,seq=0
  const dirty=new Set()
  function render(i) {
    dirty.add(i)
    if (!raf) raf=requestAnimationFrame(()=>{
      raf=0
      seq++
      for (const n of dirty) {
        const count=views[n].draw()
        const el=hosts[n],s=states[n]
        el.dataset.focus=s.focus?key(s.focus):''
        el.dataset.zoom=s.camera.z
        el.dispatchEvent(new CustomEvent('mapdraw',{bubbles:true,detail:{n,seq,count,time:performance.now(),
          focus:el.dataset.focus,camera:{...s.camera}}}))
      }
      dirty.clear()
    })
  }
  function change(i,fn) {
    states.forEach((s,n)=>{if (sync || i===n) {fn(s,n); render(n)}})
  }
  function fit() {
    hosts.forEach((el,i)=>{
      const b=models[i].bounds,z=Math.min((el.clientWidth-24)/b.width,(el.clientHeight-20)/b.height)
      states[i].camera={...b,z,left:(el.clientWidth-b.width*z)/2,top:(el.clientHeight-b.height*z)/2}
      render(i)
    })
  }
  const observer=new ResizeObserver(fit)
  function choose(i,p,b,locate=false) {
    change(i,(s,n)=>{
      s.focus=p
      s.box=b
      if (locate && p) {
        const c=s.camera
        c.left=hosts[n].clientWidth/2-(p.x-c.x+.5)*c.z
        c.top=hosts[n].clientHeight/2-(c.height-.5-p.y+c.y)*c.z
      }
    })
    onSelect(i,p,b)
  }
  const listen=(el,type,fn)=>el.addEventListener(type,fn,{signal:abort.signal,passive:false})
  hosts.forEach((el,i)=>{
    observer.observe(el)
    const point=e=>{
      const r=el.getBoundingClientRect()
      return {x:e.clientX-r.left,y:e.clientY-r.top}
    }
    const hit=e=>cell(states[i].camera,point(e))
    let drag
    listen(el,'pointerdown',e=>{
      if (e.button!==0) return
      el.setPointerCapture(e.pointerId)
      drag={...point(e),start:hit(e),box:e.shiftKey}
    })
    listen(el,'pointermove',e=>{
      if (!drag) return
      const p=point(e)
      if (drag.box) change(i,s=>{s.focus=drag.start;s.box=hit(e)})
      else if (p.x!==drag.x || p.y!==drag.y) {
        change(i,s=>{s.camera.left+=p.x-drag.x;s.camera.top+=p.y-drag.y})
        Object.assign(drag,p,{moved:true})
      }
    })
    listen(el,'pointercancel',()=>{drag=null})
    listen(el,'pointerup',e=>{
      if (drag && !drag.moved) choose(i,drag.start,drag.box?hit(e):null)
      drag=null
    })
    listen(el,'wheel',e=>{
      e.preventDefault()
      const p=point(e)
      change(i,s=>{
        const c=s.camera,z=Math.min(100,Math.max(.5,c.z*Math.exp(-e.deltaY*.0015)))
        c.left=p.x+(c.left-p.x)*z/c.z
        c.top=p.y+(c.top-p.y)*z/c.z
        c.z=z
      })
    })
  })
  listen(window,'keydown',e=>{if (e.key==='Escape') hosts.forEach((_,i)=>choose(i,null))})
  fit()
  return {fit,choose,style(load,diffs){states.forEach((s,i)=>{s.load=load;s.diff=diffs[i];render(i)})},
    destroy(){abort.abort();observer.disconnect();cancelAnimationFrame(raf);views.forEach(v=>v.destroy())}}
}
