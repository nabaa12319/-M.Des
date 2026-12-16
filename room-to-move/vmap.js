/* Room to move? — vector map (MapLibre + OpenFreeMap tiles), black / white / red,
   with red straight "fear lines" drawn on top. Needs common.js and palestine.js. */
(function(){
'use strict';
var C=RTM.C;
var LIBERTY='https://tiles.openfreemap.org/styles/liberty';
var FONT=['Noto Sans Regular'];
var NAME=['coalesce',['get','name:ar'],['get','name']];

try{ maplibregl.setRTLTextPlugin(new URL('lib/mapbox-gl-rtl-text.js', location.href).href, true); }catch(e){}

/* Extra houses where OpenStreetMap has none: Overture Maps (OSM + Esri + Microsoft + Google outlines),
   then the Google–Microsoft Open Buildings file on Source Cooperative. The first one that answers is used. */
var OVB_URLS=window.__OVB_URLS||[
  'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/2026-11-18.0/buildings.pmtiles',
  'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/2026-10-21.0/buildings.pmtiles',
  'https://data.source.coop/vida/google-microsoft-open-buildings/pmtiles/go_ms_building_footprints.pmtiles',
  'https://overturemaps-tiles-us-west-2-beta.s3.amazonaws.com/2025-06-25/buildings.pmtiles'
];
var protocol=null;
try{ if(window.pmtiles){ protocol=new pmtiles.Protocol(); maplibregl.addProtocol('pmtiles', protocol.tile); } }catch(e){ protocol=null; }
function latestOverture(){
  if(window.__OVB_URLS) return Promise.resolve(null);
  return Promise.race([
    fetch('https://stac.overturemaps.org/catalog.json').then(function(r){ return r.json(); }).then(function(j){
      return j.latest?'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/'+j.latest+'/buildings.pmtiles':null; }),
    new Promise(function(res){ setTimeout(function(){ res(null); }, 4000); })
  ]).catch(function(){ return null; });
}
function findBuildings(){
  if(!protocol) return Promise.resolve(null);
  return latestOverture().then(function(first){
    var list=(first?[first]:[]).concat(OVB_URLS), i=0;
    function next(){
      if(i>=list.length){ window.RTM_BUILDINGS='none'; return null; }
      var u=list[i++], p=new pmtiles.PMTiles(u);
      var t=new Promise(function(_,rej){ setTimeout(function(){ rej('timeout'); }, 8000); });
      return Promise.race([p.getHeader().then(function(){ return p.getMetadata(); }), t]).then(function(md){
        var ls=(md&&md.vector_layers)||[], layer=null;
        ls.forEach(function(l){ if(!layer && /^building/.test(l.id) && !/part/.test(l.id)) layer=l.id; });
        if(!layer&&ls.length) layer=ls[0].id;
        protocol.add(p); window.RTM_BUILDINGS=u+' · '+(layer||'building');
        return {url:u, layer:layer||'building'};
      }, next);
    }
    return next();
  });
}
var stylePromise=null;
function baseStyle(){
  if(stylePromise) return stylePromise;
  var ovb=findBuildings();
  stylePromise=fetch(LIBERTY).then(function(r){ return r.json(); }).then(function(s){
    var src=null; Object.keys(s.sources||{}).forEach(function(k){ var v=s.sources[k]; if(v.type==='vector'&&!src) src=v; });
    /* use the exact font names the OpenFreeMap style uses, so labels (and tiles) load */
    (s.layers||[]).some(function(l){ var f=l.layout&&l.layout['text-font']; if(Array.isArray(f)&&typeof f[0]==='string'){ FONT=[f[0]]; return true; } return false; });
    var srcKey=null; Object.keys(s.sources||{}).forEach(function(k){ if(s.sources[k]===src) srcKey=k; });
    return {src:src, glyphs:s.glyphs, lib:{layers:s.layers||[], srcKey:srcKey, sprite:s.sprite}};
  }).catch(function(){
    return {src:{type:'vector', url:'https://tiles.openfreemap.org/planet'}, glyphs:'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf'};
  }).then(function(bs){ return ovb.then(function(u){ bs.ovb=u; return bs; }); });
  return stylePromise;
}

function layers(kind, ovb){
  var L=[];
  L.push({id:'bg', type:'background', paint:{'background-color':C.bg}});
  L.push({id:'sat', type:'raster', source:'sat', layout:{visibility:'none'},
    paint:{'raster-saturation':-1, 'raster-brightness-max':.5, 'raster-contrast':.1,
      'raster-opacity':['interpolate',['linear'],['zoom'],16.3,1,17.3,0]}});
  L.push({id:'water', type:'fill', source:'omt', 'source-layer':'water', paint:{'fill-color':'#1A1A1A'}});
  /* public / enclosed spaces: parks, squares, schoolyards, cemeteries… */
  L.push({id:'park', type:'line', source:'omt', 'source-layer':'park', minzoom:12, paint:{'line-color':'rgba(242,240,235,.55)','line-width':.9,'line-dasharray':[3,2]}});
  L.push({id:'public', type:'line', source:'omt', 'source-layer':'landuse', minzoom:13,
    filter:['in',['get','class'],['literal',['cemetery','school','kindergarten','university','college','hospital','stadium','pitch','playground','square','grass','recreation_ground','parking']]],
    paint:{'line-color':'rgba(242,240,235,.55)','line-width':.9,'line-dasharray':[3,2]}});
  L.push({id:'public-lc', type:'line', source:'omt', 'source-layer':'landcover', minzoom:14,
    filter:['in',['get','class'],['literal',['grass']]], paint:{'line-color':'rgba(242,240,235,.3)','line-width':.7,'line-dasharray':[2,2]}});
  /* houses: only when zoomed in */
  var HZ=kind==='pal'?15:16;
  L.push({id:'bld-fill', type:'fill', source:'omt', 'source-layer':'building', minzoom:HZ, paint:{'fill-color':'rgba(242,240,235,0)'}});
  L.push({id:'bld-line', type:'line', source:'omt', 'source-layer':'building', minzoom:HZ,
    paint:{'line-color':'rgba(242,240,235,.85)','line-width':['interpolate',['linear'],['zoom'],15,.5,16,.9,18,1.6]}});
  if(ovb){
    L.push({id:'ob-line', type:'line', source:'ovb', 'source-layer':ovb.layer, minzoom:HZ,
      paint:{'line-color':'rgba(242,240,235,.85)','line-width':['interpolate',['linear'],['zoom'],15,.5,16,.9,18,1.6]}});
  }
  /* town borders: dashed */
  L.push({id:'bnd-local', type:'line', source:'omt', 'source-layer':'boundary', minzoom:8,
    filter:['all',['>=',['to-number',['get','admin_level']],7],['!=',['get','maritime'],1]],
    paint:{'line-color':'rgba(242,240,235,.45)','line-width':['interpolate',['linear'],['zoom'],8,.6,14,1.3],'line-dasharray':[4,3]}});
  /* roads: one line from far, two lines (the street's edges) when close */
  var MINOR=['in',['get','class'],['literal',['minor','service','tertiary']]], MAJOR=['in',['get','class'],['literal',['motorway','trunk','primary','secondary']]];
  L.push({id:'path', type:'line', source:'omt', 'source-layer':'transportation', minzoom:15,
    filter:['in',['get','class'],['literal',['path','track']]], paint:{'line-color':'rgba(242,240,235,.45)','line-width':.8,'line-dasharray':[1,2]}});
  L.push({id:'rail', type:'line', source:'omt', 'source-layer':'transportation', minzoom:kind==='pal'?9:0,
    filter:['in',['get','class'],['literal',['rail','transit']]], paint:{'line-color':C.line,'line-width':1.2,'line-dasharray':[5,3]}});
  L.push({id:'minor', type:'line', source:'omt', 'source-layer':'transportation', minzoom:kind==='pal'?13:12, filter:MINOR,
    layout:{'line-cap':'round','line-join':'round'},
    paint:{'line-color':C.line,'line-width':['interpolate',['linear'],['zoom'],12,.3,15,1,15.6,5,17,9,18,15,19,26]}});
  L.push({id:'major', type:'line', source:'omt', 'source-layer':'transportation', minzoom:kind==='pal'?10:0, filter:MAJOR,
    layout:{'line-cap':'round','line-join':'round'},
    paint:{'line-color':C.line,'line-width':['interpolate',['linear'],['zoom'],7,.5,12,1.2,15,2,15.6,8,17,14,18,22,19,36]}});
  L.push({id:'minor-in', type:'line', source:'omt', 'source-layer':'transportation', minzoom:15.4, filter:MINOR,
    layout:{'line-cap':'round','line-join':'round'},
    paint:{'line-color':C.bg,'line-width':['interpolate',['linear'],['zoom'],15.4,0,15.6,3,17,6.8,18,12.4,19,23]}});
  L.push({id:'major-in', type:'line', source:'omt', 'source-layer':'transportation', minzoom:15.4, filter:MAJOR,
    layout:{'line-cap':'round','line-join':'round'},
    paint:{'line-color':C.bg,'line-width':['interpolate',['linear'],['zoom'],15.4,0,15.6,6,17,11.6,18,19.4,19,33]}});
  if(kind==='pal'){
    L.push({id:'pal-case', type:'line', source:'pal', paint:{'line-color':'#111','line-width':4,'line-opacity':.85}});
    L.push({id:'pal-out', type:'line', source:'pal', filter:['==',['get','k'],'out'], paint:{'line-color':C.line,'line-width':1.8}});
    L.push({id:'pal-green', type:'line', source:'pal', filter:['==',['get','k'],'green'], paint:{'line-color':C.line,'line-width':1.2,'line-dasharray':[4,3]}});
  }
  /* names */
  L.push({id:'road-name', type:'symbol', source:'omt', 'source-layer':'transportation_name', minzoom:kind==='pal'?13:14,
    layout:{'symbol-placement':'line','text-field':NAME,'text-font':FONT,'text-size':11,'text-max-angle':30},
    paint:{'text-color':'rgba(242,240,235,.75)','text-halo-color':C.bg,'text-halo-width':1.6}});
  L.push({id:'place-hood', type:'symbol', source:'omt', 'source-layer':'place',
    filter:['in',['get','class'],['literal',['suburb','neighbourhood','quarter']]], minzoom:13.5,
    layout:{'text-field':NAME,'text-font':FONT,'text-size':12,'text-letter-spacing':.05},
    paint:{'text-color':'rgba(242,240,235,.6)','text-halo-color':C.bg,'text-halo-width':1.6}});
  L.push({id:'place-small', type:'symbol', source:'omt', 'source-layer':'place',
    filter:['in',['get','class'],['literal',['village','hamlet']]], minzoom:9.5,
    layout:{'text-field':NAME,'text-font':FONT,'text-size':['interpolate',['linear'],['zoom'],10,10,15,13]},
    paint:{'text-color':'rgba(242,240,235,.7)','text-halo-color':C.bg,'text-halo-width':1.6}});
  L.push({id:'place-big', type:'symbol', source:'omt', 'source-layer':'place',
    filter:['in',['get','class'],['literal',['city','town']]],
    layout:{'text-field':NAME,'text-font':FONT,'text-size':['interpolate',['linear'],['zoom'],6,11,12,15]},
    paint:{'text-color':C.line,'text-halo-color':C.bg,'text-halo-width':1.8}});
  /* landmarks: invisible here, drawn as our own line icons on the overlay */
  L.push({id:'poi-q', type:'circle', source:'omt', 'source-layer':'poi', minzoom:kind==='pal'?12:14.5, paint:{'circle-radius':1,'circle-opacity':0}});
  L.push({id:'dots-case', type:'circle', source:'dots', paint:{'circle-radius':5,'circle-color':'rgba(0,0,0,0)','circle-stroke-color':'#111','circle-stroke-width':4}});
  L.push({id:'dots', type:'circle', source:'dots', paint:{'circle-radius':5,'circle-color':'rgba(0,0,0,0)','circle-stroke-color':C.line,'circle-stroke-width':1.6}});
  L.push({id:'mine', type:'line', source:'mine', layout:{'line-cap':'round','line-join':'round'}, paint:{'line-color':C.red,'line-width':3.2}});
  return L;
}

function palGeo(){
  function ring(a){ return a.slice(); }
  return {type:'FeatureCollection', features:[
    {type:'Feature', properties:{k:'out'}, geometry:{type:'LineString', coordinates:ring(PALESTINE.outline)}},
    {type:'Feature', properties:{k:'green'}, geometry:{type:'LineString', coordinates:ring(PALESTINE.westbank)}},
    {type:'Feature', properties:{k:'green'}, geometry:{type:'LineString', coordinates:ring(PALESTINE.gaza)}}
  ]};
}

/* OpenMapTiles poi class -> our icon + Arabic word */
function poiOf(p){
  var c=p.class, s=p.subclass||'';
  if(s==='train_station_entrance'||s==='subway_entrance'||c==='entrance') return ['door','مدخل'];
  if(c==='bus'||s==='bus_stop'||s==='bus_station') return ['bus','محطة باص'];
  if(c==='railway'||s==='station'||s==='halt') return ['train','محطة قطار'];
  if(c==='place_of_worship'){ return ['worship', s==='mosque'||p.religion==='muslim'?'مسجد':(p.religion==='christian'?'كنيسة':(p.religion==='jewish'?'كنيس':'مكان عبادة'))]; }
  if(c==='school'||s==='school') return ['edu','مدرسة']; if(s==='kindergarten') return ['edu','روضة'];
  if(c==='college'||s==='university'||s==='college') return ['edu','كلية']; if(c==='library') return ['edu','مكتبة'];
  if(c==='hospital') return ['health','مستشفى']; if(c==='doctors'||s==='clinic') return ['health','عيادة']; if(c==='pharmacy') return ['health','صيدلية'];
  if(c==='police') return ['police','شرطة']; if(c==='parking') return ['parking','موقف سيارات'];
  if(c==='cemetery'||s==='grave_yard') return ['grave','مقبرة'];
  if(c==='park') return ['park','حديقة']; if(s==='playground'||c==='playground') return ['park','ملعب أطفال']; if(c==='stadium'||c==='pitch') return ['park','ملعب'];
  if(c==='town_hall') return ['civic','بلدية']; if(s==='community_centre') return ['civic','مركز جماهيري'];
  if(c==='bank') return ['shop','بنك']; if(c==='fuel') return ['shop','محطة وقود']; if(c==='post') return ['shop','بريد'];
  if(c==='grocery'||s==='supermarket') return ['shop','سوبرماركت'];
  return null;
}

function simplify(pts, tol){
  if(pts.length<3) return pts.slice();
  var keep=new Array(pts.length).fill(false); keep[0]=keep[pts.length-1]=true; var st=[[0,pts.length-1]];
  while(st.length){ var s=st.pop(), a=pts[s[0]], b=pts[s[1]], md=0, mi=-1, dx=b[0]-a[0], dy=b[1]-a[1], L=dx*dx+dy*dy;
    for(var i=s[0]+1;i<s[1];i++){ var p=pts[i], t=L?((p[0]-a[0])*dx+(p[1]-a[1])*dy)/L:0; t=Math.max(0,Math.min(1,t)); var ex=a[0]+t*dx-p[0], ey=a[1]+t*dy-p[1], d=ex*ex+ey*ey; if(d>md){ md=d; mi=i; } }
    if(mi>0&&md>tol*tol){ keep[mi]=true; st.push([s[0],mi],[mi,s[1]]); } }
  return pts.filter(function(_,i){ return keep[i]; });
}

function VMap(el, o){
  var self=this; o=o||{};
  this.el=el; this.kind=o.kind||'close'; this.strokes=[]; this.mode='pan'; this.onchange=o.onchange||function(){};
  this.sat=false; this.look=o.look||'auto'; this.houses=o.houses!==false; this.ready=false; this.dotList=o.dots||[];
  if(getComputedStyle(el).position==='static') el.style.position='relative';
  var mapDiv=document.createElement('div'); mapDiv.style.cssText='position:absolute;inset:0'; el.appendChild(mapDiv);
  var ov=this.ov=document.createElement('canvas'); ov.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none'; el.appendChild(ov);
  this.whenReady=baseStyle().then(function(bs){
    var style={version:8, glyphs:bs.glyphs, sources:{
      omt:bs.src,
      sat:{type:'raster', tiles:['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize:256, maxzoom:16, attribution:'Imagery © Esri'},
      mine:{type:'geojson', data:{type:'FeatureCollection', features:[]}},
      dots:{type:'geojson', data:{type:'FeatureCollection', features:[]}},
      pal:{type:'geojson', data:self.kind==='pal'?palGeo():{type:'FeatureCollection', features:[]}}
    }, layers:layers(self.kind, bs.ovb)};
    /* the ordinary map (OpenFreeMap "Liberty"), shown as it is, with Arabic names where they exist */
    self.libIds=[]; self.ranges={};
    if(bs.lib&&bs.lib.srcKey){
      if(bs.lib.sprite) style.sprite=bs.lib.sprite;
      var libL=[];
      bs.lib.layers.forEach(function(l){
        if(l.type!=='background' && l.source!==bs.lib.srcKey) return;
        var c=JSON.parse(JSON.stringify(l)); c.id='lib-'+l.id; if(c.source) c.source='omt';
        if(c.type==='symbol' && c.layout && c.layout['text-field']) c.layout['text-field']=NAME;
        libL.push(c); self.libIds.push(c.id);
      });
      style.layers.splice(1,0,...libL);
    }
    self.drawIds=[];
    style.layers.forEach(function(l){
      self.ranges[l.id]=[l.minzoom||0, l.maxzoom||24];
      if(l.id.indexOf('lib-')!==0 && ['bg','sat','pal-case','pal-out','pal-green','dots-case','dots','mine','poi-q'].indexOf(l.id)<0) self.drawIds.push(l.id);
    });
    if(bs.ovb){ style.sources.ovb={type:'vector', url:'pmtiles://'+bs.ovb.url, attribution:/source\.coop/.test(bs.ovb.url)?'Buildings © Google, Microsoft (VIDA)':'Buildings © Overture Maps Foundation'}; }
    self.hasOvb=!!bs.ovb;
    var m=self.map=new maplibregl.Map({container:mapDiv, style:style, center:[o.lon||35, o.lat||31.5], zoom:o.zoom||8,
      maxZoom:19, minZoom:self.kind==='pal'?6:12, dragRotate:false, pitchWithRotate:false, touchPitch:false, attributionControl:{compact:true}});
    m.touchZoomRotate.disableRotation();
    if(self.kind==='pal') m.setMaxBounds([[33.2,28.8],[36.8,34.0]]);
    m.on('render', function(){ self.drawOverlay(); });
    m.on('moveend', function(){ setTimeout(function(){ self.findEntrances(); self.drawOverlay(); }, 300); });
    m.once('idle', function(){ self.findEntrances(); self.drawOverlay(); });
    m.on('load', function(){ self.ready=true; self.update(); self.setDots(self.dotList); if(o.fitPal) self.fitPal(); });
    self.bindDraw();
    return self;
  });
}
VMap.prototype.fitPal=function(){ if(this.map) this.map.fitBounds([[34.2,29.45],[35.7,33.35]], {padding:16, duration:0}); };
VMap.prototype.flyTo=function(lat,lon,zoom){ var self=this; this.whenReady.then(function(){ self.map.jumpTo({center:[lon,lat], zoom:zoom||17}); }); };
VMap.prototype.center=function(){ var c=this.map.getCenter(); return [c.lat, c.lng]; };
VMap.prototype.zoom=function(f){ if(this.map) this.map.zoomTo(this.map.getZoom()+(f<1?1:-1), {duration:200}); };
VMap.prototype.resize=function(){ if(this.map) this.map.resize(); this.sizeOv(); };
/* look: 'auto' (ordinary map, drawing when close) | 'map' | 'draw' | 'sat' ; houses: show house outlines or not */
var SWITCH=16;
VMap.prototype.setLook=function(look, houses){
  if(look) this.look=look; if(houses!=null) this.houses=houses;
  if(!this.map||!this.ready) return;
  var m=this.map, L=this.look, R=this.ranges, H=this.houses;
  function vis(id,on){ if(m.getLayer(id)) m.setLayoutProperty(id,'visibility', on?'visible':'none'); }
  function rng(id,a,b){ if(m.getLayer(id)) m.setLayerZoomRange(id, a, Math.max(a,b)); }
  function isHouse(id){ return /building|bld-|ob-line/.test(id); }
  this.libIds.forEach(function(id){
    vis(id, (L==='auto'||L==='map') && (H||!isHouse(id)));
    rng(id, R[id][0], L==='auto'?Math.min(R[id][1],SWITCH):R[id][1]);
  });
  this.drawIds.forEach(function(id){
    vis(id, (L!=='map') && (H||!isHouse(id)));
    rng(id, L==='auto'?Math.max(R[id][0],SWITCH):R[id][0], R[id][1]);
  });
  vis('sat', L==='sat');
  var fade=L==='sat'?['interpolate',['linear'],['zoom'],16.3,0,17.3,1]:1;
  m.setPaintProperty('bld-fill','fill-opacity', fade); m.setPaintProperty('bld-line','line-opacity', fade);
  if(this.hasOvb) m.setPaintProperty('ob-line','line-opacity', fade);
  this.drawOverlay();
};
VMap.prototype.drawingShown=function(){ return this.look!=='map' && (this.look!=='auto' || this.map.getZoom()>=SWITCH); };
VMap.prototype.setSat=function(on){ this.setLook(on?'sat':'draw'); };
VMap.prototype.setDots=function(list){
  this.dotList=list||[]; if(!this.ready) return;
  this.map.getSource('dots').setData({type:'FeatureCollection', features:this.dotList.map(function(d){ return {type:'Feature', properties:{}, geometry:{type:'Point', coordinates:[d[1],d[0]]}}; })});
};
VMap.prototype.update=function(){
  if(this.ready) this.map.getSource('mine').setData({type:'FeatureCollection', features:this.strokes.map(function(s){
    return {type:'Feature', properties:{}, geometry:{type:'LineString', coordinates:s.map(function(p){ return [p[1],p[0]]; })}}; })});
  if(this.ready) this.setLook();
  this.drawOverlay();
};
VMap.prototype.undo=function(){ this.strokes.pop(); this.update(); this.onchange(); };
VMap.prototype.clear=function(){ this.strokes=[]; this.update(); this.onchange(); };
VMap.prototype.setMode=function(m){
  this.mode=m; this.ov.style.pointerEvents=m==='draw'?'auto':'none'; this.ov.style.touchAction=m==='draw'?'none':'auto';
};
VMap.prototype.sizeOv=function(){
  var r=this.el.getBoundingClientRect(), d=window.devicePixelRatio||1;
  if(this.ov.width!==Math.round(r.width*d)||this.ov.height!==Math.round(r.height*d)){ this.ov.width=Math.round(r.width*d); this.ov.height=Math.round(r.height*d); }
  this.W=r.width; this.H=r.height; this.d=d;
};
VMap.prototype.bindDraw=function(){
  var self=this, ov=this.ov, cur=null, ptrs={};
  function pos(e){ var r=ov.getBoundingClientRect(); return [e.clientX-r.left, e.clientY-r.top]; }
  ov.addEventListener('pointerdown', function(e){
    ptrs[e.pointerId]=1; ov.setPointerCapture&&ov.setPointerCapture(e.pointerId);
    if(Object.keys(ptrs).length>1){ cur=null; self.cur=null; self.drawOverlay(); return; }
    cur=[pos(e)]; self.cur=cur;
  });
  ov.addEventListener('pointermove', function(e){
    if(!cur) return; var p=pos(e), l=cur[cur.length-1];
    if(Math.hypot(p[0]-l[0],p[1]-l[1])>2){ cur.push(p); self.drawOverlay(); }
  });
  function end(e){
    delete ptrs[e.pointerId];
    if(!cur) return;
    if(cur.length>1){
      var s=simplify(cur, 16).map(function(p){ var ll=self.map.unproject(p); return [ll.lat, ll.lng]; });
      self.strokes.push(s); self.update(); self.onchange();
    }
    cur=null; self.cur=null; self.drawOverlay();
  }
  ['pointerup','pointercancel'].forEach(function(n){ ov.addEventListener(n, end); });
};
VMap.prototype.drawOverlay=function(){
  if(!this.map) return; this.sizeOv();
  var c=this.ov.getContext('2d'), d=this.d; c.setTransform(d,0,0,d,0,0); c.clearRect(0,0,this.W,this.H);
  /* landmarks as small line icons + names */
  var z=this.map.getZoom();
  if(this.ready && this.drawingShown() && z>=(this.kind==='pal'?12:14)){
    var fs=[]; try{ fs=this.map.queryRenderedFeatures({layers:['poi-q']}); }catch(e){}
    var seen={}, boxes=[], showNames=z>=(this.kind==='pal'?13:15.5);
    c.font='11px Cairo, Arial, sans-serif'; c.textBaseline='middle'; c.textAlign='right';
    var self=this, items=[];
    fs.forEach(function(f){
      var p=f.properties||{}, cat=poiOf(p); if(!cat) return;
      if(self.kind==='pal' && z<13 && ['train','health','edu','civic'].indexOf(cat[0])<0) return;
      var g=f.geometry.coordinates, key=cat[0]+(p.name||'')+g[0].toFixed(4)+g[1].toFixed(4); if(seen[key]) return; seen[key]=1;
      var s=self.map.project(g); items.push({x:s.x, y:s.y, cat:cat[0], t:p['name:ar']||p.name||cat[1]});
    });
    items.forEach(function(o){ RTM.icon(c, o.cat, o.x, o.y); boxes.push([o.x-6,o.y-6,12,12]); });
    if(showNames) items.forEach(function(o){
      var w=c.measureText(o.t).width, b=[o.x-9-w, o.y-7, w, 14];
      for(var i=0;i<boxes.length;i++){ var q=boxes[i]; if(b[0]<q[0]+q[2]&&b[0]+b[2]>q[0]&&b[1]<q[1]+q[3]&&b[1]+b[3]>q[1]) return; }
      boxes.push(b); c.lineWidth=3.5; c.strokeStyle=C.bg; c.strokeText(o.t, o.x-9, o.y); c.fillStyle=C.line; c.fillText(o.t, o.x-9, o.y);
    });
  }
  /* town entrances: where a main road crosses the town border */
  var ez=this.kind==='pal'?[12,16.5]:[14,17.5];
  if(this.entr && z>=ez[0] && z<=ez[1]){
    var self2=this; c.font='11px Cairo, Arial, sans-serif'; c.textAlign='right'; c.textBaseline='middle';
    this.entr.forEach(function(e){
      var s=self2.map.project(e.ll); if(s.x<0||s.y<0||s.x>self2.W||s.y>self2.H) return;
      RTM.icon(c,'door',s.x,s.y); c.lineWidth=3.5; c.strokeStyle=C.bg; c.strokeText(e.t, s.x-9, s.y); c.fillStyle=C.line; c.fillText(e.t, s.x-9, s.y);
    });
  }
  /* the line being drawn right now */
  if(this.cur&&this.cur.length>1){
    c.strokeStyle=C.red; c.lineWidth=3.2; c.lineCap='round'; c.lineJoin='round'; c.beginPath();
    this.cur.forEach(function(p,i){ i?c.lineTo(p[0],p[1]):c.moveTo(p[0],p[1]); }); c.stroke();
  }
};
VMap.prototype.findEntrances=function(){
  var m=this.map, z=m.getZoom(); if(!this.ready||z<11.5){ this.entr=null; return; }
  var bnd=[], roads=[], places=[];
  try{
    bnd=m.querySourceFeatures('omt',{sourceLayer:'boundary'}).filter(function(f){ return +f.properties.admin_level>=7 && f.properties.maritime!=1; });
    roads=m.querySourceFeatures('omt',{sourceLayer:'transportation'}).filter(function(f){ return ['motorway','trunk','primary','secondary'].indexOf(f.properties.class)>=0; });
    places=m.querySourceFeatures('omt',{sourceLayer:'place'}).filter(function(f){ return ['city','town','village'].indexOf(f.properties.class)>=0 && f.geometry.type==='Point'; });
  }catch(e){ return; }
  function lines(fs){ var out=[]; fs.forEach(function(f){ var g=f.geometry, ls=g.type==='LineString'?[g.coordinates]:(g.type==='MultiLineString'?g.coordinates:[]);
    ls.forEach(function(l){ var pts=l.map(function(c){ var p=m.project(c); return [p.x,p.y]; }); for(var i=1;i<pts.length;i++) out.push([pts[i-1],pts[i]]); }); }); return out; }
  var B=lines(bnd), R=lines(roads); if(B.length*R.length>400000){ this.entr=null; return; }
  function hit(a,b){ var d=(a[1][0]-a[0][0])*(b[1][1]-b[0][1])-(a[1][1]-a[0][1])*(b[1][0]-b[0][0]); if(!d) return null;
    var t=((b[0][0]-a[0][0])*(b[1][1]-b[0][1])-(b[0][1]-a[0][1])*(b[1][0]-b[0][0]))/d, u=((b[0][0]-a[0][0])*(a[1][1]-a[0][1])-(b[0][1]-a[0][1])*(a[1][0]-a[0][0]))/d;
    return (t>=0&&t<=1&&u>=0&&u<=1)?[a[0][0]+t*(a[1][0]-a[0][0]), a[0][1]+t*(a[1][1]-a[0][1])]:null; }
  var pts=[];
  B.forEach(function(b){ R.forEach(function(r){ var p=hit(b,r); if(p && !pts.some(function(q){ return Math.hypot(q[0]-p[0],q[1]-p[1])<40; })) pts.push(p); }); });
  var W=m.getCanvas().clientWidth, Hh=m.getCanvas().clientHeight; pts=pts.filter(function(p){ return p[0]>=0&&p[1]>=0&&p[0]<=W&&p[1]<=Hh; });
  var P=places.map(function(f){ var p=m.project(f.geometry.coordinates); return [p.x,p.y]; });
  this.entr=pts.slice(0,24).map(function(p){
    var best=null; P.forEach(function(q){ var d=Math.hypot(q[0]-p[0],q[1]-p[1]); if(!best||d<best.d) best={q:q,d:d}; });
    var ctr=m.project(m.getCenter()), o=(best&&best.d<600)?best.q:[ctr.x,ctr.y], dx=p[0]-o[0], dy=p[1]-o[1];
    var dir=Math.abs(dy)>=Math.abs(dx)?(dy<0?'شمالي':'جنوبي'):(dx>0?'شرقي':'غربي');
    var ll=m.unproject(p); return {ll:[ll.lng,ll.lat], t:'مدخل '+dir};
  });
};
VMap.prototype.metersPerPixel=function(){ var z=this.map.getZoom(), lat=this.map.getCenter().lat; return 156543*Math.cos(lat*Math.PI/180)/Math.pow(2,z+1); };

window.VMap=VMap;
})();
