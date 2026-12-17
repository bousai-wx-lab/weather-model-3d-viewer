import { createUrbanSource } from './urban.js?v=msm-plateau-1';
import { createPlateauSource } from './plateau-source.js?v=msm-plateau-1';
import { cityModels,createPlateauDecoder } from './plateau-scene.js?v=msm-plateau-1';
import { KM_LAT } from './volume-data.js?v=lean-ft3-1';
import { wrapLongitude } from './global-coordinates.js?v=msm-city-1';

const empty=new Float32Array();
const colours={rail:[.22,.23,.26],water:[.19,.57,.72],road:[.81,.76,.64]};
const stride=11;
function writer(limit) {
  const data=new Float32Array(stride*limit);
  let i=0;
  function vertex(x,y,z,c,h,u,v,face,gain=1) {
    data[i++]=x; data[i++]=y; data[i++]=z;
    data[i++]=c[0]*gain; data[i++]=c[1]*gain; data[i++]=c[2]*gain;
    data[i++]=h; data[i++]=u; data[i++]=v; data[i++]=0; data[i++]=face;
  }
  return {vertex,room:n=>i+n*stride<=data.length,finish:()=>data.subarray(0,i)};
}

// Geometry is relative to the same local origin as the nearest ground mesh.
// Layout changes with the view; the actual wind and terrain samplers never do.
export function streets(features,grid,view,heightAt,light,detailed) {
  const columns=light ? 24000 : detailed ? 145000 : 84000;
  const lines=light ? 9000 : detailed ? 54000 : 30000;
  const x=lon=>wrapLongitude(lon-grid.lon)*grid.kx,y=lat=>(lat-grid.lat)*KM_LAT;
  const cx=x(view.lon),cy=y(view.lat),fx=-Math.sin(view.yaw)*Math.cos(view.pitch),fy=Math.cos(view.yaw)*Math.cos(view.pitch);
  const focus=Math.min(.8,view.radius*.46);
  const reach=Math.min(4,Math.max(.9,view.radius*2.6));
  function priority(point) {
    const dx=x(point[0])-cx,dy=y(point[1])-cy;
    return Math.hypot(dx,dy)-.58*(dx*fx+dy*fy);
  }
  const blocks=writer(features.buildings.length ? columns : 0);
  const routes=writer(features.ways.length ? lines : 0);
  const candidates=[];
  for (const b of features.buildings) {
    const distance=priority(b.center);
    if (distance>reach) continue;
    const weight=Math.min(5,1+b.height/42);
    candidates.push({b,score:Math.max(0,distance-focus*.1)/weight});
  }
  candidates.sort((a,b)=>a.score-b.score);
  let buildingCount=0;
  const sun=view.sun?.[2]>.01 ? view.sun : [-.53,.42,.74];
  const wall=blocks.vertex;
  for (const {b} of candidates) {
    const n=b.rings.reduce((v,r)=>v+r.length,0);
    if (!blocks.room(n*6+b.roof.length*3)) break;
    const origin=heightAt(b.center);
    if (!Number.isFinite(origin)) continue;
    // Flat roofs, foundations below grade, courtyards retained. Use
    // the actual triangle height under each corner to avoid floating walls.
    let level=origin;
    const rings=b.rings.map(ring=>ring.map(point=>{
      const h=heightAt(point);
      if (Number.isFinite(h)) level=Math.max(level,h);
      return [x(point[0]),y(point[1]),Number.isFinite(h)?h:origin];
    }));
    const tone=b.height>45 ? [.63,.72,.77] : [.81,.78,.72];
    const roof=b.height>45 ? [.77,.81,.83] : [.74,.70,.64];
    const gain=.82+.15*Math.min(1,sun[2])+.06*Math.sin(b.height*1.5);
    for (const tri of b.roof) for (const p of tri) {
      wall(x(p[0]),y(p[1]),level,roof,b.height,0,0,0,gain);
    }
    for (const ring of rings) {
      let a=ring.at(-1);
      for (const p of ring) {
        const dx=p[0]-a[0],dy=p[1]-a[1],length=Math.hypot(dx,dy);
        if (length<.00001) {a=p;continue;}
        const light=.66+.34*Math.max(0,(dx*sun[1]-dy*sun[0])/length);
        const w=1000*length,h=b.height,z=b.minHeight || -1;
        const za=b.minHeight ? level : a[2],zp=b.minHeight ? level : p[2];
        const face=h>=7 ? 1 : 0;
        wall(a[0],a[1],za,tone,z,0,z,face,light*.79);
        wall(p[0],p[1],zp,tone,z,w,z,face,light*.79);
        wall(p[0],p[1],level,tone,h,w,h,face,light);
        wall(a[0],a[1],za,tone,z,0,z,face,light*.79);
        wall(p[0],p[1],level,tone,h,w,h,face,light);
        wall(a[0],a[1],level,tone,h,0,h,face,light);
        a=p;
      }
    }
    buildingCount++;
  }
  // Drape narrow ribbons over the terrain, subdividing long source
  // segments so a straight road cannot bridge an entire valley.
  const wayList=[];
  for (const way of features.ways) {
    const ps=way.points;
    const d=Math.min(priority(ps[0]),priority(ps[ps.length>>1]),priority(ps.at(-1)));
    if (d<reach*2) wayList.push({way,score:d/(way.width+(way.kind==='road' ? 0 : 6))});
  }
  wayList.sort((a,b)=>a.score-b.score);
  const line=routes.vertex;
  const step=Math.min(.12,Math.max(.02,view.radius*.035));
  let wayCount=0;
  route: for (const {way} of wayList) {
    const {points,kind,width}=way;
    const color=colours[kind],face=kind==='rail' ? 1 : 0;
    let distance=0;
    for (let i=1;i<points.length;i++) {
      const a=points[i-1],b=points[i];
      const ax=x(a[0]),ay=y(a[1]),dx=x(b[0])-ax,dy=y(b[1])-ay;
      const length=Math.hypot(dx,dy);
      if (!(length>.00001 && length<40)) continue;
      const ox=-dy*width/(2000*length),oy=dx*width/(2000*length);
      const pieces=Math.ceil(length/step);
      for (let k=0;k<pieces;k++) {
        if (!routes.room(6)) break route;
        const x0=ax+dx*k/pieces,y0=ay+dy*k/pieces,x1=ax+dx*(k+1)/pieces,y1=ay+dy*(k+1)/pieces;
        if (Math.abs(x0-cx)>reach*2 || Math.abs(y0-cy)>reach*2) continue;
        const height=(x,y)=>heightAt([wrapLongitude(grid.lon+x/grid.kx),grid.lat+y/KM_LAT]);
        const l=height(x0+ox,y0+oy),r=height(x0-ox,y0-oy),u=height(x1+ox,y1+oy),v=height(x1-ox,y1-oy);
        if (!Number.isFinite(l+r+u+v)) continue;
        const end=distance+length*1000/pieces;
        line(x0+ox,y0+oy,l,color,.35,1,distance,face);
        line(x0-ox,y0-oy,r,color,.35,-1,distance,face);
        line(x1+ox,y1+oy,u,color,.35,1,end,face);
        line(x1+ox,y1+oy,u,color,.35,1,end,face);
        line(x0-ox,y0-oy,r,color,.35,-1,distance,face);
        line(x1-ox,y1-oy,v,color,.35,-1,end,face);
        distance=end;
      }
    }
    if (distance) wayCount++;
  }
  return {buildings:blocks.finish(),ways:routes.finish(),buildingCount,wayCount};
}

export function createCityScene(dialog,refresh,heightAt) {
  const find=name=>dialog.querySelector('[name="'+name+'"]');
  const jump=find('cityView'),buildings=find('buildings'),ways=find('ways');
  const status=dialog.querySelector('[data-city-status]');
  const enabled=()=>buildings.checked || ways.checked;
  let dirty=true,previous,terrain=false,until=0,timer,active=false;
  const changed=()=>{dirty=true;refresh();};
  const source=createUrbanSource(changed);
  const decoder=createPlateauDecoder(),models=createPlateauSource(decoder.decode,changed);
  const credit=dialog.querySelector('[data-plateau-credit]');
  let streaming=false;
  function stopModels() {
    if (streaming) {models.clear();decoder.clear();streaming=false;}
    credit.hidden=true;
  }
  const update=()=>{dirty=true;until=0;previous=null;refresh();};
  buildings.onchange=ways.onchange=update;
  function notice(s) {if (status.textContent!==s) status.textContent=s;}
  function clear() {
    stopModels();
    clearTimeout(timer);timer=null;source.clear();previous=null;dirty=true;active=false;until=0;
  }
  function draw(view,grid,scene,graphics,light,flying,agl,quality) {
    if (jump.hidden!==flying) jump.hidden=flying;
    const show=buildings.checked && agl<=5000;
    if (!enabled() || graphics.software || Math.abs(view.lat)>85.0511 ||
        (!show && (!ways.checked || view.radius>(light ? 9 : 18)))) {
      if (active) {
        clear();
        if (!graphics.software) {
          graphics.setPlateau([]);
          for (const name of ['ways','buildings']) graphics.upload(name,empty,'TRIANGLES');
        }
      }
      notice(!enabled() ? '' : graphics.software ? '街並みの表示にはWebGLが必要です。' : '地表に近づくと表示されます。');
      return;
    }
    active=true;
    const now=performance.now();
    const next=previous?.grid!==grid || previous?.light!==light || previous?.scenery!==scene ||
      previous?.quality!==quality || previous?.show!==show;
    if (show) {
      streaming=true;
      models.update({lon:view.lon,lat:view.lat,yaw:view.yaw,pitch:view.pitch,agl,quality,flying});
    } else if (streaming) stopModels();
    // A flight changes altitude slightly on almost every frame. Recompute
    // the mesh only when coverage, the zoom range or the pose requires it.
    const moved=next || Math.abs(view.yaw-previous.yaw)>.28 || Math.abs(view.pitch-previous.pitch)>.32 ||
      Math.abs(wrapLongitude(view.lon-previous.lon))*grid.kx+Math.abs(view.lat-previous.lat)*KM_LAT>.14 ||
      Math.abs(Math.log(view.radius/previous.radius))>.12;
    if (moved || dirty || view.radius!==previous.radius) source.update({...view,light,buildings:show,ways:ways.checked});
    if (terrain && !scene.bands.slice(0,3).some(b=>b.remaining || b.pendingTerrain)) {
      dirty=true;terrain=false;
    }
    if (!dirty && !moved) return;
    if (!next && now<until) {
      if (!timer) timer=setTimeout(()=>{timer=null;refresh();},until-now+1);
      return;
    }
    const data=source.features(),city=cityModels(models.tiles(),grid,view,heightAt,quality);
    const fallback=city.lod ? data.buildings.filter(city.fallback) : data.buildings;
    const mesh=streets({buildings:show ? fallback : [],ways:data.ways},grid,view,heightAt,light,scene.detailed);
    graphics.setPlateau(city.parts);
    credit.hidden=!city.lod;
    graphics.upload('buildings',mesh.buildings,'TRIANGLES');
    graphics.upload('ways',mesh.ways,'TRIANGLES');
    previous={grid,light,quality,show,scenery:scene,lon:view.lon,lat:view.lat,yaw:view.yaw,pitch:view.pitch,radius:view.radius};
    dirty=false;until=now+(light ? 300 : 175);
    const notes=[];
    if (city.lod) notes.push('PLATEAU（最大LOD'+city.lod+(city.photos ? '・写真あり' : '')+'）');
    if (mesh.buildingCount) notes.push(city.lod ? '周辺は推定高を含む建物で補完。' : '建物の高さは推定を含みます。');
    if (buildings.checked && !show) notes.push('建物は地上5 km以下で表示します。');
    if (mesh.wayCount) notes.push('道路は薄茶、鉄道は破線、河川は青で表示。');
    notice(notes.join(' ') || '近くの地図データがある場所で表示します。');
  }
  return {draw,clear,jump,enabled,invalidateTerrain:()=>{terrain=true;}};
}
