/* Room to move? — vector map (MapLibre + OpenFreeMap tiles), black / white / red,
   with red straight "fear lines" drawn on top. Needs common.js and palestine.js. */
(function(){
'use strict';
var C=RTM.C;
var LIBERTY='https://tiles.openfreemap.org/styles/liberty';
var FONT=['Noto Sans Regular'];
var NAME=['coalesce',['get','name:ar'],['get','name']];
function nameExpr(){ return window.RTM_LANG==='en'?['coalesce',['get','name:en'],['get','name:latin'],['get','name']]:NAME; }
/* English words for the small map labels */
var EN={'مدخل':'Entrance','محطة باص':'Bus stop','محطة قطار':'Train station','مسجد':'Mosque','كنيسة':'Church','كنيس':'Synagogue','مكان عبادة':'Place of worship','مدرسة':'School','روضة':'Kindergarten','كلية':'College','مكتبة':'Library','مستشفى':'Hospital','عيادة':'Clinic','صيدلية':'Pharmacy','شرطة':'Police','موقف سيارات':'Parking','مقبرة':'Cemetery','حديقة':'Park','ملعب أطفال':'Playground','ملعب':'Sports ground','بلدية':'Town hall','مركز جماهيري':'Community centre','بنك':'Bank','محطة وقود':'Petrol station','بريد':'Post office','سوبرماركت':'Supermarket','مخرج':'Exit','شمالي':'North','جنوبي':'South','شرقي':'East','غربي':'West'};
function W(a){ return window.RTM_LANG==='en'&&EN[a]?EN[a]:a; }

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
    L.push({id:'ob-fill', type:'fill', source:'ovb', 'source-layer':ovb.layer, minzoom:HZ, paint:{'fill-color':'rgba(0,0,0,0)'}});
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
    layout:{'symbol-placement':'line','text-field':nameExpr(),'text-font':FONT,'text-size':11,'text-max-angle':30},
    paint:{'text-color':'rgba(242,240,235,.75)','text-halo-color':C.bg,'text-halo-width':1.6}});
  L.push({id:'place-hood', type:'symbol', source:'omt', 'source-layer':'place',
    filter:['in',['get','class'],['literal',['suburb','neighbourhood','quarter']]], minzoom:13.5,
    layout:{'text-field':nameExpr(),'text-font':FONT,'text-size':12,'text-letter-spacing':.05},
    paint:{'text-color':'rgba(242,240,235,.6)','text-halo-color':C.bg,'text-halo-width':1.6}});
  L.push({id:'place-small', type:'symbol', source:'omt', 'source-layer':'place',
    filter:['in',['get','class'],['literal',['village','hamlet']]], minzoom:9.5,
    layout:{'text-field':nameExpr(),'text-font':FONT,'text-size':['interpolate',['linear'],['zoom'],10,10,15,13]},
    paint:{'text-color':'rgba(242,240,235,.7)','text-halo-color':C.bg,'text-halo-width':1.6}});
  L.push({id:'place-big', type:'symbol', source:'omt', 'source-layer':'place',
    filter:['in',['get','class'],['literal',['city','town']]],
    layout:{'text-field':nameExpr(),'text-font':FONT,'text-size':['interpolate',['linear'],['zoom'],6,11,12,15]},
    paint:{'text-color':C.line,'text-halo-color':C.bg,'text-halo-width':1.8}});
  /* landmarks: invisible here, drawn as our own line icons on the overlay */
  L.push({id:'poi-q', type:'circle', source:'omt', 'source-layer':'poi', minzoom:kind==='pal'?12:14.5, paint:{'circle-radius':1,'circle-opacity':0}});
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
  this.house=null; this.exits=[]; this.tool='pan'; this.hist=[]; this.fut=[]; this.eraseWhat='stroke';
  this.tags=[]; this.scaleTag=''; this.houseWhite=false; this.selWin=-1; this.log=o.onlog||function(){};
  this.sat=false; this.look=o.look||'auto'; this.houses=o.houses!==false; this.ready=false; this.dotList=o.dots||[];
  if(getComputedStyle(el).position==='static') el.style.position='relative';
  var mapDiv=document.createElement('div'); mapDiv.style.cssText='position:absolute;inset:0;filter:grayscale(1) contrast(1.05)'; el.appendChild(mapDiv);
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
        if(c.type==='symbol' && c.layout && c.layout['text-field']) c.layout['text-field']=nameExpr();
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
      maxZoom:self.kind==='pal'?19:20.5, minZoom:self.kind==='pal'?6:12, dragRotate:false, pitchWithRotate:false, touchPitch:false, attributionControl:{compact:true}});
    m.touchZoomRotate.disableRotation();
    if(self.kind==='pal') m.setMaxBounds([[33.2,28.8],[36.8,34.0]]);
    m.on('render', function(){ self.drawOverlay(); });
    m.on('moveend', function(){ var c=m.getCenter(); self.log('view',[+c.lat.toFixed(5),+c.lng.toFixed(5),+m.getZoom().toFixed(1)]); setTimeout(function(){ self.findEntrances(); self.drawOverlay(); }, 300); });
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
  this.dotList=list||[]; this.drawOverlay(); return;
  this.map.getSource('dots').setData({type:'FeatureCollection', features:this.dotList.map(function(d){ return {type:'Feature', properties:{}, geometry:{type:'Point', coordinates:[d[1],d[0]]}}; })});
};
VMap.prototype.update=function(){
  if(this.ready) this.setLook();
  this.drawOverlay();
};
/* history: every change can be undone and redone */
VMap.prototype.state=function(){ return JSON.stringify({s:this.strokes, t:this.tags, e:this.exits, h:this.house}); };
VMap.prototype.snap=function(){ this.hist.push(this.state()); if(this.hist.length>100) this.hist.shift(); this.fut=[]; };
VMap.prototype.restore=function(j){ var o=JSON.parse(j); this.strokes=o.s; this.tags=o.t||[]; this.exits=o.e; this.house=o.h; this.selWin=-1; this.update(); this.onchange(); };
VMap.prototype.undo=function(){ if(!this.hist.length) return; this.fut.push(this.state()); this.restore(this.hist.pop()); this.log('undo'); };
VMap.prototype.redo=function(){ if(!this.fut.length) return; this.hist.push(this.state()); this.restore(this.fut.pop()); this.log('redo'); };
VMap.prototype.resetHistory=function(){ this.hist=[]; this.fut=[]; this.onchange(); };
VMap.prototype.clear=function(){ if(!this.strokes.length) return; this.snap(); this.strokes=[]; this.tags=[]; this.update(); this.onchange(); this.log('clear'); };
/* show the house as big as the screen allows */
VMap.prototype.fitHouse=function(){
  var H=this.house; if(!H||!this.map) return;
  var la=H.poly.map(function(p){ return p[0]; }), lo=H.poly.map(function(p){ return p[1]; });
  var pad=Math.max(48, Math.min(this.el.clientWidth, this.el.clientHeight)*0.16);
  this.map.fitBounds([[Math.min.apply(0,lo),Math.min.apply(0,la)],[Math.max.apply(0,lo),Math.max.apply(0,la)]], {padding:pad, maxZoom:20.5, duration:0});
};
/* tool: 'pan' | 'draw' (fear lines) | 'shape' | 'win' | 'exit' | 'erase' (removes this.eraseWhat: stroke | corner | win | exit) */
VMap.prototype.setTool=function(t){
  this.tool=t; var on=t!=='pan'; this.ov.style.pointerEvents=on?'auto':'none'; this.ov.style.touchAction=on?'none':'auto'; this.drawOverlay();
};
VMap.prototype.setMode=function(m){ this.setTool(m); };
/* the house under the map centre, from the map's own building outlines; else a 12×10 m box */
VMap.prototype.detectHouse=function(){
  /* the building under the red mark, exactly as the map draws it (OSM first, then the extra buildings) */
  var m=this.map, c=m.project(m.getCenter()), ce=m.getCenter(), ids=['bld-fill','ob-fill'].filter(function(id){ return m.getLayer(id); }), ring=null;
  function inside(r, x, y){ var k=false; for(var i=0,j=r.length-1;i<r.length;j=i++){ var xi=r[i][0], yi=r[i][1], xj=r[j][0], yj=r[j][1]; if(((yi>y)!==(yj>y))&&(x<(xj-xi)*(y-yi)/(yj-yi)+xi)) k=!k; } return k; }
  try{
    var fs=m.queryRenderedFeatures([[c.x-4,c.y-4],[c.x+4,c.y+4]], {layers:ids}), cand=[];
    fs.forEach(function(f){ var g=f.geometry, polys=g.type==='Polygon'?[g.coordinates]:(g.type==='MultiPolygon'?g.coordinates:[]);
      polys.forEach(function(pg){ var r=pg[0]; if(r&&r.length>3) cand.push({r:r, hit:inside(r, ce.lng, ce.lat), osm:f.layer.id==='bld-fill'}); }); });
    cand.sort(function(a,b){ return (b.hit-a.hit)||(b.osm-a.osm); });
    if(cand.length) ring=cand[0].r;
  }catch(e){}
  var poly;
  if(ring){
    var pts=ring.slice(0,-1).map(function(q){ var p=m.project(q); return [p.x,p.y]; });
    pts=simplify(pts.concat([pts[0]]), 0.4).slice(0,-1);   /* only removes points on a straight wall */
    poly=pts.map(function(p){ var ll=m.unproject(p); return [ll.lat, ll.lng]; });
  } else {
    var dl=5/110540, dk=6/(111320*Math.cos(ce.lat*Math.PI/180));
    poly=[[ce.lat+dl,ce.lng-dk],[ce.lat+dl,ce.lng+dk],[ce.lat-dl,ce.lng+dk],[ce.lat-dl,ce.lng-dk]];
  }
  this.house={poly:poly, door:null, wins:[], auto:!!ring};
  this.drawOverlay(); return !!ring;
};
function nearestOnPoly(P, p){ /* P screen ring, returns {x,y,i,t,d} */
  var best=null;
  for(var i=0;i<P.length;i++){ var a=P[i], b=P[(i+1)%P.length], dx=b[0]-a[0], dy=b[1]-a[1], L=dx*dx+dy*dy;
    var t=L?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/L)):0, x=a[0]+t*dx, y=a[1]+t*dy, d=Math.hypot(p[0]-x,p[1]-y);
    if(!best||d<best.d) best={x:x,y:y,i:i,t:t,d:d}; }
  return best;
}
VMap.prototype.sizeOv=function(){
  var r=this.el.getBoundingClientRect(), d=window.devicePixelRatio||1;
  if(this.ov.width!==Math.round(r.width*d)||this.ov.height!==Math.round(r.height*d)){ this.ov.width=Math.round(r.width*d); this.ov.height=Math.round(r.height*d); }
  this.W=r.width; this.H=r.height; this.d=d;
};
VMap.prototype.bindDraw=function(){
  var self=this, ov=this.ov, cur=null, ptrs={}, drag=null, lastTap=0, lastWin=-1, pinch=null;
  function pos(e){ var r=ov.getBoundingClientRect(); return [e.clientX-r.left, e.clientY-r.top]; }
  function two(){ var k=Object.keys(ptrs); return k.length>1?[ptrs[k[0]],ptrs[k[1]]]:null; }
  /* two fingers zoom and move the map, whatever tool is on */
  function startPinch(){ var t=two(); if(!t) return; var mid=[(t[0][0]+t[1][0])/2,(t[0][1]+t[1][1])/2];
    pinch={d0:Math.max(1,Math.hypot(t[0][0]-t[1][0],t[0][1]-t[1][1])), z0:self.map.getZoom(), ll:self.map.unproject(mid)}; }
  function movePinch(){ var t=two(); if(!t||!pinch) return; var m=self.map, mid=[(t[0][0]+t[1][0])/2,(t[0][1]+t[1][1])/2], d=Math.hypot(t[0][0]-t[1][0],t[0][1]-t[1][1]);
    m.setZoom(Math.max(m.getMinZoom(),Math.min(m.getMaxZoom(), pinch.z0+Math.log2(d/pinch.d0)))); var p=m.project(pinch.ll); m.panBy([p.x-mid[0], p.y-mid[1]], {duration:0}); }
  ov.addEventListener('wheel', function(e){ if(self.tool==='pan') return; e.preventDefault(); var m=self.map, p=pos(e), ll=m.unproject(p);
    m.setZoom(Math.max(m.getMinZoom(),Math.min(m.getMaxZoom(), m.getZoom()-e.deltaY/300))); var q=m.project(ll); m.panBy([q.x-p[0], q.y-p[1]], {duration:0}); }, {passive:false});
  function distSeg(p,a,b){ var dx=b[0]-a[0], dy=b[1]-a[1], L=dx*dx+dy*dy, t=L?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/L)):0; return Math.hypot(p[0]-a[0]-t*dx, p[1]-a[1]-t*dy); }
  function eraseAt(p){
    var H=self.house, w=self.eraseWhat, i;
    if(w==='stroke'){ for(i=self.strokes.length-1;i>=0;i--){ var S=self.strokes[i].map(scr); for(var j=1;j<S.length;j++){ if(distSeg(p,S[j-1],S[j])<16){ self.snap(); self.strokes.splice(i,1); self.tags.splice(i,1); self.update(); self.onchange(); self.log('erase',['line',i]); return; } } } }
    if(w==='win'&&H){ for(i=0;i<H.wins.length;i++){ var s=scr(H.wins[i]); if(Math.hypot(s[0]-p[0],s[1]-p[1])<20){ self.snap(); H.wins.splice(i,1); self.selWin=-1; self.drawOverlay(); self.onchange(); self.log('erase',['win',i]); return; } } }
    if(w==='exit'){ for(i=0;i<self.exits.length;i++){ var x=scr(self.exits[i]); if(Math.hypot(x[0]-p[0],x[1]-p[1])<20){ self.snap(); self.exits.splice(i,1); self.drawOverlay(); self.onchange(); self.log('erase',['exit',i]); return; } } }
    if(w==='corner'&&H&&H.poly.length>3){ var P=H.poly.map(scr); for(i=0;i<P.length;i++){ if(Math.hypot(P[i][0]-p[0],P[i][1]-p[1])<20){ self.snap(); H.poly.splice(i,1); H.wins=[]; self.drawOverlay(); self.onchange(); self.log('erase',['corner',i]); return; } } }
  }
  function scr(ll){ var p=self.map.project([ll[1],ll[0]]); return [p.x,p.y]; }
  function toLL(p){ var ll=self.map.unproject(p); return [ll.lat, ll.lng]; }
  ov.addEventListener('pointerdown', function(e){
    ptrs[e.pointerId]=pos(e); ov.setPointerCapture&&ov.setPointerCapture(e.pointerId);
    if(Object.keys(ptrs).length>1){ cur=null; self.cur=null; drag=null; startPinch(); self.drawOverlay(); return; }
    var p=pos(e), t=self.tool, H=self.house;
    if(t==='erase'){ eraseAt(p); return; }
    if(t==='draw'){ cur=[p]; self.cur=cur; return; }
    if(t==='shape'&&H){
      var P=H.poly.map(scr), now=Date.now();
      for(var i=0;i<P.length;i++){ if(Math.hypot(P[i][0]-p[0],P[i][1]-p[1])<16){
        if(now-lastTap<350 && H.poly.length>3){ H.poly.splice(i,1); H.wins=[]; H.door=null; self.drawOverlay(); self.onchange(); lastTap=0; return; }
        lastTap=now; self.snap(); drag={i:i}; return; } }
      for(var j=0;j<P.length;j++){ var a=P[j], b=P[(j+1)%P.length], mx=(a[0]+b[0])/2, my=(a[1]+b[1])/2;
        if(Math.hypot(mx-p[0],my-p[1])<16){ self.snap(); H.poly.splice(j+1,0,toLL([mx,my])); drag={i:j+1}; self.drawOverlay(); return; } }
      return;
    }
    if((t==='door'||t==='win')&&H){
      var P2=H.poly.map(scr);
      if(t==='win'&&self.selWin>=0&&H.wins[self.selWin]){ var ends=self.winEnds(self.selWin); for(var e2=0;e2<2;e2++){ if(Math.hypot(ends[e2][0]-p[0],ends[e2][1]-p[1])<16){ self.snap(); drag={resize:self.selWin}; return; } } }
      if(t==='win'){ for(var k=0;k<H.wins.length;k++){ var w=scr(H.wins[k]), half=Math.max(10,self.winPx(H.wins[k])/2); if(Math.hypot(w[0]-p[0],w[1]-p[1])<half+6){
        var now2=Date.now();
        if(now2-lastTap<350 && lastWin===k){ H.wins.splice(k,1); lastTap=0; lastWin=-1; self.drawOverlay(); self.onchange(); return; }
        lastTap=now2; lastWin=k; self.selWin=k; self.snap(); drag={win:k}; self.drawOverlay(); return; } } }
      var n=nearestOnPoly(P2,p); if(!n||n.d>40) return;
      var ll=toLL([n.x,n.y]); ll.push(n.i);
      self.snap(); if(t==='door') H.door=ll; else { ll.push(1.4); H.wins.push(ll); drag={win:H.wins.length-1}; self.selWin=H.wins.length-1; lastWin=-1; self.log('win+',ll.slice(0,2)); }
      self.drawOverlay(); self.onchange(); return;
    }
    if(t==='exit'){
      for(var q=0;q<self.exits.length;q++){ var s=scr(self.exits[q]); if(Math.hypot(s[0]-p[0],s[1]-p[1])<18){ return; } }
      self.snap(); self.exits.push(toLL(p)); self.drawOverlay(); self.onchange(); self.log('exit+',toLL(p)); return;
    }
  });
  ov.addEventListener('pointermove', function(e){
    var p=pos(e); if(ptrs[e.pointerId]) ptrs[e.pointerId]=p;
    if(pinch){ movePinch(); return; }
    if(drag&&self.house&&drag.resize!=null){ var W0=self.house.wins[drag.resize], c0=scr(W0), half=Math.hypot(p[0]-c0[0],p[1]-c0[1]); W0[3]=Math.max(.5,Math.min(5, 2*half*self.metersPerPixel())); drag.moved=1; self.drawOverlay(); return; }
    if(drag&&self.house&&drag.win!=null){ var P3=self.house.poly.map(scr), n3=nearestOnPoly(P3,p); if(n3&&n3.d<90){ var l3=toLL([n3.x,n3.y]); l3.push(n3.i); l3.push(self.house.wins[drag.win][3]||1.4); self.house.wins[drag.win]=l3; drag.moved=1; self.drawOverlay(); } return; }
    if(drag&&self.house){ self.house.poly[drag.i]=toLL(p); self.drawOverlay(); return; }
    if(!cur) return; var l=cur[cur.length-1];
    if(Math.hypot(p[0]-l[0],p[1]-l[1])>2){ cur.push(p); self.drawOverlay(); }
  });
  function end(e){
    delete ptrs[e.pointerId];
    if(pinch){ if(Object.keys(ptrs).length<2) pinch=null; return; }
    if(drag&&drag.resize!=null){ var Wr=self.house.wins[drag.resize]; self.log('win-size',[drag.resize,+(Wr[3]||1.4).toFixed(2)]); drag=null; self.onchange(); self.drawOverlay(); return; }
    if(drag&&drag.win!=null){ if(drag.moved){ var Wm=self.house.wins[drag.win]; self.log('win-move',[drag.win,Wm[0],Wm[1]]); } drag=null; self.onchange(); self.drawOverlay(); return; }
    if(drag){ drag=null; if(self.house){ self.house.wins=[]; self.house.door=self.house.door&&null; self.log('shape',self.house.poly.length); } self.onchange(); self.drawOverlay(); return; }
    if(!cur) return;
    if(cur.length>1){ self.snap(); var sl=simplify(cur, 16).map(toLL); self.strokes.push(sl); self.tags.push(self.scaleTag); self.onchange(); self.log('line',[self.scaleTag,sl.length]); }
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
      var s=self.map.project(g); items.push({x:s.x, y:s.y, cat:cat[0], t:(window.RTM_LANG==='en'?(p['name:en']||p['name:latin']||p.name):(p['name:ar']||p.name))||W(cat[1])});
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
  var self3=this;
  function scr(ll){ var p=self3.map.project([ll[1],ll[0]]); return [p.x,p.y]; }
  /* the house: outline, door, windows */
  var H=this.house;
  if(H&&H.poly.length>2){
    var P=H.poly.map(scr);
    c.beginPath(); P.forEach(function(p,i){ i?c.lineTo(p[0],p[1]):c.moveTo(p[0],p[1]); }); c.closePath();
    c.fillStyle=this.houseWhite?'rgba(242,240,235,.92)':'rgba(242,240,235,.14)'; c.fill(); c.lineWidth=5; c.strokeStyle='rgba(11,11,11,.8)'; c.stroke(); c.lineWidth=2.2; c.strokeStyle=C.line; c.stroke();
    function onWall(pt, len, draw){ var i=pt[2]||0, a=P[i], b=P[(i+1)%P.length], s=scr(pt), ang=Math.atan2(b[1]-a[1], b[0]-a[0]);
      c.save(); c.translate(s[0],s[1]); c.rotate(ang); draw(len); c.restore(); }
    var self4=this;
    H.wins.forEach(function(w,k){ var L=self4.winPx(w), th=Math.max(3,Math.min(9,L*.28)); onWall(w, L, function(L){ c.fillStyle=C.bg; c.fillRect(-L/2,-th/2,L,th); c.strokeStyle=C.line; c.lineWidth=1.4; c.strokeRect(-L/2,-th/2,L,th); c.beginPath(); c.moveTo(-L/2,0); c.lineTo(L/2,0); c.stroke();
      if(self4.tool==='win'&&k===self4.selWin){ [-L/2,L/2].forEach(function(x){ c.beginPath(); c.arc(x,0,6.5,0,7); c.fillStyle=C.red; c.fill(); c.strokeStyle=C.bg; c.lineWidth=2; c.stroke(); }); } }); });
    if(H.door) onWall(H.door, 16, function(L){ c.fillStyle=C.bg; c.fillRect(-L/2,-5,L,10); c.strokeStyle=C.line; c.lineWidth=1.6; c.beginPath(); c.moveTo(-L/2,0); c.lineTo(-L/2,-L); c.stroke(); c.beginPath(); c.arc(-L/2,0,L,-Math.PI/2,0); c.stroke(); });
    if(this.tool==='shape'||(this.tool==='erase'&&this.eraseWhat==='corner')){
      P.forEach(function(p,i){ var q=P[(i+1)%P.length]; c.beginPath(); c.arc((p[0]+q[0])/2,(p[1]+q[1])/2,4.5,0,7); c.fillStyle=C.bg; c.fill(); c.strokeStyle=C.line; c.lineWidth=1.2; c.stroke(); });
      P.forEach(function(p){ c.beginPath(); c.arc(p[0],p[1],7,0,7); c.fillStyle=C.line; c.fill(); c.strokeStyle=C.bg; c.lineWidth=2; c.stroke(); });
    }
  }
  /* neighbourhood exits */
  this.exits.forEach(function(x){ var s=scr(x); c.save(); c.translate(s[0],s[1]);
    c.beginPath(); c.arc(0,0,11,0,7); c.fillStyle=C.bg; c.fill(); c.strokeStyle=C.line; c.lineWidth=1.6; c.stroke();
    c.beginPath(); c.moveTo(-5,4); c.lineTo(0,-5); c.lineTo(5,4); c.moveTo(0,-5); c.lineTo(0,6); c.stroke(); c.restore();
    c.font='11px Cairo, Arial, sans-serif'; c.textAlign='right'; c.textBaseline='middle'; c.lineWidth=3.5; c.strokeStyle=C.bg; var xw=W('مخرج'), en=window.RTM_LANG==='en'; c.textAlign=en?'left':'right'; var xx=en?s[0]+15:s[0]-15; c.strokeText(xw, xx, s[1]); c.fillStyle=C.line; c.fillText(xw, xx, s[1]); });
  /* home dot (Palestine map) */
  (this.dotList||[]).forEach(function(dd){ var s=scr(dd); c.beginPath(); c.arc(s[0],s[1],5,0,7); c.lineWidth=4; c.strokeStyle='#111'; c.stroke(); c.lineWidth=1.8; c.strokeStyle=C.line; c.stroke(); });
  /* fear lines (red, above the grey map) */
  c.lineCap='round'; c.lineJoin='round';
  this.strokes.forEach(function(st){ c.beginPath(); st.forEach(function(pt,i){ var s=scr(pt); i?c.lineTo(s[0],s[1]):c.moveTo(s[0],s[1]); }); c.lineWidth=6; c.strokeStyle='rgba(11,11,11,.55)'; c.stroke(); c.lineWidth=3.2; c.strokeStyle=C.red; c.stroke(); });
  /* the line being drawn right now */
  if(this.cur&&this.cur.length>1){
    c.strokeStyle=C.red; c.lineWidth=3.2; c.lineCap='round'; c.lineJoin='round'; c.beginPath();
    this.cur.forEach(function(p,i){ i?c.lineTo(p[0],p[1]):c.moveTo(p[0],p[1]); }); c.stroke();
  }
};
VMap.prototype.winPx=function(w){ return Math.max(2,(w[3]||1.4)/this.metersPerPixel()); };
VMap.prototype.winEnds=function(k){ var H=this.house, w=H.wins[k], m=this.map, P=H.poly.map(function(q){ var p=m.project([q[1],q[0]]); return [p.x,p.y]; }), i=w[2]||0, a=P[i], b=P[(i+1)%P.length], s=m.project([w[1],w[0]]), ang=Math.atan2(b[1]-a[1],b[0]-a[0]), h=this.winPx(w)/2;
  return [[s.x-Math.cos(ang)*h, s.y-Math.sin(ang)*h],[s.x+Math.cos(ang)*h, s.y+Math.sin(ang)*h]]; };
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
    var ll=m.unproject(p); return {ll:[ll.lng,ll.lat], t:window.RTM_LANG==='en'?W(dir)+' entrance':'مدخل '+dir};
  });
};
VMap.prototype.metersPerPixel=function(){ var z=this.map.getZoom(), lat=this.map.getCenter().lat; return 156543*Math.cos(lat*Math.PI/180)/Math.pow(2,z+1); };

window.VMap=VMap;
})();
