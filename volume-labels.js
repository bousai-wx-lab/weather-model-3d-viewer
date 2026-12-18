import { Protobuf, decodeGeometry, latitude, longitude, visibleTiles } from './basemap.js?v=volume-ground-2';
import { clamp, earthRadius } from './volume-data.js?v=lean-ft3-1';
import { fetchTile, visitTiles } from './volume-ground.js?v=msm-city-1';
import { regionalEnglishName } from './place-search.js?v=map-labels-1';
import { gridSample } from './layers.js?v=gsm-native-times';
import { viewerLanguageChange, viewerLocale, temperatureFormatter } from './viewer-language.js?v=place-temp-1';

const decoder=new TextDecoder();
const nameField=/^name[:_](ja|en|es|pt|fr|de|zh|zh-Hans|zh-Hant|ko|id|hi|ar|ru|tr|vi|latin|nonlatin|ja-Latn|ko-Latn|int)$/;
const cache=new Map();
const placeRank={country:0,state:1,city:2,town:3,village:4,suburb:5,quarter:6,neighbourhood:7,hamlet:7};
const interest={park:'park',garden:'park',national_park:'park',hospital:'medical',clinic:'medical',
  railway:'station',station:'station',airport:'station',peak:'peak',university:'place',museum:'place'};
const radians=Math.PI/180;
const limits=[Infinity,35,10,2,.65,.25,.12,.065,.018];

// The tile provider can repeat the local script in name_en and name_int.
const bayNames=new Map([
  ['品川ふ頭','Shinagawa Wharf'],
  ['東京港10号その2埋立地','Tokyo Port Reclaimed Land No. 10-2'],
  ['大井ふ頭その1・その2埋立地','Oi Wharf Reclaimed Land Nos. 1 and 2'],
]);
// Use the selected forecast's 2 m grid, including for labels at observing sites.
function temperatureColor(celsius) {
  if (celsius<-10) return '#bea5ff';
  if (celsius<0) return '#81adff';
  if (celsius<5) return '#72d6ff';
  if (celsius<10) return '#75f0ff';
  if (celsius<15) return '#a3ffde';
  if (celsius<20) return '#f4ffd5';
  if (celsius<25) return '#ffe37d';
  if (celsius<30) return '#ffb354';
  if (celsius<35) return '#ff8753';
  return '#ff646e';
}

export function createPlaceTemperatures(toggle,host) {
  const measure=document.createElement('canvas').getContext('2d');
  const family=getComputedStyle(host).fontFamily;
  const subscribers=new Set();
  let fields,cache=new WeakMap(),format=temperatureFormatter();
  function refresh() {
    cache=new WeakMap();
    for (const redraw of subscribers) redraw();
  }
  toggle.addEventListener('change',refresh);
  document.addEventListener(viewerLanguageChange,()=>{
    format=temperatureFormatter();
    refresh();
  });
  function sample(point) {
    const value=gridSample(fields.surfaceGrid,point)(fields.ground.temperature_2m);
    return value;
  }
  function caption(label,size) {
    if (!toggle.checked || !fields || (!label.cityLevel && label.type!=='amedas')) return null;
    const cached=cache.get(label);
    if (cached===null || cached?.size===size) return cached;
    const value=sample(label.point);
    let item=null;
    if (Number.isFinite(value)) {
      const text=format(value);
      measure.font='750 '+size+'px '+family;
      // Reserve the wider line, including the stroke, in both maps.
      item={text,size,color:temperatureColor(value),width:Math.ceil(measure.measureText(text).width)+2};
    }
    cache.set(label,item);
    return item;
  }
  return {caption,subscribe(redraw){subscribers.add(redraw);},setFields(next){
    if (next===fields) return;
    fields=next;
    refresh();
  }};
}

function writeLabel(element,name,temperature) {
  if (!temperature) {
    if (element.firstChild?.nodeValue!==name) element.textContent=name;
    return;
  }
  let caption=element.firstElementChild;
  if (!caption) {
    caption=document.createElement('b');
    caption.className='place-caption';
    const degrees=document.createElement('bdi');
    degrees.className='place-temperature';
    degrees.dir='ltr';
    caption.append(name,degrees);
    element.replaceChildren(caption);
  }
  if (caption.firstChild.nodeValue!==name) caption.firstChild.nodeValue=name;
  const value=caption.lastElementChild;
  if (value.textContent!==temperature.text) value.textContent=temperature.text;
  if (value.dataset.color!==temperature.color) {
    value.style.color=temperature.color;
    value.dataset.color=temperature.color;
  }
}

function localName(names,lang) {
  const native=names.ja || names.nonlatin || names.local;
  const usable=value=>typeof value==='string' && value.trim() && value.length<=42;
  const local=names[lang] || (lang==='ja' && native) || (lang.startsWith('zh-') && names.zh);
  if (lang!=='en' && usable(local)) return local.trim();
  const english=[names.en,names['ja-Latn'],names['ko-Latn'],names.latin,names.int,names.local]
    .find(value=>usable(value) && /\p{Script=Latin}/u.test(value) && !/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u.test(value));
  if (english) return english.trim();
  const alias=bayNames.get(native) || (native && regionalEnglishName(native));
  return alias || (lang!=='en' && usable(native) ? native.trim() : undefined);
}

function prepareLabel(label) {
  const latitude=label.point[1]*radians;
  label.cosLat=Math.cos(latitude);
  label.size=label.rank<=2 ? 15 : label.rank<=5 ? 13 : 12;
  return label;
}

// Cache measurements with each feature. Switching languages does not
// download tiles or move the viewpoint, including during flight.
function labelMetrics(host) {
  const ctx=document.createElement('canvas').getContext('2d');
  const family=getComputedStyle(host).fontFamily;
  return (label,lang)=>{
    if (label.lang!==lang) {
      label.lang=lang;
      label.name=localName(label.names,lang);
      if (label.name) {
        ctx.font='650 '+label.size+'px '+family;
        label.span=Math.ceil(ctx.measureText(label.name).width)+(label.type==='amedas' ? 0 : 7);
      }
    }
    return label.name;
  };
}

const tileHost='https://tiles.openfreemap.org';
let placeTemplate;
async function tileTemplate(signal) {
  if (placeTemplate) return placeTemplate;
  const json=await (await fetchTile(tileHost+'/planet',signal)).json();
  const url=json.tiles?.[0];
  if (typeof url!=='string' || !url.startsWith(tileHost+'/planet/') || !url.endsWith('/{z}/{x}/{y}.pbf')) throw new Error('地名タイル未取得');
  return placeTemplate=url;
}

function tileValue(bytes) {
  for (const [type,val] of new Protobuf(bytes).fields()) {
    if (type===1) return decoder.decode(val);
    if (type===2 || type===3) {
      const data=new DataView(val.buffer,val.byteOffset,val.byteLength);
      return type===2 ? data.getFloat32(0,true) : data.getFloat64(0,true);
    }
    if (type===4 || type===5 || type===7) return val;
    if (type===6) return val%2 ? -(val+1)/2 : val/2;
  }
}

function tileNames(data,tile) {
  const result=[];
  for (const [tag,bytes] of new Protobuf(data).fields()) {
    if (tag!==3) continue;
    const fields=[...new Protobuf(bytes).fields()];
    const layer=decoder.decode(fields.find(([id])=>id===1)?.[1]);
    if (!['place','poi','mountain_peak','park'].includes(layer)) continue;
    const keys=fields.filter(([id])=>id===3).map(([,key])=>decoder.decode(key));
    const values=fields.filter(([id])=>id===4).map(([,value])=>tileValue(value));
    const extent=fields.find(([id])=>id===5)?.[1] ?? 4096;
    for (const [id,raw] of fields) {
      if (id!==2) continue;
      const feature=new Map(new Protobuf(raw).fields());
      if (feature.get(3)!==1 || !feature.has(2) || !feature.has(4)) continue;
      const tags=new Protobuf(feature.get(2)),props={},names=Object.create(null);
      while (tags.position<tags.bytes.length) {
        const key=keys[tags.varint()],value=values[tags.varint()];
        if (key==='name') names.local=value;
        else if (nameField.test(key)) {
          const locale=key.slice(5);
          if (key[4]===':' || !names[locale]) names[locale]=value;
        } else if (['class','subclass','rank'].includes(key)) props[key]=value;
      }
      const type=layer==='place' ? 'place' : layer==='park' ? 'park' : layer==='mountain_peak' ? 'peak' :
        interest[props.subclass] || interest[props.class];
      if (!type) continue;
      // Tile ranks alone also include facilities and neighbourhoods. Use
      // the source classification, independent of the selected language.
      const cityLevel=layer==='place' && (props.class==='city' || type==='capital' ||
        (props.class==='town' && /[市区]$/.test(names.ja || names.local)));
      const rank=layer==='place' ? placeRank[props.class] ?? 7 : type==='peak' ? 7 : 8;
      decodeGeometry(feature.get(4),{moveTo(x,y){
        if (x<0 || y<0 || x>=extent || y>=extent) return;
        result.push(prepareLabel({names,placeClass:props.class,point:[longitude(tile.x+x/extent,tile.count),latitude(tile.y+y/extent,tile.count)],
          type,cityLevel,rank,order:Number(props.rank)||10}));
      }},extent,(x,y)=>[x,y]);
    }
  }
  return result;
}

async function readNames(tile,template,signal,priority='auto') {
  if (cache.has(tile.key)) return cache.get(tile.key);
  const response=await fetchTile(template.replace('{z}/{x}/{y}',tile.key),signal,priority);
  const buffer=await response.arrayBuffer();
  if (signal.aborted || buffer.byteLength>4000000) return [];
  const labels=tileNames(new Uint8Array(buffer),tile);
  if (cache.size>=96) cache.delete(cache.keys().next().value);
  cache.set(tile.key,labels);
  return labels;
}

// The inset is independent of the 3D camera. Project only its visible
// places, using the same language fallbacks and tile cache as the main map.
export function createLocatorLabels(host,{temperatures,wrap,x,y,coordinates,allowed=()=>true,geography}) {
  const layer=document.createElement('span');
  layer.className='locator-labels';
  layer.setAttribute('aria-hidden','true');
  host.append(layer);
  const measure=document.createElement('canvas').getContext('2d');
  const family=getComputedStyle(host).fontFamily;
  const widths=new Map();
  let base=[],extra=[],bounds,pin,request,timer,key='';
  let loading=false;
  async function loadCities() {
    loading=true;
    const data=await geography();
    loading=false;
    if (!data) return;
    base=data.cities.map(([ja,lon,lat,,population],order)=>({
      names:{ja,en:regionalEnglishName(ja)},point:[lon,lat],cityLevel:true,rank:population>=300000 ? 2 : 3,order
    }));
    render();
  }

  function render() {
    if (!bounds || host.hidden) return;
    const {left,top,zoom}=bounds;
    const width=host.clientWidth,height=host.clientHeight,lang=viewerLocale();
    const size=width<160 ? 10 : 11;
    measure.font='650 '+size+'px '+family;
    layer.style.fontSize=size+'px';
    const candidates=[];
    function add(label) {
      const [lon,lat]=label.point;
      let dx=x(lon)-left;
      if (wrap && dx<0) dx++;
      const u=dx*zoom,v=(y(lat)-top)*zoom;
      if (u<=0 || u>=1 || v<=0 || v>=1 || !allowed(lon,lat)) return;
      const px=Math.round(u*width),py=Math.round(v*height);
      if (px<5 || px>width-5 || py<9 || py>height-9) return;
      const country=label.rank===0;
      const localized=label.names[lang] || (lang.startsWith('zh-') && label.names.zh);
      const name=localName(label.names,localized || lang==='ja' ? lang : 'en');
      if (!name) return;
      candidates.push({label,name,country,px,py,score:label.rank+(localized ? 0 : .6)});
    }
    for (const item of base) add(item);
    for (const item of extra) add(item);
    candidates.sort((a,b)=>a.score-b.score || a.label.order-b.label.order);
    const rectangles=[],selected=[],seen=new Set();
    if (pin) {
      const [u,v]=pin;
      rectangles.push([u*width-11,v*height-13,u*width+11,v*height+13]);
    }
    const budget=Math.max(3,Math.min(11,Math.round(width*height/2600)));
    for (const {label,name,country,px,py} of candidates) {
      if (seen.has(name)) continue;
      const id=size+' '+name;
      if (!widths.has(id)) {
        if (widths.size>=512) widths.clear();
        widths.set(id,Math.ceil(measure.measureText(name).width)+2);
      }
      const temp=temperatures.caption(label,size);
      const span=Math.max(widths.get(id),temp?.width||0)+7;
      for (const reverse of [false,true]) {
        const l=reverse ? px+2-span : px-2,r=l+span,t=py-7,b=py+(temp ? 21 : 7);
        if (l<3 || r>width-3 || b>height-2 || rectangles.some(([x0,y0,x1,y1])=>l<x1+4 && r>x0-4 && t<y1+2 && b>y0-2)) continue;
        const el=document.createElement('span');
        el.className='locator-label'+(country ? ' country' : '')+(reverse ? ' reverse' : '');
        el.style.left=l+'px'; el.style.top=t+'px'; el.style.width=span+'px';
        el.dataset.lon=label.point[0]; el.dataset.lat=label.point[1];
        const dot=document.createElement('span'),text=document.createElement('span');
        dot.className='locator-label-dot'; text.className='locator-label-text';
        writeLabel(text,name,temp);
        el.append(dot,text);
        selected.push(el);
        rectangles.push([l,t,r,b]);
        seen.add(name);
        break;
      }
      if (selected.length>=budget) break;
    }
    layer.replaceChildren(...selected);
  }

  async function load(tiles,signal) {
    const labels=[];
    try {
      const template=await tileTemplate(signal);
      await visitTiles(tiles,signal,async tile=>{
        const rows=await readNames(tile,template,signal,'low');
        for (const row of rows) if (row.type==='place' && row.rank>=2 && row.rank<=4) labels.push(row);
      },2);
      if (!signal.aborted) { extra=labels; render(); }
    } catch { /* The bundled cities still work without name tiles. */ }
  }

  function update(left,top,zoom) {
    if (zoom===1 || host.hidden) {
      clearTimeout(timer); request?.abort();
      bounds=null; key=''; extra=[]; layer.replaceChildren();
      return;
    }
    if (!loading && !base.length) loadCities();
    bounds={left,top,zoom};
    const map={width:1,height:1,coordinates:([u,v])=>coordinates(left+u/zoom,top+v/zoom)};
    const span=map.coordinates([1,0])[0]-map.coordinates([0,0])[0];
    const z=clamp(Math.floor(Math.log2(720/span)),1,9);
    const tiles=visibleTiles(map,z).slice(0,12);
    const next=tiles.map(tile=>tile.key).join(',');
    if (next!==key) {
      key=next;
      clearTimeout(timer); request?.abort();
      const {signal}=request=new AbortController();
      timer=setTimeout(()=>load(tiles,signal),180);
    }
    render();
  }
  function movePin(u,v,redrawing) {
    if (pin && Math.abs(pin[0]-u)<.035 && Math.abs(pin[1]-v)<.045) return;
    pin=[u,v];
    if (bounds && !redrawing) render();
  }
  function hit(clientX,clientY) {
    for (const element of layer.children) {
      const r=element.getBoundingClientRect();
      if (clientX>=r.left && clientX<=r.right && clientY>=r.top && clientY<=r.bottom)
        return [Number(element.dataset.lon),Number(element.dataset.lat)];
    }
  }
  temperatures.subscribe(render);
  new ResizeObserver(render).observe(host);
  return {update,movePin,hit};
}

// Match the globe, terrain height, field of view and camera used by WebGL.
// The tangent test also hides labels anchored on the far side of the Earth.
function projector(view,width,height,elevation,heights) {
  const lat=view.lat*radians,sl=Math.sin(lat),cl=Math.cos(lat);
  const sy=Math.sin(view.yaw),cy=Math.cos(view.yaw),sp=Math.sin(view.pitch),cp=Math.cos(view.pitch);
  const distance=view.distance,focus=view.focusHeight*view.exaggeration/1000;
  const eye=[distance*cp*sy,-distance*cp*cy,earthRadius+focus+distance*sp];
  return ({point,cosLat:c})=>{
    const dlat=point[1]*radians-lat,dlon=(point[0]-view.lon)*radians;
    const halfSin2=Math.sin(dlon/2)**2;
    const drop=2*(Math.sin(dlat/2)**2+cl*c*halfSin2);
    const normal=[c*Math.sin(dlon),Math.sin(dlat)+2*sl*c*halfSin2,1-drop];
    // Only anchors are fixed. The sightline samples below move with the eye.
    let terrain=heights.get(point);
    if (terrain===undefined) {
      terrain=elevation(point)||0;
      heights.set(point,terrain);
    }
    const r=earthRadius+terrain*view.exaggeration/1000;
    if (normal.reduce((sum,v,i)=>sum+v*eye[i],0)<r-.003) return null;
    const east=r*normal[0],north=r*normal[1],up=(terrain-view.focusHeight)*view.exaggeration/1000-r*drop;
    const right=cy*east+sy*north,ahead=-sy*east+cy*north;
    const depth=distance+ahead*cp-up*sp;
    if (depth<=view.near) return null;
    const x=width/2+right*(view.lens*.5)*height/depth,y=height/2-(ahead*sp+up*cp)*(view.lens*.5)*height/depth;
    if (x<4 || x>width-10 || y<10 || y>height-15) return null;
    const visible=()=>{
      const target=normal.map(v=>r*v);
      for (const f of [.16,.32,.48,.64,.76,.86,.93,.97]) {
        const ex=eye[0]+f*(target[0]-eye[0]),ny=eye[1]+f*(target[1]-eye[1]),uz=eye[2]+f*(target[2]-eye[2]);
        const eq=cl*uz-sl*ny;
        const lon=view.lon+Math.atan2(ex,eq)/radians,lat=Math.atan2(sl*uz+cl*ny,Math.hypot(ex,eq))/radians;
        if ((elevation([lon,lat])-10)*view.exaggeration/1000>Math.hypot(ex,ny,uz)-earthRadius) return false;
      }
      return true;
    };
    return {x,y,depth,visible};
  };
}

export function createPlaceLabels(host,toggle,geography,elevation,stationElevation,temperatures) {
  let request,scene,currentView,names=[],base=[],stamp='',version=0;
  const measure=labelMetrics(host);
  temperatures.subscribe(updated);
  // Reserve the readouts and locator without forcing layout on each flight frame.
  const overlays=host.parentElement.querySelectorAll('.volume-site, #volume-locator, #volume-locator-reset, #volume-scale, .volume-credit');
  let reserved=[];
  const resize=new ResizeObserver(()=>{
    const origin=host.getBoundingClientRect();
    reserved=[];
    for (const el of overlays) {
      const rect=el.getBoundingClientRect();
      if (rect.width && rect.height) reserved.push([rect.left-origin.left,rect.top-origin.top,
        rect.right-origin.left,rect.bottom-origin.top]);
    }
    updated();
  });
  resize.observe(host);
  for (const el of overlays) resize.observe(el);
  let stations=[];
  let placeHeights=new WeakMap(),stationHeights=new WeakMap();
  function invalidate() {
    placeHeights=new WeakMap();
    stationHeights=new WeakMap();
    version++;
  }
  function clear() {
    request?.abort(); request=null; scene=null; currentView=null; names=[];host.replaceChildren();invalidate();
  }
  function updated() {
    version++;
    if (currentView) draw(currentView);
  }
  function setStations(next) {
    stations=next.map(({name,english,point})=>prepareLabel({names:{ja:name,en:english,local:name},point,type:'amedas',rank:2,order:-1}));
    stationHeights=new WeakMap();
    version++;
  }
  async function load(target) {
    clear();scene=target;
    if (!toggle.checked) return;
    const next=new AbortController(),signal=next.signal;
    request=next;
    if (!base.length) geography().then(data=>{
      if (!data || signal.aborted) return;
      base=(data.cities??[]).map(([ja,lon,lat,,population])=>({
        names:{ja,en:regionalEnglishName(ja)},point:[lon,lat],type:'place',cityLevel:true,
        rank:population>=2000000 ? 1 : population>=300000 ? 2 : 3,order:1/Math.max(1,population)}));
      for (const [ja,lon,lat] of data.mountains??[]) {
        const en=ja.startsWith('富士山＜') ? 'Mount Fuji' : regionalEnglishName(ja);
        base.push({names:{ja,en},point:[lon,lat],type:'peak',rank:7,order:10});
      }
      base.forEach(prepareLabel);
      updated();
    });
    try {
      const template=await tileTemplate(signal);
      const tiles=new Map();
      for (const {map} of target.bands.slice(0,2)) {
        const zoom=clamp(Math.floor(map.zoom-Math.log2(map.width/768)),3,14);
        for (const tile of visibleTiles(map,zoom).slice(0,20)) tiles.set(tile.key,tile);
      }
      await visitTiles([...tiles.values()],signal,async tile=>{
        const labels=await readNames(tile,template,signal);
        if (!signal.aborted) {names.push(...labels); version++;}
      });
      if (!signal.aborted) updated();
    } catch { /* Bundled regional names remain available offline. */ }
  }
  function draw(view) {
    currentView=view;
    if (!scene) return;
    const width=host.clientWidth,height=host.clientHeight;
    const key=[version,width,height,view.lat,view.lon,view.radius,view.yaw,view.pitch,view.exaggeration,view.focusHeight,view.lens,view.distance].join('/');
    if (key===stamp) return;
    stamp=key;
    const project=projector(view,width,height,elevation,placeHeights);
    const lang=viewerLocale();
    const candidates=[];
    if (toggle.checked) {
      for (const group of [base,names]) for (const label of group) {
        if (label.placeClass==='country' && view.radius<500) continue;
        const p=project(label);
        if (!p || p.depth/((view.lens*.5)*height)>limits[label.rank]) continue;
        if (!measure(label,lang)) continue;
        // Prefer localized tile names over the Japanese-only backup list.
        const fallback=group===base && lang!=='ja' && lang!=='en';
        candidates.push({label,...p,fallback});
      }
    }
    if (stations.length && view.radius<=160) {
      const projectStation=projector(view,width,height,stationElevation,stationHeights);
      for (const label of stations) {
        const p=projectStation(label);
        if (p && p.depth<=.35*(view.lens*.5)*height && measure(label,lang)) {
          candidates.push({label,...p});
        }
      }
    }
    // Station names take precedence when the station layer is visible.
    candidates.sort((a,b)=>Number(b.label.type==='amedas')-Number(a.label.type==='amedas') ||
      Number(!!a.fallback)-Number(!!b.fallback) || a.label.rank-b.label.rank || a.label.order-b.label.order || a.depth-b.depth || a.label.name.localeCompare(b.label.name));
    const boxes=[],seen=new Set();
    const budget=Math.max(5,Math.min(26,Math.round(width*height/38000)));
    for (const c of candidates) {
      const {name,type,size,span:baseSpan}=c.label;
      if (type!=='amedas' && seen.has(name)) continue;
      if (type!=='amedas' && boxes.length>=budget) break;
      const temp=temperatures.caption(c.label,size);
      const marker=type==='amedas' ? 0 : 7;
      const span=temp ? Math.max(baseSpan,marker+temp.width) : baseSpan;
      const h=18*(temp ? 2 : 1);
      const top=Math.round(c.y-9);
      let left=Math.round(c.x+(type==='amedas' ? 6 : 0));
      function fits(x) {
        const right=x+span;
        const gap=type==='amedas' ? 4 : 28,vertical=type==='amedas' ? 3 : 15;
        return x>=4 && right<=width-4 && top>=4 && top+h<=height-4 &&
          !reserved.some(([l,t,r,b])=>x<r+4 && right>l-4 && top<b+4 && top+h>t-4) &&
          !boxes.some(([l,t,r,b])=>x<r+gap && right>l-gap && top<b+vertical && top+h>t-vertical);
      }
      if (!fits(left)) {
        if (type!=='amedas') continue;
        left=Math.round(c.x-6-span);
        if (!fits(left)) continue;
      }
      if (!c.visible()) continue;
      // Reuse nodes in display order, preserving visibility and tie-breaking.
      const el=host.children[boxes.length] ?? document.createElement('span');
      if (el.className!==type) el.className=type;
      writeLabel(el,name,temp);
      if (el.style.fontSize!==size+'px') el.style.fontSize=size+'px';
      const transform='translate('+left+'px, '+top+'px)';
      if (el.style.transform!==transform) el.style.transform=transform;
      if (!el.parentNode) host.append(el);
      boxes.push([left,top,left+span,top+h]);seen.add(name);
    }
    while (host.childElementCount>boxes.length) host.lastElementChild.remove();
  }
  return {load,draw,clear,invalidate,setStations};
}
