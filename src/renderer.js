'use strict';
(() => {
  const G=globalThis.Gentle, maxZoom=4;
  const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
  const add=([x,y],[a,b],s=1)=>[x+s*a,y+s*b];
  const dist=([x,y],[a,b])=>Math.hypot(x-a,y-b);
  const mid=(a,b)=>add(a,add(b,a,-1),.5);
  class View {
    constructor(width,height,w,h){
      Object.assign(this,{width,height,w,h});
      this.base=Math.min(width/w,height/h);
      this.center=[width/2,height/2];
      this.origin=[(w-1)/2,(h-1)/2];
      this.set(1,[0,0]);
    }
    get cell(){return this.base*this.zoom;}
    screen(p){return add(add(this.center,this.offset),add(p,this.origin,-1),this.cell);}
    grid(p){return add(this.origin,add(add(p,this.center,-1),this.offset,-1),1/this.cell);}
    set(zoom,offset){
      this.zoom=clamp(zoom,1,maxZoom);
      this.offset=offset.map((x,i)=>{
        const limit=((i?this.h:this.w)-1)*this.cell/2;
        return clamp(x,-limit,limit);
      });
      return this;
    }
    anchor(zoom,grid,point){
      const z=clamp(zoom,1,maxZoom);
      return this.set(z,add(add(point,this.center,-1),add(grid,this.origin,-1),-this.base*z));
    }
  }
  function segmentDistance(p,a,b){
    const [dx,dy]=add(b,a,-1), [x,y]=add(p,a,-1);
    const t=clamp((dx*x+dy*y)/(dx*dx+dy*dy||1),0,1);
    return dist(p,add(a,[dx,dy],t));
  }
  // Unit-speed sliding window over the original path extended to infinity.
  function slide(path,w,travel){
    const d=G.direction(path,w), n=path.length-1;
    function point(s){
      if(s>=n) return add(G.xy(path[n],w),d,s-n);
      const k=Math.floor(s);
      const p=G.xy(path[k],w);
      return add(p,add(G.xy(path[k+1],w),p,-1),s-k);
    }
    const line=[point(travel)];
    for(let i=Math.floor(travel)+1;i<=n&&i<travel+n;i++) line.push(G.xy(path[i],w));
    line.push(point(travel+n));
    return line;
  }
  function metrics(s){
    const tight=clamp((48-s)/20,0,1);
    return {stroke:s*(.151+.026*tight),bend:s*(.21+.03*tight),
      length:s*(.46+.044*tight),half:s*(.255+.02*tight)};
  }
  function shape(path,view,travel=0,nudge=0){
    const d=G.direction(path,view.w), s=view.cell;
    const line=slide(path,view.w,travel).map(p=>view.screen(p));
    const {length,half}=metrics(s);
    const tip=add(line.at(-1),d,.29*s+nudge);
    line[line.length-1]=tip;
    const side=[-d[1],d[0]], root=add(tip,d,-length);
    return {line,root,head:[add(root,side,half),tip,add(root,side,-half)]};
  }
  function hit(board,active,view,p,graph){
    const s=view.cell, radius=Math.min(24,.48*s), results=[];
    for(const id of active){
      if(!inView(board.paths[id],view))continue;
      const {line,head,root}=shape(board.paths[id],view);
      if((graph?.missing[id]||graph?.tone[id])&&dist(line[0],p)<=iconSize(s)*.47)return [id];
      // Include the base of the solid triangle as well as its sides.
      head.push(head[0]);
      let distance=segmentDistance(p,root,head[0]);
      for(const points of [head,line]){
        for(let i=1;i<points.length;i++) distance=Math.min(distance,segmentDistance(p,points[i-1],points[i]));
      }
      if(distance<=radius) results.push({id,distance,direct:distance<=metrics(s).stroke/2+2});
    }
    results.sort((a,b)=>a.distance-b.distance);
    if(!results.length) return [];
    if(results[0].direct) return [results[0].id];
    return results.filter(r=>r.distance-results[0].distance<4).map(r=>r.id);
  }
  function travelToExit(path,w,h,v){
    const [dx,dy]=G.direction(path,w), [x,y]=G.xy(path.at(-1),w);
    const grid=dx>0?w-x:dx<0?x+1:dy>0?h-y:y+1;
    const [a,b]=v?v.screen([x,y]):[0,0];
    const edge=v?1+(dx>0?v.width-a:dx<0?a:dy>0?v.height-b:b)/v.cell:0;
    return path.length-1+Math.max(grid,edge);
  }
  const boxes=new WeakMap();
  function inView(path,v){
    let box=boxes.get(path);
    if(!box){
      const points=path.map(i=>G.xy(i,v.w)),x=points.map(p=>p[0]),y=points.map(p=>p[1]);
      box=[[Math.min(...x)-.55,Math.min(...y)-.55],[Math.max(...x)+.55,Math.max(...y)+.55]];
      boxes.set(path,box);
    }
    const [a,b]=v.screen(box[0]),[x,y]=v.screen(box[1]);
    return x>=0&&y>=0&&a<=v.width&&b<=v.height;
  }
  function lost(board,active,v){
    let best=Infinity,delta;
    for(const id of active)for(const c of board.paths[id]){
      const [x,y]=v.screen(G.xy(c,v.w));
      if(x>=0&&x<=v.width&&y>=0&&y<=v.height)return null;
      const d=[clamp(x,24,v.width-24)-x,clamp(y,24,v.height-24)-y],len=Math.hypot(...d);
      if(len<best){delta=d;best=len;}
    }
    if(!delta)return null;
    return {offset:add(v.offset,delta),label:'箭在'+(delta[0]>0?'左':delta[0]<0?'右':'')+
      (delta[1]>0?'上':delta[1]<0?'下':'')+' · 归位'};
  }
  function dragDelta(g,p,z){
    const d=add(p,g.last,-1),length=dist(p,g.last);
    if(!g.drag&&length<=g.slop)return null;
    const scale=(1+.14*clamp((2.2-z)/1.2,0,1))*(g.drag?1:1-g.slop/length);
    g.drag=true;g.last=p;return d.map(x=>x*scale);
  }
  const iconSize=s=>Math.min(44,Math.max(s*.88,Math.min(s,21)));
  // One vector vocabulary is shared by the board, first-use card and guide.
  function emblem(ctx,point,size,kind,dark,filled=[],angle=0){
    ctx.save();ctx.translate(...point);ctx.scale(size/24,size/24);ctx.rotate(angle);
    ctx.lineCap='round';ctx.lineJoin='round';
    const ice=kind==='frost',silver=kind.startsWith('silver');
    const bg=ice||silver?(dark?'#17374A':'#E6F7FF'):(dark?'#412E18':'#FFF4CF');
    const ink=ice||silver?(dark?'#BCEAFF':'#204F70'):(dark?'#FFDF97':'#794713');
    function poly(points,close=false){
      ctx.beginPath();ctx.moveTo(...points[0]);
      for(const p of points.slice(1))ctx.lineTo(...p);
      if(close)ctx.closePath();ctx.stroke();
    }
    function ring(x,y,r,diamond=false){
      ctx.beginPath();
      if(diamond){ctx.moveTo(x,y-r);ctx.lineTo(x+r,y);ctx.lineTo(x,y+r);ctx.lineTo(x-r,y);ctx.closePath();}
      else ctx.arc(x,y,r,0,2*Math.PI);
    }
    ctx.fillStyle=bg;ctx.strokeStyle=ink;ctx.lineWidth=1.45;
    ring(0,0,11);ctx.fill();ctx.stroke();ctx.lineWidth=2.1;
    if(ice){
      for(let i=0;i<6;i++){poly([[0,0],[0,-7.6]]);poly([[-2,-5],[0,-3.5],[2,-5]]);ctx.rotate(Math.PI/3);}
    }else if(kind.endsWith('Key')){
      ctx.rotate(-Math.PI/4);ring(-4,0,3.6,silver);ctx.stroke();
      poly([[0,0],[7.6,0],[7.6,3]]);poly([[4,0],[4,2.4]]);
    }else{
      ctx.beginPath();ctx.arc(0,-2,3.6,Math.PI,2*Math.PI);ctx.lineTo(3.6,1);ctx.stroke();
      poly([[-3.6,-2],[-3.6,0]]);
      ctx.fillStyle=ink;ctx.beginPath();
      if(ctx.roundRect)ctx.roundRect(-6,-1,12,8,1.6);else ctx.rect(-6,-1,12,8);
      ctx.fill();
      ctx.strokeStyle=ctx.fillStyle=bg;ctx.lineWidth=1.2;
      if(kind==='double'||kind==='merge'){
        for(let i=0;i<2;i++){
          ring(i?2.8:-2.8,3,1.95,!!i);
          if(filled[i]){ctx.fillStyle=dark?'#65F2C5':'#5FFEDB';ctx.fill();}else ctx.stroke();
        }
      }else{
        ring(0,2.6,1.7,silver);ctx.fill();poly([[0,3],[0,5]]);
      }
      if(kind==='relay'){
        ctx.fillStyle=dark?'#BCEAFF':'#9DDFFF';ctx.strokeStyle='#204F70';
        ring(6,-5,3.6,true);ctx.fill();ctx.stroke();
      }
    }
    ctx.restore();
  }
  function edgeMarker(ctx,v,p,color,dark){
    if(p[0]>=0&&p[1]>=0&&p[0]<=v.width&&p[1]<=v.height)return;
    const [dx,dy]=add(p,v.center,-1);
    const k=Math.min((v.center[0]-13)/Math.abs(dx),(v.center[1]-13)/Math.abs(dy));
    ctx.save();ctx.translate(...add(v.center,[dx,dy],k));ctx.rotate(Math.atan2(dy,dx));
    ctx.fillStyle=dark?'#172129':'#fffefa';ctx.strokeStyle=color;ctx.lineWidth=1.6;
    ctx.beginPath();ctx.arc(0,0,11,0,Math.PI*2);ctx.fill();ctx.stroke();
    ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(-2,-5);ctx.lineTo(3,0);ctx.lineTo(-2,5);ctx.stroke();ctx.restore();
  }
  function draw(ctx,board,graph,v,fx,now,dark){
    const s=v.cell, {stroke,bend}=metrics(s);
    ctx.clearRect(0,0,v.width,v.height);
    ctx.lineCap='round';ctx.lineJoin='round';
    ctx.fillStyle=dark?'#35434c':'#E2E0D7';
    for(let i=0;i<board.w*board.h;i++){
      if(!board.mask[i]||graph.cells[i]!==-1) continue;
      const [x,y]=v.screen(G.xy(i,board.w));
      ctx.beginPath();ctx.arc(x,y,clamp(s*.033,1.05,2.05),0,Math.PI*2);ctx.fill();
    }
    function line(...pieces){
      ctx.beginPath();
      for(const points of pieces){
        ctx.moveTo(...points[0]);
        for(let i=1;i<points.length;i++) ctx.lineTo(...points[i]);
      }
      ctx.stroke();
    }
    function arrow(id,travel=0){
      const path=board.paths[id], c=G.palette[board.colors[id]][+dark];
      const mark=fx.mark;
      let nudge=0, shake=0, glow=fx.selected.includes(id)?.34:0;
      if(mark){
        const f=clamp((now-mark.start)/mark.duration,0,1);
        if(mark.ids.includes(id)) glow=Math.max(glow,(1-f**4)*.28);
        if(mark.kind==='lock'&&!fx.reduced){
          if(mark.ids.includes(id)) glow=.16+.32*Math.sin(f*Math.PI);
          if(id===mark.source) shake=.25*Math.sin(7*Math.PI*f)*(1-f)**3;
        }
        if(id===mark.source&&mark.kind==='nudge'&&!fx.reduced) nudge=Math.min(.14*s,4)*Math.sin(Math.PI*f);
        if(id===mark.source && mark.blocker){
          if(!fx.reduced) nudge=2.7*Math.sin(Math.PI*Math.min(1,f*3));
          ctx.save(); ctx.strokeStyle=c;ctx.globalAlpha=(1-f**3)*.7;
          ctx.lineWidth=2.5;ctx.setLineDash([3,6]);
          const a=v.screen(G.xy(path.at(-1),board.w)), d=G.direction(path,board.w);
          const b=v.screen(G.xy(mark.blocker.cell,board.w));
          line([add(a,d,s*.21),b]);ctx.setLineDash([]);
          ctx.beginPath();ctx.arc(...b,s*.165,0,Math.PI*2);ctx.stroke();ctx.restore();
        }
      }
      const {line:body,head,root}=shape(path,v,travel,nudge);
      body[body.length-1]=root;
      ctx.strokeStyle=ctx.fillStyle=c;
      ctx.beginPath();ctx.moveTo(...body[0]);
      for(let i=1;i<body.length-1;i++){
        const a=body[i-1], b=body[i], d=body[i+1];
        ctx.arcTo(...b,...d,Math.min(bend,dist(a,b)*.48,dist(b,d)*.48));
      }
      ctx.lineTo(...root);
      if(glow){
        ctx.globalAlpha=glow;ctx.lineWidth=stroke+s*.24;ctx.stroke();ctx.globalAlpha=1;
      }
      ctx.lineWidth=stroke;ctx.stroke();
      ctx.beginPath();ctx.moveTo(...head[0]);
      ctx.lineTo(...head[1]);ctx.lineTo(...head[2]);ctx.closePath();
      if(glow){ctx.globalAlpha=glow;ctx.lineWidth=s*.24;ctx.stroke();ctx.globalAlpha=1;}
      ctx.lineWidth=.043*s;ctx.stroke();ctx.fill();
      if(fx.shine?.ids.includes(id)&&graph.active.includes(id)){
        const f=clamp((now-fx.shine.start)/fx.shine.duration,0,1);
        ctx.save();ctx.globalAlpha=.78*Math.sin(f*Math.PI);
        ctx.shadowColor=ctx.fillStyle=ctx.strokeStyle=dark?'#fff3b8':'#ffd071';
        ctx.shadowBlur=12;ctx.lineWidth=.14*s;ctx.stroke();ctx.fill();ctx.restore();
      }
      if(graph.gone.has(id))return;
      const gate=graph.gates[id],tone=graph.tone[id],missing=graph.missing[id];
      let kind,filled=[];
      if(missing){
        if(gate.frost)kind='frost';
        else if(gate.all.length===2){
          kind='double';
          filled=['gold','silver'].map(c=>gate.all.some(j=>graph.tone[j]===c&&graph.gone.has(j)));
        }else kind=tone?'relay':graph.tone[missing[0]]+'Lock';
      }else if(tone)kind=tone+'Key';
      const opening=fx.unlocks?.find(a=>a.id===id);
      if(opening){
        const t=clamp((now-opening.start)/opening.duration,0,1);
        ctx.save();ctx.globalAlpha=(1-t)*.95;ctx.strokeStyle=gate.frost?'#65C7FF':'#FFB637';
        ctx.shadowBlur=12;ctx.shadowColor=ctx.strokeStyle;ctx.lineWidth=3;
        ctx.beginPath();ctx.arc(...body[0],iconSize(s)*(.44+t*.45),0,Math.PI*2);ctx.stroke();ctx.restore();
      }
      if(kind) emblem(ctx,body[0],iconSize(s),kind,dark,filled,shake);
    }
    for(const anim of fx.flights){
      const t=clamp((now-anim.start)/anim.duration,0,1);
      ctx.save();ctx.globalAlpha=(1-.52*Math.min(1,t*4))*Math.min(1,(1-t)*5);
      arrow(anim.id,anim.distance*(.42*t+.58*t*t));ctx.restore();
    }
    for(const id of graph.active)if(inView(board.paths[id],v))arrow(id);
    for(const id of new Set([...fx.selected,...(fx.mark?.ids||[])])){
      const path=board.paths[id],color=G.palette[board.colors[id]][+dark];
      const ends=fx.selected.includes(id)?[path[0],path.at(-1)]:[fx.mark.kind==='lock'?path[0]:path.at(-1)];
      for(const c of ends) edgeMarker(ctx,v,v.screen(G.xy(c,v.w)),color,dark);
    }
  }
  Object.assign(G,{maxZoom,View,clamp,add,mid,dist,slide,hit,travelToExit,draw,emblem,lost,dragDelta});
})();
