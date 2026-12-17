import { createDraco } from './plateau-draco.js?v=msm-plateau-1';
import { decodePlateau } from './plateau-decode.js?v=msm-plateau-1';

let codec;
async function start() {
  const url=new URL('./draco/draco_decoder_gltf.wasm?v=msm-plateau-1',import.meta.url);
  const response=await fetch(url,{credentials:'omit',redirect:'error'});
  if (!response.ok) throw new Error('Draco decoder');
  return createDraco(await response.arrayBuffer());
}
async function draco(bytes,attributes) {
  const read=await (codec??=start());
  return read(bytes,attributes);
}

self.onmessage=async ({data:{id,buffer,transform,textures}})=>{
  const transfer=new Set();
  try {
    const tile=await decodePlateau(buffer,draco,transform,textures);
    for (const building of tile.buildings) for (const part of building.parts) {
      transfer.add(part.vertices.buffer);
      transfer.add(part.indices.buffer);
      if (part.texture) transfer.add(part.texture);
    }
    self.postMessage({id,tile},[...transfer]);
  } catch {
    codec=null;
    for (const item of transfer) item.close?.();
    self.postMessage({id,tile:null});
  }
};
