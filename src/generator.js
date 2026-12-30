'use strict';
(function installGenerator(){
  const G=globalThis.Gentle;
  function random(seed){
    let state=seed>>>0;
    return ()=>{
      state=(state+0x6d2b79f5)>>>0;
      let t=Math.imul(state^(state>>>15),1|state);
      t^=t+Math.imul(t^(t>>>7),61|t);
      return ((t^(t>>>14))>>>0)/4294967296;
    };
  }
  const sizes={
    10:{h:16,exits:[2,4],depth:[8,12],short:.40,label:'舒展'},
    14:{h:22,exits:[1,3],depth:[14,21],short:.34,label:'挑战'},
    18:{h:28,exits:[1,3],depth:[22,34],short:.34,label:'大师'}
  };
  const tables=new Map();
  function table(w){
    if(tables.has(w)) return tables.get(w);
    const h=sizes[w].h, cells=Array.from({length:w*h},(_,i)=>i);
    const neighbors=cells.map(i=>G.directions.map(d=>G.step(i,d,w,h)).filter(j=>j>=0));
    const lines=[];
    for(let x=0;x<w;x++) lines.push([x,w],[w*(h-1)+x,-w]);
    for(let y=0;y<h;y++) lines.push([y*w,1],[y*w+w-1,-1]);
    const result={neighbors,lines,cells};
    tables.set(w,result);
    return result;
  }
  function shapeMask(w,shape){
    const h=sizes[w].h, {cells}=table(w);
    return cells.map(i=>{
      const [a,b]=G.xy(i,w), x=Math.min(a,w-1-a),y=Math.min(b,h-1-b);
      if(shape==='window') return +(x+y>=Math.round(.32*w));
      if(shape==='court') return +(x<Math.round(w*.34)||y<Math.round(h*.34));
      if(shape==='arches') return +(x>=Math.round(w*.23)||y<h/2-Math.round(.31*w)+x);
      if(shape!=='plain') throw Error('Unknown shape');
      return 1;
    });
  }
  // Scan inward from the rectangle boundary. The prefix before a new head
  // contains only earlier arrows, silhouette holes and permanent gaps.
  function build(w,rng,shape='plain'){
    const {h}=sizes[w], {neighbors,lines}=table(w);
    const mask=shapeMask(w,shape), live=Uint8Array.from(mask), paths=[];
    const owner=new Int16Array(w*h).fill(-1);
    const [length,alpha,second]=w===10?[10,.035,1]:w===14?[13,.135,.75]:[15,.235,.48];
    const lead=Math.floor(rng()*4), extra=rng()<second;
    let gaps=(w-6)/4;
    while(true){
      let head,neck,gap,best=-Infinity;
      const id=paths.length;
      for(const [edge,d] of lines){
        let last=-1, first=-1;
        const n=Math.abs(d)===1?w:h;
        for(let k=0,i=edge;k<n-1;k++,i+=d){
          if(!live[i]){last=Math.max(last,owner[i]);continue;}
          if(first<0) first=k;
          const skip=k-first;
          if(skip && (id===0?skip!==lead:!gaps||skip!==3||k<4||!(owner[i-4*d]>=0))){
            if(skip>=3) break;
            continue;
          }
          if(live[i+d]){
            let score=2.2*rng()+.14*Math.min(10,k)-alpha*Math.min(7,id-last-1);
            if((!id&&skip===lead)||(id===1&&extra&&last<0)) score+=10;
            if(id&&skip) score+=.13;
            if(score>best){best=score;head=i;neck=i+d;gap=skip;}
          }
          if(skip>=3||(!gaps&&id)) break;
        }
      }
      if(head==null) break;
      if(gap&&id) gaps--;
      for(let j=1;j<=gap;j++) live[head+j*(head-neck)]=0;
      const p=[head,neck], target=Math.round(length*(.55+.9*rng()));
      live[head]=live[neck]=0;
      while(p.length<target){
        const tail=p.at(-1);
        let pick,best=-Infinity;
        for(const j of neighbors[tail]){
          if(!live[j]) continue;
          let degree=0;
          for(const k of neighbors[j]) degree+=live[k];
          const turn=j-tail!==tail-p.at(-2), hook=p.length>=3&&j-tail===p.at(-3)-p.at(-2);
          const score=rng()+.04*turn-.48*hook-.53*degree;
          if(score>best){best=score;pick=j;}
        }
        if(pick==null) break;
        p.push(pick);live[pick]=0;
      }
      for(const i of p) owner[i]=id;
      paths.push(p.reverse());
    }
    return {w,h,paths,mask,shape,lockPair:null,colorSeed:Math.floor(rng()*4294967296)};
  }
  function quality({w,h,paths,mask,shape}){
    const size=sizes[w];
    if(!size||size.h!==h||!paths.length||mask.length!==w*h||
       paths.filter(p=>p.length<=5).length>size.short*paths.length) return false;
    const empty=shapeMask(w,shape), {neighbors}=table(w);
    if(empty.some((m,i)=>mask[i]!==m)) return false;
    if(paths.reduce((n,p)=>n+p.length,0)<empty.filter(Boolean).length*.94) return false;
    for(const p of paths) for(const i of p) empty[i]=0;
    for(let i=0;i<w*h;i++){
      if(!empty[i]) continue;
      const group=[i];empty[i]=0;
      for(const j of group) for(const k of neighbors[j]){
        if(!empty[k]) continue;
        if(group.length===3) return false;
        group.push(k);empty[k]=0;
      }
    }
    return true;
  }
  // key precedes lock in construction order, but is at least as deep
  // as the physical lock. Thus neither can already depend on the other.
  function choosePair(b,g,rng){
    const {w,h,paths}=b, n=paths.length;
    let best=-Infinity;
    for(let lockId=2;lockId<n*.75;lockId++){
      if(!g.next[lockId].size||paths[lockId].length<4||g.depths[lockId]<2) continue;
      const [x,y]=G.xy(paths[lockId][0],w);
      for(let keyId=1;keyId<lockId;keyId++){
        if(g.depths[keyId]<g.depths[lockId]||paths[keyId].length<4) continue;
        const [a,c]=G.xy(paths[keyId][0],w);
        const distance=Math.hypot((x-a)/w,(y-c)/h);
        if(distance<.32) continue;
        const score=distance+rng()*.5+.12*Math.min(g.next[lockId].size,4)-Math.abs(lockId/n-.42);
        if(score>best){b.lockPair={keyId,lockId};best=score;}
      }
    }
    return !!b.lockPair;
  }
  function rhythm(g,rng){
    let all=0,narrow=0,single=0;
    for(let pass=0;pass<6;pass++){
      const degrees=g.blockers.map(s=>s.size), free=g.free.slice();
      for(let left=degrees.length;left>=9;left--){
        all++;if(free.length<=4) narrow++;if(free.length===1) single++;
        const [i]=free.splice(Math.floor(rng()*free.length),1);
        for(const j of g.next[i]) if(!--degrees[j]) free.push(j);
      }
    }
    return narrow>=.9*all&&single<=.45*all;
  }
  const within=(x,[a,b])=>x>=a&&x<=b;
  function certify(b){
    if(!quality(b)) return false;
    const g=G.analyze(b), size=sizes[b.w];
    if(!within(g.free.length,size.exits)||!within(g.depth,size.depth)||
       G.solve(b).length!==b.paths.length) return false;
    b.colors=G.colorize(b);
    return true;
  }
  function candidate(w,seed,attempt,shape,pair){
    const rng=random(seed+743*attempt), b=build(w,rng,shape);
    if(!quality(b)) return;
    const physical=G.analyze(b);
    if(pair&&!choosePair(b,physical,rng)) return;
    const g=pair?G.analyze(b):physical;
    if(!within(g.free.length,sizes[w].exits)||!within(g.depth,sizes[w].depth)||!rhythm(g,rng)) return;
    if(G.solve(b).length!==b.paths.length) return;
    b.colors=G.colorize(b);
    return b;
  }
  const shapes=['plain','window','court','arches'];
  // Compact presets: one deterministic construction each, no search.
  // Rows alternate plain rules and key rules for each silhouette.
  const pools={
    10:[[1002,1003,1004,1005],[1101,1103,1105,1106],[1201,1206,1210,1213],[1300,1301,1302,1303],
        [1400,1401,1402,1411],[1500,1505,1506,1507],[1602,1603,1605,1606],[1700,1703,1706,1712]],
    14:[[1000,1001,1002,1005],[31,1107,1110,1113],[1200,1208,1212,1213],[1307,1314,1318,1321],
        [1403,1405,1414,1418],[1507,1508,1516,1517],[1601,1602,1613,1618],[1701,1706,1708,1710]],
    18:[[1001,1007,1008,1010],[1107,1110,1113,1114],[1203,1206,1220,1222],[1301,1307,1309,1311],
        [1402,1403,1405,1408],[1500,1502,1506,1508],[1628,1629,1631,1632],[1705,1708,1711,1719]]
  };
  function variation(index,fun=true){
    if(!fun) return 0;
    const phase=index%4;
    if(!phase) return 1;
    if(phase===3) return 0;
    return 2+2*((Math.floor(index/4)+phase-1)%3)+(phase===2?1:0);
  }
  function signature(board){return board.w+'|'+board.paths.map(p=>p.join(',')).sort().join('|');}
  function template(w,mode=1,slot=0,recent=[]){
    const row=pools[w][mode], shape=shapes[mode>>1];
    // Sixteen distinct geometries per mode exceed the 12-board undo history.
    for(let i=0;i<row.length*4;i++){
      const k=(slot+i)%(row.length*4), mirror=Math.floor(k/row.length);
      const b=candidate(w,row[k%row.length],1,shape,mode%2);
      if(!b) continue;
      if(mirror){
        b.paths=b.paths.map(p=>p.map(j=>{
          const [x,y]=G.xy(j,w);
          return (mirror&1?w-1-x:x)+w*(mirror&2?b.h-1-y:y);
        }));
      }
      if(!recent.includes(signature(b))&&certify(b)) return b;
    }
    throw Error('No certified preset');
  }
  // Both execution paths consume exactly the same stream. Only active
  // computation counts against the deadline, never a suspended timer.
  function* trials(w,seed,limit=32,index=seed,fun=true,recent=[]){
    if(!Object.hasOwn(sizes,w)) throw Error('Unsupported size');
    const mode=variation(index,fun), shape=shapes[mode>>1];
    const stats={attempts:0,rejected:0,fallback:false};
    let elapsed=0;
    while(stats.attempts<limit&&elapsed<450){
      const start=performance.now();
      const board=candidate(w,seed,++stats.attempts,shape,mode%2);
      if(board&&!recent.includes(signature(board))) return {board,stats};
      stats.rejected++;
      elapsed+=performance.now()-start;
      yield;
    }
    stats.fallback=true;
    return {board:template(w,mode,seed>>>0,recent),stats};
  }
  function generate(...args){
    const stream=trials(...args);
    let result;
    do result=stream.next();while(!result.done);
    return result.value;
  }
  function waveBoard(w,seed,index,fun,recent){return generate(w,seed,32,index,fun,recent).board;}
  async function localBoard(w,seed,index,fun,recent,pause=()=>new Promise(r=>setTimeout(r,8))){
    const stream=trials(w,seed,32,index,fun,recent);
    for(;;){
      await pause();
      const result=stream.next();
      if(result.done) return result.value.board;
    }
  }
  function measure(b){
    const g=G.analyze(b);
    return {depth:g.depth,free:g.free.length};
  }
  Object.assign(G,{installGenerator,sizes,shapeMask,random,build,certify,template,pools,signature,
    variation,generate,waveBoard,localBoard,measure});
})();