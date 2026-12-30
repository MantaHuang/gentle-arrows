'use strict';
(() => {
  const G=globalThis.Gentle, maxZoom=3.5;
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
    set(zoom,offset,elastic=false){
      this.zoom=clamp(zoom,1,maxZoom);
      this.offset=offset.map((x,i)=>{
        const limit=Math.max(0,((i?this.h:this.w)*this.cell-(i?this.height:this.width))/2);
        const v=clamp(x,-limit,limit);
        return elastic&&this.zoom>1 ? v+10*Math.tanh((x-v)/32) : v;
      });
      return this;
    }
    anchor(zoom,grid,point,elastic=false){
      const z=clamp(zoom,1,maxZoom);
      return this.set(z,add(add(point,this.center,-1),add(grid,this.origin,-1),-this.base*z),elastic);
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
  function hit(board,active,view,p){
    const s=view.cell, radius=Math.min(24,.48*s), results=[];
    for(const id of active){
      const {line,head,root}=shape(board.paths[id],view);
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
  function travelToExit(path,w,h){
    const [dx,dy]=G.direction(path,w), [x,y]=G.xy(path.at(-1),w);
    return path.length-1+(dx>0?w-x:dx<0?x+1:dy>0?h-y:y+1);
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
    // The emblem sits at the tail, leaving the direction triangle unobscured.
    function emblem(point,key,shake,opening){
      ctx.save();ctx.translate(...point);
      const unit=Math.max(18,s*.84)/24;
      ctx.scale(unit,unit);ctx.rotate(shake);
      if(opening){
        ctx.globalAlpha=1-opening**3;
        ctx.shadowBlur=12;ctx.shadowColor='#E6B14A';
      }
      ctx.fillStyle=dark?'#30291E':'#FFF9E9';
      ctx.strokeStyle=dark?'#F2C880':'#91602B';
      ctx.lineWidth=1.6;ctx.beginPath();ctx.arc(0,0,11,0,Math.PI*2);ctx.fill();ctx.stroke();
      ctx.shadowBlur=0;
      ctx.strokeStyle=ctx.fillStyle=dark?'#FFE1A1':'#654216';
      ctx.lineWidth=2.15;
      if(key){
        ctx.rotate(-Math.PI/4);
        ctx.beginPath();ctx.arc(-4,0,3.3,0,Math.PI*2);ctx.stroke();
        line([[-.6,0],[7,0],[7,2.7]],[[3.8,0],[3.8,2]]);
      }else{
        ctx.save();ctx.translate(-3.4,0);ctx.rotate(-Math.min(1,opening*3)*1.35);
        ctx.beginPath();ctx.moveTo(0,-.6);ctx.lineTo(0,-3);
        ctx.arc(3.4,-3,3.4,Math.PI,2*Math.PI);ctx.lineTo(6.8,-.6);ctx.stroke();
        ctx.restore();
        ctx.beginPath();ctx.rect(-5.4,-.6,10.8,7.2);ctx.fill();ctx.stroke();
        ctx.strokeStyle=dark?'#30291E':'#FFF9E9';ctx.lineWidth=1.8;line([[0,2],[0,4]]);
      }
      ctx.restore();
    }
    function arrow(id,travel=0){
      const path=board.paths[id], c=G.palette[board.colors[id]][+dark];
      const mark=fx.mark;
      let nudge=0, shake=0, glow=fx.selected.includes(id)?.28:0;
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
      const key=board.lockPair?.keyId===id, unlocking=fx.unlock?.id===id;
      if(graph.active.includes(id)&&((key&&graph.lockedId!=null)||id===graph.lockedId||unlocking)){
        emblem(body[0],key,shake,unlocking?clamp((now-fx.unlock.start)/fx.unlock.duration,0,1):0);
      }
    }
    for(const id of graph.active) arrow(id);
    for(const anim of fx.flights){
      const t=clamp((now-anim.start)/anim.duration,0,1);
      arrow(anim.id,anim.distance*(.42*t+.58*t*t));
    }
  }
  Object.assign(G,{maxZoom,View,clamp,add,mid,dist,slide,hit,travelToExit,draw});
})();