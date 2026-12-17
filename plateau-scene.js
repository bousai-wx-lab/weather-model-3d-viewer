import { KM_LAT } from './volume-data.js?v=lean-ft3-1';
import { wrapLongitude } from './global-coordinates.js?v=msm-city-1';

// Decode off the animation loop and serialize jobs to bound peak memory.
// Closing the window or turning buildings off also releases the Wasm heap.
export function createPlateauDecoder() {
  let worker,active,timer,id=0;
  const jobs=[];
  function clear() {
    clearTimeout(timer);
    worker?.terminate(); worker=null;
    active?.reject(); active=null;
    for (const task of jobs.splice(0)) task.reject();
  }
  function pump() {
    if (active || !jobs.length) return;
    active=jobs.shift();
    try {
      if (!worker) {
        const url=new URL('./plateau-worker.js?v=msm-plateau-1',import.meta.url);
        const target=worker=new Worker(url,{type:'module'});
        target.onmessage=({data})=>{
          if (worker!==target || active?.id!==data.id) return;
          clearTimeout(timer);
          if (data.tile) active.resolve(data.tile);
          else active.reject();
          active=null;
          pump();
        };
        target.onmessageerror=target.onerror=()=>{if (worker===target) clear();};
      }
      timer=setTimeout(clear,18000);
      const {id,buffer,transform,textures}=active;
      worker.postMessage({id,buffer,transform,textures},[buffer]);
    } catch { clear(); }
  }
  function decode(buffer,transform,textures) {
    return new Promise((resolve,reject)=>{
      if (jobs.length>=5) {reject();return;}
      jobs.push({id:++id,buffer,transform,textures,resolve,reject});
      pump();
    });
  }
  return {decode,clear};
}

const extents=new WeakMap();
// Index only PLATEAU meshes that reached this frame's draw budget. Coverage
// rectangles of PLATEAU tiles alone would hide unrelated, unmapped houses.
export function footprintIndex() {
  const cells=new Map(),ids=new Set(),cell=x=>Math.floor(x*1000);
  function visit([w,s,e,n],test) {
    if (!(w<=e && s<=n && e-w<.12 && n-s<.12)) return false;
    for (let i=cell(w);i<=cell(e);i++) for (let j=cell(s);j<=cell(n);j++) {
      if (test(i*200000+j)) return true;
    }
    return false;
  }
  function add({bounds,id},lod) {
    if (id) ids.add(id);
    const record={bounds,lod};
    visit(bounds,k=>{
      if (!cells.has(k)) cells.set(k,[]);
      cells.get(k).push(record);
    });
  }
  function intersects(bounds,lod,id) {
    if (id && ids.has(id)) return true;
    const [w,s,e,n]=bounds;
    return visit(bounds,k=>cells.get(k)?.some(record=>{
      if (lod===record.lod && id) return false;
      const [a,b,c,d]=record.bounds;
      const dx=Math.min(c,e)-Math.max(a,w),dy=Math.min(d,n)-Math.max(b,s);
      if (dx<=0 || dy<=0) return false;
      const area=(e-w)*(n-s),other=(c-a)*(d-b),overlap=dx*dy;
      return overlap>=(lod ? .72 : .53)*Math.min(area,other) ||
        (!lod && overlap>.31*area && (w+e)*.5>=a && (w+e)*.5<=c && (s+n)*.5>=b && (s+n)*.5<=d);
    }));
  }
  function extent(b) {
    if (extents.has(b)) return extents.get(b);
    let w=Infinity,s=Infinity,e=-Infinity,n=-Infinity;
    for (const ring of b.rings) for (const [lon,lat] of ring) {
      w=Math.min(w,lon);e=Math.max(e,lon);s=Math.min(s,lat);n=Math.max(n,lat);
    }
    const box=[w,s,e,n];
    extents.set(b,box);
    return box;
  }
  return {add,intersects,fallback:b=>!intersects(extent(b),0),mark:b=>add({bounds:extent(b)},1)};
}

// One indexed draw per photo atlas, one for all untextured buildings.
// Project local offsets in double precision before packing the GPU buffers.
function batch({items,points,count},texture,grid,heightAt) {
  const vertices=new Float32Array(points*11),indices=new Uint32Array(count);
  let j=0,k=0;
  for (const {building,part,ground} of items) {
    const v=part.vertices,base=j/11,[lon,lat]=building.center;
    for (let i=0;i<v.length;i+=8) {
      const x=lon+v[i],y=lat+v[i+1],z=v[i+2];
      vertices[j++]=wrapLongitude(x-grid.lon)*grid.kx;
      vertices[j++]=(y-grid.lat)*KM_LAT;
      // Extend only the foot of a wall down a slope. Keep all roof offsets
      // relative to one level and independent of the terrain exaggeration.
      let floor=ground;
      if (z<.15) {
        const h=heightAt([x,y]);
        if (Number.isFinite(h)) floor=Math.min(h,ground);
      }
      vertices[j++]=floor;
      vertices[j++]=v[i+3];vertices[j++]=v[i+4];vertices[j++]=v[i+5];
      vertices[j++]=z<.15 ? -.35 : z;
      vertices[j++]=v[i+6];vertices[j++]=v[i+7];
      j+=2;
    }
    for (const index of part.indices) indices[k++]=base+index;
  }
  return {vertices,indices,texture};
}

// At a low viewing angle the nearest buildings can be entirely below
// the screen. Share the same mesh budget between the eye and its target.
export function buildingPriority(view,agl=0) {
  const ahead=Math.min(1.2,.001*agl/Math.tan(Math.max(.32,view.pitch)));
  const east=-Math.sin(view.yaw),north=Math.cos(view.yaw),tilt=Math.cos(view.pitch);
  return (dx,dy)=>{
    const d=Math.hypot(dx,dy),near=d-.63*tilt*(dx*east+dy*north);
    if (ahead<.01 || d>ahead*2.5) return near;
    const target=Math.hypot(dx-east*ahead,dy-north*ahead);
    return Math.min(near,.52*target+.04*d);
  };
}

export function cityModels(tiles,grid,view,heightAt,quality,agl) {
  const covered=footprintIndex(),atlases=new Map(),visible=new Set(),candidates=[];
  let points=quality==='light' ? 41000 : quality==='ultra' ? 260000 : 158000;
  let count=points*4;
  const priority=buildingPriority(view,agl);
  const reach=Math.min(5,Math.max(1.15,view.radius*2.6));
  const sources=new Set();
  for (const {buildings,lod,source='PLATEAU'} of tiles) for (const building of buildings) {
    const {center:[lon,lat],bounds:[w,s,e,n]}=building;
    if (!(e>w && n>s && e-w<.1 && n-s<.1)) continue;
    const dx=wrapLongitude(lon-view.lon)*grid.kx,dy=(lat-view.lat)*KM_LAT;
    const score=priority(dx,dy);
    if (score<reach) candidates.push({building,lod,score,source});
  }
  candidates.sort((a,b)=>b.lod-a.lod || a.score-b.score);
  for (const {building:b,lod,source} of candidates) {
    if (points<3 || count<3) break;
    if (covered.intersects(b.bounds,lod,b.id)) continue;
    let n=0,c=0;
    for (const p of b.parts) {n+=p.vertices.length/8;c+=p.indices.length;}
    if (n>points || c>count || !c) continue;
    const ground=heightAt(b.center);
    if (!Number.isFinite(ground)) continue;
    covered.add(b,lod);visible.add(lod);sources.add(source);
    points-=n;count-=c;
    for (const part of b.parts) {
      const key=part.texture || null;
      if (!atlases.has(key)) atlases.set(key,{items:[],points:0,count:0});
      const group=atlases.get(key);
      group.items.push({part,building:b,ground});
      group.points+=part.vertices.length/8;
      group.count+=part.indices.length;
    }
  }
  const parts=Array.from(atlases,([image,group])=>batch(group,image,grid,heightAt));
  return {parts,lod:Math.max(0,...visible),photos:parts.some(p=>p.texture),fallback:covered.fallback,sources};
}
