// Heights are true ground clearance in metres. The renderer uses kilometres.
const bound=(x,min,max)=>Math.min(max,Math.max(min,x));
export const maximumHeight=40000000;
const logRange=Math.log(maximumHeight/1000);
// The first 998 steps are metres. Retain the unrounded camera position
// separately so that a wheel event never snaps to a slider stop.
export function fromSlider(value) {
  return value<=1000 ? value : Math.round(1000*Math.exp((value-1000)*logRange/3000));
}
export function toSlider(height) {
  return Math.round(height<=1000 ? height : 1000+3000*Math.log(height/1000)/logRange);
}
export function heightText(metres) {
  if (!Number.isFinite(metres)) return '—';
  const km=Math.abs(metres)>=1000;
  return (km ? metres/1000 : metres).toLocaleString('ja-JP',{
    maximumFractionDigits:km && Math.abs(metres)<100000 ? 3 : km ? 1 : 0
  })+(km ? ' km' : ' m');
}
// Keep the chosen relief throughout the flight envelope. Above it only
// the first 20 km are stretched, so space doesn't shrink the globe 50-fold.
export function reliefAt(height,factor) {
  return 1+(factor-1)*Math.min(1,20000/Math.max(2,height));
}
export function levelStep(height) {
  return .00045*Math.max(5,height);
}
export function spaceBlend(height) {
  const t=bound(Math.log(Math.max(1,height)/20000)/Math.log(25),0,1);
  return t*t*(3-2*t);
}
export function lookLimit(height,scale,radius) {
  // In space the centre ray must continue to hit the globe.
  const cone=Math.asin(radius/(radius+height*scale/1000));
  return -Math.PI/2+spaceBlend(height)*(Math.PI-.86*cone);
}
// Camera clearance in metres and kilometres per notch on a level course.
// Retain fine control at ground level and blend back into the space scale.
const travelSteps=[[10,levelStep(10)],[100,.8],[500,2],[1000,3],[5000,8],
  [10000,15],[30000,25],[100000,levelStep(100000)]];
export function mapStep(height) {
  if (height<=10 || height>=100000) return levelStep(height);
  for (let i=1;i<travelSteps.length;i++) {
    const [end,to]=travelSteps[i];
    if (height<=end) {
      const [start,from]=travelSteps[i-1];
      return from+(to-from)*(height-start)/(end-start);
    }
  }
  return levelStep(height);
}
export function travelLimit(height,ticks,pitch,scale) {
  const h=Math.cos(pitch),v=Math.sin(pitch)/scale;
  const count=Math.abs(ticks);
  const fraction=-Math.expm1(Math.log(.8)*count);
  // Restore oblique travel without accelerating a vertical climb or dive.
  const tilt=bound((h-.25)/.5,0,1);
  const base=levelStep(height);
  const step=base+(mapStep(height)-base)*tilt*tilt*(3-2*tilt);
  let km=step*count/Math.hypot(h,v);
  if (v*ticks<0) km=Math.min(km,height*Math.expm1(-Math.log(.8)*count)/(1000*Math.abs(v)));
  else if (h<1e-8) km=height*fraction/(1000*Math.abs(v));
  return {km,fraction};
}
export function acceleration(burst,height) {
  return 1+bound((burst-1)/4,0,1)*bound(Math.log10(Math.max(10,height)/10)/3,0,1)*1.25;
}
const rad=Math.PI/180;
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
function frame(lon,lat) {
  const c=Math.cos(lon*rad),s=Math.sin(lon*rad),a=Math.cos(lat*rad),b=Math.sin(lat*rad);
  return {up:[a*c,a*s,b],east:[-s,c,0],north:[-b*c,-b*s,a]};
}
// Rotate the camera frame as a rigid body to keep a grabbed point under
// the pointer, including when dragging across a pole or the date line.
export function globeTurn(view,from,to) {
  const a=frame(...from).up,b=frame(...to).up,axis=cross(a,b);
  const k=1+dot(a,b);
  if (k<1e-7) return null;
  function rotate(v) {
    const first=cross(axis,v),second=cross(axis,first);
    return v.map((x,i)=>x+first[i]+second[i]/k);
  }
  const {up,east,north}=frame(view.lon,view.lat);
  const [x,y,z]=rotate(up);
  const right=rotate(east.map((v,i)=>v*Math.cos(view.yaw)+north[i]*Math.sin(view.yaw)));
  const lon=Math.atan2(y,x)/rad,lat=Math.atan2(z,Math.hypot(x,y))/rad;
  const destination=frame(lon,lat);
  return {lon,lat,yaw:Math.atan2(dot(right,destination.north),dot(right,destination.east))};
}
