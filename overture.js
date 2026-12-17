// Read the visible part of the Overture buildings PMTiles archive only.
// Keep a single immutable release per session. Neither STAC links nor
// strings from map attributes are ever treated as resource URLs.
import { Protobuf, decodeGeometry, tileId, directory, findEntry,
  longitude, latitude, xIndex, yIndex, MAX_MERCATOR_LAT } from './basemap.js?v=msm-buildings-2';
import { wrapLongitude } from './global-coordinates.js?v=msm-city-1';
import { roofTriangles } from './urban.js?v=msm-buildings-2';

const pinned='2026-12-16.0';
const base='https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/';
const catalog='https://stac.overturemaps.org/catalog.json';
const count=2**14, text=new TextDecoder();
const attributes=new Set(['id','building_id','height','min_height','num_floors','min_floor',
  'is_underground','roof_shape','roof_direction','roof_orientation','roof_height','roof_color',
  'roof_material','facade_color','facade_material','@height_source']);
const options={credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',priority:'low'};

async function bounded(stream,limit,signal) {
  const reader=stream.getReader(),chunks=[];
  let length=0;
  try {
    while (true) {
      signal.throwIfAborted();
      const {value,done}=await reader.read();
      if (done) break;
      length+=value.byteLength;
      if (length>limit) throw Error('建物のデータ上限');
      chunks.push(value);
    }
  } finally {reader.cancel().catch(()=>{});}
  const data=new Uint8Array(length);
  let offset=0;
  for (const part of chunks) {data.set(part,offset);offset+=part.length;}
  return data;
}

async function range(url,offset,length,signal,tag) {
  const end=offset+length-1;
  if (!(Number.isSafeInteger(offset) && offset>=0 && Number.isSafeInteger(end) &&
      Number.isInteger(length) && length>0 && length<=2500000)) throw Error('建物の取得範囲が不正です');
  const timeout=AbortSignal.any([signal,AbortSignal.timeout(12500)]);
  const response=await fetch(url,{...options,signal:timeout,headers:{Range:'bytes='+offset+'-'+end}});
  const current=response.headers.get('ETag'),size=response.headers.get('Content-Length');
  if (response.status!==206 || (size && Number(size)!==length) || (tag && tag!==current)) {
    await response.body?.cancel();
    throw Error('建物の区画を読み込めません');
  }
  const data=await bounded(response.body,length,timeout);
  if (data.length!==length) throw Error('建物の区画が不完全です');
  return {data,tag:current};
}

async function openArchive(signal) {
  let release=pinned;
  try {
    const timeout=AbortSignal.any([signal,AbortSignal.timeout(3500)]);
    const r=await fetch(catalog,{...options,signal:timeout});
    if (r.ok) {
      const {latest}=JSON.parse(text.decode(await bounded(r.body,262144,timeout)));
      if (typeof latest==='string' && /^20\d\d-\d\d-\d\d\.\d{1,3}$/.test(latest) && latest>=pinned) release=latest;
    }
  } catch {signal.throwIfAborted();}
  async function header(version) {
    const url=base+version+'/buildings.pmtiles';
    const {data,tag}=await range(url,0,16384,signal);
    const view=new DataView(data.buffer),offset=i=>Number(view.getBigUint64(i,true));
    const root=offset(8),end=root+offset(16);
    if (text.decode(data.subarray(0,7))!=='PMTiles' || data[7]!==3 || data[99]!==1 ||
        data[100]>14 || data[101]<14 || root<127 || end>data.length || end<=root)
      throw Error('建物の索引が不正です');
    return {url,tag,root:await directory(data.subarray(root,end),data[97]),leaf:offset(40),
      tile:offset(56),dirCompression:data[97],tileCompression:data[98],leaves:new Map()};
  }
  try {return await header(release);}
  catch (error) {
    if (signal.aborted || release===pinned) throw error;
    return header(pinned);
  }
}

async function tileBytes(archive,id,signal,lifetime) {
  let entries=archive.root;
  for (let depth=0;depth<4;depth++) {
    signal.throwIfAborted();
    const entry=findEntry(entries,id);
    if (!entry) return null;
    if (entry.run) {
      const {data}=await range(archive.url,archive.tile+entry.offset,entry.length,signal,archive.tag);
      if (archive.tileCompression===1) return data;
      if (archive.tileCompression!==2) throw Error('建物の圧縮方式が未対応です');
      return bounded(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')),6000000,signal);
    }
    // Neighbouring tiles often share a leaf. Only a complete shutdown of
    // the source should cancel the shared directory lookup.
    const leaves=archive.leaves;
    if (!leaves.has(entry.offset)) {
      if (leaves.size>=12) leaves.delete(leaves.keys().next().value);
      const request=range(archive.url,archive.leaf+entry.offset,entry.length,lifetime,archive.tag)
        .then(({data})=>directory(data,archive.dirCompression))
        .catch(error=>{if (leaves.get(entry.offset)===request) leaves.delete(entry.offset);throw error;});
      leaves.set(entry.offset,request);
    }
    entries=await leaves.get(entry.offset);
  }
  throw Error('建物の索引階層が不正です');
}

function property(bytes) {
  const p=new Protobuf(bytes),code=p.varint();
  if (code===10) {
    const n=p.varint();
    if (n<=96 && p.position+n<=bytes.length) return text.decode(bytes.subarray(p.position,p.position+n));
  }
  if (code===21 || code===25) {
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    return code===21 ? view.getFloat32(p.position,true) : view.getFloat64(p.position,true);
  }
  // Ignore unneeded 64-bit attributes, including negative int64 values.
  if (bytes.length>9) return;
  if (code===32 || code===40 || code===56) return p.varint();
  if (code===48) {
    const n=p.varint();
    return n%2 ? -(n+1)/2 : n/2;
  }
}

function feature(raw,keys,values,part) {
  // Numeric MVT feature IDs are uint64 and can exceed JS integer precision.
  // Use the string ID in the tags for building/part joins.
  const stream=new Protobuf(raw);
  if (raw[0]===8) {
    stream.position=1;
    while (raw[stream.position++]>=128) if (stream.position>10) return;
  }
  const fields=new Map(stream.fields()),geometry=fields.get(4),tags=fields.get(2);
  if (fields.get(3)!==3 || !(geometry instanceof Uint8Array) || geometry.length>8192 ||
      !(tags instanceof Uint8Array) || tags.length>1024) return;
  const t=new Protobuf(tags),p=Object.create(null);
  while (t.position<tags.length) {
    const k=keys[t.varint()],i=t.varint();
    if (attributes.has(k)) p[k]=values[i];
  }
  if (p.is_underground || typeof p.id!=='string' || !p.id ||
      (part && (typeof p.building_id!=='string' || !p.building_id))) return;
  // In these tiles an OSM part's height already includes min_height,
  // e.g. the spire starts at 330 m and tops out at 443.2 m.
  const floor=p.num_floors>0 && p.num_floors<=220 ? +p.num_floors : 0;
  const minHeight=Math.max(0,p.min_height??(p.min_floor??0)*3);
  const known=p.height>0;
  // A ground-level footprint can fill a gap without displacing a better
  // record. Do not invent a roof or a free-floating building part.
  const outlineOnly=!known && !floor;
  if (outlineOnly && (part || minHeight || p.height!=null)) return;
  const height=known ? +p.height : outlineOnly ? 3 : floor*3;
  if (!(height>minHeight && height<=1200)) return;
  const direction=Number(p.roof_direction);
  const appearance=value=>typeof value==='string' ? value : '';
  return {geometry,id:p.id,parent:part ? p.building_id : '',height,minHeight,outlineOnly,
    estimated:!known || /\bML\b/i.test(p['@height_source']) || (!p.min_height && minHeight>0),
    roofHeight:p.roof_height>0 && p.roof_height<height-minHeight ? +p.roof_height : 0,
    direction:Number.isFinite(direction) ? (direction%360+360)%360 : undefined,
    shape:appearance(p.roof_shape),orientation:appearance(p.roof_orientation),
    facadeColor:appearance(p.facade_color),facadeMaterial:appearance(p.facade_material),
    roofColor:appearance(p.roof_color),roofMaterial:appearance(p.roof_material)};
}

function outline(row,extent,project,out) {
  const {geometry,...info}=row;
  let ring,points=0;
  const paths=[];
  decodeGeometry(geometry,{
    moveTo(x,y) {ring=[[x,y]];paths.push(ring);},
    lineTo(x,y) {if (ring && (x!==ring.at(-1)[0] || y!==ring.at(-1)[1])) ring.push([x,y]);},
    closePath() {
      if (ring?.length>1 && ring[0][0]===ring.at(-1)[0] && ring[0][1]===ring.at(-1)[1]) ring.pop();
    }
  },extent,(x,y)=>[x,y]);
  let rings=[];
  function finish() {
    if (points>240 || !rings.length) return;
    let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
    for (const [x,y] of rings[0]) {l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);}
    const cx=(l+r)*.5,cy=(t+b)*.5;
    if (cx<0 || cx>=extent || cy<0 || cy>=extent) return;
    const roof=roofTriangles(rings);
    if (!roof.length) return;
    const vertices=new Set(rings.flat());
    for (const tri of roof) for (const p of tri) vertices.add(p);
    for (const p of vertices) [p[0],p[1]]=project(p[0],p[1]);
    out.items.push({...info,center:project(cx,cy),rings,roof});
    out.cost+=vertices.size+roof.length;
  }
  for (const path of paths) {
    if (path.length<3) continue;
    let area=0,a=path.at(-1);
    for (const b of path) {area+=a[0]*b[1]-b[0]*a[1];a=b;}
    if (area>0) {finish();rings=[path];points=path.length;}
    else if (area<0 && rings.length) {rings.push(path);points+=path.length;}
  }
  finish();
}

async function readBuildings(bytes,tile,signal,light) {
  const out={cost:0,items:[]},rows=[];
  let last=performance.now(),step=0;
  async function pause() {
    await new Promise(resolve=>setTimeout(resolve,0));
    signal.throwIfAborted();
    last=performance.now();
  }
  for (const [id,layer] of new Protobuf(bytes).fields()) {
    if (id!==3) continue;
    const keys=[],values=[],features=[];
    let name,extent=4096;
    for (const [key,value] of new Protobuf(layer).fields()) {
      if (key===1) name=text.decode(value);
      if (key===2) features.push(value);
      if (key===3) keys.push(text.decode(value));
      if (key===4) values.push(property(value));
      if (key===5) extent=value;
      if (features.length+values.length+keys.length>110000) throw Error('建物の密度上限');
      if (++step%512===0 && performance.now()-last>5) await pause();
    }
    if (!['building','building_part'].includes(name) || !Number.isInteger(extent) || extent<256 || extent>65536) continue;
    const project=(x,y)=>[wrapLongitude(longitude(tile.x+x/extent,count)),latitude(tile.y+y/extent,count)];
    for (const raw of features) {
      const row=feature(raw,keys,values,name==='building_part');
      if (row) rows.push({row,extent,project});
      if (++step%128===0 && performance.now()-last>5) await pause();
    }
  }
  rows.sort((a,b)=>a.row.outlineOnly-b.row.outlineOnly || b.row.height-a.row.height);
  for (const {row,extent,project} of rows) {
    if (out.cost>=(light?22000:61000) || out.items.length>=(light?1600:4800)) break;
    outline(row,extent,project,out);
    if (++step%48===0 && performance.now()-last>5) await pause();
  }
  return out.items;
}

// Join visible tiles first so a cross-boundary part suppresses its parent
// as well. If only floating parts are known, keep a podium underneath.
function assemble(models) {
  const starts=new Map();
  for (const b of models) if (b.parent) {
    starts.set(b.parent,Math.min(starts.get(b.parent)??Infinity,b.minHeight));
  }
  const result=[];
  for (const b of models) {
    if (b.parent || !starts.has(b.id)) result.push(b);
    else if (starts.get(b.id)>b.minHeight)
      result.push({...b,height:b.outlineOnly ? starts.get(b.id) : Math.min(starts.get(b.id),b.height),
        outlineOnly:false,roofHeight:0,shape:'flat',estimated:true});
  }
  return result;
}

function near({lon,lat,yaw=0,pitch=0,agl,quality,flying}) {
  const x=xIndex(wrapLongitude(lon),count),y=yIndex(lat,count);
  const span=40075017*Math.cos(lat*Math.PI/180)/count;
  const ahead=Math.min(.94,Math.max(flying ? .63 : .33,agl/(Math.tan(Math.max(.25,pitch))*span)))*Math.cos(pitch);
  const dx=-Math.sin(yaw)*ahead,dy=-Math.cos(yaw)*ahead,tiles=[];
  for (let row=Math.floor(y)-1;row<=Math.floor(y)+1;row++) {
    if (row<0 || row>=count) continue;
    for (let col=Math.floor(x)-1;col<=Math.floor(x)+1;col++) {
      const a=col+.5-x,b=row+.5-y;
      const center=col===Math.floor(x) && row===Math.floor(y);
      const tile={x:(col+count)%count,y:row,z:14};
      tile.id=tileId(tile);
      tile.score=center ? -1 : (a-dx)**2+(b-dy)**2;
      tiles.push(tile);
    }
  }
  return tiles.sort((a,b)=>a.score-b.score).slice(0,quality==='light' ? 2 : flying ? 3 : quality==='ultra' ? 5 : 4);
}

export function createOvertureSource(refresh) {
  const cache=new Map(),failed=new Map(),pending=new Map();
  let archive,lifetime,queue=[],display=[],stamp='',timer,light,limit;
  function emit() {
    display=assemble(queue.flatMap(t=>cache.get(t.id)??[]));
    refresh();
  }
  function clear() {
    clearTimeout(timer);
    lifetime?.abort();
    for (const request of pending.values()) request.abort();
    archive=lifetime=null;queue=[];display=[];stamp='';
    cache.clear();failed.clear();pending.clear();
  }
  async function load(tile,signal) {
    if (!archive) {
      lifetime=new AbortController();
      const opened=openArchive(lifetime.signal).catch(error=>{
        if (archive===opened) archive=null;
        throw error;
      });
      archive=opened;
    }
    const active=lifetime.signal;
    const head=await archive;
    signal.throwIfAborted();
    const bytes=await tileBytes(head,tile.id,signal,active);
    signal.throwIfAborted();
    return bytes ? readBuildings(bytes,tile,signal,light) : [];
  }
  function pump() {
    clearTimeout(timer);
    if (pending.size>=limit) return;
    const tile=queue.find(t=>!cache.has(t.id) && !pending.has(t.id) && !(failed.get(t.id)>performance.now()));
    if (!tile) return;
    const id=tile.id,request=new AbortController();
    pending.set(id,request);
    load(tile,request.signal).then(items=>{
      if (request.signal.aborted) return;
      cache.set(id,items);
      for (const key of cache.keys()) {
        if (cache.size<=queue.length+1) break;
        if (!queue.some(t=>t.id===key)) cache.delete(key);
      }
      if (items.length) emit();
    }).catch(()=>{
      if (request.signal.aborted) return;
      if (failed.size>=16) failed.delete(failed.keys().next().value);
      failed.set(id,performance.now()+60000);
    }).finally(()=>{
      if (pending.get(id)!==request) return;
      pending.delete(id);
      clearTimeout(timer);
      timer=setTimeout(pump,75);
    });
    timer=setTimeout(pump,140);
  }
  function update(view) {
    const {agl,lon,lat,quality,flying}=view;
    if (!(agl>=0 && agl<=5000 && Math.abs(lat)<MAX_MERCATOR_LAT && Number.isFinite(lon))) {
      if (stamp) {clear();refresh();}
      return;
    }
    if (stamp && light!==(quality==='light')) clear();
    light=quality==='light';limit=light || flying ? 1 : 2;
    const tiles=near(view),key=tiles.map(t=>t.id).sort().join('/');
    if (stamp===key) return;
    queue=tiles;stamp=key;
    for (const [id,request] of pending) {
      if (!tiles.some(t=>t.id===id)) {request.abort();pending.delete(id);}
    }
    clearTimeout(timer);
    timer=setTimeout(pump,flying?150:65);
    emit();
  }
  return {update,clear,buildings:()=>display};
}
