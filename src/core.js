'use strict';
(function installCore(){
  const G = globalThis.Gentle = {};
  const directions = [[1,0],[0,1],[-1,0],[0,-1]];
  const xy = (i,w) => [i%w, Math.floor(i/w)];
  function step(i, [dx,dy], w,h) {
    const x=i%w+dx, y=Math.floor(i/w)+dy;
    return x>=0 && y>=0 && x<w && y<h ? x+y*w : -1;
  }
  function direction(p,w) {
    const [x,y]=xy(p.at(-1),w), [a,b]=xy(p.at(-2),w);
    return [x-a,y-b];
  }
  function* ray(p,w,h) {
    const d=direction(p,w);
    for(let i=step(p.at(-1),d,w,h); i!==-1; i=step(i,d,w,h)) yield i;
  }
  // Path indices remain stable even as the set of live arrows changes.
  function analyze({w,h,paths}, removed=[]) {
    const cells=Array(w*h).fill(-1), gone=new Set(removed);
    paths.forEach((p,id)=>{
      if(!Array.isArray(p)||p.length<2) throw Error('Short path');
      p.forEach((i,k)=>{
        if(!Number.isInteger(i)||i<0||i>=w*h||cells[i]!==-1) throw Error('Bad occupancy');
        if(k && !directions.some(d=>step(p[k-1],d,w,h)===i)) throw Error('Broken path');
        cells[i]=id;
      });
    });
    const active=paths.map((_,i)=>i).filter(i=>!gone.has(i));
    const blockers=paths.map(()=>new Set()), next=paths.map(()=>new Set()), nearest=[];
    paths.forEach((p,id)=>{
      for(const i of ray(p,w,h)) {
        const b=cells[i];
        if(b===id) throw Error('Self obstruction');
        if(b<0||gone.has(b)||gone.has(id)) continue;
        nearest[id] ??= {id:b,cell:i};
        blockers[id].add(b);
        next[b].add(id);
      }
    });
    const indegree=blockers.map(s=>s.size), free=active.filter(i=>!indegree[i]);
    const order=free.slice();
    for(const id of order) for(const j of next[id]) if(!--indegree[j]) order.push(j);
    if(order.length!==active.length) throw Error('Cyclic board');
    for(const id of gone) for(const i of paths[id]) cells[i]=-1;
    return {active,cells,blockers,next,nearest,free,order};
  }
  // Every reachable remainder is a union of the inclusive successor
  // closures of its sources. Even two sources must cover fewer than 9.
  function gentle({order,next}) {
    const closure=next.map((_,i)=>new Set([i]));
    for(let k=order.length-1;k>=0;k--){
      const i=order[k], set=closure[i];
      for(const j of next[i]) for(const b of closure[j]) set.add(b);
      if(set.size>=9) return false;
      for(let l=k+1;l<order.length;l++){
        const other=closure[order[l]];
        if(set.size+other.size<9) continue;
        let n=set.size;
        for(const b of other) if(!set.has(b)&&++n>=9) return false;
      }
    }
    return true;
  }
  // Independent simulation. No graph, step, ray or direction helpers.
  function solve({w,h,paths}) {
    const grid=Array(w*h).fill(-1), left=new Set(paths.keys()), order=[];
    paths.forEach((p,i)=>p.forEach(c=>{grid[c]=i;}));
    while(left.size){
      const before=left.size;
      for(const i of left){
        const p=paths[i], a=p.at(-1), b=p.at(-2);
        const dx=a%w-b%w, dy=Math.floor(a/w)-Math.floor(b/w);
        let x=a%w+dx, y=Math.floor(a/w)+dy;
        while(x>=0&&x<w&&y>=0&&y<h&&grid[y*w+x]===-1){x+=dx;y+=dy;}
        if(x>=0&&x<w&&y>=0&&y<h) continue;
        left.delete(i);
        order.push(i);
        for(const c of p) grid[c]=-1;
      }
      if(before===left.size) break;
    }
    return order;
  }
  class Session {
    constructor(board) { this.board=board; this.removed=[]; this.past=[]; }
    get graph(){return analyze(this.board,this.removed);}
    take(id){
      if(!this.graph.free.includes(id)) return false;
      this.removed.push(id); return true;
    }
    change(board){
      const auto=this.removed.length===this.board.paths.length;
      this.past.push({board:this.board,removed:this.removed.slice(0,auto?-1:undefined)});
      if(this.past.length>12) this.past.shift();
      this.board=board; this.removed=[];
    }
    undo(){
      if(this.removed.length){this.removed.pop();return true;}
      if(!this.past.length) return false;
      Object.assign(this,this.past.pop()); return true;
    }
  }
  Object.assign(G,{installCore,directions,xy,step,direction,ray,analyze,gentle,solve,Session});
})();