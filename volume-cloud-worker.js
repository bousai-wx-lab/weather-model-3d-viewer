import { cloudFieldSampler } from './volume-density.js?v=cloud-flight-1';
import { resolveCloudImage, traceRows } from './volume-ray.js?v=cloud-flight-1';

// One immutable forecast per worker. A change of view can supersede a strip
// without waiting for the other rows or transferring the atlases again.
// The interactive viewer uses one short-lived worker per forecast. Inputs
// are copied in small batches so the viewer retains the wind samples.
import { cloudOverview, estimateClouds } from './volume-clouds.js?v=cloud-flight-1';
import { cloudSpace, opticalLayers } from './volume-cloud-space.js?v=cloud-flight-1';
const maxPacked=12*1024*1024;
const maxExpanded=64*1024*1024;

// The native byte planes have a fixed order and sizes determined by the
// grids. Never allocate a buffer of a size declared by the compressed data.
function layout({grid,fieldGrid,styleGrid,volumeTypes,volumeTop,hasTotal}) {
  function cells(g,limit) {
    if (!Array.isArray(g) || g.length!==6 || !g.every(Number.isFinite) ||
        !g.slice(4).every(n=>Number.isInteger(n) && n>0 && n<=limit)) throw Error('Invalid cloud grid');
    return g[4]*g[5];
  }
  const map=cells(grid,512),field=cells(fieldGrid,512),n=cells(styleGrid,256),atlas=4*64*n;
  const sizes={volume:atlas,shape:atlas,bounds:atlas,weather:atlas,
    amount:4*map,guide:4*map,detail:4*field,cuts:4*n,motifs:8*n,cirrus:4*n,streets:4*n,
    patterns:n,systems:n,shadow:4*n,pixels:4*4*6*n};
  if (!(volumeTypes instanceof Set) || !Number.isFinite(volumeTop) || typeof hasTotal!=='boolean' ||
      Object.values(sizes).reduce((a,b)=>a+b,0)>maxExpanded) throw Error('Invalid cloud overview');
  return Object.entries(sizes);
}

// Feed subarray views under backpressure. A Blob or a combined input buffer
// would temporarily duplicate the entire uncompressed forecast.
function chunks(planes,step) {
  let i=0,offset=0;
  return new ReadableStream({pull(controller) {
    const plane=planes[i];
    controller.enqueue(plane.subarray(offset,offset+step));
    offset+=step;
    if (offset>=plane.length) { i++; offset=0; }
    if (i===planes.length) controller.close();
  }});
}

async function pack(overview) {
  const {grid,fieldGrid,styleGrid,volumeTypes,volumeTop,hasTotal,space}=overview;
  const meta={grid,fieldGrid,styleGrid,volumeTypes,volumeTop,hasTotal};
  const planes=layout(meta).map(([key,length])=>{
    const plane=key==='pixels' ? space.pixels : overview[key];
    if (!(plane instanceof Uint8Array) || plane.length!==length) throw Error('Unexpected cloud plane');
    return plane;
  });
  const stream=chunks(planes,256*1024).pipeThrough(new CompressionStream('gzip'));
  const parts=[];
  let size=0;
  await stream.pipeTo(new WritableStream({write(part) {
    size+=part.length;
    if (size>maxPacked) throw Error('Cloud cache full');
    parts.push(part);
  }}));
  const bytes=new Uint8Array(size);
  let offset=0;
  for (const part of parts) { bytes.set(part,offset); offset+=part.length; }
  return {version:1,meta,bytes};
}

async function restore({version,meta,bytes}) {
  if (version!==1 || !(bytes instanceof Uint8Array) || !bytes.length || bytes.length>maxPacked) {
    throw Error('Invalid cloud cache');
  }
  const sizes=layout(meta);
  const overview={...meta,space:{width:meta.styleGrid[4]*4,height:meta.styleGrid[5]*6}};
  const stream=chunks([bytes],8192).pipeThrough(new DecompressionStream('gzip'));
  let i=0,offset=0,plane;
  // Separate buffers let the renderer release large atlases after upload
  // while retaining the much smaller shadow and weather pattern grids.
  await stream.pipeTo(new WritableStream({write(part) {
    let from=0;
    while (from<part.length) {
      if (!offset) {
        if (i>=sizes.length) throw Error('Oversize cloud cache');
        const [key,length]=sizes[i++];
        plane=new Uint8Array(length);
        if (key==='pixels') overview.space.pixels=plane;
        else overview[key]=plane;
      }
      const count=Math.min(part.length-from,plane.length-offset);
      plane.set(part.subarray(from,from+count),offset);
      from+=count;
      offset+=count;
      if (offset===plane.length) offset=0;
    }
  }}));
  if (offset || i!==sizes.length) throw Error('Incomplete cloud cache');
  send(overview);
}

function send(overview) {
  const transfer=new Set();
  if (overview?.space) transfer.add(overview.space.pixels.buffer);
  for (const value of Object.values(overview ?? {})) if (ArrayBuffer.isView(value)) transfer.add(value.buffer);
  self.postMessage({overview},[...transfer]);
}

let air={};
function build({fields,model,cover,total,totalGrid,ocean}) {
  fields.air=air;
  air={};
  const source=estimateClouds(fields,model,cover,null,total,totalGrid,ocean);
  return cloudOverview(source,total,totalGrid,cover);
}
async function prepare(job) {
  const {software}=job;
  const result=build(job);
  job=null;
  const overview=await result;
  if (overview && !software) {
    overview.space=cloudSpace(overview);
    overview.shadow=opticalLayers(overview);
  }
  send(overview);
}

let field, camera, sampler;
self.onmessage=({data:job})=>{
  if ('pack' in job) {
    pack(job.pack).then(packed=>self.postMessage({packed},[packed.bytes.buffer]))
      .catch(()=>self.postMessage({failed:true}));
    return;
  }
  if ('restore' in job) {
    restore(job.restore).catch(()=>self.postMessage({failed:true}));
    return;
  }
  if (job.air) {
    Object.assign(air,job.air);
    return;
  }
  if (job.prepare) {
    prepare(job.prepare).catch(()=>self.postMessage({failed:true}));
    return;
  }
  if (job.field) {
    field=job.field;
    return;
  }
  const {id,width,height,first,end,subset}=job;
  if (job.resolve) {
    const bytes=resolveCloudImage(job.resolve,width,height);
    self.postMessage({id,bytes},[bytes.buffer]);
    return;
  }
  if (job.camera) {
    camera=job.camera;
    sampler=cloudFieldSampler(field,camera.view.sun ?? [0,0,1]);
  }
  const {view,style,depth,steps}=camera;
  const count=width*(end-first);
  const data=new Uint8ClampedArray(4*count), distance=new Float32Array(count);
  traceRows({width,height,data,distance,subset},first,end,view,style,field,depth,width,height,sampler,steps);
  self.postMessage({id,first,end,data,distance},[data.buffer,distance.buffer]);
};
