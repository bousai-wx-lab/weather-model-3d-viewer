// Minimal worker-only bindings for the pinned draco3dgltf 1.5.9 binary.
// No module loader, dynamic scripts or network requests from the codec.
export async function createDraco(binary) {
  let memory;
  const fail=()=>{throw new Error('Draco mesh');};
  const grow=size=>{
    if (size<=0 || size>128*1024*1024) return 0;
    try {
      memory.grow(Math.ceil((size-memory.buffer.byteLength)/65536));
      return 1;
    } catch { return 0; }
  };
  const {instance}=await WebAssembly.instantiate(binary,{a:{a:fail,b:grow,c:fail}});
  const {d:heap,e:init,i:malloc,g:free,La:createDecoder,lb:destroyDecoder,R:createMesh,V:destroyMesh,
    Na:readMesh,Z:ok,S:faceCount,U:pointCount,Ya:readTriangles,Sa:attributeById,x:components,
    gb:readAttribute,Ib:floatType}=instance.exports;
  memory=heap;
  init();
  function extract(length,type,read) {
    const bytes=length*4, ptr=malloc(bytes);
    if (!ptr) fail();
    try {
      if (!read(bytes,ptr)) fail();
      return new type(memory.buffer,ptr,length).slice();
    } finally {free(ptr);}
  }
  return function decode(bytes,attributes) {
    if (!bytes.length || bytes.length>16*1024*1024) fail();
    const decoder=createDecoder(),mesh=createMesh(),input=malloc(bytes.length);
    try {
      if (!decoder || !mesh || !input) fail();
      new Uint8Array(memory.buffer,input,bytes.length).set(bytes);
      const status=readMesh(decoder,input,bytes.length,mesh);
      if (!status || !ok(status)) fail();
      const faces=faceCount(mesh),points=pointCount(mesh);
      if (faces<=0 || faces>800000 || points<=0 || points>1000000) fail();
      const indices=extract(faces*3,Uint32Array,(size,ptr)=>readTriangles(decoder,mesh,size,ptr));
      const result={indices};
      for (const [key,id] of Object.entries(attributes)) {
        if (!/^(POSITION|NORMAL|TEXCOORD_0|_?BATCHID|_FEATURE_ID_0)$/.test(key)) continue;
        if (!Number.isSafeInteger(id) || id<0 || id>65535) fail();
        const attr=attributeById(decoder,mesh,id);
        if (!attr) fail();
        const n=components(attr);
        if (n<1 || n>4) fail();
        result[key]=extract(points*n,Float32Array,(size,ptr)=>readAttribute(decoder,mesh,attr,floatType(),size,ptr));
      }
      return result;
    } finally {
      // DecodeArrayToMesh returns a borrowed status owned by the decoder.
      if (mesh) destroyMesh(mesh);
      if (decoder) destroyDecoder(decoder);
      if (input) free(input);
    }
  };
}
