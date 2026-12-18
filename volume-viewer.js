import { coordinateLabel, surfaceCourse, surfaceOffset, wrapLongitude } from './global-coordinates.js?v=msm-city-1';
import { bindPlaceSearch } from './place-search.js?v=map-labels-1';
import { acceleration, fromSlider, globeTurn, heightText, levelStep, lookLimit, maximumHeight,
  reliefAt, spaceBlend, toSlider, travelLimit } from './globe-navigation.js?v=msm-city-1';
import { createCityScene } from './urban-scene.js?v=msm-buildings-2';
import { flightRenderer } from './volume-flight-render.js?v=flight-mobile-1';
import { flightModels } from './volume-flight-models.js?v=flight-model-visibility-1';
import { oceanGrid } from './volume-cloud-patterns.js?v=reuse-1';
import { cloudOverview, coverKeys, estimateClouds, jetCirrusLabel } from './volume-clouds.js?v=cloud-flight-1';
import { canvasGraphics } from './volume-canvas.js?v=cloud-flight-1';
import { createPlaceLabels, createLocatorLabels } from './volume-labels.js?v=locator-names-1';
import { viewerLanguageChange, viewerLocale, viewerMessage } from './viewer-language.js?v=locator-names-1';
import { groundLineOpacity,createGroundLineOverlay,createGroundImagery,groundMap,loadElevation,pressureOverlay,createSeaMask } from './volume-ground.js?v=msm-city-1';
import { camera } from './volume-ground-cpu.js?v=reuse-1';
import { createVolumeCoast } from './volume-coast.js?v=reuse-1';
import { elementScale, gridSample } from './layers.js?v=gsm-native-times';
import { atHeight, cameraPosition, clamp, columnAt, groundIntersection, earthRadius, KM_LAT, kmLongitude, sunDirection, volumeGrid } from './volume-data.js?v=lean-ft3-1';
import { amedasGeometry, baseImage, flightPrecipitation, terrainMesh, volumeGraphics, weatherGeometry, windGeometry } from './volume-render.js?v=cloud-flight-1';
import { createWindColors, horizontalThreshold, tipDefaults, windStride } from './volume-wind-colors.js?v=lean-ft3-1';

const phases = elementScale('precipitation_phase');
const definitions = {
  wind: ['風', [], [], .95],
  rain: ['降水', phases.colors, phases.labels, .92],
  clouds: ['雲', [], [], .88],
  wet: ['湿数', ['#c6dde8'], ['湿潤域'], .36],
};
const modes = { wind: 'LINES', rain: 'POINTS', wet: 'TRIANGLES', clouds: 'TRIANGLES' };
const initialView = { yaw: 0, pitch: .18, radius: 6, mode: 'eye', lens: 1.65 };
const tokyoBayView = { lon: 139.86, lat: 35.56, yaw: .84, pitch: .19, height: 500 };
const deg = 180 / Math.PI;
const format = n => Math.round(n).toLocaleString('ja-JP');
const windLayerName = layer => layer === '10m' ? '地上10 m' : layer+' hPa';

function readoutHeight(metres, metresOnly = false) {
  if (!Number.isFinite(metres)) return '—';
  const locale = viewerLocale();
  if (locale === 'ja') return metresOnly ? format(metres)+'m' : heightText(metres);
  if (metresOnly) return Math.round(metres).toLocaleString(locale)+' m';
  const km = Math.abs(metres)>=1000;
  return (km ? metres/1000 : metres).toLocaleString(locale, {
    maximumFractionDigits: km && Math.abs(metres)<100000 ? 3 : km ? 1 : 0,
  })+(km ? ' km' : ' m');
}

// The ground canvases are linear in longitude and latitude. Carry their
// overlap into the next frame before the tile loader paints original pixels.
// Never carry a screen capture, weather overlay or an old pressure field.
function carryFlightMap(ctx,map,previous,photo) {
  const patches=[];
  for (const source of previous) {
    const {image,map:old}=source;
    const [x,y]=map.pixel(old.coordinates([0,0]));
    const [right,bottom]=map.pixel(old.coordinates([image.width,image.height]));
    if (right<=0 || bottom<=0 || x>=map.width || y>=map.height) continue;
    if (right-x<map.width/5 || right-x>map.width*12) continue;
    patches.push([image,x,y,right-x,bottom-y]);
    if (!photo && x<=0 && y<=0 && right>=map.width && bottom>=map.height) break;
  }
  // A wider layer may supply missing parts of an otherwise full rectangle.
  for (let i=patches.length-1;i>=0;i--) ctx.drawImage(...patches[i]);
}

// Map coordinates are fractions of the full, north-up overview. Rendering,
// the camera pin and the inverse transform for a warp share this viewport.
function bindLocator(locator,reset,options) {
  const {wrap=false,paint,select,coordinates}=options;
  const labels=createLocatorLabels(locator,options);
  let pressedPlace;
  const canvas=locator.querySelector('canvas'),pin=locator.querySelector('i');
  const pointers=new Map();
  let left=0,top=0,zoom=1,gesture,dragged=false,frame=0;
  let east,north,bearing,pose;
  const local=(x,y)=>[left+x/zoom,top+y/zoom];

  function positionPin(redrawing=false) {
    if (east===undefined) return;
    let x=east-left;
    if (wrap && x<0) x++;
    const u=x*zoom,v=(north-top)*zoom;
    labels.movePin(u,v,redrawing);
    const visible=u>=0 && u<=1 && v>=0 && v<=1;
    if (pin.hidden===visible) pin.hidden=!visible;
    if (!visible) return;
    const next='translate('+(100*u).toFixed(3)+'%,'+(100*v).toFixed(3)+'%) rotate('+bearing.toFixed(4)+'rad)';
    if (pose!==next) pin.style.transform=pose=next;
  }
  function draw() {
    frame=0;
    paint(left,top,zoom);
    positionPin(true);
    labels.update(left,top,zoom);
  }
  function change(scale,x,y) {
    const next=clamp(scale,1,16),limit=1-1/next;
    const a=wrap && next>1 ? x-Math.floor(x) : clamp(x,0,limit),b=clamp(y,0,limit);
    if (next===zoom && a===left && b===top) return;
    zoom=next; left=a; top=b;
    locator.dataset.zoom=String(zoom);
    reset.hidden=zoom===1 || locator.hidden;
    if (!frame) frame=requestAnimationFrame(draw);
  }
  function around(scale,u,v) {
    const [x,y]=local(u,v),next=clamp(scale,1,16);
    change(next,x-u/next,y-v/next);
  }
  function pointer(e) {
    const box=canvas.getBoundingClientRect();
    return [(e.clientX-box.left)/box.width,(e.clientY-box.top)/box.height];
  }
  locator.addEventListener('wheel',e=>{
    e.preventDefault();
    e.stopPropagation();
    if (pointers.size || !e.deltaY) return;
    const delta=e.deltaY*(e.deltaMode===1 ? 16 : e.deltaMode===2 ? 120 : 1);
    around(zoom*2**clamp(-delta/(e.ctrlKey ? 50 : 220),-1,1),...pointer(e));
  },{passive:false});

  // Re-anchor whenever a finger is added or lifted. A pinch or a drag
  // cannot turn into a warp when the last pointer is released.
  function centre() {
    const [a,b=a]=pointers.values();
    return [(a.clientX+b.clientX)/2,(a.clientY+b.clientY)/2,
      Math.max(8,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY))];
  }
  function anchor() {
    if (!pointers.size) { gesture=null; return; }
    const [x,y,span]=centre(),box=canvas.getBoundingClientRect();
    const [u,v]=local((x-box.left)/box.width,(y-box.top)/box.height);
    gesture={x,y,span,box,u,v,zoom};
  }
  function move(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId,e);
    const [x,y,span]=centre(),g=gesture;
    if (!dragged && Math.hypot(x-g.x,y-g.y)<(e.pointerType==='touch' ? 6 : 3)) return;
    dragged=true;
    const scale=clamp(g.zoom*span/g.span,1,16);
    change(scale,g.u-(x-g.box.left)/g.box.width/scale,g.v-(y-g.box.top)/g.box.height/scale);
  }
  locator.onpointerdown=e=>{
    if (e.button!==0) return;
    dragged=pointers.size>0;
    // Freeze the target on press even if a name tile arrives before release.
    pressedPlace=dragged ? null : labels.hit(e.clientX,e.clientY);
    pointers.set(e.pointerId,e);
    locator.setPointerCapture(e.pointerId);
    anchor();
  };
  locator.onpointermove=move;
  locator.onpointerup=locator.onpointercancel=locator.onlostpointercapture=e=>{
    if (!pointers.has(e.pointerId)) return;
    if (e.type==='pointerup') move(e);
    else dragged=true;
    pointers.delete(e.pointerId);
    anchor();
  };
  locator.onclick=e=>{
    if (locator.hidden || (e.detail && (dragged || pointers.size))) return;
    const [u,v]=e.detail ? pointer(e) : [.5,.5];
    if (u>=0 && u<=1 && v>=0 && v<=1) select(e.detail && pressedPlace ? pressedPlace : coordinates(...local(u,v)));
  };
  locator.onkeydown=e=>{
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key==='+' || e.key==='=') around(zoom*2,.5,.5);
    else if (e.key==='-') around(zoom/2,.5,.5);
    else if (e.key==='0') change(1,0,0);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  reset.onclick=()=>{
    change(1,0,0);
    locator.focus({preventScroll:true});
  };
  // Keep the reset target outside the map so it cannot intercept a tap.
  new ResizeObserver(()=>{
    if (!locator.hidden) reset.style.top=(locator.offsetTop+locator.offsetHeight+6)+'px';
  }).observe(locator);
  locator.dataset.zoom='1';
  draw();
  return (x,y,yaw)=>{
    // While travelling, move the inset by a page when the pin crosses
    // its edge. Do not undo a deliberate pan to a distant location.
    if (zoom>1 && !frame && !pointers.size && !pin.hidden && east!==undefined && (east!==x || north!==y)) {
      const dx=wrap && x<left ? x+1-left : x-left;
      if (dx<0 || dx>1/zoom || y<top || y>top+1/zoom) change(zoom,x-.5/zoom,y-.5/zoom);
    }
    east=x; north=y; bearing=-yaw;
    if (reset.hidden!==(zoom===1)) reset.hidden=zoom===1;
    if (!frame) positionPin();
  };
}

export function createVolumeViewer(dialog, load, loadGroundPhase, municipalityAt, geographicNames, loadStations) {
  const get = id => dialog.querySelector('#volume-' + id);
  const pressureInterval=get('pressure-interval'), pressureColor=get('pressure-color');
  let pressureStep=Number(pressureInterval.defaultValue), pressureLineColor;
  const canvas = get('canvas'), time = get('time'), editor = get('edit');
  const phone=matchMedia('(pointer: coarse) and (max-width: 720px), (pointer: coarse) and (max-height: 520px) and (orientation: landscape)');
  const qualityKey='weather-model-3d-viewer.flight-quality';
  const qualityControl=get('quality');
  let quality,bird=null;
  try { quality=window.localStorage.getItem(qualityKey); } catch { /* Storage may be disabled. */ }
  // Existing installations called today's normal detail level "high".
  if (quality==='high') quality='normal';
  const qualityModes=['light','normal','ultra'];
  if (!qualityModes.includes(quality)) quality=phone.matches ? 'light' : 'normal';
  qualityControl.querySelector('input[value="'+quality+'"]').checked=true;
  qualityControl.onchange=event=>{
    const value=event.target.value;
    if (!qualityModes.includes(value)) return;
    quality=value;
    try { window.localStorage.setItem(qualityKey,quality); } catch { /* Keep the choice for this page. */ }
    applyQuality();
  };
  function lightQuality() { return quality==='light' && (!!bird || phone.matches); }
  function lightMap() { return !bird && lightQuality(); }
  // A moving phone map can share the flight renderer's upload budget and
  // visibility checks without enabling flight physics or flight controls.
  function paceUpdates() { return bird?.state==='flying' || lightMap(); }
  phone.addEventListener('change',applyQuality);
  function highResolution() { return quality==='ultra'; }
  let lastReadout=0;
  const borders=createGroundLineOverlay(canvas,renderedHeight);
  const coastline=createGroundLineOverlay(canvas,renderedHeight);
  const coastData=createVolumeCoast(()=>{
    updateCoastDetail();
    refresh();
  });
  const groundLines=[['prefectures',borders],['coast',coastline]].map(([id,overlay])=>{
    const toggle=get(id), color=get(id+'-color'), width=get(id+'-width');
    const style=get(id+'-style'), output=get(id+'-width-out');
    style.hidden=!toggle.checked;
    toggle.onchange=()=>{
      style.hidden=!toggle.checked;
      if (!toggle.checked) overlay.hide();
      if (id==='prefectures') void updatePrefectures();
      else if (toggle.checked) {
        coastData.open(context.geometry.coast);
        updateCoastDetail();
      } else coastData.pause();
      refresh();
    };
    color.oninput=refresh;
    width.oninput=()=>{
      const value=width.value+' px';
      output.value=value;
      width.setAttribute('aria-valuetext',value);
      refresh();
    };
    return {toggle,color,width,id,overlay};
  });
  const layers = {freezing: {on: false, opacity: 0}};
  const pointers = new Map();
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let context, graphics, data, grid, view, controller, locationRequest;
  let rainTime = 0, lastRain = 0, last = 0, animation = 0, settled, city, cityPoint;
  let redraw = false, cameraReadoutPending = false;
  let recenterTimer = 0, fastMotion=false, motionTimer=0, transition=0;
  let lastPose=null, lastLook=null;
  const history=[], presetButtons=[...get('presets').querySelectorAll('button')];
  const counts = {};
  const cloudTypes=new Set();
  const windStrata=new Set();
  let flow=null, windUploadPending=false;
  const windColors=createWindColors(get,()=>{
    layers.wind.verticalColor=get('wind-color-mode').value==='vertical';
    if (grid && layers.wind.on) paintWind();
    legend(); refresh();
  });
  const selectedWindLayers=new Set(['10m']);
  let availableWindLayers=[];
  let windView;
  const minRadius=.12;
  const maxRadius=()=>Math.max(7500,6000*canvas.clientHeight/Math.max(1,canvas.clientWidth));
  let scene, solarTimer, clockStart=0, gesture, grab;
  let stations;
  let prefectureLines,prefectureRequest;
  const imagery=createGroundImagery();
  const places=createPlaceLabels(get('names'),get('labels'),geographicNames,surfaceHeight,point=>renderedHeight(point)+1);
  const town=createCityScene(dialog,()=>{mapStatus();refresh();},renderedHeight);
  const cityViews={
    tokyo:[139.76489,35.68172,.74,-1.91,155],
    akita:[140.1272,39.7168,.53,-1.83,185],
    asahikawa:[142.3578,43.7627,.52,-.35,175],
    shinjuku:[139.6971,35.689,.48,1.45,320],
    yokohama:[139.6375,35.454,.44,.57,270],
    osaka:[135.4945,34.699,.53,-.28,245]
  };
  function showCity([lon,lat,pitch,yaw,agl]) {
    if (bird || !inForecast(lon,lat)) return;
    remember();
    setMode('eye');
    Object.assign(view,{lon,lat,pitch,yaw});
    get('relief').value='1';
    setEyeHeight(agl);
    town.enable(); updateSun(); cameraChanged(); rebuild();
  }
  town.jump.onclick=()=>showCity(cityViews.tokyo);
  town.choices.onchange=()=>{
    const target=cityViews[town.choices.value];
    town.choices.value='';
    if (target) showCity(target);
  };
  get('labels').onchange=()=>{
    if (scene) places.load(scene);
    mapStatus();refresh();
  };
  function updateSun() {
    if (!view || !dialog.open) return;
    const ms=Date.parse(time.value)+(Date.now()-clockStart);
    view.sun=get('solar').checked && Number.isFinite(ms) ? sunDirection(ms,view.lon,view.lat) : null;
    const sun=view.sun;
    if (sun?.[2]>0 && scene?.detailed && scene.mapStyle==='aerial') {
      // Reuse the ridge sweep over small motions. Refresh after sunrise,
      // enabling the sun, or a change of about two degrees in its direction.
      for (const band of scene.bands) {
        const s=band.terrainSun;
        if (s!==undefined && (!s || s[2]<=0 || s[0]*sun[0]+s[1]*sun[1]+s[2]*sun[2]<.9994)) {
          band.pendingTerrain=true;
        }
      }
    }
    get('sun-info').textContent=sun ? context.formatTime(ms)+' JST · 方位 '+Math.round((Math.atan2(sun[0],sun[1])*deg+360)%360)+'° · 高度 '+(Math.asin(sun[2])*deg).toFixed(1)+'°' : '';
  }
  function measuredHeight(point,sea=scene?.sea?.(point),mesh) {
    for (const band of scene?.bands ?? []) {
      if (mesh && band.index>mesh.index && (!sea || band.dem?.zoom>=10 || band.previousDem?.zoom>=10)) {
        mesh.widestSource=Math.max(mesh.widestSource,band.index);
      }
      const h=sea && band.dem?.zoom<10 ? NaN : band.dem?.(point,sea,scene.sea);
      if (h===null) return mesh ? null : 0;
      if (Number.isFinite(h)) return h;
      const retained=sea && band.previousDem?.zoom<10 ? NaN : band.previousDem?.(point,sea,scene.sea);
      if (retained===null) return mesh ? null : 0;
      if (Number.isFinite(retained)) return retained;
    }
    if (sea) return 0;
    const base=data ?? scene;
    return base ? gridSample(base.surfaceGrid,point)(base.elevation) : NaN;
  }
  function surfaceHeight(point) {
    const height=measuredHeight(point);
    const near=scene?.bands[0];
    if (!scene?.detailed || !(near?.pendingTerrain || near?.remaining)) return height;
    // Don't move the eye up to a summit that has not appeared yet. Resolve
    // the underlying DEM and the visible triangle together, then use the
    // higher of the two for contact as usual.
    const old=near.pendingTerrain ? near.terrainHeight(point) : near.terrainHeight(point,1);
    if (!Number.isFinite(old)) return height;
    return near.pendingTerrain ? old : height+(old-height)*near.remaining;
  }
  function renderedHeight(point) {
    for (const band of scene?.bands ?? []) {
      const height=band.terrainHeight?.(point);
      if (Number.isFinite(height)) return height;
    }
    return surfaceHeight(point);
  }
  function eyeHeight() {
    return view.wheelHeight ?? fromSlider(get('height').valueAsNumber);
  }
  function setEyeHeight(agl) {
    view.warpAltitude=null;
    view.wheelHeight=clamp(agl,2,maximumHeight);
  }
  function cameraHeight() {
    if (!view.distance) return eyeHeight();
    const {point,altitude}=cameraPosition(view);
    return Math.max(2,altitude-(surfaceHeight(point)||0));
  }
  function eyeScale() {
    return (.23+eyeHeight()*.004)*initialView.lens;
  }
  function focusHeight() {
    const point=[view.lon,view.lat];
    const h=surfaceHeight(point);
    const fixed=view.warpAltitude;
    if (fixed) {
      // Keep the selected sea-level altitude when terrain gets more detail.
      // Walking the view away or adjusting its height ends the hold.
      if (point[0]===fixed.point[0] && point[1]===fixed.point[1]) {
        const ground=h||0, terrain=Math.max(ground,renderedHeight(point)||0);
        view.wheelHeight=clamp(Math.max(fixed.altitude,terrain+2)-ground,2,maximumHeight);
      } else view.warpAltitude=null;
    }
    const agl=eyeHeight();
    // An overview starts above the focus. Keep the remaining distance
    // separate from the eye height as we travel through the focus.
    const eye=view.mode==='eye';
    const base=eye || view.pullback ? agl : Math.min(2200,view.radius*30);
    view.distance=eye ? 0 : 2.15*Math.max(0,view.radius-(view.pullback?.start ?? 0));
    // When pulling back from a skyward view, keep the eye above the terrain.
    const lift=Math.max(0,-Math.sin(view.pitch))*view.distance*1000/view.exaggeration;
    const ground=Number.isFinite(h) ? h : 0;
    view.focusHeight=ground+base+lift;
    if (eye || view.pullback) {
      const terrain=renderedHeight(point);
      if (Number.isFinite(terrain)) view.focusHeight=Math.max(view.focusHeight,terrain+2+lift);
    }
    view.near=Math.max(clamp(agl/1e6,.0005,.012),view.distance*(.04/2.15));
    // A sub-metre near plane wastes most of the depth precision at cruise
    // height. Keep the near plane close to the eye on approach and landing.
    if (eye && agl>50000) view.near=Math.max(view.near,agl*view.exaggeration/100000);
    if (scene?.detailed && eye) view.near=Math.max(view.near,Math.min(.04,agl*view.exaggeration/40000));
  }
  function stopGround() {
    if (!scene) return;
    places.clear();
    for (const band of scene.bands) stopBand(band);
    scene=null;
  }
  function stopBand(band) {
    band.elevation?.abort();
    band.imagery?.abort();
    clearTimeout(band.paintTimer);
  }
  function paintGround(band,changes) {
    const {map,image}=band;
    const showPressure=!!data && get('pressure').checked && band.weather;
    const flatten=graphics.software && scene.mapStyle==='aerial';
    if (!showPressure && !flatten) {
      graphics.setBasemap(image,band.index,changes);
      return;
    }
    if (!band.composite) {
      band.composite=document.createElement('canvas');
      band.composite.width=image.width; band.composite.height=image.height;
    }
    const ctx=band.composite.getContext('2d');
    if (flatten) ctx.drawImage(band.fallback,0,0);
    else ctx.clearRect(0,0,image.width,image.height);
    ctx.drawImage(image,0,0);
    if (showPressure) {
      band.pressure ??=pressureOverlay(map,data,pressureStep,pressureLineColor);
      ctx.drawImage(band.pressure,0,0);
    }
    graphics.setBasemap(band.composite,band.index);
  }
  function uploadAmedas(band) {
    const points=get('amedas').checked && stations
      ? amedasGeometry(band.grid,band.terrainHeight,stations) : [];
    graphics.upload('amedas',points,'POINTS',band.index);
  }
  async function updatePrefectures() {
    const toggle=get('prefectures'), status=get('prefectures-status');
    status.hidden=true;
    if (!toggle.checked || prefectureLines) return;
    status.hidden=false;
    status.textContent='県境を読み込み中…';
    const request=prefectureRequest ??= fetch('./3d-prefecture-borders.json?v=gsi-admbdry-z9',
      {signal:AbortSignal.timeout(12000)}).then(async response=>{
      if (!response.ok) throw new Error('県境データを取得できません');
      const {lines}=await response.json();
      if (!Array.isArray(lines) || !lines.length) throw new Error('県境データが空です');
      return lines;
    });
    try {
      prefectureLines=await request;
      status.hidden=true;
      refresh();
    } catch {
      status.textContent='県境を取得できません。切り替えると再試行します。';
      status.hidden=!dialog.open || !toggle.checked;
    } finally {
      if (prefectureRequest===request) prefectureRequest=null;
    }
  }
  async function updateAmedas() {
    const toggle=get('amedas'), status=get('amedas-status');
    status.hidden=true;
    if (toggle.checked && !stations) {
      status.textContent='アメダス地点を読み込み中…';
      status.hidden=false;
      try {
        stations=await loadStations();
      } catch {
        if (dialog.open && toggle.checked) status.textContent='アメダス地点を取得できません。切り替えると再試行します。';
        return;
      }
      if (!dialog.open || !toggle.checked) return;
      status.hidden=true;
    }
    places.setStations(toggle.checked ? stations : []);
    scene?.bands.forEach(uploadAmedas);
    refresh();
  }
  function queueGround(band,rect) {
    (band.changes ??= []).push(rect);
    if (band.paintTimer) return;
    band.paintTimer=setTimeout(()=>{
      band.paintTimer=0;
      const changes=band.changes;
      band.changes=null;
      if (scene?.bands.includes(band)) {paintGround(band,changes);refresh();}
    },band.image.width>2048 ? 320 : scene?.detailed ? 240 : 160);
  }
  function mapStatus() {
    if (!scene) return;
    const status=[];
    if (graphics?.software) status.push('CPU描画では地形を簡略化し、風の本数を減らしています。');
    if (scene.bands[0].imageryMissing) status.push('地図タイル未取得 · 簡易地図を表示');
    get('ground-info').textContent=status.join(' · ');
    get('labels-credit').hidden=!get('labels').checked && !town.enabled();
  }
  function changeMap(previous=[],limit=Infinity) {
    if (!scene) return;
    const style=get('map').value;
    scene.mapStyle=style;
    imagery.beginFrame(scene.detailed,fastMotion);
    for (const band of scene.bands) {
      if (band.index>=limit) break;
      band.imagery?.abort();
      clearTimeout(band.paintTimer);
      band.paintTimer=0;
      band.changes=null;
      band.ahead=false;
      const request=new AbortController();
      band.imagery=request; band.imageryMissing=false;
      const ctx=band.image.getContext('2d');
      // Keep missing photos transparent. The coast diagram is drawn only
      // after both photo resolutions have been sampled, never copied forward.
      const photo=style==='aerial';
      if (photo) ctx.clearRect(0,0,band.image.width,band.image.height);
      else {
        if (band.fallback.width!==band.image.width) band.fallback=baseImage(band.grid,context.geometry,band.image.width);
        ctx.drawImage(band.fallback,0,0);
      }
      if (previous.length && (photo || band.index<3)) carryFlightMap(ctx,band.map,previous,photo);
      // paint() draws cached original pixels before it awaits missing tiles.
      const heading=photo && scene.detailed && band.index===0 ? view.yaw : null;
      imagery.paint(band.map,style,ctx,request.signal,rect=>queueGround(band,rect),heading,view).then(received=>{
        if (request.signal.aborted) return;
        band.imageryMissing=!received && style!=='simple'; mapStatus();
      });
      paintGround(band);
    }
    refresh(); mapStatus();
  }
  get('map').onchange=()=>{
    // Aerial flight uses an additional terrain ring and sunlit relief.
    if (scene?.detailed && (scene.mapStyle==='aerial')!==(get('map').value==='aerial')) rebuild();
    else changeMap();
  };
  const redrawGround=()=>{scene?.bands.forEach(band=>paintGround(band));refresh();};
  get('pressure').onchange=()=>{
    get('pressure-settings').hidden=!get('pressure').checked;
    redrawGround();
  };
  function updatePressure() {
    for (const band of scene?.bands ?? []) band.pressure=null;
    redrawGround();
  }
  pressureInterval.onchange=()=>{
    if (Number.isFinite(pressureInterval.valueAsNumber)) {
      pressureStep=clamp(Math.round(pressureInterval.valueAsNumber),Number(pressureInterval.min),Number(pressureInterval.max));
    }
    pressureInterval.value=pressureStep;
    updatePressure();
  };
  pressureColor.onchange=()=>{
    pressureLineColor=pressureColor.value;
    updatePressure();
  };
  get('pressure-reset').onclick=()=>{
    pressureInterval.value=pressureInterval.defaultValue;
    pressureColor.value=pressureColor.defaultValue;
    pressureStep=Number(pressureInterval.value);
    pressureLineColor=undefined;
    updatePressure();
  };
  get('amedas').onchange=updateAmedas;
  get('solar').onchange=()=>{updateSun();refresh();};
  get('relief').onchange=()=>cameraChanged();

  const message = value => { get('message').textContent = value; get('message').hidden = !value; };

  function updateCoastDetail() {
    if (dialog.open && view && get('coast').checked)
      coastData.update(view,canvas.clientWidth,canvas.clientHeight);
  }

  function render() {
    if (dialog.open && graphics) {
      if (grid && layers.rain.on && layers.rain.flight) {
        counts.rain=layers.rain.flight.update(view,graphics.upload);
      }
      // While a frame is queued, keep advancing the model and send only
      // the latest wind geometry once the renderer can actually draw it.
      if (windUploadPending && flow && layers.wind.on && !graphics.busy?.()) paintWind();
      if (grid && scene) {
        town.draw(view,grid,scene,graphics,lightQuality(),!!bird,cameraHeight(),quality);
      }
      const refining=graphics.render(view,grid,layers,rainTime,scene?.bands,data?.overview,
        get('map').value==='aerial',paceUpdates(),lightQuality(),scene?.windPending && flow?.grid,
        scene?.detailed,get('pressure').checked,lightMap() ? 1.4 : 2,fastMotion);
      if (refining) redraw=true;
      if (scene?.windPending==='ground') {
        scene.windPending='wind';
        redraw=true;
      }
      const opacity=grid ? groundLineOpacity(view.pitch) : 0;
      if (opacity) for (const {toggle,color,width,id,overlay} of groundLines) {
        if (!toggle.checked) continue;
        const lines=id==='prefectures' ? prefectureLines : coastData.lines(view,canvas.clientWidth,canvas.clientHeight);
        overlay.draw(graphics,view,lines,color.value,width.valueAsNumber,opacity);
      }
      if (grid && scene) places.draw(view);
      if (bird) {
        // Input must use the last displayed camera, even when the next frame is queued.
        bird.displayedView=Object.assign(bird.displayedView ?? {},view);
        if (bird.destination) drawDestination();
      }
    }
  }
  function isAnimated() {
    return !reduceMotion.matches && (layers.rain.on ||
      (!bird && scene?.detailed && !graphics.software && scene.mapStyle==='aerial' && !get('pressure').checked) ||
      (layers.wind.on && layers.wind.lineSpeed > 0 && layers.wind.scope.length > 0));
  }
  function animate(now) {
    if (!dialog.open || document.hidden) { animation=last=lastRain=0; return; }
    // Keep this frame registered while the flight camera requests a redraw.
    const movingBird=advanceBird(now);
    animation = 0;
    const movingWeather=grid && isAnimated();
    // Let the camera follow input, but do not generate and upload a wind
    // frame when the GPU still has the previous frames queued.
    const waiting=paceUpdates() && graphics?.busy?.();
    if (!waiting && (redraw || (movingWeather && now-last >= 1000/30-.5))) {
      redraw=false;
      if (scene?.detailed) refineTerrain(now);
      const flyingPhone=phone.matches && bird?.state==='flying';
      if (cameraReadoutPending && (!flyingPhone || now-lastReadout>=100)) {
        lastReadout=now;
        cameraReadoutPending=false;
        updateCameraReadout();
      }
      // Keep steering and camera movement on every frame. The moving wind
      // geometry only needs the same update rate used by a stationary view.
      // A wind rebuild keeps the previous model time. Carry the interval
      // into the next actual simulation step instead of dropping it.
      const limitWeather=flyingPhone || lightMap();
      const weatherFrame=scene?.windPending!=='wind' && (!limitWeather || now-last>=1000/30-.5);
      const delta=movingWeather && last && weatherFrame ? (now-last)/1000 : 0;
      // Falling particles follow presented frames, independent of wind uploads.
      // After a long stall, resume locally rather than jumping down the column.
      if (bird && layers.rain.on && !reduceMotion.matches) {
        if (lastRain) rainTime+=Math.min((now-lastRain)/1000,.05);
        lastRain=now;
      } else {
        lastRain=0;
        rainTime+=delta;
      }
      if (!bird && scene?.detailed && delta) view.waterTime=(view.waterTime || 0)+Math.min(delta,.12);
      // Don't teleport tracers after a long frame or an inactive tab.
      const step=Math.min(delta,.08)*layers.wind.lineSpeed;
      if (scene?.windPending==='wind') {
        scene.windPending=null;
        buildLayer('wind');
      } else if (flow && layers.wind.on && (step>0 || (flow.clipped && (weatherFrame || !movingWeather)))) {
        flow.step(step,view,canvas.clientWidth/Math.max(1,canvas.clientHeight),paceUpdates());
        paintWind();
      }
      if (weatherFrame || !movingWeather) last=movingWeather ? now : 0;
      render();
    }
    if (!animation && (movingBird || movingWeather || redraw)) animation=requestAnimationFrame(animate);
  }
  function refresh() {
    redraw=true;
    if (!animation && dialog.open && !document.hidden) animation=requestAnimationFrame(animate);
  }
  document.addEventListener('visibilitychange',()=>{ last=lastRain=0; refresh(); });
  reduceMotion.addEventListener('change',refresh);
  new ResizeObserver(()=>{
    if (view) cameraReadoutPending=true;
    updateCoastDetail();
    refresh();
  }).observe(canvas);

  function legend() {
    const key = get('key');
    key.replaceChildren();
    const entry = text => {
      const line = document.createElement('div');
      line.textContent = text;
      key.append(line);
      return line;
    };
    if (layers.wind.on) {
      const scale=windColors.legend();
      entry(scale.label);
      const ramp = entry('');
      ramp.className = 'volume-ramp';
      ramp.style.background = scale.background;
      const compare=layers.wind.scope!=='all';
      if (data && !compare) {
        entry('選択時刻の風に沿って粒が移動します。視点に合わせて全層を同じ時間倍率で動かします。');
      }
      if (get('wind-color-mode').value==='vertical') entry('鉛直風速は負が下降、正が上昇です。水平風だけの面は灰色です。');
      if (compare) {
        const text=layers.wind.verticalFlow ? '選択時刻の水平風 · 白い粒は進む向き' : '選択時刻の水平風';
        entry(layers.wind.scope.length ? text : '表示する風の層が選ばれていません');
      }
      if (grid && windStrata.size) {
        entry('弱い風でも尾が残ります。風の強さは粒の速さで見分けられます。');
        const pressures=data.levels.filter(p=>windStrata.has(p));
        const description=compare || pressures.length===1 ? pressures.map(windLayerName).join('・')
          : pressures.length ? pressures.length+'気圧面（'+pressures[0]+'～'+pressures.at(-1)+' hPa）' : '';
        entry([windStrata.has('10m') ? '地上10 m' : '',description].filter(Boolean).join(' ＋ '));
      }
      if (!compare && layers.wind.verticalFlow) {
        const key=entry('');
        key.className='volume-phase-key';
        for (const [i,[name]] of tipDefaults.entries()) {
          const item=document.createElement('span'),swatch=document.createElement('i');
          swatch.style.background=layers.wind.tipColors[i]; item.append(swatch,name); key.append(item);
        }
        entry('ほぼ水平は鉛直風速 ±'+(horizontalThreshold*100)+' cm/s 以内 · 小さな白丸は地上10 mの水平風');
      }
    }
    if (layers.rain.on) {
      if (data?.groundPhaseStatus==='loading') entry('2D地図の地上の降水相を確認中');
      if (data?.groundPhaseStatus==='unavailable') entry('2D地図の地上の降水相を取得できません');
      const list=entry('');
      list.className='volume-phase-key';
      phases.labels.forEach((name,i)=>{
        const item=document.createElement('span'), swatch=document.createElement('i');
        swatch.style.background=layers.rain.colors[i];
        item.append(swatch,name);
        list.append(item);
      });
    }
    if (layers.wet.on) entry('湿数 '+get('threshold').value+' ℃以下');
    if (layers.clouds.on) {
      const status=data?.cloudStatus;
      if (status==='loading') entry('推定雲 · 層別雲量を取得中…');
      else if (status==='unavailable') entry('推定雲 · この時刻の層別雲量を取得できません');
      else if (status==='ready') {
        entry('描画範囲の推定雲形 · '+([...cloudTypes].join('・') || '描画条件を満たす雲層なし'));
        if (data.missingCover.length) entry('雲量欠測 · '+data.missingCover.join('・'));
        entry('雲量・湿数・鉛直流・風から推定し、雲量や湿度が欠ける層は原則省略します。');
        if (cloudTypes.has(jetCirrusLabel))
          entry('MSMの300 hPa面より上は湿度データがないため、全雲量・上層雲量・気温・風からジェット気流に沿う巻雲の高度と濃さを推定します。');
        entry(data.overview?.hasTotal ? '全雲量を基に、雲の高度を推定できる層だけを表示します。' : '全雲量が欠測のため、層別雲量から推定できた雲を表示します。');
        entry('各層の雲量分布を基に、雲の中の風・鉛直シア・上昇流・湿りと地上の降水量から形を推定します。格子内の雲の細部や位置には不確かさがあります。');
        entry('層別雲量と湿数から高度ごとの濃さを配分します。湿数0〜1℃の層が最も濃く、1〜3℃では次第に透けます。');
        entry('薄い上層雲では、雲層の風と200〜300 hPaの強風がそろうほど、風に沿った長い筋を描きます。');
        entry('地点の雲パターンは、風の鉛直シア・安定度・地形・Surface降水量などを使った推定です。');
        entry('地表から1 km以内の雲底は地上パーセルのLCL。飽和時は霧を含みます。');
      }
    }
    for (const [id,style] of Object.entries(layers)) {
      if (id!=='clouds' && grid && style.on && !counts[id] && (id!=='wind' || layers.wind.scope.length)) entry(id==='rain' && !data.ground.precipitation ? 'この時刻の降水量データなし' : definitions[id][0]+'：表示範囲に該当データなし');
    }
  }
  async function prepareGroundPhase() {
    const fields=data;
    if (!layers.rain.on || !fields?.ground.precipitation || fields.groundPhaseStatus) return;
    fields.groundPhaseStatus='loading';
    try {
      const { precipitation_phase }=await loadGroundPhase(context.key,context.run,time.value,fields,controller.signal);
      fields.groundPhase=precipitation_phase;
    } catch { /* No freezing-rain colour without the ground classification. */ }
    if (fields!==data || !dialog.open) return;
    fields.groundPhaseStatus=fields.groundPhase ? 'ready' : 'unavailable';
    buildLayer('rain'); legend(); refresh();
  }
  // Sea cells depend only on the coastline and the native MSM grid.
  let oceanMask;
  function oceanCells(coast,grid) {
    if (!oceanMask || oceanMask.coast!==coast || !grid.every((v,i)=>v===oceanMask.grid[i])) {
      oceanMask={coast,grid:grid.slice(),cells:oceanGrid(coast,grid)};
    }
    return oceanMask.cells;
  }
  // The native frame cache owns the lifetime of these entries (two times).
  // A reloaded forecast, even with the same label, has a new air object.
  let cloudFrames=new WeakMap();
  const cloudWorkerURL=new URL('./volume-cloud-worker.js?v=cloud-flight-1',import.meta.url);

  // Hand off discarded atlas buffers only after WebGL has taken every
  // texture. The first cloud image never waits for compression.
  function saveAfterUpload(worker,overview,entry,signal) {
    let timer;
    function close() {
      clearTimeout(timer);
      signal.removeEventListener('abort',close);
      worker.terminate();
      delete overview.afterUpload;
    }
    signal.addEventListener('abort',close,{once:true});
    timer=setTimeout(close,15000);
    worker.onerror=worker.onmessageerror=close;
    worker.onmessage=({data})=>{
      if (data.packed) entry.packed=data.packed;
      close();
    };
    overview.afterUpload=()=>{
      delete overview.afterUpload;
      // Shadow and pattern data are still used by the active frame.
      const buffers=['volume','shape','bounds','weather','guide','detail','amount',
        'cuts','cirrus','streets','motifs'].map(name=>overview[name].buffer);
      buffers.push(overview.space.pixels.buffer);
      try { worker.postMessage({pack:overview},buffers); }
      catch { close(); }
    };
  }

  async function restoreOverview(entry,signal) {
    const packed=entry.packed;
    let worker,stop,timer;
    try {
      worker=new Worker(cloudWorkerURL,{type:'module'});
      const reply=new Promise(resolve=>{
        stop=()=>resolve(null);
        signal.addEventListener('abort',stop,{once:true});
        worker.onerror=worker.onmessageerror=stop;
        worker.onmessage=({data})=>resolve(data.overview);
      });
      timer=setTimeout(stop,5000);
      worker.postMessage({restore:packed});
      const overview=await reply;
      if (overview) return overview;
    } catch { /* A damaged or unsupported cache is just a miss. */ }
    finally {
      clearTimeout(timer);
      if (stop) signal.removeEventListener('abort',stop);
      worker?.terminate();
    }
    if (!signal.aborted) entry.packed=null;
    return null;
  }
  // Keep cloud diagnosis and voxel packing off the input/render thread.
  // Give up the worker and its copies immediately on a time change or close.
  async function prepareOverview(fields,cover,total,totalGrid,entry) {
    const {signal}=controller,model=context.key;
    const {surfaceGrid,upperGrid,levels,elevation,ground,heightFactor,rainHours}=fields;
    const ocean=oceanCells(context.geometry.coast,surfaceGrid);
    if (typeof Worker==='function') {
      let worker,stop;
      try {
        worker=new Worker(cloudWorkerURL,{type:'module'});
        let finished=false;
        const result=new Promise(resolve=>{
          stop=()=>{ finished=true; resolve(null); };
          signal.addEventListener('abort',stop,{once:true});
          worker.onerror=worker.onmessageerror=stop;
          worker.onmessage=event=>{ finished=true; resolve(event.data); };
        });
        const inputs=Object.entries(fields.air);
        for (let i=0;i<inputs.length && !finished;i+=12) {
          const air={},buffers=[];
          for (const [name,values] of inputs.slice(i,i+12)) {
            air[name]=values.slice();
            if (ArrayBuffer.isView(air[name])) buffers.push(air[name].buffer);
          }
          worker.postMessage({air},buffers);
          await new Promise(resolve=>setTimeout(resolve,0));
        }
        if (!finished) worker.postMessage({prepare:{
          fields:{surfaceGrid,upperGrid,levels,elevation,ground,heightFactor,rainHours},
          model,cover,total,totalGrid,ocean,software:!!graphics.software
        }});
        const reply=await result;
        if (reply && !reply.failed) {
          if (reply.overview?.space && !signal.aborted && !graphics.software &&
              typeof CompressionStream==='function' && typeof DecompressionStream==='function') {
            saveAfterUpload(worker,reply.overview,entry,signal);
            worker=null;
          }
          return reply.overview;
        }
      } catch { /* Fall back to the same sliced computation on this thread. */ }
      finally {
        if (stop) signal.removeEventListener('abort',stop);
        worker?.terminate();
      }
    }
    if (signal.aborted) return null;
    const source=estimateClouds(fields,model,cover,null,total,totalGrid,ocean);
    return cloudOverview(source,total,totalGrid,cover,()=>!signal.aborted);
  }
  async function prepareClouds() {
    const fields=data;
    if (!layers.clouds.on || !fields || fields.cloudStatus) return;
    fields.cloudStatus='loading'; legend();
    try {
      const {signal}=controller;
      // Retain the small native cloud-cover grids for software recovery,
      // even if the full resolution textures have already left JS memory.
      let entry=cloudFrames.get(fields.air);
      if (!entry || entry.run!==fields.run || entry.end!==fields.end || entry.ground!==fields.ground) {
        entry={run:fields.run,end:fields.end,ground:fields.ground};
        cloudFrames.set(fields.air,entry);
      }
      const inputs=entry.inputs ?? await context.loadClouds(time.value,fields.surfaceGrid,signal);
      if (signal.aborted || data!==fields || !dialog.open) return;
      entry.inputs=inputs;
      if (entry.packed && !graphics.software) {
        const restored=await restoreOverview(entry,signal);
        if (signal.aborted || data!==fields || !dialog.open) return;
        if (restored) {
          fields.missingCover=entry.missingCover;
          fields.overview=restored;
          fields.cloudStatus='ready';
          buildLayer('clouds'); readout(); legend(); refresh();
          return;
        }
      }
      const {layers:raw,total,totalGrid}=inputs;
      const cover={};
      fields.missingCover=[];
      for (const [i,key] of coverKeys.entries()) {
        const values=raw[key];
        if (values?.length===fields.surfaceGrid[4]*fields.surfaceGrid[5] && values.some(v=>v>=0 && v<=100)) {
          cover[key]=Float32Array.from(values,v=>v>=0 && v<=100 ? v : NaN);
        } else fields.missingCover.push(['下層','中層','上層'][i]);
      }
      entry.missingCover=fields.missingCover;
      const overview=await prepareOverview(fields,cover,total,totalGrid,entry);
      if (signal.aborted || data!==fields || !dialog.open) return;
      fields.overview=overview;
      if (!fields.overview && !Object.keys(cover).length) throw new Error('missing cover');
      fields.cloudStatus='ready';
      buildLayer('clouds'); readout();
    } catch {
      if (fields!==data || !dialog.open) return;
      fields.cloudStatus='unavailable';
    }
    legend(); refresh();
  }
  function windCoverage() {
    const {mode,radius,lens,focusHeight,exaggeration}=view;
    return {mode,radius,lens,focusHeight,exaggeration,still:reduceMotion.matches,aspect:canvas.clientWidth/Math.max(1,canvas.clientHeight)};
  }
  function updateWindCoverage() {
    if (!grid || !layers.wind.on || !windView || (lightMap() && scene?.windPending)) return;
    const current=windCoverage();
    if (Object.keys(current).some(k=>current[k]!==windView[k])) {
      buildLayer('wind'); legend(); refresh();
    }
  }
  function buildLayer(id,limit=Infinity) {
    if (!grid || !layers[id].on) return;
    if (id==='rain' && bird) {
      // The flight field follows the camera independently of the terrain rings.
      if (limit!==Infinity) return;
      const rain=layers.rain;
      rain.flight ??= flightPrecipitation(grid);
      counts.rain=rain.flight.update(view,graphics.upload,rain,data.groundPhase);
      return;
    }
    counts[id]=0;
    if (id==='clouds') {
      cloudTypes.clear();
      for (const label of data.overview?.volumeTypes ?? []) cloudTypes.add(label);
      return;
    }
    if (id==='wind') {
      scene.windPending=null;
      windStrata.clear();
      windView=windCoverage();
      const domain=scene.windDomain;
      const density=layers.wind.density*(lightQuality() ? .5 : 1);
      flow=windGeometry(domain,layers.wind,data.levels,windView,flow,paceUpdates() ? view : null,density);
      counts.wind=flow.motion.length/windStride;
      for (const layer of flow.seeded.keys()) windStrata.add(layer);
      // Keep percentile stops fixed during animation. Take one sample per
      // particle so a fast jet doesn't count more just because it has a tail.
      windColors.setLines([flow.motion.slice()]);
      paintWind();
      return;
    }
    for (const band of scene?.bands ?? []) {
      if (!band.weather) continue;
      if (band.index<limit) {
        const vertices=weatherGeometry(id,band.grid,layers[id],data.levels,get('threshold').valueAsNumber);
        band.counts[id]=vertices.length/11;
        graphics.upload(id,vertices,modes[id],band.index);
      }
      counts[id]+=band.counts[id] ?? 0;
    }
  }
  function paintWind() {
    if (!flow) return;
    windUploadPending=!!graphics.busy?.();
    if (windUploadPending) { refresh(); return; }
    const vertices=windColors.colorLines(flow.lines,!graphics.software);
    graphics.upload('wind',vertices,modes.wind);
    if (layers.wind.verticalFlow) graphics.upload('windMotion',flow.motion,'POINTS');
  }
  function showStyle() {
    const id=editor.value, style=layers[id], colors=get('colors');
    const density=get('density');
    density.min=(id==='wet') ? 50 : 25;
    density.max=(id==='wet') ? 150 : 200;
    density.step=(id==='wet') ? 50 : 5;
    get('density-label').textContent=id==='wet' ? '面の細かさ' : id==='wind' && lightQuality() ? '密度 (×0.5)' : '密度';
    get('opacity').value=Math.round(style.opacity*100);
    get('density').value=Math.round(style.density*100);
    for (const key of ['opacity','density']) get(key+'-out').value=get(key).value+'%';
    get('wet-control').hidden=id!=='wet';
    get('vertical-flow-control').hidden=id!=='wind' || layers.wind.scope!=='all';
    get('scope-control').hidden=id!=='wind';
    get('line-speed-control').hidden=id!=='wind';
    get('wind-color-control').hidden=id!=='wind';
    get('plan').hidden=id!=='wind' || layers.wind.scope==='all' || !layers.wind.scope.length;
    colors.replaceChildren();
    style.colors.forEach((value,i)=>{
      const label=document.createElement('label'), input=document.createElement('input');
      input.type='color'; input.value=value;
      const name=document.createElement('span');
      name.textContent=definitions[id][2][i];
      label.append(input,name);
      colors.append(label);
      input.onchange=()=>{
        style.colors[i]=input.value;
        buildLayer(id); legend(); refresh();
      };
    });
  }
  for (const [id,[name,colors,,opacity]] of Object.entries(definitions)) {
    const label=document.createElement('label'), box=document.createElement('input');
    box.type='checkbox'; box.checked=['wind','rain','clouds'].includes(id); box.value=id;
    layers[id]={ on:box.checked, colors:[...colors], opacity, density:1 };
    label.append(box,name); get('layers').append(label);
    editor.add(new Option(name,id));
    box.onchange=()=>{
      layers[id].on=box.checked;
      if (id==='rain') lastRain=0;
      if (box.checked) { editor.value=id; showStyle(); buildLayer(id); }
      if (id==='clouds' && box.checked) {
        if (data?.cloudStatus==='unavailable') data.cloudStatus=undefined;
        void prepareClouds();
      }
      if (id==='rain' && box.checked) {
        if (data?.groundPhaseStatus==='unavailable') data.groundPhaseStatus=undefined;
        void prepareGroundPhase();
      }
      readout(); legend(); refresh();
    };
  }
  function updateWindScope() {
    const all=get('wind-all').checked;
    const selected=availableWindLayers.filter(layer=>selectedWindLayers.has(layer));
    layers.wind.scope=all ? 'all' : selected;
    get('wind-levels').hidden=all;
    get('scope-value').textContent=all ? '全層'
      : selected.length===1 ? windLayerName(selected[0])
      : selected.length ? selected.length+'層を選択' : '未選択';
  }
  function setWindLayers(levels) {
    const available=['10m', ...levels];
    if (available.length!==availableWindLayers.length ||
        available.some((layer,i)=>layer!==availableWindLayers[i])) {
      availableWindLayers=available;
      get('wind-levels').replaceChildren(...available.map(layer=>{
        const label=document.createElement('label'), box=document.createElement('input');
        box.type='checkbox';
        box.value=String(layer);
        box.checked=selectedWindLayers.has(layer);
        box.onchange=()=>{
          if (box.checked) selectedWindLayers.add(layer);
          else selectedWindLayers.delete(layer);
        };
        label.append(box,windLayerName(layer));
        return label;
      }));
    }
    updateWindScope();
  }
  setWindLayers([]);
  get('scope-control').onchange=()=>{
    updateWindScope();
    showStyle(); buildLayer('wind'); legend(); refresh();
  };
  get('plan').onclick=()=>{
    if (!data) return;
    remember();
    setMode('orbit');
    view.radius=Math.max(30,view.radius);
    view.pitch=Math.PI/2; view.yaw=0;
    cameraChanged(); rebuild();
  };
  const verticalFlow=get('vertical-flow');
  layers.wind.verticalFlow=verticalFlow.checked;
  const tipColors=get('tip-colors'), tipReset=get('tip-reset');
  tipColors.hidden=!verticalFlow.checked;
  const tipInputs=tipDefaults.map(([name,color])=>{
    const label=document.createElement('label'), input=document.createElement('input');
    input.type='color'; input.value=color;
    input.setAttribute('aria-label',name+'の印の色');
    label.append(input,name); tipReset.before(label);
    input.oninput=updateTips;
    return input;
  });
  layers.wind.tipColors=tipInputs.map(input=>input.value);
  function updateTips() {
    layers.wind.tipColors=tipInputs.map(input=>input.value);
    legend(); refresh();
  }
  tipReset.onclick=()=>{
    tipInputs.forEach((input,i)=>{ input.value=tipDefaults[i][1]; });
    updateTips();
  };
  const lineSpeed=get('line-speed');
  function updateLineSpeed() {
    layers.wind.lineSpeed=lineSpeed.valueAsNumber/100;
    const label=layers.wind.lineSpeed ? lineSpeed.value+'%' : '停止';
    get('line-speed-out').value=label;
    lineSpeed.setAttribute('aria-valuetext',label);
    refresh();
  }
  lineSpeed.oninput=updateLineSpeed;
  updateLineSpeed();
  verticalFlow.onchange=()=>{
    layers.wind.verticalFlow=verticalFlow.checked;
    if (layers.wind.verticalFlow && flow) paintWind();
    tipColors.hidden=!verticalFlow.checked;
    legend(); refresh();
  };
  editor.onchange=showStyle;
  for (const key of ['opacity','density']) get(key).oninput=()=>{
    layers[editor.value][key]=get(key).valueAsNumber/100;
    get(key+'-out').value=get(key).value+'%';
    if (key==='density' && editor.value!=='clouds') buildLayer(editor.value);
    legend(); refresh();
  };
  get('threshold').onchange=()=>{
    get('threshold').value=clamp(Number.isFinite(get('threshold').valueAsNumber)?get('threshold').valueAsNumber:3,0,30);
    buildLayer('wet'); legend(); refresh();
  };
  showStyle();

  function readPosition(focus=[view.lon,view.lat]) {
    const {point,altitude}=cameraPosition(view);
    const height=altitude-surfaceHeight(point);
    const agl=readoutHeight(height),asl=viewerMessage('海抜 {0}',readoutHeight(altitude));
    get('agl').textContent=agl;
    get('eye-altitude').textContent=asl;
    if (!bird && Number.isFinite(height)) {
      const slider=get('height');
      const step=toSlider(view.mode==='eye' ? eyeHeight() : height);
      if (slider.valueAsNumber!==step) slider.valueAsNumber=step;
      slider.setAttribute('aria-valuetext',agl);
      for (const b of presetButtons) b.setAttribute('aria-pressed',String(Math.abs(height-Number(b.dataset.height))<.5));
      distanceBar();
    }
    // The reverse geocoder supplies Japanese names only. Keep coordinates in other locales.
    const locale=viewerLocale();
    const name=locale==='ja' && city && cityPoint?.every((n,i)=>Math.abs(n-focus[i])<.0001) ?
      city.prefecture+city.municipality : coordinateLabel(view.lon,view.lat);
    const [position,aboveGround,aboveSea]=get('location').children;
    position.textContent=name;
    aboveGround.textContent=bird ? '' : viewerMessage('地表から {0}',agl);
    aboveSea.textContent=bird ? '' : asl;
  }
  function distanceBar() {
    const label=get('distance'), pixels=canvas.clientHeight*view.lens/2;
    if (!pixels || !data) { label.hidden=true; return; }
    // Surface distance along the horizontal cross-section, not slant range.
    for (const v of [0,-.52/view.lens,-.84/view.lens]) {
      const target=groundIntersection(view,0,v,renderedHeight);
      if (!target) continue;
      const z=renderedHeight(target);
      if (!Number.isFinite(z)) continue;
      for (let width=Math.min(108,canvas.clientWidth*.3);width>=12;width/=2) {
        const point=groundIntersection(view,width/(2*pixels),v,()=>z);
        if (!point) continue;
        const span=2*surfaceCourse(...target,...point,earthRadius).distance*1000;
        if (!(span>0)) continue;
        const unit=10**Math.floor(Math.log10(span));
        const size=unit*(span>=5*unit ? 5 : span>=2*unit ? 2 : 1);
        label.textContent='約 '+(size<1 ? format(100*size)+' cm' : heightText(size));
        label.style.width=Math.round(width*size/span)+'px';
        label.hidden=false;
        return;
      }
    }
    label.hidden=true;
  }
  // Retain the MSM projection and draw the vector boundaries at the
  // requested scale, independently of the main camera and its altitude.
  const locator=get('locator'),resetLocator=get('locator-reset'),showLocator=get('show-locator');
  let locatorMap;
  function makeLocatorMap() {
    const [west,south,dx,dy,nx,ny]=data.surfaceGrid;
    const width=dx*(nx-1),height=dy*(ny-1);
    const lon=west+width/2,lat=south+height/2,kx=kmLongitude(lat);
    const step=Math.max(width*kx,height*KM_LAT)*1.25;
    const x=east=>.5+(east-lon)*kx/step,y=north=>.5-(north-lat)*KM_LAT/step;
    const image=document.createElement('canvas'),size=448;
    image.width=image.height=size;
    image.setAttribute('aria-hidden','true');
    locator.prepend(image);
    const ctx=image.getContext('2d');
    function pathFor(lines,closed) {
      const path=new Path2D();
      for (const line of lines) {
        line.forEach(([east,north],i)=>{
          const px=x(east)*size,py=y(north)*size;
          if (i===0) path.moveTo(px,py); else path.lineTo(px,py);
        });
        if (closed) path.closePath();
      }
      return path;
    }
    const coast=pathFor(context.geometry.coast,true);
    const borders=pathFor(context.geometry.prefectures ?? [],false);
    const position=bindLocator(locator,resetLocator,{
      x,y,geography:geographicNames,allowed:inForecast,
      coordinates:(u,v)=>[lon+(u-.5)*step/kx,lat+(.5-v)*step/KM_LAT],
      paint(left,top,zoom) {
        ctx.fillStyle='#1f4256';
        ctx.fillRect(0,0,size,size);
        ctx.save();
        ctx.scale(zoom,zoom);
        ctx.translate(-left*size,-top*size);
        ctx.fillStyle='#485f53'; ctx.fill(coast);
        ctx.lineWidth=1.45*size/240/zoom; ctx.strokeStyle='#b3cec2'; ctx.stroke(coast);
        ctx.lineWidth=1.5/zoom; ctx.strokeStyle='#d2f1ff91'; ctx.stroke(borders);
        ctx.restore();
      },
      select(point) {
        if (!view || !data) return;
        if (!inForecast(...point)) {
          message('MSMの予報範囲内を選んでください。');
          return;
        }
        warpToLocatorPoint(point);
      }
    });
    return ()=>position(x(view.lon),y(view.lat),view.yaw);
  }
  function syncLocator() {
    const visible=Boolean(view && showLocator.checked && (locatorMap || data));
    if (locator.hidden!==!visible) locator.hidden=!visible;
    if (!visible) { resetLocator.hidden=true; return; }
    locatorMap??=makeLocatorMap();
    locatorMap();
  }
  showLocator.onchange=syncLocator;
  const warpEffect=get('locator-warp');
  const warpDuration=500;
  let locatorWarp;
  function cancelLocatorWarp() {
    if (!locatorWarp) return;
    cancelAnimationFrame(locatorWarp.frame);
    locatorWarp.animation.cancel();
    locatorWarp=null;
    warpEffect.hidden=true;
  }
  function steadyFlightAfterWarp() {
    clearDestination();
    bird.turn=bird.climb=bird.x=bird.y=bird.rise=bird.approach=0;
    bird.heldSlope=0;
    bird.resumePoint=null;
    bird.boost=0;
    bird.launch=-1;
    bird.launchClimb=null;
    bird.levelAfterLaunch=false;
    bird.steerTime=performance.now();
  }
  function warpToLocatorPoint(point) {
    const altitude=cameraPosition(view).altitude;
    const relocate=()=>{
      if (!view || !data) return;
      remember();
      useCameraPosition();
      [view.lon,view.lat]=point;
      const ground=surfaceHeight(point)||0;
      const floor=landingFloor(point);
      const flying=bird?.state==='flying';
      // A view on the surface needs the standard 2 m eye height.
      // Leave enough clearance for an active flight to keep moving.
      const minimum=flying ? 12 : 2;
      setEyeHeight(Math.max(altitude,floor+minimum)-ground);
      if (!flying) view.warpAltitude={point,altitude};
      if (bird) {
        steadyFlightAfterWarp();
        if (bird.state==='landed' && altitude>floor+2) birdState('ready');
      }
      cameraChanged();
    };
    cancelLocatorWarp();
    stopWheel();
    message('');
    if (reduceMotion.matches) { relocate(); return; }
    warpEffect.hidden=false;
    const animation=warpEffect.animate([
      {opacity:0,transform:'scale(.92)',offset:0},
      {opacity:.45,transform:'scale(1.06)',offset:.25},
      {opacity:1,transform:'scale(1.2)',offset:.5},
      {opacity:.35,transform:'scale(1.36)',offset:.78},
      {opacity:0,transform:'scale(1.5)',offset:1},
    ],{duration:warpDuration,easing:'ease-in-out'});
    const warp=locatorWarp={animation,frame:0,moved:false};
    function advance() {
      if (locatorWarp!==warp) return;
      const time=animation.currentTime ?? 0;
      if (!warp.moved && time>=warpDuration/2) {
        warp.moved=true;
        relocate();
      }
      if (time>=warpDuration || animation.playState==='finished') cancelLocatorWarp();
      else warp.frame=requestAnimationFrame(advance);
    }
    warp.frame=requestAnimationFrame(advance);
  }
  const flightAltitude=get('flight-altitude'), flightSpeed=get('flight-speed');
  function readout() {
    const point=[view.lon,view.lat];
    readPosition(point);
    const agl=eyeHeight();
    const ground=surfaceHeight(point), z=ground+agl;
    syncLocator();
    if (bird) {
      const altitude=readoutHeight(z,true);
      const clearance=readoutHeight(agl,true);
      const landed=bird.state==='landed';
      flightAltitude.firstElementChild.textContent=landed ? viewerMessage('着地　標高{0}',readoutHeight(ground,true)) :
        viewerMessage(locationLabel.parentNode===padReadings ? '地上高 {0}' : '地表から{0}上空',clearance);
      flightAltitude.lastElementChild.textContent=landed ? ''
        : (viewerLocale()==='ja' ? '　' : ' ') + viewerMessage('海抜{0}',altitude);
      // flyStep advances in horizontal km/s, after acceleration and landing flare.
      // Pausing or reaching the map edge stops travel without clearing that momentum.
      const kmh=bird.state==='flying' && !bird.edge ? Math.round(bird.speed*3600) : 0;
      if (bird.displayedKmh!==kmh) {
        flightSpeed.textContent='対地速度 '+format(kmh)+' km/h';
        bird.displayedKmh=kmh;
      }
    }
    if (grid) {
      const x=(view.lon-grid.lon)*grid.kx, y=(view.lat-grid.lat)*KM_LAT;
      const cross=view.radius*.011, probe=[];
      if (view.mode==='orbit' && Number.isFinite(z) && data && columnAt(data,point)) for (const p of [[x,y,ground],[x,y,z],[x-cross,y,z],[x+cross,y,z],[x,y-cross,z],[x,y+cross,z]]) {
        probe.push(...p,1,.84,.54,0,0,0,0,0);
      }
      graphics.upload('probe',probe,'LINES');
    }
  }
  document.addEventListener(viewerLanguageChange,()=>{
    if (dialog.open && view && data) readout();
  });
  async function resolveLocation() {
    locationRequest?.abort();
    const point=[view.lon,view.lat], request=new AbortController();
    locationRequest=request;
    try {
      const name=await municipalityAt(point,request.signal);
      if (request.signal.aborted || !dialog.open) return;
      city=name; cityPoint=point; readout(); refresh();
    } catch { /* Coordinates remain available over water and when lookup fails. */ }
  }
  function refocusTerrain() {
    // A change of DEM or mesh should not move the aircraft vertically.
    // Preserve the flight altitude, subject to the new ground clearance.
    if (!view.warpAltitude && bird && (bird.state==='flying' || (scene?.detailed && bird.state!=='landed')) && Number.isFinite(view.focusHeight)) {
      const ground=surfaceHeight([view.lon,view.lat]) || 0;
      setEyeHeight(Math.max(2,view.focusHeight-ground));
    }
    focusHeight();
    // A finer terrain tile may change either end of the sightline while
    // the finger is still resting on the map.
    if (grab?.ray) dragPhoneGround(grab.ray);
  }
  // Capture only the samplers needed during the synchronous mesh build.
  // Newly exposed ground starts at the previous wider ring's visible height.
  function oldSurface() {
    if (!scene?.detailed || graphics.software) return;
    const samples=scene.bands.slice(0,-1).map(b=>b.terrainHeight);
    return point=>{
      for (const sample of samples) {
        const height=sample(point);
        if (Number.isFinite(height)) return height;
      }
      return NaN;
    };
  }
  function refineTerrain(now) {
    // Drain at most one finished ring per frame. The terrain colour pass,
    // cloud depth pass and CPU ground-contact tests use the same blend.
    const next=scene.bands.find(b=>b.pendingTerrain);
    if (next) {
      next.pendingTerrain=false;
      next.uploadTerrain(next.terrainHeight);
      redraw=true;
    }
    let changed=!!next;
    for (const band of scene.bands) {
      if (!band.remaining) continue;
      band.remaining=1-ease(0,band.duration,now-band.started);
      changed=true;
      if (band.remaining) redraw=true;
      else if (get('amedas').checked && stations) uploadAmedas(band);
    }
    if (changed) {
      borders.invalidateTerrain(); coastline.invalidateTerrain(); places.invalidate();
      refocusTerrain();
      cameraReadoutPending=true;
    }
  }
  // Terrain samplers and photo coordinates can survive several forecasts.
  // Keep them independent of the closures over a specific weather column.
  function footprint({lon,lat,kx,nx,ny,step}) {
    return {lon,lat,kx,nx,ny,step};
  }
  function prepareBand(target,index,weatherGrid,size,weather,inner,previousDem,world=false) {
    const g=footprint(weatherGrid);
    const map=groundMap(g,size);
    // WebGL samples the emergency coast diagram at 256px. Do not allocate
    // another full-size photo canvas just to downsample that diagram.
    const small=!graphics.software && get('map').value==='aerial';
    const fallback=baseImage(g,context.geometry,small ? 256 : size,size);
    const image=document.createElement('canvas');
    image.width=image.height=size;
    const band={grid:weatherGrid,index,map,fallback,image,previousDem,weather,inner,counts:{}};
    target.bands[index]=band;
    const fine=target.detailed && small && !world;
    const elevation=world ? ()=>0 : (point,sea)=>{
      const height=measuredHeight(point,sea,target.detailed && band);
      return height===null ? null : height || 0;
    };
    // Never replace the measured near mesh with the coarse starting mesh
    // while waiting for tiles along the leading edge.
    function uploadTerrain(previous) {
      // Preserve the near and adjoining meshes used for ground contact.
      const distant=lightQuality() && index>=2;
      let subdivisions=graphics.software ? (world ? 80 : index===0 ? 72 : 32)
        : world ? (distant ? 80 : 128) : index===0 ? 144 : distant ? 40 : 64;
      const indexed=!graphics.software;
      const detailed=target.detailed && !world;
      if (detailed) {
        // Leave headroom below the 16-bit index limit, even on the first ring.
        const rings=fine && target.largePhoto ? [248,208,184,160,128] : [224,160,144,128,96];
        subdivisions=indexed ? (rings[index] ?? 64) : (index===0 ? 96 : 40);
      }
      band.subdivisions=subdivisions;
      const detail=detailed ? {sea:target.sea,previous:indexed && previous,
        sun:fine && get('solar').checked ? view.sun : null} : null;
      if (fine) band.terrainSun=detail.sun;
      band.widestSource=index;
      const {vertices,indices,heightAt,morph}=terrainMesh(g,elevation,subdivisions,indexed,detail);
      band.remaining=morph ? 1 : 0;
      if (band.remaining) {
        band.started=performance.now();
        // Let the skyline settle over a longer interval than nearby ground.
        band.duration=fine ? 540+Math.min(4,index)*80 : 540;
      }
      if (index<3) town.invalidateTerrain();
      band.terrainHeight=detailed ? (point,t=band.remaining)=>heightAt(point,t) : heightAt;
      graphics.upload('terrain',vertices,'TRIANGLES',index,indices);
      if (get('amedas').checked && stations) uploadAmedas(band);
    }
    band.uploadTerrain=uploadTerrain;
    if (world) return;
    band.elevation=new AbortController();
    const {dem,ready}=loadElevation(map,band.elevation.signal,band.previousDem,target.elevations,
      target.detailed && index<(fine && target.largePhoto ? 4 : 3) ? 1 : 0);
    band.dem=dem;
    if (band.previousDem?.zoom===dem.zoom) band.previousDem=null;
    ready.then(changed=>{
      if (scene!==target || target.bands[index]!==band || !changed) return;
      if (target.detailed) {
        band.pendingTerrain=true;
        // Revisit missing samples filled from this coarser ring, even if
        // the finer DEM request failed or returned an empty coastal tile.
        for (let i=0;i<index;i++) {
          const inner=target.bands[i];
          if (inner.widestSource>=index) inner.pendingTerrain=true;
        }
        refresh();
        return;
      }
      places.invalidate();
      uploadTerrain();
      borders.invalidateTerrain();
      coastline.invalidateTerrain();
      refocusTerrain();
      if (index===0) {
        readout();
        // A recenter already rebuilds wind. During a phone gesture the
        // settle callback below also checks the final camera height.
        if (bird?.state!=='flying' && !(lightMap() && (settled || scene.windPending))) updateWindCoverage();
      }
      else readPosition();
      refresh();
    });
  }
  // Recenter just the rings crossed during travel. The terrain cutout and
  // outer photo UVs use geographic offsets, so each wider ring can stay put
  // until it no longer contains the *whole* replacement plus overlap.
  const phoneTravelScale=1.8;
  function shiftTerrain() {
    if (!paceUpdates() || !scene || graphics.software || scene.mapStyle!=='aerial') return false;
    const {bands}=scene;
    const ratio=grid.step*(grid.ny-1)/2/detailRadius();
    const scaleLimit=lightMap() ? phoneTravelScale : scene.detailed ? 1.6 : 1.25;
    if (Math.max(ratio,1/ratio)>scaleLimit) return false;
    const kx=kmLongitude(view.lat);
    let limit=1;
    for (;limit<bands.length-1;limit++) {
      const outer=bands[limit].grid,inner=bands[limit-1].grid;
      const x=Math.abs(view.lon-outer.lon)*outer.kx+inner.step*(inner.nx-1)*.5*outer.kx/kx;
      const y=Math.abs(view.lat-outer.lat)*KM_LAT+inner.step*(inner.ny-1)*.5;
      if (x<outer.step*(outer.nx-1)*.46 && y<outer.step*(outer.ny-1)*.46) break;
    }
    if (limit>=bands.length-1) return false;
    const previous=bands.map(({map,image})=>({map,image}));
    const previousHeight=oldSurface();
    for (let i=0;i<limit;i++) {
      const band=bands[i],g=band.grid;
      stopBand(band);
      // Keep the lattice on the same ridges as it scrolls. A fractional
      // cell shift would resample every summit, even on cached terrain.
      let {lon,lat}=view;
      if (scene.detailed) {
        const dx=g.step*(g.nx-1)/band.subdivisions/g.kx;
        const dy=g.step*(g.ny-1)/band.subdivisions/KM_LAT;
        lon=g.lon+Math.round((lon-g.lon)/dx)*dx;
        lat=g.lat+Math.round((lat-g.lat)/dy)*dy;
      }
      const next=volumeGrid(data,lon,lat,g.step*(g.ny-1)/2,g.ny);
      prepareBand(scene,i,next,band.image.width,true,band.inner,band.dem ?? band.previousDem);
    }
    grid=bands[0].grid;
    // Wind uses band zero's origin, with the reach of the widest weather
    // ring. It samples the native field directly and needs no weather mesh.
    const far=bands.at(-2).grid;
    scene.windDomain=volumeGrid(data,grid.lon,grid.lat,far.step*(far.ny-1)/2,3);
    for (let i=0;i<limit;i++) bands[i].uploadTerrain(previousHeight);
    borders.invalidateTerrain(); coastline.invalidateTerrain();
    refocusTerrain(); changeMap(previous,limit);
    places.load(scene);
    // Keep drawing the current wind field at its own geographic origin
    // until the new ground has appeared. Recenter the particles separately.
    for (const id of Object.keys(layers)) {
      if (id==='wind' && flow && layers.wind.on) scene.windPending='ground';
      else if (id!=='clouds') buildLayer(id,limit);
    }
    readout(); refresh();
    return true;
  }
  function nearSize() {
    // A single 4096² RGBA surface is 64 MiB before GPU copies. Reserve it
    // for a large display with room for the previous photograph.
    if (highResolution() && !graphics.software && get('map').value==='aerial' &&
        !phone.matches && graphics.maxTextureSize>=4096 && (navigator.deviceMemory ?? 8)>=8 &&
        canvas.clientWidth*Math.min(devicePixelRatio || 1,2)>=1600) return 4096;
    return !graphics.software && !lightQuality() && (highResolution() || canvas.clientWidth*(devicePixelRatio||1)>700) ? 2048 : 1024;
  }
  function applyQuality() {
    if (!scene) return;
    if (scene.detailed!==highResolution()) {
      rebuild(); showStyle();
      return;
    }
    if (scene.light===lightQuality()) return;
    scene.light=lightQuality();
    const near=scene.bands[0],size=nearSize();
    // Only the photograph changes resolution. Retain the same DEM and
    // geographic footprint, including all the wider imagery requests.
    if (near.image.width!==size) {
      const previous={map:near.map,image:near.image};
      near.map=groundMap(footprint(near.grid),size);
      near.image=document.createElement('canvas');
      near.image.width=near.image.height=size;
      near.composite=near.pressure=null;
      near.fallback=baseImage(near.grid,context.geometry,scene.mapStyle==='aerial' ? 256 : size,size);
      changeMap([previous],1);
    }
    if (!graphics.software) {
      for (const band of scene.bands.slice(2)) band.uploadTerrain();
      borders.invalidateTerrain(); coastline.invalidateTerrain(); places.invalidate();
    }
    buildLayer('wind');
    showStyle(); legend(); refresh();
  }
  function reuseGround() {
    if (!scene || scene.renderer!==graphics || scene.detailed!==highResolution() ||
        scene.light!==lightQuality() || scene.mapStyle!==get('map').value ||
        scene.elevation!==data.elevation || scene.bands[0].image.width!==nearSize() ||
        !scene.surfaceGrid.every((v,i)=>v===data.surfaceGrid[i])) return false;
    grid=scene.bands[0].grid;
    if (needsRecenter(lightMap() ? .40 : .18,lightMap() ? 1.35 : 1.16)) return false;
    scene.windPending=null;
    for (const band of scene.bands) {
      if (!band.weather) continue;
      const {lon,lat,ny,step}=band.grid;
      band.grid=volumeGrid(data,lon,lat,step*(ny-1)/2,ny);
      band.counts={};
      // Contours are the only forecast content baked into the base map.
      band.pressure=null;
      if (get('pressure').checked) {
        band.composite=null;
        paintGround(band);
      }
    }
    grid=scene.bands[0].grid;
    const far=scene.bands.at(-2).grid;
    scene.windDomain=volumeGrid(data,grid.lon,grid.lat,far.step*(far.ny-1)/2,3);
    for (const id of Object.keys(layers)) buildLayer(id);
    readout(); legend(); refresh();
    return true;
  }
  function rebuild(recentering=false) {
    if (!data || !dialog.open) return;
    // Reuse the last measured terrain at the same location while new DEM
    // tiles arrive. Only one previous sampler per band is retained.
    const previousDem=scene?.bands.map(band=>band.dem ?? band.previousDem) ?? [];
    const detailed=highResolution();
    const previousHeight=detailed && oldSurface();
    const sea=detailed ? scene?.sea ?? createSeaMask(context.geometry.coast) : null;
    const elevations=detailed ? scene?.elevations ?? new Map() : null;
    // Preserve geographic coverage across all photo rings, including the
    // middle distance in front of a low flying camera.
    const previousMaps=scene && scene.mapStyle===get('map').value &&
      (scene.mapStyle==='aerial' || (bird && scene.mapStyle!=='simple'))
      ? scene.bands.map(({map,image})=>({map,image})) : [];
    stopGround();
    graphics.clear();
    const nearRadius=detailRadius();
    grid=volumeGrid(data,view.lon,view.lat,nearRadius);
    const size=nearSize();
    const target={bands:[],light:lightQuality(),detailed,sea,elevations,largePhoto:size>2048,
      renderer:graphics,surfaceGrid:data.surfaceGrid,elevation:data.elevation};
    scene=target;
    borders.invalidateTerrain();
    coastline.invalidateTerrain();
    function addBand(g,size,weather,inner,world=false) {
      const index=target.bands.length;
      prepareBand(target,index,g,size,weather,inner,previousDem[index],world);
    }
    addBand(grid,size,true);
    // Concentric maps cover the near field at street resolution and the
    // distance at regional resolution. A full sphere fills the far horizon.
    let previous=grid;
    // At steep relief, the usual jump from 4x to 16x leaves a visibly
    // angular skyline. Keep doubling through the middle distance.
    const intermediate=get('map').value==='aerial' && !graphics.software;
    const doubleUntil=detailed && !graphics.software ? 16 : 4;
    for (let scale=intermediate ? 2 : 4;nearRadius*scale<3500;scale*=scale<doubleUntil ? 2 : 4) {
      const radius=nearRadius*scale;
      const g=volumeGrid(data,grid.lon,grid.lat,radius,17);
      addBand(g,detailed && scale===2 ? 2048 : 1024,true,[previous.step*(previous.nx-1)/2,previous.step*(previous.ny-1)/2]);
      previous=g;
    }
    // Cover the remaining model domain even when the next LOD is very broad.
    if (previous.step*(previous.ny-1)/2<3500) {
      const g=volumeGrid(data,grid.lon,grid.lat,4500,25);
      addBand(g,1024,true,[previous.step*(previous.nx-1)/2,previous.step*(previous.ny-1)/2]);
    }
    addBand({lon:0,lat:0,kx:KM_LAT,nx:65,ny:33,step:360*KM_LAT/64},512,false,null,true);
    target.windDomain=target.bands.at(-2).grid;
    // Populate all samplers before the first mesh, so missing near samples
    // can use actual wider terrain instead of the forecast model elevation.
    for (const band of target.bands) band.uploadTerrain(previousHeight);
    graphics.upload('sun',[0,0,0,1,.9,.64,0,0,0,0,0],'POINTS');
    refocusTerrain();changeMap(previousMaps);
    previousMaps.length=0;
    places.load(target);
    for (const id of Object.keys(layers)) {
      if (id==='wind' && recentering && lightMap() && !graphics.software && layers.wind.on && flow) {
        // As with a partial shift, keep the existing trails at their own
        // geographic origin and rebuild wind on the frame after the terrain.
        target.windPending='ground';
        paintWind();
      } else buildLayer(id);
    }
    readout(); legend(); refresh();
  }
  function inForecast(lon,lat) {
    if (!data || !Number.isFinite(lon+lat)) return false;
    const [west,south,dx,dy,nx,ny]=data.surfaceGrid;
    return lon>=west && lon<=west+dx*(nx-1) && lat>=south && lat<=south+dy*(ny-1);
  }
  function keepViewInBounds() {
    const bounds=data?.surfaceGrid;
    if (bounds) {
      view.lon=clamp(view.lon,bounds[0],bounds[0]+bounds[2]*(bounds[4]-1));
      view.lat=clamp(view.lat,bounds[1],bounds[1]+bounds[3]*(bounds[5]-1));
    }
  }
  function detailRadius() {
    // At cruise speed, keep a few seconds of ground in the detailed grid.
    const travel=bird && highResolution() ? bird.speed*2.2 : bird?.state==='flying' ? bird.speed*2.8 : 0;
    return Math.max(view.radius*1.42,travel);
  }
  function needsRecenter(drift,scaleChange) {
    if (!grid) return false;
    const radius=grid.step*(grid.ny-1)/2;
    const scale=radius/detailRadius();
    const shift=Math.max(Math.abs((grid.lon-view.lon)*grid.kx),Math.abs((grid.lat-view.lat)*KM_LAT));
    return shift>radius*drift || Math.max(scale,1/scale)>scaleChange;
  }
  function trackMotion() {
    const now=performance.now(),height=eyeHeight(),prior=lastPose;
    lastPose={now,height,lon:view.lon,lat:view.lat,yaw:view.yaw,pitch:view.pitch};
    const distance=prior ? surfaceCourse(prior.lon,prior.lat,view.lon,view.lat,earthRadius).distance : 0;
    const shift=prior && (distance>Math.max(.0003,levelStep(height)*.04) ||
      Math.abs(Math.log(height/prior.height))>.045 || Math.hypot(prior.yaw-view.yaw,prior.pitch-view.pitch)>.055);
    if (!(transition || (bird?.state==='flying' && bird.speed>.22) || (shift && now-prior.now<140))) return;
    fastMotion=true;
    clearTimeout(motionTimer);
    motionTimer=setTimeout(()=>{
      fastMotion=false;
      if (!dialog.open || !scene) return;
      imagery.cancelPrefetch();
      scene.bands[0].ahead=false;
      refresh();
    },195);
  }
  function prefetchFlight() {
    const near=scene?.bands[0];
    if (!near || scene.mapStyle!=='aerial' || near.ahead || !near.imagery || !AbortSignal.any ||
        !needsRecenter(scene.detailed ? .10 : .16,Infinity)) return;
    const radius=grid.step*(grid.ny-1)/2;
    let lon,lat;
    if (bird) {
      if (bird.edge || bird.speed<.1 || Math.abs(bird.turn)>.3) return;
      [lon,lat]=offsetPoint(0,Math.min(radius*(scene.detailed ? .64 : .44),bird.speed*(scene.detailed ? 1.45 : 1.1)),true);
    } else {
      const {bearing,distance}=surfaceCourse(grid.lon,grid.lat,view.lon,view.lat,earthRadius);
      if (!distance || distance>radius) return;
      [lon,lat]=surfaceOffset(view.lon,view.lat,Math.sin(bearing)*radius*.44,Math.cos(bearing)*radius*.44,earthRadius);
    }
    if (!inForecast(lon,lat)) return;
    const map=groundMap({nx:grid.nx,ny:grid.ny,step:grid.step,kx:kmLongitude(lat),lon,lat},near.image.width);
    near.ahead=true;
    void imagery.prefetch(map,scene.mapStyle,near.imagery.signal,scene.elevations,near.map,view.yaw,view).catch(()=>{ /* Optional look-ahead. */ });
  }
  function updateCameraReadout() {
    updateSun(); mapStatus();
    scaleLabel();
    readout();
  }
  function cameraChanged() {
    if (!view) return;
    keepViewInBounds();
    const eye=view.mode==='eye';
    if (eye) view.radius=Math.min(2250,eyeScale()/view.lens);
    view.radius=clamp(view.radius,minRadius,maxRadius());
    view.pitch=eye || view.pullback ? clamp(view.pitch,-Math.PI/2,Math.PI/2) : clamp(view.pitch,.13,Math.PI/2);
    const factor=Number(get('relief').value);
    view.exaggeration=eye ? reliefAt(eyeHeight(),factor) : factor;
    trackMotion();
    focusHeight();
    cameraReadoutPending=true;
    refresh();
    // A vertical takeoff keeps the same ground footprint. Resize the
    // detailed mesh once the climb ends, when forward flight can resume.
    if (bird?.launchClimb && bird.state==='flying') return;
    // During a continuous gesture, refresh coverage before the detailed map is left behind.
    const outsideDetail=()=>bird?.state==='flying' ? needsRecenter(.46,1.8) :
      lightMap() ? needsRecenter(.40,phoneTravelScale) : needsRecenter(.18,1.16);
    if ((fastMotion || bird?.state==='flying') && !recenterTimer) prefetchFlight();
    if (!recenterTimer && outsideDetail()) {
      const original=grid;
      recenterTimer=setTimeout(()=>{
        recenterTimer=0;
        if (dialog.open && grid===original && outsideDetail() && !shiftTerrain()) rebuild(true);
      },180);
    }
    clearTimeout(settled); settled=0;
    if (bird?.state==='flying') return;
    settled=setTimeout(()=>{
      settled=0;
      if (!dialog.open || bird?.state==='flying') return;
      updateCoastDetail();
      // Let a pinch cross intermediate zoom levels without rebuilding every
      // band. Once the camera stops, fit the terrain to the final altitude.
      if (lightMap() && needsRecenter(Infinity,1.35)) rebuild(true);
      else updateWindCoverage();
      if (!cityPoint || cityPoint[0]!==view.lon || cityPoint[1]!==view.lat) resolveLocation();
    },220);
  }
  function dragOffset(dx,dy) {
    if (view.mode==='eye') {
      const scale=flightScale();
      return [-dx*scale,dy*scale];
    }
    const scale=view.radius*1.6/Math.max(100,canvas.clientHeight);
    return [-dx*scale,dy*scale/Math.max(.38,Math.sin(view.pitch))];
  }
  function pan(dx,dy) {
    move(...dragOffset(dx,dy));
  }
  function offsetPoint(right,forward,midpoint=false) {
    const east=right*Math.cos(view.yaw)-forward*Math.sin(view.yaw);
    const north=right*Math.sin(view.yaw)+forward*Math.cos(view.yaw);
    return [view.lon+east/kmLongitude(view.lat+(midpoint ? north/(2*KM_LAT) : 0)),view.lat+north/KM_LAT];
  }
  function move(right,forward,midpoint=false) {
    [view.lon,view.lat]=offsetPoint(right,forward,midpoint);
  }
  // Turn in place instead of swinging the camera around a distant target.
  function useCameraPosition() {
    if (view.mode==='eye') return;
    const {point,altitude}=cameraPosition(view);
    [view.lon,view.lat]=point;
    keepViewInBounds();
    view.mode='eye';
    view.pullback=null;
    view.distance=0;
    setEyeHeight(altitude-(surfaceHeight([view.lon,view.lat]) || 0));
  }
  // Follow the same path as the camera, including the transition through
  // the overview target. A flat horizon pick can miss an intervening ridge.
  function groundRange(limit,sign,horizontal,vertical,base) {
    function clearance(range) {
      const offset=sign*range-view.distance;
      if (offset<0 && view.mode==='orbit') {
        const {altitude,point}=cameraPosition({...view,distance:-offset});
        return altitude-(surfaceHeight(point) || 0);
      }
      const point=offsetPoint(0,offset*horizontal,true);
      return base-offset*vertical*1000-(surfaceHeight(point) || 0);
    }
    let lo=0;
    for (let i=1;i<=40;i++) {
      // More samples near the eye, where precision matters most.
      let hi=limit*(i/40)**2;
      if (clearance(hi)>0) { lo=hi; continue; }
      for (let j=0;j<12;j++) {
        const mid=(lo+hi)/2;
        if (clearance(mid)>0) lo=mid;
        else hi=mid;
      }
      return lo;
    }
    return limit;
  }
  function travelAlongView(ticks) {
    useCameraPosition();
    const height=eyeHeight(),ground=surfaceHeight([view.lon,view.lat]) || 0;
    const sign=Math.sign(ticks),horizontal=Math.cos(view.pitch),vertical=Math.sin(view.pitch)/view.exaggeration;
    const {km,fraction}=travelLimit(height,ticks,view.pitch,view.exaggeration);
    const distance=sign*(horizontal<1e-8 ? km :
      fraction*groundRange(km/fraction,sign,horizontal,vertical,ground+height));
    move(0,distance*horizontal,true);
    keepViewInBounds();
    const nextGround=surfaceHeight([view.lon,view.lat]) || 0;
    setEyeHeight(ground+height-nextGround-distance*vertical*1000);
    if (view.pitch>0 && ticks<0) keepEarthVisible();
    cameraChanged();
  }
  function keepEarthVisible() {
    const scale=reliefAt(eyeHeight(),Number(get('relief').value));
    view.pitch=Math.max(view.pitch,lookLimit(eyeHeight(),scale,earthRadius));
  }
  function screenRay(clientX,clientY,lens=view.lens) {
    const rect=canvas.getBoundingClientRect();
    const h=(2*(clientX-rect.left)-rect.width)/rect.height/lens;
    const v=(1-2*(clientY-rect.top)/rect.height)/lens;
    return {h,v};
  }
  function groundPoint(clientX,clientY,elevation=surfaceHeight) {
    if (!data) return null;
    const {h,v}=screenRay(clientX,clientY);
    return groundIntersection(view,h,v,elevation);
  }
  function startGrab(e,x,y) {
    const id=e.pointerId;
    if (cameraHeight()>=200000) return {id,globe:true,point:groundPoint(x,y,()=>0)};
    if (phone.matches && e.pointerType==='touch') {
      // Keep the familiar overhead pan, also used when there is no surface
      // under the finger. For oblique views pick the first visible hillside
      // or sea surface once, before the camera starts moving.
      const height=eyeHeight();
      const tilt=Math.max(.5,Math.abs(Math.sin(view.pitch)));
      const depth=view.distance+height*view.exaggeration/(1000*tilt);
      const minimum=view.mode==='eye' ? Math.max(.005,levelStep(height)*2) : view.radius;
      const span=clamp(2*depth/view.lens,minimum,8*view.radius);
      const point=view.mode==='eye' && view.pitch<Math.PI/2
        ? flightPoint(flightRay(x,y)) : null;
      return {id,point,phoneScale:1.5*span/Math.max(1,canvas.clientHeight)};
    }
    const point=groundPoint(x,y,renderedHeight);
    const height=point ? renderedHeight(point) : NaN;
    return {id,point:Number.isFinite(height) ? point : null,height};
  }
  function flightScale() {
    // Sky drags have no ground anchor. Keep them usable at low altitude
    // without multiplying their speed by vertical relief.
    const h=eyeHeight();
    return Math.max(.005,2.8*levelStep(h))/Math.max(1,canvas.clientHeight);
  }
  function dragPhoneGround({h,v}) {
    const [lon,lat]=grab.point;
    const height=renderedHeight(grab.point);
    if (!Number.isFinite(height)) return false;
    const anchor={lon,lat,kx:KM_LAT};
    const elevation=()=>height;
    let bestLon=view.lon,bestLat=view.lat,bestError=Infinity;
    let lower=-Infinity,upper=Infinity;
    const focal=view.lens*canvas.clientHeight/2;
    // Translation along the line of sight can be much larger than the local
    // map scale. Measure convergence on screen, not in kilometres.
    for (let pass=0;pass<10;pass++) {
      const trial=view.focusHeight;
      const hit=groundIntersection(view,h,v,elevation);
      if (!hit) break;
      view.lon+=lon-hit[0];
      view.lat+=lat-hit[1];
      keepViewInBounds();
      focusHeight();
      const p=camera(view,1,1).transform(anchor,0,0,height);
      if (p.depth<=view.near) break;
      const error=Math.hypot(p.right/p.depth-h,p.up/p.depth-v);
      if (error<bestError) {
        bestError=error;
        bestLon=view.lon; bestLat=view.lat;
        if (error*focal<.25) return true;
      }
      // At constant clearance the eye rises and falls over terrain. Bisect
      // once two trial heights straddle the solution on a slope.
      if (view.focusHeight>trial) lower=trial;
      if (view.focusHeight<trial) upper=trial;
      if (Number.isFinite(lower) && Number.isFinite(upper)) view.focusHeight=(lower+upper)/2;
    }
    view.lon=bestLon; view.lat=bestLat;
    focusHeight();
    return Number.isFinite(bestError);
  }
  function dragGround(x,y,dx,dy) {
    const elevation=()=>grab.height;
    const before=[view.lon,view.lat];
    // Close to the horizon a small drag can move the ray intersection
    // by tens of kilometres. Let the camera-relative drag take over there.
    const groundScale=eyeHeight()*view.exaggeration/1000/view.lens/Math.max(1,canvas.clientHeight);
    const limit=6*Math.max(Math.hypot(...dragOffset(dx,dy)),groundScale*Math.hypot(dx,dy));
    // Reproject after moving the camera's local frame to retain the grab point.
    for (let pass=0;pass<3;pass++) {
      const point=groundPoint(x,y,elevation);
      const lon=point && view.lon+grab.point[0]-point[0];
      const lat=point && view.lat+grab.point[1]-point[1];
      if (!point || Math.hypot((lon-before[0])*kmLongitude(before[1]),(lat-before[1])*KM_LAT)>limit) {
        [view.lon,view.lat]=before;
        focusHeight();
        return false;
      }
      view.lon=lon;
      view.lat=lat;
      keepViewInBounds();
      focusHeight();
    }
    return true;
  }
  // Bound queued travel without dropping consecutive wheel detents.
  const wheelBurst=5;
  let wheelMotion, wheelFrame=0, wheelAt=-Infinity, wheelSign=0, burst=0;
  function stopWheel() {
    cancelAnimationFrame(transition);
    transition=0;
    cancelAnimationFrame(wheelFrame);
    wheelFrame=0;
    wheelMotion=null;
    wheelAt=-Infinity;
    wheelSign=burst=0;
  }
  function advanceWheel(now) {
    wheelFrame=0;
    if (!dialog.open || document.hidden || !wheelMotion) { stopWheel(); return; }
    const motion=wheelMotion;
    const dt=clamp(now-motion.last,0,motion.remaining);
    const step=motion.amount*dt/motion.remaining;
    motion.amount-=step;
    motion.remaining-=dt;
    motion.last=now;
    if (step) travelAlongView(step);
    if (motion.remaining>0) wheelFrame=requestAnimationFrame(advanceWheel);
    else wheelMotion=null;
  }
  const birdButton=get('bird'), birdModel=get('bird-model'), birdStatus=get('bird-status');
  const flightState=get('flight-state');
  const flightModes=get('flight-modes'), avatar=get('avatar');
  const flightPad=get('flight-pad'),stick=get('stick'),flightAction=get('flight-action');
  const tabletAction=get('tablet-action');
  const speedNames=['低速','標準','高速'];
  // Ramp time is for a full throw from neutral. Pitch limits are in degrees/s.
  const responses=[
    {label:'速め', ramp:0, pitchRate:30, follow:6},
    {label:'標準', ramp:2, power:1.5, brake:3, pitchRate:12, follow:4},
    {label:'遅め', ramp:4, power:2, brake:2, pitchRate:5, follow:2.5},
  ];
  const limitNames=['小','標準','最大'];
  const turnRates=[18/deg,30/deg,1.12];
  const pitchLimits=[50/deg,60/deg,1.26];
  const optionsPanel=get('flight-options'), pauseMenu=get('flight-pause');
  const throttle=get('throttle'),quickSpeed=get('quick-speed');
  const presets=optionsPanel.querySelectorAll('[data-speed]');
  const flightKey='weather-model-3d-viewer.flight-controls';
  // Keep the original stored speeds 0, 1, 2 as the three exact anchors.
  const flightOptions={speed:1,response:1,turn:1,pitch:1};
  const optionNames=Object.keys(flightOptions);
  function validOption(name,value) {
    return Number.isFinite(value) && value>=0 && value<=2 &&
      (name==='speed' ? value===Math.round(value*50)/50 : Number.isInteger(value));
  }
  try {
    const saved=JSON.parse(window.localStorage.getItem(flightKey));
    for (const name of optionNames) {
      if (validOption(name,saved?.[name])) flightOptions[name]=saved[name];
    }
  } catch { /* Storage is unavailable or the saved preferences are invalid. */ }
  function showFlightOptions() {
    for (const input of optionsPanel.querySelectorAll('input[type="radio"]')) {
      input.checked=Number(input.value)===flightOptions[input.name];
    }
    get('response').textContent=responses[flightOptions.response].label;
    get('turn-mode').textContent=limitNames[flightOptions.turn];
    get('pitch-mode').textContent=limitNames[flightOptions.pitch];
    showFlightSpeed();
  }
  let saveTimer;
  function saveFlightOptions() {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer=0;
    try { window.localStorage.setItem(flightKey,JSON.stringify(flightOptions)); }
    catch { /* Keep all four choices for this page. */ }
  }
  window.addEventListener('pagehide',saveFlightOptions);
  function setFlightOption(name,value) {
    if (!bird || !optionNames.includes(name) || !validOption(name,value) || flightOptions[name]===value) return;
    flightOptions[name]=value;
    if (name==='speed') showFlightSpeed();
    else showFlightOptions();
    clearTimeout(saveTimer);
    saveTimer=setTimeout(saveFlightOptions,160);
  }
  optionsPanel.onchange=e=>{
    if (e.target.type==='radio') setFlightOption(e.target.name,Number(e.target.value));
  };
  for (const slider of [throttle,quickSpeed]) {
    slider.oninput=()=>setFlightOption('speed',Number(slider.value)/50);
  }
  for (const button of presets) {
    button.onclick=()=>setFlightOption('speed',Number(button.dataset.speed)/50);
  }
  function showFlightSpeed() {
    const position=Math.round(flightOptions.speed*50);
    const percent=position+'%';
    const label=speedNames[flightOptions.speed];
    const reading=label ? label+' '+percent : percent;
    get('bird-speed').textContent=get('throttle-value').textContent=reading;
    get('quick-value').textContent=percent;
    flightModes.style.setProperty('--speed',percent);
    for (const slider of [throttle,quickSpeed]) {
      slider.value=position;
      slider.setAttribute('aria-valuetext',reading);
    }
    for (const button of presets) button.setAttribute('aria-pressed',String(Number(button.dataset.speed)===position));
  }
  let renderModel;
  function ease(start,end,value) {
    const t=clamp((value-start)/(end-start),0,1);
    return t*t*(3-2*t);
  }
  avatar.onchange=()=>{
    if (!bird) return;
    bird.last=0;
    refresh();
  };
  const mapLabel=canvas.getAttribute('aria-label');
  const marker=get('destination'), lockPanel=get('lock'), lockStatus=get('lock-status');
  const lockRange=get('lock-range'), lockGuide=get('lock-guide');
  let lockTimer;
  function showLockStatus(text) {
    clearTimeout(lockTimer);
    lockStatus.textContent=text;
    lockRange.textContent='';
    lockPanel.hidden=!text;
    lockGuide.textContent=bird?.destination ? 'ロックオン解除' : '地点にロックオン';
    if (text && !bird?.destination) lockTimer=setTimeout(()=>{lockPanel.hidden=true;},2000);
  }
  function clearDestination(text='') {
    if (bird) bird.destination=null;
    marker.hidden=true;
    showLockStatus(text);
  }
  function releaseDestination(text) {
    clearDestination(text);
    // Wait for fresh pointer input instead of steering at the release click.
    bird.turn=bird.climb=bird.x=bird.y=0;
    bird.heldSlope=null;
    bird.resumePoint=bird.lastPointer;
  }
  function destinationCourse(point) {
    const east=(point[0]-view.lon)*kmLongitude((point[1]+view.lat)/2);
    const north=(point[1]-view.lat)*KM_LAT;
    const angle=view.yaw+Math.atan2(east,north);
    return {distance:Math.hypot(east,north),error:Math.atan2(Math.sin(angle),Math.cos(angle))};
  }
  // Remember the view at first contact, but skip the terrain search for
  // drags and long presses. The camera may travel far before finger-up.
  function flightRay(clientX,clientY) {
    const frame=bird?.displayedView ?? view;
    const {h,v}=screenRay(clientX,clientY,frame.lens);
    const cp=Math.cos(frame.pitch),sp=Math.sin(frame.pitch),forward=cp+v*sp;
    return {...frame,yaw:frame.yaw-Math.atan2(h,forward),
      pitch:Math.atan2(sp-v*cp,Math.hypot(h,forward))};
  }
  function flightPoint(ray) {
    if (!data) return null;
    // A ray can cross a nearby ridge before reaching the distant plain.
    function hit(distance) {
      ray.distance=-distance;
      const {point,altitude}=cameraPosition(ray);
      return altitude<=renderedHeight(point) ? point : null;
    }
    // Sample most closely near the eye and refine the first crossing.
    let near=0;
    for (let far=ray.near;far<earthRadius;far=far*1.025+.002) {
      let point=hit(far);
      if (!point) { near=far; continue; }
      for (let i=0;i<20 && far-near>.00001;i++) {
        const middle=(near+far)/2, candidate=hit(middle);
        if (candidate) { far=middle; point=candidate; }
        else near=middle;
      }
      return point;
    }
    return null;
  }
  function toggleDestination(e,point) {
    bird.lastPointer={x:e.clientX,y:e.clientY};
    if (bird.destination) {
      releaseDestination('ロックオン解除');
      return;
    }
    if (!point) {
      showLockStatus(bird.touch ? '地表や海面をタップしてください' : '地表や海面をクリックしてください');
      return;
    }
    const [west,south,dx,dy,nx,ny]=data.surfaceGrid;
    if (point[0]<west || point[0]>west+dx*(nx-1) || point[1]<south || point[1]>south+dy*(ny-1) ||
        !Number.isFinite(renderedHeight(point))) {
      showLockStatus('予報範囲内の地点を選んでください');
      return;
    }
    bird.destination={point,range:destinationCourse(point).distance};
    bird.edge=false;
    birdStatus.textContent='';
    bird.boost=0;
    bird.x=bird.y=bird.turn=bird.climb=bird.approach=0;
    bird.heldSlope=bird.resumePoint=null;
    bird.levelAfterLaunch=false;
    bird.steerTime=performance.now();
    if (bird.state!=='flying') birdState('flying');
    else updateFlightState();
    showLockStatus(lockMessage());
    refresh();
  }
  function lockMessage() {
    if (bird.touch && bird.state==='paused') return '目的地を保持中';
    return bird.touch ? 'ロックオン中（タップで解除）' : 'ロックオン中';
  }
  function drawDestination() {
    const {point}=bird.destination;
    const width=canvas.clientWidth, height=canvas.clientHeight;
    const projection=camera(view,width,height);
    const p=projection.transform({lon:point[0],lat:point[1],kx:KM_LAT},0,0,renderedHeight(point)||0);
    const pos=projection.screen(p);
    marker.hidden=!(p.depth>view.near && pos.x>=0 && pos.x<=width && pos.y>=0 && pos.y<=height);
    if (!marker.hidden) marker.style.transform='translate('+pos.x+'px,'+pos.y+'px)';
    const km=Math.hypot(destinationCourse(point).distance,
      (view.focusHeight-landingFloor(point)-2)/1000);
    const value='残り '+(km<1 ? Math.ceil(km*1000)+' m' : km.toFixed(1)+' km');
    if (lockRange.textContent!==value) lockRange.textContent=value;
  }

  function displaySettingsOpen() {
    return dialog.dataset.flightSettings!==undefined;
  }
  // Both touch layouts share the pad. Only compact screens swap it for settings.
  const touchControls=matchMedia('(any-pointer: coarse)');
  const compactControls=matchMedia('(any-pointer: coarse) and (max-width: 720px), (any-pointer: coarse) and (max-height: 520px)');
  // Move the live values themselves so the map and pad never duplicate them.
  const padReadings=get('flight-readings'), locationLabel=get('location');
  function placeFlightReadings() {
    const byPad=bird && compactControls.matches && !displaySettingsOpen();
    if (Boolean(byPad)===(locationLabel.parentNode===padReadings)) return;
    if (byPad) padReadings.append(locationLabel,flightAltitude,flightSpeed);
    else flightModes.before(locationLabel,flightAltitude,flightSpeed);
    cameraReadoutPending=true;
    refresh();
  }
  function updateFlightState() {
    placeFlightReadings();
    if (bird.destination) lockStatus.textContent=lockMessage();
    if (!touchControls.matches) return;
    let label, hint='';
    if (displaySettingsOpen()) {
      label=bird.state==='paused' ? '一時停止中' : '表示設定中';
      hint=bird.state==='paused' ? '「操縦に戻る」で再開' : '「操縦に戻る」で操作';
    } else if (bird.state==='ready') {
      label='待機中';
      hint='パッドで出発・地図タップでロックオン';
    } else if (bird.state==='paused') {
      label='一時停止中';
      hint=pauseMenu.open ? '操縦設定' : '地図をタップして再開';
    } else if (bird.state==='landed') {
      label='着地';
      hint='地図をタップして離陸';
    } else if (bird.edge) {
      label='予報範囲の端';
      hint='内側へ旋回してください';
    } else {
      label='飛行中';
    }
    flightState.toggleAttribute('data-edge',bird.edge);
    flightState.firstElementChild.textContent=label;
    flightState.lastElementChild.textContent=hint;
  }
  function syncFlightLayout() {
    if (!compactControls.matches) delete dialog.dataset.flightSettings;
    if (bird) updateFlightState();
  }
  compactControls.addEventListener('change',syncFlightLayout);
  touchControls.addEventListener('change',syncFlightLayout);
  function birdState(state) {
    bird.state=dialog.dataset.bird=state;
    stick.disabled=state==='landed';
    if (state==='landed') clearDestination();
    if (state!=='flying') {
      imagery.cancelPrefetch();
      bird.contact=bird.tapStart=bird.resumePoint=null;
      bird.wheel=null;
      centerPad();
    }
    for (const action of [flightAction,tabletAction]) {
      action.textContent=state==='landed' ? '離陸' : '操縦設定';
      if (state==='landed') action.removeAttribute('aria-haspopup');
      else action.setAttribute('aria-haspopup','dialog');
    }
    birdStatus.textContent={
      ready:bird.touch ? '地図をタップして目的地を指定' : '地図にマウスを移動して飛行開始',
      flying:'',
      paused:bird.touch ? '一時停止中 · 地図をタップして再開' : '一時停止中 · 地図に戻ると再開',
      landed:bird.touch ? '着地 · タップで離陸' : '着地 · 左クリックで離陸',
    }[state];
    bird.edge=false;
    updateFlightState();
    bird.steerTime=performance.now();
    bird.last=0;
    refresh();
  }
  function toggleBird(active,closing=false) {
    closeFlightMenu();
    clearDestination();
    saveFlightOptions();
    stopWheel();
    centerPad();
    delete dialog.dataset.flightSettings;
    delete dialog.dataset.direct;
    clearMapPointers();
    birdButton.setAttribute('aria-pressed',String(active));
    birdButton.textContent=active ? '飛行を終了' : '飛行モード';
    birdModel.hidden=true;
    birdStatus.hidden=get('bird-help').hidden=!active;
    flightModes.hidden=optionsPanel.hidden=flightAltitude.hidden=flightSpeed.hidden=!active;
    canvas.setAttribute('aria-label',active ? '飛行モード。マウスまたは操縦パッドの上で上昇、下で下降、左右で旋回。ホイールを前に回すと加速、手前に回すと減速。地図を左クリックまたは指やペンでタップしてロックオン。もう一度同じ操作で解除。右クリックかスマホ・タブレットの操縦設定ボタンで一時停止・操縦設定。着地後は左クリックかタップで離陸。Escで終了。' : mapLabel);
    if (active) {
      remember();
      const high=view.mode==='eye' ? 20000 : 1500;
      useCameraPosition();
      view.lens=initialView.lens;
      view.pitch=.17;
      setEyeHeight(clamp(eyeHeight(),12,high));
      bird={phase:0,effort:0,turn:0,bank:0,climb:0,x:0,y:0,fold:0,boost:0,gust:0,wind:0,sampleIn:0,speed:0,
        rise:0,heldSlope:null,flightAngle:0,pitchLag:0,diveBlend:0,flare:0,
        approach:0,landing:-1,launch:-1,queued:false,
        touch:matchMedia('(pointer: coarse)').matches};
      birdState('ready');
      showFlightOptions();
    } else {
      imagery.cancelPrefetch();
      layers.rain.flight=null;
      bird=null;
      delete dialog.dataset.bird;
      placeFlightReadings();
    }
    syncLocator();
    if (!closing) {
      cameraChanged();
      const before=scene;
      applyQuality();
      if (scene===before) buildLayer('rain');
    }
  }
  birdButton.onclick=()=>toggleBird(!bird);
  // Share one set of controls and preferences between the sidebar and modal.
  function openFlightMenu() {
    if (!bird || bird.state==='landed' || pauseMenu.open || displaySettingsOpen()) return;
    if (bird.state!=='paused') {
      birdState('paused');
      cameraChanged();
    }
    if (!bird.destination) holdCourse();
    get('pause-options').append(optionsPanel);
    pauseMenu.showModal();
    updateFlightState();
  }
  function closeFlightMenu() {
    if (!pauseMenu.open) return;
    pauseMenu.close();
    get('quality').before(optionsPanel);
  }
  function resumeFlight(e) {
    if (!bird || !pauseMenu.open) return;
    closeFlightMenu();
    // Keep the course until a deliberate motion, even if the pointer is
    // still over the former button position after dismissing the dialog.
    if (e?.detail && !bird.touch) bird.resumePoint={x:e.clientX,y:e.clientY};
    birdState('flying');
  }
  get('resume').onclick=resumeFlight;
  pauseMenu.oncancel=e=>{ e.preventDefault(); resumeFlight(); };
  window.addEventListener('keydown',e=>{
    if (!bird || e.key!=='Escape') return;
    e.preventDefault();
    if (e.repeat) return;
    if (pauseMenu.open) resumeFlight();
    else toggleBird(false);
  });
  // A pen tip acts like a finger. Hover must never initiate flight.
  function directPointer(e) {
    return e.pointerType==='touch' || e.pointerType==='pen';
  }
  function flightInput(direct) {
    if (bird.touch===direct) return;
    bird.touch=direct;
    if (direct) dialog.dataset.direct='';
    else delete dialog.dataset.direct;
  }
  function pauseBird() {
    if (!bird) return;
    bird.contact=bird.tapStart=null;
    if (bird.state==='flying') { birdState('paused'); cameraChanged(); }
  }
  canvas.addEventListener('pointerleave',e=>{
    if (directPointer(e) || bird?.state!=='flying' || bird.contact!=null) return;
    bird.tapStart=null;
    if (!bird.destination && !pauseMenu.open && !displaySettingsOpen()) steerAt(e.clientX,e.clientY,true);
  });
  function cancelFlightContact(e) {
    if (!bird || padPointer!==null || (directPointer(e) && bird.contact!==e.pointerId)) return;
    if (!bird.destination && directPointer(e)) holdCourse();
    pauseBird();
  }
  canvas.addEventListener('pointercancel',cancelFlightContact);
  canvas.addEventListener('lostpointercapture',e=>{
    if (bird?.contact===e.pointerId) cancelFlightContact(e);
  });
  window.addEventListener('blur',pauseBird);
  function resumeLockedFlight() {
    // A tab change affects visibility, while an app switch may only change focus.
    if (!document.hidden && document.hasFocus() && bird?.state==='paused' &&
        bird.destination && !pauseMenu.open && !displaySettingsOpen()) resumeCourse();
  }
  window.addEventListener('focus',resumeLockedFlight);
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) pauseBird();
    else resumeLockedFlight();
  });
  function steer(x,y,mouse=false) {
    if (pauseMenu.open) return;
    const radius=Math.hypot(x,y);
    if (!bird.x && !bird.y) bird.steerTime=performance.now();
    bird.levelAfterLaunch=false;
    bird.heldSlope=null;
    // Only touch input needs a buffer for finger placement. Mouse response
    // timing is handled separately by advanceSteering, even near the centre.
    const zone=mouse ? 0 : .08;
    // Allow full deflection a little inside the canvas or pad edge.
    const strength=clamp((radius-zone)/(.94-zone),0,1)**1.12;
    bird.x=radius ? x/radius*strength : 0;
    bird.y=radius ? y/radius*strength : 0;
    // Soften fine mouse corrections without coupling yaw to the pitch curve.
    // Keep a nonzero slope at neutral and full travel at either vertical edge.
    if (mouse) bird.y*=.25+.75*Math.abs(bird.y);
    if (bird.state!=='flying') birdState('flying');
  }
  function holdCourse() {
    // Stop yaw immediately. Keep the actual rise per horizontal kilometre
    // from the last frame, not the stick input or a fixed vertical speed.
    bird.turn=bird.x=bird.y=0;
    if (bird.boost || bird.state==='landed' || bird.heldSlope!==null) return;
    bird.heldSlope=bird.speed ? bird.rise/bird.speed : 0;
  }
  function levelFlight() {
    if (!bird || pauseMenu.open || displaySettingsOpen() || bird.state==='landed') return;
    if (bird.destination) releaseDestination('ロックオン解除');
    // Finish the automatic lift away from the ground before levelling.
    if (bird.boost) { bird.levelAfterLaunch=true; return; }
    bird.levelAfterLaunch=false;
    bird.turn=bird.x=bird.y=bird.climb=bird.rise=bird.approach=0;
    bird.heldSlope=0;
    view.pitch=0;
    if (bird.state!=='flying') birdState('flying');
    cameraChanged();
  }
  let padPointer=null,padTap=null;
  function centerPad(e) {
    if (padPointer===null || (e && e.pointerId!==padPointer)) return;
    const tap=padTap;
    padTap=null;
    padPointer=null;
    stick.style.transform='';
    if (tap) {
      if (e?.type==='pointerup' && e.timeStamp-tap.time<=400 &&
          Math.hypot(e.clientX-tap.x,e.clientY-tap.y)<=10) levelFlight();
    } else if (bird) holdCourse();
  }
  function movePad(e) {
    if (!bird || e.pointerId!==padPointer) return;
    if (padTap && Math.hypot(e.clientX-padTap.x,e.clientY-padTap.y)<=10) return;
    padTap=null;
    const rect=flightPad.getBoundingClientRect();
    if (!rect.width || !rect.height) { centerPad(); return; }
    steer(2*(e.clientX-rect.left)/rect.width-1,1-2*(e.clientY-rect.top)/rect.height);
    stick.style.transform='translate('+bird.x*145+'%,'+(-bird.y*145)+'%)';
  }
  flightPad.onpointerdown=e=>{
    if (!bird || pauseMenu.open || displaySettingsOpen() || !e.isPrimary || e.button!==0 || padPointer!==null || bird.contact!=null || bird.state==='landed') return;
    if (bird.destination) releaseDestination('ロックオン解除');
    flightInput(true);
    bird.tapStart=null;
    padPointer=e.pointerId;
    padTap=e.target===stick ? {x:e.clientX,y:e.clientY,time:e.timeStamp} : null;
    flightPad.setPointerCapture(padPointer);
    movePad(e);
  };
  flightPad.onpointermove=movePad;
  flightPad.onpointerup=flightPad.onpointercancel=centerPad;
  flightPad.onlostpointercapture=e=>{ if (e.target===flightPad) centerPad(e); };
  flightPad.oncontextmenu=e=>e.preventDefault();
  // Pointer taps are handled by the pad so dragging from the button still
  // steers. Keyboard and assistive activation have no pointer sequence.
  stick.onclick=e=>{ if (e.detail===0 && padPointer===null) levelFlight(); };
  flightAction.onclick=tabletAction.onclick=()=>{
    if (!bird || pauseMenu.open || displaySettingsOpen()) return;
    if (bird.state==='landed') takeOff();
    else openFlightMenu();
  };
  get('flight-settings').onclick=()=>{
    if (!bird || pauseMenu.open) return;
    dialog.dataset.flightSettings='';
    // Cancel any pending press or takeoff before hiding the controls.
    bird.queued=false;
    centerPad();
    const flying=bird.state==='flying';
    pauseBird();
    if (!flying) updateFlightState();
    get('controls').scrollTop=0;
  };
  function resumeCourse() {
    if (!bird.destination) holdCourse();
    birdState('flying');
  }
  get('flight-back').onclick=()=>{
    delete dialog.dataset.flightSettings;
    if (bird?.state==='paused') resumeCourse();
    else if (bird) updateFlightState();
  };
  function steerAt(x,y,mouse) {
    const r=canvas.getBoundingClientRect();
    const right=2*(x-r.left)/r.width-1;
    const up=1-2*(y-r.top)/r.height;
    // A mouse leaving the map keeps the stick at the edge it crossed.
    steer(mouse ? clamp(right,-1,1) : right,mouse ? clamp(up,-1,1) : up,mouse);
  }
  function steerBird(e) {
    if (pauseMenu.open || displaySettingsOpen() || padPointer!==null) return;
    const direct=directPointer(e);
    if (!e.isPrimary || (bird.contact!=null && bird.contact!==e.pointerId)) {
      if (e.type==='pointerdown') bird.tapStart=null;
      return;
    }
    if (direct && e.type==='pointermove' && bird.contact!==e.pointerId) return;
    flightInput(direct);
    if (e.type==='pointerdown') {
      if (direct) {
        bird.contact=e.pointerId;
        canvas.setPointerCapture(e.pointerId);
      }
      const start=bird.tapStart={id:e.pointerId,time:e.timeStamp,x:e.clientX,y:e.clientY,state:bird.state};
      // A return tap resumes the old course, even over sky. Never pick a new
      // target, drop the existing one or start steering on a long press.
      if (bird.touch && bird.state==='paused') {
        start.resume=true;
        return;
      }
      start.destination=bird.destination;
      if (!start.destination && bird.state!=='landed') {
        start.ray=flightRay(start.x,start.y);
      }
      if (bird.touch && bird.state!=='landed') {
        start.pending=true;
        if (start.destination) return;
        setTimeout(()=>{
          if (bird?.tapStart!==start || pauseMenu.open || displaySettingsOpen()) return;
          bird.tapStart=null;
          steerAt(start.x,start.y,false);
        },400);
      }
      return;
    }
    if (bird.tapStart && Math.hypot(bird.tapStart.x-e.clientX,bird.tapStart.y-e.clientY)>12) bird.tapStart=null;
    if (bird.touch && bird.state==='paused') return;
    if (bird.state==='landed' || bird.tapStart?.pending || bird.tapStart?.ray) return;
    if (bird.destination) {
      bird.lastPointer={x:e.clientX,y:e.clientY};
      if (bird.state==='paused') birdState('flying');
      return;
    }
    if (bird.resumePoint) {
      if (!bird.touch && Math.hypot(e.clientX-bird.resumePoint.x,e.clientY-bird.resumePoint.y)<10) return;
      bird.resumePoint=null;
    }
    steerAt(e.clientX,e.clientY,e.pointerType==='mouse');
  }
  canvas.addEventListener('pointerup',e=>{
    if (!bird || pauseMenu.open || displaySettingsOpen() || padPointer!==null || !e.isPrimary || e.button!==0) return;
    if ((directPointer(e) || bird.contact!=null) && bird.contact!==e.pointerId) return;
    const start=bird.tapStart;
    bird.contact=bird.tapStart=null;
    if (directPointer(e) && bird.state!=='paused' && !start?.pending && !bird.destination) {
      holdCourse();
    }
    if (!start || start.id!==e.pointerId || start.state!==bird.state ||
        (directPointer(e) && e.timeStamp-start.time>400) ||
        Math.hypot(start.x-e.clientX,start.y-e.clientY)>12) return;
    if (start.resume) resumeCourse();
    else if (bird.state==='landed') takeOff();
    else if (start.destination===bird.destination) {
      toggleDestination(e,start.ray ? flightPoint(start.ray) : null);
    }
  });
  function mountainTakeoffAltitude() {
    // Use the same elevation sources as ground contact. Sample a 3 km
    // circle at 150 m intervals once at takeoff, including across ridges.
    const radius=3,step=.15,samples=Math.round(radius/step);
    const kx=kmLongitude(view.lat);
    let lowest=Infinity,highest=-Infinity;
    for (let y=-samples;y<=samples;y++) {
      const limit=Math.floor(Math.sqrt(samples*samples-y*y));
      const lat=view.lat+y*step/KM_LAT;
      for (let x=-limit;x<=limit;x++) {
        const point=[view.lon+x*step/kx,lat];
        const ground=measuredHeight(point),mesh=renderedHeight(point);
        const height=Math.max(Number.isFinite(ground) ? ground : -Infinity,Number.isFinite(mesh) ? mesh : -Infinity);
        if (!Number.isFinite(height)) continue;
        lowest=Math.min(lowest,Number.isFinite(ground) ? ground : mesh);
        highest=Math.max(highest,height);
      }
    }
    return highest-lowest>=100 ? highest+100 : null;
  }
  // The camera trails steep changes in grade. Blend the ground-relative
  // path with the angle already visible in the view, without feeding the
  // animation back into the flight controls. The spine leads by a little.
  function followFlightAngle(grade,cameraGrade,dt) {
    const seen=clamp(cameraGrade,Math.min(0,grade),Math.max(0,grade));
    const target=.58*grade+.42*seen;
    const lag=.2*Math.tanh((grade-seen)*1.8);
    bird.flightAngle+=clamp((target-bird.flightAngle)*(1-Math.exp(-dt*6.8)),-1.94*dt,1.94*dt);
    bird.pitchLag+=(lag-bird.pitchLag)*(1-Math.exp(-dt*4));
    // A fast change in grade can cross the whole rear view in one frame.
    // Ease the models from the overhead chase view to the underside.
    const dive=ease(0,.12,-Math.sin(bird.flightAngle)/Math.sin(1.26));
    bird.diveBlend+=clamp(dive-bird.diveBlend,-4.2*dt,4.2*dt);
  }
  function climbOnTakeoff(dt) {
    const climb=bird.launchClimb;
    climb.elapsed+=dt;
    const progress=ease(0,1.8,climb.elapsed);
    const ground=surfaceHeight([view.lon,view.lat]) || 0;
    const altitude=climb.start+(climb.target-climb.start)*progress;
    setEyeHeight(Math.max(2,altitude-ground));
    bird.climb=progress<1 ? 1 : 0;
    const ascent=1.22*Math.sin(Math.PI*climb.elapsed/1.8);
    followFlightAngle(Math.max(0,ascent),Math.max(0,ascent),dt);
    if (progress===1) bird.launchClimb=null;
    cameraChanged();
  }
  function takeOff() {
    if (bird.state!=='landed') return;
    bird.tapStart=null;
    // Queue a launch during touchdown and absorb a second tap from the old gesture.
    if (bird.landing<1) { bird.queued=true; return; }
    bird.queued=false;
    showLockStatus('');
    bird.landing=-1;
    bird.touchdown=null;
    bird.flightAngle=bird.pitchLag=bird.diveBlend=bird.flare=0;
    bird.launch=0;
    bird.synchronizeWings=true;
    bird.speed=0;
    const target=mountainTakeoffAltitude();
    bird.launchClimb=target!==null && target>view.focusHeight ? {start:view.focusHeight,target,elapsed:0} : null;
    bird.boost=bird.launchClimb ? 0 : flightModels[avatar.value].launch*.7;
    bird.heldSlope=null;
    bird.rise=0;
    bird.x=bird.y=bird.turn=bird.bank=bird.climb=bird.approach=0;
    birdState('flying');
  }
  function rampAxis(value,target,dt) {
    // Recover the current point on the curve when the pointer or mode changes.
    // Brake through neutral before building up input in the opposite direction.
    const {power,ramp,brake}=responses[flightOptions.response];
    const from=Math.sign(value)*Math.abs(value)**(1/power);
    const to=value*target<0 ? 0 : Math.sign(target)*Math.abs(target)**(1/power);
    const step=Math.abs(to)<Math.abs(from) ? dt*brake : dt/ramp;
    const next=from+clamp(to-from,-step,step);
    return Math.sign(next)*Math.abs(next)**power;
  }
  function easeFlightPitch(target,dt) {
    // Vertical exaggeration can turn a small climb into a large change
    // of view. Limit actual camera motion, including reversals and touchdown.
    const {pitchRate,follow}=responses[flightOptions.response];
    const limit=pitchRate/deg*dt;
    view.pitch+=clamp((target-view.pitch)*(1-Math.exp(-dt*follow)),-limit,limit);
  }
  function advanceSteering(elapsed,smooth) {
    const held=bird.heldSlope!==null;
    if (responses[flightOptions.response].ramp) {
      bird.turn=rampAxis(bird.turn,bird.x,elapsed);
      if (!held) bird.climb=bird.boost ? bird.climb+(1-bird.climb)*smooth :
        rampAxis(bird.climb,bird.y,elapsed);
      return;
    }
    // Fast mode tracks input immediately and eases back on release.
    bird.turn=bird.x || bird.turn-bird.turn*smooth;
    if (!held) {
      if (bird.boost || !bird.y) bird.climb+=((bird.boost ? 1 : 0)-bird.climb)*smooth;
      else bird.climb=bird.y;
    }
  }
  function flightRate(low,normal,high,speed) {
    // Equal turns of the wheel change the rate proportionally on each
    // side of normal, even when the altitude makes the range very wide.
    if (speed===0) return low;
    if (speed===1) return normal;
    if (speed===2) return high;
    return speed<1 ? low*(normal/low)**speed : normal*(high/normal)**(speed-1);
  }
  // Horizontal targets in km/s. Recover the former high-speed curve
  // independently of map zoom. Hold the former near-ground minimum at 0%.
  const highSpeedSteps=[[10,.5],[100,.8],[500,2],[1000,3],[5000,8],[10000,15],[30000,25]];
  function highFlightRate(height) {
    if (height<=highSpeedSteps[0][0]) return highSpeedSteps[0][1]*2.8;
    for (let i=1;i<highSpeedSteps.length;i++) {
      const [h,k]=highSpeedSteps[i];
      if (height<=h) {
        const [prev,km]=highSpeedSteps[i-1];
        return (km+(k-km)*(height-prev)/(h-prev))*2.8;
      }
    }
    return highSpeedSteps.at(-1)[1]*2.8;
  }
  function cruiseRate(height) {
    return .009+height*(.0003+.0005*height/(height+5000));
  }
  const slowFlight=cruiseRate(2)*.2;
  function horizontalFlightRate(height,speed) {
    if (speed===0) return slowFlight;
    if (speed===1) return cruiseRate(height);
    if (speed===2) return highFlightRate(height);
    // Monotone cubic Hermite interpolation in log speed. Share the
    // harmonic-mean slope at 50% so the throttle has no kink there.
    const cruise=cruiseRate(height);
    const left=Math.log(cruise/slowFlight),right=Math.log(highFlightRate(height)/cruise);
    const middle=2*left*right/(left+right);
    const offset=speed-1,span=offset<0 ? left : right;
    const rate=span+(middle-span)*(1-Math.abs(offset))**2;
    return cruise*Math.exp(offset*rate);
  }
  // The last two metres are the normal eye height of a landed pilot.
  // Use the same two terrain sources as the camera, including streamed detail.
  function landingFloor(point) {
    return Math.max(surfaceHeight(point)||0,renderedHeight(point)||0);
  }
  function touchDown() {
    setEyeHeight(2);
    bird.touchdown=bird.pose;
    bird.landing=0;
    bird.approach=0;
    bird.launch=-1;
    bird.boost=bird.speed=bird.rise=0;
    birdState('landed');
  }
  function flyToDestination(dt) {
    const {point,range}=bird.destination;
    const course=destinationCourse(point);
    const distance=course.distance;
    const height=eyeHeight(), throttle=flightOptions.speed/2;
    const start=view.focusHeight;
    const end=landingFloor(point)+2;
    const drop=start-end;

    // Never steer past a nearby target while turning. A click straight
    // down has no bearing, so retain the heading for the vertical leg.
    const error=distance<.00001 ? 0 : course.error;
    const turn=clamp(error,-Math.PI*dt,Math.PI*dt);
    view.yaw-=turn;
    bird.turn=turn/(Math.PI*dt);
    const smooth=1-Math.exp(-dt*6);
    bird.bank+=(bird.turn*1.04-bird.bank)*smooth;
    const alignment=Math.max(0,Math.cos(error-turn))**2;

    // Keep a long automatic leg practical even at minimum throttle.
    // Respect the altitude's speed ceiling, and brake on final approach.
    const cruise=Math.max(horizontalFlightRate(height,flightOptions.speed),
      Math.min(highFlightRate(height),range/(45-35*throttle)));
    const speed=Math.min(bird.speed+(cruise-bird.speed)*smooth,highFlightRate(height),
      Math.sqrt(4*cruise*distance));
    // Spend the same fraction of the remaining horizontal and vertical
    // distances. Limit the descent independently for steep / vertical
    // approaches, easing to a stop in the last few metres.
    const rate=.65+2.1*throttle;
    const vertical=Math.abs(drop)*-Math.expm1(-rate*dt)+
      Math.min(35*rate,Math.sqrt(75*Math.abs(drop)))*dt;
    const fraction=Math.min(1,distance<.00001 ? 1 : speed*dt*alignment/distance,
      Math.abs(drop)<.01 ? 1 : vertical/Math.abs(drop));
    const travel=distance*fraction;
    bird.speed=travel/dt;
    const steps=start>12000 && start-drop*fraction>12000 ? 1 :
      Math.max(1,Math.ceil(travel/Math.max(.005,grid.step/6)));
    const lon=view.lon,lat=view.lat;
    let altitude=start;
    for (let i=1;i<=steps;i++) {
      const along=fraction*i/steps;
      const final=along===1;
      // Interpolate inside the rectangular forecast domain, even along an edge.
      view.lon=final ? point[0] : lon+(point[0]-lon)*along;
      view.lat=final ? point[1] : lat+(point[1]-lat)*along;
      // A ridge may raise the flight path, never end the lock. Follow
      // the descent budget even if the ground drops away behind it.
      const here=[view.lon,view.lat];
      const margin=Math.min(20,Math.max(1,height-2),40*distance*(1-along));
      const base=surfaceHeight(here)||0;
      altitude=Math.max(altitude-drop*fraction/steps,Math.max(base,renderedHeight(here)||0)+2+margin);
      setEyeHeight(Math.min(20000,altitude-base));
    }
    if (fraction===1 && altitude<=end+.01) {
      touchDown();
      showLockStatus('目的地に着地');
    } else {
      bird.rise=(altitude-start)/dt;
      bird.boost=0;
      const grade=Math.atan2(bird.rise*view.exaggeration,Math.max(1e-6,bird.speed*1000));
      followFlightAngle(grade,grade,dt);
      const remaining=distance-travel;
      const arc=remaining/earthRadius;
      const radius=earthRadius+(end-2)*view.exaggeration/1000;
      const below=(altitude-end+2)*view.exaggeration/1000+2*radius*Math.sin(arc/2)**2;
      const aim=Math.atan2(below,radius*Math.sin(arc));
      easeFlightPitch(clamp(aim+.075,-Math.PI/2,Math.PI/2),dt);
      bird.flare=1-ease(0,1,Math.max(remaining/.04,Math.abs(altitude-end)/18));
    }
    cameraChanged();
  }
  function flyStep(dt,steeringTime) {
    if (bird.destination) return flyToDestination(dt);
    if (bird.levelAfterLaunch && !bird.boost) levelFlight();
    // Clearance is in metres. Flight rates are continuous across altitude
    // bands and independent of the map's distance per wheel notch.
    const height=clamp(eyeHeight(),2,20000);
    const liftRate=8+.5*height; // m/s
    const target=horizontalFlightRate(height,flightOptions.speed);
    const vertical=flightRate(liftRate*.2,liftRate,liftRate*2,flightOptions.speed);
    const smooth=1-Math.exp(-dt*6);
    // Keep the selected response and soften full turns at cruising altitude.
    const turnRate=turnRates[flightOptions.turn]*(1-.5*height/(height+2500));
    // Don't catch up with a burst of input after a stalled frame.
    advanceSteering(Math.min(steeringTime,dt),smooth);
    bird.bank+=(bird.turn*1.04-bird.bank)*smooth;
    const holding=bird.heldSlope!==null;
    bird.boost=Math.max(0,bird.boost-dt);
    view.yaw-=bird.turn*turnRate*dt;
    // Hold altitude over descending terrain. Test the entire flight path
    // against both the elevation sample and the triangles drawn on screen.
    // Convert the displayed angle to metres per horizontal kilometre. Apply
    // the limit to the path even when a phone is holding a previous course.
    const pitchLimit=pitchLimits[flightOptions.pitch];
    const maxSlope=Math.tan(pitchLimit)*1000/view.exaggeration;
    if (holding) bird.heldSlope=clamp(bird.heldSlope,-maxSlope,maxSlope);
    const requestedRise=holding ? bird.heldSlope*bird.speed : bird.climb*vertical;
    // Flare over the last fraction of a second. The length of the approach
    // follows the descent rate, including low-speed and high-speed passes.
    const clearance=height-2;
    const zone=clamp(Math.min(-requestedRise,maxSlope*bird.speed)*.75,4,42);
    const approach=bird.climb<0 && !bird.boost ? 1-ease(.08,1,clearance/zone) : 0;
    bird.approach=Math.max(approach,bird.approach*Math.exp(-dt*9));
    const braking=avatar.value==='airplane' ? .38 : .78;
    bird.speed+=(target*(1-braking*bird.approach)-bird.speed)*smooth;
    const maxRise=maxSlope*bird.speed;
    bird.rise=holding ? bird.heldSlope*bird.speed : clamp(requestedRise,-maxRise,maxRise);
    // Look along the same bearing and vertical scale as the flight path.
    // Retain a little foreground at level flight for visual orientation.
    const slope=Math.atan2(bird.rise*view.exaggeration,Math.max(1e-6,bird.speed)*1000);
    const lookDown=.12*(1-Math.abs(bird.climb));
    const aim=holding ? view.pitch : lookDown-slope;
    const targetPitch=clamp(aim+(.17-aim)*bird.approach,-pitchLimit,pitchLimit);
    easeFlightPitch(targetPitch,dt);
    let altitude=view.focusHeight;
    const steps=Math.max(1,Math.ceil(dt*60),Math.ceil(bird.speed*dt/Math.max(.005,grid.step/6)));
    const step=dt/steps;
    for (let i=0;i<steps;i++) {
      const [lon,lat]=offsetPoint(0,bird.speed*step,true);
      const prevLon=view.lon,prevLat=view.lat;
      view.lon=lon; view.lat=lat;
      keepViewInBounds();
      const edge=lon!==view.lon || lat!==view.lat;
      if (edge) { view.lon=prevLon; view.lat=prevLat; }
      if (edge!==bird.edge) {
        bird.edge=edge;
        birdStatus.textContent=edge ? '予報範囲の端です。旋回してください。' : '';
        updateFlightState();
      }
      altitude+=bird.rise*step;
      const point=[view.lon,view.lat], base=surfaceHeight(point)||0;
      const floor=Math.max(base,renderedHeight(point)||0);
      if (altitude<=floor+2 && bird.boost<=0) {
        touchDown();
        break;
      }
      altitude=Math.max(floor+2,altitude);
      setEyeHeight(Math.min(20000,altitude-base));
    }
    if (bird.state==='flying') {
      const grade=slope>0 && eyeHeight()>=20000 ? 0 : slope;
      const path=clamp(grade,-pitchLimit,pitchLimit);
      followFlightAngle(path,holding ? path : lookDown-view.pitch,dt);
      // A flare is visible before contact even on fast, near-vertical passes.
      // The physical landing check and flight speed remain independent.
      const timeToGround=bird.rise<0 ? clearance/(-bird.rise) : Infinity;
      const braking=Math.max(bird.approach,1-ease(.06,.68,timeToGround));
      bird.flare+=(braking-bird.flare)*(1-Math.exp(-dt*(braking>bird.flare?11:6)));
    }
    cameraChanged();
  }
  // Sample the selected FT3 even when its streamline overlay is hidden.
  // Below the lowest wind level use the model's 10 m wind. A gap is calm
  // for the animation only, never a synthesized forecast value.
  function wingWind() {
    const column=columnAt(data,[view.lon,view.lat]);
    if (!column) return 0;
    const z=Math.max(column.height+10,view.focusHeight);
    const speed=Math.hypot(atHeight(column,z,'u'),atHeight(column,z,'v'));
    if (!Number.isFinite(speed)) return 0;
    const t=clamp((speed-4)/18,0,1);
    return t*t*(3-2*t);
  }
  function landingInMotion() {
    // The camera can still be levelling after the avatar has settled.
    return bird.state==='landed' && (bird.landing<1 || Math.abs(view.pitch-.17)>.0001);
  }
  function advanceBird(now) {
    if (!bird) return false;
    // Pausing clears the controls. Keep the actual pose (including the turn)
    // in the two canvases until the pilot resumes or changes model.
    if (bird.state==='paused' && bird.pose && bird.model===avatar.value) return false;
    if (bird.last && bird.state!=='flying' && !landingInMotion()) return false;
    const wasLanded=bird.state==='landed';
    const dt=bird.last ? clamp((now-bird.last)/1000,0,.12) : 0;
    bird.last=now;
    const model=flightModels[avatar.value];
    if (bird.state==='flying' && dt && !locatorWarp) {
      if (scene?.detailed && !reduceMotion.matches) view.waterTime=(view.waterTime || 0)+dt;
      let move=dt;
      if (bird.launch>=0) {
        bird.launch+=dt/model.launch;
        // Leave time for a crouch or engine run-up with feet/wheels planted.
        move=clamp((bird.launch-.3)*model.launch,0,dt);
        bird.fold=1-ease(.1,.7,bird.launch);
        if (bird.launch>=1) bird.launch=-1;
      }
      // Cap travel across a slow frame, but measure steering in real seconds.
      const steeringTime=Math.max(0,(now-bird.steerTime)/1000);
      bird.steerTime=now;
      if (move>0) {
        if (bird.launchClimb) climbOnTakeoff(move);
        else flyStep(move,steeringTime);
      }
    }
    const landed=bird.state==='landed', flying=bird.state==='flying';
    if (flying || landed) {
      if (landed) {
        bird.landing=Math.min(1,bird.landing+dt*(bird.queued ? 2.5 : 1)/model.land);
        bird.flare=1;
        followFlightAngle(0,0,dt);
        bird.fold=ease(.08,.92,bird.landing);
        if (wasLanded) easeFlightPitch(.17,dt); // flyStep already moved the view on touchdown.
        bird.climb=bird.turn=bird.bank=0;
        cameraReadoutPending=redraw=true;
      }
      // Ramp up to sustained power strokes even in a gentle climb. Release
      // the effort gradually as the bird levels out, without resetting phase.
      const power=bird.boost ? 1 : clamp(bird.flightAngle*1.68,0,1);
      bird.effort+=(power-bird.effort)*(1-Math.exp(-dt*(power>bird.effort ? 13 : 5)));
      const frequency=10+(avatar.value==='eagle' ? bird.effort*(4.8+2.2*Math.max(0,bird.flightAngle)) : 0);
      bird.phase+=dt*frequency;
      // Match the bottom of the first power stroke to the flight cycle.
      // Keep the wind and gaze clocks continuous, even after a long perch.
      if (bird.synchronizeWings && bird.launch>=.465) {
        bird.beatOffset=-Math.PI/2+(bird.launch-.465)*model.launch*frequency-bird.phase;
        bird.synchronizeWings=false;
      }
      bird.sampleIn-=dt;
      if (bird.sampleIn<=0) { bird.wind=wingWind(); bird.sampleIn=.15; }
      bird.gust+=(bird.wind-bird.gust)*(1-Math.exp(-dt*3));
    }
    // Short, irregular bouts of two or three wingbeats between long glides.
    const phase=bird.phase;
    const arc=phase*.093+.65*Math.sin(phase*.021);
    const beats=clamp((Math.cos(arc-2.8)-.52)*3,0,1);
    const glide=clamp(.02+.64*beats+1.8*Math.min(0,bird.flightAngle),0,1);
    const lift=bird.boost ? 1 : glide+(1-glide)*bird.effort;
    const flare=landed ? 0 : bird.flare;
    const flyingPose=1-flare;
    // Keep the eased roll within the current turn. The animation may soften
    // the bank but must never lean into the previous turn after a reversal.
    // This is the same signed turn driving view.yaw in flyStep, including
    // steering response during reversals and the last fraction of a lock-on.
    const turn=bird.turn;
    const bank=.74*turn+.3*clamp(bird.bank/1.04,Math.min(0,turn),Math.max(0,turn));
    bird.model=avatar.value;
    bird.pose={phase,wingPhase:phase+(bird.beatOffset||0),bank:bank*flyingPose,turn:turn*flyingPose,climb:bird.climb*flyingPose,
      flightAngle:bird.flightAngle,pitchLag:bird.pitchLag,diveBlend:bird.diveBlend,
      approach:flare,landing:bird.landing,launch:bird.launch,
      grounded:bird.fold,shadow:clamp((12-eyeHeight())/10,0,1),lift,gust:bird.gust};
    if (landed && bird.touchdown) {
      const last=bird.touchdown;
      const lead=.16*(1-last.approach)/model.land;
      if (bird.landing<lead) {
        const settle=ease(0,lead,bird.landing);
        bird.pose={...last,phase,approach:last.approach+(1-last.approach)*settle,
          bank:last.bank*(1-settle),turn:last.turn*(1-settle),shadow:last.shadow+(1-last.shadow)*settle};
      } else bird.pose.landing=(bird.landing-lead)/(1-lead);
    }
    if (model.draw) {
      renderModel??=flightRenderer(birdModel);
      renderModel(model.draw,bird.pose);
    }
    const hideModel=!model.draw;
    if (birdModel.hidden!==hideModel) birdModel.hidden=hideModel;
    if (landed && bird.queued && bird.landing===1) takeOff();
    return bird.state==='flying' || landingInMotion();
  }
  function adjustFlightSpeed(e) {
    if (bird.state!=='flying' || pauseMenu.open || e.ctrlKey || !Number.isFinite(e.deltaY) || !e.deltaY) return;
    // The map's travel limiter must not absorb the second quick notch.
    const sign=Math.sign(e.deltaY), delta=Math.abs(e.deltaY);
    let points;
    if (e.deltaMode!==0 || delta>=40) {
      // A typical mouse notch reports three lines or about 100 pixels.
      // Count bundled notches too, up to half the range in one event.
      const unit=e.deltaMode===1 ? 3 : 100;
      const notches=e.deltaMode===2 ? 2 : clamp(Math.round(delta/unit),1,2);
      points=notches*25;
      bird.wheel=null;
    } else {
      // Accumulate high-resolution deltas instead of counting every small
      // trackpad event as a notch. Discard the inertia on reversal.
      if (!bird.wheel || bird.wheel.sign!==sign || e.timeStamp-bird.wheel.last>120) {
        bird.wheel={sign,distance:0,applied:0};
      }
      const wheel=bird.wheel;
      wheel.last=e.timeStamp;
      wheel.distance+=delta;
      const total=Math.min(50,Math.round(wheel.distance*25/40));
      points=total-wheel.applied;
      wheel.applied=total;
      if (!points) return;
    }
    const current=Math.round(flightOptions.speed*50);
    setFlightOption('speed',clamp(current+sign*points,0,100)/50);
  }
  canvas.onwheel=e=>{
    e.preventDefault();
    if (bird) { adjustFlightSpeed(e); return; }
    const unit=e.deltaMode===1 ? 100/3 : e.deltaMode===2 ? canvas.clientHeight : 1;
    const ticks=-e.deltaY*unit/100;
    if (!Number.isFinite(ticks) || !ticks) return;
    const now=performance.now();
    if (transition || (wheelSign && Math.sign(ticks)!==wheelSign)) stopWheel();
    remember('wheel');
    wheelSign=Math.sign(ticks);
    burst=now-wheelAt<115 ? burst+Math.abs(ticks) : Math.abs(ticks);
    wheelAt=now;
    const amount=wheelSign*Math.min(Math.abs(ticks)*acceleration(burst,cameraHeight()),wheelBurst);
    if (!amount) return;
    if (reduceMotion.matches) { travelAlongView(amount); return; }
    if (!wheelMotion) {
      wheelMotion={amount:0,last:now};
    }
    wheelMotion.remaining=70;
    wheelMotion.amount=clamp(wheelMotion.amount+amount,-wheelBurst,wheelBurst);
    if (!wheelFrame) wheelFrame=requestAnimationFrame(advanceWheel);
  };
  dialog.addEventListener('pointerdown',stopWheel,true);
  dialog.addEventListener('keydown',stopWheel,true);
  dialog.addEventListener('input',stopWheel,true);
  dialog.addEventListener('click',e=>{ if (e.target!==canvas) stopWheel(); },true);
  dialog.addEventListener('close',stopWheel);
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) stopWheel(); });
  let lastMapTap=null,mouseClick=false;
  function jumpToGround(x,y) {
    const point=groundPoint(x,y,renderedHeight);
    if (!point || !inForecast(...point)) return;
    if (!Number.isFinite(surfaceHeight(point))) return;
    remember();
    useCameraPosition();
    const start=eyeHeight();
    const end=start>1000 ? Math.max(1000,start*.2) : start;
    const lon=view.lon,lat=view.lat,pitch=view.pitch;
    const {distance,bearing}=surfaceCourse(lon,lat,...point,earthRadius);
    const duration=reduceMotion.matches || start===end ? 0 : 650;
    const at=performance.now();
    function descend(now) {
      if (bird || !view || !dialog.open) return;
      const t=duration ? clamp((now-at)/duration,0,1) : 1;
      const u=t*t*(3-2*t);
      [view.lon,view.lat]=t===1 ? point : surfaceOffset(lon,lat,distance*Math.sin(bearing)*u,distance*Math.cos(bearing)*u,earthRadius);
      setEyeHeight(start*(end/start)**u);
      if (start!==end) view.pitch=pitch+(Math.PI/2-pitch)*u;
      transition=t<1 ? requestAnimationFrame(descend) : 0;
      cameraChanged();
    }
    descend(at);
  }
  canvas.ondblclick=e=>{
    e.preventDefault();
    // Some browsers also send a compatibility dblclick after two taps.
    if (!bird && mouseClick && !directPointer(e)) jumpToGround(e.clientX,e.clientY);
  };
  function finishMapTap(e,tap) {
    const previous=lastMapTap;
    lastMapTap=null;
    if (!tap || e.type!=='pointerup' || e.timeStamp-tap.time>300 ||
        Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>10) return;
    if (previous && tap.kind===previous.kind && e.timeStamp-previous.time<=350 &&
        Math.hypot(tap.x-previous.x,tap.y-previous.y)<=24) {
      jumpToGround(tap.x,tap.y);
    } else {
      lastMapTap={...tap,time:e.timeStamp};
    }
  }
  canvas.oncontextmenu=e=>{
    e.preventDefault();
    // Use the native secondary click, including Control-click on macOS.
    // Finger and pen taps and long presses are handled by the pointer handlers.
    if (!bird || padPointer!==null || directPointer(e) || (!e.pointerType && bird.touch)) return;
    if (e.button===2 || e.ctrlKey) openFlightMenu();
  };
  // Pointer events arrive one finger at a time. Sample the pair together so
  // a parallel swipe does not start with a spurious twist or pinch.
  function resetGesture() {
    if (gesture?.frame) cancelAnimationFrame(gesture.frame);
    gesture=null;
    if (pointers.size===2) {
      const [a,b]=pointers.values();
      gesture={a,b,mode:null,frame:0,phone:phone.matches,pending:false};
    }
  }
  function clearMapPointers() {
    pointers.clear();
    grab=lastMapTap=null;
    mouseClick=false;
    resetGesture();
  }
  window.addEventListener('blur',clearMapPointers);
  function applyGesture(ending=false) {
    const g=gesture;
    g.frame=0;
    const [a,b]=pointers.values();
    const ax=g.b[0]-g.a[0], ay=g.b[1]-g.a[1], bx=b[0]-a[0], by=b[1]-a[1];
    const span=Math.hypot(ax,ay), next=Math.hypot(bx,by);
    const angle=Math.atan2(ax*by-ay*bx,ax*bx+ay*by);
    const y1=a[1]-g.a[1], y2=b[1]-g.b[1], dy=(y1+y2)/2;
    const x1=a[0]-g.a[0], x2=b[0]-g.b[0], dx=(x1+x2)/2;
    // Ignore near-coincident fingers and crossings when measuring rotation.
    const canTurn=Math.min(span,next)>=20 && Math.abs(angle)<Math.PI*.75;
    if (!g.mode) {
      const twist=canTurn ? Math.abs(angle)*Math.min(span,next) : 0;
      const pinch=Math.abs(next-span);
      // Choose one operation until a finger lifts. On phones, compare the
      // midpoint motion with the change in the vector between the fingers.
      if (g.phone) {
        const parallel=Math.hypot(dx,dy), relative=Math.hypot(x1-x2,y1-y2);
        if (parallel>=4 && parallel>=.8*relative) g.mode='look';
        else if (!ending && Math.min(Math.hypot(x1,y1),Math.hypot(x2,y2))<3) {
          // A leading finger alone can resemble a twist or pinch. Keep both
          // starting points until its partner catches up or an anchor is clear.
          const first=!g.pending;
          g.pending=true;
          if (relative<16) return;
          if (first) {
            g.frame=requestAnimationFrame(()=>applyGesture());
            return;
          }
        }
      } else if (y1*y2>0 && Math.min(Math.abs(y1),Math.abs(y2))>=3 &&
          Math.abs(dy)>=Math.max(6,Math.abs(dx),pinch/2,twist/2)) g.mode='tilt';
      if (!g.mode) {
        if (pinch>=6 && pinch>=twist) g.mode='travel';
        else if (twist>=6 && Math.abs(angle)>=.035) g.mode='rotate';
        else return;
      }
      g.pending=false;
      remember('gesture');
      if (g.mode!=='travel') useCameraPosition();
    }
    // Advance the baseline once per frame. A stopped pinch must not keep
    // moving the camera, and reversing the gesture should work immediately.
    g.a=a;
    g.b=b;
    if (g.mode==='travel') {
      // Phones have less room to spread fingers. Keep the same per-frame cap.
      const pixelsPerNotch=(g.phone ? 36 : 48)*(1.15-.65*spaceBlend(cameraHeight()));
      const ticks=clamp((next-span)/pixelsPerNotch,-wheelBurst,wheelBurst);
      if (ticks && Math.abs(angle)<Math.PI*.75) travelAlongView(ticks);
      return;
    }
    if (g.mode==='look') {
      // Preserve the touch directions independently of Shift-drag.
      const radiansPerPixel=(.7-.27*spaceBlend(eyeHeight()))/deg;
      view.yaw+=dx*radiansPerPixel;
      view.pitch-=dy*radiansPerPixel;
    } else if (g.mode==='tilt') view.pitch-=dy*clamp(2.4/Math.max(1,canvas.clientHeight),.003,.008);
    else if (canTurn) view.yaw+=angle*(g.phone ? 1.75-.75*spaceBlend(eyeHeight()) : 1);
    keepEarthVisible();
    cameraChanged();
  }
  canvas.onpointerdown=e=>{
    if (e.button!==0 || e.ctrlKey) return;
    if (bird) { steerBird(e); return; }
    if (!pointers.size) lastLook=null;
    canvas.focus(); canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,[e.clientX,e.clientY]);
    grab=pointers.size===1 && !e.shiftKey ? startGrab(e,e.clientX,e.clientY) : null;
    mouseClick=!!grab && e.pointerType==='mouse';
    if (grab && directPointer(e) && e.isPrimary) {
      grab.tap={kind:e.pointerType,time:e.timeStamp,x:e.clientX,y:e.clientY};
    } else lastMapTap=null;
    resetGesture();
  };
  canvas.onpointermove=e=>{
    if (bird) { steerBird(e); return; }
    const prev=pointers.get(e.pointerId);
    if (!prev) return;
    const x=e.clientX,y=e.clientY,dx=x-prev[0],dy=y-prev[1];
    if (!dx && !dy) return;
    if (grab?.tap) {
      // Finger jitter should not pan the map between the two taps.
      if (Math.hypot(x-grab.tap.x,y-grab.tap.y)<=(grab.phoneScale ? 5 : 10)) return;
      grab.tap=lastMapTap=null;
    }
    pointers.set(e.pointerId,[x,y]);
    if (pointers.size>1) {
      if (gesture && !gesture.frame) gesture.frame=requestAnimationFrame(()=>applyGesture());
      return;
    }
    remember('gesture');
    if (e.shiftKey) {
      grab=null;
      useCameraPosition();
      // Right turns clockwise. Dragging down points towards the ground.
      const response=1-.44*spaceBlend(eyeHeight());
      view.yaw-=dx*.007*response; view.pitch+=dy*.006*response;
      keepEarthVisible();
    } else {
      if (grab?.id!==e.pointerId) grab=startGrab(e,...prev);
      if (grab.globe) {
        const hit=grab.point && groundPoint(x,y,()=>0);
        const turn=hit && globeTurn(view,hit,grab.point);
        if (turn) {
          if (inForecast(turn.lon,turn.lat)) Object.assign(view,turn);
          else {
            // Release the anchor at the regional edge so reversing a drag
            // immediately takes the camera back into the forecast domain.
            view.lon=turn.lon; view.lat=turn.lat;
            grab.point=null;
          }
        }
        else {
          grab.point=null;
          const span=2*cameraHeight()*view.exaggeration/(1000*view.lens);
          const scale=Math.min(span,earthRadius*4)/Math.max(1,canvas.clientHeight);
          move(-dx*scale,dy*scale,true);
        }
      } else if (grab.phoneScale) {
        if (grab.point) grab.ray=screenRay(x,y);
        if (!grab.point || !dragPhoneGround(grab.ray)) {
          grab.ray=null;
          grab.point=null;
          move(-dx*grab.phoneScale,dy*grab.phoneScale,true);
        }
      } else if (!grab.point || !dragGround(x,y,dx,dy)) {
        // A ray that crosses the horizon loses its ground anchor. Keep the
        // same gesture moving using the camera-relative drag until release.
        grab.point=null;
        pan(dx,dy);
      }
    }
    cameraChanged();
  };
  function releasePointer(e) {
    if (!pointers.has(e.pointerId)) return;
    if ((gesture?.frame || gesture?.pending) && e.type==='pointerup') {
      if (gesture.frame) cancelAnimationFrame(gesture.frame);
      applyGesture(true);
    }
    pointers.delete(e.pointerId);
    finishMapTap(e,grab?.tap);
    if (grab?.id===e.pointerId) grab=null;
    resetGesture();
  }
  canvas.onlostpointercapture=canvas.onpointerup=canvas.onpointercancel=releasePointer;
  canvas.onkeydown=e=>{
    if (bird) return;
    const key=({w:'ArrowUp',a:'ArrowLeft',s:'ArrowDown',d:'ArrowRight'})[e.key.toLowerCase()] ?? e.key;
    const motion={ArrowLeft:[50,0],ArrowRight:[-50,0],ArrowUp:[0,50],ArrowDown:[0,-50]}[key];
    if (motion) {
      remember('key');
      if (view.mode==='eye') {
        const scale=Math.min(earthRadius*.18,levelStep(eyeHeight())*.16)/50;
        move(-motion[0]*scale,motion[1]*scale,true);
      } else pan(...motion);
      e.preventDefault(); cameraChanged();
    }
  };
  function setMode(mode) {
    view.pullback=null;
    view.mode=mode;
    view.lens=mode==='eye' ? initialView.lens : 2.7;
    view.wheelHeight=mode==='orbit' ? 1500 : null;
    if (mode==='orbit') view.radius=Math.max(3,view.radius);
  }
  // One undo entry per gesture, not per frame. Store no searches or positions
  // outside this viewer, and never replay flight dynamics or weather settings.
  function remember(kind='') {
    if (!view || bird) return;
    const now=performance.now();
    const group=kind && lastLook?.kind===kind && (kind==='gesture' || now-lastLook.now<450);
    lastLook={kind,now};
    if (group) return;
    const {lon,lat,pitch,yaw,lens,mode,radius}=view;
    const pose={lon,lat,pitch,yaw,lens,mode,radius,wheelHeight:eyeHeight(),factor:String(get('relief').value)};
    if (JSON.stringify(pose)===JSON.stringify(history.at(-1))) return;
    history.push(pose);
    if (history.length>40) history.shift();
    get('back').disabled=false;
  }
  get('back').onclick=()=>{
    if (!history.length || bird) return;
    const {factor,...pose}=history.pop();
    lastLook=null;
    get('relief').value=factor;
    Object.assign(view,pose,{pullback:null});
    get('back').disabled=!history.length;
    cameraChanged();
  };
  get('earth').onclick=()=>{
    remember();
    useCameraPosition();
    view.pitch=Math.PI/2;
    cameraChanged();
  };
  for (const [id,angle] of [['zenith',-Math.PI/2],['horizon',0],['nadir',Math.PI/2]]) {
    get(id).onclick=()=>{
      remember();
      if (view.pitch!==angle) useCameraPosition();
      view.pitch=angle; cameraChanged();
    };
  }
  get('fit').onclick=()=>{
    if (!data) return;
    remember();
    setMode('eye');
    const [west,south,dx,dy,nx,ny]=data.surfaceGrid;
    view.lon=west+dx*(nx-1)/2; view.lat=south+dy*(ny-1)/2;
    view.yaw=0; view.pitch=Math.PI/2;
    const aspect=canvas.clientWidth/Math.max(1,canvas.clientHeight);
    // Fit the MSM rectangle, keeping the regional sampling resolution
    // independent of the distance to the camera in space.
    view.lens=Math.min(2.7,6.7*aspect);
    const span=Math.max(dy*(ny-1)*KM_LAT,dx*(nx-1)*kmLongitude(view.lat)/aspect);
    setEyeHeight(span*.575*view.lens*1000-(Number(get('relief').value)-1)*20000);
    cameraChanged(); rebuild();
  };
  get('north').onclick=()=>{ remember(); view.yaw=0; cameraChanged(); };
  function home() {
    const point=context.point;
    const {height,...camera}=tokyoBayView;
    view={...initialView,...(point ? {lon:point[0],lat:point[1]} : camera)};
    setEyeHeight(point ? 1500 : height);
    cameraChanged();
  }
  get('home').onclick=()=>{ remember(); home(); };
  function changeHeight(height) {
    useCameraPosition();
    setEyeHeight(height);
    keepEarthVisible();
    cameraChanged();
  }
  for (const button of presetButtons) button.onclick=()=>{
    remember();
    changeHeight(Number(button.dataset.height));
  };
  get('height').oninput=()=>{
    remember('slider');
    changeHeight(fromSlider(get('height').valueAsNumber));
  };
  bindPlaceSearch(get('place'),place=>{
    if (bird || !inForecast(place.lon,place.lat)) return;
    remember();
    setMode('eye');
    view.lon=place.lon; view.lat=place.lat; view.pitch=Math.PI/2; view.yaw=0;
    const target=place.kind==='prefecture' ? 25000 : place.kind==='mountain' ? 4500 :
      place.kind==='landmark' ? 500 : 1500;
    setEyeHeight(target);
    cameraChanged();
    canvas.focus({preventScroll:true});
  },geographicNames,inForecast);
  dialog.addEventListener('cancel', (event) => event.preventDefault());
  let cloudProgress='';
  function scaleLabel() {
    get('bearing').textContent='方位 '+(Math.round((360-view.yaw*deg%360)%360)%360)+'° · '+(view.pitch<0?'仰角 ':'俯角 ')+Math.round(Math.abs(view.pitch)*deg)+'° · 高さ ×'+view.exaggeration.toFixed(1)+(cloudProgress?' · '+cloudProgress:'');
  }
  function showCloudProgress(value) {
    if (cloudProgress===value) return;
    cloudProgress=value;
    if (dialog.open && context && view) scaleLabel();
  }
  const retry=get('retry'), graphicsInfo=get('graphics-info');
  function modelLabel() {
    get('model').textContent=context.label;
    retry.hidden=graphicsInfo.hidden=!graphics?.software;
    retry.disabled=!data;
  }
  function explainFailure(reason,retried=false) {
    const details={
      disabled:'現在、ブラウザーがWebGLを無効と報告しています。設定がオンでも続く場合は、作業を保存してブラウザーを再起動してください。',
      context:'ブラウザーがWebGLを開始できませんでした。',
      shader:'WebGLの描画プログラムを準備できませんでした。',
      draw:'WebGLで地図を描画できませんでした。',
      lost:'WebGLの描画が中断しました。'
    };
    graphicsInfo.textContent=(retried ? '再試行に失敗しました。CPU表示を続けます。' : '')+details[reason];
  }
  function startWebGL(retried=false) {
    return volumeGraphics(canvas,showCloudProgress,contextLost,reason=>explainFailure(reason,retried));
  }
  function resumeSoftware() {
    if (!data) return;
    // After a completed GPU upload only the cloud metadata remains.
    // Recreate the identical 64-bin profiles from this forecast on loss.
    if (data.overview && !data.overview.volume) {
      data.overview=null;
      data.cloudStatus=undefined;
      void prepareClouds();
    }
    rebuild();
  }
  function contextLost(surface) {
    if (graphics?.canvas!==surface) return;
    graphics=null;
    showCloudProgress('');
    if (!dialog.open) return;
    graphics=canvasGraphics(canvas);
    explainFailure('lost');
    modelLabel();
    resumeSoftware();
  }
  // Check once on startup or manual retry, never in the animation loop.
  // The previous CPU image stays on top until the first WebGL frame succeeds.
  function drawFirstFrame(candidate,previous) {
    graphics=candidate;
    try {
      rebuild();
      render();
      if (!candidate.ready()) throw new Error('WebGL frame failed');
    } catch {
      candidate.clear(true);
      candidate.dispose();
      graphics=previous ?? canvasGraphics(canvas);
      explainFailure('draw',Boolean(previous));
      resumeSoftware();
      return;
    }
    if (previous) {
      previous.clear(true);
      canvas.focus({preventScroll:true});
    }
  }
  retry.onclick=()=>{
    if (!dialog.open || !data || !graphics?.software || retry.disabled) return;
    retry.disabled=true;
    const candidate=startWebGL(true);
    if (candidate) drawFirstFrame(candidate,graphics);
    modelLabel();
    mapStatus();
    if (graphics.software) graphicsInfo.scrollIntoView({block:'nearest'});
  };
  async function frame() {
    clearMapPointers();
    birdButton.disabled=true;
    if (bird) toggleBird(false,true);
    controller?.abort();
    clockStart=Date.now(); updateSun();
    const { end: start, run }=context;
    const request=new AbortController();
    controller=request;
    data=grid=null;
    setWindLayers([]);
    windStrata.clear(); flow=null; windView=null; windUploadPending=false; windColors.setLines([]);
    get('names').hidden=true;
    // Keep the ground buffers until the incoming selection proves compatible.
    // With a null grid neither the old weather nor its pressure map is drawn.
    readout(); legend(); refresh();
    message('風・気温・湿度の鉛直分布を読み込み中…');
    try {
      graphics??=startWebGL() ?? canvasGraphics(canvas);
      modelLabel();
      const fields=await load(context.key,run,start,request.signal);
      if (request.signal.aborted) return;
      data=fields;
      setWindLayers(fields.levels);
      showStyle();
      void prepareGroundPhase(); void prepareClouds();
      cameraChanged();
      if (!reuseGround()) {
        if (graphics.software) rebuild();
        else drawFirstFrame(graphics);
      }
      get('names').hidden=false;
      birdButton.disabled=false;
      message('');
      modelLabel();
    } catch (error) {
      if (!request.signal.aborted) {
        stopGround(); graphics?.clear(); data=grid=null;
        message(error.message || 'この時刻の3Dデータを取得できません。');
      }
    }
  }
  function clear() {
    cancelLocatorWarp();
    stopWheel();
    clearTimeout(motionTimer);
    lastPose=lastLook=null; fastMotion=false;
    history.length=0; get('back').disabled=true;
    birdButton.disabled=true;
    if (bird) toggleBird(false,true);
    clearInterval(solarTimer); stopGround(); town.clear(); imagery.clear(); cloudFrames=new WeakMap();
    controller?.abort(); locationRequest?.abort(); clearTimeout(settled);
    cancelAnimationFrame(animation); animation=0; clearMapPointers();
    last=lastRain=0; cameraReadoutPending=false;
    clearTimeout(recenterTimer); recenterTimer=0;
    data=grid=null; graphics?.clear(true); context=null;
    flow=null; windColors.setLines([]);
    coastData.pause();
    for (const {overlay} of groundLines) overlay.hide();
    if (graphics?.software) graphics=null;
    view=null;
    syncLocator();
    get('init').removeAttribute('datetime');
    get('init').textContent='';
    get('ft').textContent='';
    message('');
  }
  return { clear, select(next) {
    const first=!context;
    context=next;
    get('init').dateTime=next.run;
    get('init').textContent=next.formatTime(next.run)+' JST';
    get('ft').textContent='FT3';
    if (first) {
      city=cityPoint=null;
      get('model').textContent=next.label;
      if (get('coast').checked) coastData.open(next.geometry.coast);
      home();
      if (get('prefectures').checked) void updatePrefectures();
      if (get('amedas').checked) void updateAmedas();
      solarTimer=setInterval(()=>{
        if (!document.hidden && get('solar').checked) { updateSun(); refresh(); }
      },5000);
    }
    frame();
  } };
}
