export const key = p => p.x + ',' + p.y
export const vectors = [[1,0],[0,1],[-1,0],[0,-1]]
export const direction = (a,b) => vectors.findIndex(([x,y])=>b.x-a.x===x && b.y-a.y===y)
export function footprint({x,y,size=1}) {
  const d=Math.floor((size-1)/2)
  return Array.from({length:size*size},(_,i)=>({x:x-d+i%size,y:y-d+Math.floor(i/size)}))
}
export const screen = (c,p) => ({x:c.left+(p.x-c.x+.5)*c.z,y:c.top+(c.height-.5-p.y+c.y)*c.z})
export const cell = (c,p) => ({x:c.x+Math.floor((p.x-c.left)/c.z),y:c.y+c.height-1-Math.floor((p.y-c.top)/c.z)})
export const inside = (p,a,b) => p.x>=Math.min(a.x,b.x) && p.x<=Math.max(a.x,b.x) &&
  p.y>=Math.min(a.y,b.y) && p.y<=Math.max(a.y,b.y)
