'use strict';
(() => {
  const G=globalThis.Gentle, $=s=>document.querySelector(s);
  const canvas=$('#board'), ctx=canvas.getContext('2d'), drawer=$('#drawer');
  const system=matchMedia('(prefers-color-scheme: dark)'), key='gentle-arrows.v2';
  const options={theme:'light',sound:false,haptic:true,reduce:matchMedia('(prefers-reduced-motion: reduce)').matches};
  const intro='轻点箭头，让它沿箭尖方向飞出';
  const seed=()=>Math.floor(Math.random()*4294967296);
  let game,graph,view,phase=0,dark,locked=false,frame=0,tween,noticeTimer,audio;
  let queue=[],restoreView,entryAnimation,worker;
  const waiting=new Map();
  let serial=0;
  const fx={flights:[],selected:[],mark:null,reduced:false};
  const pointers=new Map();
  let gesture;
  function load(){
    try{
      const saved=JSON.parse(localStorage.getItem(key));
      if(!saved) return;
      function validate(item){
        const b=item.board;
        if(!Number.isInteger(b.w)||!G.certify(b)||!Array.isArray(item.removed)) throw Error();
        const state=new G.Session(b), graph=state.graph, gone=new Set();
        for(const id of item.removed){
          if(!Number.isInteger(id)||!graph.blockers[id]||gone.has(id)) throw Error();
          for(const blocker of graph.blockers[id]) if(!gone.has(blocker)) throw Error();
          gone.add(id);state.removed.push(id);
        }
        return state;
      }
      const state=validate(saved);
      state.past=saved.past.slice(-12).map(value=>{
        const {board,removed}=validate(value);return {board,removed};
      });
      if(!['light','dark','auto'].includes(saved.options.theme)) throw Error();
      for(const name of ['sound','haptic','reduce']) if(typeof saved.options[name]!=='boolean') throw Error();
      Object.assign(options,saved.options);
      phase=Number.isSafeInteger(saved.phase)&&saved.phase>=0?saved.phase:0;
      if(saved.camera?.length===3&&saved.camera.every(Number.isFinite)) restoreView=saved.camera;
      game=state;
    }catch{ /* Storage can be unavailable, full, or contain an older schema. */ }
  }
  function save(){
    try{
      const camera=[view.zoom,...view.grid(view.center)];
      localStorage.setItem(key,JSON.stringify({...game,phase,options,camera}));
    }catch{ /* Play remains available without persistence. */ }
  }
  // A Blob of the same three local installers also works on file: origins
  // where browsers disallow workers loaded from a neighboring file.
  function startWorker(){
    function serve(){
      self.onmessage=({data:{id,w,seed,index}})=>{
        self.postMessage({id,board:self.Gentle.waveBoard(w,seed,index)});
      };
    }
    if(typeof Worker==='undefined'||!URL.createObjectURL) return;
    const source=[G.installCore,G.installColors,G.installGenerator,serve]
      .map(fn=>'('+fn.toString()+')();').join('\n');
    const url=URL.createObjectURL(new Blob(["'use strict';",source],{type:'text/javascript'}));
    try{
      worker=new Worker(url);
      worker.onmessage=({data:{id,board}})=>{
        waiting.get(id)?.resolve(board);waiting.delete(id);
      };
      worker.onerror=()=>{
        worker.terminate();worker=null;
        for(const {resolve,w,index} of waiting.values()) resolve(localBoard(w,index));
        waiting.clear();
      };
    }catch{worker=null;}
    finally{URL.revokeObjectURL(url);}
  }
  // Restricted webviews may disable workers. Yield between single tries.
  async function localBoard(w,index){
    const target=G.cadence[index%G.cadence.length], rng=G.random(seed());
    for(let i=0;i<24;i++){
      await new Promise(resolve=>setTimeout(resolve,12));
      const board=G.build(w,rng,target);
      if(G.certify(board)) return board;
    }
    return G.template(w);
  }
  function prepare(w,index){
    if(!worker) return localBoard(w,index);
    return new Promise(resolve=>{
      const id=++serial;
      waiting.set(id,{resolve,w,index});
      worker.postMessage({id,w,seed:seed(),index});
    });
  }
  function prefetch(){
    while(queue.length<2) queue.push(prepare(game.board.w,phase+queue.length+1));
  }
  function announce(message=intro,duration=1900){
    clearTimeout(noticeTimer);$('#notice').textContent=message;
    if(message!==intro) noticeTimer=setTimeout(()=>announce(),duration);
  }
  function theme(){
    dark=options.theme==='auto'?system.matches:options.theme==='dark';
    document.documentElement.classList.toggle('dark',dark);
    $('meta[name=theme-color]').content=dark?'#172129':'#F7F5EF';
    fx.reduced=options.reduce;
    request();
  }
  function feedback(){
    if(options.haptic) try{navigator.vibrate?.(10);}catch{}
    if(!options.sound) return;
    try{
      audio??=new AudioContext();
      if(audio.state==='suspended') audio.resume().catch(()=>{});
      const t=audio.currentTime;
      for(const [pitch,level] of [[560,.055],[1140,.019],[1810,.009]]){
        const o=audio.createOscillator(), amp=audio.createGain();
        o.frequency.setValueAtTime(pitch,t);o.frequency.exponentialRampToValueAtTime(pitch*.85,t+.05);
        amp.gain.setValueAtTime(.0001,t);amp.gain.exponentialRampToValueAtTime(level,t+.003);
        amp.gain.exponentialRampToValueAtTime(.0001,t+.092);
        o.connect(amp).connect(audio.destination);o.start(t);o.stop(t+.1);
      }
    }catch{}
  }
  function zoomControls(){
    const percent=Math.round(view.zoom*100);
    $('#scale').value=percent;
    $('#ratio').textContent=(percent/100).toFixed(percent%10?2:1)+'×';
    $('#minus').disabled=$('#home').disabled=percent===100;
    $('#plus').disabled=percent===G.maxZoom*100;
  }
  function refresh(){
    graph=game.graph;
    $('#size').textContent=G.sizes[game.board.w].label+' '+game.board.w+'×'+game.board.h;
    $('#undo').disabled=!game.removed.length&&!game.past.length;
    request();
  }
  function resize(reset=false){
    const {width,height}=canvas.getBoundingClientRect(), ratio=Math.min(devicePixelRatio||1,4);
    const old=view, {w,h}=game.board;
    canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    view=new G.View(width,height,w,h);
    if(restoreView){
      view.anchor(restoreView[0],restoreView.slice(1),view.center);restoreView=null;
    }else if(old&&!reset) view.anchor(old.zoom,old.grid(old.center),view.center);
    tween=null;cancelInput();zoomControls();request();
  }
  function request(){if(!frame) frame=requestAnimationFrame(paint);}
  function paint(now){
    frame=0;
    if(tween){
      const f=G.clamp((now-tween.start)/tween.duration,0,1), t=1-(1-f)**3;
      view.set(tween.z+(tween.end-tween.z)*t,G.add(tween.from,tween.delta,t),false);
      zoomControls();
      if(f===1){const done=tween.done;tween=null;save();done?.();}
    }
    if(fx.mark && now>=fx.mark.start+fx.mark.duration) fx.mark=null;
    fx.flights=fx.flights.filter(a=>now<a.start+a.duration);
    G.draw(ctx,game.board,graph,view,fx,now,dark);
    if(fx.flights.length||fx.mark||tween) request();
  }
  function moveTo(zoom,grid,done){
    const target=new G.View(view.width,view.height,view.w,view.h).anchor(zoom,grid,view.center);
    const delta=G.add(target.offset,view.offset,-1);
    if(options.reduce||Math.abs(zoom-view.zoom)+Math.hypot(...delta)<.001){
      view=target;zoomControls();request();save();done?.();return;
    }
    tween={z:view.zoom,end:target.zoom,from:view.offset,delta,start:performance.now(),duration:235,done};
    request();
  }
  function zoomTo(z,smooth=true){
    if(locked||pointers.size){zoomControls();return;}
    tween=null;
    const p=view.grid(view.center);
    if(smooth) moveTo(G.clamp(z,1,G.maxZoom),p);
    else{view.anchor(z,p,view.center);zoomControls();request();save();}
  }
  function cancelInput(){
    pointers.clear();gesture=null;fx.selected=[];request();
  }
  function resetFx(){
    cancelInput();tween=null;fx.mark=null;fx.flights=[];announce();
  }
  function mark(ids,duration,source,blocker){
    fx.mark={ids,start:performance.now(),duration,source,blocker};request();
  }
  function hint(){
    if(locked||pointers.size) return;
    const free=graph.free, id=free[Math.floor(Math.random()*free.length)];
    if(id==null) return;
    const path=game.board.paths[id], points=path.map(c=>G.xy(c,view.w));
    const outside=points.some(p=>view.screen(p).some((x,k)=>x<view.cell*.32||x>(k?view.height:view.width)-view.cell*.32));
    const light=()=>{mark([id],1700);announce('这支箭的前方是空的');};
    tween=null;fx.mark=null;
    if(outside){
      const target=points.at(-1).map((head,k)=>{
        const values=points.map(p=>p[k]), low=Math.min(...values), high=Math.max(...values);
        const half=(k?view.height:view.width)/(2*view.cell)-.38;
        return G.clamp((low+high)/2,head-half,head+half);
      });
      moveTo(view.zoom,target,light);
    }
    else light();
  }
  function select(ids){
    if(!ids.length) return;
    if(ids.length>1){mark(ids,850);announce('再轻点一下想移出的箭头');return;}
    const [id]=ids, blocker=graph.nearest[id];
    if(blocker){
      mark([blocker.id],720,id,blocker);announce('前面有箭挡着，试试先移开它');return;
    }
    if(!game.take(id)) return;
    feedback();fx.mark=null;
    const {w,h,paths}=game.board;
    const distance=G.travelToExit(paths[id],w,h);
    const duration=options.reduce?0:Math.min(460,210+distance*17);
    if(duration) fx.flights.push({id,start:performance.now(),duration,distance});
    refresh();save();
    if(!graph.active.length){
      locked=true;cancelInput();announce('');
      const end=Math.max(performance.now(),...fx.flights.map(a=>a.start+a.duration));
      setTimeout(()=>change('auto'),Math.max(0,end-performance.now())+350);
    }else announce();
  }
  async function change(mode,width=game.board.w){
    if(locked&&mode!=='auto') return;
    locked=true;
    resetFx();
    const undo=mode==='undo', same=width===game.board.w;
    if(undo||!same) queue=[];
    if(undo){
      game.undo();phase=Math.max(0,phase-1);
    }else{
      const next=await (queue.shift()??prepare(width,phase+1));
      game.change(next);phase++;
    }
    refresh();resize(true);save();prefetch();
    if(!options.reduce){
      entryAnimation=canvas.animate([{opacity:0},{opacity:1}],{duration:250,easing:'ease-out'});
      await entryAnimation.finished.catch(()=>{});
    }
    locked=false;
  }
  function undo(){
    if(locked||pointers.size) return;
    if(!game.removed.length){if(game.past.length) change('undo');return;}
    resetFx();game.undo();refresh();save();
  }
  function local(e){
    const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];
  }
  function beginGesture(click=false){
    const [a,b]=pointers.values();
    fx.selected=[];
    if(b){
      gesture={zoom:view.zoom,length:Math.max(1,G.dist(a,b)),anchor:view.grid(G.mid(a,b))};
    }else if(a){
      gesture={start:a,offset:view.offset,click};
      if(click) fx.selected=G.hit(game.board,graph.active,view,a);
    }else gesture=null;
    request();
  }
  // A second finger may land on the margin or toolbar instead of the board.
  document.addEventListener('pointerdown',e=>{
    if(e.target!==canvas&&pointers.size&&gesture){
      gesture.click=false;fx.selected=[];request();
    }
  },true);
  canvas.addEventListener('pointerdown',e=>{
    if(locked||e.button!==0||drawer.open) return;
    canvas.setPointerCapture(e.pointerId);tween=null;fx.mark=null;
    pointers.set(e.pointerId,local(e));beginGesture(pointers.size===1&&e.isPrimary);
  });
  function pointerMove(e){
    if(!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId,local(e));
    const [a,b]=pointers.values();
    if(b){
      const zoom=gesture.zoom*G.dist(a,b)/gesture.length;
      view.anchor(zoom,gesture.anchor,G.mid(a,b),true);zoomControls();
    }else{
      if(G.dist(a,gesture.start)>8){gesture.click=false;fx.selected=[];}
      if(!gesture.click && view.zoom>1) view.set(view.zoom,G.add(gesture.offset,G.add(a,gesture.start,-1)),true);
    }
    request();
  }
  function finish(e,cancel=false){
    if(!pointers.has(e.pointerId)) return;
    if(!cancel) pointerMove(e);
    const ids=gesture.click&&!cancel?fx.selected:[];
    pointers.delete(e.pointerId);beginGesture(false);
    if(!pointers.size){
      if(view.zoom<1.005) view.set(1,[0,0]);
      view.set(view.zoom,view.offset);zoomControls();save();
      if(!locked) select(ids);
    }
  }
  canvas.addEventListener('pointermove',pointerMove);
  canvas.addEventListener('pointerup',e=>finish(e));
  for(const name of ['pointercancel','lostpointercapture']) canvas.addEventListener(name,e=>finish(e,true));
  $('#hint').onclick=hint;
  $('#undo').onclick=undo;
  $('#next').onclick=()=>{if(!pointers.size) change('next');};
  $('#scale').oninput=e=>zoomTo(Number(e.target.value)/100,false);
  $('#minus').onclick=()=>zoomTo((tween?.end??view.zoom)-.2);
  $('#plus').onclick=()=>zoomTo((tween?.end??view.zoom)+.2);
  $('#home').onclick=()=>zoomTo(1);
  function settings(){
    if(locked||pointers.size) return;
    cancelInput();
    $('input[name=theme][value='+CSS.escape(options.theme)+']').checked=true;
    $('input[name=width][value="'+game.board.w+'"]').checked=true;
    for(const k of ['sound','haptic','reduce']) $('#'+k).checked=options[k];
    drawer.showModal();
  }
  $('#settings').onclick=$('#density').onclick=settings;
  $('#close').onclick=$('#done').onclick=()=>drawer.close();
  drawer.addEventListener('click',e=>{if(e.target===drawer) drawer.close();});
  drawer.addEventListener('change',e=>{
    const el=e.target;
    if(el.name==='width'){
      if(+el.value!==game.board.w){drawer.close();change('density',+el.value);}
      return;
    }
    if(el.name==='theme') options.theme=el.value;
    else options[el.id]=el.checked;
    theme();save();
    if(el.id==='sound'&&options.sound) feedback();
  });
  system.addEventListener('change',theme);
  window.addEventListener('pagehide',save);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){cancelInput();save();}else request();
  });
  load();
  game??=new G.Session(G.template(10));
  startWorker();
  refresh();resize();theme();save();prefetch();
  if(!graph.active.length) change('auto');
  new ResizeObserver(()=>resize()).observe(canvas);
})();