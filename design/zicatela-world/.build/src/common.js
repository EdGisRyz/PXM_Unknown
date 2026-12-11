/* ============================================================
   PXM — Zicatela world painter (shared by the three artboards).
   All art is procedural and self-contained: no remote assets.
   Coordinates: s = metres along the waterline (0 at the north
   end of Zicatela, 3512 at Punta Zicatela, negative west into
   the Bay of Puerto Escondido); d = metres across the shore,
   negative = sea, positive = inland.
   The painted frame can extend west of the canvas (`GEO.x0` < 0,
   `GEO.fx` = the offset that places it on the canvas), which is how
   the bay was added without moving a pixel of the Zicatela strip.

   Terrain is painted from the approved 32 px tile atlas, sampled
   1:1 at native resolution. The atlas itself is inlined by
   .build/build.py as ATLAS_URI (a base64 data URI) plus
   ATLAS_INDEX (tile id -> [x, y] in the atlas), so a board stays a
   single self-contained file and never requests an external asset.
   The coastal prop kit travels the same way: PROPS_URI plus
   PROPS_INDEX (prop id -> [x, y, w, h, anchorX, anchorY]). The beach
   fauna kit arrives with it: FAUNA_URI, FAUNA_INDEX (id -> [x, y, w, h,
   anchorX, anchorY, frames], one frame; frame i sits at x + i*w) and
   FAUNA_PLACEMENTS ([id, s, d, frame, phase, animated] in the painter's
   metres), so the animals are placed from one generated table instead of
   coordinates copied into this file. The people kit travels the same way:
   PEOPLE_URI, PEOPLE_INDEX and PEOPLE_PLACEMENTS, so the bathers, the towels
   and the beached panga land on the same metres on every board.

   The five board colours the terrain never spends (#C4703F, #8E4A2C,
   #F28C59, #F2A65A, #F6C877) are reserved as the accent language: they
   only ever land on the things a person remembers — painted walls,
   boards, the wreck — never in the ground itself.
   ============================================================ */

function mulberry32(a){
  return function(){
    a|=0; a=a+0x6D2B79F5|0;
    var t=Math.imul(a^a>>>15,1|a);
    t=t+Math.imul(t^t>>>7,61|t)^t;
    return ((t^t>>>14)>>>0)/4294967296;
  };
}

var PAL={
  deep:"#0A2530", oc:"#123B4A", ocMid:"#14576A", ocHi:"#176B87", ocSh:"#1F8B9A",
  shal:"#2A9FAE", turq:"#36B8AD", foam:"#BFEDE6", white:"#FAF8F2",
  sand:"#F1E4CB", sandW:"#EBCB91", sandWet:"#C9A87A", sandDk:"#B79A6E",
  vegDD:"#17382E", vegD:"#1E4034", veg:"#285B46", vegM:"#3E7A52", vegL:"#79A95A", vegH:"#A8C96C",
  rockD:"#4A4238", rock:"#6E6355", rockL:"#9A8F7D",
  dirtD:"#8E6A47", dirt:"#B88B60",
  wall:"#EDE2CF", wallS:"#C9BBA2", roof:"#C4703F", roofS:"#8E4A2C",
  sun:"#F28C59", warm:"#F2A65A", gold:"#F6C877", night:"#172333"
};
function A(h,a){
  var n=parseInt(h.slice(1),16);
  return "rgba("+((n>>16)&255)+","+((n>>8)&255)+","+(n&255)+","+a+")";
}

/* ---------- geography (measured from the owner's references) ---------- */
/* Zicatela: north end 15.85778,-97.05954 · Punta Zicatela 15.82828,-97.04791
   Mean bearing 159°, bending 152° (north half) -> 165° (south half).
   Ocean SW/WSW (normal 249°), land ENE. Punta closes the beach south and
   the coast then turns east to the Río Colotepec mouth. */
var COAST_CP=[
  [15.86270,-97.06480],
  [15.85990,-97.06110],
  [15.85778,-97.05954],   /* 2 · NORTH END of the open beach  (s = 0) */
  [15.85322,-97.05638],   /* 3 · waterline off Columpios      (~s 610) */
  [15.84983,-97.05425],   /* 4 · waterline off Iguana/Cactus  (~s 1050) */
  [15.83950,-97.05080],   /* 5 · long empty middle stretch */
  [15.83120,-97.04860],
  [15.82828,-97.04791],   /* 7 · PUNTA ZICATELA  (s = 3512) */
  [15.82680,-97.04310],   /* 8 · river mouth / La Barra de Colotepec */
  [15.82340,-97.03520]
];
var POI_GEO=[
  {id:"swing", lat:15.85337, lon:-97.05599},   /* Columpios Zicatela   */
  {id:"rock",  lat:15.84997, lon:-97.05386},   /* Piedra de la Iguana  */
  {id:"club",  lat:15.84942, lon:-97.05385},   /* Cactus Beach Club    */
  {id:"arch",  lat:15.8283929, lon:-97.0487457} /* Arco de piedra Zicatela:
                                                   sea stack ~90 m WSW of
                                                   Punta Zicatela, in the sea */
];

/* ---- the bay: the real coast west of Zicatela ----
   West-to-east, ending exactly on the existing chain's first control point
   (15.86270,-97.06480), so the corridor's own 4 m sampling stays untouched.
   The places are the owner's list, not invented coordinates; the last leg is
   the existing shape point that bends the north end of Zicatela, which the
   bay has to join without moving the beach. */
var BAY_CP=[
  [15.8598785,-97.0795358],  /* Bahía de los Poetas */
  [15.8597512,-97.0786841],  /* Playa Carrizalillo */
  [15.86300,-97.07450],      /* Playa Manzanillo */
  [15.86250,-97.07250],      /* Puerto Angelito */
  [15.86150,-97.06800],      /* Playa Principal / centro */
  [15.85950,-97.06550],      /* Playa Marinero */
  [15.85950,-97.06050],      /* Zicatela north end / La Quebradora */
  [15.86270,-97.06480]       /* joint with COAST_CP[0] (existing shape point) */
];
/* The bay places as real coordinates. Boards project them into their own
   along-shore metres (`GEO.bay`): the north-up boards through the chain,
   board 01 through its corridor georef. */
var BAY_GEO=[
  {id:"quebradora",  lat:15.85950,    lon:-97.06050},
  {id:"marinero",    lat:15.85950,    lon:-97.06550},
  {id:"principal",   lat:15.86150,    lon:-97.06800},
  {id:"angelito",    lat:15.86250,    lon:-97.07250},
  {id:"manzanillo",  lat:15.86300,    lon:-97.07450},
  {id:"carrizalillo",lat:15.8597512,  lon:-97.0786841},
  {id:"poetas",      lat:15.8598785,  lon:-97.0795358},
  {id:"piedra",      lat:15.8586562,  lon:-97.0658331}
];
function bayFrame(locateFn){
  var o={};
  for(var i=0;i<BAY_GEO.length;i++){
    var g=BAY_GEO[i];
    o[g.id]=locateFn(g.lat,g.lon).s;
  }
  return o;
}

/* Builds the coast: uniform 4 m resampling in metres, then projected to the
   board canvas. s is normalised so the north end sits at 0.

   The bay is resampled *backwards* from the corridor's first sample, on the
   same 4 m grid, and prepended to the arrays. The corridor's samples,
   normals, beachEnd and every s value it already produced are therefore
   unchanged: the bay is the only thing added. */
function buildCoast(W,H,SX,SY,LAT0,LON0,OX,OY){
  var mLat=110574, mLon=107100;
  OX=(OX===undefined)?W/2:OX;
  OY=(OY===undefined)?H/2:OY;
  function crPath(raw){
    var path=[],i,k;
    for(i=0;i<raw.length-1;i++){
      var p0=raw[Math.max(0,i-1)],p1=raw[i],p2=raw[i+1],p3=raw[Math.min(raw.length-1,i+2)];
      for(k=0;k<16;k++){
        var t=k/16,t2=t*t,t3=t2*t;
        path.push([
          0.5*((2*p1[0])+(-p0[0]+p2[0])*t+(2*p0[0]-5*p1[0]+4*p2[0]-p3[0])*t2+(-p0[0]+3*p1[0]-3*p2[0]+p3[0])*t3),
          0.5*((2*p1[1])+(-p0[1]+p2[1])*t+(2*p0[1]-5*p1[1]+4*p2[1]-p3[1])*t2+(-p0[1]+3*p1[1]-3*p2[1]+p3[1])*t3)
        ]);
      }
    }
    path.push(raw[raw.length-1]);
    return path;
  }
  function cumOf(path){
    var cum=[0],i;
    for(i=1;i<path.length;i++){
      cum.push(cum[i-1]+Math.hypot(path[i][0]-path[i-1][0],path[i][1]-path[i-1][1]));
    }
    return cum;
  }
  function toRaw(cps){
    var out=[],i;
    for(i=0;i<cps.length;i++){
      out.push([(cps[i][1]-LON0)*mLon,(cps[i][0]-LAT0)*mLat]);
    }
    return out;
  }
  function nearest(px,py,arrX,arrY){
    var best=0,bd=1e18;
    for(var q=0;q<arrX.length;q++){
      var dx=arrX[q]-px,dy=arrY[q]-py,dd=dx*dx+dy*dy;
      if(dd<bd){bd=dd;best=q;}
    }
    return best;
  }
  var STEP=4;
  var raw=toRaw(COAST_CP),path=crPath(raw),cum=cumOf(path),i,k;
  var total=cum[cum.length-1],N=Math.floor(total/STEP);
  var mx=[],my=[],sDist=[],j=1;
  for(i=0;i<=N;i++){
    var target=i*STEP;
    while(j<cum.length-1&&cum[j]<target) j++;
    var seg=cum[j]-cum[j-1],u=seg>0?(target-cum[j-1])/seg:0;
    mx.push(path[j-1][0]+(path[j][0]-path[j-1][0])*u);
    my.push(path[j-1][1]+(path[j][1]-path[j-1][1])*u);
    sDist.push(target);
  }
  /* prepend the bay, walking west from the corridor's first sample */
  var braw=toRaw(BAY_CP),bpath=crPath(braw),bcum=cumOf(bpath);
  var bL=bcum[bcum.length-1],K=Math.floor(bL/STEP),bj=0;
  var bmx=[],bmy=[],bs=[];
  for(k=K;k>=1;k--){
    var bt=bL-k*STEP;
    while(bj<bcum.length-2&&bcum[bj+1]<bt) bj++;
    var bseg=bcum[bj+1]-bcum[bj],bu=bseg>0?(bt-bcum[bj])/bseg:0;
    bmx.push(bpath[bj][0]+(bpath[bj+1][0]-bpath[bj][0])*bu);
    bmy.push(bpath[bj][1]+(bpath[bj+1][1]-bpath[bj][1])*bu);
    bs.push(-k*STEP);
  }
  mx=bmx.concat(mx); my=bmy.concat(my); sDist=bs.concat(sDist);
  var pxAll=[],pyAll=[];
  for(i=0;i<mx.length;i++){ pxAll.push(OX+mx[i]*SX); pyAll.push(OY-my[i]*SY); }
  var iOrigin=nearest(OX+raw[2][0]*SX,OY-raw[2][1]*SY,pxAll,pyAll);
  var iPunta =nearest(OX+raw[7][0]*SX,OY-raw[7][1]*SY,pxAll,pyAll);
  var sOrigin=sDist[iOrigin];
  for(i=0;i<sDist.length;i++) sDist[i]-=sOrigin;
  var sArr=sDist;
  var nx=[],ny=[];
  for(i=0;i<pxAll.length;i++){
    var a=Math.max(0,i-2),b=Math.min(pxAll.length-1,i+2);
    var tx=pxAll[b]-pxAll[a],ty=pyAll[b]-pyAll[a],L=Math.hypot(tx,ty)||1;
    tx/=L;ty/=L;
    nx.push(ty);ny.push(-tx);            /* inland = ENE */
  }
  var PM=(SX+SY)/2;
  /* far inland the offset direction blends into one constant inland vector:
     without it the normals converge at the Punta bend and the inland terrain
     folds over itself (spikes and double-covered ground). */
  var vx=0,vy=0;
  for(i=0;i<nx.length;i++){vx+=nx[i];vy+=ny[i];}
  var vl=Math.hypot(vx,vy)||1; vx/=vl; vy/=vl;
  function at(s,d){
    var f=(s-sArr[0])/STEP;
    if(f<0)f=0; if(f>sArr.length-1.001)f=sArr.length-1.001;
    var i0=Math.floor(f),u=f-i0;
    var bx=pxAll[i0]+(pxAll[i0+1]-pxAll[i0])*u;
    var by=pyAll[i0]+(pyAll[i0+1]-pyAll[i0])*u;
    var dnx=nx[i0]+(nx[i0+1]-nx[i0])*u;
    var dny=ny[i0]+(ny[i0+1]-ny[i0])*u;
    var w=0;
    if(d>120){
      if(d>=780) w=1;
      else { var wu=(d-120)/660; w=wu*wu*(3-2*wu); }
    }
    var ddx=dnx*(1-w)+vx*w, ddy=dny*(1-w)+vy*w;
    var dl=Math.hypot(ddx,ddy)||1;
    return [bx+ddx/dl*d*PM,by+ddy/dl*d*PM];
  }
  /* Inverse of at(): canvas px -> (s, d). The painter needs it to pick the
     tile family that belongs at every point of the tile grid. */
  function fromPx(x,y){
    var i0=nearest(x,y,pxAll,pyAll);
    var oxp=x-pxAll[i0], oyp=y-pyAll[i0];
    return {s:sArr[i0], d:(oxp*nx[i0]+oyp*ny[i0])/PM};
  }
  function locate(lat,lon){
    var px=OX+(lon-LON0)*mLon*SX, py=OY-(lat-LAT0)*mLat*SY;
    var i0=nearest(px,py,pxAll,pyAll);
    return fromPx(px,py);
  }
  return {
    at:at, fromPx:fromPx, locate:locate, pm:PM,
    sMin:sArr[0], sMax:sArr[sArr.length-1],
    beachEnd:sArr[iPunta]
  };
}

/* ============================================================
   The painter
   ============================================================ */
var TILE=32;              /* the atlas tile is 32×32 art px */

/* Loads the inlined atlases, then paints. The board stays readable while the
   data URIs decode: until all three are ready the canvas keeps its palette
   background. */
function paintWorld(ctx,GEO,seed){
  var tiles=new Image(), props=new Image(), fauna=new Image(), people=new Image();
  var got={tiles:false,props:false,fauna:false,people:false}, done=false;
  function ready(which){
    if(done||got[which]) return;
    got[which]=true;
    if(!got.tiles||!got.props||!got.fauna||!got.people) return;
    done=true;
    paintTerrain(ctx,GEO,seed,tiles,props,fauna,people);
  }
  function failed(){
    if(done) return;
    done=true;
    ctx.fillStyle=PAL.deep;
    ctx.fillRect(0,0,GEO.cw||GEO.W,GEO.ch||GEO.H);
  }
  tiles.onload=function(){ ready("tiles"); };
  props.onload=function(){ ready("props"); };
  fauna.onload=function(){ ready("fauna"); };
  people.onload=function(){ ready("people"); };
  tiles.onerror=failed;
  props.onerror=failed;
  fauna.onerror=failed;
  people.onerror=failed;
  tiles.src=ATLAS_URI;
  props.src=PROPS_URI;
  fauna.src=FAUNA_URI;
  people.src=PEOPLE_URI;
  if(tiles.complete&&tiles.naturalWidth) ready("tiles");
  if(props.complete&&props.naturalWidth) ready("props");
  if(fauna.complete&&fauna.naturalWidth) ready("fauna");
  if(people.complete&&people.naturalWidth) ready("people");
}

function paintTerrain(ctx,GEO,seed,img,propsImg,faunaImg,peopleImg){
  var P=PAL;
  var W=GEO.W,H=GEO.H,at=GEO.at,inv=GEO.inv,PM=GEO.pm;
  var S0=GEO.sMin,S1=GEO.sMax,B0=GEO.beach0,B1=GEO.beach1,SPAN=S1-S0;
  var PX=(GEO.px===undefined)?2:GEO.px;      /* native px per legacy art px */
  /* The painter works in its own frame, which may start west of the canvas:
     `x0` is the left edge of the painted frame and `fx` is the whole-pixel
     offset that places that frame on the canvas. A board that grows west
     keeps every existing coordinate (and every hash that samples one) exactly
     where it was, and only the primitives add the offset, so the art that was
     already there stays pixel-identical. */
  var X0P=(GEO.x0===undefined)?0:GEO.x0, X1P=W;
  var FX=(GEO.fx===undefined)?0:GEO.fx;
  /* ---- the Bay of Puerto Escondido ----
     Everything west of the Zicatela north end is bay: `BAY1` is the calm-water
     threshold (no open-Pacific surf west of it) and `BAYW` is how far west this
     board paints. `BAY` carries the real places projected into the board's own
     along-shore metres, so a feature authored once lands where each frame puts
     it. Board 01 projects them through its corridor georef; the north-up
     boards through the chain. */
  var BAY1=-200;
  var BAYW=(GEO.bay0===undefined)?S0:GEO.bay0;
  var BAY=GEO.bay||{quebradora:-220,marinero:-459,principal:-781,
    angelito:-1098,manzanillo:-1244,carrizalillo:-1116,poetas:-1170,piedra:-390};
  function bayCull(p,m){
    return p[0]<X0P-m||p[0]>X1P+m||p[1]<-m||p[1]>H+m;
  }

  /* ---------------- deterministic hash + value noise ----------------
     Every sampling decision is a pure function of the tile grid and the
     world seed, so a rebuild is byte-identical and no Math.random enters. */
  function hash(a,b,c){
    var x=Math.imul(a|0,374761393)^Math.imul(b|0,668265263)^Math.imul(c|0,1274126177)^(seed|0);
    x=Math.imul(x^(x>>>13),1274126177);
    return ((x^(x>>>16))>>>0)/4294967296;
  }
  function vn(x,y,cell,salt){
    var gx=x/cell,gy=y/cell,x0=Math.floor(gx),y0=Math.floor(gy);
    var u=gx-x0,v=gy-y0;
    u=u*u*(3-2*u); v=v*v*(3-2*v);
    var a=hash(x0,y0,salt),b=hash(x0+1,y0,salt);
    var c=hash(x0,y0+1,salt),d=hash(x0+1,y0+1,salt);
    return (a+(b-a)*u)*(1-v)+(c+(d-c)*u)*v;
  }

  /* ---------------- drawing primitives ---------------- */
  function rect(x,y,w,h,c){
    ctx.fillStyle=c;
    ctx.fillRect(Math.round(x)+FX,Math.round(y),Math.max(1,Math.round(w)),Math.max(1,Math.round(h)));
  }
  function blit(id,dx,dy){
    var t=ATLAS_INDEX[id];
    if(!t) throw new Error("paintWorld: unknown tile '"+id+"'");
    ctx.drawImage(img,t[0],t[1],TILE,TILE,dx+FX,dy,TILE,TILE);
  }
  function clipPath(pts,hole,evenodd){
    if(!pts||pts.length<3) return;
    ctx.beginPath();
    ctx.moveTo(pts[0][0]+FX,pts[0][1]);
    for(var i=1;i<pts.length;i++) ctx.lineTo(pts[i][0]+FX,pts[i][1]);
    ctx.closePath();
    if(hole&&hole.length>2){
      ctx.moveTo(hole[0][0]+FX,hole[0][1]);
      for(i=1;i<hole.length;i++) ctx.lineTo(hole[i][0]+FX,hole[i][1]);
      ctx.closePath();
    }
    ctx.clip(evenodd?"evenodd":"nonzero");
  }
  /* Paint every 32 px cell intersecting a box; choose() returns a tile id
     (or null) for the cell whose centre is (cx, cy). `phase` (optional)
     returns the x offset in px of tile row `ty`: the sampling grid is never
     one global lattice. Every row slides on its own, so no tile edge lines
     up vertically for more than a row and the eye cannot count the module. */
  function tileBox(x0,y0,x1,y1,choose,phase){
    var ty0=Math.floor(y0/TILE),ty1=Math.floor((y1-1)/TILE);
    for(var ty=ty0;ty<=ty1;ty++){
      var dy=ty*TILE;
      if(dy+TILE<=0||dy>=H) continue;
      var ph=phase?phase(ty):0;
      var tx0=Math.floor((x0-ph)/TILE),tx1=Math.floor((x1-1-ph)/TILE);
      for(var tx=tx0;tx<=tx1;tx++){
        var dx=tx*TILE+ph;
        if(dx+TILE<=X0P||dx>=X1P) continue;
        var id=choose(tx,ty,dx+TILE/2,dy+TILE/2);
        if(id) blit(id,dx,dy);
      }
    }
  }
  /* Row phases: whole-pixel slides from a hash, one family of salts per band. */
  function rowsSlide(salt){
    return function(ty){ return Math.floor(hash(ty,7,salt)*TILE); };
  }
  var BASE_SLIDE=rowsSlide(311),BAND_SLIDE=rowsSlide(313);
  function bandPts(dA,dB,sA,sB){
    var n=Math.max(2,Math.ceil((sB-sA)/30)),i,pts=[];
    for(i=0;i<=n;i++) pts.push(at(sA+(sB-sA)*i/n,dA));
    for(i=n;i>=0;i--) pts.push(at(sA+(sB-sA)*i/n,dB));
    return pts;
  }
  function wavyBandPts(cf,half,sA,sB){
    var n=Math.max(2,Math.ceil((sB-sA)/40)),i,pts=[];
    for(i=0;i<=n;i++){var s=sA+(sB-sA)*i/n;pts.push(at(s,cf(s)-half));}
    for(i=n;i>=0;i--){var s2=sA+(sB-sA)*i/n;pts.push(at(s2,cf(s2)+half));}
    return pts;
  }
  function crossPts(sA,sB,dA,dB){
    var n=Math.max(2,Math.ceil((dB-dA)/40)),i,pts=[];
    for(i=0;i<=n;i++) pts.push(at(sA,dA+(dB-dA)*i/n));
    for(i=n;i>=0;i--) pts.push(at(sB,dA+(dB-dA)*i/n));
    return pts;
  }
  /* Clip to a polygon (optionally with a hole) and tile its bounding box:
     narrow features keep their exact shape while their texture stays tile
     sampled at native resolution. */
  function paintBand(pts,choose,hole,evenodd,phase){
    if(!pts||pts.length<3) return;
    var minx=1e9,miny=1e9,maxx=-1e9,maxy=-1e9,i;
    for(i=0;i<pts.length;i++){
      if(pts[i][0]<minx) minx=pts[i][0];
      if(pts[i][0]>maxx) maxx=pts[i][0];
      if(pts[i][1]<miny) miny=pts[i][1];
      if(pts[i][1]>maxy) maxy=pts[i][1];
    }
    if(maxx<X0P||maxy<0||minx>=X1P||miny>=H) return;
    ctx.save();
    clipPath(pts,hole,evenodd);
    tileBox(minx-2,miny-2,maxx+2,maxy+2,choose,phase);
    ctx.restore();
  }
  /* A flat polygon fill, in canvas px: the accent details are drawn, not
     tiled, so they stay off the 32 px lattice on purpose. */
  function polyFill(pts,c){
    if(!pts||pts.length<3) return;
    ctx.beginPath();
    ctx.moveTo(pts[0][0]+FX,pts[0][1]);
    for(var i=1;i<pts.length;i++) ctx.lineTo(pts[i][0]+FX,pts[i][1]);
    ctx.closePath();
    ctx.fillStyle=c;
    ctx.fill();
  }
  function ellipsePts(cx,cy,rx,ry,n){
    var pts=[],k;
    for(k=0;k<n;k++){
      var a=k/n*Math.PI*2;
      pts.push([cx+Math.cos(a)*rx,cy+Math.sin(a)*ry]);
    }
    return pts;
  }
  /* An irregular blob around a point of the coast, in (s, d) metres. */
  function blobPts(cs,cd,w,h,saltA,rough){
    var n=16,pts=[],k;
    for(k=0;k<n;k++){
      var a=k/n*Math.PI*2;
      var rr=1+(hash(k,saltA,411)-0.5)*(rough===undefined?0.5:rough);
      pts.push(at(cs+Math.cos(a)*w*rr,cd+Math.sin(a)*h*rr));
    }
    return pts;
  }
  /* Prop cell: [x, y, w, h, anchorX, anchorY] in the inlined kit. */
  function propCell(id){
    var c=PROPS_INDEX[id];
    if(!c) throw new Error("paintWorld: unknown prop '"+id+"'");
    return c;
  }
  /* Fauna cell: the atlas index keeps ONE frame per animal, so frame `f` of
     an animation is the same rect shifted by f frame widths. The anchor is
     frame-local and therefore shared by every frame. */
  function faunaCell(id,frame){
    var c=FAUNA_INDEX[id];
    if(!c) throw new Error("paintWorld: unknown fauna '"+id+"'");
    if(frame<0||frame>=c[6])
      throw new Error("paintWorld: fauna '"+id+"' has no frame "+frame);
    return [c[0]+frame*c[2],c[1],c[2],c[3],c[4],c[5]];
  }
  /* People cell: same contract, its own index. A figure is indexed on the
     ground point under its body, so a standing person sorts where they stand
     and a lying one where the towel lies. */
  function peopleCell(id,frame){
    var c=PEOPLE_INDEX[id];
    if(!c) throw new Error("paintWorld: unknown figure '"+id+"'");
    if(frame<0||frame>=c[6])
      throw new Error("paintWorld: figure '"+id+"' has no frame "+frame);
    return [c[0]+frame*c[2],c[1],c[2],c[3],c[4],c[5]];
  }
  function inPoly(poly,x,y){
    var inside=false;
    for(var i=0,j=poly.length-1;i<poly.length;j=i++){
      var xi=poly[i][0],yi=poly[i][1],xj=poly[j][0],yj=poly[j][1];
      if(((yi>y)!==(yj>y))&&(x<(xj-xi)*(y-yi)/(yj-yi)+xi)) inside=!inside;
    }
    return inside;
  }
  function centroid(poly){
    var x=0,y=0;
    for(var i=0;i<poly.length;i++){x+=poly[i][0];y+=poly[i][1];}
    return [x/poly.length,y/poly.length];
  }
  /* Offset a point outwards from a centre by k px. */
  function push(p,ctr,k){
    var dx=p[0]-ctr[0],dy=p[1]-ctr[1],L=Math.hypot(dx,dy)||1;
    return [p[0]+dx/L*k,p[1]+dy/L*k];
  }

  /* ============================================================
     1 · the terrain base, laid as sub-tile quilts
     ============================================================ */

  /* ---------------- sub-tile compositor --------------
     A whole-tile blit can only give 32 px edges, so every tone patch, foam
     raft and reef boil reads as a square. These helpers draw 11–16 px
     fragments taken from a hashed spot inside a tile and dropped at a hashed
     spot inside a 16 px slot: the same atlas at native resolution, but with
     sub-tile granularity, which is what a ragged patch needs. */
  var FRAG=16;
  function frag(id,dx,dy,fw,fh,saltA){
    var t=ATLAS_INDEX[id];
    if(!t) throw new Error("paintWorld: unknown tile '"+id+"'");
    if(fw>TILE) fw=TILE;
    if(fh>TILE) fh=TILE;
    var sx=t[0]+Math.floor(hash(dx,dy,saltA)*(TILE-fw));
    var sy=t[1]+Math.floor(hash(dx,dy,saltA+1)*(TILE-fh));
    if(dx+fw<X0P||dy+fh<0||dx>=X1P||dy>=H) return;
    ctx.drawImage(img,sx,sy,fw,fh,dx+FX,dy,fw,fh);
  }
  /* A band filled with sub-tile fragments instead of whole tiles: a foam raft
     then has 14–20 px granular edges and its interior never shows the atlas
     repeated square by square. */
  /* Foam is not an atlas fragment. A 32 px foam tile carries its own turquoise
     background, so every piece of it dropped on water of another depth shows
     as a bright square — the square is the patch, not the paint. The surf is
     therefore drawn in the board palette: 1–4 px marks of foam and white on a
     hashed lattice, so the whitewater is granular at the scale of the grain and
     the sea shows through it, and a raft frays out instead of ending on an
     edge. The band's shape and its density field are unchanged. */
  var FOAM_MARK={
    "surf.foamThin":[A(PAL.foam,0.52),2,3],
    "surf.foamThick":[A(PAL.foam,0.74),2,4],
    "surf.whitewater":[A(PAL.white,0.85),2,4],
    "surf.spray":[A(PAL.white,0.66),1,2],
    "surf.crest":[A(PAL.foam,0.80),2,3],
    "surf.trail":[A(PAL.foam,0.50),2,5]
  };
  /* Scan-span of a band at a given y: the x range its edges enclose. Used to
     walk only the slots that can land inside a crest instead of the whole
     bounding box, which is most of the cost of a lens-shaped surf band. */
  function bandSpan(pts,y,out){
    var i,j,xs=1e9,xe=-1e9,n=pts.length,x0,y0,x1,y1,x;
    for(i=0,j=n-1;i<n;j=i++){
      x0=pts[j][0]; y0=pts[j][1]; x1=pts[i][0]; y1=pts[i][1];
      if((y0>y)!==(y1>y)){
        x=x0+(x1-x0)*(y-y0)/(y1-y0);
        if(x<xs) xs=x;
        if(x>xe) xe=x;
      }
    }
    out[0]=xs; out[1]=xe;
    return xs<=xe;
  }
  function paintFragBand(pts,choose,saltA){
    if(!pts||pts.length<3) return;
    var minx=1e9,miny=1e9,maxx=-1e9,maxy=-1e9,i;
    for(i=0;i<pts.length;i++){
      if(pts[i][0]<minx) minx=pts[i][0];
      if(pts[i][0]>maxx) maxx=pts[i][0];
      if(pts[i][1]<miny) miny=pts[i][1];
      if(pts[i][1]>maxy) maxy=pts[i][1];
    }
    if(maxx<X0P||maxy<0||minx>=X1P||miny>=H) return;
    ctx.save();
    clipPath(pts);
    /* 6 px slots, hashed on both axes: whitewater at grain scale, with the
       sea running through it, and never a sampling column to end on */
    var SF=6, span=[0,0];
    var gy0=Math.floor((miny-SF)/SF),gy1=Math.ceil((maxy+SF)/SF);
    var m,w,h,cx,sx0,sx1;
    for(var sy=gy0;sy<gy1;sy++){
      var cy=sy*SF+SF/2;
      if(!bandSpan(pts,cy,span)) continue;
      sx0=Math.floor((span[0]-SF)/SF);
      sx1=Math.ceil((span[1]+SF)/SF);
      for(var sx=sx0;sx<sx1;sx++){
        var dx=sx*SF+Math.floor(hash(sx,sy,saltA)*SF);
        var dy=sy*SF+Math.floor(hash(sx,sy,saltA+1)*SF);
        var id=choose(sx,sy,dx+SF/2,dy+SF/2);
        if(!id) continue;
        m=FOAM_MARK[id];
        if(!m) continue;
        w=m[1]+((hash(sx,sy,saltA+7)*m[2])|0);
        h=1+((hash(sx,sy,saltA+8)*2)|0);
        rect(dx-2+Math.floor(hash(sx,sy,saltA+5)*4),
             dy-1+Math.floor(hash(sx,sy,saltA+6)*3),w,h,m[0]);
        /* the thickest water clumps, so a raft still has a body */
        if(id!=="surf.spray"&&hash(sx,sy,saltA+9)>0.62)
          rect(dx+2,dy,w,2,m[0]);
      }
    }
    ctx.restore();
  }

  /* Surface glints: short dashes of surf.trail scattered with a field so they
     gather in slicks. They break the ripple course the tile repeats and read
     as swell light rather than as texture. */
  function paintShimmer(){
    var i,s,d,p;
    for(i=0;i<620;i++){
      s=S0+hash(i,1,441)*(S1-S0);
      if(s<BAY1) continue;                                /* sheltered water */
      d=-30-hash(i,2,442)*860;
      p=at(s,d);
      if(p[0]<X0P-24||p[0]>X1P+24||p[1]<-24||p[1]>H+24) continue;
      if(vn(p[0],p[1],150,447)<0.42) continue;
      frag("surf.trail",Math.round(p[0]),Math.round(p[1]),
           7+Math.floor(hash(i,3,443)*8),2+Math.floor(hash(i,4,444)*2),i+450);
    }
  }
  /* The sand, the dune and the town keep the tile the coherent field chose for
     them, but here and there a slot is regrained with a 12–18 px fragment of
     that same family, taken from another spot of the tile. The patch borders
     stay where the field puts them; what changes is that the ripple course of
     one patch no longer runs unbroken into the next. */
  function paintLandQuilt(){
    var gx0=Math.floor(X0P/FRAG)-1, gx1=Math.ceil(X1P/FRAG)+1, gy1=Math.ceil(H/FRAG)+1;
    for(var sy=-1;sy<gy1;sy++){
      var ph=Math.floor(hash(sy,9,351)*FRAG);
      for(var sx=gx0;sx<gx1;sx++){
        var dx=sx*FRAG+ph, dy=sy*FRAG, cx=dx+FRAG/2, cy=dy+FRAG/2;
        if(cy<0||cy>H) continue;
        var g=inv(cx,cy);
        if(g.d<0) continue;
        var p;
        if(g.d<152) p=0;
        else if(g.d<TOWN1+60) p=0.18;
        else if(g.d<FIELD1+180) p=0.72;
        else continue;
        if(hash(sx,sy,355)<p) continue;
        var id=landId(g.s,g.d,cx,cy,sx,sy);
        frag(id,dx-2+Math.floor(hash(sx,sy,357)*5),dy-2+Math.floor(hash(sx,sy,359)*5),
             17+Math.floor(hash(sx,sy,361)*7),17+Math.floor(hash(sx,sy,363)*7),sy+362);
      }
    }
  }

  /* ============================================================
     1b · the inland: a farmland mosaic, not a colour quilt
     The old plain chose one tile per 32 px cell from two smooth noise
     fields, so it came out as two flat tones in rectangles hundreds of
     pixels across, with the 16 px quilt staircasing their sides. This
     pass replaces everything behind the town with a warped mosaic of
     real plots: five grounds drawn from the existing atlas (dry earth,
     ploughed earth, pasture, scrub, tree cover), each fragmented and
     speckled to its own grain, each plot split again by a few patches
     of a neighbouring ground. The plot lattice is per-row irregular and
     its edges are warped twice, so no field has a ruled side. Boundaries
     carry the lines that make land read as land — hedges, tree rows, dry
     stone walls, wooden fences, ditches and dirt tracks — chosen in short
     pieces so one feature never runs long enough to read as a grid line.
     ============================================================ */
  var FIELD_D0=408;                 /* seaward base of the farmland, metres */
  var FIELD_TILE=["ground.earth","ground.plot","ground.grassA",
                  "ground.grassB","ground.grassC"];
  var FIELD_DECOR=[];               /* props this pass asks the scene for */
  var FIELD_FARM=[];                /* farmstead footprints, px + radius */
  var FIELD_USED={};                /* plot rows that actually landed */
  var FIELD_ROWS=null,FIELD_COLS={},FIELD_GRID=null;
  var FIELD_GW=0,FIELD_GH=0,FIELD_TMP=[0,0];
  /* Sparse, hand-placed farmsteads in the belt behind the town. They are
     authored in (s,d) like every other object, so all three boards put them
     on the same ground. The kind is what the plot holds: a well, a corral or
     a shed with its yard. */
  var FARMSTEADS=[
    {s:430, d:760,  kind:"well"},
    {s:1120,d:1010, kind:"shed"},
    {s:1710,d:880,  kind:"corral"},
    {s:2380,d:720,  kind:"shed"},
    {s:2940,d:1120, kind:"well"},
    {s:3390,d:860,  kind:"corral"}
  ];
  /* The farmland frays into the town's back yards instead of starting on a
     ruled line: the seaward edge wanders with the shore. */
  function fieldEdge(s){
    return FIELD_D0+(vn(s,31,168,2311)-0.5)*30
                    +(vn(s,7,53,2313)-0.5)*12;
  }
  /* Two smooth warps, in metres, applied to the plot lattice. Their summed
     slope stays well below 1, so the fixed-point unwarp below converges. */
  function fieldWarpS(cx,cy){
    return (vn(cx,cy,320,2201)-0.5)*30
          +(vn(cx,cy,120,2203)-0.5)*12
          +(vn(cx,cy,38,2205)-0.5)*7;
  }
  function fieldWarpD(cx,cy){
    return (vn(cx,cy,300,2202)-0.5)*28
          +(vn(cx,cy,112,2204)-0.5)*10
          +(vn(cx,cy,36,2206)-0.5)*6;
  }
  /* Inverse of the warped lattice: lattice (su,ud) -> world (s,d). */
  function fieldUnwarp(su,ud,s0,d0){
    var s=s0,d=d0,p,k;
    for(k=0;k<8;k++){
      p=at(s,d);
      s=su-fieldWarpS(p[0],p[1]);
      d=ud-fieldWarpD(p[0],p[1]);
    }
    return [s,d];
  }
  /* One quadrant of a ground tile, drawn on the global 16 px phase: four
     neighbouring slots of the same plot then sample the atlas continuously,
     so a furrow or a grass clump runs across the plot instead of restarting
     every 8 px. Used only well inside a plot; the fringe keeps fragments. */
  function fieldTile16(id,dx,dy){
    var t=ATLAS_INDEX[id];
    if(!t) throw new Error("paintWorld: unknown tile '"+id+"'");
    var sx=t[0]+((((dx-X0P)%32)+32)%32);
    var sy=t[1]+((((dy%32)+32)%32));
    if(dx+16<X0P||dy+16<0||dx>=X1P||dy>=H) return;
    ctx.drawImage(img,sx,sy,16,16,dx+FX,dy,16,16);
  }
  /* A coarse (s,d) map of the canvas. It is built once from inv() and then
     bilinearly interpolated, so the 8 px fill never pays the inverse lookup
     per slot: the paint stays cheap enough to run at board boot. */
  function fieldGridInit(){
    if(FIELD_GRID) return;
    var step=24,nx=Math.ceil((X1P-X0P)/step)+2,ny=Math.ceil(H/step)+2;
    var gs=new Float32Array(nx*ny),gd=new Float32Array(nx*ny),i,j,p;
    for(j=0;j<ny;j++){
      var yy=Math.min(H-1,j*step);
      for(i=0;i<nx;i++){
        p=inv(X0P+i*step,yy);
        gs[j*nx+i]=p.s; gd[j*nx+i]=p.d;
      }
    }
    FIELD_GRID={step:step,nx:nx,ny:ny,gs:gs,gd:gd};
  }
  function fieldSD(x,y,out){
    var g=FIELD_GRID,fx=(x-X0P)/g.step,fy=y/g.step;
    var i0=Math.floor(fx),j0=Math.floor(fy),u=fx-i0,v=fy-j0,k,k2,a,b;
    if(u<0)u=0; if(u>1)u=1;
    if(v<0)v=0; if(v>1)v=1;
    if(i0<0)i0=0; if(j0<0)j0=0;
    if(i0>g.nx-2)i0=g.nx-2; if(j0>g.ny-2)j0=g.ny-2;
    k=j0*g.nx+i0; k2=k+g.nx;
    a=g.gs[k]*(1-u)+g.gs[k+1]*u;
    b=g.gs[k2]*(1-u)+g.gs[k2+1]*u;
    out[0]=a*(1-v)+b*v;
    a=g.gd[k]*(1-u)+g.gd[k+1]*u;
    b=g.gd[k2]*(1-u)+g.gd[k2+1]*u;
    out[1]=a*(1-v)+b*v;
    return out;
  }
  /* The plot rows, and the column edges of each row. Column spacing is drawn
     per row from a hash, so rows never line up: the mosaic interlocks like a
     running bond instead of a chessboard. Widths keep every plot between
     roughly 38 and 95 px. */
  function fieldRowsInit(){
    if(FIELD_ROWS) return FIELD_ROWS;
    var a=[],v=280,i=0;
    while(v<3400){ a.push(v); v+=42+hash(i,3,2501)*64; i++; }
    a.push(v);
    FIELD_ROWS=a;
    return a;
  }
  function fieldColsFor(iv){
    var a=FIELD_COLS[iv];
    if(a) return a;
    a=[];
    var v=-3000+hash(iv,17,2503)*104,k=0;
    while(v<4400){ a.push(v); v+=44+hash(iv*131+k,21,2505)*66; k++; }
    a.push(v);
    FIELD_COLS[iv]=a;
    return a;
  }
  /* Index of the span holding v, plus its two lattice bounds. */
  function fieldSpan(list,v){
    var lo=0,hi=list.length-1,mid;
    while(hi-lo>1){ mid=(lo+hi)>>1; if(v<list[mid]) hi=mid; else lo=mid; }
    return [lo,list[lo],list[hi]];
  }
  /* The five grounds. A plot's kind is hashed once, nudged by a slow field so
     neighbouring plots occasionally agree, and pushed greenward up the slope
     (dry plots and ploughland near the town, scrub and tree cover inland). */
  function fieldFamAt(iu,iv,cx,cy,d){
    var r=hash(iu*5+13,iv*7+3,2401)+(vn(cx,cy,300,2403)-0.5)*0.30;
    var up=(d-520)/820;
    if(up<0)up=0; if(up>1)up=1;
    r+=up*0.17;
    if(r<0.24) return 0;
    if(r<0.47) return 1;
    if(r<0.70) return 2;
    if(r<0.86) return 3;
    return 4;
  }
  /* A patch inside a plot is a neighbouring ground, never the plot's own. */
  function fieldPatchFam(iu,iv,fam,k){
    return (fam+1+((hash(iu*7+k*5,iv*11+k,2421)*4)|0))%5;
  }
  /* Each kind of ground is given its own mean tone here, because the atlas'
     three grass tiles share one hue. A hashed 8 px wash (offset and sized so
     it never lands on a fixed lattice) lifts pasture toward straw, sinks
     scrub and tree cover toward shade, and separates dry earth from
     ploughland. One rect per slot: the tile texture stays underneath. */
  function fieldWash(f,cx,cy,sx,sy){
    var h=hash(sx,sy,2481+f*11), a=0.13+h*0.13, col;
    if(f===0) col=A(P.sandW,a*0.90);
    else if(f===1) col=A(P.dirtD,a*1.05);
    else if(f===2) col=A(P.vegH,a*1.15);
    else if(f===3) col=A(P.vegDD,a);
    else col=A(P.vegDD,a*1.35);
    rect(cx-5+hash(sx,sy,2483)*2,cy-5+hash(sx,sy,2485)*2,
         8+hash(sx,sy,2487)*3,8+hash(sx,sy,2489)*3,col);
  }
  /* The grain of each ground, in the board palette on top of the atlas tile.
     Pasture carries pale straw; scrub and tree cover carry dark litter; dry
     earth carries dust and the odd stone; ploughland keeps its furrow. */
  function fieldDetail(f,cx,cy,sx,sy){
    var h=hash(sx,sy,2471+f*13);
    var x=cx-4+hash(sx,sy,2473)*8, y=cy-4+hash(sx,sy,2475)*8;
    if(f===0){
      if(h<0.22) rect(x,y,1+((hash(sx,sy,2477)*3)|0),1,
                     h<0.11?A(P.sandW,0.45):A(P.dirtD,0.5));
      else if(h<0.26) rect(x,y,1,1,P.rockL);
    } else if(f===1){
      if(h<0.24) rect(x,y,2+((hash(sx,sy,2477)*4)|0),1,A(P.dirtD,0.48));
      else if(h<0.29) rect(x,y,1,1,P.vegM);
    } else if(f===2){
      if(h<0.42) rect(x,y,1+((hash(sx,sy,2477)*3)|0),1,
                     h<0.22?P.vegH:A(P.vegL,0.8));
      else if(h<0.47) rect(x,y,1,1,A(P.sandW,0.45));
    } else if(f===3){
      if(h<0.44) rect(x,y,1+((hash(sx,sy,2477)*3)|0),1,
                     h<0.23?P.vegD:A(P.vegDD,0.7));
      else if(h<0.49) rect(x,y,1,1,A(P.rock,0.6));
    } else {
      if(h<0.40) rect(x,y,1+((hash(sx,sy,2477)*4)|0),1,
                     h<0.20?P.vegDD:A(P.vegD,0.8));
      if(h>0.96) rect(x,y,1,1,A(P.vegL,0.55));
    }
  }
  /* A rounded canopy, rasterized as scan lines with a jagged rim: tree cover
     and tree rows read as crowns over the grass, not as a darker green tile. */
  function fieldCanopy(cx,cy,r,salt){
    var j,w,x,body;
    polyFill(ellipsePts(cx+1.5,cy+2,r*1.04,r*0.82,12),A(P.vegDD,0.22));
    for(j=-r;j<=r;j++){
      w=Math.sqrt(Math.max(0,1-(j*j*1.0)/(r*r)))*r;
      w*=0.78+hash(j,Math.round(cx),salt)*0.32;
      x=Math.round(w);
      if(x<1) continue;
      body=j<-r*0.20?P.vegM:(j<r*0.55?P.veg:P.vegD);
      rect(cx-x-1,cy+j,x*2+2,1,P.vegDD);
      rect(cx-x,cy+j,x*2,1,body);
    }
    for(j=-r;j<-r*0.28;j+=2){
      w=Math.sqrt(Math.max(0,1-(j*j*1.0)/(r*r)))*r*0.58;
      x=Math.round(w);
      if(x<1) continue;
      rect(cx-x-1,cy+j,x,1,A(P.vegM,0.8));
    }
    rect(cx-Math.round(r*0.42),cy-Math.round(r*0.58),2,1,P.vegL);
  }
  function fieldNearFarm(x,y,pad){
    for(var i=0;i<FIELD_FARM.length;i++){
      var F=FIELD_FARM[i],dx=x-F.x,dy=y-F.y,rr=F.r+pad;
      if(dx*dx+dy*dy<rr*rr) return true;
    }
    return false;
  }
  /* Walk a boundary polyline and hand out evenly spaced pixels to a feature. */
  function fieldWalk(pts,step,cb){
    var i,j,ax,ay,bx,by,L,n;
    for(i=1;i<pts.length;i++){
      ax=pts[i-1][0]; ay=pts[i-1][1]; bx=pts[i][0]; by=pts[i][1];
      L=Math.hypot(bx-ax,by-ay)||1;
      n=Math.max(1,Math.round(L/step));
      for(j=0;j<n;j++) cb(ax+(bx-ax)*j/n,ay+(by-ay)*j/n,i*97+j);
    }
    if(pts.length) cb(pts[pts.length-1][0],pts[pts.length-1][1],-1);
  }
  function fieldHedge(pts,bid){
    fieldWalk(pts,1.6,function(x,y,t){
      var h=hash(bid,t,2603);
      if(h<0.10) return;
      rect(x,y,1,1,A(P.vegD,0.75));
      if(h<0.34) return;
      rect(x-1+(hash(bid,t,2605)-0.5)*4,y-1+(hash(bid,t,2607)-0.5)*3,
           1+((hash(bid,t,2609)*3)|0),1+((hash(bid,t,2611)*2)|0),
           h<0.44?P.vegDD:(h<0.78?P.vegD:P.vegM));
    });
  }
  function fieldTreeRow(pts,bid){
    fieldWalk(pts,8,function(x,y,t){
      if(hash(bid,t,2617)<0.12) return;
      fieldCanopy(x,y,5+Math.round(hash(bid,t,2619)*4),bid+t);
    });
  }
  function fieldWall(pts,bid){
    fieldWalk(pts,1,function(x,y,t){
      var h=hash(bid,t,2621);
      if(h<0.05) return;
      rect(x,y,2,1,h<0.55?P.rockL:P.wallS);
      rect(x,y+1,2,1,h<0.55?P.rockD:P.rock);
      if(h>0.85) rect(x,y+2,1,1,A(P.night,0.28));
    });
  }
  function fieldFence(pts,bid){
    fieldWalk(pts,1,function(x,y,t){
      var h=hash(bid,t,2623);
      if(h<0.04) return;
      rect(x,y,1,1,h<0.5?A(P.wallS,0.9):A(P.rockL,0.75));
      rect(x,y+1,1,1,A(P.rockD,0.45));
      if(t%6===3){
        rect(x,y-2,1,4,P.dirtD);
        rect(x,y-2,1,1,P.dirt);
      }
    });
  }
  function fieldDitch(pts,bid){
    fieldWalk(pts,1.2,function(x,y,t){
      var h=hash(bid,t,2627);
      if(h<0.07) return;
      rect(x,y,2,1,h<0.55?A(P.dirtD,0.85):A(P.rockD,0.65));
      rect(x,y-1,2,1,A(P.sandWet,0.45));
      rect(x,y+1,1,1,A(P.night,0.25));
    });
  }
  function fieldTrackEdge(pts,bid){
    if(pts.length<2) return;
    var m=pts[Math.floor(pts.length/2)];
    lineBand([pts[0],m,pts[pts.length-1]],1.4*PX,function(tx,ty){
      return hash(tx,ty,2629+bid)>0.22?"path.dirt":"path.roadEdge";
    });
  }
  /* A piece of a plot boundary: the kind is fixed for about 40 px, so a
     hedge becomes a wall, then opens into a gate, then a dirt track, and the
     eye can follow the way through the plots instead of reading a grid. */
  function fieldEdgePiece(pts,style,bid){
    if(style===1) fieldHedge(pts,bid);
    else if(style===2) fieldTreeRow(pts,bid);
    else if(style===3) fieldWall(pts,bid);
    else if(style===4) fieldFence(pts,bid);
    else if(style===5) fieldDitch(pts,bid);
    else if(style===6) fieldTrackEdge(pts,bid);
  }
  function fieldEdgeStyle(bid,ci){
    var r=hash(bid,ci*7+1,2641);
    if(r<0.30) return 0;               /* open: the frayed tone edge alone */
    if(r<0.50) return 1;
    if(r<0.65) return 2;
    if(r<0.75) return 3;
    if(r<0.83) return 4;
    if(r<0.91) return 5;
    return 6;
  }
  /* Painted farmsteads. They are dressing on the ground, so they are drawn
     by this pass and not blitted: a well, a corral and a shed's trodden yard. */
  /* A trodden apron: pale dust on any ground, so a yard, a well or a corral
     is visible whether it lands on ploughland or on pasture. Drawn as a
     dithered disc, not a vector ellipse, to keep the native grain. */
  function fieldTrodden(cx,cy,rx,ry,seed){
    var xx,yy,w,h,cols=[A(P.sandW,0.50),A(P.sand,0.48),A(P.dirt,0.42),
                        A(P.sandWet,0.40)];
    for(yy=-ry;yy<=ry;yy+=2){
      w=Math.sqrt(Math.max(0,1-(yy*yy*1.0)/(ry*ry)))*rx;
      for(xx=-w;xx<w;xx+=3){
        h=hash(Math.round(xx),Math.round(yy),seed);
        if(h<0.16) continue;
        rect(cx+xx+(h-0.5)*2,cy+yy,2+((h*3)|0),1+(h<0.4?1:0),cols[(h*4)|0]);
      }
    }
  }
  function fieldYard(x,y,r,seed){
    var i;
    fieldTrodden(x,y,r*0.9,r*0.62,seed);
    for(i=0;i<14;i++)
      rect(x-r*0.8+hash(i,seed,2717)*r*1.6,y-r*0.6+hash(i,seed,2719)*r*1.2,
           1,1,A(P.vegH,0.6));
  }
  function fieldWell(x,y,seed){
    var i,a,rx=12+((hash(seed,1,2721)*4)|0),ry=Math.round(rx*0.8);
    fieldTrodden(x,y,rx*2.4,ry*2.2,seed+29);
    for(i=0;i<26;i++){
      a=hash(i,seed,2723)*6.2832;
      rect(x+Math.cos(a)*rx*1.9,y+Math.sin(a)*ry*1.9,2,1,A(P.sandWet,0.32));
    }
    polyFill(ellipsePts(x+3,y+3,rx+3,ry+3,12),A(P.night,0.24));
    polyFill(ellipsePts(x,y,rx,ry,14),P.rockD);
    polyFill(ellipsePts(x,y-1,rx-2,ry-2,14),P.rock);
    polyFill(ellipsePts(x,y-2,rx-5,ry-5,14),P.ocMid);
    polyFill(ellipsePts(x+2,y-3,rx-8,ry-8,12),A(P.turq,0.45));
    for(i=0;i<9;i++){
      a=Math.PI*(1.02+0.9*i/8);
      rect(x+Math.cos(a)*rx-1,y+Math.sin(a)*ry-1,2,1,P.rockL);
    }
    rect(x-rx-4,y-1,2,7,P.dirtD);
    rect(x+rx+2,y-1,2,7,P.dirtD);
    rect(x-rx-4,y-3,rx*2+8,2,P.dirt);
    rect(x-rx-4,y-2,rx*2+8,1,A(P.sandWet,0.8));
    rect(x,y-3,1,7,A(P.rockD,0.9));
    rect(x-2,y+3,5,3,P.rockD);
    rect(x-1,y+3,3,2,P.dirt);
    rect(x+rx+6,y+ry-1,12,5,P.rockD);
    rect(x+rx+7,y+ry-1,10,3,P.ocMid);
    rect(x+rx+7,y+ry-1,10,1,A(P.foam,0.30));
  }
  function fieldCorral(cx,cy,r,seed){
    var i,k,a,rr,px,py,h,pa,pb,steps,t,n,gap,pts=[];
    fieldTrodden(cx,cy,r*0.95,r*0.78,seed+37);
    for(i=0;i<80;i++){
      a=hash(i,seed,2731)*6.2832;
      rr=Math.sqrt(hash(i,seed,2733))*r;
      px=cx+Math.cos(a)*rr; py=cy+Math.sin(a)*rr*0.82;
      h=hash(i,seed,2735);
      rect(px,py,1+((h*2)|0),1,h<0.45?A(P.dirtD,0.55):(h<0.75?A(P.dirt,0.5):A(P.vegD,0.35)));
    }
    for(i=0;i<9;i++){
      px=cx-10+hash(i,seed,2737)*20; py=cy-8+hash(i,seed,2739)*16;
      rect(px,py,2,1,A(P.sandW,0.72));
      rect(px+1,py+1,1,1,A(P.dirtD,0.5));
    }
    n=13+((hash(seed,2,2741)*5)|0);
    gap=(hash(seed,3,2743)*n)|0;
    for(k=0;k<=n;k++){
      a=k/n*6.2832;
      rr=r*(0.86+hash(k,seed,2745)*0.22);
      pts.push([cx+Math.cos(a)*rr,cy+Math.sin(a)*rr*0.82]);
    }
    for(k=0;k<n;k++){
      if(k===gap) continue;
      pa=pts[k]; pb=pts[k+1];
      steps=Math.max(2,Math.round(Math.hypot(pb[0]-pa[0],pb[1]-pa[1])/2));
      for(i=0;i<=steps;i++){
        t=i/steps;
        px=pa[0]+(pb[0]-pa[0])*t; py=pa[1]+(pb[1]-pa[1])*t;
        rect(px,py,2,1,P.dirtD);
        rect(px,py+1,1,1,A(P.night,0.30));
        if(i%3===1) rect(px,py-1,2,1,P.dirt);
        if(i%3===2) rect(px,py-1,1,1,A(P.sandWet,0.8));
      }
      rect(pa[0]-1,pa[1]-4,2,6,P.dirtD);
      rect(pa[0]-1,pa[1]-4,1,2,P.dirt);
      rect(pa[0]+1,pa[1]-2,1,4,A(P.night,0.28));
    }
    rect(pts[gap][0]-1,pts[gap][1]-5,2,7,P.dirt);
    rect(pts[gap][0]-1,pts[gap][1]-5,1,2,A(P.sandWet,0.85));
    rect(pts[gap+1][0]-1,pts[gap+1][1]-5,2,7,P.dirt);
    rect(pts[gap+1][0]-1,pts[gap+1][1]-5,1,2,A(P.sandWet,0.85));
    rect(cx+r*0.34,cy-r*0.10,13,4,P.rockD);
    rect(cx+r*0.34+1,cy-r*0.10,11,2,P.ocMid);
  }
  /* Plot boundaries. Row edges are walked across the shore; column edges are
     walked down each row, so a boundary always stops where its plots do. */
  function fieldBoundary(pts,bid){
    if(pts.length<2) return;
    var i,grp=[],ci=0;
    for(i=0;i<pts.length;i++){
      grp.push(pts[i]);
      if(grp.length>=9){
        fieldEdgePiece(grp,fieldEdgeStyle(bid,ci++),bid*131+ci);
        grp=[];
      }
    }
    if(grp.length>1) fieldEdgePiece(grp,fieldEdgeStyle(bid,ci++),bid*131+ci);
  }
  function paintInlandEdges(){
    var rows=fieldRowsInit(),iv,iu,B,pts,sd,su,ud,p,prevS,prevD,mid,pm;
    /* row boundaries (roughly along the shore) */
    for(iv=0;iv<rows.length-1;iv++){
      if(!FIELD_USED[iv]&&!FIELD_USED[iv+1]) continue;
      B=rows[iv+1];
      pts=[]; prevS=null; prevD=null;
      for(su=S0-40;su<=S1+40;su+=5){
        sd=prevS===null?fieldUnwarp(su,B,S0,B):fieldUnwarp(su,B,prevS,prevD);
        prevS=sd[0]; prevD=sd[1];
        if(sd[1]<fieldEdge(sd[0])+4){ if(pts.length>1) fieldBoundary(pts,iv*7919+13); pts=[]; continue; }
        p=at(sd[0],sd[1]);
        if(p[0]<X0P-8||p[0]>X1P+8||p[1]<-8||p[1]>H+8){ if(pts.length>1) fieldBoundary(pts,iv*7919+13); pts=[]; continue; }
        if(fieldNearFarm(p[0],p[1],6)){ if(pts.length>1) fieldBoundary(pts,iv*7919+13); pts=[]; continue; }
        pts.push([p[0],p[1],sd[0],sd[1]]);
      }
      if(pts.length>1) fieldBoundary(pts,iv*7919+13);
    }
    /* column boundaries (down each plot row) */
    for(iv=0;iv<rows.length-1;iv++){
      if(!FIELD_USED[iv]) continue;
      var cols=fieldColsFor(iv),ud0=rows[iv],ud1=rows[iv+1];
      mid=fieldUnwarp((cols[0]+cols[cols.length-1])*0.5,(ud0+ud1)*0.5,0,ud0);
      pm=at(mid[0],mid[1]);
      if(pm[1]<-140||pm[1]>H+140) continue;
      for(iu=1;iu<cols.length-1;iu++){
        B=cols[iu];
        pts=[]; prevS=null; prevD=null;
        for(ud=ud0-2;ud<=ud1+2;ud+=4){
          sd=prevS===null?fieldUnwarp(B,ud,B,(ud0+ud1)*0.5):fieldUnwarp(B,ud,prevS,prevD);
          prevS=sd[0]; prevD=sd[1];
          if(sd[1]<fieldEdge(sd[0])+4){ if(pts.length>1) fieldBoundary(pts,iv*7919+iu*131+7); pts=[]; continue; }
          p=at(sd[0],sd[1]);
          if(p[0]<X0P-8||p[0]>X1P+8||p[1]<-8||p[1]>H+8){ if(pts.length>1) fieldBoundary(pts,iv*7919+iu*131+7); pts=[]; continue; }
          if(fieldNearFarm(p[0],p[1],4)){ if(pts.length>1) fieldBoundary(pts,iv*7919+iu*131+7); pts=[]; continue; }
          pts.push([p[0],p[1],sd[0],sd[1]]);
        }
        if(pts.length>1) fieldBoundary(pts,iv*7919+iu*131+7);
      }
    }
  }
  /* Long, winding farm tracks that link the plots and give the eye a path. */
  function paintInlandTracks(){
    var SPANS=[[0.10,0.9],[0.36,2.1],[0.62,4.4],[0.86,1.2]],t,d,s,pts,baseS,phase;
    for(t=0;t<SPANS.length;t++){
      baseS=B0+(B1-B0)*SPANS[t][0];
      phase=SPANS[t][1];
      pts=[];
      for(d=520;d<1520;d+=42){
        s=baseS+72*Math.sin(d/155+phase)+26*Math.sin(d/57+phase*1.7)
             +(vn(d/3,t,120,2903)-0.5)*40;
        pts.push(at(s,d));
      }
      lineBand(pts,1.8*PX,function(tx,ty,cx,cy){
        return hash(tx,ty,2905)>0.28?"path.dirt":"path.roadEdge";
      });
    }
  }
  /* The whole inland pass. */
  function paintInlandFields(){
    var i,j,k,cx,cy,sd,s,d,su,ud,rs,cs,iv,iu,cols,ud0,ud1,su0,su1,du,dv;
    var fam0,uu,vv,np,pu,pv,pr,q,srcFam,F,p,rr;
    fieldGridInit();
    var rows=fieldRowsInit();
    var step=8;
    FIELD_GW=Math.ceil((X1P-X0P)/step);
    FIELD_GH=Math.ceil(H/step);
    var fam=new Uint8Array(FIELD_GW*FIELD_GH);
    for(i=0;i<fam.length;i++) fam[i]=255;
    /* plan the farmsteads first: the plot edges keep clear of them */
    FIELD_FARM.length=0;
    for(i=0;i<FARMSTEADS.length;i++){
      F=FARMSTEADS[i];
      p=at(F.s,F.d);
      rr=F.kind==="corral"?36:(F.kind==="well"?22:30);
      FIELD_FARM.push({x:p[0],y:p[1],r:rr,kind:F.kind,s:F.s,d:F.d,seed:i+3});
    }
    /* 1 · the plots, slot by slot, each slot a fragment of its own ground */
    for(j=0;j<FIELD_GH;j++){
      cy=j*step+step/2;
      for(i=0;i<FIELD_GW;i++){
        cx=X0P+i*step+step/2;
        sd=fieldSD(cx,cy,FIELD_TMP);
        s=sd[0]; d=sd[1];
        var edge=fieldEdge(s);
        if(d<edge) continue;
        su=s+fieldWarpS(cx,cy);
        ud=d+fieldWarpD(cx,cy);
        /* the plot is chosen at a jittered lattice point: 5 m of per-slot
           scatter along the boundary means the tone edge erodes in 8 px
           granules instead of stepping straight down a lattice line */
        su+=(hash(i,j,2645)-0.5)*11;
        ud+=(hash(i,j,2647)-0.5)*11;
        rs=fieldSpan(rows,ud); iv=rs[0]; ud0=rs[1]; ud1=rs[2];
        cols=fieldColsFor(iv);
        cs=fieldSpan(cols,su); iu=cs[0]; su0=cs[1]; su1=cs[2];
        fam0=fieldFamAt(iu,iv,cx,cy,d);
        uu=(su-su0)/(su1-su0); vv=(ud-ud0)/(ud1-ud0);
        if(uu<0)uu=0; if(uu>1)uu=1; if(vv<0)vv=0; if(vv>1)vv=1;
        srcFam=fam0;
        np=(su1-su0>66&&ud1-ud0>58)?1+((hash(iu*3+5,iv*9+1,2431)*2)|0)
                                     :(hash(iu*3+5,iv*9+1,2431)<0.5?1:0);
        for(k=0;k<np;k++){
          pu=0.22+hash(iu*5+k*7,iv*7+3,2433)*0.56;
          pv=0.22+hash(iu*9+k*3,iv*5+7,2435)*0.56;
          pr=0.13+hash(iu*11+k*5,iv*13+2,2437)*0.14;
          q=((uu-pu)*(uu-pu)+(vv-pv)*(vv-pv))/(pr*pr);
          q+=(vn(cx,cy,15,2439+k*3)-0.5)*1.25+(hash(i,j,2450+k)-0.5)*0.3;
          if(q<1) srcFam=fieldPatchFam(iu,iv,fam0,k);
        }
        fam[j*FIELD_GW+i]=srcFam;
        FIELD_USED[iv]=1;
        du=su-su0; if(su1-su<du) du=su1-su;
        dv=ud-ud0; if(ud1-ud<dv) dv=ud1-ud;
        if(du>15&&dv>14){
          /* deep inside a plot the texture is sampled on the atlas' own
             16 px phase, so furrows and clumps run continuously instead of
             breaking into 8 px static */
          fieldTile16(FIELD_TILE[srcFam],
                      Math.floor((cx-X0P)/16)*16+X0P,Math.floor(cy/16)*16);
        } else {
          frag(FIELD_TILE[srcFam],
               cx-4+hash(i,j,2441)*8,cy-4+hash(i,j,2443)*8,
               13+hash(i,j,2445)*7,13+hash(i,j,2447)*7,
               i+j*3+srcFam*17);
        }
      }
    }
    /* the grain rides on top of the texture, so the tile stays continuous */
    for(j=0;j<FIELD_GH;j++){
      cy=j*step+step/2;
      for(i=0;i<FIELD_GW;i++){
        srcFam=fam[j*FIELD_GW+i];
        if(srcFam===255) continue;
        cx=X0P+i*step+step/2;
        fieldWash(srcFam,cx,cy,i,j);
        fieldDetail(srcFam,cx,cy,i,j);
      }
    }
    /* 2 · tree cover gets crowns, so it reads as canopy and not as a tile */
    for(j=0;j<FIELD_GH;j++){
      for(i=0;i<FIELD_GW;i++){
        if(fam[j*FIELD_GW+i]!==4) continue;
        if(hash(i,j,2451)>0.11) continue;
        cx=X0P+i*step+4+(hash(i,j,2453)-0.5)*8;
        cy=j*step+4+(hash(i,j,2455)-0.5)*8;
        if(fieldNearFarm(cx,cy,8)) continue;
        fieldCanopy(cx,cy,4+Math.round(hash(i,j,2457)*6),i*3+j);
        if(hash(i,j,2459)<0.02){
          sd=fieldSD(cx,cy,FIELD_TMP);
          FIELD_DECOR.push({id:hash(i,j,2461)<0.6?"palm.tall":"palm.short",
                            s:sd[0],d:sd[1]});
        }
      }
    }
    /* crowns alone do not make scrub: a few bushes give it a volume */
    for(j=0;j<FIELD_GH;j++){
      for(i=0;i<FIELD_GW;i++){
        if(fam[j*FIELD_GW+i]!==3) continue;
        if(hash(i,j,2463)>0.012) continue;
        cx=X0P+i*step+4; cy=j*step+4;
        if(fieldNearFarm(cx,cy,8)) continue;
        sd=fieldSD(cx,cy,FIELD_TMP);
        FIELD_DECOR.push({id:hash(i,j,2465)<0.5?"shrub.spiky":"bush.dense",
                          s:sd[0],d:sd[1]});
      }
    }
    /* 3 · the lines of the land */
    paintInlandEdges();
    paintInlandTracks();
    /* 4 · farmsteads, on top of the ground they stand on */
    for(i=0;i<FIELD_FARM.length;i++){
      F=FIELD_FARM[i];
      if(F.kind==="well") fieldWell(F.x,F.y,F.seed);
      else if(F.kind==="corral") fieldCorral(F.x,F.y,F.r,F.seed);
      else {
        fieldYard(F.x,F.y-6,F.r,F.seed);
        FIELD_DECOR.push({id:"house.small",s:F.s,d:F.d,force:true});
        if(hash(F.seed,5,2751)<0.7)
          FIELD_DECOR.push({id:"palm.short",s:F.s-16,d:F.d+12});
        if(hash(F.seed,7,2753)<0.6)
          FIELD_DECOR.push({id:"fence.wood",s:F.s+18,d:F.d+16});
      }
    }
  }

  /* ---- the dry beach: relief, tone and the marks of use ----
     The beach is background, so it must show relief and a tonal gradient
     across the shore without ever competing with the props. It is built in
     four quiet, deliberately cheap passes:
       · a ripple band field, folded into the tile choice, so the atlas ripple
         course follows the dune crests instead of sitting in square patches;
       · dune micro-relief — a lit crest with its hollow just seaward of it,
         running with the shore and wandering with s, so the sand is modelled
         and not noised;
       · a tonal veil — dithered grain that darkens toward the waterline
         (damp) and pales up the beach (dry), so 3.5 km of beach is never one
         flat value and never shows a band edge;
       · the marks of use — wrack, shells, pebbles, dune grass, driftwood and
         fading footprints, at densities that thin out over the empty middle. */
  var CREST_D=[32,50,68,86];
  function sandCrestD(i,s){
    return CREST_D[i]
      +(vn1(s,167,601+i)-0.5)*27
      +(vn1(s,61,611+i)-0.5)*11
      +(vn1(s,23,621+i)-0.5)*4;
  }
  /* Distance to the nearest dune crest, 0 on a crest and 1 in a hollow.
     Small enough to be called per tile; the four crest lines are the whole
     relief of the beach. */
  function crestPhase(s,d){
    var best=1e9,i,c;
    for(i=0;i<CREST_D.length;i++){
      c=Math.abs(d-sandCrestD(i,s));
      if(c<best) best=c;
    }
    return best;
  }
  function paintDuneRelief(){
    var i,s,p,j,bldg,len,al;
    for(i=0;i<CREST_D.length;i++){
      for(s=B0-40;s<B1+40;s+=5.2){
        j=Math.round(s*2);
        /* the crest is the lit line: two to five px of pale sand, broken up
           so it reads as a soft crest and not as a drawn contour */
        bldg=at(s,sandCrestD(i,s));
        if(bldg[0]<X0P-8||bldg[0]>X1P+8||bldg[1]<-8||bldg[1]>H+8) continue;
        if(hash(j,i,631)<0.10) continue;
        len=2+((hash(j,i,632)*5)|0);
        al=0.26+hash(j,i,633)*0.20;
        rect(bldg[0],bldg[1],len,1,A(P.white,al));
        if(hash(j,i,637)>0.55) rect(bldg[0]+len,bldg[1],2,1,A(P.white,al*0.55));
        /* its hollow: shade falling seaward and south, just below the crest */
        p=at(s+2.6,sandCrestD(i,s)-2.2);
        if(p[0]<-8||p[0]>W+8||p[1]<-8||p[1]>H+8) continue;
        al=0.09+hash(j,i,636)*0.12;
        rect(p[0],p[1],len+1,2,A(P.sandDk,al));
        rect(p[0]+1,p[1]+2,len,2,A(P.sandDk,al*0.7));
      }
    }
  }
  function paintSandTone(){
    var s,d,p,j,di,h,alpha,cov,wq,hq;
    for(s=B0-40;s<B1+40;s+=5.5){
      for(d=-2;d<152;d+=4){
        j=Math.round(s*2); di=Math.round(d)+2;
        h=hash(j,di,641);
        p=at(s+(hash(j,di,642)-0.5)*4,d+(hash(j,di,643)-0.5)*3);
        if(p[0]<X0P-4||p[0]>X1P+4||p[1]<-4||p[1]>H+4) continue;
        wq=2+((hash(j,di,645)*4)|0); hq=1+((hash(j,di,651)*2)|0);
        if(d<40){
          /* damp sand: darker right at the swash, thinning up the beach, so
             the waterline hands over to the dry sand as a gradient */
          cov=0.74-0.58*(d+2)/42;
          if(h>cov) continue;
          alpha=0.28+hash(j,di,644)*0.26;
          rect(p[0],p[1],wq,hq,A(P.sandWet,alpha));
        } else if(d<106){
          cov=0.34-0.16*(d-40)/66;
          if(h>cov) continue;
          rect(p[0],p[1],wq,hq,A(P.sandW,0.20+hash(j,di,647)*0.18));
        } else {
          /* high beach: drier and paler the further from the water it sits */
          cov=0.22+0.20*(d-106)/50;
          if(h>cov) continue;
          rect(p[0],p[1],wq,hq,A(P.white,0.22+hash(j,di,649)*0.22));
        }
      }
    }
  }
  function paintBeachDetail(){
    var i,s,d,p,j,bldg,walk,k,t;
    /* 0 · the damp band is a slab of wetSand tile, so it gets the grain the
       sheet of water left behind: broken ripple lines that follow the shore,
       plus coarse specks, thinning as the sand dries up-beach. The lines are
       drawn in short hashed runs, never as a continuous contour. */
    var k2,rp;
    for(i=0;i<4;i++){
      for(s=B0-40;s<B1+40;s+=1.8){
        j=Math.round(s*3);
        if(hash(j,i,701)>0.5) continue;
        d=3+i*5.6+(vn1(s,91,702+i)-0.5)*4+(hash(j,i,703)-0.5)*1.6;
        rp=at(s,d);
        if(rp[0]<X0P-4||rp[0]>X1P+4||rp[1]<-4||rp[1]>H+4) continue;
        k2=hash(j,i,704);
        rect(rp[0],rp[1],2+((hash(j,i,705)*4)|0),1,
             k2<0.42?A(P.sandDk,0.34):(k2<0.72?A(P.dirt,0.26):A(P.sand,0.46)));
      }
    }
    /* coarse grit between the ripples, so the band is never one value */
    for(s=B0-40;s<B1+40;s+=3.4){
      j=Math.round(s*3);
      for(i=0;i<3;i++){
        if(hash(j,i,711)>0.44) continue;
        p=at(s+(hash(j,i,712)-0.5)*4,2+hash(j,i,713)*34);
        if(p[0]<X0P-4||p[0]>X1P+4||p[1]<-4||p[1]>H+4) continue;
        k2=hash(j,i,714);
        rect(p[0],p[1],1+((hash(j,i,715)*2)|0),1+((hash(j,i,716)*2)|0),
             k2<0.5?A(P.sandDk,0.36):A(P.sandWet,0.44));
      }
    }
    /* 1 · wrack: three broken lines of weed left by the last high water */
    for(i=0;i<3;i++){
      for(s=B0-30;s<B1+30;s+=3.4){
        j=Math.round(s*2);
        if(hash(j,i,651)>0.42) continue;
        d=5+i*5.5+(vn1(s,131,652+i)-0.5)*7+(hash(j,i,653)-0.5)*2;
        p=at(s,d);
        if(p[0]<X0P-4||p[0]>X1P+4||p[1]<-4||p[1]>H+4) continue;
        rect(p[0],p[1],1+((hash(j,i,654)*3)|0),1,
             hash(j,i,655)<0.72?A(P.sandDk,0.40):A(P.vegDD,0.28));
      }
    }
    /* 2 · shell grit in clusters, and single pebbles between them */
    for(s=B0-20;s<B1+20;s+=9){
      j=Math.round(s*2);
      if(hash(j,0,661)<0.62){
        for(k=0;k<5;k++){
          p=at(s+(hash(j,k,662)-0.5)*9,8+hash(j,k,663)*58);
          if(p[0]<X0P||p[0]>X1P||p[1]<0||p[1]>H) continue;
          rect(p[0],p[1],1,1,hash(j,k,664)<0.5?A(P.white,0.62):A(P.sandDk,0.44));
        }
      }
      if(hash(j,1,665)>0.55){
        p=at(s+3,10+hash(j,2,666)*70);
        rect(p[0],p[1],1+((hash(j,3,667)*2)|0),1,A(P.rockL,0.44));
      }
    }
    /* 3 · tufts of dune grass on the upper beach, never in a hedge */
    for(s=B0-10;s<B1+10;s+=11){
      j=Math.round(s*2);
      if(hash(j,4,671)<0.58) continue;
      d=84+hash(j,5,672)*46;
      bldg=at(s,d);
      if(bldg[0]<X0P-4||bldg[0]>X1P+4||bldg[1]<-4||bldg[1]>H+4) continue;
      rect(bldg[0],bldg[1],2,1,A(P.vegDD,0.32));
      rect(bldg[0]+1,bldg[1]-1,1,2,A(P.vegL,0.50));
      rect(bldg[0]-1,bldg[1]-1,1,2,A(P.vegM,0.42));
      rect(bldg[0]+3,bldg[1]-1,1,1,A(P.vegH,0.40));
    }
    /* 4 · driftwood: one stick every few hundred metres, never a scatter */
    for(s=B0+40;s<B1-40;s+=260){
      j=Math.round(s*2);
      if(hash(j,6,681)<0.42) continue;
      d=16+hash(j,7,682)*44;
      bldg=at(s,d);
      if(bldg[0]<X0P-8||bldg[0]>X1P+8||bldg[1]<-8||bldg[1]>H+8) continue;
      rect(bldg[0]-5,bldg[1],10,2,A(P.dirtD,0.72));
      rect(bldg[0]-4,bldg[1],8,1,A(P.dirt,0.66));
      rect(bldg[0]+3,bldg[1]-1,3,1,A(P.dirtD,0.55));
    }
    /* 5 · footprints that fade: short trails between the access and the water */
    for(k=0;k<9;k++){
      s=B0+40+hash(k,8,691)*(B1-B0-80);
      if(blockedFlash(s)) continue;
      walk=6+((hash(k,9,692)*6)|0);
      for(i=0;i<walk;i++){
        t=i/walk;
        d=8+t*62;
        p=at(s+Math.sin(t*3.1+k)*3+(i%2?2:-2),d);
        if(p[0]<X0P||p[0]>X1P||p[1]<0||p[1]>H) continue;
        rect(p[0],p[1],1,2,A(P.sandDk,0.40*(1-t)));
      }
    }
  }
  /* the town core keeps its beach busy; the empty middle keeps it still */
  function blockedFlash(s){
    return s>1850&&s<2100?true:(s>2700&&s<2860);
  }

  /* ---- ocean: one continuous, warped depth field ----
     A ramp sampled cell by cell can only ever break along the cell grid, and
     a tone boundary that walks a column of cells reads as a seam. The sea is
     not classified that way any more: the depth at a canvas point is its (s,d)
     displacement plus a smooth two-dimensional warp, so each contour wanders
     in both axes at once and can never settle onto a column. The sea is still
     laid as fragments of the approved ramp tiles, but every fragment takes the
     tone of the field at its own centre and drops at a spot hashed on both
     axes, so neither a tone boundary nor a fragment edge can run a straight
     vertical break. ---- */
  /* Four tones, three contours: a 32 px cell cannot dither a gradient, and
     every extra step is one more line the eye can follow across the sea, so
     the ramp is kept coarse and two of the three contours fall inside the
     surf zone, where the foam hides them. */
  var WATER_EDGES=[-430,-200,-60];
  var WATER_STEPS=["water.deep","water.mid","water.mid2","water.shallow"];
  var WATER_TONE={
    "water.deeper":PAL.deep,"water.deep":PAL.oc,"water.mid":PAL.ocMid,
    "water.mid2":PAL.ocHi,"water.shallow":PAL.ocSh,"water.shoal":PAL.shal
  };
  /* 1-D value noise along the shore: the along-shore drift of the ramp
     contours, and the swell of the beach and the dune, are functions of s,
     never of the tile grid. */
  function vn1(x,cell,saltA){
    var g=x/cell, x0=Math.floor(g), u=g-x0;
    u=u*u*(3-2*u);
    var a=hash(x0,0,saltA), b=hash(x0+1,0,saltA);
    return a+(b-a)*u;
  }
  /* The warp, in metres of depth, is a function of the canvas position and not
     of the (s,d) axis: that is what turns a drawn edge into a wandering
     contour. Three octaves, so the contour bends slowly and then frays. */
  function depthWarp(cx,cy){
    return (vn(cx,cy,205,401)-0.5)*88
         + (vn(cx,cy,74,411)-0.5)*34
         + (vn(cx,cy,23,421)-0.5)*11;
  }
  /* The bay and the open corridor are the same ramp at two compressions. They
     used to meet on the line s = BAY1 (-200), where the depth jumped from the
     bay's compressed field straight to the corridor's full one: a step of up
     to 400 m of depth along a single straight line, which is the seam that
     crossed the deep water. The two now hand over across the whole north end,
     so the depth field is continuous, its derivative is continuous, and the
     contours bend through the junction instead of breaking at it. */
  var BAY_DSCALE=0.52, BAY_WSCALE=0.55;   /* sheltered depth, sheltered warp */
  var BAY_MIX1=0;      /* east of this the corridor's own ramp owns the sea */
  function bayShare(s){
    if(s<=BAY1) return 1;
    if(s>=BAY_MIX1) return 0;
    var u=(s-BAY1)/(BAY_MIX1-BAY1);
    return 1-u*u*(3-2*u);
  }
  function depthAt(s,d,cx,cy){
    /* the bay is sheltered: the same depth ramp, compressed against the shore,
       and a flatter warp, so the contours sit closer to the beach and the
       water reads shallow and enclosed instead of open ocean */
    var b=bayShare(s), w=depthWarp(cx,cy);
    if(b<=0) return d+w;                 /* corridor: bit for bit unchanged */
    return b*(d*BAY_DSCALE+w*BAY_WSCALE)+(1-b)*(d+w);
  }
  /* A ramp of four flat tones can only hand over in a step, and a step walked
     along a contour is a line. So the step itself is dithered: a fine, hashed
     nudge on the depth (about a tile wide) decides which side of the contour
     the point falls on, which turns the hand-over into a stipple band that
     follows the contour instead of a ruled edge. The nudge is hashed on the
     pixel grid, so no two neighbours share a column. In the bay the nudge is
     smaller: the contour band below repaints the hand-over at pixel scale, so
     the quilt only has to stay close to the contour it is covering. */
  function depthDither(cx,cy,s){
    /* hashed on a 6 px cell, so neighbouring fragments draw opposite sides of
       the contour and the hand-over becomes a stipple, not a staircase */
    var hx=Math.floor(cx/6), hy=Math.floor(cy/6);
    var b=bayShare(s), f=1-0.65*b;
    return (((hash(hx,hy,451)-0.5)*22+(hash(hx,hy,452)-0.5)*8))*f;
  }
  function waterStepAt(s,d,cx,cy){
    var du=depthAt(s,d,cx,cy)+depthDither(cx,cy,s), k=0;
    while(k<WATER_EDGES.length-1&&du>WATER_EDGES[k]) k++;
    return k;
  }
  function waterId(s,d,cx,cy,tx,ty){
    return WATER_STEPS[waterStepAt(s,d,cx,cy)];
  }
  /* The warped contour of the k-th step, solved for the depth at s. The warp
     is evaluated at the point it moves, so three fixed-point turns are plenty
     (it is smooth and small against the ramp). */
  function contourD(k,s){
    var dc=WATER_EDGES[k],it,p,w,b;
    b=bayShare(s);
    /* depthAt() is affine in d, so its k-th contour is solved in closed form:
       depth = b*(d*BAY_DSCALE + w*BAY_WSCALE) + (1-b)*(d + w) = WATER_EDGES[k]
       =>  d = (edge - w*(b*BAY_WSCALE + 1-b)) / (b*BAY_DSCALE + 1-b) */
    for(it=0;it<3;it++){
      p=at(s,dc);
      w=depthWarp(p[0],p[1]);
      dc=(WATER_EDGES[k]-w*(b*BAY_WSCALE+1-b))/(b*BAY_DSCALE+1-b);
    }
    return dc;
  }
  /* Where two ramp tones meet there is no drawn edge at all. The tile pass
     under this one can only hand over on a 16 or 32 px cell, which is a
     staircase; so the contour is stippled over: 1–3 px marks of both tones,
     laid in a band on either side of it, denser on the contour than beside
     it. The hand-over then dissolves into water instead of walking any line,
     and no mark is bigger than the eye's grain. */
  function paintRampStipple(){
    var k,m,j,s,dc,p,off,h,band,c;
    for(k=0;k<WATER_EDGES.length;k++){
      var deepC=WATER_TONE[WATER_STEPS[k]], shallowC=WATER_TONE[WATER_STEPS[k+1]];
      for(s=S0;s<S1;s+=2.8){
        if(s<BAY1) continue;                              /* the bay is calm */
        j=Math.round(s*5);
        dc=contourD(k,s);
        for(m=0;m<2;m++){
          h=hash(j,k,438+m);
          /* band half-width in metres: wide enough to bury a fragment edge
             (the quilt's pieces are 15–21 px) without turning the contour
             into a fog. Density falls off away from the contour, so the step
             still reads as depth and only its edge dissolves. */
          band=12;
          off=(hash(j,k,434+m)-0.5)*2*band;
          if(h*(1+1.4*Math.abs(off)/band)>1.0) continue;
          p=at(s+(hash(j,k,436+m)-0.5)*3.0,dc+off);
          if(p[0]<-8||p[0]>W+8||p[1]<-8||p[1]>H+8) continue;
          c=(hash(j,k,442+m)<0.5+off*0.06)?deepC:shallowC;
          rect(p[0],p[1],1+((hash(j,k,444+m)*3)|0),1+((hash(j,k,446+m)*2)|0),c);
        }
      }
    }
  }
  /* ---- the bay's hand-over: a dither band, never a kept edge ----
     The corridor's contour stipple is tuned against a sea that also carries
     breaking foam and swell light. The bay has neither, so the same treatment
     has to carry the whole hand-over by itself. Every station on a contour
     lays fine marks on both sides of it, and each mark's chance of taking the
     shallower tone climbs across the band from 0 to 1; the boundary between
     two ramp tones therefore dissolves into a ~20 px dither whose mean moves
     smoothly, instead of walking the quilt's 11 px slots as a staircase. No
     mark is larger than 3 px, so the contour cannot line up with any cell. */
  /* ---- the bay's hand-over: a dither band, never a kept edge ----
     The corridor's contour stipple is tuned against a sea that also carries
     breaking foam and swell light. The bay has neither, so the same treatment
     has to carry the whole hand-over by itself, and the quilt cannot help: it
     decides a fragment's tone at the fragment's centre, so its own tone edge
     sits a facet away from the contour and reads as a staircase. The band is
     therefore repainted: on a ~2 px lattice across the contour, every sample
     takes the deeper or the shallower tone with a probability that follows
     its own depth. The mean tone then moves smoothly across the band and the
     boundary between the two tones is pixel noise, not a cell edge. The band
     is wide enough to swallow the quilt's offset (a 15–21 px fragment plus
     the depth dither), so its own edges land on tone the quilt already has. */
  var BAY_BAND=28;      /* half-width of the band, in cross-shore metres */
  var BAY_FADE=260;     /* the band thins out east of the junction by here */
  function paintBayContour(){
    var k,m,j,s,dc,p,q,off,u,c,h,it,g0,b,sc,dq,edge,M=23,fade;
    for(k=0;k<WATER_EDGES.length;k++){
      edge=WATER_EDGES[k];
      var deepC=WATER_TONE[WATER_STEPS[k]], shallowC=WATER_TONE[WATER_STEPS[k+1]];
      /* the band runs across the junction itself, because the depth contours
         sweep through that zone as the two ramp compressions hand over: the
         seam the eye found was this hand-over, and its edge has to dissolve
         exactly like every other contour edge. East of the junction the band
         thins out at random, so the corridor's own stipple takes the contour
         back without a texture edge of its own. */
      for(s=BAYW-4;s<BAY_FADE;s+=1.3){
        j=Math.round(s*7);
        fade=1;
        if(s>BAY_MIX1){
          fade=(BAY_FADE-s)/(BAY_FADE-BAY_MIX1);
        }
        /* The contour is solved in the same frame the quilt uses. at() and
           inv() are only approximate inverses on the north-up boards (their
           inv() projects onto the nearest 4 m coast sample), so a band placed
           by at() alone would slide off the tone edge it has to dissolve;
           three turns of the fixed point put it back on the contour. */
        dc=contourD(k,s);
        for(it=0;it<3;it++){
          p=at(s,dc);
          g0=inv(p[0],p[1]);
          b=bayShare(g0.s);
          sc=b*BAY_DSCALE+1-b;
          dq=depthAt(g0.s,g0.d,p[0],p[1]);
          dc+=(edge-dq)/sc;
        }
        for(m=0;m<M;m++){
          /* stratified across the band and jittered on both axes, so the
             samples tile it without ever sharing a row or a column. The band
             reaches further into the deep side: the quilt decides a fragment's
             tone at the fragment's centre, which throws its own tone edge
             down-right, towards deeper water, by up to a facet. */
          off=(m+0.5)/M*2*BAY_BAND-BAY_BAND+(hash(j,k,458+m*3)-0.5)*3.0;
          if(fade<1&&hash(j,k,459+m*3)>fade) continue;
          q=at(s+(hash(j,k,461+m*3)-0.5)*2.9,dc+off);
          if(bayCull(q,8)) continue;
          /* the mark's own tone follows its own depth, measured through the
             same inv() the quilt used, so a mark can never contradict the
             quilt where the two frames disagree; a mark that lands outside
             the band is dropped, because there the quilt already agrees. */
          g0=inv(q[0],q[1]);
          if(g0.d>=0) continue;
          b=bayShare(g0.s);
          sc=b*BAY_DSCALE+1-b;
          dq=depthAt(g0.s,g0.d,q[0],q[1]);
          u=0.5+(dq-edge)/(2*sc*BAY_BAND)+(hash(j,k,460+m*3)-0.5)*0.22;
          if(u<-0.04||u>1.04) continue;
          h=hash(j,k,462+m*3);
          c=(h<u)?shallowC:deepC;
          rect(q[0],q[1],1+((hash(j,k,463+m*3)*2)|0),1+((hash(j,k,464+m*3)*2)|0),c);
        }
      }
    }
  }

  /* The sea is laid in 11 px slots. That is small enough that a tone hand-over
     can only be a 11 px step, and the fragment that lands in each slot is drawn
     from a hashed spot on both axes, so no two rows ever share a column edge
     and the step cannot line up into a seam. The pieces stay bigger than the
     slot, so the atlas ripple course is continuous and the quilt has no holes.
     A brief-every-130-px sampling column is exactly what this cannot do.

     "No holes" is a rule here, not a hope. A fragment used to be dropped
     anywhere inside its slot, so the largest drop plus the smallest fragment
     left a 1–3 px sliver between two neighbours; the base pass is one flat mid
     tone, a ramp step or two below the tone the quilt lays, so every sliver
     read as a dark speck floating in lighter water — the dirty marks in the
     open sea. A fragment now starts at most SEA_LEAD px seaward of its own
     slot's corner and is never narrower than the slot plus SEA_LEAD, so the
     union of the slots is the whole sea and the base can never show through
     in open water. */
  var SEA=11, SEA_LEAD=4;
  function paintSeaQuilt(){
    var gx0=Math.floor(X0P/SEA)-1, gx1=Math.ceil(X1P/SEA)+1, gy1=Math.ceil(H/SEA)+1;
    for(var sy=-1;sy<gy1;sy++){
      for(var sx=gx0;sx<gx1;sx++){
        var dx=sx*SEA-SEA_LEAD+Math.floor(hash(sx,sy,461)*SEA_LEAD);
        var dy=sy*SEA-SEA_LEAD+Math.floor(hash(sx,sy,462)*SEA_LEAD);
        var cx=dx+SEA/2, cy=dy+SEA/2;
        if(cy<0||cy>H) continue;
        var g=inv(cx,cy);
        if(g.d>=0) continue;
        var id=WATER_STEPS[waterStepAt(g.s,g.d,cx,cy)];
        frag(id,dx,dy,SEA+SEA_LEAD+Math.floor(hash(sx,sy,465)*6),
             SEA+SEA_LEAD+Math.floor(hash(sx,sy,468)*6),sy+470);
      }
    }
  }

  /* ---- surf: foam bands along the breaking zone. Each band is clipped to a
     wavy, lens-shaped crest (the wave shape a 32 px tile would snap away)
     while the foam inside it is tile sampled. The foam is chosen by a
     coherent field, so a band reads as a raft of whitewater with holes in it
     rather than a row of identical squares. ---- */
  var SETS=[[-368,14,330,0.4,20],[-238,13,258,1.9,24],[-150,11,208,3.2,26],[-64,9,172,4.8,22]];
  var REEFS=[[0.05,-150,150,26],[0.13,-300,240,34],[0.22,-124,120,20],
             [0.31,-430,300,44],[0.40,-210,190,26],[0.50,-330,230,32],
             [0.60,-160,150,22],[0.70,-400,280,40],[0.80,-250,200,28],
             [0.90,-350,240,34],[0.97,-140,120,18]];
  function wavef(d0,amp,wl,ph){
    return function(s){
      return d0+Math.sin(s/wl+ph)*amp+Math.sin(s/(wl*0.37)+ph*1.7)*amp*0.45;
    };
  }
  /* The foam field: smooth on ~86 px, with one coarse octave and a hashed
     quarter so the edge of a whitewater raft is ragged, never ruled. */
  function foamField(cx,cy,salt){
    var f=vn(cx,cy,86,salt)+(vn(cx,cy,29,salt+13)-0.5)*0.34;
    if(f<0.36) return null;
    if(f<0.50) return "surf.foamThin";
    if(f<0.64) return "surf.spray";
    if(f<0.80) return "surf.foamThick";
    return "surf.whitewater";
  }
  function paintSurf(){
    var b,i,n,s,t,sa,sb,tk,ln,lens,pts;
    for(b=0;b<SETS.length;b++){
      var fc=wavef(SETS[b][0],SETS[b][1],SETS[b][2],SETS[b][3]);
      var base=SETS[b][4];
      for(s=S0;s<S1;s+=30+hash(s|0,1,271)*54){
        if(s<BAY1) continue;                              /* the bay is calm */
        if(hash(s|0,2,272)<0.4) continue;                 /* hole in the set */
        ln=42+hash(s|0,3,273)*140;
        var sA=s,sB=s+ln;
        /* the signature break owns its own stretch of coast */
        if(sB>BIGSET.s-BIGSET.half-40&&sA<BIGSET.s+BIGSET.half+40) continue;
        n=Math.max(4,Math.ceil((sB-sA)/20));
        pts=[];
        for(i=0;i<=n;i++){ t=i/n; sa=sA+(sB-sA)*t; pts.push(at(sa,fc(sa))); }
        for(i=n;i>=0;i--){
          t=i/n; sb=sA+(sB-sA)*t;
          lens=Math.pow(Math.sin(t*Math.PI),0.7);
          tk=base*(0.4+0.95*lens)*(0.72+0.56*vn(sb,0,190,275));
          pts.push(at(sb,fc(sb)+tk));
        }
        paintFragBand(pts,(function(bi){ return function(tx,ty,cx,cy){
          return foamField(cx,cy,281+bi);
        }; })(b),281+b);
        /* spray streaming landward off the crest */
        pts=[];
        for(i=0;i<=n;i++){ t=i/n; sa=sA+(sB-sA)*t; pts.push(at(sa,fc(sa)+1)); }
        for(i=n;i>=0;i--){
          t=i/n; sb=sA+(sB-sA)*t;
          pts.push(at(sb,fc(sb)+5+17*Math.pow(Math.sin(t*Math.PI),0.6)));
        }
        paintFragBand(pts,function(tx,ty,cx,cy){
          if(vn(cx,cy,52,291)<0.42) return null;
          return hash(tx,ty,292)>0.55?"surf.spray":"surf.foamThin";
        },293);
      }
    }
    /* shorebreak: a whitewater mass right at the waterline, a lens at a time */
    for(s=S0;s<S1;s+=24+hash(s|0,4,292)*36){
      if(s<BAY1) continue;                                /* no shorebreak */
      if(hash(s|0,5,293)<0.15) continue;
      ln=32+hash(s|0,6,294)*62;
      n=Math.max(4,Math.ceil(ln/12));
      pts=[];
      for(i=0;i<=n;i++){ t=i/n; pts.push(at(s+ln*t,-3)); }
      for(i=n;i>=0;i--){
        t=i/n;
        pts.push(at(s+ln*t,-5-21*Math.pow(Math.sin(t*Math.PI),0.6)));
      }
      paintFragBand(pts,function(tx,ty,cx,cy){
        var f=vn(cx,cy,64,295)+(hash(tx,ty,296)-0.5)*0.3;
        if(f<0.30) return null;
        if(f<0.46) return "surf.foamThin";
        if(f<0.66) return "surf.foamThick";
        return "surf.whitewater";
      },297);
    }
    /* submerged reefs: a boil of foam on the patch, with no drawn border —
       the field and the radius falloff decide each cell, so the boil frays
       out into the surrounding water instead of ending on a line */
    for(b=0;b<REEFS.length;b++){
      var cs=B0+(B1-B0)*REEFS[b][0],rd=REEFS[b][3];
      fieldPatch(cs,REEFS[b][1],REEFS[b][2]*0.8,rd*0.9,"reef",91+b*13);
    }
    paintBigSet();
  }

  /* ---- the signature break. At Punta Zicatela the biggest set of the day
     stands up wider and breaks messier than anywhere else on the coast: six
     heavy crests over a whitewater mass, with spray thrown over the top.
     This is the landmark the eye remembers, and it happens once. ---- */
  var BIGSET={s:3235,half:172,d:-168};
  function paintBigSet(){
    var i,n,t,sa,sb,pts,b,bs=BIGSET.s,hw=BIGSET.half;
    /* the mass: a ragged patch of broken water where the set stands up */
    pts=[];
    for(i=0;i<20;i++){
      var a=i/20*Math.PI*2, rr=1+(hash(i,1,451)-0.5)*0.36;
      pts.push(at(bs+Math.cos(a)*hw*rr,BIGSET.d+Math.sin(a)*92*rr));
    }
    paintFragBand(pts,function(tx,ty,cx,cy){
      var f=vn(cx,cy,58,455)+(hash(tx,ty,456)-0.5)*0.24;
      if(f<0.30) return null;
      if(f<0.50) return "surf.foamThick";
      if(f<0.70) return "surf.whitewater";
      if(f<0.87) return "surf.crest";
      return "surf.spray";
    },457);
    /* six stacked crests, each a lens thicker than any normal set */
    for(b=0;b<6;b++){
      var fc=wavef(BIGSET.d-150+b*36,20+b*3,190-b*14,1.3+b*0.9);
      n=30;
      pts=[];
      for(i=0;i<=n;i++){ t=i/n; sa=bs-hw+(2*hw)*t; pts.push(at(sa,fc(sa))); }
      for(i=n;i>=0;i--){
        t=i/n; sb=bs-hw+(2*hw)*t;
        pts.push(at(sb,fc(sb)+(34+b*4)*(0.28+0.94*Math.pow(Math.sin(t*Math.PI),0.55))));
      }
      paintFragBand(pts,(function(bi){ return function(tx,ty,cx,cy){
        var f=vn(cx,cy,48,461+bi)+(hash(tx,ty,471+bi)-0.5)*0.32;
        if(f<0.22) return null;
        if(f<0.40) return "surf.spray";
        if(f<0.62) return "surf.foamThick";
        if(f<0.84) return "surf.whitewater";
        return "surf.crest";
      }; })(b),461+b);
    }
    /* Spray thrown over the top. It is drawn as short hashed marks, not as a
       ruled streak: a streak that varies only in d is a vertical line on every
       board whose axis runs along the shore, which is the seam again. */
    for(i=0;i<64;i++){
      var ss=bs-hw*0.92+hash(i,2,481)*hw*1.84;
      var dd=BIGSET.d-150+hash(i,3,482)*214;
      var len=2+hash(i,4,483)*5;
      var p0=at(ss,dd);
      if(p0[0]<-8||p0[0]>W+8||p0[1]<-8||p0[1]>H+8) continue;
      rect(p0[0]+(hash(i,5,484)-0.5)*4,p0[1]+(hash(i,7,486)-0.5)*3,
           1+((hash(i,8,487)*3)|0),len,A(P.white,0.28+hash(i,6,485)*0.40));
    }
  }

  /* ---- dry beach, dune, town, fields, inland plain ---- */
  var TA=136,TB=418;                       /* town band, metres across shore */
  var TOWN0=140,TOWN1=426,FIELD1=642;
  function roadD(base,s){ return base+Math.sin(s/263+base)*7+Math.sin(s/97+base*0.5)*3; }

  /* Variant choice by a coherent field: `f` is smooth in 0..1 and carries the
     patch, `edges` are where one family hands over to the next, and `fringe`
     is the hashed jitter allowed *only* within it, so the border of a patch
     is ragged while its inside is settled. This is what stops sand, water and
     the town fabric from reading as a 32 px checkerboard. */
  function bandPick(f,edges,h,fringe){
    var v=f+(h-0.5)*fringe,i;
    for(i=0;i<edges.length;i++) if(v<edges[i]) return i;
    return edges.length;
  }
  var SAND_IDS=["sand.dry","sand.dryRipple","sand.drySpeck"];
  var TOWN_IDS=["ground.earth","ground.plot","ground.grassA","ground.grassB"];
  var FIELD_IDS=["ground.plot","ground.earth","ground.grassB","ground.grassA"];
  function sandDry(s,d,cx,cy,h){
    /* the coherent patch field, then the ripple course folded in: the atlas
       ripple tile is chosen along the dune crests, so the ripples run with
       the beach relief instead of sitting in square patches */
    var f=vn(cx,cy,118,97)+(vn(cx,cy,43,103)-0.5)*0.22;
    var cp=crestPhase(s,d);
    f+=cp<7?(0.30*(1-cp/7)):0;
    return SAND_IDS[bandPick(f,[0.42,0.76],h,0.34)];
  }
  function landId(s,d,cx,cy,tx,ty){
    /* the across-shore coordinate is jittered twice: once smooth (the beach
       itself is not straight) and once per slot (so the wet/dry and sand/dune
       hand-overs fray at fragment scale instead of following a band edge) */
    var dd=d+(vn(cx,cy,96,91)-0.5)*16+(hash(tx,ty,92)-0.5)*9;
    var h=hash(tx,ty,98);
    if(dd<TOWN0){
      if(dd<16){
        /* the intertidal: wet sand and the dark shade of it, with dry grains
           already creeping in at the top so the swash has no ruled edge */
        if(hash(tx,ty,93)<(dd-6)*0.02) return "sand.drySpeck";
        return bandPick(vn(cx,cy,64,93),[0.5],h,0.55)?"sand.wetDark":"sand.wet";
      }
      if(dd<34){
        var wt=(dd-16)/18;
        if(hash(tx,ty,95)<0.2+wt*0.55) return sandDry(s,dd,cx,cy,h);
        return bandPick(vn(cx,cy,58,95),[0.5],h,0.5)?"sand.wet":"sand.drySpeck";
      }
      if(dd<92) return sandDry(s,dd,cx,cy,h);
      /* dune: dry sand frays into dune grass and earth, never a ruler edge */
      var t=(dd-92)/48;
      if(t>1) t=1;
      var dune=bandPick(vn(cx,cy,54,99),[t*0.55,t*0.8,t*0.95],h,0.26);
      if(dune===0) return "ground.grassC";
      if(dune===1) return "ground.grassA";
      if(dune===2) return "ground.earth";
      return sandDry(s,dd,cx,cy,h);
    }
    if(dd<TOWN1){
      var tf=vn(cx,cy,104,113)+(vn(cx,cy,46,114)-0.5)*0.34;
      return TOWN_IDS[bandPick(tf,[0.34,0.60,0.82],hash(tx,ty,115),0.24)];
    }
    if(dd<FIELD1){
      var ff=vn(cx,cy,132,117)+(vn(cx,cy,52,118)-0.5)*0.3;
      return FIELD_IDS[bandPick(ff,[0.34,0.62,0.86],hash(tx,ty,119),0.22)];
    }
    /* inland plain: milpa plots far up the slope, then pasture and forest
       cover shaded along the ridge axes so the plain reads as relief */
    if(d>760){
      var mf=vn(cx,cy,150,125)+(vn(cx,cy,64,126)-0.5)*0.4;
      if(mf>0.62) return bandPick(vn(cx,cy,70,127),[0.5],hash(tx,ty,128),0.3)?"ground.plot":"ground.earth";
    }
    var ridge=0.5+0.25*Math.sin(s/150+d/420)+0.25*Math.sin(s/61-d/240);
    var sh=ridge*0.55+vn(cx,cy,220,121)*0.45;
    return bandPick(sh,[0.38,0.62],hash(tx,ty,122),0.1)?
      (sh>0.62?"ground.grassC":"ground.grassB"):"ground.grassA";
  }

  /* The base pass paints the whole canvas in 32 px tiles, so its sea tone can
     only change on a 32 px cell — the staircase this painter exists to avoid.
     The sea therefore takes one flat mid tone here and nothing else: it is
     only the ground the fragment quilt stands on, and the quilt, not the
     tile grid, is what draws the ramp. */
  function baseId(tx,ty,cx,cy){
    var g=inv(cx,cy);
    if(g.d<0) return "water.mid";
    return landId(g.s,g.d,cx,cy,tx,ty);
  }
  tileBox(X0P,0,X1P,H,baseId,BASE_SLIDE);
  paintSeaQuilt();
  paintRampStipple();
  paintBayContour();
  paintShimmer();
  paintLandQuilt();
  paintInlandFields();
  paintDuneRelief();
  paintSandTone();
  paintBeachDetail();

  /* ---- submerged rocks ----
     A boulder under a metre of water is not ground: the sea in front of it
     hides its edges and takes its light, so it reads as a darker lens *in* the
     water — soft at the rim, and gone before it ends. Painted from the rock
     family it became a slab instead: an opaque earth tile dropped in the sea
     arrives with the cut edge of a 9–15 px patch and floats. A submerged rock
     is therefore painted as a darkening of the sea itself: the deep ramp tone
     at low alpha, densest on the crown and thinning to nothing at the rim, one
     dithered pixel at a time, so the water's own ripple course runs through it
     and no mark of it is an edge. Kept few — the eye only has to find a couple,
     and every extra one is a speck. They sit on the shallow shelf where this
     coast really has rock: seaward of Piedra de la Iguana, on the mark the old
     hand-placed boulder was put on, and off the Punta. The surf is painted over
     them afterwards, so whitewater breaks across a rock instead of around it. */
  var SUBROCK=[
    {s:1042, d:-30, rx:16, ry:9, a:0.40},   /* off Piedra de la Iguana */
    {s:1128, d:-40, rx:8,  ry:5, a:0.30},
    {s:1738, d:-36, rx:13, ry:7, a:0.36},   /* the boulder the slab was meant to be */
    {s:3298, d:-32, rx:15, ry:8, a:0.40},   /* the Punta shelf */
    {s:3342, d:-58, rx:10, ry:5, a:0.30}
  ];
  /* One pixel at a time, dithered: a pixel takes the darkening with a chance
     that falls with its distance to the crown, so the core is solid shade and
     the rim dissolves into the water's own grain instead of drawing a shape.
     No edge of this can be a line, and the ripple course of the sea still runs
     through the rock because every mark is translucent. */
  function submergedRock(cs,cd,rx,ry,saltA,strength){
    var p=at(cs,cd), cx=Math.round(p[0]), cy=Math.round(p[1]);
    for(var y=cy-ry-3;y<=cy+ry+3;y++){
      for(var x=cx-rx-3;x<=cx+rx+3;x++){
        var u=(x-cx)/rx, v=(y-cy)/ry, q=1-(u*u+v*v);
        if(q<=0) continue;
        if(x<X0P||y<0||x>=X1P||y>=H) continue;
        /* the outline is lumpy before it is dithered: the smooth field shifts
           the crown's edge a few px in and out, the way a boulder's does, and
           only then does the hash dissolve it into the water's grain */
        q+=(vn(x,y,9,saltA+1)-0.5)*0.50;
        if(q<=0) continue;
        if(hash(x,y,saltA)>q*1.25) continue;
        if(inv(x,y).d>=0) continue;         /* never on the sand */
        rect(x,y,1,1,A(P.deep,strength*(0.50+q*0.75)));
      }
    }
  }
  function paintSubmergedRocks(){
    for(var i=0;i<SUBROCK.length;i++){
      var R=SUBROCK[i];
      submergedRock(R.s,R.d,R.rx,R.ry,6001+i*7,R.a);
    }
  }
  paintSubmergedRocks();

  paintSurf();

  /* ---- hand-placed features: where one family still repeats in a way the
     eye can find, a single foam patch, shoal tone or ripple break is dropped
     in by hand at a position picked by looking at the result, not by a rule.
     They are field patches without an outline: a clipped polygon always ends
     in a 32 px staircase, which is exactly the module we are killing. A rock
     in the water is not one of these: it is not ground, and paintSubmergedRocks()
     owns it. A foam entry is stippled in the palette, not blitted as tile
     fragments (see fieldPatch), so it frays like the surf does. ---- */
  var FEATURES=[
    {s:318,  d:-104, id:"surf.foamThick", w:58, h:30, a:1},
    {s:806,  d:-232, id:"water.shoal",    w:46, h:34, a:2},
    {s:1066, d:-52,  id:"surf.whitewater",w:64, h:22, a:3},
    {s:1482, d:-300, id:"water.mid2",     w:40, h:26, a:4},
    {s:2044, d:-196, id:"surf.foamThin",  w:52, h:24, a:6},
    {s:2312, d:-88,  id:"surf.foamThick", w:44, h:26, a:7},
    {s:2586, d:-262, id:"water.shoal",    w:54, h:30, a:8},
    {s:2844, d:-44,  id:"surf.whitewater",w:58, h:20, a:9},
    {s:3006, d:-148, id:"water.mid2",     w:36, h:22, a:10},
    {s:3382, d:-96,  id:"surf.crest",     w:48, h:24, a:11},
    {s:1180, d:44,   id:"sand.wet",       w:34, h:20, a:12},
    {s:2160, d:-6,   id:"sand.tideline",  w:44, h:18, a:13}
  ];
  /* A patch with no drawn border: the field and the distance falloff decide
     slot by slot, and each slot holds one sub-tile fragment, so the shape
     frays out in 11–16 px granules instead of ending on a staircase. */
  /* The land families. A fragment of one of these is opaque ground — sand,
     earth, tillage, grass, road, wall, rock — and a fragment of ground in the
     sea is a slab of land afloat, whatever shape the falloff gives it. */
  var LAND_FAM=["sand.","ground.","path.","rock."];
  function isLandFam(id){
    for(var i=0;i<LAND_FAM.length;i++) if(id.lastIndexOf(LAND_FAM[i],0)===0) return true;
    return false;
  }
  /* The deepest the swash reaches, in metres. Below this the painter is in
     open sea, where ground does not exist: a patch authored there is clipped
     at this line instead of being laid down as a plate of land. A rock in the
     water is a submerged rock and paintSubmergedRocks() draws it. */
  var SWASH_D=-16;
  function fieldPatch(cs,cd,halfS,halfD,id,saltA){
    var p0=at(cs-halfS,cd-halfD),p1=at(cs+halfS,cd+halfD);
    var x0=Math.min(p0[0],p1[0])-FRAG,y0=Math.min(p0[1],p1[1])-FRAG;
    var x1=Math.max(p0[0],p1[0])+FRAG,y1=Math.max(p0[1],p1[1])+FRAG;
    var reef=(id==="reef");
    /* 8 px slots, hashed on both axes: the patch frays out in granules and
       nothing in it can terminate on a sampling column */
    var SP=8;
    var gx0=Math.floor((x0-SP)/SP),gx1=Math.ceil((x1+SP)/SP);
    var gy0=Math.floor((y0-SP)/SP),gy1=Math.ceil((y1+SP)/SP);
    var m;
    for(var sy=gy0;sy<gy1;sy++){
      for(var sx=gx0;sx<gx1;sx++){
        var dx=sx*SP+Math.floor(hash(sx,sy,saltA+5)*SP);
        var dy=sy*SP+Math.floor(hash(sx,sy,saltA+6)*SP);
        var cx=dx+SP/2,cy=dy+SP/2;
        if(dx+SP<X0P||dy+SP<0||dx>=X1P||dy>=H) continue;
        var g=inv(cx,cy);
        var u=(g.s-cs)/halfS, v=(g.d-cd)/halfD, q=1-(u*u+v*v);
        if(q<=0) continue;
        /* No ground below the swash: see SWASH_D. The rule lives here, at the
           one place a patch becomes pixels, so no hand-placed entry and no
           caller can put a land-family tile back into the water. */
        if(g.d<SWASH_D&&isLandFam(id)) continue;
        var f=vn(cx,cy,46,saltA)+(hash(sx,sy,saltA+7)-0.5)*0.34;
        var tid;
        if(reef){
          /* a reef boil is foam, so it is drawn in the palette marks too —
             never as a fragment of a foam tile, which would be a bright square
             of its own turquoise background sitting on darker water */
          if(f*0.55+q*0.45<0.6) continue;
          if(hash(sx,sy,saltA+3)<0.16) continue;
          m=FOAM_MARK[f<0.42?"surf.foamThin":(f<0.66?"surf.spray":"surf.foamThick")];
          rect(dx-1+Math.floor(hash(sx,sy,saltA+9)*3),
               dy-1+Math.floor(hash(sx,sy,saltA+11)*3),
               m[1]+((hash(sx,sy,saltA+13)*m[2])|0),1+((hash(sx,sy,saltA+15)*2)|0),m[0]);
          continue;
        }
        if(f*0.8+q*0.5<=0.86) continue;
        /* A foam tile is not a fragment either. The gate above can leave a
           single slot standing on its own, and one fragment of a foam tile is
           a bright turquoise square of the tile's own background sitting by
           itself on darker water — a stray block in the open sea. Foam is
           drawn in the board's palette marks, exactly as the surf bands and the
           reef boils are, so the worst a lone slot can leave is a few grains of
           whitewater. */
        if(FOAM_MARK[id]){
          if(hash(sx,sy,saltA+3)<0.10) continue;
          m=FOAM_MARK[f<0.42?"surf.foamThin":(f<0.60?"surf.spray":
                     (f<0.78?"surf.foamThick":"surf.whitewater"))];
          rect(dx-1+Math.floor(hash(sx,sy,saltA+9)*3),
               dy-1+Math.floor(hash(sx,sy,saltA+11)*3),
               m[1]+((hash(sx,sy,saltA+13)*m[2])|0),1+((hash(sx,sy,saltA+15)*2)|0),m[0]);
          continue;
        }
        /* a hand-placed water patch is a ramp tone, so it is stippled in that
           tone rather than built from atlas fragments: a fragment of a
           brighter ramp tile would be a flat bright square on the sea */
        if(WATER_TONE[id]){
          rect(dx-1+Math.floor(hash(sx,sy,saltA+9)*3),
               dy-1+Math.floor(hash(sx,sy,saltA+11)*3),
               1+((hash(sx,sy,saltA+13)*3)|0),1+((hash(sx,sy,saltA+15)*2)|0),
               WATER_TONE[id]);
          continue;
        }
        frag(id,dx-2+Math.floor(hash(sx,sy,saltA+9)*4),
             dy-2+Math.floor(hash(sx,sy,saltA+11)*4),
             9+Math.floor(hash(sx,sy,saltA+13)*6),
             9+Math.floor(hash(sx,sy,saltA+15)*6),sy+saltA);
      }
    }
  }
  function paintFeatures(){
    for(var i=0;i<FEATURES.length;i++){
      var F=FEATURES[i];
      fieldPatch(F.s,F.d,F.w*0.5,F.h*0.5,F.id,F.a*17);
    }
  }
  paintFeatures();

  /* ============================================================
     2b · the Bay of Puerto Escondido
     The world west of the north end is not more Zicatela: it is the town's
     sheltered bay. Same atlas, same palette, but the water is calm, the two
     town beaches carry the centro behind them, the Angelito / Manzanillo
     headland is rock and scrub, and the Carrizalillo / Poetas coves are small
     water pockets in the cliff, reached by a stair path.
     ============================================================ */

  /* The coves are authored in painter pixels, anchored to the real place: the
     bay coast turns nearly across the corridor axis here, so an (s,d) ellipse
     would shear into a channel. A pixel pocket keeps its shape in every frame,
     and it is still anchored to the projected coordinate, not to an art offset. */
  function pxEllipse(cx,cy,rx,ry,n,rough,salt){
    var pts=[],k;
    for(k=0;k<n;k++){
      var a=k/n*Math.PI*2;
      var rr=1+(hash(k,Math.round(cx),salt||915)-0.5)*(rough===undefined?0.08:rough);
      pts.push([cx+Math.cos(a)*rx*rr,cy+Math.sin(a)*ry*rr]);
    }
    return pts;
  }
  function pxCurve(a,m,b,n){
    var out=[],k;
    for(k=0;k<=n;k++){
      var t=k/n,u=1-t;
      out.push([u*u*a[0]+2*u*t*m[0]+t*t*b[0],
                u*u*a[1]+2*u*t*m[1]+t*t*b[1]]);
    }
    return out;
  }
  /* a short stair down a cliff: a rock cut, then pale treads and their shadow,
     with a handrail line on the seaward side */
  function paintStairPx(top,mid,bot){
    var pts=pxCurve(top,mid,bot,14),i;
    lineBand(pts,4*PX,function(){ return "rock.faceDark"; });
    lineBand(pts,2.4*PX,function(tx,ty){
      return hash(tx,ty,941)>0.35?"path.roadEdge":"rock.face";
    });
    var n=Math.max(8,Math.round(Math.abs(bot[1]-top[1])/2.2));
    for(i=0;i<=n;i++){
      var t=i/n,u=1-t;
      var x=u*u*top[0]+2*u*t*mid[0]+t*t*bot[0];
      var y=u*u*top[1]+2*u*t*mid[1]+t*t*bot[1];
      if(bayCull([x,y],8)) continue;
      var w=6+((hash(i,1,942)*3)|0);
      rect(x-w/2,y,w,1,P.wall);
      rect(x-w/2,y+1,w,1,A(P.rockD,0.70));
      if(i%4===0) rect(x-w/2,y,1,1,A(P.wallS,0.9));
    }
    for(i=1;i<pts.length;i++){
      var a=pts[i-1],b=pts[i];
      var dx=b[0]-a[0],dy=b[1]-a[1],L=Math.hypot(dx,dy)||1;
      rect(a[0]-dy/L*3.2,a[1]+dx/L*3.2,1,1,A(P.rockL,0.9));
    }
  }
  /* A cove as a notch in the cliff: a U of rock, a wedge of calm water open to
     the bay on the south, and a thin sand crescent at the head (where the real
     place is). `w` is the half-width of the notch at the head, in px. */
  function paintCoveNotch(cx,cy,w,opt,seed){
    opt=opt||{};
    var W=w+18, mouth=cy+86, head=cy+8;
    function wedge(extra,up,salt){
      function j(k){ return (hash(k,salt,seed+21)-0.5)*(extra?7:4); }
      return [[cx-W-extra+j(1),mouth],[cx-(W+extra)*0.62+j(2),cy+40+j(3)],
              [cx-w-extra+j(4),head-up],[cx+w+extra+j(5),head-up],
              [cx+(W+extra)*0.62+j(6),cy+40+j(7)],[cx+W+extra+j(8),mouth],
              [cx+W+extra,mouth+8],[cx-W-extra,mouth+8]];
    }
    var inner=wedge(0,0,1), outer=wedge(20,32,2);
    /* an irregular apron of fallen rock around the notch, so the cliff does not
       end on the polygon line */
    paintBand(pxEllipse(cx,cy+16,w+52,54,22,0.22,seed+20),function(tx,ty,c2,y2){
      var h=hash(tx,ty,seed+22);
      if(y2>mouth+8) return null;
      if(y2<cy-8&&h>0.40) return h>0.7?"ground.grassA":"ground.earth";
      return h>0.55?"rock.faceDark":"rock.boulder";
    },null,false,BAND_SLIDE);
    /* the cliff: rock on the flanks and the head, never across the mouth */
    paintBand(outer,function(tx,ty,c2,y2){
      if(y2>mouth-2) return null;
      var h=hash(tx,ty,seed+1);
      if(y2<cy+2&&h>0.34) return h>0.60?"ground.grassB":"ground.grassA";
      return h>0.55?"rock.faceDark":"rock.face";
    },inner,true,BAND_SLIDE);
    /* lit rim, so the flanks read as vertical cliff and not as ground */
    paintBand(outer,function(tx,ty){ return "rock.edge"; },inner,true,BAND_SLIDE);
    /* the water: calm and shallow, open to the bay at the mouth */
    paintBand(inner,function(tx,ty){
      var h=hash(tx,ty,seed+2);
      return h>0.55?"water.shallow":"water.shoal";
    },null,false,BAND_SLIDE);
    /* the tiny beach at the head */
    paintBand(pxEllipse(cx,cy+4,w+5,9,20,0.10,seed+3),function(tx,ty){
      var h=hash(tx,ty,seed+4);
      return h>0.55?"sand.wet":"sand.dry";
    },null,false,BAND_SLIDE);
    paintBand(pxEllipse(cx,cy, w,5,18,0.10,seed+5),function(tx,ty){
      return hash(tx,ty,seed+6)>0.4?"sand.drySpeck":"sand.dry";
    },null,false,BAND_SLIDE);
    /* glints in the notch */
    var i,p;
    for(i=0;i<24;i++){
      var t=hash(i,5,seed+7), u=hash(i,6,seed+8)*2-1;
      p=[cx+u*(w+10)*(0.35+t*0.6),cy+14+t*70];
      if(p[1]>mouth-4||bayCull(p,4)) continue;
      rect(p[0],p[1],1+((hash(i,7,seed+9)*3)|0),1,
           hash(i,8,seed+10)<0.5?A(P.foam,0.40):A(P.white,0.28));
    }
    if(opt.stair) paintStairPx(opt.stair[0],opt.stair[1],opt.stair[2]);
  }

  function paintBayHeadlands(){
    var man=BAY.manzanillo, ang=BAY.angelito;
    /* the rocky point that holds both coves: gravel and boulders at the water,
       scrub on the cliff top. Painted before the pockets, which carve into it. */
    function rockGround(tx,ty,cx,cy){
      var dd=inv(cx,cy).d, h=hash(tx,ty,951);
      if(dd>72&&h>0.32) return h>0.60?"ground.grassB":"ground.grassA";
      if(h>0.55) return "rock.faceDark";
      return h>0.24?"rock.face":"rock.boulder";
    }
    paintBand(blobPts(man-10,30,124,96,953,0.40),rockGround);
    paintBand(blobPts(BAY.carrizalillo-24,34,104,92,955,0.40),rockGround);
    /* the bay closes against the western edge in low cliff, not in more sand */
    paintBand(blobPts(man-210,26,170,96,957,0.42),rockGround);
    /* the Angelito / Manzanillo headland: a real rock mass, cliffs to the sea
       and a vegetated cap inland */
    paintHeadland(headlandGeom(man,72,96,54,3));
    paintHeadland(headlandGeom(ang+20,30,56,26,4));
    /* Puerto Piedra: the low rocks where the bay closes back into Zicatela */
    fieldPatch(BAY.piedra,12,22,13,"rock.boulder",907);
    fieldPatch(BAY.piedra,26,17,9,"rock.face",911);
    fieldPatch(BAY.piedra+20,-6,12,7,"water.shoal",913);
  }

  function paintCove(){
    /* Carrizalillo: the main cove and its stair. Both are anchored to the
       projected place, then drawn in pixels so the notch keeps its shape where
       the bay coast turns sharply across the corridor axis. */
    var cp=at(BAY.carrizalillo,54);            /* just above the anchor */
    paintCoveNotch(cp[0],cp[1],26,{
      stair:[[cp[0]-24,cp[1]-54],[cp[0]-34,cp[1]-24],[cp[0]-12,cp[1]+4]]
    },921);
    /* the mirador the stair starts from */
    paintBand(blobPts(BAY.carrizalillo,120,13,7,923,0.35),function(tx,ty){
      return hash(tx,ty,924)>0.4?"path.roadEdge":"path.road";
    },null,false,BAND_SLIDE);
    /* Poetas: the little bay next door, same cliff, a smaller notch */
    var pp=at(BAY.poetas,54);
    paintCoveNotch(pp[0]-4,pp[1]+4,19,null,931);
  }

  function paintBayWater(){
    var s,j,d,p,x,m,h,sw,sh,it,swp;
    /* 1 · the swash: a calm, broken waterline, never a foam set. The base pass
       can only hand a cell over on a 32 px boundary, and the bay has no
       shorebreak to bury that edge, so the waterline itself is laid as a
       stipple band across d = 0: dense enough to break the cell edge, quiet
       enough to stay a sheltered shore. It runs up to the corridor's own
       intertidal pass, so the two shorelines join without a step either. */
    for(s=BAYW;s<B0-40;s+=0.6){
      j=Math.round(s*8);
      sw=-1.0+(vn1(s,73,151)-0.5)*2.2;
      /* the swash is placed in the frame the base pass classifies by: at() and
         inv() are only approximate inverses on the north-up boards, so two
         turns put the band back on inv()'s own d = 0 */
      swp=sw;
      for(it=0;it<2;it++){
        p=at(s,swp);
        swp+=(sw-inv(p[0],p[1]).d);
      }
      for(m=0;m<12;m++){
        h=hash(j,m,811);
        /* the base pass decides water or sand at a 32 px cell centre, so the
           waterline it leaves wanders about ±16 px either side of d = 0. The
           core marks are stratified across that whole band and repaint it; the
           rest spill out over ±21 m, so the line has a soft hem, not a rule. */
        d=swp+(m<7?((m+0.5)/7-0.5)*38:(hash(j,m,812)-0.5)*42);
        sh=d<swp-1.0;                      /* seaward of the swash itself */
        if(h>(m<7?0.82:0.45)) continue;
        p=at(s+(hash(j,m,813)-0.5)*1.2,d);
        if(bayCull(p,6)) continue;
        x=hash(j,m,814);
        if(sh){
          rect(p[0],p[1],1+((hash(j,m,815)*3)|0),1,
               x<0.42?A(P.foam,0.42):(x<0.58?A(P.white,0.44):P.sandWet));
        } else {
          rect(p[0],p[1],1+((hash(j,m,815)*3)|0),1,
               x<0.56?A(P.sandWet,0.62):A(P.sandDk,0.42));
        }
      }
    }
    /* 2 · sheltered ripple glints gathered in slicks */
    for(s=BAYW;s<BAY1;s+=2.7){
      j=Math.round(s*3);
      if(hash(j,5,821)>0.40) continue;
      d=-(8+hash(j,6,822)*170);
      p=at(s+(hash(j,7,823)-0.5)*4,d);
      if(bayCull(p,8)) continue;
      if(vn(p[0],p[1],120,825)<0.46) continue;
      frag("surf.trail",Math.round(p[0]),Math.round(p[1]),
           5+Math.floor(hash(j,8,826)*7),1+Math.floor(hash(j,9,827)*2),j+828);
    }
    /* 3 · shallow sandbars off the town beaches and the coves */
    fieldPatch(BAY.marinero,-44,66,26,"water.shoal",831);
    fieldPatch(BAY.principal+14,-62,72,30,"water.shoal",837);
    fieldPatch(BAY.carrizalillo-32,-34,42,22,"water.shoal",841);
    fieldPatch(BAY.poetas-14,-30,34,18,"water.shoal",843);
    paintBayCalm();
  }

  /* ---- calm water: texture without surf ----
     A sheltered bay is not an empty field. It carries short wind ripples that
     gather in slicks, a few glints where the light catches a fold, and the odd
     soft shadow of a rock lying under the surface. Everything is hashed on the
     canvas, so none of it can settle onto the tile grid or line up on a cell,
     and everything is weaker and sparser than the corridor's swell light: the
     bay whispers, the open Pacific does not. */
  function paintBayCalm(){
    var gx,gy,dx,dy,cx,cy,g,f,len,a,x,y,q,qx,qy,fall,r,R,c0,rx,ry;
    /* The bay is a fraction of the world, and on the north-up boards inv()
       costs a walk of the coast for every sample, so the passes below walk the
       bay's own bounding box instead of the canvas. */
    var v0=at(BAYW,0),v1=at(BAY1,0),v2=at(BAYW,-1600),v3=at(BAY1,-1600);
    var bx0=Math.max(X0P,Math.min(v0[0],v1[0],v2[0],v3[0])-40);
    var bx1=Math.min(X1P,Math.max(v0[0],v1[0],v2[0],v3[0])+40);
    var by0=Math.max(0,Math.min(v0[1],v1[1],v2[1],v3[1])-40);
    var by1=Math.min(H,Math.max(v0[1],v1[1],v2[1],v3[1])+40);
    var SP=9, gx0=Math.floor(bx0/SP)-1, gx1=Math.ceil(bx1/SP)+1;
    var gy0=Math.floor(by0/SP)-1, gy1=Math.ceil(by1/SP)+1;
    /* 1 · wind ripples: short dashes gathered in slicks, so the calm water is
       not one flat value between its depth contours */
    for(gy=gy0;gy<gy1;gy++){
      for(gx=gx0;gx<gx1;gx++){
        dx=gx*SP+Math.floor(hash(gx,gy,871)*SP);
        dy=gy*SP+Math.floor(hash(gx,gy,872)*SP);
        cx=dx+SP/2; cy=dy+SP/2;
        g=inv(cx,cy);
        if(g.d>=0||g.s>=BAY1-10) continue;
        f=vn(cx,cy,150,873)+(vn(cx,cy,43,874)-0.5)*0.34;
        if(hash(gx,gy,875)>0.07+0.23*f) continue;
        len=2+((hash(gx,gy,876)*4)|0);
        a=0.12+hash(gx,gy,877)*0.10;
        rect(dx,dy,len,1,A(P.ocHi,a));
        if(hash(gx,gy,878)>0.50) rect(dx,dy+1,len,1,A(P.deep,0.07));
      }
    }
    /* 2 · glints: rarer than the ripples, and never in a line */
    var SG=21, sgx0=Math.floor(bx0/SG)-1, sgx1=Math.ceil(bx1/SG)+1;
    var sgy0=Math.floor(by0/SG)-1, sgy1=Math.ceil(by1/SG)+1;
    for(gy=sgy0;gy<sgy1;gy++){
      for(gx=sgx0;gx<sgx1;gx++){
        dx=gx*SG+Math.floor(hash(gx,gy,881)*SG);
        dy=gy*SG+Math.floor(hash(gx,gy,882)*SG);
        g=inv(dx+SG/2,dy+SG/2);
        if(g.d>=0||g.s>=BAY1-10) continue;
        if(hash(gx,gy,883)>0.10) continue;
        rect(dx,dy,1+((hash(gx,gy,884)*2)|0),1,
             hash(gx,gy,885)<0.6?A(P.foam,0.34):A(P.white,0.26));
      }
    }
    /* 3 · rocks under the surface: a soft dark body with its lit top edge, in
       marks of one or two pixels, so the rock frays out into the water
       instead of ending on an outline */
    var rocks=[[BAY.marinero-46,-168,24],[BAY.principal+120,-232,30],
               [BAY.angelito-170,-250,26],[BAY.carrizalillo+92,-300,32]];
    for(r=0;r<rocks.length;r++){
      R=rocks[r]; c0=at(R[0],R[1]);
      rx=R[2]*PM, ry=R[2]*PM*0.62;
      for(y=Math.floor(c0[1]-ry);y<=c0[1]+ry;y+=3){
        for(x=Math.floor(c0[0]-rx);x<=c0[0]+rx;x+=3){
          if(x<X0P||x>=X1P||y<0||y>=H) continue;
          qx=(x-c0[0])/rx; qy=(y-c0[1])/ry;
          q=qx*qx+qy*qy;
          if(q>1) continue;
          fall=1-q;
          if(hash(x,y,891)<0.20+0.62*fall){
            g=inv(x,y);
            if(g.d>=0) continue;
            rect(x,y,1+((hash(x,y,892)*2)|0),1,A(P.deep,0.13+0.22*fall));
          } else if(q>0.42&&qx+qy<-0.12&&hash(x,y,893)>0.5){
            rect(x,y,1+((hash(x,y,894)*2)|0),1,A(P.shal,0.22));
          }
        }
      }
    }
  }

  function paintBayBeach(){
    var s,j,d,p,h;
    for(s=BAYW;s<BAY1;s+=2.0){
      j=Math.round(s*3);
      /* tone: damp at the swash, dry up the beach, at lower density than the
         open beach because the bay sand is narrower and busier */
      if(hash(j,11,851)<0.62){
        d=2+hash(j,12,852)*72;
        p=at(s+(hash(j,13,853)-0.5)*3,d);
        if(!bayCull(p,4)) rect(p[0],p[1],1+((hash(j,14,854)*3)|0),1,
          d<28?A(P.sandWet,0.32):(d<68?A(P.sandW,0.24):A(P.white,0.20)));
      }
      /* wrack and the marks of a town beach */
      if(hash(j,15,855)<0.15){
        d=4+hash(j,16,856)*9;
        p=at(s,d);
        if(!bayCull(p,4)) rect(p[0],p[1],1+((hash(j,17,857)*3)|0),1,A(P.sandDk,0.34));
      }
      if(hash(j,18,858)<0.12){
        d=6+hash(j,19,859)*54;
        p=at(s,d);
        if(!bayCull(p,4)) rect(p[0],p[1],1,2,A(P.sandDk,0.32));
      }
    }
    for(s=BAYW+18;s<BAY1;s+=19){
      j=Math.round(s*2);
      if(hash(j,20,861)<0.72) continue;
      d=80+hash(j,21,862)*26;
      p=at(s,d);
      if(bayCull(p,4)) continue;
      rect(p[0],p[1],2,1,A(P.vegDD,0.28));
      rect(p[0]+1,p[1]-1,1,2,A(P.vegL,0.44));
    }
    /* the town beach is a waterfront, not the open dune: a low bank runs
       behind the sand from the Angelito headland east, and the paved walk and
       the main street sit on it. The rocky coves keep their own ground. */
    var bank=function(s){ return 84+Math.sin(s/157)*6+Math.sin(s/53)*2.5; };
    var bs0=-1040, bs1=BAY1-12;
    paintBand(wavyBandPts(bank,24,bs0,bs1),function(tx,ty){
      var h=hash(tx,ty,865);
      return h>0.55?"ground.earth":(h>0.25?"ground.grassA":"ground.plot");
    },null,false,BAND_SLIDE);
    paintBand(wavyBandPts(function(s){ return bank(s)-23; },2,bs0,bs1),function(tx,ty){
      return hash(tx,ty,866)>0.25?"path.roadEdge":"ground.earth";
    },null,false,BAND_SLIDE);
  }

  function paintBayTown(){
    /* the streets belong to the town beaches, east of the Angelito headland;
       the rocky point keeps its cliff tracks */
    var s0=-1040, s1=BAY1-26, i, s;
    /* the andador: the paved walk right behind the two town beaches */
    var walk=function(s){ return 118+Math.sin(s/190)*5+Math.sin(s/67)*2; };
    paintBand(wavyBandPts(walk,7,s0,s1),function(tx,ty){
      return hash(tx,ty,871)>0.22?"path.roadEdge":null;
    },null,false,BAND_SLIDE);
    paintBand(wavyBandPts(walk,4,s0,s1),function(tx,ty){
      return hash(tx,ty,872)>0.30?"path.road":"path.roadEdge";
    },null,false,BAND_SLIDE);
    /* the bay's main street, one block inland: the centro's spine */
    var main=function(s){ return 178+Math.sin(s/210)*8+Math.sin(s/79)*3; };
    paintBand(wavyBandPts(main,11,s0,s1),function(tx,ty){
      return hash(tx,ty,873)>0.18?"path.roadEdge":null;
    },null,false,BAND_SLIDE);
    paintBand(wavyBandPts(main,8,s0,s1),function(tx,ty){
      return hash(tx,ty,874)>0.24?"path.road":"path.roadEdge";
    },null,false,BAND_SLIDE);
    /* two more inland streets, then the cross streets that make the blocks */
    var rs=[272,356];
    for(i=0;i<rs.length;i++){
      (function(rd,idx){
        var cf=function(s){ return rd+Math.sin(s/(240+idx*30))*7; };
        paintBand(wavyBandPts(cf,6,s0,s1),function(tx,ty){
          return hash(tx,ty,875+idx)>0.26?"path.roadEdge":null;
        },null,false,BAND_SLIDE);
        paintBand(wavyBandPts(cf,4,s0,s1),function(tx,ty){
          return hash(tx,ty,877+idx)>0.42?"path.dirt":"path.road";
        },null,false,BAND_SLIDE);
      })(rs[i],i);
    }
    for(s=s0+36;s<s1;s+=54+((hash(Math.round(s),31,881)*72)|0)){
      var w=4+hash(Math.round(s),32,882)*7;
      paintBand(crossPts(s-2,s+w+2,138,394),function(tx,ty){
        return hash(tx,ty,883)>0.26?"path.roadEdge":null;
      },null,false,BAND_SLIDE);
      paintBand(crossPts(s,s+w,140,390),function(tx,ty){
        return hash(tx,ty,884)>0.38?"path.road":"path.roadEdge";
      },null,false,BAND_SLIDE);
    }
    /* the plaza by the Principal waterfront: open ground, paths, shade */
    paintBand(blobPts(BAY.principal+64,236,46,30,891,0.35),function(tx,ty){
      var h=hash(tx,ty,892);
      return h>0.6?"path.road":(h>0.3?"ground.plot":"ground.earth");
    },null,false,BAND_SLIDE);
    for(i=0;i<5;i++){
      var pp=at(BAY.principal+64+(hash(i,1,893)-0.5)*70,236+(hash(i,2,894)-0.5)*44);
      if(bayCull(pp,10)) continue;
      rect(pp[0]-4,pp[1]-1,9,2,A(P.dirt,0.32));
    }
  }

  paintBayWater();
  paintBayBeach();

  /* ---- headland footprints, computed before the rock passes ---- */
  function headlandGeom(cs,halfS,sea,land,big){
    var N=34,i,t,seaPts=[],landPts=[],topS=[],topL=[];
    function shp(u){ var v=Math.cos(u*Math.PI/2); return Math.pow(Math.max(0,v),0.5); }
    function jag(u){ return 0.82+0.18*Math.sin(u*5.7+cs)+0.1*Math.sin(u*13.1); }
    for(i=0;i<=N;i++){
      t=-1+2*i/N;
      var k=shp(t)*jag(t);
      seaPts.push(at(cs+t*halfS,-sea*k-8+(hash(i,big,301)-0.5)*18*k));
      landPts.push(at(cs+t*halfS,land*k*(0.85+0.3*Math.sin(t*4.1))+6+(hash(i,big,302)-0.5)*10*k));
      topS.push(at(cs+t*halfS,-sea*shp(t)*(0.80+jag(t)*0.14)+2+(hash(i,big,303)-0.5)*6*k));
      topL.push(at(cs+t*halfS,land*shp(t)*(0.8+0.14*Math.sin(t*4.1))+2+(hash(i,big,304)-0.5)*4*k));
    }
    var body=seaPts.concat(landPts.slice().reverse());
    var top=topS.concat(topL.slice().reverse());
    return {cs:cs,big:big,sea:sea,land:land,seaPts:seaPts,body:body,top:top,ctr:centroid(body)};
  }

  /* ---- intertidal band, roads, cross streets, river: narrow features
     clipped out of tile fields so their exact shape survives ---- */

  /* The swash line at d = 0. The atlas tideline tile carries a few water
     pixels of its own, so clipped to a 6 m band it paints bright turquoise
     blocks along the waterline; the band is stippled in the palette instead,
     which also lets the foam and the wet sand trade places by the metre. */
  (function(){
    var s,p,j,d,t,h,sw,band;
    for(s=B0-40;s<B1+40;s+=1.1){
      j=Math.round(s*4);
      sw=-1.2+(vn1(s,73,151)-0.5)*4.0;      /* where this stretch of swash sits */
      /* the band is wider than the tide itself: the sea quilt and the sand
         quilt both decide their pieces by centre, so each spills a few px
         across d = 0, and this is what the waterline really looks like anyway */
      band=15;
      for(t=0;t<6;t++){
        h=hash(j,t,152);
        d=sw+(hash(j,t,154)-0.5)*2*band;
        p=at(s+(hash(j,t,153)-0.5)*2.0,d);
        if(p[0]<X0P-4||p[0]>X1P+4||p[1]<-4||p[1]>H+4) continue;
        /* seaward of the swash: foam and wet sand; landward: wet sand only */
        if(d<sw-1.5){
          if(h<0.34) continue;
          rect(p[0],p[1],1+((hash(j,t,155)*3)|0),1+((hash(j,t,156)*2)|0),
               h<0.56?P.sandWet:(h<0.78?A(P.foam,0.66):P.white));
        } else {
          if(h>0.72) continue;
          rect(p[0],p[1],1+((hash(j,t,155)*3)|0),1+((hash(j,t,156)*2)|0),
               h<0.62?P.sandWet:P.sandDk);
        }
      }
    }
  })();

  /* the Costera + three inland roads; the town drifts with the coast */
  var ROADS=[150,262,340,412];
  var NEAR0=B0-90,NEAR1=B1+90;
  for(var ri=0;ri<ROADS.length;ri++){
    (function(rb,idx){
      var cf=function(s){ return roadD(rb,s); };
      var hw=idx===0?9.5:7.5;
      paintBand(wavyBandPts(cf,hw+3,NEAR0,NEAR1),function(tx,ty){
        return hash(tx,ty,161)>0.25?"path.roadEdge":null;
      },null,false,BAND_SLIDE);
      paintBand(wavyBandPts(cf,hw,NEAR0,NEAR1),function(tx,ty){
        if(idx===0) return hash(tx,ty,162)>0.2?"path.road":"path.roadEdge";
        return hash(tx,ty,163)>0.55?"path.dirt":"path.road";
      },null,false,BAND_SLIDE);
    })(ROADS[ri],ri);
  }

  /* cross streets: irregular spacing, width and reach, a few missing, so the
     town never reads as a ladder of identical rungs. Fixed salt, not the
     board seed: the three boards and the prop pass all build on the same
     streets, so houses line the blocks they were laid out for. */
  var CS=(function(){
    var rr=mulberry32(0x51ed7a3b),list=[],sx;
    for(sx=B0-40;sx<B1+70;sx+=36+rr()*118){
      var dA=TA+2+rr()*46, dB=TB-4-rr()*70;
      if(dB<dA+50) dB=dA+50;
      list.push({s:sx,w:6+rr()*11,dA:dA,dB:dB,ok:rr()<0.86});
    }
    return list;
  })();
  for(var ci=0;ci<CS.length;ci++){
    if(!CS[ci].ok) continue;
    (function(cq){
      paintBand(crossPts(cq.s-2,cq.s+cq.w+2,cq.dA-2,cq.dB+2),function(tx,ty){
        return hash(tx,ty,171)>0.28?"path.roadEdge":null;
      },null,false,BAND_SLIDE);
      paintBand(crossPts(cq.s,cq.s+cq.w,cq.dA,cq.dB),function(tx,ty){
        return hash(tx,ty,172)>0.38?"path.road":"path.roadEdge";
      },null,false,BAND_SLIDE);
    })(CS[ci]);
  }

  paintBayTown();

  /* ---- river corridor: Río Colotepec, drawn as nested tile bands ---- */
  var rv0=(GEO.riverD0===undefined?-26:GEO.riverD0);
  var RIV=[[B1+380,rv0],[B1+424,66],[B1+470,196],[B1+502,356],
           [B1+462,566],[B1+520,786],[B1+482,1006]];
  (function(){
    var px=[],i;
    for(i=0;i<RIV.length;i++) px.push(at(RIV[i][0],RIV[i][1]));
    lineBand(px,13*PX,function(tx,ty,cx,cy){
      return hash(tx,ty,191)>0.2?"sand.wetDark":"sand.wet";
    });
    lineBand(px,8.5*PX,function(tx,ty,cx,cy){
      return hash(tx,ty,192)>0.3?"water.shallow":"water.shoal";
    });
    lineBand(px,5*PX,function(tx,ty,cx,cy){
      return hash(tx,ty,193)>0.4?"water.shoal":"water.shallow";
    });
  })();

  /* dirt tracks through the rural belt: they run inland, so they never trail
     a brown stick across the beach */
  for(var tk=0;tk<8;tk++){
    var trk=[at(B0+(B1-B0)*hash(tk,7,201),TB+14)],nk;
    for(nk=1;nk<9;nk++){
      var prev=trk[nk-1];
      trk.push([prev[0]+(hash(tk,nk,202)-0.5)*46*PM*0.6,prev[1]-(30+hash(tk,nk,203)*36)*PM]);
    }
    lineBand(trk,3*PX,function(){ return "path.dirt"; });
  }

  /* ============================================================
     2 · rocky headlands: rock tiles inside the exact outline
     ============================================================ */
  function paintHeadland(hd){
    var seaPts=hd.seaPts;
    function seaDist(x,y){
      var best=1e18;
      for(var i=0;i<seaPts.length-1;i++){
        var ax=seaPts[i][0],ay=seaPts[i][1];
        var bx=seaPts[i+1][0],by=seaPts[i+1][1];
        var dx=bx-ax,dy=by-ay,L2=dx*dx+dy*dy||1;
        var u=((x-ax)*dx+(y-ay)*dy)/L2;
        if(u<0)u=0; if(u>1)u=1;
        var qx=ax+dx*u-x,qy=ay+dy*u-y;
        var dd=qx*qx+qy*qy;
        if(dd<best) best=dd;
      }
      return Math.sqrt(best);
    }
    var bx0=1e9,by0=1e9,bx1=-1e9,by1=-1e9;
    for(var i=0;i<hd.body.length;i++){
      if(hd.body[i][0]<bx0)bx0=hd.body[i][0];
      if(hd.body[i][0]>bx1)bx1=hd.body[i][0];
      if(hd.body[i][1]<by0)by0=hd.body[i][1];
      if(hd.body[i][1]>by1)by1=hd.body[i][1];
    }
    /* rock: flat top / mossy top inland, cliff face towards the sea with a
       lit rim, and the vegetated cap on the inland half */
    ctx.save();
    clipPath(hd.body);
    tileBox(bx0-2,by0-2,bx1+2,by1+2,function(tx,ty,cx,cy){
      var h=hash(tx,ty,211+hd.big);
      var dist=seaDist(cx,cy);
      /* vegetated cap over the inland half of the point */
      if(inv(cx,cy).d>hd.land*0.42&&h>0.3) return h>0.6?"ground.grassB":"ground.grassA";
      if(dist<22) return "rock.edge";
      if(dist<48) return h>0.5?"rock.faceDark":"rock.face";
      if(inPoly(hd.top,cx,cy)) return h>0.5?"rock.topMoss":"rock.top";
      return h>0.45?"rock.face":"rock.top";
    });
    ctx.restore();

    /* boulder apron: the fallen blocks at the foot, still tile sampled */
    var ring=[],i2;
    for(i2=0;i2<seaPts.length;i2++) ring.push(push(seaPts[i2],hd.ctr,26));
    var apron=ring.concat(seaPts.slice().reverse());
    paintBand(apron,function(tx,ty,cx,cy){
      if(hash(tx,ty,221+hd.big)<0.28) return null;
      return hash(tx,ty,222+hd.big)>0.5?"rock.boulder":"rock.faceDark";
    });

    /* the sea striking the cliff: a foam ring beyond the boulders. Painted as
       palette marks like every other surf, never as whole tiles of a foam tile,
       which would sit on the water as bright squares. */
    var ring2=[];
    for(i2=0;i2<seaPts.length;i2++) ring2.push(push(seaPts[i2],hd.ctr,62));
    var foamRing=ring2.concat(ring.slice().reverse());
    paintFragBand(foamRing,function(tx,ty,cx,cy){
      if(hash(tx,ty,231+hd.big)<0.2) return null;
      var h=hash(tx,ty,232+hd.big);
      return h>0.66?"surf.whitewater":(h>0.33?"surf.foamThin":"surf.spray");
    },233+hd.big);
  }
  paintHeadland(headlandGeom(B0+6,140,104,96,1));
  paintHeadland(headlandGeom(B1-12,215,142,126,2));
  paintBayHeadlands();
  paintCove();

  /* ============================================================
     3 · PoI vignettes (dressing, still drawn at native scale)
     ============================================================ */
  function vignette(p,draw){
    var ox=Math.round(p[0]),oy=Math.round(p[1]);
    draw(function(x,y,w,h,c){ rect(ox+x*PX,oy+y*PX,w*PX,h*PX,c); });
    return [ox,oy];
  }
  function drawSwing(p){
    vignette(p,function(R){
      R(-9,-3,3,13,P.rockD); R(6,-3,3,13,P.rock);
      R(-9,-4,3,2,P.rockL); R(6,-4,3,2,P.rockL);
      R(-9,-5,19,2,P.dirtD);
      R(-9,-6,19,1,A(P.dirt,0.9));
      R(-6,1,1,9,P.dirtD); R(4,1,1,9,P.dirtD);
      R(-7,9,12,3,P.dirt);
      R(-7,9,12,1,P.sand);
      R(-4,12,6,1,A(P.rockD,0.6));
      R(-2,6,5,3,P.turq);
    });
  }
  function drawRock(p){
    vignette(p,function(R){
      R(-12,-2,25,10,P.rockD);
      R(-11,-9,23,8,P.rock);
      R(-11,-9,23,2,P.rockL);
      R(-5,-11,10,3,P.rock);
      R(-5,-11,10,1,A(P.rockL,0.9));
      R(-9,-4,5,2,A(P.vegL,0.7));
      R(2,-6,4,2,A(P.vegD,0.7));
      for(var i=0;i<9;i++) R(-14+hash(i,3,241)*28,6+hash(i,4,241)*3,2+hash(i,5,241)*3,1,P.foam);
      R(-15,8,31,2,A(P.foam,0.55));
    });
  }
  /* screen-space blob for the sea-stack dressing */
  function sblob(cx,cy,rx,ry,c,jag,seedA){
    var nv=14,i,pts=[],a,k;
    for(i=0;i<nv;i++){
      a=i/nv*Math.PI*2;
      k=1+(hash(i,seedA,251)-0.5)*2*jag;
      pts.push([cx+Math.cos(a)*rx*k,cy+Math.sin(a)*ry*k]);
    }
    if(pts.length<3) return;
    ctx.beginPath();
    ctx.moveTo(pts[0][0]+FX,pts[0][1]);
    for(i=1;i<pts.length;i++) ctx.lineTo(pts[i][0]+FX,pts[i][1]);
    ctx.closePath(); ctx.fillStyle=c; ctx.fill();
  }
  /* Arco de Piedra de Zicatela: a sea stack, not a shore rock. Its mass is
     sampled from the rock tiles and clipped to the silhouette (open span
     included) so the eye of the arch shows the sea behind it. */
  function drawArch(p){
    var x=Math.round(p[0]),y=Math.round(p[1]);
    var TOP=y-26*PX,N=39,i,rw,oh,ih,ry;
    function outHalf(k){ return (k<5?12+k*2:21)*PX; }
    function openHalf(k){
      if(k<10) return 0;
      var q=k-10;
      return (q<4?3+q*2:10)*PX;
    }
    /* silhouette: the outer profile, then the opening as a hole */
    var outer=[],hole=[];
    for(rw=0;rw<N;rw++){
      oh=outHalf(rw);
      outer.push([x-oh,TOP+rw*PX]);
    }
    for(rw=N-1;rw>=0;rw--){
      oh=outHalf(rw);
      outer.push([x+oh+1,TOP+rw*PX]);
    }
    for(rw=10;rw<N;rw++){
      ih=openHalf(rw);
      hole.push([x-ih,TOP+rw*PX]);
    }
    for(rw=N-1;rw>=10;rw--){
      ih=openHalf(rw);
      hole.push([x+ih+1,TOP+rw*PX]);
    }
    /* cast shadow on the water: an offset silhouette, dithered at the edge */
    for(rw=0;rw<N;rw++){
      oh=outHalf(rw); ih=openHalf(rw); ry=TOP+rw*PX+7*PX;
      if(ih<=0) rect(x-oh+9*PX,ry,oh*2+1,1*PX,A(P.deep,0.28));
      else{
        rect(x-oh+9*PX,ry,oh-ih+1,1*PX,A(P.deep,0.28));
        rect(x+ih+9*PX,ry,oh-ih+1,1*PX,A(P.deep,0.24));
      }
    }
    for(i=0;i<34;i++){
      var sx2=x+9*PX+(hash(i,1,261)<0.5?-1:1)*(16+hash(i,2,261)*10)*PX;
      rect(sx2,y-20*PX+hash(i,3,261)*36*PX,(2+hash(i,4,261)*6)*PX,1*PX,A(P.deep,0.16+hash(i,5,261)*0.12));
    }
    /* darker water + a foam collar at the foot, all tile sampled */
    sblob(x,y+5*PX,21*PX,11*PX,A(P.ocMid,0.5),0.28,1);
    var collar=[];
    for(i=0;i<32;i++){
      var a=i/32*Math.PI*2,rr=(15+hash(i,6,262)*7)*PX;
      collar.push([x+Math.cos(a)*rr,y+5*PX+Math.sin(a)*rr*0.58]);
    }
    paintFragBand(collar,function(tx,ty,cx,cy){
      if(hash(tx,ty,263)<0.25) return null;
      var h=hash(tx,ty,264);
      return h>0.6?"surf.whitewater":(h>0.3?"surf.foamThin":"surf.spray");
    },265);
    /* the rock itself */
    ctx.save();
    clipPath(outer,hole,true);
    tileBox(x-24*PX,y-30*PX,x+24*PX,y+14*PX,function(tx,ty,cx,cy){
      var h=hash(tx,ty,265);
      if(cy<TOP+8*PX) return h>0.35?"rock.top":"rock.topMoss";
      if(cy>y-2*PX) return h>0.45?"rock.faceDark":"rock.boulder";
      return h>0.5?"rock.face":"rock.faceDark";
    });
    ctx.restore();
    /* the eye of the arch is open sea: the collar foam is painted under the
       rock, so the opening is re-cut with water before the spray goes on */
    ctx.save();
    clipPath(hole);
    for(rw=10;rw<N;rw+=3){
      frag("water.mid2",x-openHalf(rw),TOP+rw*PX,
           Math.max(4,openHalf(rw)*2),3*PX,rw+900);
    }
    ctx.restore();
    /* foam breaking over the foot, spray on the crown */
    for(i=0;i<11;i++){
      rect(x-20*PX+hash(i,7,266)*42*PX,y+8*PX+hash(i,8,266)*2*PX,(2+hash(i,9,266)*5)*PX,1*PX,
           hash(i,10,266)<0.6?P.foam:A(P.white,0.9));
    }
    for(i=0;i<4;i++){
      rect(x-12*PX+hash(i,11,267)*24*PX,y-27*PX+hash(i,12,267)*2*PX,(1+hash(i,13,267)*2)*PX,1*PX,A(P.white,0.8));
    }
  }

  drawSwing(at(GEO.poi[0].s,GEO.poi[0].d));
  drawRock(at(GEO.poi[1].s,GEO.poi[1].d));
  /* no box building for the club any more: the POI is dressed by the prop
     pass below, with the terrace and the palapa it really is. */
  if(GEO.poi[3]) drawArch(at(GEO.poi[3].s,GEO.poi[3].d));

  /* straight tile-measured line: a band of tiles clipped to each segment */
  function lineBand(pts,half,choose){
    for(var i=1;i<pts.length;i++){
      var a=pts[i-1],b=pts[i];
      var dx=b[0]-a[0],dy=b[1]-a[1],L=Math.hypot(dx,dy)||1;
      var nx=-dy/L,ny=dx/L;
      var ext=half+2;
      var ux=dx/L*ext,uy=dy/L*ext;
      paintBand([
        [a[0]-ux+nx*half,a[1]-uy+ny*half],
        [b[0]+ux+nx*half,b[1]+uy+ny*half],
        [b[0]+ux-nx*half,b[1]+uy-ny*half],
        [a[0]-ux-nx*half,a[1]-uy-ny*half]
      ],choose,null,false,BAND_SLIDE);
    }
  }

  /* ============================================================
     4 · the dressed coast: props, landmarks and one oddity
     ============================================================ */

  /* The prop pass is authored in the same (s, d) metres as the terrain and
     projected through at(), so one table dresses all three boards. Props are
     sampled 1:1 like the tiles; the kit carries no shadow — the earlier
     passes saw to that — so the shadow is a compositor pass here: one rule
     for the whole coast, sun in the north-west, shadows falling south-east.

     The five accent colours the terrain never spends are used here and only
     here: painted walls, boards, a stripe on a wreck. */
  var ACC={coral:P.sun, terra:P.roof, rust:P.roofS, amber:P.warm, gold:P.gold};
  var SHADOW=A(P.dirtD,0.17);
  var SHADOW_CORE=A(P.dirtD,0.14);

  function castShadow(px,py,w,h,tall){
    var rx=w*0.40+2, ry=h*0.10+1.5, cx=px+1.5, cy=py+0.5;
    polyFill(ellipsePts(cx,cy,rx,ry,12),SHADOW);
    polyFill(ellipsePts(cx+rx*0.14,cy+ry*0.12,rx*0.6,ry*0.58,12),SHADOW_CORE);
    if(tall){
      /* a standing prop also lays a thin streak away from the sun */
      var L=h*0.44, ex=px+2+L*0.62, ey=py+1+L*0.34;
      polyFill([[px+1.5,py+1],[px+5,py+1],[ex+3,ey+2],[ex-3,ey+2]],SHADOW_CORE);
      polyFill(ellipsePts(ex,ey,8,3.5,10),SHADOW_CORE);
    }
  }

  /* ---- the scene list: every prop and every hand-drawn landmark, sorted on
     its ground anchor so near things cover far things ---- */
  var SCENE=[],SCENE_N=0;
  /* Ground the signature details stand on. The generated passes keep clear of
     it, so a hand-placed landmark is never buried under a palm or a palapa:
     the point of these is that a visitor sees them. */
  var RESERVED=[
    {s:742,d:198,r:62},{s:1306,d:212,r:58},{s:1618,d:240,r:56},
    {s:1452,d:128,r:42},{s:1508,d:143,r:44},
    {s:2640,d:52,r:112},
    {s:1456,d:70,r:44},{s:1456,d:24,r:30},
    {s:838,d:286,r:62},
    {s:1122,d:20,r:34},{s:2764,d:18,r:34},{s:54,d:62,r:32}
  ];
  function blocked(s,d){
    for(var i=0;i<RESERVED.length;i++){
      var R=RESERVED[i], ds=s-R.s, dd=d-R.d;
      if(ds*ds+dd*dd<R.r*R.r) return true;
    }
    return false;
  }
  var TALL_PROP={"palm.tall":1,"palm.short":1,"lifeguard.tower":1,"sign.surf":1,
                 "bush.dense":1,"shrub.spiky":1};
  function sceneItem(o){ o.i=SCENE_N++; SCENE.push(o); return o; }
  function addProp(id,s,d,force){
    if(!force&&blocked(s,d)) return null;
    var p=at(s,d), c=propCell(id);
    return sceneItem({px:Math.round(p[0]),py:Math.round(p[1]),cell:c,
                      w:c[2],h:c[3],tall:!!TALL_PROP[id]});
  }
  /* Beach fauna are world dressing like the props: same (s, d) table, same
     ground anchor, same y-sort, same compositor shadow. The animated three
     are never added here — the app draws those over the baked world. */
  function addFauna(id,s,d,frame){
    var p=at(s,d), c=faunaCell(id,frame);
    return sceneItem({px:Math.round(p[0]),py:Math.round(p[1]),cell:c,
                      w:c[2],h:c[3],tall:false,fauna:true});
  }
  /* A placement's along-shore metre. The bay is laid out in each board's own
     frame (the north-up boards use the chain's arc length), so a bay row
     hangs off a named anchor: `place` names it and `s` is then the offset. */
  function placeS(Q){
    return Q[6]?(GEO.bay[Q[6]]+Q[1]):Q[1];
  }
  /* People and their beach kit: the same (s, d) table, the same ground anchor
     and the same y-sort as the props and the animals. Anyone standing in the
     water (d < 0) casts no shadow: there is no sand under them to catch it. */
  function addPeople(id,s,d,frame){
    var p=at(s,d), c=peopleCell(id,frame);
    return sceneItem({px:Math.round(p[0]),py:Math.round(p[1]),cell:c,
                      w:c[2],h:c[3],tall:false,people:true,shadow:d>=0});
  }
  function addLandmark(s,d,fn){
    var p=at(s,d);
    return sceneItem({px:Math.round(p[0]),py:Math.round(p[1]),draw:fn});
  }
  function drawScene(){
    SCENE.sort(function(a,b){ return (a.py-b.py)||(a.px-b.px)||(a.i-b.i); });
    for(var i=0;i<SCENE.length;i++){
      var it=SCENE[i];
      if(it.draw){ it.draw(it); continue; }
      if(it.shadow!==false) castShadow(it.px,it.py,it.w,it.h,it.tall);
      ctx.drawImage(it.people?peopleImg:(it.fauna?faunaImg:propsImg),
                    it.cell[0],it.cell[1],it.w,it.h,
                    it.px-it.cell[4]+FX,it.py-it.cell[5],it.w,it.h);
    }
  }

  /* ---- how built up the coast is: the town core is tight, the middle is
     empty, the barrio at the Punta picks up again ---- */
  function urban(s){
    /* the bay is the town: denser than the beach, with the centro behind the
       two town beaches and almost nothing on the cove cliffs */
    if(s<-1180) return 0.34;
    if(s<-1060) return 0.10;
    if(s<-900) return 0.46;
    if(s<-520) return 1.0;
    if(s<-240) return 0.88;
    if(s<0) return 0.62;
    if(s<420) return 0.24;
    if(s<560) return 0.55;
    if(s<1820) return 1;
    if(s<2120) return 0.42;
    if(s<2820) return 0.10;
    if(s<3400) return 0.52;
    return 0.14;
  }

  function pickBuilding(rnd,row){
    var r=rnd();
    if(row===0){
      if(r<0.24) return "house.small";
      if(r<0.48) return "house.mid";
      if(r<0.58) return "shop.front";
      if(r<0.70) return "palapa.roof";
      if(r<0.78) return "restaurant.terrace";
      if(r<0.87) return "roof.lamina";
      if(r<0.94) return "wall.brick";
      return "fence.wood";
    }
    if(r<0.38) return "house.small";
    if(r<0.66) return "house.mid";
    if(r<0.75) return "roof.lamina";
    if(r<0.85) return "wall.brick";
    if(r<0.92) return "fence.wood";
    return "palapa.roof";
  }

  /* ---------------- signature details ---------------- */

  /* three painted facades. In a town of tile roofs, a coral, a turquoise and
     a yellow wall are what a visitor describes afterwards. Top-down: the roof
     is the building, so the paint lands on the two ridge planes and on the
     wall that shows under the eave. */
  function drawFacade(it){
    var x=it.px,y=it.py,w=it.fw,h=it.fh;
    var x0=Math.round(x-w/2), y0=Math.round(y-h);
    var ridge=y0+Math.round(h*0.34), eave=y0+h-8, i;
    /* the shadow the wall lays on the street */
    rect(x0+2,eave+5,w-4,3,A(P.night,0.22));
    /* roof: the north plane is lit, the south plane is the same paint mixed
       with its own shade — two real tones, not one hue and an alpha. Each
       plane is corrugated and each sheet has its own light, and one bay of
       roof was repainted in the shade colour: the paint is broken up at the
       scale of the material, not of the building, so a vivid facade reads as
       a painted roof instead of a flat field. */
    rect(x0,y0,w,ridge-y0,it.roof);
    rect(x0,ridge,w,eave-ridge,it.shade);
    for(i=x0+3;i<x0+w-3;i+=5){
      rect(i,y0+2,1,ridge-y0-2,A(P.white,0.20));
      rect(i+2,y0+2,1,ridge-y0-2,A(P.night,0.09));
      rect(i,ridge+2,1,eave-ridge-2,A(P.night,0.20));
    }
    /* the repainted bay, its two seams and its rivet line */
    var bx0=x0+Math.round(w*0.56), bw=Math.round(w*0.30);
    rect(bx0,y0+2,bw,ridge-y0-3,A(P.white,0.18));
    rect(bx0,y0+2,1,ridge-y0-3,A(P.night,0.24));
    rect(bx0+bw,y0+2,1,ridge-y0-3,A(P.night,0.24));
    for(i=y0+4;i<ridge-2;i+=4) rect(bx0+1,i,bw-1,1,A(P.night,0.12));
    /* the seam where the two planes meet, and the gutter at the eave */
    rect(x0,ridge-1,w,2,A(P.night,0.34));
    rect(x0,ridge+1,w,1,A(P.white,0.18));
    rect(x0,y0+1,w,1,A(P.white,0.28));
    /* weather the paint: two worn patches on the lit plane and a dithered
       seam at the ridge, so each plane is a painted surface, not a flat field */
    for(i=0;i<2;i++){
      var pwx=x0+5+(i?Math.round(w*0.58):Math.round(w*0.14)), pwy=y0+3+(i?4:8);
      for(var yy=0;yy<5+i*2;yy++){
        for(var xx=0;xx<8;xx++){
          if(((xx+yy)&1)===0) rect(pwx+xx,pwy+yy,1,1,A(P.sandW,0.17));
        }
      }
    }
    for(i=x0+1;i<x0+w-1;i++){ if((i&1)===0) rect(i,ridge-3,1,2,A(P.night,0.11)); }
    for(i=x0+2;i<x0+w-2;i+=3){ if(((i>>1)&1)===0) rect(i,y0+Math.round((ridge-y0)*0.62),2,1,A(ACC.gold,0.30)); }
    /* ridge and its caps in the accent gold */
    rect(x0,y0,w,3,A(P.white,0.35));
    for(i=x0+3;i<x0+w-3;i+=6) rect(i,y0+1,3,1,A(ACC.gold,0.9));
    /* a water tank on the north plane: the texture break the eye needs, and
       one object on a roof that would otherwise be pure colour. Drawn opaque,
       in the wall greys, so it reads as a thing standing on the paint. */
    var tx2=x0+Math.round(w*0.19), ty2=y0+Math.round((ridge-y0)*0.20);
    rect(tx2-1,ty2+6,13,3,A(P.night,0.26));          /* its shadow, cast SE */
    rect(tx2,ty2-1,10,7,P.wallS);
    rect(tx2+1,ty2-2,8,7,P.wall);
    rect(tx2+1,ty2-2,2,7,A(P.white,0.55));
    rect(tx2+7,ty2-2,2,7,P.wallS);
    rect(tx2+1,ty2-2,8,1,A(P.white,0.75));
    rect(tx2+1,ty2+4,8,1,A(P.night,0.30));
    rect(tx2+4,ty2-3,2,1,P.wallS);
    /* the eave, then the 7 px wall it shades — the only vertical surface */
    rect(x0,eave-1,w,2,A(ACC.rust,0.85));
    rect(x0+1,eave+1,w-2,h-(eave+1-y0),it.wall);
    rect(x0+1,eave+1,w-2,1,A(P.white,0.55));
    /* plaster, not one field: the eave shadow and one freshly patched panel */
    rect(x0+1,eave+2,w-2,h-(eave+2-y0),A(P.night,0.12));
    rect(x0+2,eave+2,Math.round(w*0.26),h-(eave+2-y0),A(P.sandW,0.20));
    /* door and two windows, with an awning striped in the accent */
    rect(x0+Math.round(w/2)-4,eave+2,8,h-(eave+2-y0),A(P.night,0.82));
    rect(x0+Math.round(w/2)-4,eave+2,8,1,it.trim);
    rect(x0+Math.round(w/2)-3,eave+3,6,1,A(P.night,0.55));
    rect(x0+5,eave+2,6,4,PAL.turq);
    rect(x0+w-11,eave+2,6,4,PAL.turq);
    rect(x0+5,eave+2,6,1,A(P.white,0.5));
    rect(x0+w-11,eave+2,6,1,A(P.white,0.5));
    rect(x0+w/2-10,eave-4,20,3,it.trim);
    for(i=4;i<16;i+=4) rect(x0+Math.round(w/2)-10+i,eave-4,1,3,A(P.night,0.28));
  }

  /* a stack of surfboards leaning on a whitewashed street wall */
  function drawBoardStack(it){
    var x=it.px,y=it.py,i;
    var cols=[ACC.coral,PAL.turq,ACC.gold,P.wall,ACC.amber];
    for(i=0;i<5;i++){
      var bx=x-15+i*6, tip=bx+2+((i%2)?1:0);
      /* a leaning board: tail on the sand, nose up against the wall */
      polyFill([[bx,y+2],[bx+7,y+2],[bx+7,y-11],[tip+3,y-30],[tip-1,y-11]],cols[i]);
      polyFill([[bx+6,y],[bx+7,y],[bx+7,y-11],[tip+3,y-30],[tip+2,y-28]],A(P.night,0.22));
      polyFill([[bx,y+2],[bx+7,y+2],[bx+7,y-1],[bx,y-1]],A(ACC.rust,0.35));
    }
    /* the wall runs south of the boards, so it is drawn over their tails */
    rect(x-23,y+3,46,3,A(P.night,0.14));
    rect(x-23,y-3,46,6,P.wallS);
    rect(x-23,y-3,46,2,P.wall);
    rect(x-23,y+2,46,1,A(P.night,0.28));
  }

  /* a pickup with boards on the roof, parked by the beach access */
  function drawPickup(it){
    var x=it.px,y=it.py,i;
    polyFill(ellipsePts(x+2,y,15,6,12),A(P.dirtD,0.16));   /* its shadow, SE */
    rect(x-11,y-31,23,31,P.ocMid);              /* body */
    rect(x-11,y-31,23,4,A(P.white,0.2));        /* lit nose */
    rect(x-13,y-24,3,8,P.night);                /* wheels */
    rect(x+11,y-24,3,8,P.night);
    rect(x-13,y-8,3,7,P.night);
    rect(x+11,y-8,3,7,P.night);
    rect(x-8,y-24,17,10,P.wall);                /* cab roof */
    rect(x-8,y-24,17,2,A(P.white,0.6));         /* windscreen */
    rect(x-8,y-12,17,10,A(P.night,0.4));        /* open bed */
    rect(x-9,y-2,19,2,P.rockD);                 /* tailgate */
    rect(x-10,y-32,21,1,A(ACC.amber,0.9));      /* roof rack */
    var cols=[ACC.coral,PAL.turq,ACC.gold];
    for(i=0;i<3;i++){
      var by=y-31+i*3;
      polyFill([[x-7,by],[x+9,by],[x+10,by+2],[x-8,by+2]],cols[i]);
    }
  }

  /* the quiet oddity: an abandoned panga half buried in the empty south
     stretch. It happens once on the whole coast. */
  function drawHull(it){
    var x=it.px,y=it.py,i;
    polyFill([[x-36,y+3],[x-28,y-6],[x+18,y-8],[x+30,y-2],[x+33,y+2],
              [x+26,y+8],[x-26,y+9],[x-34,y+7]],P.rockD);
    polyFill([[x-31,y+2],[x-25,y-4],[x+16,y-6],[x+27,y-1],[x+29,y+1],
              [x+22,y+5],[x-23,y+6],[x-29,y+5]],P.dirtD);
    for(i=0;i<7;i++) rect(x-22+i*8,y-5,1,10,A(P.rockL,0.32));
    polyFill([[x-30,y+1],[x+27,y-2],[x+28,y+1],[x-30,y+4]],A(ACC.coral,0.7));
    for(i=0;i<26;i++)
      rect(x+7+hash(i,1,431)*30,y-9+hash(i,2,431)*18,2+hash(i,3,431)*4,2,P.sand);
    for(i=0;i<10;i++) rect(x-30+hash(i,4,432)*20,y-6+hash(i,5,432)*14,2,2,A(P.sand,0.8));
    rect(x+26,y-4,3,9,A(P.rockD,0.9));
  }

  /* ---------------- worn ground: the marks of use ---------------- */
  function paintWear(){
    var i,p;
    /* 1 · the pale scuff where everyone crosses the sand to the water */
    var cellar=[[1442,6],[1452,44],[1462,80],[1470,112],[1466,138]];
    for(i=0;i<cellar.length;i++)
      polyFill(blobPts(cellar[i][0],cellar[i][1],36,21,20+i,0.45),A(P.sand,0.5));
    for(i=0;i<26;i++){
      p=at(1456+(hash(i,1,441)-0.5)*20,4+i*5.2);
      rect(p[0]-2+(i%2?2:-2),p[1],2,3,A(P.sandDk,0.5));
      rect(p[0]-1+(i%2?2:-2),p[1]+2,2,2,A(P.sandDk,0.32));
    }
    /* 2 · a bare patch of earth in the town, where the market used to be */
    polyFill(blobPts(838,286,58,32,31,0.5),A(P.dirt,0.55));
    polyFill(blobPts(846,292,30,17,32,0.4),A(P.dirtD,0.34));
    for(i=0;i<16;i++){
      p=at(838+(hash(i,2,442)-0.5)*104,286+(hash(i,3,442)-0.5)*50);
      rect(p[0],p[1],2,2,A(P.rockL,0.28));
    }
    /* 3 · the stain of wet sand at the river mouth (on the board that has it) */
    var sr=(GEO.sMax>B1+430)?B1+430:B1+96;
    polyFill(blobPts(sr,18,76,46,41,0.45),A(P.sandDk,0.42));
    polyFill(blobPts(sr-8,6,44,28,42,0.4),A(P.sandWet,0.5));
    polyFill(blobPts(sr-14,-8,26,16,43,0.35),A(P.shal,0.22));
    for(i=0;i<14;i++){
      p=at(sr-30+hash(i,6,443)*64,-4+hash(i,7,443)*44);
      rect(p[0],p[1],2,2,A(P.sandWet,0.6));
    }
  }

  /* ---------------- the pass that dresses the coast ---------------- */
  function dressCoast(){
    var rnd=mulberry32(0x2f6b1d07);   /* fixed: one coast, three boards */
    var STRIPS=[[165,249],[275,326],[354,398]];
    /* the club's own corner, kept clear for the terrace set below */
    RESERVED.push({s:GEO.poi[2].s,d:GEO.poi[2].d,r:36});
    var STEP=[36,44,58];
    var i,j,s,d,lit,s0,s1,nx,nz,a,b2,row;
    /* ---- 1 · the town fabric: houses inside the blocks the streets cut ---- */
    for(row=0;row<STRIPS.length;row++){
      var d0=STRIPS[row][0], d1=STRIPS[row][1];
      nz=(d1-d0)>70?2:1;
      for(var ci2=0;ci2<CS.length;ci2++){
        if(!CS[ci2].ok) continue;
        s0=Math.max(B0-10,CS[ci2].s+CS[ci2].w+5);
        s1=Math.min(B1+30,(ci2+1<CS.length?CS[ci2+1].s:CS[ci2].s+150)-5);
        if(s1-s0<20) continue;
        lit=urban((s0+s1)/2);
        nx=Math.max(1,Math.round((s1-s0)/STEP[row]));
        for(a=0;a<nx;a++){
          for(b2=0;b2<nz;b2++){
            if(rnd()>lit*(row===0?0.94:0.72)) continue;
            s=s0+(a+0.1+rnd()*0.8)*(s1-s0)/nx;
            d=d0+(b2+0.12+rnd()*0.76)*(d1-d0)/nz;
            addProp(pickBuilding(rnd,row),s,d);
            if(rnd()<0.32*lit)
              addProp(rnd()<0.5?"palm.tall":"palm.short",s-9+rnd()*18,d-9+rnd()*15);
            if(rnd()<0.24*lit)
              addProp(rnd()<0.5?"shrub.round":"shrub.spiky",s+5+rnd()*10,d+6+rnd()*9);
          }
        }
      }
    }
    /* ---- 2 · the beachfront: palapas and terraces behind the dune ---- */
    for(s=210;s<B1-80;s+=34+rnd()*86){
      lit=urban(s);
      if(rnd()>0.22+0.56*lit) continue;
      d=94+rnd()*42;
      if(rnd()<0.55) addProp("palapa.roof",s,d);
      else addProp("restaurant.terrace",s,d);
      if(rnd()<0.5) addProp(rnd()<0.65?"palm.tall":"palm.short",s-16+rnd()*8,d-26+rnd()*8);
      if(rnd()<0.32) addProp("palm.tall",s+10+rnd()*9,d+18);
    }
    /* ---- 3 · palms between and behind the houses, and groves inland ---- */
    for(s=B0-20;s<B1+80;s+=26+rnd()*54){
      lit=urban(s);
      if(rnd()<0.34+0.5*lit)
        addProp(rnd()<0.62?"palm.tall":"palm.short",s,404+rnd()*110);
    }
    for(s=B0-60;s<B1+140;s+=118+rnd()*190){
      var gs=s, gd=452+rnd()*400, gn=4+Math.floor(rnd()*6);
      for(j=0;j<gn;j++)
        addProp(rnd()<0.68?"palm.tall":"palm.short",gs+(rnd()-0.5)*76,gd+(rnd()-0.5)*56);
      if(rnd()<0.5) addProp("bush.dense",gs+(rnd()-0.5)*64,gd+(rnd()-0.5)*42);
      if(rnd()<0.35) addProp("shrub.spiky",gs+(rnd()-0.5)*70,gd+(rnd()-0.5)*46);
    }
    /* ---- 4 · the dune: agave and low scrub on the verge ---- */
    for(s=60;s<B1;s+=15+rnd()*52){
      if(rnd()>0.28+0.24*urban(s)) continue;
      addProp(rnd()<0.45?"shrub.spiky":(rnd()<0.6?"shrub.round":"bush.dense"),
              s,74+rnd()*62);
    }
    /* ---- 5 · rocks, driftwood and shells on the sand, and the cliff feet ---- */
    for(s=20;s<B1;s+=24+rnd()*78){
      if(rnd()>0.42) continue;
      d=-6+rnd()*60;
      var r1=rnd();
      if(r1<0.3) addProp("rock.small",s,d);
      else if(r1<0.5) addProp("rock.medium",s,d);
      else if(r1<0.64) addProp("driftwood.log",s,d);
      else if(r1<0.8) addProp("shell.group",s,d);
      else addProp("rock.outcrop",s,d);
    }
    for(i=0;i<24;i++){
      var ss=(i%2)?(14+rnd()*118):(B1-118+rnd()*118);
      addProp(rnd()<0.5?"rock.medium":"rock.outcrop",ss,-4+rnd()*44);
      if(rnd()<0.55) addProp("rock.small",ss+7+rnd()*13,-2+rnd()*28);
      if(rnd()<0.4) addProp("driftwood.log",ss-11+rnd()*22,8+rnd()*34);
    }
    /* ---- 6 · the rural belt: a few houses and yards in the fields ---- */
    for(s=180;s<B1+160;s+=196+rnd()*300){
      if(rnd()<0.55) addProp(rnd()<0.5?"house.small":"house.mid",s,468+rnd()*164);
      if(rnd()<0.4) addProp("fence.wood",s+18+rnd()*10,474+rnd()*104);
      if(rnd()<0.4) addProp("palm.short",s-14+rnd()*10,486+rnd()*120);
    }
    /* ---- 7 · street furniture where the streets meet the beach ---- */
    var ACCESS=[612,986,1196,1470,1726,2140,2660,3062,3320];
    for(i=0;i<ACCESS.length;i++){
      s=ACCESS[i]+(hash(i,1,444)-0.5)*18;
      if(rnd()<0.8) addProp("bin.street",s+6,132+rnd()*9);
      if(rnd()<0.6) addProp("moto.parked",s-8,142+rnd()*8);
      if(rnd()<0.5) addProp("surfboard.rack",s+13,138+rnd()*10);
      if(rnd()<0.45) addProp("car.parked",s-17,152+rnd()*8);
    }
    /* lifeguard towers on the foreshore, umbrellas on the dry sand */
    addProp("lifeguard.tower",1122,20,true);
    addProp("lifeguard.tower",2764,18,true);
    for(i=0;i<7;i++){
      s=556+i*184+rnd()*38;
      if(rnd()<0.35) continue;
      addProp("umbrella.beach",s,30+rnd()*24);
      addProp("chair.beach",s+9,36+rnd()*20);
    }
    /* the surf sign at the north end of the open beach */
    addProp("sign.surf",54,62,true);
    /* the Cactus Beach Club: the POI is a terrace, not a box */
    var cp=GEO.poi[2];
    addProp("restaurant.terrace",cp.s,cp.d+10,true);
    addProp("palapa.roof",cp.s+24,cp.d+2,true);
    addProp("shop.front",cp.s-28,cp.d+16,true);
    addProp("palm.tall",cp.s+42,cp.d+24,true);
    addProp("palm.short",cp.s-42,cp.d+20,true);
    addProp("chair.beach",cp.s+6,cp.d-16,true);
    addProp("umbrella.beach",cp.s-8,cp.d-20,true);

    /* ---- 8 · the landmarks. Hand-placed, never repeated. ---- */
    var FAC=[
      {s:742,  d:198, fw:56, fh:40, roof:ACC.coral, shade:"#C9693F", wall:P.white, trim:ACC.amber},
      {s:1306, d:212, fw:52, fh:36, roof:PAL.turq,  shade:"#2A9FAE", wall:P.white, trim:ACC.gold},
      {s:1618, d:240, fw:48, fh:34, roof:ACC.gold,  shade:ACC.terra,   wall:P.wall,  trim:ACC.coral}
    ];
    for(i=0;i<FAC.length;i++){
      var fi2=FAC[i];
      var face=addLandmark(fi2.s,fi2.d,drawFacade);
      face.fw=fi2.fw; face.fh=fi2.fh; face.roof=fi2.roof; face.shade=fi2.shade;
      face.wall=fi2.wall; face.trim=fi2.trim;
    }
    addLandmark(1452,128,drawBoardStack);
    addLandmark(1508,143,drawPickup);
    addLandmark(2640,52,drawHull);
  }

  /* ---------------- the bay's props: a town, not a beach ---------------- */
  function bayBuilding(rnd,row){
    var r=rnd();
    if(row===0){
      if(r<0.22) return "house.mid";
      if(r<0.42) return "house.small";
      if(r<0.60) return "shop.front";
      if(r<0.70) return "restaurant.terrace";
      if(r<0.80) return "roof.lamina";
      if(r<0.88) return "wall.brick";
      if(r<0.94) return "fence.wood";
      return "palapa.roof";                 /* fewer palapas than Zicatela */
    }
    if(r<0.34) return "house.small";
    if(r<0.62) return "house.mid";
    if(r<0.74) return "roof.lamina";
    if(r<0.86) return "wall.brick";
    if(r<0.93) return "fence.wood";
    return "palapa.roof";
  }
  function bayUrban(s){
    if(s<-1180) return 0.34;
    if(s<-1060) return 0.10;
    if(s<-900) return 0.46;
    if(s<-520) return 1.0;
    if(s<-240) return 0.88;
    return 0.62;
  }
  function dressBayCoast(){
    var rnd=mulberry32(0x5ea51de1);          /* its own stream: Zicatela is untouched */
    var man=BAY.manzanillo, ang=BAY.angelito+18, car=BAY.carrizalillo, poe=BAY.poetas;
    /* keep the coves, the stair and the headland clear of generated props */
    RESERVED.push({s:car-2,d:70,r:58},{s:car-8,d:112,r:32},{s:poe-4,d:58,r:44},
                  {s:man,d:26,r:62},{s:ang,d:16,r:40},{s:BAY.piedra,d:14,r:30},
                  {s:BAY.marinero,d:34,r:18},{s:BAY.principal,d:34,r:18});
    var STRIPS=[[174,250],[266,344],[352,430]];
    var STEP=[30,38,50];
    var i,j,s,d,a,b,row,s0,s1,nx,nz,lit;
    /* 1 · the centro fabric: houses inside the blocks the streets cut */
    for(row=0;row<STRIPS.length;row++){
      var d0=STRIPS[row][0], d1=STRIPS[row][1];
      nz=(d1-d0)>70?2:1;
      for(s=BAYW+34;s<BAY1-30;s+=STEP[row]*(0.7+rnd()*0.6)){
        lit=bayUrban(s);
        if(rnd()>lit*(row===0?0.92:0.68)) continue;
        for(b=0;b<nz;b++){
          d=d0+(b+0.14+rnd()*0.72)*(d1-d0)/nz;
          addProp(bayBuilding(rnd,row),s+(rnd()-0.5)*8,d);
          if(rnd()<0.30*lit)
            addProp(rnd()<0.55?"palm.tall":"palm.short",s-8+rnd()*16,d-8+rnd()*14);
          if(rnd()<0.22*lit)
            addProp(rnd()<0.5?"shrub.round":"shrub.spiky",s+5+rnd()*9,d+6+rnd()*8);
        }
      }
    }
    /* 2 · the town beachfront: terraces and shops, few palapas */
    for(s=BAYW+40;s<BAY1-30;s+=48+rnd()*92){
      lit=bayUrban(s);
      if(rnd()>0.30+0.46*lit) continue;
      d=96+rnd()*26;
      if(rnd()<0.30) addProp("palapa.roof",s,d);
      else if(rnd()<0.55) addProp("restaurant.terrace",s,d);
      else addProp("shop.front",s,d);
      if(rnd()<0.55) addProp(rnd()<0.6?"palm.tall":"palm.short",s-14+rnd()*8,d-24+rnd()*7);
    }
    /* 3 · the town beach itself: loungers and umbrellas, no forest */
    for(i=0;i<18;i++){
      s=BAYW+180+rnd()*(BAY1-BAYW-260);
      if(rnd()<0.26) continue;
      addProp("umbrella.beach",s,24+rnd()*22);
      addProp("chair.beach",s+8,28+rnd()*18);
      if(rnd()<0.35) addProp("chair.beach",s-7,32+rnd()*16);
    }
    addProp("restaurant.terrace",BAY.marinero+26,96,true);
    addProp("palapa.roof",BAY.principal-34,98,true);
    addProp("lifeguard.tower",BAY.marinero,22,true);
    addProp("lifeguard.tower",BAY.principal-40,24,true);
    /* 4 · the main street: street furniture where the blocks meet it */
    for(s=BAYW+56;s<BAY1-40;s+=96+rnd()*120){
      if(rnd()<0.6) addProp("bin.street",s+5,176+rnd()*9);
      if(rnd()<0.5) addProp("moto.parked",s-9,184+rnd()*8);
      if(rnd()<0.4) addProp("car.parked",s-18,190+rnd()*8);
      if(rnd()<0.4) addProp("surfboard.rack",s+14,180+rnd()*9);
    }
    /* 5 · behind the town: palms and yards in the hillside blocks */
    for(s=BAYW+30;s<BAY1-20;s+=40+rnd()*80){
      if(rnd()<0.35+0.4*bayUrban(s))
        addProp(rnd()<0.6?"palm.tall":"palm.short",s,438+rnd()*80);
    }
    /* 6 · the headland and the coves: rock, agave, a sign at the stair */
    for(i=0;i<16;i++){
      var hs=man+(rnd()-0.5)*120, hd=8+(rnd()-0.5)*64;
      var r1=rnd();
      addProp(r1<0.40?"rock.medium":(r1<0.65?"rock.outcrop":"shrub.spiky"),hs,hd);
      if(rnd()<0.45) addProp("driftwood.log",hs+6+rnd()*10,hd+4+rnd()*8);
    }
    for(i=0;i<10;i++){
      var cs=car+(rnd()-0.5)*70, cd=18+(rnd()-0.5)*44;
      addProp(rnd()<0.5?"rock.small":"rock.medium",cs,cd);
      if(rnd()<0.5) addProp("shrub.spiky",cs+4+rnd()*8,cd+6+rnd()*7);
    }
    addProp("sign.surf",car-8,118,true);
    addProp("palm.short",car+22,96,true);
    for(i=0;i<6;i++){
      addProp(rnd()<0.5?"rock.medium":"rock.outcrop",
              poe+(rnd()-0.5)*34,20+(rnd()-0.5)*26);
    }
    for(i=0;i<8;i++){
      addProp(rnd()<0.5?"rock.medium":"rock.outcrop",
              man-210+(rnd()-0.5)*220,18+(rnd()-0.5)*70);
      if(rnd()<0.5) addProp("shrub.spiky",man-210+(rnd()-0.5)*200,40+(rnd()-0.5)*60);
    }
    /* 7 · Puerto Piedra: the low rocks and the way down to them */
    for(i=0;i<7;i++){
      addProp(rnd()<0.5?"rock.medium":"rock.outcrop",
              BAY.piedra+(rnd()-0.5)*34,-4+rnd()*30);
    }
    addProp("driftwood.log",BAY.piedra+16,30,true);
    addProp("shell.group",BAY.piedra-12,36,true);
  }

  /* The props the inland pass asked for: sheds, their palms and their fences.
     Queued while the ground was painted, placed here once every reserved
     corner is known, so a landmark is never buried by a generated prop. */
  function dressInland(){
    var i,D;
    for(i=0;i<FIELD_DECOR.length;i++){
      D=FIELD_DECOR[i];
      addProp(D.id,D.s,D.d,!!D.force);
    }
    FIELD_DECOR.length=0;
  }

  /* ---- the beach fauna: one generated table, drawn where it belongs ----
     The animals are authored in .build/art/fauna.py as (s, d) metres, the
     same frame the props use, so a placement lands on the same rock on every
     board. The static ones are baked here; the animated pelican, gull and
     crab are skipped on purpose: the app cycles those over the baked world. */
  function dressFauna(){
    var i,F;
    for(i=0;i<FAUNA_PLACEMENTS.length;i++){
      F=FAUNA_PLACEMENTS[i];
      if(F[5]) continue;                 /* animated: the app draws these */
      addFauna(F[0],F[1],F[2],F[3]);
    }
  }

  /* ---- the people: the same generated table, dressed after the props ----
     Authored in .build/art/people.py as (s, d) metres, so a sunbather lands on
     the same metre on every board. The three animated families (the couple,
     the surfer and the children) are skipped on purpose: the app cycles those
     over the baked world, exactly like the flying birds. */
  /* The people stand where the table says, so their ground is claimed before
     the generated passes pick their props: a bather is never buried under a
     driftwood log and a sunbather never under a rock. The panga gets a wider
     ring because it is 40 px long. */
  function reservePeople(){
    var i,Q;
    for(i=0;i<PEOPLE_PLACEMENTS.length;i++){
      Q=PEOPLE_PLACEMENTS[i];
      RESERVED.push({s:placeS(Q),d:Q[2],r:(Q[0]==="object.lancha")?34:20});
    }
  }

  function dressPeople(){
    var i,Q;
    for(i=0;i<PEOPLE_PLACEMENTS.length;i++){
      Q=PEOPLE_PLACEMENTS[i];
      if(Q[5]) continue;                 /* animated: the app draws these */
      addPeople(Q[0],placeS(Q),Q[2],Q[3]);
    }
  }

  paintWear();
  reservePeople();
  dressCoast();
  dressBayCoast();
  dressInland();
  dressFauna();
  dressPeople();
  drawScene();
}
