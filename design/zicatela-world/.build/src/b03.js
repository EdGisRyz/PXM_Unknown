  /* ---------------- board 03 · cartografía viva ----------------
     North-up chart plates with a stepped zoom, cartouche, compass and
     numbered legend. Same measured coast and native 2x canvas as board 02,
     grown west to take in the Bay of Puerto Escondido without moving the
     Zicatela geometry: the projection origin travels with the canvas. */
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
    {id:"swing",n:1,name:"Columpios Zicatela",side:"right",note:"columpios · fotografía"},
    {id:"rock", n:2,name:"Piedra de la Iguana",side:"right",note:"roca en la arena"},
    {id:"club", n:3,name:"Cactus Beach Club",side:"left", note:"club de playa · vida nocturna"},
    {id:"arch", n:4,name:"Arco de Piedra",side:"right",note:"arco marino · en el agua"}
  ];
  for(var qi=0;qi<POIS.length;qi++){
    var pp=GEO.at(GEO.poi[qi].s,GEO.poi[qi].d);
    POIS[qi].cx=pp[0]; POIS[qi].cy=pp[1];
  }

  var PLATES={
    "1":  {rom:"Lámina I", name:"Zicatela", sub:"3,5 km de costa abierta al Pacífico · Puerto Escondido, Oaxaca"},
    "2":  {rom:"Lámina II",name:"Zicatela · tramo medio", sub:"De la Costera a la Barra de Colotepec"},
    "3":  {rom:"Lámina III",name:"Detalle de la orilla", sub:"Arena mojada, línea de marea y zona de rompiente"}
  };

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

  /* ================= camera (stepped plates) =================
     ds = css px per canvas px, allowed range 1..3. Changing plate zooms
     about the viewport centre; it never recentres on the character. */
  var stage=document.getElementById("stage");
  var world=document.getElementById("world");
  var hero=document.getElementById("hero");
  var DS_MIN=1,DS_MAX=3;
  var cam={x:0,y:0,ds:2};
  var state="waiting",frame=0;
  var anchorP={x:POIS[1].cx,y:POIS[1].cy};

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
    placeOverlays();
  }
  function placeOverlays(){
    for(var i=0;i<POIS.length;i++){
      var p=POIS[i],el=document.getElementById("poi-"+p.id);
      if(!el) continue;
      var s=project(p.cx,p.cy);
      el.style.left=s.x+"px"; el.style.top=s.y+"px";
      el.style.visibility=(s.x<-120||s.y<-60||s.x>stage.clientWidth+120||s.y>stage.clientHeight+60)?"hidden":"visible";
    }
    var hs=project(anchorP.x,anchorP.y);
    hero.style.left=hs.x+"px"; hero.style.top=hs.y+"px";
    hero.style.transform="translate(-50%,-100%) scale("+(cam.ds/2)+")";
    document.getElementById("bearingVal").textContent="costa ≈159°";
  }

  /* ================= route between stops ================= */
  function drawRoute(from,to){
    var path=document.getElementById("routePath");
    var a=project(from.x,from.y),b=project(to.x,to.y);
    var mx=(a.x+b.x)/2,my=(a.y+b.y)/2-46;
    path.setAttribute("d","M "+a.x+" "+a.y+" Q "+mx+" "+my+" "+b.x+" "+b.y);
    path.style.opacity="0.85";
    window.setTimeout(function(){ path.style.opacity="0"; },1400);
  }

  /* ================= POIs + legend ================= */
  function buildPois(){
    var layer=document.getElementById("poiLayer");
    POIS.forEach(function(p,idx){
      var b=document.createElement("button");
      b.type="button";
      b.className="poi "+p.side;
      b.id="poi-"+p.id;
      b.setAttribute("aria-pressed",idx===0?"true":"false");
      b.innerHTML='<span class="num">'+p.n+'</span><span class="lead"></span><span class="lab">'+p.name+'</span>';
      b.addEventListener("click",function(){ select(idx); });
      layer.appendChild(b);
    });
    var ol=document.getElementById("legendList");
    POIS.forEach(function(p,idx){
      var li=document.createElement("li");
      li.innerHTML='<b>'+p.n+'</b><span>'+p.name+'<small>'+p.note+'</small></span>';
      li.addEventListener("click",function(){ select(idx); });
      li.style.cursor="pointer";
      ol.appendChild(li);
    });
  }
  function select(idx){
    var prev=anchorP,p=POIS[idx];
    POIS.forEach(function(q,i){
      var el=document.getElementById("poi-"+q.id);
      if(el) el.setAttribute("aria-pressed",i===idx?"true":"false");
    });
    anchorP={x:p.cx,y:p.cy};
    setState("walking");
    drawRoute(prev,anchorP);
    tweenCam(p.cx*cam.ds-stage.clientWidth*0.44,p.cy*cam.ds-stage.clientHeight*0.56);
    window.setTimeout(function(){ setState("reading"); },700);
  }
  var anim=null;
  function tweenCam(tx,ty){
    if(anim) cancelAnimationFrame(anim);
    var x0=cam.x,y0=cam.y,t0=performance.now(),dur=460;
    function step(now){
      var k=Math.min(1,(now-t0)/dur),e=1-Math.pow(1-k,3);
      cam.x=x0+(tx-x0)*e; cam.y=y0+(ty-y0)*e;
      render();
      if(k<1) anim=requestAnimationFrame(step);
    }
    anim=requestAnimationFrame(step);
  }

  /* ================= states / modes / plates ================= */
  function setState(s){
    state=s; hero.dataset.state=s;
    document.querySelectorAll(".states button").forEach(function(b){
      b.setAttribute("aria-pressed",b.dataset.state===s?"true":"false");
    });
    document.getElementById("bubble").textContent=
      s==="thinking"?"¿Qué lámina?":s==="reading"?"Leyendo…":"";
  }
  document.querySelectorAll(".states button").forEach(function(b){
    b.addEventListener("click",function(){ setState(b.dataset.state); });
  });

  var MODES={
    day:{t:"",g:""},
    golden:{t:"linear-gradient(176deg, rgba(242,140,89,.38), rgba(242,166,90,.16) 58%, rgba(23,35,51,.18))",
            g:"radial-gradient(60% 45% at 76% 8%, rgba(246,200,119,.26), transparent 72%)"},
    night:{t:"linear-gradient(180deg, rgba(23,35,51,.72), rgba(18,59,74,.58))",
           g:"radial-gradient(40% 32% at 52% 66%, rgba(191,237,230,.09), transparent 72%)"}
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

  document.querySelectorAll(".plates button").forEach(function(b){
    b.addEventListener("click",function(){
      var ds=+b.dataset.ds;
      if(ds!==cam.ds){
        var ax=stage.clientWidth/2, ay=stage.clientHeight/2;
        var wx=(cam.x+ax)/cam.ds, wy=(cam.y+ay)/cam.ds;
        cam.ds=Math.min(DS_MAX,Math.max(DS_MIN,ds));
        cam.x=wx*cam.ds-ax; cam.y=wy*cam.ds-ay;
      }
      var pl=PLATES[b.dataset.ds];
      document.getElementById("plateRom").textContent=pl.rom;
      document.getElementById("plateName").textContent=pl.name;
      document.getElementById("plateSub").textContent=pl.sub;
      document.querySelectorAll(".plates button").forEach(function(o){
        o.setAttribute("aria-pressed",o.dataset.ds===b.dataset.ds?"true":"false");
      });
      render();
    });
  });

  /* ================= drag ================= */
  var drag=null;
  stage.addEventListener("pointerdown",function(e){
    if(e.target.closest(".poi, .chrome")) return;
    drag={x:e.clientX,y:e.clientY,cx:cam.x,cy:cam.y};
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener("pointermove",function(e){
    if(!drag) return;
    cam.x=drag.cx-(e.clientX-drag.x);
    cam.y=drag.cy-(e.clientY-drag.y);
    render();
  });
  function endDrag(){ drag=null; }
  stage.addEventListener("pointerup",endDrag);
  stage.addEventListener("pointercancel",endDrag);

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

  paintWorld(document.getElementById("world").getContext("2d"),GEO,31415926);
  buildPois();
  setState("waiting");
  centerOn(POIS[1].cx,POIS[1].cy);
  render();
  tick();
  window.addEventListener("resize",function(){ clampCam(); render(); });
