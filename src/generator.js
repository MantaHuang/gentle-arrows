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
    16:{h:24,exits:[1,3],depth:[18,28],short:.34,label:'挑战'},
    20:{h:30,exits:[1,3],depth:[28,42],short:.34,label:'大师'},
    22:{h:34,exits:[1,3],depth:[35,52],short:.34,label:'宗师'}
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
      if(shape==='lantern') return +(y<2?x>=Math.floor(w*.29):x+Math.floor((y-2)*.7)>=Math.round(w*.16));
      if(shape==='hourglass') return +(x>=Math.floor(y*.36));
      if(shape==='heart'){
        const edge=(b-h*.47)/(h*.52);
        if(edge>0) return +(x>=Math.min(w/2-1,Math.floor(edge*w*.5)));
        const dx=(x+.5-w*.25)/(w*.27),dy=(b+.5-h*.23)/(h*.23);
        return +(b>=h*.23||dx*dx+dy*dy<=1);
      }
      if(shape!=='plain') throw Error('Unknown shape');
      return 1;
    });
  }
  // Scan inward from the rectangle boundary. The prefix before a new head
  // contains only earlier arrows, silhouette holes and permanent gaps.
  function build(w,rng,shape='plain',dense=true){
    const {h}=sizes[w], {neighbors,lines}=table(w);
    const mask=shapeMask(w,shape), live=Uint8Array.from(mask), paths=[];
    const owner=new Int16Array(w*h).fill(-1);
    const [length,alpha,second]=w===10?[9,.035,1]:w===16?[14,.20,.48]:[w===22&&dense?(['heart','hourglass'].includes(shape)?10:12):w===20&&['heart','hourglass'].includes(shape)?13:15,.26,.48];
    const lead=Math.floor(rng()*4), extra=rng()<second;
    let gaps=Math.floor((w-6)/4);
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
    return {w,h,paths,mask,shape,keys:[],rules:[],colorSeed:Math.floor(rng()*4294967296)};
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
  const modes=[
    ['plain','none'],['plain','fork'],['plain','relay',false,false],['plain','double',false,false],
    ['plain','frost'],['plain','merge',false,false],['window','fork'],['court','double'],
    ['arches','relay'],['lantern','fork'],['hourglass','none'],['heart','none'],
    ['plain','relay',true],['plain','merge',true],['heart','fork'],['plain','none',false,false]
  ];
  const tours={
    10:[1,11,6,10,4,9,0,14],
    16:[1,11,3,9,2,10,4,6,8,0,7,14],
    20:[2,7,5,9,12,11,3,8,4,6,10,0],
    22:[13,15,11,5,12,3,9,2,10,5,7,15,4,2,8,3,1,5,14,2,6,3,0,15]
  };
  function variation(index,fun=true,w=16,all=false){
    if(!fun) return w===22&&index%2?15:0;
    const list=all&&w!==22?[13,3,2,4,5,14,12,9,8,7,6,10,1,11,15,0]:tours[w];
    return list[index%list.length];
  }
  function ancestors(model,order){
    const sets=[];
    for(const i of order){
      const a=sets[i]=new Set();
      for(const j of model.parents[i]){a.add(j);for(const k of sets[j])a.add(k);}
    }
    return sets;
  }
  // Select independent physical branches before adding forward-only key edges.
  function* decorate(b,rng,frost){
    if(b.kind==='none'&&!frost)return true;
    const base=G.compile(b),physical=base.state(),anc=ancestors(base,physical.order);
    const {w,h,kind,paths}=b;
    const tail=i=>G.xy(paths[i][0],w);
    const apart=(i,j)=>{
      const [x,y]=tail(i),[a,c]=tail(j);
      return Math.hypot((x-a)/w,(y-c)/h)>(w===10?.14:.18);
    };
    const picks=arr=>arr[Math.floor(rng()*arr.length)];
    if(kind!=='frost'&&kind!=='none'){
      const ids=base.ids.filter(i=>paths[i].length>=(w===10?2:4));
      const compatible=base.ids.map(i=>new Set(ids.filter(j=>i!==j&&!anc[i].has(j)&&!anc[j].has(i)&&apart(i,j))));
      const independent=(i,j)=>compatible[i].has(j);
      const pairs=base.ids.map(i=>ids.filter(j=>j>i&&independent(i,j)));
      let chosen, best=-Infinity;
      for(const a of ids){
        if(a%4===0)yield;
        for(const m of pairs[a]){
          const options=kind==='fork'?pairs[a]:pairs[m];
          for(const l of options){
            if(kind==='fork'&&(l<=m||!independent(m,l))) continue;
            if(kind==='double'&&!independent(a,l)) continue;
            if(!apart(a,l))continue;
            let j;
            if(kind==='merge'){
              const extra=[...compatible[m]].filter(t=>t<l&&independent(t,l)&&independent(t,a));
              if(!extra.length) continue;
              j=picks(extra);
            }
            const d=physical.depths;
            const score=rng()+.25*Number(base.children[l].size>0)+.2*Number(d[a]>=d[m])
              +.15*Number(d[m]>=d[l])-.02*Math.abs(d[a]-d[l])+.12*Number(d[m]>1);
            if(score>best){best=score;chosen=[a,m,l,j];}
          }
        }
      }
      if(!chosen) return false;
      G.setLocks(b,kind,chosen);
    }
    if(frost||kind==='frost'){
      const g=G.compile(b),a=ancestors(g,g.state().order),adj=G.adjacency(b);
      const usable=g.ids.filter(i=>paths[i].length>=3&&g.parents[i].size&&
        !b.keys.some(k=>k.id===i)&&!b.rules.some(r=>r.id===i)&&
        [...adj[i].keys()].some(j=>j<i)&&![...adj[i].keys()].some(j=>a[i].has(j)));
      if(!usable.length) return false;
      b.rules.push({id:picks(usable),frost:true});
    }
    return true;
  }
  function rhythm(model,rng){
    let all=0,narrow=0,single=0;
    for(let pass=0;pass<6;pass++){
      const gone=new Set();
      while(model.ids.length-gone.size>=9){
        const free=model.ids.filter(i=>!gone.has(i)&&model.allowed(i,gone));
        if(!free.length) return false;
        all++;if(free.length<=4)narrow++;if(free.length===1)single++;
        gone.add(free[Math.floor(rng()*free.length)]);
      }
    }
    return narrow>=.9*all&&single<=.45*all;
  }
  const within=(x,[a,b])=>x>=a&&x<=b;
  function eligible(b,g){
    return within(g.free.length,sizes[b.w].exits)&&within(g.depth,sizes[b.w].depth)&&
      (b.w!==22||b.paths.length>=65);
  }
  function certify(b){
    if(!Number.isInteger(b.w)||!Object.hasOwn(sizes,b.w)||!quality(b))return false;
    if(!Number.isInteger(b.mode)||modes[b.mode]?.[0]!==b.shape||modes[b.mode]?.[1]!==b.kind||
      !Array.isArray(b.keys)||!Array.isArray(b.rules))return false;
    const g=G.analyze(b);
    if(!eligible(b,g)||G.solve(b).length!==b.paths.length)return false;
    b.colors=G.colorize(b);return true;
  }
  function* attempt(w,mode,seed){
    const [shape,kind,frost,dense]=modes[mode],rng=random(seed);
    const b=build(w,rng,shape,dense);
    b.kind=kind;b.mode=mode;
    if(!quality(b)||w===22&&b.paths.length<65)return;
    yield;
    if(!(yield* decorate(b,rng,frost)))return;
    yield;
    const model=G.compile(b);
    if(!eligible(b,model.state())||!rhythm(model,rng))return;
    yield;
    if(G.solve(b).length!==b.paths.length)return;
    b.colors=G.colorize(b);
    return b;
  }
  function exhaust(stream){
    let r;do r=stream.next();while(!r.done);
    return r.value;
  }
  const candidate=(w,mode,seed)=>exhaust(attempt(w,mode,seed));
  const pools={
    10:[
      [1000001,1000003,1000007,1000010],
      [1001003,1001004,1001006,1001007],
      [1002003,1002007,1002011,1002015],
      [1003005,1003012,1003013,1003015],
      [1004013,1004016,1004037,1004046],
      [1005003,1005004,1005006,1005009],
      [1006002,1006003,1006010,1006012],
      [1007006,1007007,1007012,1007019],
      [1008008,1008009,1008010,1008012],
      [1009011,1009024,1009034,1009049],
      [1010000,1010019,1010021,1010024],
      [1011005,1011007,1011010,1011033,1011035,1011039,1011043],
      [1012020,1012024,1012025,1012032],
      [1013004,1013005,1013011,1013012],
      [1014016,1014018,1014023,1014025,1014032,1014033,1014038],
      [1015001,1015003,1015005,1015007]
    ],
    16:[
      [1600000,1600003,1600008,1600009],
      [1601000,1601005,1601006,1601016],
      [1602001,1602003,1602006,1602007],
      [1603004,1603006,1603007,1603010],
      [1604034,1604038,1604068,1604079],
      [1605001,1605004,1605006,1605008],
      [1606002,1606009,1606012,1606019],
      [1607001,1607007,1607008,1607012],
      [1608001,1608011,1608016,1608018],
      [1609002,1609005,1609011,1609012],
      [1610000,1610017,1610020,1610039],
      [1611011,1611014,1611025,1611027,1611036,1611057,1611069],
      [1612029,1612042,1612053,1612068],
      [1613006,1613029,1613034,1613035],
      [1614001,1614004,1614006,1614030,1614036,1614052,1614059],
      [1615001,1615005,1615007,1615013]
    ],
    20:[
      [2000011,2000012,2000013,2000014],
      [2001003,2001008,2001009,2001011],
      [2002000,2002002,2002010,2002011],
      [2003004,2003007,2003010,2003012],
      [2004009,2004012,2004031,2004032],
      [2005010,2005016,2005023,2005024],
      [2006006,2006009,2006011,2006016],
      [2007002,2007003,2007010,2007011],
      [2008000,2008002,2008003,2008020],
      [2009000,2009001,2009003,2009004],
      [2010004,2010008,2010035,2010041],
      [2011000,2011010,2011012,2011024,2011045,2011055,2011061],
      [2012003,2012007,2012032,2012037],
      [2013030,2013038,2013041,2013042],
      [2014007,2014040,2014041,2014044,2014055,2014066,2014082],
      [2015003,2015007,2015008,2015009]
    ],
    22:[
      [2200001,2200002,2200011,2200012],
      [2201000,2201008,2201009,2201010],
      [2202002,2202003,2202005,2202006],
      [2203003,2203005,2203008,2203009],
      [2204004,2204025,2204032,2204058],
      [2205001,2205002,2205003,2205009],
      [2206001,2206002,2206008,2206011],
      [2207000,2207001,2207003,2207004],
      [2208001,2208019,2208020,2208022],
      [2209002,2209006,2209015,2209024],
      [2210019,2210051,2210066,2210068],
      [2211011,2211023,2211027,2211029,2211054,2211065,2211067],
      [2212003,2212006,2212010,2212019],
      [2213002,2213023,2213044,2213051],
      [2214016,2214017,2214023,2214033,2214035,2214039,2214060],
      [2215004,2215005,2215009,2215015]
    ]
  };
  function signature(board){return board.w+'|'+board.paths.map(p=>p.join(',')).sort().join('|');}
  // Every mode has at least 14 geometries. A heart only mirrors sideways.
  function* preset(w,mode=1,slot=0,recent=[]){
    const row=pools[w][mode],count=row.length*(modes[mode][0]==='heart'?2:4);
    for(let i=0;i<count;i++){
      const k=(slot+i)%count,mirror=Math.floor(k/row.length);
      const b=yield* attempt(w,mode,row[k%row.length]);
      if(!b)continue;
      if(mirror) b.paths=b.paths.map(p=>p.map(j=>{
        const [x,y]=G.xy(j,w);
        return (mirror&1?w-1-x:x)+w*(mirror&2?b.h-1-y:y);
      }));
      if(!recent.includes(signature(b))&&certify(b))return b;
    }
    throw Error('No certified preset');
  }
  const template=(...args)=>exhaust(preset(...args));
  // A fixed attempt budget keeps async, worker and synchronous results identical.
  function* trials(w,seed,mode,recent=[],limit=32){
    if(!Object.hasOwn(sizes,w)||!modes[mode])throw Error('Bad selection');
    const stats={attempts:0,fallback:false};
    while(stats.attempts<limit){
      const b=yield* attempt(w,mode,seed+743*++stats.attempts);
      if(b&&!recent.includes(signature(b)))return {board:b,stats};
      yield;
    }
    stats.fallback=true;
    return {board:yield* preset(w,mode,seed>>>0,recent),stats};
  }
  const generate=(...args)=>exhaust(trials(...args));
  const waveBoard=(...args)=>generate(...args).board;
  async function localBoard(w,seed,mode,recent=[],pause=()=>new Promise(r=>setTimeout(r,0))){
    const stream=trials(w,seed,mode,recent);
    await pause();
    let start=performance.now(),first=true;
    for(;;){
      const step=stream.next();
      if(step.done)return step.value.board;
      if(first||performance.now()-start>=5){await pause();start=performance.now();first=false;}
    }
  }
  Object.assign(G,{installGenerator,sizes,shapeMask,random,build,certify,quality,variation,candidate,modes,pools,
    template,signature,generate,waveBoard,localBoard});
})();
