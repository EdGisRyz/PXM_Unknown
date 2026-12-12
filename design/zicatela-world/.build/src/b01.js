  /* ---------------- board 01 · corredor costero ----------------
     Beach-aligned axis: x = along-shore metres, ocean at the bottom.
     The world is NOT rotated at runtime: the decoupling is baked in.
     The canvas is 2x the legacy art scale, so one canvas pixel is one
     art pixel (`px:2`); every geometry constant below is the legacy
     one doubled, which keeps the coast identical.

     The world was extended west to take in the Bay of Puerto Escondido.
     The original corridor keeps its own painter frame (X=0..3600, the
     `PAINT_X0` axis) and the whole canvas is shifted east by `FX`; every
     drawing primitive adds that offset, so the Zicatela strip is painted
     at exactly the coordinates (and hash phases) it always had. The bay
     occupies the new frame from `-FX` to 0. */
  var FX=1008, W=3600+FX, H=2048;
  var KX=0.859, KY=0.84, X0=336+FX, SHORE=1192, PAINT_X0=336;

  /* ---- the bay's shore curve ----
     For s >= 0 the corridor keeps the exact waterline it always had. West
     of the north end the coast turns into the real bay: it runs down-left
     along Playa Marinero and Playa Principal, rounds the Angelito /
     Manzanillo headland, and turns south into the Carrizalillo / Poetas
     coves. `bayDrop` is the extra cross-shore metres the waterline gains
     (southward, i.e. +y) at a given along-shore position; it is C1 and zero
     at s = 0, so the Zicatela strip joins the bay without a seam. Values are
     the manifest georef's own projections of the real places (see
     `GEO.bay` below), rounded to the metre. */
  var BAY_DROP=[
    [-1700,470],[-1500,455],[-1350,395],[-1244,300],[-1200,362],
    [-1170,430],[-1116,415],[-1105,340],[-1098,270],[-1000,252],
    [-781,190],[-600,175],[-459,145],[-390,165],[-300,112],
    [-220,46],[-120,20],[-40,4],[0,0]
  ];
  /* shape-preserving cubic (Fritsch-Carlson): no overshoot between the
     hand-picked points, which is what keeps the cove walls legible */
  function pchip(P,x){
    var n=P.length,i;
    if(x<=P[0][0]) return P[0][1];
    if(x>=P[n-1][0]) return P[n-1][1];
    var d=[],m=[];
    for(i=0;i<n-1;i++) d.push((P[i+1][1]-P[i][1])/(P[i+1][0]-P[i][0]));
    for(i=1;i<n-1;i++){
      if(d[i-1]*d[i]<=0) m.push(0);
      else {
        var w1=2*(P[i+1][0]-P[i][0])+(P[i][0]-P[i-1][0]);
        var w2=(P[i+1][0]-P[i][0])+2*(P[i][0]-P[i-1][0]);
        m.push((w1+w2)/(w1/d[i-1]+w2/d[i]));
      }
    }
    m.unshift(d[0]); m.push(0);            /* 0 slope at s = 0 */
    for(i=0;i<n-1;i++){
      if(x>=P[i][0]&&x<=P[i+1][0]){
        var h=P[i+1][0]-P[i][0], t=(x-P[i][0])/h;
        var t2=t*t,t3=t2*t;
        return (2*t3-3*t2+1)*P[i][1]+(t3-2*t2+t)*h*m[i]
              +(3*t2-2*t3)*P[i+1][1]+(t3-t2)*h*m[i+1];
      }
    }
    return 0;
  }
  function bayDrop(s){ return s<0?pchip(BAY_DROP,s):0; }
  function shoreY(s){
    return SHORE+Math.sin(s/236)*5.2+Math.sin(s/61)*2.4+Math.sin(s/33)*1.2+bayDrop(s);
  }
  var coast=buildCoast(W,H,KX,KY,15.84303,-97.053725);
  var B1=coast.beachEnd;

  /* ---- the bay places, in this board's corridor metres ----
     Each value is `(x-X0+FX)/KX` from the manifest georef's projection of
     the recorded latitude/longitude, i.e. the same x the app will use. They
     are kept in lockstep with bake.py (`BAY_S`) and the painter reads them
     as `GEO.bay`. */
  var BAY_S={
    quebradora:-219.75, marinero:-459.31, principal:-781.30, angelito:-1098.00,
    manzanillo:-1244.38, carrizalillo:-1116.36, poetas:-1170.04, piedra:-389.95
  };

  var GEO={
    W:3600,H:H,pm:0.88,px:2,
    x0:-FX,fx:FX,cw:W,ch:H,bay0:-1600,bay:BAY_S,
    sMin:-430,sMax:3800,beach0:0,beach1:B1,riverD0:104,
    /* the painter's frame: the art is authored on the original corridor */
    at:function(s,d){ return [PAINT_X0+s*KX, shoreY(s)-d*KY]; },
    /* exact inverse of at(): the tile painter classifies every cell by (s,d) */
    inv:function(x,y){
      var s=(x-PAINT_X0)/KX;
      return {s:s, d:(shoreY(s)-y)/KY};
    }
  };

  /* real anchor points -> (s,d) on the shore axis, then small art offsets */
  function anchor(id){ for(var i=0;i<POI_GEO.length;i++) if(POI_GEO[i].id===id) return coast.locate(POI_GEO[i].lat,POI_GEO[i].lon); }
  GEO.poi=[
    {s:anchor("swing").s,      d:anchor("swing").d},
    {s:anchor("rock").s,       d:anchor("rock").d-22},
    {s:anchor("club").s+58,    d:118},
    /* the arch is a sea stack: pushed clear of the drawn Punta footprint so
       it reads as a separate rock standing in the water, never on the sand */
    {s:anchor("arch").s,       d:anchor("arch").d-200}
  ];

  var POIS=[
    {id:"swing",name:"Columpios Zicatela",f:GEO.poi[0].s/B1,
     kind:"imprescindible · fotografía",
     text:"Los columpios miran al Pacífico abierto, en el tramo norte de la playa. La posición es provisional en esta composición; falta confirmar la coordenada exacta antes de publicar.",
     x:GEO.poi[0].s,y:0},
    {id:"rock",name:"Piedra de la Iguana",f:GEO.poi[1].s/B1,
     kind:"formación rocosa · fotografía",
     text:"Roca aislada en la arena mojada, en el tercio norte del corredor. Aquí la pleamar rompe sobre piedra y no sobre arena.",
     x:GEO.poi[1].s,y:0},
    {id:"club",name:"Cactus Beach Club",f:GEO.poi[2].s/B1,
     kind:"club de playa · vida nocturna",
     text:"Palapa de primera línea detrás de la duna, con el estacionamiento sobre la Costera. La colocación lateral se separa unos metros de la Piedra para que las dos viñetas se lean.",
     x:GEO.poi[2].s,y:0},
    {id:"arch",name:"Arco de Piedra",f:GEO.poi[3].s/B1,
     kind:"arco marino · fotografía",
     text:"Arco natural de piedra que se alza dentro del agua, a unos 90 m al oeste-suroeste de Punta Zicatela. No está en la arena ni en la punta: es un peñasco rodeado de rompiente, con el ojo del arco abierto al mar.",
     x:GEO.poi[3].s,y:0}
  ];
  for(var qi=0;qi<POIS.length;qi++){
    var pp=GEO.at(POIS[qi].x,GEO.poi[qi].d);
    /* at() is the painter frame; overlays live on the canvas */
    POIS[qi].cx=pp[0]+FX; POIS[qi].cy=pp[1];
  }

  /* ================= camera =================
     ds = css px per canvas px. 1 shows the board at 1:1 (no downscaling)
     and 3 is the closest read; the default is the coast, not a close-up.
     Zoom keeps the point under the wheel cursor / pinch midpoint fixed and
     never recentres on the character. */
  var stage=document.getElementById("stage");
  var world=document.getElementById("world");
  var hero=document.getElementById("hero");
  var DS_MIN=1,DS_MAX=3;
  var cam={x:0,y:0,ds:1};
  var state="waiting",frame=0;
  var anchorP={x:POIS[0].cx,y:POIS[0].cy};

  function project(cx,cy){ return {x:cx*cam.ds-cam.x,y:cy*cam.ds-cam.y}; }
  function clampDs(v){ return Math.min(DS_MAX,Math.max(DS_MIN,v)); }
  function round2(v){ return Math.round(v*100)/100; }
  /* crisp ladder: the half steps the +/- buttons walk, so the pixel grid
     never rests on a fractional scale it cannot render evenly */
  function snapDs(v){ return Math.round(clampDs(v)*2)/2; }
  function clampCam(){
    var sw=stage.clientWidth,sh=stage.clientHeight;
    var ww=W*cam.ds,wh=H*cam.ds;
    cam.x=Math.min(Math.max(0,cam.x),Math.max(0,ww-sw));
    cam.y=Math.min(Math.max(0,cam.y),Math.max(0,wh-sh));
  }
  function render(){
    clampCam();
    var ds=round2(cam.ds);
    world.style.width=(W*ds)+"px";
    world.style.height=(H*ds)+"px";
    world.style.transform="translate3d("+(-Math.round(cam.x))+"px,"+(-Math.round(cam.y))+"px,0)";
    placeOverlays();
    syncZoomUI();
  }
  /* zoom about a fixed stage point (ax,ay) and keep it under the cursor */
  function setZoom(v,ax,ay){
    var old=cam.ds, nd=round2(clampDs(v));
    if(nd===old) return false;
    var wx=(cam.x+ax)/old, wy=(cam.y+ay)/old;
    cam.ds=nd;
    cam.x=wx*nd-ax; cam.y=wy*nd-ay;
    render();
    return true;
  }
  function stageCenter(){ return {x:stage.clientWidth/2,y:stage.clientHeight/2}; }
  function stagePoint(e){
    var r=stage.getBoundingClientRect();
    return {x:e.clientX-r.left,y:e.clientY-r.top};
  }
  var settleTimer=null, lastPoint={x:0,y:0};
  /* continuous while the gesture runs; snapped to a crisp step at rest */
  function zoomRoll(){
    if(settleTimer) window.clearTimeout(settleTimer);
    settleTimer=window.setTimeout(zoomSettle,170);
  }
  function zoomSettle(){
    if(settleTimer){ window.clearTimeout(settleTimer); settleTimer=null; }
    var s=snapDs(cam.ds);
    if(s!==cam.ds) setZoom(s,lastPoint.x,lastPoint.y);
    else render();
  }
  function zoomStep(dir){
    var c=stageCenter();
    lastPoint=c;
    setZoom(snapDs(cam.ds)+dir*0.5,c.x,c.y);
  }
  var syncing=false;
  function syncZoomUI(){
    var el=document.getElementById("zoom");
    if(el && !syncing) el.value=round2(cam.ds).toFixed(2);
    var out=document.getElementById("zoomVal");
    if(out) out.textContent=round2(cam.ds).toFixed(2).replace(".",",")+"×";
  }
  function placeOverlays(){
    for(var i=0;i<POIS.length;i++){
      var el=document.getElementById("poi-"+POIS[i].id);
      if(!el) continue;
      var s=project(POIS[i].cx,POIS[i].cy);
      el.style.left=s.x+"px"; el.style.top=s.y+"px";
    }
    var hs=project(anchorP.x,anchorP.y);
    hero.style.left=hs.x+"px"; hero.style.top=hs.y+"px";
    hero.style.transform="translate(-50%,-100%) scale("+Math.max(0.85,cam.ds/2)+")";
  }

  /* ================= character ================= */
  function paintHero(st,fr){
    var c=document.querySelector("#hero canvas"),g=c.getContext("2d");
    g.clearRect(0,0,32,48);
    function px(x,y,w,h,col){g.fillStyle=col;g.fillRect(x,y,w,h);}
    var lean=st==="walking"?(fr%2?1:0):0;
    var bob=st==="waiting"?(fr%2?1:0):0;
    px(13,15+bob,7,7,"#F0C69C");
    px(12,22+bob,9,20,"#7FD8C8");
    px(11,24+bob,3,12,"#5FC0B0");
    px(13,17+bob,2,1,"#2B2320"); px(18,17+bob,2,1,"#2B2320");
    px(12,12+bob,9,5,"#7FD8C8");
    px(11,10+bob,11,4,"#8FE2D2");
    px(15,9+bob,4,2,"#A6EDDF");
    px(16,22+bob,2,16,"#4E4034");
    px(12,31+bob,9,2,"#8E6A47");
    px(15,31+bob,3,2,"#F2A65A");
    px(22,18+bob,2,12,"#9A8F7D");
    px(23,16+bob,5,2,"#8E6A47");
    if(st==="walking"){ px(13,42,3,6,"#4A4238"); px(17,42,3,6,"#3A332B"); px(13,44+lean,3,4,"#4A4238"); }
    else if(st==="thinking"){ px(13,42,3,6,"#4A4238"); px(18,42,3,6,"#3A332B");
      px(19,25+bob,3,4,"#5FC0B0"); px(20,23+bob,2,2,"#F0C69C"); }
    else if(st==="reading"){ px(13,42,3,5,"#4A4238"); px(18,42,3,5,"#3A332B");
      px(20,28+bob,6,5,"#F1E4CB"); px(21,29+bob,4,1,"#8E6A47"); px(21,31+bob,3,1,"#8E6A47"); }
    else { px(13,42,3,6,"#4A4238"); px(17,42,3,6,"#3A332B"); }
  }

  /* ================= POIs ================= */
  function buildPois(){
    var layer=document.getElementById("poiLayer");
    POIS.forEach(function(p,i){
      var b=document.createElement("button");
      b.type="button"; b.className="poi"; b.id="poi-"+p.id;
      b.setAttribute("aria-pressed",i===0?"true":"false");
      b.innerHTML='<span class="tag">'+p.name+'</span><span class="dot"></span>';
      b.addEventListener("click",function(){ select(i); });
      layer.appendChild(b);
    });
  }
  function select(i){
    var p=POIS[i];
    POIS.forEach(function(q,k){
      var el=document.getElementById("poi-"+q.id);
      if(el) el.setAttribute("aria-pressed",k===i?"true":"false");
    });
    document.getElementById("cardTitle").textContent=p.name;
    document.getElementById("cardText").textContent=p.text;
    document.getElementById("cardKind").textContent=p.kind;
    anchorP={x:p.cx,y:p.cy};
    setState("walking");
    window.setTimeout(function(){ setState("reading"); },620);
    renderRail(p.f);
    render();
  }

  /* ================= rail ================= */
  function buildRail(){
    var stops=document.getElementById("stops");
    POIS.forEach(function(p){
      var s=document.createElement("span");
      s.className="stop"; s.style.left=(p.f*100)+"%";
      stops.appendChild(s);
    });
    renderRail(POIS[0].f);
  }
  function renderRail(f){
    document.getElementById("fill").style.width=(f*100)+"%";
    document.getElementById("cursor").style.left=(f*100)+"%";
    document.getElementById("dist").innerHTML=(f*3.512).toFixed(2).replace(".",",")+" <b>km</b>";
  }

  /* ================= state machine ================= */
  function setState(s){
    state=s; hero.dataset.state=s;
    document.querySelectorAll(".states button").forEach(function(b){
      b.setAttribute("aria-pressed",b.dataset.state===s?"true":"false");
    });
    document.getElementById("bubble").textContent=
      s==="thinking"?"¿Qué zona?":s==="reading"?"Leyendo…":"";
  }
  document.querySelectorAll(".states button").forEach(function(b){
    b.addEventListener("click",function(){ setState(b.dataset.state); });
  });

  /* ================= lighting ================= */
  var MODES={
    day:{tint:"",glow:""},
    golden:{tint:"linear-gradient(180deg, rgba(242,140,89,.42), rgba(242,166,90,.20) 60%, rgba(23,35,51,.18))",
            glow:"radial-gradient(70% 50% at 78% 8%, rgba(246,200,119,.30), transparent 70%)"},
    night:{tint:"linear-gradient(180deg, rgba(23,35,51,.72), rgba(18,59,74,.62))",
           glow:"radial-gradient(45% 35% at 55% 62%, rgba(191,237,230,.10), transparent 70%)"}
  };
  document.querySelectorAll(".modes button").forEach(function(b){
    b.addEventListener("click",function(){
      var m=MODES[b.dataset.mode];
      document.getElementById("tint").style.background=m.tint;
      document.getElementById("glow").style.background=m.glow;
      document.querySelectorAll(".modes button").forEach(function(o){
        o.setAttribute("aria-pressed",o.dataset.mode===b.dataset.mode?"true":"false");
      });
    });
  });

  /* ================= drag / pinch / zoom ================= */
  var pointers={},drag=null,pinch=null;
  function pDist(a,b){ return Math.hypot(a.x-b.x,a.y-b.y)||1; }
  function pMid(a,b){ return {x:(a.x+b.x)/2,y:(a.y+b.y)/2}; }
  function pCount(){ return Object.keys(pointers).length; }
  stage.addEventListener("pointerdown",function(e){
    if(e.target.closest(".poi, .chrome, .ozone")) return;
    pointers[e.pointerId]={x:e.clientX,y:e.clientY};
    if(pCount()===2){
      var ids=Object.keys(pointers),a=pointers[ids[0]],b=pointers[ids[1]];
      var r=stage.getBoundingClientRect();
      drag=null; stage.classList.remove("dragging");
      pinch={d:pDist(a,b),ds:cam.ds,cx:cam.x,cy:cam.y,mid:pMid(a,b),ox:r.left,oy:r.top};
    }else if(pCount()===1){
      drag={x:e.clientX,y:e.clientY,cx:cam.x,cy:cam.y};
      stage.classList.add("dragging");
    }
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener("pointermove",function(e){
    if(pointers[e.pointerId]){ pointers[e.pointerId].x=e.clientX; pointers[e.pointerId].y=e.clientY; }
    if(pinch && pCount()>=2){
      var ids=Object.keys(pointers),a=pointers[ids[0]],b=pointers[ids[1]];
      var m=pMid(a,b);
      var sx=pinch.mid.x-pinch.ox, sy=pinch.mid.y-pinch.oy;
      var wx=(pinch.cx+sx)/pinch.ds, wy=(pinch.cy+sy)/pinch.ds;
      var nd=round2(clampDs(pinch.ds*(pDist(a,b)/pinch.d)));
      cam.ds=nd;
      cam.x=wx*nd-(m.x-pinch.ox);
      cam.y=wy*nd-(m.y-pinch.oy);
      lastPoint={x:m.x-pinch.ox,y:m.y-pinch.oy};
      render();
      return;
    }
    if(!drag) return;
    cam.x=drag.cx-(e.clientX-drag.x);
    cam.y=drag.cy-(e.clientY-drag.y);
    render();
  });
  function endPointer(e){
    if(e && pointers[e.pointerId]) delete pointers[e.pointerId];
    drag=null; stage.classList.remove("dragging");
    if(pCount()<2 && pinch){ pinch=null; zoomSettle(); }
    if(pCount()===1){
      var ids=Object.keys(pointers),p=pointers[ids[0]];
      drag={x:p.x,y:p.y,cx:cam.x,cy:cam.y};
      stage.classList.add("dragging");
    }
  }
  stage.addEventListener("pointerup",endPointer);
  stage.addEventListener("pointercancel",endPointer);

  /* wheel + trackpad pinch (the platform reports pinch as ctrl+wheel) */
  stage.addEventListener("wheel",function(e){
    if(e.target.closest(".ozone")) return;
    e.preventDefault();
    var p=stagePoint(e);
    var k=e.ctrlKey?0.012:0.0018;
    var dy=e.deltaY*(e.deltaMode===1?16:1);
    lastPoint=p;
    setZoom(cam.ds*Math.exp(-dy*k),p.x,p.y);
    zoomRoll();
  },{passive:false});

  document.getElementById("zin").addEventListener("click",function(){ zoomStep(1); });
  document.getElementById("zout").addEventListener("click",function(){ zoomStep(-1); });
  var zslider=document.getElementById("zoom");
  zslider.addEventListener("input",function(){
    var v=parseFloat(zslider.value);
    if(isNaN(v)) return;
    var c=stageCenter();
    lastPoint=c;
    syncing=true;
    setZoom(v,c.x,c.y);
    syncing=false;
    syncZoomUI();
  });
  zslider.addEventListener("change",zoomSettle);

  /* keyboard: +/- zoom about the viewport, never about the character */
  document.addEventListener("keydown",function(e){
    if(e.metaKey||e.ctrlKey||e.altKey) return;
    var k=e.key;
    if(k==="+"||k==="="||k==="Add"){ e.preventDefault(); zoomStep(1); }
    else if(k==="-"||k==="_"||k==="Subtract"){ e.preventDefault(); zoomStep(-1); }
  });

  function centerOn(cx,cy){
    cam.x=cx*cam.ds-stage.clientWidth/2;
    cam.y=cy*cam.ds-stage.clientHeight/2;
    render();
  }

  /* ================= animation ================= */
  var reduce=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function tick(){
    frame++;
    paintHero(state,frame);
    if(!reduce){
      hero.style.marginTop=state==="walking"?(frame%2?"-2px":"0px"):(frame%24<12?"0px":"-1px");
    }
    window.setTimeout(tick,state==="walking"?160:380);
  }

  /* ================= boot ================= */
  paintWorld(document.getElementById("world").getContext("2d"),GEO,20260110);
  buildPois();
  buildRail();
  setState("waiting");
  centerOn(POIS[0].cx,POIS[0].cy);
  render();
  tick();
  window.addEventListener("resize",function(){ clampCam(); render(); });
