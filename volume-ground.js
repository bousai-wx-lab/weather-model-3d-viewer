import { RASTER_ROOT, RASTER_STYLES, visibleTiles, drawRasterTile, xIndex, yIndex } from './basemap.js?v=volume-ground-2';
import { drawContour, pressureFeatures } from './overlays.js?v=contour-settings';
import { camera } from './volume-ground-cpu.js?v=cloud-steady-v15';
import { cameraPosition, clamp, earthRadius, KM_LAT } from './volume-data.js?v=volume-ground-2';

const radians=Math.PI/180;
const longitudeDelta=(a,b)=>((b-a+540)%360)-180;

function linePoint(lon,lat) {
  const cosLat=Math.cos(lat*radians);
  return {lon,lat,x:cosLat*Math.cos(lon*radians),y:cosLat*Math.sin(lon*radians),z:Math.sin(lat*radians)};
}

function linePoints(lines) {
  return lines.map(line=>{
    const points=[linePoint(...line[0])];
    for (let i=1;i<line.length;i++) {
      const [lon,lat]=line[i-1], [nextLon,nextLat]=line[i];
      if (Math.abs(lon)===180 && lon===nextLon) {
        // The source closes land polygons at the antimeridian.
        points.push(null,linePoint(nextLon,nextLat));
        continue;
      }
      const dx=longitudeDelta(lon,nextLon), dy=nextLat-lat;
      // Short arcs keep the interpolation at the Earth's horizon accurate.
      const steps=Math.max(1,Math.ceil(Math.hypot(dx,dy)/.08));
      for (let step=1;step<=steps;step++) {
        points.push(linePoint(lon+dx*step/steps,lat+dy*step/steps));
      }
    }
    return points;
  });
}

function lineSegments(lines,view,width,height,heightOf,heightAt) {
  const {point,altitude}=cameraPosition(view);
  const eye=linePoint(...point), relief=view.exaggeration/1000;
  const eyeCos=earthRadius/(earthRadius+Math.max(0,altitude*relief));
  const eyeSin=Math.sqrt(1-eyeCos*eyeCos);
  const projection=camera(view,width,height);
  const origin={lon:view.lon,lat:view.lat,kx:KM_LAT};
  const project=(lon,lat,elevation)=>projection.transform(origin,(lon-origin.lon)*KM_LAT,(lat-origin.lat)*KM_LAT,elevation);
  const margin=(p,elevation)=>{
    // A ridge can reach above the sea-level horizon.
    const cos=earthRadius/(earthRadius+Math.max(0,elevation*relief));
    const horizon=eyeCos*cos-eyeSin*Math.sqrt(1-cos*cos);
    return p.x*eye.x+p.y*eye.y+p.z*eye.z-horizon;
  };
  const segments=[];
  // Clip in screen coordinates before expanding the strokes. Depth in km
  // is reciprocal-linear after projection, including at both clipped ends.
  function draw(a,b,level=0) {
    if (a.depth<view.near && b.depth<view.near) return;
    if (a.depth<view.near || b.depth<view.near) {
      const t=(view.near-a.depth)/(b.depth-a.depth);
      const edge={right:a.right+t*(b.right-a.right),up:a.up+t*(b.up-a.up),depth:view.near};
      if (a.depth<view.near) a=edge;
      else b=edge;
    }
    const start=projection.screen(a), end=projection.screen(b);
    const dx=end.x-start.x, dy=end.y-start.y;
    let lo=0, hi=1;
    for (const [value,delta,limit] of [[start.x,dx,width],[start.y,dy,height]]) {
      if (!delta) {
        if (value< -5 || value>limit+5) return;
        continue;
      }
      const u=(-5-value)/delta, v=(limit+5-value)/delta;
      lo=Math.max(lo,Math.min(u,v)); hi=Math.min(hi,Math.max(u,v));
      if (lo>=hi) return;
    }
    const span=(hi-lo)*Math.max(Math.abs(dx),Math.abs(dy));
    if (span<.04) return;
    // Long projected segments must follow the ground instead of spanning
    // valleys at the height of the two endpoints.
    if (span>8 && level<9 && a.x!==undefined && b.x!==undefined) {
      const lon=view.lon+(a.x+b.x)/(2*KM_LAT), lat=view.lat+(a.y+b.y)/(2*KM_LAT);
      const h=heightAt([lon,lat]);
      const mid=project(lon,lat,Number.isFinite(h) ? h : 0);
      draw(a,mid,level+1);
      draw(mid,b,level+1);
      return;
    }
    for (const t of [lo,hi]) {
      segments.push(start.x+t*dx,start.y+t*dy,1/((1-t)/start.depth+t/end.depth));
    }
  }

  // Reject arcs even a 10 km summit could not lift above the horizon
  // before sampling the terrain of off-screen continents.
  const peak=earthRadius/(earthRadius+10000*relief);
  const limit=eyeCos*peak-eyeSin*Math.sqrt(1-peak*peak)-.002;
  for (const line of lines) {
    let previous,previousHeight,previousMargin,previousProjection;
    for (const current of line) {
      if (!current || current.x*eye.x+current.y*eye.y+current.z*eye.z<limit) {
        previous=null;
        continue;
      }
      const currentHeight=heightOf(current);
      const currentMargin=margin(current,currentHeight);
      const currentProjection=currentMargin>=0 ? project(current.lon,current.lat,currentHeight) : null;
      if (previous && (previousProjection || currentProjection)) {
        if (previousProjection && currentProjection) draw(previousProjection,currentProjection);
        else {
          const t=previousMargin/(previousMargin-currentMargin);
          const edge=project(previous.lon+t*longitudeDelta(previous.lon,current.lon),
            previous.lat+t*(current.lat-previous.lat),previousHeight+t*(currentHeight-previousHeight));
          draw(previousProjection ?? edge,currentProjection ?? edge);
        }
      }
      previous=current;
      previousHeight=currentHeight;
      previousMargin=currentMargin;
      previousProjection=currentProjection;
    }
  }
  return new Float32Array(segments);
}

// A shallow view compresses distant lines into a stripe at the horizon.
// Fade them in as the eye turns down. Clouds do not participate in the
// ground depth test, but terrain between the eye and the line does.
export function groundLineOpacity(pitch) {
  const t=clamp((pitch/radians-10)/15,0,1);
  return t*t*(3-2*t);
}

export function createGroundLineOverlay(canvas,heightAt) {
  let source,lines,pose,segments;
  let heights=new WeakMap();
  function heightOf(point) {
    if (!heights.has(point)) {
      const value=heightAt([point.lon,point.lat]);
      heights.set(point,Number.isFinite(value) ? value : 0);
    }
    return heights.get(point);
  }
  return {
    hide() {
      source=lines=pose=segments=null;
      heights=new WeakMap();
    },
    invalidateTerrain() {
      heights=new WeakMap();
      pose=null;
    },
    draw(graphics,view,geometry,color,lineWidth,opacity) {
      if (!geometry?.length || !opacity) return;
      const width=canvas.clientWidth, height=canvas.clientHeight;
      if (!width || !height) return;
      const nextPose=[width,height,view.lon,view.lat,view.yaw,view.pitch,view.distance,view.near,
        view.lens,view.focusHeight,view.exaggeration].join('/');
      if (geometry!==source) {
        source=geometry;
        lines=linePoints(geometry);
        pose=null;
      }
      if (pose!==nextPose) {
        segments=lineSegments(lines,view,width,height,heightOf,heightAt);
        pose=nextPose;
      }
      graphics.drawGroundLines(segments,color,lineWidth,opacity,view);
    },
  };
}

export function groundMap(grid,size) {
  const width=(grid.nx-1)*grid.step, height=(grid.ny-1)*grid.step;
  const pixel=([lon,lat])=>[(.5+(lon-grid.lon)*grid.kx/width)*size,(.5-(lat-grid.lat)*KM_LAT/height)*size];
  const coordinates=([x,y])=>[grid.lon+(x/size-.5)*width/grid.kx, grid.lat+(.5-y/size)*height/KM_LAT];
  return {width:size,height:size,ratio:1,pixel,coordinates,zoom:Math.log2(360*size*grid.kx/width/256)};
}

// Stop scheduling work as soon as a scene is superseded.
export async function visitTiles(tiles,signal,visit,concurrency=4) {
  let cursor=0;
  async function next() {
    while (!signal.aborted && cursor<tiles.length) {
      const tile=tiles[cursor++];
      try { await visit(tile); } catch { /* Gaps keep the underlying map. */ }
    }
  }
  await Promise.all(Array.from({length:Math.min(tiles.length,concurrency)},next));
}
export async function fetchTile(url,signal,priority='auto') {
  const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',priority,
    signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])});
  if (!response.ok) throw new Error('タイル未提供');
  return response;
}

// The first GPU frame can occupy the main thread for longer than a tile
// deadline. Start the network clocks after the synchronous scene build and
// retry a timed-out read once, only while this footprint is still current.
const afterSceneBuild=()=>new Promise(resolve=>setTimeout(resolve,0));
async function rasterBlob(url,signal) {
  try {
    return await (await fetchTile(url,signal)).blob();
  } catch (error) {
    if (signal.aborted || error.name!=='TimeoutError') throw error;
    return (await fetchTile(url,signal)).blob();
  }
}

// drawRasterTile rounds the edges of each strip. All higher-resolution
// descendants redrawn over this tile lie inside the same geographic box.
function tileRect(map,tile) {
  const [left,top]=map.pixel([tile.west,tile.north]);
  const [right,bottom]=map.pixel([tile.east,tile.south]);
  const x=Math.max(0,Math.floor(left)),y=Math.max(0,Math.floor(top));
  const width=Math.min(map.width,Math.ceil(right))-x;
  const height=Math.min(map.height,Math.ceil(bottom))-y;
  if (width>0 && height>0) return {x,y,width,height};
}

// Keep original decoded tiles, so repeated camera moves never resample a
// resampled image. Reserve at most 1 MiB separately for the flight path so
// speculative requests never evict tiles from the 32 MiB display cache.
export function createGroundImagery() {
  const cache=new Map();
  const ahead=new Map();
  let preview;
  // Reserve space for the current near and middle fields. Regional tiles
  // finishing last must not evict the originals under the camera.
  const protectedKeys=new Set();
  function cancelPrefetch() {
    preview?.abort();
    preview=null;
  }
  function beginFrame() {
    cancelPrefetch();
    protectedKeys.clear();
  }
  function remember(key,entry) {
    cache.set(key,entry);
    if (cache.size>128) {
      for (const oldest of cache.keys()) {
        if (protectedKeys.has(oldest)) continue;
        cache.get(oldest).image.close(); cache.delete(oldest);
        break;
      }
    }
  }
  function find(key) {
    const entry=cache.get(key);
    if (entry) { cache.delete(key); cache.set(key,entry); }
    return entry;
  }
  function clear() {
    beginFrame();
    for (const {image} of cache.values()) image.close();
    cache.clear();
    for (const {image} of ahead.values()) image.close();
    ahead.clear();
  }
  async function prefetch(map,style,signal) {
    if (style!=='aerial' || signal.aborted) return;
    preview?.abort();
    preview=new AbortController();
    const stop=AbortSignal.any([signal,preview.signal]);
    const source=RASTER_STYLES.aerial,prefix=source.path+'/';
    const z=clamp(Math.floor(map.zoom),source.min,source.max);
    const tiles=visibleTiles(map,z).filter(tile=>!protectedKeys.has(prefix+tile.key)
      && !cache.has(prefix+tile.key)).slice(0,4);
    const wanted=new Set(tiles.map(tile=>prefix+tile.key));
    for (const [key,{image}] of ahead) {
      if (!wanted.has(key)) { image.close(); ahead.delete(key); }
    }
    await visitTiles(tiles,stop,async tile=>{
      const key=prefix+tile.key;
      if (ahead.has(key) || cache.has(key) || protectedKeys.has(key)) return;
      const blob=await (await fetchTile(RASTER_ROOT+key+'.'+source.format,stop,'low')).blob();
      if (stop.aborted) return;
      const image=await createImageBitmap(blob);
      if (stop.aborted || cache.has(key) || image.width!==256 || image.height!==256) image.close();
      else ahead.set(key,{image,source:tile});
    },1);
  }
  async function paint(map,style,ctx,signal,changed) {
    let source=RASTER_STYLES[style];
    if (!source) return false;
    if (style==='terrain' && map.zoom<4) source=RASTER_STYLES.shade;
    const z=clamp(Math.floor(map.zoom),source.min,source.max);
    const tiles=visibleTiles(map,z);
    const prefix=source.path+'/';
    for (const tile of tiles) {
      if (protectedKeys.size>=108) break;
      protectedKeys.add(prefix+tile.key);
    }
    for (const tile of tiles) {
      const key=prefix+tile.key,entry=ahead.get(key);
      if (!entry) continue;
      ahead.delete(key);
      if (cache.has(key)) entry.image.close();
      else remember(key,entry);
    }
    const details=new Map();
    // A sharp tile fetched for the previous near field can still cover part
    // of the current mid-distance field. Keep those details over coarser data.
    for (const [key,entry] of cache) {
      const tile=entry.source;
      if (!key.startsWith(prefix) || tile.z<=z || tile.z>z+3) continue;
      const scale=2**(tile.z-z);
      const parent=z+'/'+Math.floor(tile.x/scale)+'/'+Math.floor(tile.y/scale);
      if (!details.has(parent)) details.set(parent,[]);
      details.get(parent).push(key);
    }
    function drawDetails(tile) {
      const keys=details.get(tile.key) ?? [];
      let drawn=false;
      for (const key of keys) {
        const entry=find(key);
        if (entry) { drawRasterTile(ctx,map,{...entry.source,...entry}); drawn=true; }
      }
      return drawn;
    }
    let received=false;
    const missing=[];
    for (const tile of tiles) {
      const exact=find(prefix+tile.key);
      if (exact) {
        drawRasterTile(ctx,map,{...tile,...exact});
        received=true;
      } else {
        missing.push(tile);
        // Very distant zooms can turn a whole district into just a few
        // stretched pixels. Only fill holes behind the retained photograph.
        const min=style==='aerial' ? Math.max(source.min,z-3) : source.min;
        for (let parentZoom=z-1;parentZoom>=min;parentZoom--) {
          const scale=2**(z-parentZoom);
          const parent=find(prefix+parentZoom+'/'+Math.floor(tile.x/scale)+'/'+Math.floor(tile.y/scale));
          if (parent) {
            if (style==='aerial') ctx.globalCompositeOperation='destination-over';
            drawRasterTile(ctx,map,{...tile,...parent});
            ctx.globalCompositeOperation='source-over';
            received=true;
            break;
          }
        }
      }
      if (details.has(tile.key)) {
        details.get(tile.key).sort((a,b)=>cache.get(a).source.z-cache.get(b).source.z);
        if (drawDetails(tile)) received=true;
      }
    }
    if (missing.length) await afterSceneBuild();
    await visitTiles(missing,signal,async tile=>{
      const key=prefix+tile.key;
      let entry=find(key);
      if (!entry) {
        const blob=await rasterBlob(RASTER_ROOT+key+'.'+source.format,signal);
        const image=await createImageBitmap(blob);
        if (signal.aborted || image.width!==256 || image.height!==256) { image.close(); return; }
        entry=find(key);
        if (entry) image.close();
        else {
          entry={image,source:tile};
          remember(key,entry);
        }
      }
      drawRasterTile(ctx,map,{...tile,...entry});
      drawDetails(tile);
      received=true;
      changed(tileRect(map,tile));
    });
    return received;
  }
  return {beginFrame,paint,prefetch,cancelPrefetch,clear};
}

// Reuse the decoded samples of overlapping tiles synchronously. Keep only
// tiles inside the new footprint, never a chain of previous samplers.
export function loadElevation(map,signal,previous) {
  const z=clamp(Math.round(map.zoom-Math.log2(map.width/360)),1,14);
  const count=2**z;
  const images=new Map();
  const missing=[];
  for (const tile of visibleTiles(map,z)) {
    const key=tile.y*count+tile.x;
    const data=previous?.images.get(key);
    if (previous?.zoom===z && data) images.set(key,data);
    else missing.push(tile);
  }
  const dem=elevationSampler(z,images);
  const ready=fillElevation(missing,signal,count,images);
  return {dem,ready};
}

async function fillElevation(missing,signal,count,images) {
  if (!missing.length) return false;
  await afterSceneBuild();
  if (signal.aborted) return false;
  const incoming=new Map();
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=256;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  await visitTiles(missing,signal,async tile=>{
    const blob=await rasterBlob(RASTER_ROOT+'dem_png/'+tile.key+'.png',signal);
    const image=await createImageBitmap(blob,{colorSpaceConversion:'none',premultiplyAlpha:'none'});
    try {
      if (signal.aborted || image.width!==256 || image.height!==256) return;
      ctx.clearRect(0,0,256,256); ctx.drawImage(image,0,0);
      incoming.set(tile.y*count+tile.x,ctx.getImageData(0,0,256,256).data);
    } finally { image.close(); }
  });
  if (signal.aborted) return false;
  // Switch the camera height samples and the mesh in the same frame.
  for (const [key,data] of incoming) images.set(key,data);
  return incoming.size>0;
}

function elevationSampler(z,images) {
  const count=2**z, size=count*256;
  function tile(x,y) {
    if (x<0 || y<0 || x>=size || y>=size) return;
    return images.get(Math.floor(y/256)*count+Math.floor(x/256));
  }
  function pixel(data,x,y) {
    if (!data) return NaN;
    const i=((y&255)*256+(x&255))*4;
    const n=data[i]*65536+data[i+1]*256+data[i+2];
    return !data[i+3] || n===8388608 ? NaN : (n>8388608?n-16777216:n)*.01;
  }
  function sample([lon,lat]) {
    if (!images.size) return NaN;
    const x=xIndex(lon,count)*256-.5;
    if (!(x>-1 && x<size)) return NaN;
    const y=yIndex(lat,count)*256-.5;
    if (!(y>-1 && y<size)) return NaN;
    const i=Math.floor(x), j=Math.floor(y);
    // One tile lookup suffices except at the last row or column of a tile.
    // At the world edge, -1 also maps to 255, so the next pixel is still tried.
    const right=(i&255)===255, bottom=(j&255)===255;
    const a=tile(i,j);
    if (!a && !right && !bottom) return NaN;
    const b=right ? tile(i+1,j) : a;
    const c=bottom ? tile(i,j+1) : a;
    const d=bottom ? (right ? tile(i+1,j+1) : c) : b;
    const fx=x-i, fy=y-j;
    let sum=0,total=0,h=pixel(a,i,j),w=(1-fx)*(1-fy);
    if (Number.isFinite(h)) {sum+=w*h;total+=w;}
    h=pixel(b,i+1,j); w=fx*(1-fy);
    if (Number.isFinite(h)) {sum+=w*h;total+=w;}
    h=pixel(c,i,j+1); w=(1-fx)*fy;
    if (Number.isFinite(h)) {sum+=w*h;total+=w;}
    h=pixel(d,i+1,j+1); w=fx*fy;
    if (Number.isFinite(h)) {sum+=w*h;total+=w;}
    return total ? sum/total : NaN;
  }
  return Object.assign(sample,{zoom:z,images});
}

const pressureCache=new WeakMap();

export function pressureOverlay(map,fields,interval,color) {
  let cached=pressureCache.get(fields);
  if (!cached || cached.interval!==interval) {
    const packed=Int16Array.from(fields.ground.pressure_msl,p=>Number.isFinite(p) ? Math.round(p*10) : -32768);
    cached={interval,bands:pressureFeatures(fields.surfaceGrid,packed,interval).bands};
    pressureCache.set(fields,cached);
  }
  const overlay=document.createElement('canvas');
  overlay.width=map.width; overlay.height=map.height;
  const ctx=overlay.getContext('2d');
  const [west,north]=map.coordinates([0,0]), [east,south]=map.coordinates([map.width,map.height]);
  const labels=[];
  ctx.lineJoin='round';
  for (const [level,paths] of cached.bands) {
    ctx.beginPath();
    for (const {points,closed} of paths) {
      if (points.every(p=>p[0]<west) || points.every(p=>p[0]>east) ||
          points.every(p=>p[1]<south) || points.every(p=>p[1]>north)) continue;
      const pixels=points.map(map.pixel);
      drawContour(ctx,pixels,closed);
      const anchor=pixels.find(([x,y])=>x>40 && x<map.width-40 && y>40 && y<map.height-40);
      if (anchor && labels.every(l=>Math.hypot(l[0]-anchor[0],l[1]-anchor[1])>110)) labels.push([...anchor,level/10]);
    }
    const major=level%200===0;
    ctx.lineCap='round';
    ctx.strokeStyle='#172330'; ctx.lineWidth=major ? 12 : 9; ctx.stroke();
    ctx.strokeStyle=color ?? (major ? '#ffe5aa' : '#f9fbff'); ctx.lineWidth=major ? 7 : 5; ctx.stroke();
  }
  ctx.font='bold 23px sans-serif'; ctx.lineWidth=4; ctx.strokeStyle='#17222c'; ctx.fillStyle=color ?? '#fff';
  for (const [x,y,level] of labels) { ctx.strokeText(String(level),x,y); ctx.fillText(String(level),x,y); }
  return overlay;
}
