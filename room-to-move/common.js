/* Room to move? — shared code for the participant page and the admin page. */
(function(){
'use strict';

/* Paste the Google Apps Script Web app URL here after deploying Code.gs.
   While it is empty, the site saves to this browser only (test mode). */
var ENDPOINT = 'https://script.google.com/macros/s/AKfycbw5Wr0UtWyZEEj7zvyQt7DETcAoKIGOj4-eyiNqQvpc9NYOf2BEJZs2vvoZdJT8xkPU/exec';
var LOCAL = 'rtm.local.v1';

var C = { bg:'#0B0B0B', line:'#F2F0EB', dim:'rgba(242,240,235,.45)', red:'#D7261E', redSoft:'rgba(215,38,30,.35)' };

/* ---------- geometry ---------- */
var MLAT = 110540;
function mlon(lat){ return 111320*Math.cos(lat*Math.PI/180); }
function Proj(lat0, lon0){ this.lat0=lat0; this.lon0=lon0; this.kx=mlon(lat0); }
Proj.prototype.fwd=function(lat,lon){ return [(lon-this.lon0)*this.kx, (this.lat0-lat)*MLAT]; };
Proj.prototype.inv=function(x,y){ return [this.lat0-y/MLAT, this.lon0+x/this.kx]; };

function distM(a,b){ var kx=mlon((a[0]+b[0])/2), dx=(a[1]-b[1])*kx, dy=(a[0]-b[0])*MLAT; return Math.sqrt(dx*dx+dy*dy); }
function lineLen(pts){ var s=0; for(var i=1;i<pts.length;i++) s+=distM(pts[i-1],pts[i]); return s; }

/* Ramer–Douglas–Peucker on screen points */
function simplify(pts, tol){
  if(pts.length<3) return pts.slice();
  var keep=new Array(pts.length).fill(false); keep[0]=keep[pts.length-1]=true;
  var st=[[0,pts.length-1]];
  while(st.length){
    var s=st.pop(), a=pts[s[0]], b=pts[s[1]], md=0, mi=-1;
    var dx=b[0]-a[0], dy=b[1]-a[1], L=dx*dx+dy*dy;
    for(var i=s[0]+1;i<s[1];i++){
      var p=pts[i], t=L?((p[0]-a[0])*dx+(p[1]-a[1])*dy)/L:0; t=Math.max(0,Math.min(1,t));
      var ex=a[0]+t*dx-p[0], ey=a[1]+t*dy-p[1], d=ex*ex+ey*ey;
      if(d>md){ md=d; mi=i; }
    }
    if(mi>0 && md>tol*tol){ keep[mi]=true; st.push([s[0],mi],[mi,s[1]]); }
  }
  return pts.filter(function(_,i){ return keep[i]; });
}

/* ---------- Palestine ---------- */
var PAL_CENTER=[31.45, 35.0];
var CITIES=[
  ['القدس',31.7683,35.2137],['حيفا',32.794,34.9896],['يافا',32.0504,34.7522],['عكا',32.9275,35.0758],
  ['الناصرة',32.6996,35.3035],['صفد',32.9646,35.496],['غزة',31.5017,34.4668],['نابلس',32.2211,35.2544],
  ['الخليل',31.5326,35.0998],['بئر السبع',31.2518,34.7913],['رام الله',31.9038,35.2042],['جنين',32.46,35.295],
  ['طولكرم',32.3104,35.0286],['أريحا',31.8611,35.4444],['باقة الغربية',32.4188,35.0436],['أم الفحم',32.5194,35.1531],
  ['اللد',31.9516,34.8953],['أم الرشراش',29.557,34.951]
];

/* ---------- OpenStreetMap: search + line-only base ---------- */
var BOX={w:34.2,s:29.45,e:35.9,n:33.35};
function inBox(lat,lon){ return lat>BOX.s&&lat<BOX.n&&lon>BOX.w&&lon<BOX.e; }
function withTimeout(url, opt, ms){
  var c=window.AbortController?new AbortController():null, t=c&&setTimeout(function(){ c.abort(); }, ms||20000);
  opt=opt||{}; if(c) opt.signal=c.signal;
  return fetch(url,opt).then(function(r){ clearTimeout(t); if(!r.ok) throw new Error('http '+r.status); return r.json(); }, function(e){ clearTimeout(t); throw e; });
}
function langOf(q){ return /[\u0590-\u05FF]/.test(q)?'he':(/[A-Za-z]/.test(q)&&!/[\u0600-\u06FF]/.test(q)?'en':'ar'); }
function nominatim(q){
  var lg=langOf(q);
  var u='https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&accept-language='+lg+','+(lg==='ar'?'he,en':'ar')+'&countrycodes=il,ps'
    +'&viewbox='+BOX.w+','+BOX.n+','+BOX.e+','+BOX.s+'&bounded=1&q='+encodeURIComponent(q);
  return withTimeout(u,{headers:{'Accept':'application/json'}},12000).then(function(a){
    return a.map(function(x){ return {name:x.display_name, short:(x.name||x.display_name.split(',')[0]), kind:x.type||'', lat:+x.lat, lon:+x.lon}; });
  }).catch(function(){ return []; });
}
function photon(q){
  var u='https://photon.komoot.io/api/?limit=8&lat=32.0&lon=35.0&q='+encodeURIComponent(q);
  return withTimeout(u,{},12000).then(function(j){
    return (j.features||[]).map(function(f){
      var p=f.properties||{}, c=f.geometry.coordinates;
      var parts=[p.name, p.street, p.city||p.town||p.village, p.county].filter(Boolean);
      return {name:parts.join('، '), short:p.name||p.street||'', kind:p.osm_value||'', lat:c[1], lon:c[0]};
    });
  }).catch(function(){ return []; });
}
function geocode(q){
  return Promise.all([nominatim(q), photon(q)]).then(function(r){
    var out=[], seen=[];
    r[0].concat(r[1]).forEach(function(x){
      if(!x.short||!inBox(x.lat,x.lon)) return;
      for(var i=0;i<seen.length;i++){ if(seen[i].short===x.short && Math.abs(seen[i].lat-x.lat)<.003 && Math.abs(seen[i].lon-x.lon)<.003) return; }
      seen.push(x); out.push(x);
    });
    return out.slice(0,10);
  });
}
function poiCat(t){
  var a=t.amenity, r=t.railway, pt=t.public_transport;
  if(t.highway==='bus_stop'||(pt&&t.bus==='yes')) return ['bus','محطة باص'];
  if(r==='train_station_entrance'||r==='subway_entrance'||t.entrance) return ['door','مدخل'];
  if(r==='station'||r==='halt'||pt==='station') return ['train','محطة قطار'];
  if(r==='tram_stop') return ['bus','محطة قطار خفيف'];
  if(a==='place_of_worship'){ var g=t.religion; return ['worship', g==='muslim'?'مسجد':g==='christian'?'كنيسة':g==='jewish'?'كنيس':'مكان عبادة']; }
  if(a==='school') return ['edu','مدرسة']; if(a==='kindergarten') return ['edu','روضة'];
  if(a==='college'||a==='university') return ['edu','كلية']; if(a==='library') return ['edu','مكتبة'];
  if(a==='hospital') return ['health','مستشفى']; if(a==='clinic'||a==='doctors') return ['health','عيادة']; if(a==='pharmacy') return ['health','صيدلية'];
  if(a==='police') return ['police','شرطة']; if(a==='parking') return ['parking','موقف سيارات'];
  if(a==='grave_yard'||t.landuse==='cemetery') return ['grave','مقبرة'];
  if(t.leisure==='park') return ['park','حديقة']; if(t.leisure==='playground') return ['park','ملعب أطفال'];
  if(t.leisure==='stadium'||t.leisure==='sports_centre') return ['park','ملعب'];
  if(a==='bank') return ['shop','بنك']; if(a==='fuel') return ['shop','محطة وقود']; if(a==='post_office') return ['shop','بريد'];
  if(a==='townhall') return ['civic','بلدية']; if(a==='community_centre') return ['civic','مركز جماهيري'];
  if(a==='marketplace') return ['shop','سوق']; if(t.shop==='supermarket') return ['shop','سوبرماركت']; if(t.shop==='mall') return ['shop','مجمّع تجاري']; if(t.shop==='bakery') return ['shop','مخبز'];
  return null;
}
/* small line icons, drawn centred on (x,y) */
function icon(c, cat, x, y){
  var r=5; c.save(); c.strokeStyle=C.line; c.fillStyle=C.bg; c.lineWidth=1.3; c.setLineDash([]);
  c.beginPath();
  if(cat==='bus'){ c.rect(x-r,y-r,2*r,2*r); c.fill(); c.stroke(); c.beginPath(); c.moveTo(x-r,y+1); c.lineTo(x+r,y+1); c.stroke(); }
  else if(cat==='train'){ c.arc(x,y,r+1,0,7); c.fill(); c.stroke(); c.beginPath(); c.moveTo(x-3,y-2); c.lineTo(x+3,y-2); c.moveTo(x,y-2); c.lineTo(x,y+4); c.stroke(); }
  else if(cat==='door'){ c.moveTo(x-r,y+r); c.lineTo(x-r,y-r); c.lineTo(x+r,y-r); c.lineTo(x+r,y+r); c.fill(); c.stroke(); c.beginPath(); c.arc(x+2,y+1,.9,0,7); c.fillStyle=C.line; c.fill(); }
  else if(cat==='worship'){ c.arc(x,y,r,.6,5.7); c.stroke(); }
  else if(cat==='edu'){ c.moveTo(x-r,y+r-1); c.lineTo(x,y-r); c.lineTo(x+r,y+r-1); c.closePath(); c.fill(); c.stroke(); }
  else if(cat==='health'){ c.moveTo(x-r,y); c.lineTo(x+r,y); c.moveTo(x,y-r); c.lineTo(x,y+r); c.lineWidth=2; c.stroke(); }
  else if(cat==='police'){ c.moveTo(x,y-r-1); c.lineTo(x+r,y); c.lineTo(x,y+r+1); c.lineTo(x-r,y); c.closePath(); c.fill(); c.stroke(); }
  else if(cat==='parking'){ c.rect(x-r,y-r,2*r,2*r); c.fill(); c.stroke(); c.fillStyle=C.line; c.font='bold 8px Raleway, Arial'; c.textAlign='center'; c.textBaseline='middle'; c.fillText('P',x,y+.5); }
  else if(cat==='grave'){ c.moveTo(x,y-r); c.lineTo(x,y+r); c.moveTo(x-3,y-1); c.lineTo(x+3,y-1); c.stroke(); }
  else if(cat==='park'){ c.setLineDash([1.5,2]); c.arc(x,y,r,0,7); c.stroke(); }
  else { c.arc(x,y,r-1,0,7); c.fill(); c.stroke(); }
  c.restore();
}
var POI_KEY=[['bus','مواصلات'],['train','قطار'],['door','مدخل'],['worship','عبادة'],['edu','تعليم'],['health','صحة'],['park','حديقة/ملعب'],['parking','موقف'],['grave','مقبرة']];

var OVERPASS=['https://overpass-api.de/api/interpreter','https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter','https://overpass.kumi.systems/api/interpreter'];
/* kind: 'roads' or 'buildings'. Loads a square around the point, tries several servers. */
function baseLines(lat,lon,r,kind){
  kind=kind||'roads';
  var key='rtm.base2.'+kind+'.'+lat.toFixed(4)+','+lon.toFixed(4)+','+r;
  try{ var c=sessionStorage.getItem(key); if(c) return Promise.resolve(JSON.parse(c)); }catch(e){}
  var dlat=r/110540, dlon=r/(111320*Math.cos(lat*Math.PI/180));
  var bb=(lat-dlat).toFixed(5)+','+(lon-dlon).toFixed(5)+','+(lat+dlat).toFixed(5)+','+(lon+dlon).toFixed(5);
  var sel, outq='out geom qt;';
  if(kind==='roads') sel='way["highway"]('+bb+');way["railway"~"^(rail|light_rail|tram|platform)$"]('+bb+');';
  else if(kind==='buildings') sel='way["building"]('+bb+');way["leisure"~"^(park|playground|pitch|garden)$"]('+bb+');way["place"="square"]('+bb+');'
      +'way["area"="yes"]["highway"="pedestrian"]('+bb+');way["amenity"~"^(parking|school|kindergarten)$"]('+bb+');way["landuse"~"^(cemetery|grass|recreation_ground)$"]('+bb+');';
  else { sel='node["highway"="bus_stop"]('+bb+');node["public_transport"~"^(platform|stop_position)$"]["bus"="yes"]('+bb+');'
      +'nwr["railway"~"^(station|halt|tram_stop|train_station_entrance|subway_entrance)$"]('+bb+');nwr["public_transport"="station"]('+bb+');'
      +'node["entrance"]["name"]('+bb+');node["entrance"~"^(main|yes)$"]["railway"]('+bb+');'
      +'nwr["amenity"~"^(school|kindergarten|college|university|place_of_worship|hospital|clinic|doctors|pharmacy|police|parking|bank|fuel|townhall|community_centre|marketplace|post_office|grave_yard|library)$"]('+bb+');'
      +'nwr["shop"~"^(supermarket|mall|bakery)$"]('+bb+');nwr["leisure"~"^(park|playground|stadium|sports_centre)$"]["name"]('+bb+');nwr["leisure"="playground"]('+bb+');'
      +'nwr["landuse"="cemetery"]('+bb+');';
    outq='out center qt;'; }
  var q='[out:json][timeout:25];('+sel+');'+outq;
  function tryAt(i){
    return withTimeout(OVERPASS[i]+'?data='+encodeURIComponent(q),{},kind==='roads'?20000:30000)
      .catch(function(e){ if(i+1<OVERPASS.length) return tryAt(i+1); throw e; });
  }
  return tryAt(0).then(function(j){
    var out=[];
    if(kind==='pois'){
      (j.elements||[]).forEach(function(el){
        var t=el.tags||{}, la=el.lat!=null?el.lat:(el.center&&el.center.lat), lo=el.lon!=null?el.lon:(el.center&&el.center.lon);
        if(la==null) return; var c=poiCat(t); if(!c) return;
        out.push({k:'p', c:c[0], t:(t['name:ar']||t.name||c[1]), p:[[+la.toFixed(6), +lo.toFixed(6)]]});
      });
      try{ sessionStorage.setItem(key, JSON.stringify(out)); }catch(e){}
      return out;
    }
    (j.elements||[]).forEach(function(el){
      if(!el.geometry) return;
      var t=el.tags||{}, k=t.building?'b':(t.railway&&!t.highway?(t.railway==='platform'?'f':'r'):(/^(motorway|trunk|primary|secondary)/.test(t.highway)?'H':(/^(footway|path|steps|cycleway|track|pedestrian)/.test(t.highway)?'f':'h')));
      if(kind==='buildings' && !t.building) k='a';
      var f={k:k, p:el.geometry.map(function(g){ return [+g.lat.toFixed(6), +g.lon.toFixed(6)]; })};
      var nm=t['name:ar']||t.name; if(nm && k!=='b') f.n=nm;
      out.push(f);
    });
    try{ sessionStorage.setItem(key, JSON.stringify(out)); }catch(e){}
    return out;
  });
}

/* ---------- drawing board ---------- */
function Board(canvas, o){
  this.cv=canvas; this.ctx=canvas.getContext('2d');
  this.proj=new Proj(o.lat, o.lon);
  this.cx=0; this.cy=0; this.mpp=o.mpp||1; this.minMpp=o.minMpp||.2; this.maxMpp=o.maxMpp||1e5;
  this.base=o.base||function(){}; this.strokes=o.strokes||[]; this.cur=null;
  this.mode='draw'; this.editable=o.editable!==false; this.onchange=o.onchange||function(){};
  this.width=o.width||3; this.color=o.color||C.red;
  var self=this; this.ptrs={};
  this.resize(); window.addEventListener('resize', function(){ self.resize(); });
  if(this.editable||o.pannable){
    canvas.style.touchAction='none';
    canvas.addEventListener('pointerdown', function(e){ self.down(e); });
    canvas.addEventListener('pointermove', function(e){ self.move(e); });
    ['pointerup','pointercancel','pointerleave'].forEach(function(n){ canvas.addEventListener(n, function(e){ self.up(e); }); });
    canvas.addEventListener('wheel', function(e){ e.preventDefault(); var r=canvas.getBoundingClientRect(); self.zoomAt(e.deltaY>0?1.15:1/1.15, e.clientX-r.left, e.clientY-r.top); }, {passive:false});
  }
}
Board.prototype.resize=function(){
  var r=this.cv.getBoundingClientRect(), d=window.devicePixelRatio||1;
  this.W=r.width; this.H=r.height; this.cv.width=Math.round(r.width*d); this.cv.height=Math.round(r.height*d);
  this.ctx.setTransform(d,0,0,d,0,0); this.render();
};
Board.prototype.toScreen=function(lat,lon){ var w=this.proj.fwd(lat,lon); return [(w[0]-this.cx)/this.mpp+this.W/2, (w[1]-this.cy)/this.mpp+this.H/2]; };
Board.prototype.toLL=function(sx,sy){ return this.proj.inv((sx-this.W/2)*this.mpp+this.cx, (sy-this.H/2)*this.mpp+this.cy); };
Board.prototype.fitRadius=function(m){ this.cx=0; this.cy=0; this.mpp=m/(Math.min(this.W,this.H)/2); this.render(); };
Board.prototype.fitBounds=function(s,w,n,e,pad){ /* south, west, north, east */
  var a=this.proj.fwd(n,w), b=this.proj.fwd(s,e); pad=pad||1.08;
  this.mpp=Math.max((b[0]-a[0])/this.W, (b[1]-a[1])/this.H)*pad; this.cx=(a[0]+b[0])/2; this.cy=(a[1]+b[1])/2; this.render();
};
Board.prototype.zoomAt=function(f, sx, sy){
  var ll=this.toLL(sx,sy), n=Math.max(this.minMpp, Math.min(this.maxMpp, this.mpp*f));
  this.mpp=n; var w=this.proj.fwd(ll[0],ll[1]); this.cx=w[0]-(sx-this.W/2)*n; this.cy=w[1]-(sy-this.H/2)*n; this.render();
};
Board.prototype.zoom=function(f){ this.zoomAt(f, this.W/2, this.H/2); };
Board.prototype.down=function(e){
  var r=this.cv.getBoundingClientRect(), p=[e.clientX-r.left, e.clientY-r.top];
  this.ptrs[e.pointerId]=p; this.cv.setPointerCapture && this.cv.setPointerCapture(e.pointerId);
  var n=Object.keys(this.ptrs).length;
  if(n===2){ this.cur=null; this.pinch=this.pinchState(); return; }
  if(this.mode==='draw' && this.editable){ this.cur=[p]; }
  else { this.drag={x:p[0], y:p[1], cx:this.cx, cy:this.cy}; }
};
Board.prototype.pinchState=function(){ var a=Object.values(this.ptrs); return {d:Math.hypot(a[0][0]-a[1][0],a[0][1]-a[1][1]), m:[(a[0][0]+a[1][0])/2,(a[0][1]+a[1][1])/2], mpp:this.mpp, cx:this.cx, cy:this.cy}; };
Board.prototype.move=function(e){
  if(!(e.pointerId in this.ptrs)) return;
  var r=this.cv.getBoundingClientRect(), p=[e.clientX-r.left, e.clientY-r.top]; this.ptrs[e.pointerId]=p;
  var a=Object.values(this.ptrs);
  if(a.length===2 && this.pinch){
    var d=Math.hypot(a[0][0]-a[1][0],a[0][1]-a[1][1]), m=[(a[0][0]+a[1][0])/2,(a[0][1]+a[1][1])/2], s=this.pinch;
    var n=Math.max(this.minMpp, Math.min(this.maxMpp, s.mpp*s.d/Math.max(d,1)));
    var wx=(s.m[0]-this.W/2)*s.mpp+s.cx, wy=(s.m[1]-this.H/2)*s.mpp+s.cy;
    this.mpp=n; this.cx=wx-(m[0]-this.W/2)*n; this.cy=wy-(m[1]-this.H/2)*n; this.render(); return;
  }
  if(this.cur){ var l=this.cur[this.cur.length-1]; if(Math.hypot(p[0]-l[0],p[1]-l[1])>2){ this.cur.push(p); this.render(); } }
  else if(this.drag){ this.cx=this.drag.cx-(p[0]-this.drag.x)*this.mpp; this.cy=this.drag.cy-(p[1]-this.drag.y)*this.mpp; this.render(); }
};
Board.prototype.up=function(e){
  if(!(e.pointerId in this.ptrs)) return;
  delete this.ptrs[e.pointerId];
  if(Object.keys(this.ptrs).length<2) this.pinch=null;
  if(this.cur){
    if(this.cur.length>1){
      var self=this, s=simplify(this.cur, this.straightTol||16).map(function(p){ var ll=self.toLL(p[0],p[1]); return [ll[0],ll[1]]; });
      this.strokes.push(s); this.onchange();
    }
    this.cur=null; this.render();
  }
  this.drag=null;
};
Board.prototype.undo=function(){ this.strokes.pop(); this.render(); this.onchange(); };
Board.prototype.clear=function(){ this.strokes=[]; this.render(); this.onchange(); };
Board.prototype.path=function(pts, close){
  var c=this.ctx; c.beginPath();
  for(var i=0;i<pts.length;i++){ var s=this.toScreen(pts[i][0],pts[i][1]); i?c.lineTo(s[0],s[1]):c.moveTo(s[0],s[1]); }
  if(close) c.closePath();
};
Board.prototype.render=function(){
  var c=this.ctx; if(!this.W) return;
  c.fillStyle=C.bg; c.fillRect(0,0,this.W,this.H);
  this.base(c, this);
  c.lineCap='round'; c.lineJoin='round';
  var self=this;
  this.strokes.forEach(function(s){ c.strokeStyle=s.color||self.color; c.lineWidth=s.width||self.width; self.path(s.pts||s); c.stroke(); });
  if(this.cur){ c.strokeStyle=this.color; c.lineWidth=this.width; c.beginPath(); this.cur.forEach(function(p,i){ i?c.lineTo(p[0],p[1]):c.moveTo(p[0],p[1]); }); c.stroke(); }
};

/* base painters */
function paintLines(lines, opts){
  opts=opts||{};
  return function(c, b){
    c.lineCap='round'; c.lineJoin='round';
    var pois=[], named={};
    /* photo when far, drawing when close: fade between ~0.8 and ~0.45 m per pixel */
    var hi=Math.max(.8, nativeMpp(b.proj.lat0)*.9), lo=hi*.55;
    var photo=(opts.sat&&opts.sat())?Math.max(0,Math.min(1,(b.mpp-lo)/(hi-lo))):0;
    if(photo>0) satellite(c,b,photo);
    var sat=photo>.5;
    lines.forEach(function(f){
      if(f.k==='p'){ pois.push(f); return; }
      if(f.k==='a'){
        b.path(f.p, true); if(!sat){ c.fillStyle='rgba(242,240,235,.05)'; c.fill(); }
        c.strokeStyle='rgba(242,240,235,.6)'; c.lineWidth=.9; c.setLineDash([4,3]); c.stroke(); c.setLineDash([]); return;
      }
      if(f.k==='B'){ c.strokeStyle='rgba(242,240,235,.32)'; c.lineWidth=.8; c.setLineDash([]); b.path(f.p,false); c.stroke(); return; }
      if(f.k==='b'){
        var ha=1-photo; if(ha<=0) return;
        b.path(f.p, true); c.fillStyle='rgba(242,240,235,'+(.13*ha)+')'; c.fill(); c.strokeStyle='rgba(242,240,235,'+(.55*ha)+')'; c.lineWidth=b.mpp<.4?1:.7; c.setLineDash([]); c.stroke(); return;
      }
      c.strokeStyle=f.k==='f'?C.dim:(sat?'rgba(242,240,235,.85)':C.line);
      c.lineWidth=f.k==='H'?2:(f.k==='h'?(sat?.9:1.1):(f.k==='r'?1.4:.7));
      c.setLineDash(f.k==='f'?[2,3]:(f.k==='r'?[7,3]:[]));
      b.path(f.p, false); c.stroke();
      if(f.n && f.k!=='f' && f.p.length>1){ (named[f.n]=named[f.n]||[]).push(f.p); }
    });
    c.setLineDash([]);
    if(opts.labels===false) return;
    var boxes=[];
    function free(x,y,w,h){ for(var i=0;i<boxes.length;i++){ var q=boxes[i]; if(x<q[0]+q[2]&&x+w>q[0]&&y<q[1]+q[3]&&y+h>q[1]) return false; } boxes.push([x,y,w,h]); return true; }
    function halo(t,x,y){ c.lineWidth=3.5; c.strokeStyle=C.bg; c.strokeText(t,x,y); c.fillText(t,x,y); }
    /* icons first so labels avoid them */
    var showPoiNames=b.mpp<(opts.poiMpp||2.4), showStreets=b.mpp<(opts.streetMpp||1.8);
    var pts=pois.map(function(f){ var s=b.toScreen(f.p[0][0],f.p[0][1]); return {f:f,x:s[0],y:s[1]}; })
      .filter(function(o){ return o.x>-20&&o.y>-20&&o.x<b.W+20&&o.y<b.H+20; });
    pts.forEach(function(o){ icon(c, o.f.c, o.x, o.y); boxes.push([o.x-6,o.y-6,12,12]); });
    c.font='11px Cairo, Arial, sans-serif'; c.textBaseline='middle';
    if(showStreets){
      c.fillStyle='rgba(242,240,235,.7)'; c.textAlign='center';
      Object.keys(named).forEach(function(n){
        var best=null;
        named[n].forEach(function(p){ for(var i=1;i<p.length;i++){
          var cl=clip(b.toScreen(p[i-1][0],p[i-1][1]), b.toScreen(p[i][0],p[i][1]), 10, 10, b.W-10, b.H-10); if(!cl) continue;
          var d=Math.hypot(cl[1][0]-cl[0][0],cl[1][1]-cl[0][1]); if(!best||d>best.d) best={a:cl[0],z:cl[1],d:d};
        } });
        var w=c.measureText(n).width; if(!best||best.d<w+10) return;
        var mx=(best.a[0]+best.z[0])/2, my=(best.a[1]+best.z[1])/2; if(mx<0||my<0||mx>b.W||my>b.H) return;
        if(!free(mx-w/2,my-7,w,14)) return;
        var ang=Math.atan2(best.z[1]-best.a[1], best.z[0]-best.a[0]); if(ang>Math.PI/2) ang-=Math.PI; if(ang<-Math.PI/2) ang+=Math.PI;
        c.save(); c.translate(mx,my); c.rotate(ang); halo(n,0,0); c.restore();
      });
    }
    if(showPoiNames){
      c.fillStyle=C.line; c.textAlign='right';
      pts.forEach(function(o){ var t=o.f.t, w=c.measureText(t).width; if(free(o.x-9-w,o.y-7,w,14)) halo(t,o.x-9,o.y); });
    }
  };
}
/* ---------- aerial photo tiles (Esri World Imagery), drawn grey and dark ---------- */
var TILE_URL='https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false';
var tiles={}, MAXZ=18;   /* lowered automatically when a level has no photo for this area */
function tx(lon,z){ return (lon+180)/360*Math.pow(2,z); }
function ty(lat,z){ var r=lat*Math.PI/180; return (1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*Math.pow(2,z); }
function tlon(x,z){ return x/Math.pow(2,z)*360-180; }
function tlat(y,z){ var n=Math.PI*(1-2*y/Math.pow(2,z)); return 180/Math.PI*Math.atan(.5*(Math.exp(n)-Math.exp(-n))); }
function nativeMpp(lat){ return 156543*Math.cos(lat*Math.PI/180)/Math.pow(2,MAXZ); }
function getTile(z,x,y,b){
  var k=z+'/'+y+'/'+x, t=tiles[k];
  if(!t){
    t=tiles[k]={im:new Image(), ok:false, bad:false};
    t.im.onload=function(){ t.ok=true; redraw(b); };
    t.im.onerror=function(){ t.bad=true; if(z<=MAXZ && z>12){ MAXZ=z-1; } redraw(b); };
    t.im.src=TILE_URL.replace('{z}',z).replace('{y}',y).replace('{x}',x);
  }
  return t;
}
function redraw(b){ if(!b._raf) b._raf=requestAnimationFrame(function(){ b._raf=0; b.render(); }); }
function satellite(c,b,alpha){
  var d=window.devicePixelRatio||1, lat=b.proj.lat0;
  var z=Math.ceil(Math.log2(156543*Math.cos(lat*Math.PI/180)/(b.mpp/Math.min(d,2))));
  z=Math.max(10, Math.min(MAXZ, z));
  var nw=b.toLL(0,0), se=b.toLL(b.W,b.H);
  var x0=Math.floor(tx(nw[1],z)), x1=Math.floor(tx(se[1],z)), y0=Math.floor(ty(nw[0],z)), y1=Math.floor(ty(se[0],z));
  if((x1-x0+1)*(y1-y0+1)>80) return;
  c.globalAlpha=alpha==null?1:alpha;
  for(var x=x0;x<=x1;x++) for(var y=y0;y<=y1;y++){
    var a=b.toScreen(tlat(y,z),tlon(x,z)), e=b.toScreen(tlat(y+1,z),tlon(x+1,z)), w=e[0]-a[0]+.6, h=e[1]-a[1]+.6;
    var t=getTile(z,x,y,b);
    if(t.ok){ c.drawImage(t.im, a[0], a[1], w, h); continue; }
    /* not there (yet): draw the part of a coarser photo that covers this square */
    for(var dz=1; dz<=6 && z-dz>=10; dz++){
      var s=Math.pow(2,dz), px=Math.floor(x/s), py=Math.floor(y/s), pt=getTile(z-dz,px,py,b);
      if(pt.ok){ var sz=256/s; c.drawImage(pt.im, (x-px*s)*sz, (y-py*s)*sz, sz, sz, a[0], a[1], w, h); break; }
      if(!pt.bad) break;
    }
  }
  c.globalAlpha=1;
  /* grey it, then darken, so it stays black / white / red */
  c.save(); c.globalCompositeOperation='saturation'; c.fillStyle='#000'; c.fillRect(0,0,b.W,b.H);
  c.globalCompositeOperation='source-over'; c.fillStyle='rgba(11,11,11,.5)'; c.fillRect(0,0,b.W,b.H); c.restore();
  c.save(); c.font='9px Raleway, Arial'; c.fillStyle='rgba(242,240,235,.5)'; c.textAlign='left'; c.textBaseline='bottom';
  c.fillText('Imagery © Esri · Map © OpenStreetMap', 6, b.H-4); c.restore();
}
function reverse(lat,lon){
  var en=window.RTM_LANG==='en', me=en?'My location':'موقعي الحالي';
  var u='https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&accept-language='+(en?'en':'ar')+'&lat='+lat+'&lon='+lon;
  return withTimeout(u,{headers:{'Accept':'application/json'}},10000).then(function(x){
    var a=x.address||{}, st=a.road||a.pedestrian||a.neighbourhood||x.name, town=a.city||a.town||a.village;
    return {short:[st,town].filter(Boolean).join(en?', ':'، ')||me, name:x.display_name||''};
  }).catch(function(){ return {short:me, name:''}; });
}

/* Liang–Barsky: part of segment a–z inside the rectangle, or null */
function clip(a,z,x0,y0,x1,y1){
  var t0=0,t1=1,dx=z[0]-a[0],dy=z[1]-a[1],P=[-dx,dx,-dy,dy],Q=[a[0]-x0,x1-a[0],a[1]-y0,y1-a[1]];
  for(var i=0;i<4;i++){ if(P[i]===0){ if(Q[i]<0) return null; } else { var r=Q[i]/P[i]; if(P[i]<0){ if(r>t1) return null; if(r>t0) t0=r; } else { if(r<t0) return null; if(r<t1) t1=r; } } }
  return [[a[0]+t0*dx,a[1]+t0*dy],[a[0]+t1*dx,a[1]+t1*dy]];
}
/* ---------- Palestine: towns, borders, roads, loaded by area ---------- */
function overpass(q, ms){
  function tryAt(i){
    return withTimeout(OVERPASS[i]+'?data='+encodeURIComponent(q),{},ms||30000)
      .catch(function(e){ if(i+1<OVERPASS.length) return tryAt(i+1); throw e; });
  }
  return tryAt(0);
}
var PLACES=null, placesState=0;
function loadPlaces(b){
  if(placesState) return; placesState=1;
  try{ var c=sessionStorage.getItem('rtm.places.v1'); if(c){ PLACES=JSON.parse(c); placesState=2; return; } }catch(e){}
  overpass('[out:json][timeout:40];node["place"~"^(city|town|village)$"]('+BOX.s+','+BOX.w+','+BOX.n+','+BOX.e+');out qt;', 45000).then(function(j){
    PLACES=(j.elements||[]).map(function(e){ var t=e.tags||{}; return {n:t['name:ar']||t.name, t:t.place, la:e.lat, lo:e.lon}; })
      .filter(function(p){ return p.n && inBox(p.la,p.lo); });
    var rank={city:0,town:1,village:2}; PLACES.sort(function(a,b){ return rank[a.t]-rank[b.t]; });
    placesState=2; try{ sessionStorage.setItem('rtm.places.v1', JSON.stringify(PLACES)); }catch(e){}
    redraw(b);
  }).catch(function(){ placesState=0; });
}
var CELL={}, cellQueue=[], cellBusy=false;
var CELL_KINDS={
  pbound:{deg:.25, sel:function(bb){ return 'rel["boundary"="administrative"]["admin_level"="8"]('+bb+');'; }, out:'out geom qt;'},
  pmain:{deg:.25, sel:function(bb){ return 'way["highway"~"^(motorway|trunk|primary|secondary)$"]('+bb+');'; }, out:'out geom qt;'},
  pminor:{deg:.04, sel:function(bb){ return 'way["highway"~"^(tertiary|residential|unclassified|living_street)$"]('+bb+');'; }, out:'out geom qt;'},
  pmajor:{deg:.25, sel:function(bb){ return 'nwr["railway"="station"]('+bb+');nwr["amenity"~"^(hospital|university|college|townhall)$"]('+bb+');nwr["leisure"="stadium"]('+bb+');'; }, out:'out center qt;'}
};
function parseCell(kind, j){
  var out=[];
  (j.elements||[]).forEach(function(el){
    var t=el.tags||{};
    if(kind==='pbound'){
      (el.members||[]).forEach(function(m){ if(m.type==='way'&&m.geometry) out.push({k:'B', id:m.ref, p:m.geometry.filter(Boolean).map(function(g){ return [+g.lat.toFixed(5), +g.lon.toFixed(5)]; })}); });
      return;
    }
    if(kind==='pmajor'){
      var la=el.lat!=null?el.lat:(el.center&&el.center.lat), lo=el.lon!=null?el.lon:(el.center&&el.center.lon), c=poiCat(t);
      if(la!=null&&c) out.push({k:'p', c:c[0], t:t['name:ar']||t.name||c[1], p:[[la,lo]]}); return;
    }
    if(!el.geometry) return;
    var f={k:/^(motorway|trunk|primary)/.test(t.highway)?'H':'h', p:el.geometry.map(function(g){ return [+g.lat.toFixed(5), +g.lon.toFixed(5)]; })};
    var nm=t['name:ar']||t.name; if(nm) f.n=nm; out.push(f);
  });
  if(kind==='pbound'){ var seen={}; out=out.filter(function(f){ if(seen[f.id]) return false; seen[f.id]=1; return true; }); }
  return out;
}
function pumpCells(){
  if(cellBusy||!cellQueue.length) return; cellBusy=true;
  var job=cellQueue.shift(), K=CELL_KINDS[job.kind], d=K.deg;
  var bb=(job.y*d).toFixed(3)+','+(job.x*d).toFixed(3)+','+((job.y+1)*d).toFixed(3)+','+((job.x+1)*d).toFixed(3);
  overpass('[out:json][timeout:40];('+K.sel(bb)+');'+K.out, 45000).then(function(j){
    CELL[job.key]={ok:true, data:parseCell(job.kind,j)};
  }).catch(function(){ CELL[job.key]={bad:true, data:[]}; })
    .then(function(){ cellBusy=false; job.boards.forEach(redraw); setTimeout(pumpCells, 300); });
}
function cells(b, kind){
  var d=CELL_KINDS[kind].deg, nw=b.toLL(0,0), se=b.toLL(b.W,b.H);
  var x0=Math.floor(Math.max(BOX.w,nw[1])/d), x1=Math.floor(Math.min(BOX.e,se[1])/d), y0=Math.floor(Math.max(BOX.s,se[0])/d), y1=Math.floor(Math.min(BOX.n,nw[0])/d);
  if((x1-x0+1)*(y1-y0+1)>16) return [];
  var out=[];
  for(var x=x0;x<=x1;x++) for(var y=y0;y<=y1;y++){
    var key=kind+':'+x+':'+y, c=CELL[key];
    if(!c){ CELL[key]={loading:true, data:[], boards:[b]}; cellQueue.push({kind:kind,x:x,y:y,key:key,boards:[b]}); pumpCells(); continue; }
    if(c.loading){ if(c.boards&&c.boards.indexOf(b)<0) c.boards.push(b); continue; }
    out=out.concat(c.data);
  }
  return out;
}
function paintPalestine(opts){
  opts=opts||{};
  function ll(a){ return a.map(function(p){ return [p[1],p[0]]; }); }
  var outline=ll(PALESTINE.outline), wb=ll(PALESTINE.westbank), gz=ll(PALESTINE.gaza);
  return function(c, b){
    loadPlaces(b);
    c.lineJoin='round';
    var feats=[];
    if(b.mpp<150) feats=feats.concat(cells(b,'pbound'));
    if(b.mpp<120) feats=feats.concat(cells(b,'pmain'));
    if(b.mpp<6) feats=feats.concat(cells(b,'pminor'));
    if(b.mpp<25) feats=feats.concat(cells(b,'pmajor'));
    paintLines(feats, {streetMpp:30, poiMpp:25})(c,b);
    c.strokeStyle=C.line; c.lineWidth=1.6; c.setLineDash([]); b.path(outline,true); c.stroke();
    c.lineWidth=1.1; c.setLineDash([6,5]); b.path(wb,true); c.stroke(); b.path(gz,true); c.stroke(); c.setLineDash([]);
    /* town and village names, more as you zoom in */
    var list=PLACES||CITIES.map(function(t){ return {n:t[0], t:'city', la:t[1], lo:t[2]}; });
    var boxes=[], n=0; c.textAlign='center'; c.textBaseline='bottom';
    for(var i=0;i<list.length && n<400;i++){
      var p=list[i];
      if(p.t==='town'&&b.mpp>260) continue; if(p.t==='village'&&b.mpp>80) continue;
      var s=b.toScreen(p.la,p.lo); if(s[0]<-40||s[1]<-20||s[0]>b.W+40||s[1]>b.H+20) continue;
      var fs=p.t==='city'?13:(p.t==='town'?12:11);
      c.font=(p.t==='city'?'600 ':'')+fs+'px Cairo, Arial, sans-serif';
      var w=c.measureText(p.n).width, bx=[s[0]-w/2-2, s[1]-fs-6, w+4, fs+8], hit=false;
      for(var k=0;k<boxes.length;k++){ var q=boxes[k]; if(bx[0]<q[0]+q[2]&&bx[0]+bx[2]>q[0]&&bx[1]<q[1]+q[3]&&bx[1]+bx[3]>q[1]){ hit=true; break; } }
      if(hit) continue; boxes.push(bx); n++;
      c.fillStyle=p.t==='village'?C.dim:C.line; c.beginPath(); c.arc(s[0],s[1],p.t==='city'?2.2:1.5,0,7); c.fill();
      c.lineWidth=3; c.strokeStyle=C.bg; c.strokeText(p.n, s[0], s[1]-4); c.fillText(p.n, s[0], s[1]-4);
    }
    c.textBaseline='alphabetic';
    (opts.dots||[]).forEach(function(d){ var s=b.toScreen(d[0],d[1]); c.strokeStyle=C.line; c.lineWidth=1.5; c.beginPath(); c.arc(s[0],s[1],4,0,7); c.stroke(); });
  };
}

/* ---------- storage ---------- */
function localAll(){ try{ return JSON.parse(localStorage.getItem(LOCAL)||'[]'); }catch(e){ return []; } }
function send(entry){
  if(!ENDPOINT){ var a=localAll(); a.push(Object.assign({ts:new Date().toISOString()}, entry)); localStorage.setItem(LOCAL, JSON.stringify(a)); return Promise.resolve({ok:true, local:true}); }
  return fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(entry)}).then(function(r){ return r.json(); });
}
function all(key){
  if(!ENDPOINT) return Promise.resolve({rows:localAll().map(function(x){ return {ts:x.ts, data:JSON.stringify(x)}; }), local:true});
  return fetch(ENDPOINT+'?key='+encodeURIComponent(key||'')).then(function(r){ return r.json(); });
}
function remove(key, ids){
  if(!ENDPOINT){ var a=localAll().filter(function(x){ return ids.indexOf(x.id)<0; }); localStorage.setItem(LOCAL, JSON.stringify(a)); return Promise.resolve({ok:true}); }
  return fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action:'delete',key:key,ids:ids})}).then(function(r){ return r.json(); });
}

/* the town around a point: [south, north, west, east] */
function townBox(lat, lon){
  var u='https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&lat='+lat+'&lon='+lon;
  return withTimeout(u,{headers:{'Accept':'application/json'}},10000).then(function(x){ var b=(x.boundingbox||[]).map(Number); return b.length===4&&b.every(isFinite)&&(b[1]-b[0])<0.5?b:null; }).catch(function(){ return null; });
}
window.RTM={townBox:townBox, C:C, Proj:Proj, distM:distM, lineLen:lineLen, Board:Board, geocode:geocode, reverse:reverse, baseLines:baseLines,
  paintLines:paintLines, paintPalestine:paintPalestine, icon:icon, POI_KEY:POI_KEY, PAL_CENTER:PAL_CENTER, CITIES:CITIES,
  send:send, all:all, remove:remove, local:function(){ return !ENDPOINT; }};
})();
