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
  function analyze({w,h,paths,mask,lockPair}, removed=[]) {
    if(mask && (mask.length!==w*h||!Array.isArray(mask))) throw Error('Bad mask');
    const cells=Array(w*h).fill(-1), gone=new Set(removed);
    paths.forEach((p,id)=>{
      if(!Array.isArray(p)||p.length<2) throw Error('Short path');
      p.forEach((i,k)=>{
        if(!Number.isInteger(i)||i<0||i>=w*h||(mask&&!mask[i])||cells[i]!==-1) throw Error('Bad occupancy');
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
    let lockedId=null;
    if(lockPair!=null){
      const {keyId,lockId}=lockPair;
      if(![keyId,lockId].every(i=>Number.isInteger(i)&&paths[i])||keyId===lockId)
        throw Error('Invalid key or lock');
      if(!gone.has(keyId)){
        if(gone.has(lockId)) throw Error('Lock removed before key');
        lockedId=lockId;
        blockers[lockId].add(keyId);
        next[keyId].add(lockId);
      }
    }
    const indegree=blockers.map(s=>s.size), free=active.filter(i=>!indegree[i]);
    const order=free.slice();
    for(const id of order) for(const j of next[id]) if(!--indegree[j]) order.push(j);
    if(order.length!==active.length) throw Error('Cyclic board');
    for(const id of gone) for(const i of paths[id]) cells[i]=-1;
    const depths=paths.map(()=>0);
    for(const i of order) depths[i]=1+Math.max(0,...[...blockers[i]].map(j=>depths[j]));
    return {active,cells,blockers,next,nearest,free,order,lockedId,depths,depth:Math.max(0,...depths)};
  }
  // Independent simulation. No graph, step, ray or direction helpers.
  function solve({w,h,paths,lockPair}) {
    const grid=Array(w*h).fill(-1), left=new Set(paths.keys()), order=[];
    paths.forEach((p,i)=>p.forEach(c=>{grid[c]=i;}));
    while(left.size){
      const before=left.size;
      for(const i of left){
        if(i===lockPair?.lockId&&left.has(lockPair.keyId)) continue;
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
  function released(before,after){
    return after.free.filter(i=>!before.free.includes(i));
  }
  class Session {
    #last=null;
    constructor(board) {
      this.board=board; this.removed=[]; this.past=[];
      this.collisions=0; this.hintUsed=false;
    }
    get graph(){return analyze(this.board,this.removed);}
    hint(rng=Math.random){
      const {free}=this.graph;
      if(free.length) this.hintUsed=true;
      return free[Math.floor(rng()*free.length)];
    }
    tap(ids,now,immediate=false){
      if(ids.length!==1){
        if(ids.length) this.#last=null;
        return {kind:ids.length?'ambiguity':'empty'};
      }
      const [id]=ids, g=this.graph;
      if(!g.active.includes(id)) return {kind:'empty'};
      if(g.free.includes(id)){
        this.removed.push(id);this.#last=null;
        return {kind:'take',opened:released(g,this.graph)};
      }
      const again=this.#last?.id===id&&now-this.#last.time<=2500;
      if(!again) this.collisions++;
      this.#last={id,time:now};
      if(id===g.lockedId) return {kind:'lock',keyId:this.board.lockPair.keyId};
      return again||immediate?{kind:'blocker',blocker:g.nearest[id]}:{kind:'nudge'};
    }
    take(id){
      if(!this.graph.free.includes(id)) return false;
      this.#last=null;this.removed.push(id);return true;
    }
    change(board){
      const auto=this.removed.length===this.board.paths.length;
      this.past.push({board:this.board,removed:this.removed.slice(0,auto?-1:undefined),
        collisions:this.collisions,hintUsed:this.hintUsed});
      if(this.past.length>12) this.past.shift();
      this.board=board;this.removed=[];this.#last=null;
      this.collisions=0;this.hintUsed=false;
    }
    undo(){
      this.#last=null;
      if(this.removed.length){this.removed.pop();return true;}
      if(!this.past.length) return false;
      Object.assign(this,this.past.pop());return true;
    }
  }
  Object.assign(G,{installCore,directions,xy,step,direction,ray,analyze,solve,Session,released});
})();