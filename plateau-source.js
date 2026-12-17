// PLATEAU's combined tilesets point to a separate tree for each city or ward.
// The tree's intermediate REPLACE nodes are simplified representations, not
// necessarily the advertised LOD. Use its leaves for the buildings in view.
const catalog='https://api.plateauview.mlit.go.jp/datacatalog/3dtiles/all-bldg-lod';
const assets='https://assets.cms.plateau.reearth.io/assets/';
const rad=Math.PI/180,MiB=1024*1024;

function product(a,b) {
  if (!b) return a;
  if (!Array.isArray(b) || b.length!==16 || !b.every(Number.isFinite)) throw new Error('建物の座標変換が不正です');
  if (!a) return b;
  return b.map((_,i)=>{
    const r=i%4,c=i-r;
    return a[r]*b[c]+a[r+4]*b[c+1]+a[r+8]*b[c+2]+a[r+12]*b[c+3];
  });
}

function readTree(tree,url,index) {
  const items=[];
  function visit(node,parent,level,refine) {
    if (!node || level>24) return;
    const matrix=product(parent,node.transform),mode=node.refine || refine;
    const children=node.children || [];
    if (!children.length || index || mode==='ADD') {
      const uri=node.content?.uri || node.content?.url,box=node.boundingVolume?.region;
      if (uri && box?.length===6 && box.every(Number.isFinite)) {
        const href=new URL(uri,url).href;
        if (href.startsWith(assets) && (index ? href.endsWith('/tileset.json') : /\.(b3dm|glb)$/i.test(href))) {
          items.push({url:href,box:box.slice(0,4),matrix});
        }
      }
    }
    for (const child of children) visit(child,matrix,level+1,mode);
  }
  visit(tree.root,null,0,'REPLACE');
  return items;
}

// Prioritize where the line of sight reaches the ground. Include the near
// field and cap the look-ahead for horizontal views and fast flights.
function selection({lon,lat,yaw,pitch,agl,flying}) {
  const x=lon*rad,y=lat*rad,kx=Math.cos(y)*6378137,ky=6378137;
  const ahead=Math.min(2000,(agl+(flying?55:0))/Math.tan(Math.max(.29,pitch)));
  const fx=-Math.sin(yaw)*ahead,fy=Math.cos(yaw)*ahead;
  const reach=Math.min(4500,Math.max(760,agl*4+400));
  return (items,lod)=>{
    const nearby=[];
    for (const item of items) {
      const [w,s,e,n]=item.box,left=(w-x)*kx,right=(e-x)*kx,bottom=(s-y)*ky,top=(n-y)*ky;
      const near=Math.hypot(Math.max(0,left,-right),Math.max(0,bottom,-top));
      if (near>(lod===3 ? 460 : reach)) continue;
      const gaze=Math.hypot(Math.max(0,left-fx,fx-right),Math.max(0,bottom-fy,fy-top));
      const offset=Math.hypot((left+right)/2-fx,(bottom+top)/2-fy);
      nearby.push({...item,lod,score:gaze+.18*near+.24*offset});
    }
    return nearby.sort((a,b)=>a.score-b.score);
  };
}

async function fetchData(url,signal,limit) {
  const response=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),
    credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',priority:'low'});
  if (!response.ok || Number(response.headers.get('content-length'))>limit) throw new Error('建物を取得できません');
  const data=await response.arrayBuffer();
  if (data.byteLength>limit) throw new Error('建物データの上限');
  return data;
}

function resources({buildings}) {
  const images=new Set();
  let size=0;
  for (const b of buildings) for (const part of b.parts) {
    size+=part.vertices.byteLength+part.indices.byteLength;
    if (part.texture) images.add(part.texture);
  }
  for (const image of images) size+=image.width*image.height*4;
  return {size,release(){for (const image of images) image.close();}};
}

export function createPlateauSource(decode,refresh) {
  const trees=new Map(),cache=new Map(),failed=new Map(),pending=new Map();
  let pose,level,light,photos,plan=[],requests=[],display=[],timer;
  function clear() {
    clearTimeout(timer);
    for (const {controller} of pending.values()) controller.abort();
    for (const entry of cache.values()) entry.release();
    pending.clear(); cache.clear(); trees.clear(); failed.clear();
    pose=null; plan=[]; requests=[]; display=[];
  }
  function publish() {
    // Evict inactive tiles first. Cap the visible queue too so that a large
    // texture atlas cannot cause repeated downloads at a fixed viewpoint.
    const limit=(light ? 12 : photos ? 108 : 42)*MiB;
    let size=0;
    const keep=new Set();
    for (let i=0;i<plan.length;i++) {
      const {url}=plan[i],entry=cache.get(url);
      if (!entry) continue;
      if (size+entry.size>limit) {plan.length=i; break;}
      size+=entry.size;
      keep.add(url);
    }
    let spare=light ? 1 : 3;
    for (const [url,entry] of [...cache].reverse()) {
      if (keep.has(url)) continue;
      if (spare>0 && size+entry.size<=limit) {spare--; size+=entry.size; continue;}
      entry.release(); cache.delete(url);
    }
    const next=[...keep].map(key=>cache.get(key)).sort((a,b)=>b.lod-a.lod);
    if (display.length!==next.length || next.some((item,i)=>display[i]!==item)) {
      display=next; refresh();
    }
  }
  function select() {
    const nearby=selection(pose),wanted=new Set(),models=[];
    requests=[];
    function metadata(url,index=false) {
      wanted.add(url);
      if (!trees.has(url) && !failed.has(url)) requests.push({url,index});
      return trees.get(url);
    }
    for (let lod=level;lod>=1;lod--) {
      // The texture-free catalog covers fewer municipalities. Match variants
      // on the catalog's municipal bounds, not on the first five characters
      // of a path (several wards can share the same city code).
      const url=variant=>catalog+lod+variant+'-latest/tileset.json';
      const preferred=metadata(url(photos ? '' : '-notexture'),true);
      const cities=new Map();
      for (const entry of preferred || []) if (!failed.has(entry.url)) cities.set(entry.box.join(),entry);
      if (!photos || !cities.size) {
        const alternate=metadata(url(photos ? '-notexture' : ''),true);
        if (!preferred && !failed.has(url(photos ? '' : '-notexture'))) continue;
        for (const entry of alternate || []) {
          const key=entry.box.join();
          if (!cities.has(key) && !failed.has(entry.url)) cities.set(key,entry);
        }
      }
      const local=[];
      for (const city of nearby(cities.values(),lod).slice(0,light ? 2 : 3)) {
        const leaves=metadata(city.url);
        if (leaves) for (const tile of nearby(leaves,lod)) {
          if (!failed.has(tile.url)) local.push({...tile,matrix:product(city.matrix,tile.matrix)});
        }
      }
      // Include a coarser tile early. Detailed surveys can cover just a
      // handful of landmarks even within a well-mapped municipality.
      const count=light ? 3 : lod===1 ? (level===1 ? 8 : 4) : lod===3 ? 4 : photos ? 7 : 14;
      const best=local.sort((a,b)=>a.score-b.score).slice(0,count);
      best.forEach((tile,i)=>models.push({...tile,rank:level-lod+i*(lod===1 ? 5 : 2)}));
    }
    plan=models.sort((a,b)=>a.rank-b.rank);
    for (const [url,{controller,model}] of pending) {
      if (model ? !plan.some(item=>item.url===url) : !wanted.has(url)) controller.abort();
    }
    for (const url of trees.keys()) {
      if (trees.size<=16) break;
      if (!wanted.has(url)) trees.delete(url);
    }
    publish();
  }
  async function load(item,model,signal) {
    const {url,lod,matrix}=item;
    const bytes=await fetchData(url,signal,(model ? 10 : 5)*MiB);
    signal.throwIfAborted();
    if (!model) {
      const rows=readTree(JSON.parse(new TextDecoder().decode(bytes)),url,item.index);
      if (!rows.length) throw new Error('建物データなし');
      trees.set(url,rows);
      select();
      return;
    }
    const data=await decode(bytes,matrix,photos);
    const memory=resources(data);
    if (signal.aborted) {memory.release(); return;}
    if (!data.buildings.length || memory.size>(light ? 10 : 32)*MiB) {
      memory.release(); throw new Error('建物を表示できません');
    }
    cache.set(url,{buildings:data.buildings,lod,...memory});
    publish();
  }
  function pump() {
    if (!pose) return;
    for (const model of [false,true]) {
      const limit=model && (light || pose.flying) ? 1 : 2;
      if ([...pending.values()].filter(job=>job.model===model).length>=limit) continue;
      const item=(model ? plan : requests).find(({url})=>!pending.has(url) && !cache.has(url) && !failed.has(url));
      if (!item) continue;
      const {url}=item,controller=new AbortController();
      pending.set(url,{controller,model});
      load(item,model,controller.signal).catch(()=>{
        if (controller.signal.aborted) return;
        if (failed.size>=80) failed.delete(failed.keys().next().value);
        failed.set(url,performance.now()+60000);
        if (!model) select();
      }).finally(()=>{
        if (pending.get(url)?.controller!==controller) return;
        pending.delete(url);
        clearTimeout(timer);
        timer=setTimeout(pump,30);
      });
    }
    if (pending.size===1) timer=setTimeout(pump,60);
  }
  function update({lon,lat,yaw=0,pitch=0,agl,quality='normal',flying=false}) {
    if (!(agl>=0 && agl<=5000 && lon>=120 && lon<=155 && lat>=20 && lat<=46)) {
      if (pose) {clear(); refresh();}
      return;
    }
    const lod=quality==='light' || agl>=1000 ? 1 : agl>=100 ? 2 : 3;
    if (pose && pose.quality!==quality) clear();
    if (pose && lod===level && pose.flying===flying &&
        Math.abs(pose.yaw-yaw)<.12 && Math.abs(pose.pitch-pitch)<.09 &&
        Math.abs(pose.agl-agl)<Math.max(15,.16*agl) &&
        Math.hypot(lon-pose.lon,lat-pose.lat)*110000<Math.min(200,35+agl*.10)) return;
    pose={lon,lat,yaw,pitch,agl,quality,flying};
    light=quality==='light'; photos=quality==='ultra'; level=lod;
    for (const [url,until] of failed) if (until<performance.now()) failed.delete(url);
    select();
    clearTimeout(timer);
    timer=setTimeout(pump,30);
  }
  return {update,clear,tiles:()=>display};
}
