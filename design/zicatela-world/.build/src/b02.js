  /* ---------------- board 02 · diorama abierto ----------------
     True north up, two-axis free pan, discovery by proximity.
     The canvas grew west when the world took in the Bay of Puerto
     Escondido: the corridor keeps its own pixels-per-metre (SX/SY) and the
     projection origin moved with it, so Zicatela sits exactly where it did
     and the bay fills the new western ground. At 2x the legacy art scale,
     one canvas pixel is still one art pixel. */
  var W=4800,H=4352,OX=2800,OY=2200;
  var SX=2600/2800, SY=3400/3900;
  var coast=buildCoast(W,H,SX,SY,15.84303,-97.053725,OX,OY);
  var B1=coast.beachEnd;

  var GEO={
    W:W,H:H,pm:coast.pm,px:2,bay0:coast.sMin,
    sMin:coast.sMin,sMax:coast.sMax,beach0:0,beach1:B1,
    at:coast.at,inv:coast.fromPx
  };
  function anchor(id){ for(var i=0;i<POI_GEO.length;i++) if(POI_GEO[i].id===id) return coast.locate(POI_GEO[i].lat,POI_GEO[i].lon); }
  GEO.bay=bayFrame(coast.locate);
  GEO.poi=[
    {s:anchor("swing").s,      d:anchor("swing").d},
    {s:anchor("rock").s,       d:anchor("rock").d-22},
    {s:anchor("club").s+58,    d:118},
    /* sea stack, pushed clear of the drawn Punta footprint */
    {s:anchor("arch").s,       d:anchor("arch").d-200}
  ];

  var POIS=[
    {id:"swing",name:"Columpios Zicatela",
     text:"Los columpios miran al Pacífico abierto, en el tramo norte de la playa. La posición es provisional en esta composición; falta confirmar la coordenada exacta antes de publicar.",
     tags:["imprescindible","fotografía"], d:GEO.poi[0].d},
    {id:"rock",name:"Piedra de la Iguana",
     text:"Roca aislada en la arena mojada. Aquí la pleamar rompe sobre piedra y no sobre arena, y la corriente deja una orla de espuma alrededor.",
     tags:["formación rocosa","fotografía"], d:GEO.poi[1].d},
    {id:"club",name:"Cactus Beach Club",
     text:"Palapa de primera línea detrás de la duna, con el estacionamiento sobre la Costera. Se separa unos metros de la Piedra para que las dos viñetas se lean.",
     tags:["club de playa","vida nocturna"], d:GEO.poi[2].d},
    {id:"arch",name:"Arco de Piedra",
     text:"Arco natural de piedra que se alza dentro del agua, a unos 90 m al oeste-suroeste de Punta Zicatela. No está en la arena ni en la punta: es un peñasco rodeado de rompiente, con el ojo del arco abierto al mar.",
     tags:["arco marino","fotografía"], d:GEO.poi[3].d}
  ];
  for(var qi=0;qi<POIS.length;qi++){
    var pp=GEO.at(GEO.poi[qi].s,GEO.poi[qi].d);
    POIS[qi].cx=pp[0]; POIS[qi].cy=pp[1];
  }

  /* ================= character ================= */
  function paintHero(st,fr){
    var c=document.querySelector("#hero canvas"),g=c.getContext("2d");
    g.clearRect(0,0,32,48);
    function px(x,y,w,h,col){g.fillStyle=col;g.fillRect(x,y,w,h);}
    var lean=st==="walking"?(fr%2?1:0):0;
    var bob=st==="waiting"?(fr%2?1:0):0;
    px(13,15+bob,7,7,"#F0C69C");
    px(13,17+bob,2,1,"#2B2320"); px(18,17+bob,2,1,"#2B2320");
    px(12,22+bob,9,20,"#7FD8C8");
    px(11,24+bob,3,12,"#5FC0B0");
    px(12,12+bob,9,5,"#7FD8C8");
    px(11,10+bob,11,4,"#8FE2D2");
    px(15,9+bob,4,2,"#A6EDDF");
    px(16,22+bob,2,16,"#4E4034");
    px(12,31+bob,9,2,"#8E6A47");
    px(15,31+bob,3,2,"#F2A65A");
    px(22,18+bob,2,12,"#9A8F7D"); px(23,16+bob,5,2,"#8E6A47");
    if(st==="walking"){ px(13,42,3,6,"#4A4238"); px(17,42,3,6,"#3A332B"); px(13,44+lean,3,4,"#4A4238"); }
    else if(st==="thinking"){ px(13,42,3,6,"#4A4238"); px(18,42,3,6,"#3A332B");
      px(19,25+bob,3,4,"#5FC0B0"); px(20,23+bob,2,2,"#F0C69C"); }
    else if(st==="reading"){ px(13,42,3,5,"#4A4238"); px(18,42,3,5,"#3A332B");
      px(20,28+bob,6,5,"#F1E4CB"); px(21,29+bob,4,1,"#8E6A47"); px(21,31+bob,3,1,"#8E6A47"); }
    else { px(13,42,3,6,"#4A4238"); px(17,42,3,6,"#3A332B"); }
  }

  /* ================= camera =================
     ds = css px per canvas px, allowed range 1..3. Zoom never recentres on
     the character: it happens about the viewport centre. */
  var stage=document.getElementById("stage");
  var world=document.getElementById("world");
  var hero=document.getElementById("hero");
  var DS_MIN=1,DS_MAX=3,DS_STEP=0.5;
  var cam={x:0,y:0,ds:1.2};
  var state="waiting",frame=0;
  var anchorP={x:POIS[0].cx,y:POIS[0].cy};
  var anchorS=GEO.poi[0].s;

  function project(cx,cy){ return {x:cx*cam.ds-cam.x,y:cy*cam.ds-cam.y}; }
  function clampCam(){
    var sw=stage.clientWidth,sh=stage.clientHeight;
    cam.x=Math.min(Math.max(0,cam.x),Math.max(0,W*cam.ds-sw));
    cam.y=Math.min(Math.max(0,cam.y),Math.max(0,H*cam.ds-sh));
  }
  function render(){
    clampCam();
    world.style.width=(W*cam.ds)+"px";
    world.style.height=(H*cam.ds)+"px";
    world.style.transform="translate3d("+(-Math.round(cam.x))+"px,"+(-Math.round(cam.y))+"px,0)";
    placeOverlays(); drawMini();
  }
  function placeOverlays(){
    for(var i=0;i<POIS.length;i++){
      var p=POIS[i],el=document.getElementById("poi-"+p.id);
      if(!el) continue;
      var s=project(p.cx,p.cy);
      el.style.left=s.x+"px"; el.style.top=s.y+"px";
      var d=Math.hypot(s.x-stage.clientWidth/2,s.y-stage.clientHeight/2);
      el.classList.toggle("near",d<380);
    }
    var hs=project(anchorP.x,anchorP.y);
    hero.style.left=hs.x+"px"; hero.style.top=hs.y+"px";
    hero.style.transform="translate(-50%,-100%) scale("+(cam.ds/2)+")";
    document.getElementById("miniDist").textContent=(anchorS/1000).toFixed(1).replace(".",",")+" km";
  }

  /* minimap: aspect-correct fit of the whole coast */
  var mini=document.getElementById("miniMap"),mctx=mini.getContext("2d");
  var MCW=480,MCH=330;
  function drawMini(){
    var src=document.getElementById("world");
    mctx.clearRect(0,0,MCW,MCH);
    mctx.imageSmoothingEnabled=false;
    var k=Math.min(MCW/W,MCH/H), dw=W*k, dh=H*k, ox=(MCW-dw)/2, oy=(MCH-dh)/2;
    mctx.drawImage(src,0,0,src.width,src.height,ox,oy,dw,dh);
    var sx=dw/(W*cam.ds), sy=dh/(H*cam.ds);
    mctx.strokeStyle="#FAF8F2"; mctx.lineWidth=3;
    mctx.strokeRect(ox+cam.x*sx,oy+cam.y*sy,stage.clientWidth*sx,stage.clientHeight*sy);
    mctx.fillStyle="rgba(242,166,90,.95)";
    for(var i=0;i<POIS.length;i++){
      mctx.fillRect(ox+POIS[i].cx*k-3,oy+POIS[i].cy*k-3,6,6);
    }
  }

  /* ================= POIs ================= */
  function buildPois(){
    var layer=document.getElementById("poiLayer");
    POIS.forEach(function(p,idx){
      var b=document.createElement("button");
      b.type="button"; b.className="poi"; b.id="poi-"+p.id;
      b.setAttribute("aria-pressed",idx===0?"true":"false");
      b.innerHTML='<span class="dot"></span><span class="tag">'+p.name+'</span>';
      b.addEventListener("click",function(){ select(p); });
      layer.appendChild(b);
    });
  }
  function select(p){
    POIS.forEach(function(q){
      var el=document.getElementById("poi-"+q.id);
      if(el) el.setAttribute("aria-pressed",q.id===p.id?"true":"false");
    });
    document.getElementById("cardTitle").textContent=p.name;
    document.getElementById("cardText").textContent=p.text;
    document.getElementById("cardTags").innerHTML=p.tags.map(function(t,i){
      return '<span class="pill'+(i===p.tags.length-1?' warn':'')+'">'+t+'</span>';
    }).join("");
    anchorP={x:p.cx,y:p.cy}; anchorS=GEO.poi[POIS.indexOf(p)].s;
    setState("walking");
    window.setTimeout(function(){ setState("reading"); },600);
    tweenCam(p.cx*cam.ds-stage.clientWidth*0.42,p.cy*cam.ds-stage.clientHeight*0.55);
  }
  var camAnim=null;
  function tweenCam(tx,ty){
    if(camAnim) cancelAnimationFrame(camAnim);
    var x0=cam.x,y0=cam.y,t0=performance.now(),dur=480;
    function step(now){
      var k=Math.min(1,(now-t0)/dur),e=1-Math.pow(1-k,3);
      cam.x=x0+(tx-x0)*e; cam.y=y0+(ty-y0)*e;
      render();
      if(k<1) camAnim=requestAnimationFrame(step);
    }
    camAnim=requestAnimationFrame(step);
  }

  /* ================= states / modes ================= */
  function setState(s){
    state=s; hero.dataset.state=s;
    document.querySelectorAll(".states button").forEach(function(b){
      b.setAttribute("aria-pressed",b.dataset.state===s?"true":"false");
    });
    document.getElementById("bubble").textContent=
      s==="thinking"?"¿Qué parada?":s==="reading"?"Leyendo…":"";
  }
  document.querySelectorAll(".states button").forEach(function(b){
    b.addEventListener("click",function(){ setState(b.dataset.state); });
  });

  var MODES={
    day:{t:"",g:""},
    golden:{t:"linear-gradient(175deg, rgba(242,140,89,.40), rgba(242,166,90,.18) 55%, rgba(23,35,51,.20))",
            g:"radial-gradient(60% 45% at 74% 6%, rgba(246,200,119,.28), transparent 72%)"},
    night:{t:"linear-gradient(180deg, rgba(23,35,51,.74), rgba(18,59,74,.60))",
           g:"radial-gradient(40% 32% at 52% 66%, rgba(191,237,230,.10), transparent 72%)"}
  };
  document.querySelectorAll(".modes button").forEach(function(b){
    b.addEventListener("click",function(){
      var m=MODES[b.dataset.mode];
      document.getElementById("tint").style.background=m.t;
      document.getElementById("glow").style.background=m.g;
      document.querySelectorAll(".modes button").forEach(function(o){
        o.setAttribute("aria-pressed",o.dataset.mode===b.dataset.mode?"true":"false");
      });
    });
  });

  /* ================= drag / zoom ================= */
  var drag=null;
  stage.addEventListener("pointerdown",function(e){
    if(e.target.closest(".poi, .chrome")) return;
    drag={x:e.clientX,y:e.clientY,cx:cam.x,cy:cam.y};
    stage.classList.add("dragging");
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener("pointermove",function(e){
    if(!drag) return;
    cam.x=drag.cx-(e.clientX-drag.x);
    cam.y=drag.cy-(e.clientY-drag.y);
    render();
  });
  function endDrag(){ drag=null; stage.classList.remove("dragging"); }
  stage.addEventListener("pointerup",endDrag);
  stage.addEventListener("pointercancel",endDrag);

  document.getElementById("zin").addEventListener("click",function(){
    zoomStep(1);
  });
  document.getElementById("zout").addEventListener("click",function(){
    zoomStep(-1);
  });
  function clampDs(v){ return Math.min(DS_MAX,Math.max(DS_MIN,v)); }
  function snapDs(v){ return Math.round(clampDs(v)*2)/2; }
  /* zoom about the viewport centre, keeping that point fixed on screen */
  function zoomStep(dir){
    var ax=stage.clientWidth/2, ay=stage.clientHeight/2;
    var old=cam.ds, nd=snapDs(old+dir*DS_STEP);
    if(nd===old) return;
    var wx=(cam.x+ax)/old, wy=(cam.y+ay)/old;
    cam.ds=nd;
    cam.x=wx*nd-ax; cam.y=wy*nd-ay;
    render();
  }
  function centerOn(cx,cy){
    cam.x=cx*cam.ds-stage.clientWidth/2;
    cam.y=cy*cam.ds-stage.clientHeight/2;
    render();
  }

  /* ================= boot ================= */
  var reduce=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function tick(){
    frame++;
    paintHero(state,frame);
    if(!reduce){
      hero.style.marginTop=state==="walking"?(frame%2?"-2px":"0px"):(frame%24<12?"0px":"-1px");
    }
    window.setTimeout(tick,state==="walking"?160:380);
  }

  paintWorld(document.getElementById("world").getContext("2d"),GEO,7782014);
  buildPois();
  setState("waiting");
  centerOn(POIS[1].cx,POIS[1].cy);
  render();
  tick();
  window.addEventListener("resize",function(){ clampCam(); render(); });
