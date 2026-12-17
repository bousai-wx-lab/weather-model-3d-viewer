// Decode a self-contained PLATEAU tile off the main thread. Only embedded
// geometry and image buffers are read. No URLs in a tile are followed.
const decoder=new TextDecoder();
const identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
const maxPoints=600000;

function unpack(buffer) {
  const data=new DataView(buffer);
  const u=i=>data.getUint32(i,true);
  const json=(i,n)=>JSON.parse(decoder.decode(new Uint8Array(buffer,i,n)).replace(/[\s\0]+$/,''));
  let offset=0,features={},batch={};
  if (u(0)===0x6d643362) { // b3dm
    if (u(4)!==1 || u(8)!==buffer.byteLength) throw Error('Invalid b3dm');
    if (u(12)) features=json(28,u(12));
    const start=28+u(12)+u(16);
    if (u(20)) batch=json(start,u(20));
    offset=start+u(20)+u(24);
  }
  const end=offset+u(offset+8),size=u(offset+12);
  if (u(offset)!==0x46546c67 || u(offset+4)!==2 || u(offset+16)!==0x4e4f534a ||
      end>buffer.byteLength || offset+28+size>end) throw Error('Invalid GLB');
  const model=json(offset+20,size);
  const bin=offset+28+size,bytes=u(bin-8);
  if (u(bin-4)!==0x004e4942 || bin+bytes>end) throw Error('Missing GLB data');
  function view(i) {
    const v=model.bufferViews[i];
    const start=v.byteOffset??0;
    if (v.buffer!==0 || start<0 || v.byteLength<=0 || start+v.byteLength>bytes)
      throw Error('Invalid GLB buffer view');
    return new Uint8Array(buffer,bin+start,v.byteLength);
  }
  const rtc=features.RTC_CENTER??model.extensions?.CESIUM_RTC?.center??[0,0,0];
  return {model,batch,view,rtc};
}

// Uncompressed glTF attributes, including interleaved buffers.
function read(model,view,id) {
  const a=model.accessors[id];
  const array=[Int8Array,Uint8Array,Int16Array,Uint16Array,null,Uint32Array,Float32Array][a.componentType-5120];
  const dim={SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[a.type];
  if (!array || !dim || a.sparse || a.count>maxPoints*6) throw Error('Unsupported GLB accessor');
  const bytes=view(a.bufferView),step=array.BYTES_PER_ELEMENT,at=a.byteOffset??0;
  const stride=model.bufferViews[a.bufferView].byteStride??dim*step;
  if (stride<dim*step || stride%step || at<0 || at+(a.count-1)*stride+dim*step>bytes.length)
    throw Error('Invalid GLB stride');
  const source=new array(bytes.buffer,bytes.byteOffset+at,Math.floor((bytes.length-at)/step));
  if (stride===dim*step && !a.normalized) return source.subarray(0,a.count*dim);
  const values=new Float32Array(a.count*dim);
  const scale=a.normalized ? 2**(step*8-(array===Int8Array || array===Int16Array?1:0))-1 : 1;
  for (let i=0;i<a.count;i++) for (let k=0;k<dim;k++) values[i*dim+k]=source[i*stride/step+k]/scale;
  return values;
}

function product(a,b) {
  const m=[];
  for (let j=0;j<16;j+=4) for (let i=0;i<4;i++)
    m.push(a[i]*b[j]+a[i+4]*b[j+1]+a[i+8]*b[j+2]+a[i+12]*b[j+3]);
  return m;
}

function matrix(node) {
  if (node.matrix) return node.matrix;
  const [x,y,z,w]=node.rotation??[0,0,0,1], [a,b,c]=node.scale??[1,1,1];
  return [
    a*(1-2*(y*y+z*z)),a*2*(x*y+z*w),a*2*(x*z-y*w),0,
    b*2*(x*y-z*w),b*(1-2*(x*x+z*z)),b*2*(y*z+x*w),0,
    c*2*(x*z+y*w),c*2*(y*z-x*w),c*(1-2*(x*x+y*y)),0,
    ...node.translation??[0,0,0],1
  ];
}

// Bowring's ECEF-to-geodetic conversion. Retain double precision until
// each building has its own (lon, lat, base elevation) origin.
function locate(out,i,p,m) {
  const a=p[i],b=p[i+1],c=p[i+2];
  const x=m[0]*a+m[4]*b+m[8]*c+m[12];
  const y=m[1]*a+m[5]*b+m[9]*c+m[13];
  const z=m[2]*a+m[6]*b+m[10]*c+m[14];
  const r=Math.hypot(x,y),theta=Math.atan2(z,r*.9966471893352525);
  const lat=Math.atan2(z+42841.3115133*Math.sin(theta)**3,r-42697.6727072*Math.cos(theta)**3);
  const h=r/Math.cos(lat)-6378137/Math.sqrt(1-.00669437999014*Math.sin(lat)**2);
  if (!(Math.abs(h)<15000)) throw Error('Invalid PLATEAU position');
  out[i]=Math.atan2(y,x)*180/Math.PI;
  out[i+1]=lat*180/Math.PI;
  out[i+2]=h;
}

// A fixed sky light from the northwest in the local tangent frame.
function illumination(lon,lat,m) {
  const x=lon*Math.PI/180,y=lat*Math.PI/180;
  const t=.78*Math.cos(y)-.36*Math.sin(y);
  const a=t*Math.cos(x)+.51*Math.sin(x),b=t*Math.sin(x)-.51*Math.cos(x),c=.78*Math.sin(y)+.36*Math.cos(y);
  return [0,4,8].map(i=>(m[i]*a+m[i+1]*b+m[i+2]*c)/(Math.hypot(m[i],m[i+1],m[i+2])||1));
}

function split(groups,arrays,m,nodeId,image) {
  const {POSITION:p,NORMAL:n,TEXCOORD_0:uv,indices}=arrays;
  const ids=arrays._BATCHID??arrays._FEATURE_ID_0??arrays.BATCHID;
  const count=p.length/3,total=indices?.length??count;
  if (!count || count>maxPoints || total>maxPoints*6 || total%3 ||
      (ids && ids.length!==count) || (uv && uv.length!==2*count)) throw Error('Invalid PLATEAU mesh');
  const coords=new Float64Array(p.length),remap=new Uint32Array(count);
  for (let j=0;j<p.length;j+=3) locate(coords,j,p,m);
  const [a,b,c]=illumination(coords[0],coords[1],m);
  const parts=new Map();
  for (let j=0;j<total;j++) {
    const index=indices ? indices[j] : j;
    if (!(index>=0 && index<count)) throw Error('Invalid vertex index');
    const id=ids ? ids[index] : 'node'+nodeId;
    let part=parts.get(id);
    if (!part) {
      let group=groups.get(id);
      if (!group) {
        if (groups.size>=10000) throw Error('PLATEAU tile too dense');
        group={bounds:[Infinity,Infinity,-Infinity,-Infinity],base:Infinity,parts:[]};
        groups.set(id,group);
      }
      part={group,vertices:[],indices:[],image:uv ? image : undefined};
      parts.set(id,part);
      group.parts.push(part);
    }
    if (!remap[index]) {
      const i=index*3,lon=coords[i],lat=coords[i+1],h=coords[i+2];
      const bounds=part.group.bounds;
      bounds[0]=Math.min(bounds[0],lon); bounds[1]=Math.min(bounds[1],lat);
      bounds[2]=Math.max(bounds[2],lon); bounds[3]=Math.max(bounds[3],lat);
      part.group.base=Math.min(part.group.base,h);
      const light=n?.length===p.length ? Math.max(0,a*n[i]+b*n[i+1]+c*n[i+2]) : .48;
      const shade=.56+.35*light;
      part.vertices.push(lon,lat,h,shade,shade*.992,shade*.97,uv?.[index*2]??0,uv?.[index*2+1]??0);
      remap[index]=part.vertices.length/8;
    }
    part.indices.push(remap[index]-1);
  }
  for (const part of parts.values()) if (part.indices.length%3) throw Error('Mixed building IDs');
}

async function pictures(model,view,groups) {
  const result=new Map();
  if (typeof createImageBitmap!=='function') return result;
  const requested=new Set();
  for (const g of groups.values()) for (const p of g.parts) if (Number.isInteger(p.image)) requested.add(p.image);
  const budget=4194304/Math.max(1,requested.size);
  for (const id of requested) {
    const info=model.images?.[id];
    if (!info || !['image/webp','image/jpeg','image/png'].includes(info.mimeType)) continue;
    let bitmap;
    try {
      const blob=new Blob([view(info.bufferView)],{type:info.mimeType});
      bitmap=await createImageBitmap(blob);
      const scale=Math.min(1,Math.sqrt(budget/(bitmap.width*bitmap.height)),2048/Math.max(bitmap.width,bitmap.height));
      if (scale<1) {
        const small=await createImageBitmap(bitmap,{resizeWidth:Math.max(1,Math.floor(bitmap.width*scale)),
          resizeHeight:Math.max(1,Math.floor(bitmap.height*scale)),resizeQuality:'high'});
        bitmap.close();
        bitmap=small;
      }
      result.set(id,bitmap);
    } catch { bitmap?.close(); } // Retain shaded geometry when photos are unavailable.
  }
  return result;
}

export async function decodePlateau(buffer,draco,transform,textures) {
  const {model,batch,view,rtc}=unpack(buffer);
  // glTF Y-up to tile Z-up, then the Earth-fixed RTC centre and tile transform.
  const root=product(transform??identity,[1,0,0,0,0,0,1,0,0,-1,0,0,...rtc,1]);
  const groups=new Map(),visited=new Set();
  let points=0;
  async function visit(id,parent) {
    if (visited.has(id) || visited.size>=4096) throw Error('Invalid GLB scene');
    visited.add(id);
    const node=model.nodes[id],m=product(parent,matrix(node));
    for (const p of model.meshes?.[node.mesh]?.primitives??[]) {
      if ((p.mode??4)!==4) continue;
      points+=model.accessors[p.attributes.POSITION].count;
      if (points>maxPoints) throw Error('PLATEAU tile too dense');
      const d=p.extensions?.KHR_draco_mesh_compression;
      const arrays=d ? await draco(view(d.bufferView),d.attributes) : {};
      for (const name of ['POSITION','NORMAL','_BATCHID','_FEATURE_ID_0','BATCHID','TEXCOORD_0']) {
        if (!arrays[name] && p.attributes[name]!=null) arrays[name]=read(model,view,p.attributes[name]);
      }
      if (!arrays.indices && p.indices!=null) arrays.indices=read(model,view,p.indices);
      const mat=model.materials?.[p.material]?.pbrMetallicRoughness;
      const ref=model.textures?.[mat?.baseColorTexture?.index];
      const image=ref?.extensions?.EXT_texture_webp?.source??ref?.source;
      split(groups,arrays,m,id,image);
    }
    for (const child of node.children??[]) await visit(child,m);
  }
  for (const id of model.scenes[model.scene??0].nodes) await visit(id,root);
  const photos=textures ? await pictures(model,view,groups) : new Map();
  const buildings=[];
  for (const [key,{bounds,base,parts}] of groups) {
    const id=batch.gml_id?.[key]??batch.gmlID?.[key]??batch['gml:id']?.[key]??'';
    const center=[(bounds[0]+bounds[2])*.5,(bounds[1]+bounds[3])*.5];
    const building={id:String(id),center,bounds,parts:[]};
    for (const p of parts) {
      const texture=photos.get(p.image)??null,v=p.vertices;
      for (let i=0;i<v.length;i+=8) {
        v[i]-=center[0]; v[i+1]-=center[1]; v[i+2]-=base;
        if (texture) v[i+3]=v[i+4]=v[i+5]=.88+.16*v[i+3];
      }
      building.parts.push({vertices:new Float32Array(v),indices:new Uint32Array(p.indices),texture});
    }
    buildings.push(building);
  }
  return {buildings};
}
