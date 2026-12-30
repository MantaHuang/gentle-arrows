'use strict';
(() => {
  const G=globalThis.Gentle, $=s=>document.querySelector(s);
  const canvas=$('#board'), ctx=canvas.getContext('2d'), drawer=$('#drawer');
  const system=matchMedia('(prefers-color-scheme: dark)'), key='gentle-arrows.v4';
  const switches=['sound','haptic','reduce','fun','immediate','badge','all'];
  const options={all:false,fun:true,immediate:false,badge:true,theme:'light',sound:false,haptic:true,reduce:matchMedia('(prefers-reduced-motion: reduce)').matches};
  const intro='轻点箭头，让它沿箭尖方向飞出';
  const seed=()=>Math.floor(Math.random()*4294967296);
  let game,graph,view,phase=0,dark,status='playing',frame=0,tween,noticeTimer,audio;
  let queue=[],overview,restoreView,entryAnimation,worker;
  const waiting=new Map();
  let serial=0;
  const fx={unlocks:[],flights:[],selected:[],mark:null,reduced:false};
  const pointers=new Map();
  let gesture;
  const guide=$('#guide'),chime=new G.Chime(),seenRules=new Set();
  const rules={
    fork:['一钥双锁','移走金钥匙，两把锁一起开','goldKey'],
    relay:['双色接力','拿金钥匙，再移走带银钥匙的箭','relay'],
    double:['双钥合锁','集齐圆形和菱形钥匙才能开锁','double'],
    merge:['接力汇合','用金钥匙取银钥匙，再配另一把金钥匙','merge'],
    frost:['轻霜破冰','移走贴着它的任意一支就能化霜','frost']
  };
  const busy=()=>status!=='playing'||drawer.open||guide.open;
  let version=0,sequence=0,autoTimer,clearedAt,warningTimer,teaching,skip;
  function load(){
    try{
      const saved=JSON.parse(localStorage.getItem(key));
      const old=saved?.options??JSON.parse(localStorage.getItem('gentle-arrows.v3'))?.options??
        JSON.parse(localStorage.getItem('gentle-arrows.v2'))?.options;
      if(['light','dark','auto'].includes(old?.theme)) options.theme=old.theme;
      for(const k of switches) if(typeof old?.[k]==='boolean') options[k]=old[k];
      if(!saved)return;
      const state=G.Session.restore(saved);
      phase=Number.isSafeInteger(saved.phase)&&saved.phase>=0?saved.phase:0;
      if(Array.isArray(saved.camera)&&saved.camera.length===3&&saved.camera.every(Number.isFinite)) restoreView=saved.camera;
      if(Array.isArray(saved.seenRules)) for(const name of saved.seenRules)if(Object.hasOwn(rules,name))seenRules.add(name);
      game=state;
    }catch{ /* Keep validated preferences if a snapshot is invalid. */ }
  }
  function save(){
    try{
      const v=overview?.view??view,camera=[v.zoom,...v.grid(v.center)];
      localStorage.setItem(key,JSON.stringify({...game,phase,options,camera,seenRules:[...seenRules]}));
    }catch{
      $('#unsaved').hidden=false;clearTimeout(warningTimer);
      warningTimer=setTimeout(()=>$('#unsaved').hidden=true,2400);
    }
  }
  // A Blob of the same three local installers also works on file: origins
  // where browsers disallow workers loaded from a neighboring file.
  function startWorker(){
    function serve(){
      self.onmessage=({data:{id,args}})=>{
        self.postMessage({id,board:self.Gentle.waveBoard(...args)});
      };
    }
    if(typeof Worker==='undefined'||!URL.createObjectURL) return;
    const source=[G.installCore,G.installColors,G.installGenerator,serve]
      .map(fn=>'('+fn.toString()+')();').join('\n');
    let url;
    try{
      url=URL.createObjectURL(new Blob(["'use strict';",source],{type:'text/javascript'}));
      const current=worker=new Worker(url);
      worker.onmessage=({data:{id,board}})=>{
        waiting.get(id)?.resolve(board);waiting.delete(id);
      };
      worker.onerror=e=>{
        e.preventDefault();if(worker!==current)return;
        worker.terminate();worker=null;
        for(const {resolve,args} of waiting.values()) resolve(G.localBoard(...args));
        waiting.clear();
      };
    }catch{worker=null;}
    finally{if(url)URL.revokeObjectURL(url);}
  }
  function recent(){
    return [...game.past,game].map(item=>G.signature(item.board));
  }
  function invalidate(){
    version++;queue=[];
    if(worker&&waiting.size){
      worker.terminate();worker=null;
      for(const task of waiting.values()) task.resolve(null);
      waiting.clear();startWorker();
    }
  }
  const modeAt=(w,index)=>G.variation(index,options.fun,w,options.all);
  function prepare(w,index){
    const mode=modeAt(w,index),args=[w,seed(),mode,recent()],stamp=version;
    const result=worker?new Promise(resolve=>{
      const id=++serial;
      waiting.set(id,{resolve,args});
      worker.postMessage({id,args});
    }):G.localBoard(...args,async()=>{
      await new Promise(r=>setTimeout(r,0));
      if(stamp!==version)throw Error('Superseded');
    });
    return {w,index,mode,stamp,result:result.catch(()=>null)};
  }
  function prefetch(){
    while(queue.length<2)queue.push(prepare(game.board.w,phase+queue.length+1));
  }
  function currentRules(){
    const names=new Set();
    if(game.board.kind!=='none') names.add(game.board.kind);
    if(game.board.rules.some(r=>r.frost))names.add('frost');
    return [...names];
  }
  function icon(el,name){
    const c=el.getContext('2d');
    c.clearRect(0,0,el.width,el.height);
    G.emblem(c,[el.width/2,el.height/2],el.width-2,rules[name][2],dark);
  }
  function announce(message=intro,duration=1900,done){
    clearTimeout(noticeTimer);teaching=null;
    $('#lesson').hidden=true;$('#notice').hidden=false;
    $('#notice').classList.toggle('badge',message.startsWith('刚完成'));
    $('#notice').textContent=message;
    if(message!==intro)noticeTimer=setTimeout(()=>{announce();(done??teach)();},duration);
  }
  function teach(){
    if(busy()||document.hidden)return;
    const name=currentRules().find(k=>!seenRules.has(k));
    if(!name||teaching)return;
    clearTimeout(noticeTimer);
    teaching=name;
    $('#notice').hidden=true;$('#lesson').hidden=false;
    icon($('#lesson canvas'),name);$('#lesson span').textContent=rules[name][1];
    seenRules.add(name);save();
    noticeTimer=setTimeout(()=>{announce();teach();},5800);
  }
  function theme(){
    dark=options.theme==='auto'?system.matches:options.theme==='dark';
    document.documentElement.classList.toggle('dark',dark);
    $('meta[name=theme-color]').content=dark?'#172129':'#F7F5EF';
    fx.reduced=options.reduce;
    if(teaching)icon($('#lesson canvas'),teaching);
    request();
  }
  function feedback(preview=false){
    if(!preview&&options.haptic) try{navigator.vibrate?.(10);}catch{}
    if(!options.sound) return;
    try{
      audio??=new AudioContext();
      if(audio.state==='suspended') audio.resume().catch(()=>{});
      const t=audio.currentTime,base=preview?392:chime.next(performance.now());
      for(const [pitch,level] of [[base,.048],[base*2,.012],[base*3,.005]]){
        const o=audio.createOscillator(), amp=audio.createGain();
        o.frequency.setValueAtTime(pitch,t);o.frequency.exponentialRampToValueAtTime(pitch*.995,t+.05);
        amp.gain.setValueAtTime(.0001,t);amp.gain.exponentialRampToValueAtTime(level,t+.003);
        amp.gain.exponentialRampToValueAtTime(.0001,t+.092);
        o.connect(amp).connect(audio.destination);o.start(t);o.stop(t+.1);
      }
    }catch{}
  }
  const moved=()=>view.zoom>1||Math.hypot(...view.offset)>.001;
  function zoomControls(){
    const percent=Math.round((overview?.view??view).zoom*100);
    $('#overview').hidden=!overview&&!moved();
    $('#scale').value=percent;
    const ratio=(percent/100).toFixed(percent%10?2:1)+'×';
    if($('#ratio').textContent!==ratio)$('#ratio').textContent=ratio;
    $('#ratio').setAttribute('aria-label','当前 '+ratio+'，轻点切换倍率');
    $('#minus').disabled=percent===100;
    $('#home').disabled=!!overview||!moved();
    $('#plus').disabled=percent===G.maxZoom*100;
    const lost=overview||pointers.size?null:G.lost(game.board,graph.active,view);
    $('#locate').hidden=!lost;
    if(lost)$('#locate').textContent=lost.label;
  }
  function protectView(){
    zoomControls();
    const lost=G.lost(game.board,graph.active,view);
    if(lost&&view.zoom===1){
      const target=new G.View(view.width,view.height,view.w,view.h).set(1,lost.offset);
      moveTo(1,target.grid(target.center));
    }
  }
  function refresh(){
    graph=game.graph;
    $('#level').textContent=(game.creditNo&&graph.active.length?'回看':'')+'第 '+(game.creditNo??game.completedTotal+1)+' 关';
    document.querySelector('header').classList.toggle('long', $('#level').textContent.length>=8);
    $('#size').textContent=G.sizes[game.board.w].label+' '+game.board.w+'×'+game.board.h;
    $('#undo').disabled=!game.removed.length&&!game.past.length;
    request();
  }
  function resize(reset=false){
    endOverview();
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
      view.set(tween.z+(tween.end-tween.z)*t,G.add(tween.from,tween.delta,t));
      zoomControls();
      if(f===1){const done=tween.done;tween=null;save();done?.();}
    }
    for(const k of ['mark','shine']) if(fx[k]&&now>=fx[k].start+fx[k].duration) fx[k]=null;
    fx.unlocks=fx.unlocks.filter(a=>now<a.start+a.duration);
    fx.flights=fx.flights.filter(a=>now<a.start+a.duration);
    G.draw(ctx,game.board,graph,view,fx,now,dark);
    if(fx.flights.length||fx.mark||fx.shine||fx.unlocks.length||tween) request();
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
  function beginOverview(e){
    if(overview||busy()||pointers.size||!moved()) return;
    if(e.pointerId!=null){
      if(e.button!==0) return;
      try{e.currentTarget.setPointerCapture(e.pointerId);}catch{return;}
    }
    overview={view:new G.View(view.width,view.height,view.w,view.h).set(view.zoom,view.offset),id:e.pointerId};
    $('#overview').setAttribute('aria-pressed','true');
    tween=null;moveTo(1,view.origin);
  }
  function endOverview(e){
    if(!overview||(e?.pointerId!=null&&e.pointerId!==overview.id)) return;
    view=overview.view;overview=null;tween=null;
    $('#overview').setAttribute('aria-pressed','false');
    zoomControls();request();save();
  }
  const overviewButton=$('#overview');
  overviewButton.addEventListener('pointerdown',beginOverview);
  for(const name of ['pointerup','pointercancel','lostpointercapture','blur']) overviewButton.addEventListener(name,endOverview);
  overviewButton.addEventListener('contextmenu',e=>e.preventDefault());
  overviewButton.addEventListener('keydown',e=>{if([' ','Enter'].includes(e.key)) beginOverview(e);});
  overviewButton.addEventListener('keyup',e=>{if([' ','Enter'].includes(e.key)) endOverview(e);});
  window.addEventListener('blur',()=>{endOverview();cancelInput();skip=null;protectView();});
  function zoomTo(z,smooth=true){
    if(busy()||overview||pointers.size){zoomControls();return;}
    tween=null;
    const p=view.grid(view.center);
    if(smooth) moveTo(G.clamp(z,1,G.maxZoom),p,z<=1?protectView:undefined);
    else{view.anchor(z,p,view.center);zoomControls();request();save();}
  }
  function cancelInput(){
    pointers.clear();gesture=null;fx.selected=[];skip=null;request();
  }
  function resetFx(){
    cancelInput();tween=null;fx.mark=fx.shine=null;fx.flights=[];fx.unlocks=[];announce();
    clearTimeout(autoTimer);entryAnimation?.cancel();chime.reset();$('#clear').hidden=true;
  }
  function mark(ids,duration,source,blocker,kind){
    fx.mark={ids,start:performance.now(),duration,source,blocker,kind};request();
  }
  function hint(){
    if(busy()||overview||pointers.size) return;
    const id=game.hint();save();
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
  function explain(g,event){
    const {needs,gate}=event;
    if(gate.frost)return rules.frost[1];
    if(needs.length>1)return '还需要圆形金钥匙和菱形银钥匙';
    const id=needs[0];
    if(g.missing[id])return '先开金锁，再移走带银钥匙的箭';
    if(g.tone[id]==='silver')return '还差菱形银钥匙';
    return '还差圆形金钥匙';
  }
  function select(ids){
    if(!ids.length)return;
    const now=performance.now(),[id]=ids,event=game.tap(ids,now,options.immediate);
    if(event.kind==='ambiguity'){mark(ids,850);announce('再轻点一下想移出的箭头');return;}
    if(event.kind==='empty')return;
    if(event.kind==='rule'){
      mark(event.needs,1650,id,null,'lock');announce(explain(graph,event),3000);return;
    }
    // The last move, award, totals and run identity are persisted together.
    save();
    if(event.kind!=='take')chime.reset();
    if(event.kind==='nudge'){
      mark(options.reduce?[id]:[],200,id,null,'nudge');
      announce('前方还有箭，再点一次查看挡路箭',2500);return;
    }
    if(event.kind==='blocker'){
      mark([event.blocker.id],750,id,event.blocker,'blocker');announce('先移开圆圈标出的挡路箭');return;
    }
    feedback();fx.mark=null;
    const chain=options.fun&&event.opened.length>=2;
    if(!options.reduce){
      if(chain) fx.shine={start:now,duration:450,ids:event.opened};
      for(const target of event.unlocked)fx.unlocks.push({start:now,duration:520,id:target});
    }
    const {w,h,paths}=game.board;
    const distance=G.travelToExit(paths[id],w,h,view);
    const duration=options.reduce?0:Math.min(460,210+distance*17);
    if(duration)fx.flights.push({id,start:now,duration,distance});
    refresh();
    if(!graph.active.length){celebrate(event.repeat);return;}
    protectView();
    if(event.unlocked.length){
      if(event.unlocked.some(i=>graph.gates[i].frost))announce(event.unlocked.length>1?'霜融了，锁也打开了':'轻霜融化了');
      else if(event.unlocked.some(i=>graph.tone[i]))announce('金锁已开，移走这支箭就能拿到银钥匙');
      else announce(event.unlocked.length>1?'两把锁都打开了':'锁扣已打开');
    }else if(chain)announce('一箭开'+(event.opened.length===2?'两':event.opened.length)+'路！');
    else{announce();teach();}
  }
  function celebrate(repeat){
    status='celebrating';clearedAt=performance.now();cancelInput();announce('');
    $('#locate').hidden=true;
    $('#congratulations').textContent='第 '+game.creditNo+' 关'+(repeat?'再次完成！':'完成！');
    $('#award').textContent=game.collisions===0&&options.badge?
      (game.hintUsed?'✦ 零碰撞清盘':'✦ 零碰撞 · 独立清盘'):'';
    $('#petals').hidden=options.reduce;$('#clear').hidden=false;
    const token=++sequence;
    autoTimer=setTimeout(()=>{if(token===sequence)change('auto');},1150);
  }
  async function change(reason,width=game.board.w){
    if(overview||pointers.size||status==='loading'||(reason==='auto'?status!=='celebrating':busy()))return;
    clearTimeout(autoTimer);skip=null;
    const token=++sequence,previous=game.creditNo;
    status='loading';
    const same=width===game.board.w;
    if(!same)invalidate();
    const index=same?phase+1:0,mode=modeAt(width,index);
    let task=queue.shift();
    if(!task||task.w!==width||task.mode!==mode||task.stamp!==version||task.index!==index)task=prepare(width,index);
    const next=await task.result;
    if(token!==sequence||task.stamp!==version)return;
    try{
      const seen=recent();
      const board=next&&next.w===width&&next.mode===mode&&!seen.includes(G.signature(next))?
        next:G.template(width,mode,seed(),seen);
      resetFx();game.change(board,phase);phase=index;status='playing';
      refresh();resize(true);save();prefetch();
      if(reason==='auto')announce('刚完成第 '+previous+' 关',1800,teach);
      else teach();
      if(!options.reduce&&canvas.animate)entryAnimation=canvas.animate([{opacity:.4},{opacity:1}],{duration:140,easing:'ease-out'});
    }catch{
      status=graph.active.length?'playing':'celebrating';
      announce('新盘准备失败，请重试或撤销');
    }
  }
  function undo(){
    if(overview||pointers.size||drawer.open||guide.open)return;
    const cross=!game.removed.length,previousPhase=game.past.at(-1)?.phase;
    if(cross&&!game.past.length)return;
    sequence++;
    if(cross||status==='loading')invalidate();
    resetFx();game.undo();status='playing';refresh();
    if(cross){phase=previousPhase??0;resize(true);}
    else protectView();
    save();prefetch();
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
      if(click)fx.selected=G.hit(game.board,graph.active,view,a,graph);
      gesture={last:a,click,slop:fx.selected.length?7:4,drag:false,run:game.runId};
    }else gesture=null;
    request();
  }
  // A second pointer off the canvas invalidates both the tap and any toolbar click.
  const suppressed=new Set();
  document.addEventListener('pointerdown',e=>{
    suppressed.delete(e.pointerId);
    if(e.target!==canvas&&pointers.size&&gesture){
      suppressed.add(e.pointerId);gesture.click=false;fx.selected=[];request();
      e.preventDefault();e.stopPropagation();
    }
  },true);
  document.addEventListener('click',e=>{
    if(suppressed.delete(e.pointerId)){e.preventDefault();e.stopPropagation();}
  },true);
  canvas.addEventListener('contextmenu',e=>e.preventDefault());
  canvas.addEventListener('pointerdown',e=>{
    if(e.button!==0||overview)return;
    if(status==='celebrating'){
      if(e.isPrimary&&performance.now()-clearedAt>=250){
        try{canvas.setPointerCapture(e.pointerId);}catch{return;}
        skip={point:local(e),id:e.pointerId,token:sequence};
      }else skip=null;
      return;
    }
    if(busy())return;
    try{canvas.setPointerCapture(e.pointerId);}catch{return;}
    tween=null;fx.mark=null;
    pointers.set(e.pointerId,local(e));beginGesture(pointers.size===1&&e.isPrimary);
  });
  function pointerMove(e){
    if(skip?.id===e.pointerId&&G.dist(local(e),skip.point)>7)skip=null;
    if(!pointers.has(e.pointerId))return;
    pointers.set(e.pointerId,local(e));
    const [a,b]=pointers.values();
    if(b){
      view.anchor(gesture.zoom*G.dist(a,b)/gesture.length,gesture.anchor,G.mid(a,b));zoomControls();
    }else{
      const delta=G.dragDelta(gesture,a,view.zoom);
      if(delta){
        gesture.click=false;fx.selected=[];
        view.set(view.zoom,G.add(view.offset,delta));zoomControls();
      }
    }
    request();
  }
  function finish(e,cancel=false){
    if(skip?.id===e.pointerId){
      const tap=skip;skip=null;
      if(!cancel&&tap.token===sequence&&G.dist(local(e),tap.point)<=7)change('auto');
      return;
    }
    if(!pointers.has(e.pointerId))return;
    if(!cancel)pointerMove(e);
    const ids=gesture.click&&!cancel&&game.runId===gesture.run?fx.selected:[];
    const changed=!gesture.click||gesture.drag;
    pointers.delete(e.pointerId);beginGesture(false);
    if(!pointers.size){
      if(view.zoom<1.005)view.set(1,Math.hypot(...view.offset)<.5?[0,0]:view.offset);
      if(changed||cancel){protectView();save();}
      if(!busy())select(ids);
    }
  }
  canvas.addEventListener('pointermove',e=>{
    for(const sample of e.getCoalescedEvents?.()||[])pointerMove(sample);
    pointerMove(e);
  });
  canvas.addEventListener('pointerup',e=>finish(e));
  for(const name of ['pointercancel','lostpointercapture']) canvas.addEventListener(name,e=>finish(e,true));
  $('#hint').onclick=hint;
  $('#undo').onclick=undo;
  $('#next').onclick=()=>{if(!pointers.size) change('next');};
  $('#scale').oninput=e=>zoomTo(Number(e.target.value)/100,false);
  $('#scale').onchange=()=>{if(!busy()&&!overview&&!pointers.size)protectView();};
  $('#minus').onclick=()=>zoomTo((tween?.end??view.zoom)-.2);
  $('#plus').onclick=()=>zoomTo((tween?.end??view.zoom)+.2);
  function home(){
    if(busy()||overview||pointers.size)return;
    tween=null;moveTo(1,view.origin);
  }
  // After fast repeated touch drags some engines omit the synthetic click.
  // Accept a complete, stationary touch on either reset control directly.
  for(const button of [$('#home'),$('#locate')]){
    let touch;
    button.addEventListener('pointerdown',e=>{
      if(e.pointerType==='touch'&&e.isPrimary)touch={id:e.pointerId,p:local(e)};
    });
    button.addEventListener('pointermove',e=>{
      if(touch?.id===e.pointerId&&G.dist(touch.p,local(e))>7)touch=null;
    });
    button.addEventListener('pointerup',e=>{
      if(touch?.id===e.pointerId&&G.dist(touch.p,local(e))<=7)home();
      touch=null;
    });
    for(const name of ['pointercancel','lostpointercapture'])button.addEventListener(name,()=>touch=null);
    button.onclick=e=>{if(e.pointerType!=='touch'&&!e.sourceCapabilities?.firesTouchEvents)home();};
  }
  $('#ratio').onclick=()=>{
    const z=tween?.end??view.zoom;
    if(z>=2.195)home();else zoomTo(z<1.595?1.6:2.2);
  };
  function openGuide(expand){
    if(pointers.size||overview||status!=='playing')return;
    const list=$('#examples'),current=currentRules();
    list.replaceChildren();
    for(const name of new Set([...current,...Object.keys(rules)])){
      const box=document.createElement('section'),button=document.createElement('button');
      box.className='example';button.dataset.rule=name;button.setAttribute('aria-expanded','false');
      const badge=document.createElement('canvas');badge.width=badge.height=86;icon(badge,name);
      const label=document.createElement('span'),title=document.createElement('strong');
      title.textContent=rules[name][0];
      if(current.includes(name)){
        const tag=document.createElement('em');tag.textContent='本盘';title.append(tag);
      }
      const detail=document.createElement('small'),action=document.createElement('b');
      detail.textContent=rules[name][1];action.textContent='试试';
      label.append(title,detail);button.append(badge,label,action);box.append(button);list.append(box);
      button.onclick=()=>{
        const open=!!box.querySelector('.sandbox');
        list.querySelector('.sandbox')?.remove();
        for(const el of list.querySelectorAll('[data-rule]')){
          el.setAttribute('aria-expanded','false');el.querySelector('b').textContent='试试';
        }
        if(open)return;
        action.textContent='收起';button.setAttribute('aria-expanded','true');
        const demo=document.createElement('div'),board=document.createElement('canvas');
        demo.className='sandbox';board.id='demo';board.width=board.height=440;
        board.setAttribute('aria-label',rules[name][0]+'互动演示');
        const message=document.createElement('span'),reset=document.createElement('button');
        reset.id='reset';reset.textContent='重新演示';message.setAttribute('role','status');
        demo.append(board,message,reset);box.append(demo);
        const c=board.getContext('2d'),v=new G.View(220,220,4,4);
        c.setTransform(2,0,0,2,0,0);
        let sample;
        const draw=()=>G.draw(c,sample.board,sample.graph,v,{flights:[],selected:[],reduced:true},0,dark);
        reset.onclick=()=>{sample=G.demo(name);message.textContent='轻点箭身试一试，不影响当前关卡';draw();};
        board.onclick=e=>{
          const r=board.getBoundingClientRect(),g=sample.graph;
          const ids=G.hit(sample.board,g.active,v,[(e.clientX-r.left)*220/r.width,(e.clientY-r.top)*220/r.height],g);
          const event=sample.tap(ids,performance.now());
          if(event.kind==='rule')message.textContent=explain(g,event);
          if(event.kind==='take')message.textContent=!sample.graph.active.length?'演示完成！':
            event.unlocked.length?(name==='frost'?'轻霜融化了！':event.unlocked.some(i=>sample.graph.tone[i])?
              '带银钥匙的箭可以移走了':'锁打开了！'):'再试试其他箭';
          draw();
        };
        reset.onclick();demo.scrollIntoView({block:'nearest'});
      };
    }
    guide.showModal();guide.scrollTop=0;
    if(expand)list.querySelector('[data-rule="'+expand+'"]')?.click();
  }
  $('#lesson').onclick=()=>openGuide(teaching);
  $('#guideButton').onclick=()=>openGuide();
  $('#back').onclick=()=>guide.close();
  guide.addEventListener('click',e=>{if(e.target===guide)guide.close();});
  guide.addEventListener('close',()=>$('#examples').replaceChildren());
  function settings(){
    if(busy()||overview||pointers.size) return;
    cancelInput();
    $('input[name=theme][value='+CSS.escape(options.theme)+']').checked=true;
    $('input[name=width][value="'+game.board.w+'"]').checked=true;
    for(const k of switches) $('#'+k).checked=options[k];
    $('#all').disabled=!options.fun;
    $('#total').textContent='已完成 '+game.completedTotal+' 关';
    for(const w of Object.keys(G.sizes))$('#count'+w).textContent='已完成 '+(game.byWidth[w]||0)+' 关';
    drawer.showModal();drawer.scrollTop=0;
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
    if(el.id==='fun'||el.id==='all'){$('#all').disabled=!options.fun;invalidate();prefetch();}
    theme();save();
    if(el.id==='sound'){chime.reset();if(options.sound)feedback(true);}
  });
  system.addEventListener('change',theme);
  window.addEventListener('pagehide',()=>{endOverview();cancelInput();save();});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){endOverview();cancelInput();save();}else{request();if(!teaching&&$('#notice').textContent===intro)teach();}
  });
  load();
  game??=new G.Session(G.template(16,options.fun?1:0,3));
  startWorker();
  refresh();resize();theme();save();prefetch();
  if(!graph.active.length){status='celebrating';change('auto');}else teach();
  new ResizeObserver(()=>resize()).observe(canvas);
})();
