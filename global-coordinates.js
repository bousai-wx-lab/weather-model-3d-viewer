const rad=Math.PI/180;

// Also the signed shortest delta when called with lon1 - lon0.
export function wrapLongitude(lon) {
  return lon-360*Math.floor((lon+180)/360);
}

export function coordinateLabel(lon,lat) {
  lon=wrapLongitude(lon);
  return Math.abs(lat).toFixed(2)+(lat<0 ? '°S ' : '°N ')+Math.abs(lon).toFixed(2)+(lon<0 ? '°W' : '°E');
}

// Rotate the local radial vector along a great circle. The third component
// transports the camera's heading (yaw increases westward) over the same arc.
// A preview or a terrain probe can ignore it without changing the camera.
export function surfaceOffset(lon,lat,east,north,radius) {
  const distance=Math.hypot(east,north);
  if (!distance) return [wrapLongitude(lon),lat,0];
  const s=Math.sin(lat*rad),c=Math.cos(lat*rad);
  const sd=Math.sin(distance/radius),cd=Math.cos(distance/radius);
  const e=east/distance,n=north/distance;
  const x=c*cd-s*n*sd,y=e*sd,z=s*cd+c*n*sd;
  const horizontal=Math.hypot(x,y);
  // At the pole itself retain the incoming meridian as the local frame.
  if (horizontal<1e-15) return [wrapLongitude(lon),Math.sign(z)*90,0];
  const turn=Math.atan2(e,n)-Math.atan2(e*c,n*c*cd-s*sd);
  return [wrapLongitude(lon+Math.atan2(y,x)/rad),Math.atan2(z,horizontal)/rad,
    Math.atan2(Math.sin(turn),Math.cos(turn))];
}

export function surfaceCourse(lon,lat,targetLon,targetLat,radius) {
  const delta=wrapLongitude(targetLon-lon)*rad;
  const s=Math.sin(lat*rad),c=Math.cos(lat*rad);
  const st=Math.sin(targetLat*rad),ct=Math.cos(targetLat*rad);
  const east=ct*Math.sin(delta),north=c*st-s*ct*Math.cos(delta);
  const arc=Math.atan2(Math.hypot(east,north),s*st+c*ct*Math.cos(delta));
  return {distance:arc*radius,bearing:Math.atan2(east,north)};
}
