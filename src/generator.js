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
    8:{h:13,min:24,max:32,label:'舒展'},
    10:{h:16,min:36,max:48,label:'经典'},
    12:{h:20,min:55,max:78,label:'浓密'}
  };
  const tables=new Map();
  function table(w){
    if(tables.has(w)) return tables.get(w);
    const h=sizes[w].h, cells=Array.from({length:w*h},(_,i)=>i);
    const neighbors=cells.map(i=>G.directions.map(d=>G.step(i,d,w,h)).filter(j=>j>=0));
    const starts=[];
    for(const head of cells) for(const neck of neighbors[head]){
      const ray=[...G.ray([neck,head],w,h)];
      const x=head%w,y=Math.floor(head/w);
      const inset=Math.min(x,y,w-1-x,h-1-y);
      if(ray.length<=inset+3) starts.push({head,neck,ray,inset});
    }
    const result={neighbors,starts};
    tables.set(w,result);
    return result;
  }
  // A cell stores the union of successor closures of arrows aimed
  // through it. New paths point into empty space, so no old path
  // acquires a successor. BigInt covers all IDs, including 64 and up.
  function build(w,rng,target=3){
    const {h}=sizes[w],{neighbors,starts}=table(w);
    const masks=[],paths=[], used=new Uint8Array(w*h), reach=Array(w*h).fill(0n), depth=new Uint8Array(w*h);
    // One isolated chain of five on the crest. Every other closure is
    // capped at three, so two sources can still cover at most eight arrows.
    if(target===5){
      const corner=[[13,14,19,24,23],[18,17,22,21,16],[7,12,11,6],[4,9,8,3,2,1],[20,15,10,5,0]];
      const flipX=rng()<.5, flipY=rng()<.5, transpose=rng()<.5;
      for(const p of corner){
        const path=p.map(i=>{
          const [x,y]=G.xy(i,5), [a,b]=transpose?[y,x]:[x,y];
          return (flipX?w-1-a:a)+w*(flipY?h-1-b:b);
        });
        for(const i of path) used[i]=1;
        paths.push(path);
      }
    }
    const options=starts.map(s=>({s,score:s.inset+2.5*rng()-.17*s.ray.length})).sort((a,b)=>b.score-a.score);
    const cap=target===5?3:4;
    function fits(m){
      // Leave one place for the new arrow itself.
      for(let n=1;m;m&=m-1n) if(++n>cap) return false;
      return true;
    }
    for(const {s:{head,neck,ray}} of options){
      if(used[head]||used[neck]||ray.some(i=>used[i])) continue;
      let mask=reach[head]|reach[neck], level=Math.max(depth[head],depth[neck])+1;
      if(level>target||!fits(mask)) continue;
      const p=[head,neck];
      used[head]=used[neck]=1;
      const length=3+Math.floor(rng()*(target===2?2.45:3));
      while(p.length<length){
        const tail=p.at(-1);
        let choice=-1,best=-1;
        for(const i of neighbors[tail]){
          if(used[i]||ray.includes(i)||depth[i]>=target||!fits(mask|reach[i])) continue;
          const score=rng()+(i-tail!==tail-p.at(-2) ? .24 : 0);
          if(score>best){best=score;choice=i;}
        }
        if(choice<0) break;
        p.push(choice);used[choice]=1;
        level=Math.max(level,depth[choice]+1);mask|=reach[choice];
      }
      mask|=1n<<BigInt(paths.length);
      for(const i of ray){reach[i]|=mask;depth[i]=Math.max(depth[i],level);}
      masks[paths.length]=mask;paths.push(p.reverse());
    }
    // Fill gaps only if doing so introduces no new successors, and
    // never extend a tail into its own ray. This preserves closure sizes.
    for(let pass=0;pass<3;pass++) for(const [id,p] of paths.entries()){
      if(!masks[id]) continue;
      const [tail]=p, head=p.at(-1), front=head*2-p.at(-2);
      const i=neighbors[tail].find(i=>!used[i]&&!(reach[i]&~masks[id])&&!(reach[i]&(1n<<BigInt(id))));
      if(i!=null){p.unshift(i);used[i]=1;}
      if(neighbors[head].includes(front)&&!used[front]&&!(reach[front]&~masks[id])){
        p.push(front);used[front]=1;
      }
    }
    return {w,h,paths};
  }
  const templates={
    8:[[44,36,35,27],[69,68,76],[45,53,52],[61,60,59],[82,74,75,67,66],[39,38,37,29,28,20],[99,100,101,93,92,84,85],[58,50,51,43,42],[34,26,18],[73,72,80,81,89,97],[5,4,12,13,21,22,23],[77,78,79],[19,11,3],[103,95,87,86,94,102],[8,16,17,9],[83,91,90,98],[7,6,14,15],[56,48,49,41,40],[88,96],[30,31],[10,2],[57,65,64],[55,54,46,47],[1,0],[32,33,25,24],[71,70,62,63]],
    10:[[43,44,54,55],[135,125,115,116,106,105],[93,94,104,114],[74,84,85],[25,26,36,35,45,46],[64,65,75,76],[83,73,72],[128,127,126,136],[113,103,102],[57,56,66,67],[122,123,124,134,144,154],[33,34,24,23],[49,48,47,37,27],[63,53,52,42],[110,120,121,131,132,142,152],[158,148,138,137,147],[109,108,107,97,98,99],[95,96,86,87,77,78,79],[19,29,28,18],[22,32,31,30],[112,111,101,100],[1,2,12,11,21,20],[157,156,146,145,155],[130,140,141,151,150],[133,143,153],[62,61,60],[70,71,81,80],[69,68,58,59],[17,7,6,16,15,5],[40,41,51,50],[82,92,91,90],[117,118,119,129,139],[149,159],[88,89],[4,14,13,3],[8,9],[38,39],[10,0]],
    12:[[90,89,88,100,101],[151,150,149,161,162],[114,115,127,126],[125,124,136,137],[80,79,78,77],[165,153,152,164,163,175,174],[197,198,186,187],[52,53,65,66],[146,147,148,160],[138,139,140,141,142],[113,112],[43,55,54,42],[87,75,76,64,63],[185,184,196],[189,177,176,188],[173,172,171,170,169,168],[102,103,91,92],[67,68,69],[62,50,51,39,27,15,3],[28,40,41,29],[199,200,212,224,236],[33,45,57,56,44,32],[128,129,117,116,104,105],[206,194,195,183,182],[111,99,98],[36,24,25,37,38,26],[123,135,134,122,121,120],[229,230,218,217],[9,8,20,21],[237,225,213,201,202,203],[235,223,211,210,222,234],[81,93,94,95],[231,219,207,208,220,232],[1,2,14,13],[35,47,46,34],[7,19,31,30,18],[227,226,238,239],[144,145,133,132],[192,193,205,204,216,228],[23,22,10,11],[159,158],[157,156],[155,154,166,167],[6,5,17,16,4],[48,49,61,60],[12,0],[209,221,233],[71,70,82,83],[191,190,178,179],[110,109,108],[86,74,73,72],[58,59],[131,130,118,119],[214,215],[84,85,97,96],[181,180],[106,107]]
  };
  function quality({w,h,paths}){
    const size=sizes[w];
    if(!size||size.h!==h||paths.length<size.min||paths.length>size.max) return false;
    if(paths.reduce((sum,p)=>sum+p.length,0)<w*h*.94) return false;
    // Keep even a nearly full board from having a single conspicuous void.
    const occupied=new Uint8Array(w*h), {neighbors}=table(w);
    for(const path of paths) for(const i of path) occupied[i]=1;
    for(let i=0;i<occupied.length;i++){
      if(occupied[i]) continue;
      const group=[i];occupied[i]=1;
      for(const j of group) for(const k of neighbors[j]){
        if(occupied[k]) continue;
        if(group.length===3) return false;
        group.push(k);occupied[k]=1;
      }
    }
    return true;
  }
  function validateGraph(board){
    const graph=G.analyze(board);
    if(graph.free.length>board.paths.length*.78||
       !G.gentle(graph)||G.solve(board).length!==board.paths.length) return false;
    board.colors=G.colorize(board);
    return true;
  }
  function certify(board){return quality(board)&&validateGraph(board);}
  function template(w){
    const board={w,h:sizes[w].h,paths:templates[w].map(p=>p.slice())};
    if(!certify(board)) throw Error('Invalid fallback');
    return board;
  }
  function generate(w,seed,limit=24,target=3){
    if(!Object.hasOwn(sizes,w)) throw Error('Unsupported size');
    const rng=random(seed), stats={attempts:0,quality:0,closure:0,fallback:false};
    for(let i=0;i<limit;i++){
      stats.attempts++;
      const board=build(w,rng,target);
      if(!quality(board)){stats.quality++;continue;}
      if(!validateGraph(board)){stats.closure++;continue;}
      return {board,stats};
    }
    stats.fallback=true;
    return {board:template(w),stats};
  }
  // The cadence changes which certified board we keep, never its rules.
  const cadence=[3,3,3,4,2,3,4,5,2];
  function measure(board){
    const graph=G.analyze(board), depths=[];
    let bends=0;
    for(const i of graph.order){
      depths[i]=1+Math.max(0,...[...graph.blockers[i]].map(j=>depths[j]));
      const path=board.paths[i];
      for(let k=2;k<path.length;k++) if(path[k]-path[k-1]!==path[k-1]-path[k-2]) bends++;
    }
    return {depth:Math.max(...depths),bends,free:graph.free.length};
  }
  function waveScore(board,index){
    const target=cadence[index%cadence.length], {depth,bends,free}=measure(board);
    return -100*Math.abs(depth-target)+(target>=4?bends-free:target===2?free-bends:0);
  }
  function waveBoard(w,seed,index){
    const target=cadence[index%cadence.length], rng=random(seed);
    let best, score=-Infinity;
    for(let i=0;i<5;i++){
      const {board}=generate(w,Math.floor(rng()*4294967296),24,target);
      const value=waveScore(board,index);
      if(value>score){best=board;score=value;}
      if(target===3&&score===0) break;
    }
    return best;
  }
  Object.assign(G,{installGenerator,sizes,template,waveBoard,generate,random,build,certify,measure,waveScore,cadence});
})();