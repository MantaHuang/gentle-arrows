'use strict';
(function installColors(){
  const G=globalThis.Gentle;
  const palette=[
    ['#204C7B','#75A9E3'],['#008278','#57D6C0'],['#A95A1F','#F2B768'],
    ['#793455','#D289B7'],['#526924','#B3D982'],['#7355AD','#B799F1'],['#C24952','#F98E84']
  ];
  function lab(hex){
    const [r,g,b]=hex.slice(1).match(/../g).map(v=>{
      const c=parseInt(v,16)/255;
      return c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4;
    });
    const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),
          m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),
          s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
    return [.2104542553*l+.793617785*m-.0040720468*s,
      1.9779984951*l-2.428592205*m+.4505937099*s,
      .0259040371*l+.7827717662*m-.808675766*s];
  }
  const labs=palette.map(p=>p.map(lab));
  const distances=labs.map((a,i)=>labs.map((b,j)=>{
    const d=a.map((v,t)=>Math.hypot(...v.map((c,k)=>c-b[t][k])));
    return .5*Math.min(...d)+.25*(d[0]+d[1])-([i,j].sort().join()==='2,6'?.09:0);
  }));
  // Contract each connected path in the square grid. Edge multiplicity
  // is the total length of shared boundaries, independent of exit rays.
  function adjacency({paths,w,h}){
    const cells=Array(w*h).fill(-1), graph=paths.map(()=>new Map());
    paths.forEach((p,i)=>p.forEach(c=>{cells[c]=i;}));
    cells.forEach((i,c)=>{
      if(i<0) return;
      for(const j of [c%w<w-1?cells[c+1]:-1,c+w<w*h?cells[c+w]:-1]){
        if(j<0||j===i) continue;
        const n=(graph[i].get(j)||0)+1;
        graph[i].set(j,n); graph[j].set(i,n);
      }
    });
    return graph;
  }
  function peel(graph){
    const remaining=new Set(graph.keys()), stack=[], colors=[];
    while(remaining.size){
      const i=[...remaining].find(i=>[...graph[i].keys()].filter(j=>remaining.has(j)).length<=5);
      if(i===undefined) throw Error('Nonplanar adjacency');
      stack.push(i); remaining.delete(i);
    }
    for(const i of stack.reverse()){
      const used=new Set([...graph[i].keys()].map(j=>colors[j]));
      colors[i]=[0,1,2,3,4,5].find(c=>!used.has(c));
    }
    return colors;
  }
  function colorize(board){
    // Seeded ties keep restored boards stable without preferring early IDs or palette slots.
    const rng=G.random(board.colorSeed??1);
    const graph=adjacency(board), colors=[], counts=palette.map(()=>0);
    const remaining=new Set(graph.keys()), used=new Uint8Array(graph.length);
    const saturation=new Uint8Array(graph.length);
    while(remaining.size){
      let id, priority=-1;
      for(const i of remaining){
        const rank=saturation[i]*1000+graph[i].size*10+board.paths[i].length+rng();
        if(rank>priority){id=i; priority=rank;}
      }
      let best=-Infinity, pick;
      for(let c=0;c<palette.length;c++){
        let score=-counts[c]*.19, min=.4;
        for(const [j,n] of graph[id]){
          const k=colors[j];
          if(k===c){score=-Infinity;break;}
          if(k==null) continue;
          const d=distances[c][k]; min=Math.min(min,d);
          score+=d*(1+.55*(n-1));
        }
        score+=min*2+rng()*1e-7;
        if(score>best){pick=c;best=score;}
      }
      if(pick===undefined) return peel(graph);
      colors[id]=pick; counts[pick]++; remaining.delete(id);
      // Seven palette entries fit in a byte. This mask indexes colors only.
      for(const j of graph[id].keys()){
        if(used[j]&(1<<pick)) continue;
        used[j]|=1<<pick;saturation[j]++;
      }
    }
    return colors;
  }
  Object.assign(G,{installColors,palette,adjacency,peel,colorize});
})();