// Data only. Ground contact, altitude and the forecast remain independent
// of the visual building heights and illustrative line widths.
import { Protobuf, decodeGeometry, longitude, latitude, xIndex, yIndex } from './basemap.js?v=msm-buildings-2';
import { fetchTile } from './volume-ground.js?v=msm-city-1';
import { wrapLongitude } from './global-coordinates.js?v=msm-city-1';

const decoder=new TextDecoder();
const host='https://tiles.openfreemap.org';
const empty=()=>({buildings:[],ways:[]});
const widths=new Map([['motorway',20],['trunk',16],['primary',13],['secondary',10],['tertiary',8],['minor',5]]);
const attributes=new Set(['class','subclass','render_height','render_min_height','hide_3d','brunnel','indoor','layer']);

function value(bytes) {
  const p=new Protobuf(bytes);
  const code=p.varint();
  if (code===10) {
    const n=p.varint();
    if (n<=48) return decoder.decode(bytes.subarray(p.position,p.position+n));
  }
  if (code===21 || code===25) {
    const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    return code===21 ? v.getFloat32(p.position,true) : v.getFloat64(p.position,true);
  }
  if (code===32 || code===40 || code===56) return p.varint();
  if (code===48) {
    const v=p.varint();
    return v%2 ? -(v+1)/2 : v/2;
  }
}

function paths(bytes,extent) {
  const parts=[];
  let path;
  decodeGeometry(bytes,{
    moveTo(x,y) { path=[[x,y]]; parts.push(path); },
    lineTo(x,y) {
      if (x!==path.at(-1)[0] || y!==path.at(-1)[1]) path.push([x,y]);
    },
    closePath() {
      if (path.length>1 && path[0][0]===path.at(-1)[0] && path[0][1]===path.at(-1)[1]) path.pop();
    }
  },extent,(x,y)=>[x,y]);
  return parts;
}

function cross(a,b,c) {
  return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
}

// Tile y increases southward. Clockwise exteriors have positive area.
// Simple convex footprints need no extra roof vertices. For concavities
// and courtyards, pair crossings between consecutive vertex latitudes.
export function roofTriangles(rings) {
  const outer=rings[0],out=[];
  if (rings.length===1 && outer.every((p,i)=>cross(p,outer[(i+1)%outer.length],outer[(i+2)%outer.length])>=0)) {
    for (let i=2;i<outer.length;i++) out.push([outer[0],outer[i-1],outer[i]]);
    return out;
  }
  const levels=new Set(),edges=[];
  for (const ring of rings) {
    let prev=ring.at(-1);
    for (const point of ring) {
      levels.add(point[1]);
      if (prev[1]!==point[1]) {
        const [a,b]=prev[1]<point[1] ? [prev,point] : [point,prev];
        edges.push({a,b,slope:(b[0]-a[0])/(b[1]-a[1])});
      }
      prev=point;
    }
  }
  const ys=[...levels].sort((a,b)=>a-b);
  const at=({a,b,slope},y)=>y===a[1] ? a : y===b[1] ? b : [a[0]+(y-a[1])*slope,y];
  for (let i=1;i<ys.length;i++) {
    const y0=ys[i-1],y1=ys[i],cuts=[];
    for (const e of edges) if (e.a[1]<=y0 && e.b[1]>=y1) {
      const top=at(e,y0),bottom=at(e,y1);
      cuts.push({top,bottom,order:top[0]+bottom[0]});
    }
    if (cuts.length%2) return [];
    cuts.sort((a,b)=>a.order-b.order);
    for (let j=0;j<cuts.length;j+=2) {
      const {top:a,bottom:d}=cuts[j],{top:b,bottom:c}=cuts[j+1];
      if (b[0]>a[0]) out.push([a,b,c]);
      if (c[0]>d[0]) out.push([a,c,d]);
    }
    if (out.length>480) return [];
  }
  return out;
}

function addBuilding(result,rings,height,minHeight,extent,project) {
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity,n=0;
  for (const ring of rings) {
    n+=ring.length;
    if (n>180) return;
    for (const [x,y] of ring) {
      x0=Math.min(x0,x); y0=Math.min(y0,y);
      x1=Math.max(x1,x); y1=Math.max(y1,y);
    }
  }
  // A whole buffered building is owned by the tile containing its centre.
  const x=(x0+x1)/2,y=(y0+y1)/2;
  if (x<0 || x>=extent || y<0 || y>=extent || x0===x1 || y0===y1) return;
  const roof=roofTriangles(rings);
  if (!roof.length) return;
  const points=new Set(rings.flat());
  for (const triangle of roof) for (const p of triangle) points.add(p);
  for (const p of points) [p[0],p[1]]=project(p[0],p[1]);
  result.buildings.push({center:project(x,y),height,minHeight,rings,roof});
  result.vertices+=points.size+roof.length;
}

// Cut the vector-tile buffer from lines, retaining crossings on both sides
// of the date line. A line lying on a tile edge belongs to one tile only.
function addWay(result,path,kind,width,extent,project) {
  let points;
  for (let i=1;i<path.length;i++) {
    const a=path[i-1],b=path[i];
    let lo=0,hi=1;
    for (let axis=0;axis<2;axis++) {
      const d=b[axis]-a[axis];
      if (!d) {
        if (a[axis]<0 || a[axis]>=extent) hi=0;
      } else {
        const s=-a[axis]/d,t=(extent-a[axis])/d;
        lo=Math.max(lo,Math.min(s,t)); hi=Math.min(hi,Math.max(s,t));
      }
    }
    if (lo>=hi) { points=null; continue; }
    const at=t=>project(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t);
    if (!points || lo>0) {
      points=[at(lo)];
      result.ways.push({kind,width,points});
      result.linePoints++;
    }
    points.push(at(hi)); result.linePoints++;
    if (hi<1) points=null;
    if (result.linePoints>=10000 || result.ways.length>=1800) return;
  }
}

async function decode(data,tile,signal) {
  const result={...empty(),vertices:0,linePoints:0};
  let last=performance.now(),steps=0;
  for (const [tag,bytes] of new Protobuf(data).fields()) {
    if (tag!==3) continue;
    const layers=new Protobuf(bytes);
    let name,extent=4096;
    const keys=[],values=[],features=[];
    for (const [id,raw] of layers.fields()) {
      if (id===1) {
        name=decoder.decode(raw);
        if (!['building','transportation','waterway'].includes(name)) break;
      }
      if (id===2) features.push(raw);
      if (id===3) keys.push(decoder.decode(raw));
      if (id===4) values.push(value(raw));
      if (id===5) extent=raw;
      if (values.length+keys.length+features.length>60000) throw new Error('地図データ上限');
    }
    if (!['building','transportation','waterway'].includes(name) || !Number.isInteger(extent) || extent<256 || extent>65536) continue;
    const project=(x,y)=>[wrapLongitude(longitude(tile.x+x/extent,tile.count)),latitude(tile.y+y/extent,tile.count)];
    const building=name==='building';
    if (building && tile.count<16384) continue;
    // OpenMapTiles groups multiple footprints with the same properties.
    // Process the tallest first if a very dense tile hits the vertex limit.
    const full=()=>building ? result.vertices>=24000 || result.buildings.length>=2000 :
      result.linePoints>=10000 || result.ways.length>=1800;
    const selected=[];
    for (const raw of features) {
      if (++steps%128===0 && performance.now()-last>4) {
        await new Promise(resolve=>setTimeout(resolve,0));
        signal.throwIfAborted(); last=performance.now();
      }
      const fields=new Map(new Protobuf(raw).fields());
      const tags=fields.get(2),geometry=fields.get(4);
      if (fields.get(3)!==(building ? 3 : 2) || !(tags instanceof Uint8Array) ||
          !(geometry instanceof Uint8Array) || geometry.length>100000) continue;
      const stream=new Protobuf(tags),props={};
      while (stream.position<tags.length) {
        const key=keys[stream.varint()],v=values[stream.varint()];
        if (attributes.has(key)) props[key]=v;
      }
      if (building) {
        const height=Number(props.render_height),minHeight=Number(props.render_min_height??0);
        if (!props.hide_3d && height>minHeight && minHeight>=0 && height<=1200)
          selected.push({geometry,height,minHeight});
      } else {
        if (props.indoor===1 || props.indoor==='yes' || props.brunnel==='tunnel' || props.layer<0 || props.subclass==='subway') continue;
        const c=props.class;
        const kind=name==='waterway' ? 'water' : c==='rail' || c==='transit' ? 'rail' : 'road';
        const width=kind==='rail' ? 5 : kind==='water' ? (c==='river' ? 20 : c==='canal' ? 10 : 4) : widths.get(c);
        if (width) selected.push({geometry,kind,width});
      }
    }
    selected.sort((a,b)=>building ? b.height-a.height : b.width-a.width);
    for (const {geometry,height,minHeight,kind,width} of selected) {
      if (full()) break;
      let rings=[];
      const flush=()=>{ if (rings.length) addBuilding(result,rings,height,minHeight,extent,project); };
      for (const path of paths(geometry,extent)) {
        if (!building) addWay(result,path,kind,width,extent,project);
        else if (path.length>=3) {
          let area=0,prev=path.at(-1);
          for (const p of path) { area+=prev[0]*p[1]-p[0]*prev[1]; prev=p; }
          if (area>0) { flush(); rings=[path]; }
          else if (area<0 && rings.length) rings.push(path);
        }
        if (full()) break;
        if (++steps%32===0 && performance.now()-last>4) {
          await new Promise(resolve=>setTimeout(resolve,0));
          signal.throwIfAborted(); last=performance.now();
        }
      }
      if (building && !full()) flush();
    }
  }
  return {buildings:result.buildings,ways:result.ways};
}

function coverage(lon,lat,radius,yaw,pitch,light,buildings) {
  const z=buildings ? 14 : radius<8 ? 13 : 12;
  const count=2**z,x=xIndex(wrapLongitude(lon),count),y=yIndex(lat,count);
  const cos=Math.cos(pitch),dx=-Math.sin(yaw)*cos,dy=-Math.cos(yaw)*cos;
  const candidates=[];
  for (let j=Math.floor(y)-1;j<=Math.floor(y)+1;j++) {
    if (j<0 || j>=count) continue;
    for (let i=Math.floor(x)-1;i<=Math.floor(x)+1;i++) {
      const a=i+.5-x,b=j+.5-y;
      const score=i===Math.floor(x) && j===Math.floor(y) ? -1 : (a-.52*dx)**2+(b-.52*dy)**2;
      const col=(i+count)%count;
      candidates.push({x:col,y:j,count,key:z+'/'+col+'/'+j,score});
    }
  }
  return candidates.sort((a,b)=>a.score-b.score).slice(0,light ? 3 : 6);
}

export function createUrbanSource(onChange) {
  const cache=new Map(),pending=new Map(),failed=new Map();
  let queue=[],stamp='',template='',timer,display=empty(),showBuildings=false,showWays=false;
  function emit() {
    display=empty();
    for (const {key} of queue) {
      const data=cache.get(key);
      if (!data) continue;
      if (showBuildings) display.buildings.push(...data.buildings);
      if (showWays) display.ways.push(...data.ways);
    }
    onChange();
  }
  async function load(tile,signal) {
    if (!template) {
      const json=await (await fetchTile(host+'/planet',signal)).json();
      const url=json.tiles?.[0];
      if (typeof url!=='string' || !url.startsWith(host+'/planet/') || !url.endsWith('/{z}/{x}/{y}.pbf') ||
          new URL(url).origin!==host) throw new Error('地図を取得できません');
      template=url;
    }
    const response=await fetchTile(template.replace('{z}/{x}/{y}',tile.key),signal,'low');
    const data=await response.arrayBuffer();
    signal.throwIfAborted();
    if (data.byteLength>4000000) throw new Error('地図データ上限');
    return decode(new Uint8Array(data),tile,signal);
  }
  function pump() {
    clearTimeout(timer);
    if (pending.size>=(template ? 2 : 1)) return;
    const tile=queue.find(({key})=>!pending.has(key) && !cache.has(key) && !(failed.get(key)>performance.now()));
    if (!tile) return;
    const {key}=tile,controller=new AbortController();
    pending.set(key,controller);
    load(tile,controller.signal).then(data=>{
      if (controller.signal.aborted) return;
      cache.set(key,data);
      for (const id of cache.keys()) {
        if (cache.size<=queue.length+2) break;
        if (!queue.some(t=>t.key===id)) cache.delete(id);
      }
      emit();
    }).catch(()=>{
      if (!controller.signal.aborted) {
        if (failed.size>=12) failed.delete(failed.keys().next().value);
        failed.set(key,performance.now()+30000);
      }
    }).finally(()=>{
      if (pending.get(key)!==controller) return;
      pending.delete(key);
      clearTimeout(timer);
      timer=setTimeout(pump,80);
    });
    timer=setTimeout(pump,100);
  }
  function clear() {
    clearTimeout(timer);
    for (const c of pending.values()) c.abort();
    pending.clear(); cache.clear(); failed.clear();
    queue=[]; stamp=''; display=empty();
  }
  function update({lon,lat,radius,yaw=0,pitch=0,light,buildings,ways}) {
    const active=Number.isFinite(lon) && Math.abs(lat)<85 && radius>0;
    // Both building sources use the same camera clearance cutoff upstream.
    const b=!!(active && buildings);
    const w=!!(active && ways && radius<=(light ? 9 : 18));
    if (!b && !w) {
      if (stamp) {clear(); onChange();}
      return;
    }
    const tiles=coverage(lon,lat,radius,yaw,pitch,light,b);
    const next=[b,w,...tiles.map(t=>t.key).sort()].join(':');
    if (stamp===next) return;
    queue=tiles; stamp=next; showBuildings=b; showWays=w;
    for (const [id,c] of pending) if (!queue.some(t=>t.key===id)) { c.abort(); pending.delete(id); }
    clearTimeout(timer);
    timer=setTimeout(pump,65);
    emit();
  }
  return {update,clear,features:()=>display};
}
