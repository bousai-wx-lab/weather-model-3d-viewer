import { cloudFieldSampler } from './volume-density.js?v=cloud-quality-v13';
import { resolveCloudImage, traceRows } from './volume-ray.js?v=cloud-quality-v13';

// One immutable forecast per worker. A change of view can supersede a strip
// without waiting for the other rows or transferring the atlases again.
// The interactive viewer uses one short-lived worker per forecast. Inputs
// are copied in small batches so the viewer retains the wind samples.
import { cloudOverview, estimateClouds } from './volume-clouds.js?v=lean-ft3-1';
import { cloudSpace, opticalLayers } from './volume-cloud-space.js?v=lean-ft3-1';
const air={};
async function prepare({fields,model,cover,total,totalGrid,ocean,software}) {
  fields.air=air;
  const source=estimateClouds(fields,model,cover,null,total,totalGrid,ocean);
  const overview=await cloudOverview(source,total,totalGrid,cover);
  const transfer=new Set();
  if (overview) {
    if (!software) {
      overview.space=cloudSpace(overview);
      overview.shadow=opticalLayers(overview);
      transfer.add(overview.space.pixels.buffer);
    }
    for (const value of Object.values(overview)) if (ArrayBuffer.isView(value)) transfer.add(value.buffer);
  }
  self.postMessage({overview},[...transfer]);
}

let field, camera, sampler;
self.onmessage=({data:job})=>{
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
