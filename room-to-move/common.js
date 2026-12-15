/* Room to move? — shared code for the participant page and the admin page. */
(function(){
'use strict';

/* Paste the Google Apps Script Web app URL here after deploying Code.gs.
   While it is empty, the site saves to this browser only (test mode). */
var ENDPOINT = '';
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
function nominatim(q){
  var u='https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&accept-language=ar&countrycodes=il,ps'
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
var OVERPASS=['https://overpass-api.de/api/interpreter','https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter','https://overpass.kumi.systems/api/interpreter'];
/* kind: 'roads' or 'buildings'. Loads a square around the point, tries several servers. */
function baseLines(lat,lon,r,kind){
  kind=kind||'roads';
  var key='rtm.base2.'+kind+'.'+lat.toFixed(4)+','+lon.toFixed(4)+','+r;
  try{ var c=sessionStorage.getItem(key); if(c) return Promise.resolve(JSON.parse(c)); }catch(e){}
  var dlat=r/110540, dlon=r/(111320*Math.cos(lat*Math.PI/180));
  var bb=(lat-dlat).toFixed(5)+','+(lon-dlon).toFixed(5)+','+(lat+dlat).toFixed(5)+','+(lon+dlon).toFixed(5);
  var sel=kind==='roads'?'way["highway"]('+bb+');':'way["building"]('+bb+');';
  var q='[out:json][timeout:25];('+sel+');out geom qt;';
  function tryAt(i){
    return withTimeout(OVERPASS[i]+'?data='+encodeURIComponent(q),{},kind==='roads'?20000:30000)
      .catch(function(e){ if(i+1<OVERPASS.length) return tryAt(i+1); throw e; });
  }
  return tryAt(0).then(function(j){
    var out=[];
    (j.elements||[]).forEach(function(el){
      if(!el.geometry) return;
      var t=el.tags||{}, k=t.building?'b':(/^(motorway|trunk|primary|secondary)/.test(t.highway)?'H':(/^(footway|path|steps|cycleway|track)/.test(t.highway)?'f':'h'));
      out.push({k:k, p:el.geometry.map(function(g){ return [+g.lat.toFixed(6), +g.lon.toFixed(6)]; })});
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
      var self=this, s=simplify(this.cur, 1.5).map(function(p){ var ll=self.toLL(p[0],p[1]); return [ll[0],ll[1]]; });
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
function paintLines(lines){
  return function(c, b){
    c.lineCap='round'; c.lineJoin='round';
    lines.forEach(function(f){
      c.strokeStyle=(f.k==='b'||f.k==='f')?C.dim:C.line;
      c.lineWidth=f.k==='H'?2:(f.k==='h'?1.1:.7);
      if(f.k==='f') c.setLineDash([2,3]); else c.setLineDash([]);
      b.path(f.p, f.k==='b'); c.stroke();
    });
    c.setLineDash([]);
  };
}
function paintPalestine(opts){
  opts=opts||{};
  function ll(a){ return a.map(function(p){ return [p[1],p[0]]; }); }
  var outline=ll(PALESTINE.outline), wb=ll(PALESTINE.westbank), gz=ll(PALESTINE.gaza);
  return function(c, b){
    c.lineJoin='round';
    c.strokeStyle=C.line; c.lineWidth=1.6; c.setLineDash([]); b.path(outline,true); c.stroke();
    c.lineWidth=1.1; c.setLineDash([6,5]); b.path(wb,true); c.stroke(); b.path(gz,true); c.stroke(); c.setLineDash([]);
    c.fillStyle=C.dim; c.font='12px Cairo, Arial, sans-serif'; c.textAlign='center';
    var showNames=b.mpp<520;
    CITIES.forEach(function(t){ var s=b.toScreen(t[1],t[2]); c.beginPath(); c.arc(s[0],s[1],1.6,0,7); c.fill(); if(showNames) c.fillText(t[0], s[0], s[1]-6); });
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

window.RTM={C:C, Proj:Proj, distM:distM, lineLen:lineLen, Board:Board, geocode:geocode, baseLines:baseLines,
  paintLines:paintLines, paintPalestine:paintPalestine, PAL_CENTER:PAL_CENTER, CITIES:CITIES,
  send:send, all:all, remove:remove, local:function(){ return !ENDPOINT; }};
})();
