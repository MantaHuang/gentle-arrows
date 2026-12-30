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
  // Compile immutable geometry once per play. Rules refer to stable path IDs.
  function compile(board){
    const {w,h,paths,mask,rules=[],keys=[]}=board;
    if(!Array.isArray(paths)||!paths.length||!Array.isArray(rules)||!Array.isArray(keys)||
      (mask&&(!Array.isArray(mask)||mask.length!==w*h))) throw Error('Invalid board');
    const cells=Array(w*h).fill(-1), ids=paths.map((_,i)=>i);
    paths.forEach((p,id)=>{
      if(!Array.isArray(p)||p.length<2) throw Error('Short path');
      p.forEach((c,k)=>{
        if(!Number.isInteger(c)||c<0||c>=w*h||(mask&&!mask[c])||cells[c]!==-1) throw Error('Bad occupancy');
        if(k&&!directions.some(d=>step(p[k-1],d,w,h)===c)) throw Error('Broken path');
        cells[c]=id;
      });
    });
    const rays=paths.map((p,i)=>{
      const hits=new Map();
      for(const c of ray(p,w,h)){
        const j=cells[c];
        if(j===i) throw Error('Self obstruction');
        if(j>=0&&!hits.has(j)) hits.set(j,c);
      }
      return [...hits].map(([id,cell])=>({id,cell}));
    });
    const valid=i=>Number.isInteger(i)&&i>=0&&i<paths.length;
    const tone=[], gates=[];
    for(const {id,color} of keys){
      if(!valid(id)||tone[id]||!['gold','silver'].includes(color)) throw Error('Bad key');
      tone[id]=color;
    }
    for(const {id,requiresAll=[],requiresAny=[],frost=false} of rules){
      if(!valid(id)||gates[id]||!Array.isArray(requiresAll)||!Array.isArray(requiresAny)||
        typeof frost!=='boolean'||(frost&&(requiresAll.length||requiresAny.length))) throw Error('Bad rule');
      const refs=[...requiresAll,...requiresAny];
      if(refs.some(j=>!valid(j)||j===id)||new Set(refs).size!==refs.length) throw Error('Bad reference');
      const neighbors=new Set();
      if(frost) for(const c of paths[id]) for(const d of directions){
        const j=cells[step(c,d,w,h)];
        if(j>=0&&j!==id) neighbors.add(j);
      }
      if(frost?!neighbors.size:!refs.length) throw Error('Empty condition');
      gates[id]={frost,all:requiresAll,any:frost?[...neighbors]:requiresAny};
    }
    const parents=rays.map((hits,i)=>new Set([...hits.map(x=>x.id),...(gates[i]?.all||[])]));
    const children=ids.map(()=>new Set());
    parents.forEach((set,i)=>set.forEach(j=>children[j].add(i)));
    function allowed(i,gone){
      for(const j of parents[i]) if(!gone.has(j)) return false;
      const any=gates[i]?.any;
      return !any?.length||any.some(j=>gone.has(j));
    }
    function replay(removed){
      const gone=new Set();
      for(const i of removed){
        if(!valid(i)||gone.has(i)||!allowed(i,gone)) throw Error('Illegal history');
        gone.add(i);
      }
      return gone;
    }
    // All predicates are monotone. Any legal prefix can continue with
    // the first still-present member of a complete witness order.
    function state(removed=[]){
      const gone=replay(removed), active=ids.filter(i=>!gone.has(i)), work=new Set(gone);
      const order=[],depths=ids.map(()=>0),missing=[],nearest=[],locked=[];
      let depth=0,free=[];
      while(work.size<ids.length){
        const wave=active.filter(i=>!work.has(i)&&allowed(i,work));
        if(!wave.length) throw Error('Unsatisfiable rules');
        if(!depth) free=wave;
        depth++;
        for(const i of wave){work.add(i);order.push(i);depths[i]=depth;}
      }
      for(const i of active){
        nearest[i]=rays[i].find(x=>!gone.has(x.id));
        const gate=gates[i];
        if(!gate) continue;
        const needs=gate.all.filter(j=>!gone.has(j));
        if(gate.any.length&&!gate.any.some(j=>gone.has(j))) needs.push(...gate.any);
        if(needs.length){locked.push(i);missing[i]=needs;}
      }
      const live=cells.slice();
      for(const i of gone) for(const c of paths[i]) live[c]=-1;
      return {active,free,cells:live,nearest,order,depths,depth,missing,locked,gates,tone,gone};
    }
    return {state,replay,allowed,ids,parents,children,gates};
  }
  const analyze=(b,r=[])=>compile(b).state(r);
  // Independent solver. Inspect original orthogonal neighbors and live grid
  // directly. Does not use compiled gates, graph, direction, ray or step.
  function solve({w,h,paths,rules=[]}){
    const grid=Array(w*h).fill(-1), left=new Set(paths.keys()),order=[];
    paths.forEach((p,i)=>p.forEach(c=>{grid[c]=i;}));
    const original=grid.slice();
    while(left.size){
      const before=left.size;
      for(const i of left){
        const gate=rules.find(r=>r.id===i);
        if(gate){
          if(gate.requiresAll?.some(j=>left.has(j))) continue;
          if(gate.requiresAny?.length&&gate.requiresAny.every(j=>left.has(j))) continue;
          if(gate.frost&&!paths[i].some(c=>[c-w,c+w,c%w?c-1:-1,c%w<w-1?c+1:-1]
            .some(k=>original[k]>=0&&!left.has(original[k])))) continue;
        }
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
    #last=null;
    #model;
    #graph;
    constructor(board){
      this.completedTotal=0;this.byWidth={};this.nextRunId=1;this.past=[];
      this.#start(board);
    }
    #start(board){
      this.board=board;this.runId=this.nextRunId++;this.creditNo=null;
      this.removed=[];this.collisions=0;this.hintUsed=false;
      this.#model=compile(board);this.#graph=null;this.#last=null;
    }
    get graph(){return this.#graph??=this.#model.state(this.removed);}
    hint(rng=Math.random){
      const {free}=this.graph;
      if(free.length) this.hintUsed=true;
      return free[Math.floor(rng()*free.length)];
    }
    tap(ids,now,immediate=false){
      if(ids.length!==1) return {kind:ids.length?'ambiguity':'empty'};
      const [id]=ids,g=this.graph;
      if(!g.active.includes(id)) return {kind:'empty'};
      if(g.missing[id]) return {kind:'rule',needs:g.missing[id],gate:g.gates[id]};
      if(g.free.includes(id)){
        this.removed.push(id);this.#last=null;this.#graph=null;
        const after=this.graph,repeat=this.creditNo!=null;
        if(!after.active.length&&!repeat){
          this.creditNo=++this.completedTotal;
          const w=this.board.w;
          this.byWidth[w]=(this.byWidth[w]||0)+1;
        }
        return {kind:'take',repeat,opened:after.free.filter(i=>!g.free.includes(i)),
          unlocked:g.locked.filter(i=>!after.missing[i])};
      }
      const again=this.#last?.id===id&&now-this.#last.time<=2500;
      if(!again) this.collisions++;
      this.#last={id,time:now};
      return again||immediate?{kind:'blocker',blocker:g.nearest[id]}:{kind:'nudge'};
    }
    take(id){return this.graph.free.includes(id)&&this.tap([id],0).kind==='take';}
    change(board,phase=0){
      const {board:old,removed,collisions,hintUsed,runId,creditNo}=this;
      this.past.push({board:old,removed:removed.slice(0,this.graph.active.length?undefined:-1),
        collisions,hintUsed,runId,creditNo,phase});
      if(this.past.length>12) this.past.shift();
      this.#start(board);
    }
    undo(){
      this.#last=null;this.#graph=null;
      if(this.removed.length){this.removed.pop();return true;}
      if(!this.past.length) return false;
      const {phase,...previous}=this.past.pop();
      Object.assign(this,previous);this.#model=compile(this.board);return true;
    }
    static restore(data){
      const {completedTotal,byWidth,nextRunId,past}=data;
      const nat=n=>Number.isSafeInteger(n)&&n>=0;
      if(!nat(completedTotal)||!nat(nextRunId)||!Array.isArray(past)||past.length>12||
        !byWidth||Array.isArray(byWidth)||typeof byWidth!=='object'||
        Object.entries(byWidth).some(([k,v])=>!Object.hasOwn(G.sizes,k)||!nat(v))||
        Object.values(byWidth).reduce((a,b)=>a+b,0)!==completedTotal) throw Error('Bad totals');
      const runs=new Set(),credits=new Set();
      function snapshot({board,removed,collisions,hintUsed,runId,creditNo,phase=0}){
        if(!G.certify(board)||!Array.isArray(removed)||!nat(collisions)||typeof hintUsed!=='boolean'||
          !nat(runId)||!runId||runId>=nextRunId||runs.has(runId)||
          (creditNo===null?removed.length===board.paths.length:
            !nat(creditNo)||!creditNo||creditNo>completedTotal||credits.has(creditNo))) throw Error('Bad save');
        compile(board).replay(removed);
        runs.add(runId);if(creditNo!==null) credits.add(creditNo);
        return {board,removed,collisions,hintUsed,runId,creditNo,phase:nat(phase)?phase:0};
      }
      const {phase,...current}=snapshot(data),state=new Session(current.board);
      return Object.assign(state,current,{completedTotal,byWidth,nextRunId,past:past.map(snapshot)});
    }
  }
  function demo(kind){
    const paths=[[0,1,2,3],[4,5,6,7],[8,9,10,11],[12,13,14,15]], board={w:4,h:4,mask:Array(16).fill(1),
      paths,kind,shape:'plain',colors:[2,0,3,1],rules:[],keys:[]};
    if(kind==='frost') board.rules.push({id:1,frost:true});
    else setLocks(board,kind,[0,1,2,3]);
    return new Session(board);
  }
  function setLocks(b,kind,[a,m,l,j]){
    const key=(id,color)=>b.keys.push({id,color});
    const lock=(id,...requiresAll)=>b.rules.push({id,requiresAll});
    key(a,'gold');
    if(kind==='fork'){lock(m,a);lock(l,a);}
    else if(kind==='double'){key(m,'silver');lock(l,a,m);}
    else if(kind==='relay'||kind==='merge'){
      lock(m,a);key(m,'silver');
      if(kind==='merge'){key(j,'gold');lock(l,m,j);}
      else lock(l,m);
    }else throw Error('Unknown lock');
  }
  class Chime {
    reset(){this.last=-Infinity;this.index=-1;}
    next(now){
      if(this.last==null||now-this.last>1800) this.reset();
      this.last=now;this.index=Math.min(this.index+1,4);
      return [392,440,493.88,587.33,659.25][this.index];
    }
  }
  Object.assign(G,{installCore,directions,xy,step,direction,ray,compile,analyze,solve,Session,demo,setLocks,Chime});
})();
