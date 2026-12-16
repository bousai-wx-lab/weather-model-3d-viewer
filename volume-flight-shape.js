// Small surfaces shared by the flight models. Right, forward, up in model space.
export const mix=(a,b,t)=>a+(b-a)*t;
export const blend=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t),mix(a[2],b[2],t)];
export function ease(a,b,t) {
  const u=Math.min(1,Math.max(0,(t-a)/(b-a)));
  return u*u*(3-2*u);
}
export function tint(rgb,light) {
  const s=Math.max(0,light);
  return Math.min(255,(rgb>>16)*s)<<16 | Math.min(255,(rgb>>8&255)*s)<<8 | Math.min(255,(rgb&255)*s)|0;
}

export function loft(mesh,rows,color,gloss=.2,n=16) {
  const last=rows.length-1;
  mesh.grid(n,last,(u,v)=>{
    const [x,y,z,rx,ry]=rows[Math.round(v*last)],a=2*Math.PI*u;
    return [x+rx*Math.cos(a),y+ry*Math.sin(a),z];
  },color,gloss);
}

// Transport one cross-section along the centre line. This keeps thin curved
// trim, reins and straps continuous at bends without stacking capped cylinders.
export function stroke(mesh,points,radii,color,gloss=.2,n=8) {
  const last=points.length-1;
  const radius=i=>typeof radii==='number'?radii:radii[i];
  if(last===1) return mesh.tube(points[0],points[1],radius(0),radius(1),color,gloss,n);
  const rings=[];
  let ax=1,ay=0,az=0;
  for(let i=0;i<=last;i++) {
    const p=points[Math.max(0,i-1)],q=points[Math.min(last,i+1)];
    const dx=q[0]-p[0],dy=q[1]-p[1],dz=q[2]-p[2];
    const d=Math.hypot(dx,dy,dz)||1,x=dx/d,y=dy/d,z=dz/d;
    let bx=y*az-z*ay,by=z*ax-x*az,bz=x*ay-y*ax;
    if(bx*bx+by*by+bz*bz<1e-6) {
      if(Math.abs(z)<.9) { bx=y; by=-x; bz=0; }
      else { bx=-z; by=0; bz=x; }
    }
    const norm=Math.hypot(bx,by,bz)||1;
    bx/=norm; by/=norm; bz/=norm;
    ax=by*z-bz*y; ay=bz*x-bx*z; az=bx*y-by*x;
    rings.push([ax,ay,az,bx,by,bz]);
  }
  const base=mesh.vertexCount;
  mesh.grid(n,last,(u,v)=>{
    const i=Math.round(v*last),p=points[i],r=radius(i),frame=rings[i];
    const c=r*Math.cos(2*Math.PI*u),s=r*Math.sin(2*Math.PI*u);
    return [p[0]+frame[0]*c+frame[3]*s,p[1]+frame[1]*c+frame[4]*s,p[2]+frame[2]*c+frame[5]*s];
  },color,gloss);
  for(const i of [0,last]) {
    if(!radius(i)) continue;
    const a=points[i],b=points[i?last-1:1];
    const cap=mesh.vertex(a,[a[0]-b[0],a[1]-b[1],a[2]-b[2]],color,gloss);
    const row=base+i*(n+1);
    for(let j=0;j<n;j++) mesh.face(cap,row+j+(i?0:1),row+j+(i?1:0));
  }
}

// The chase view looks down onto a level model. A dive progressively shows
// the underside. Only the change of heading can introduce yaw in the air.
export function attitude({turn=0,bank=0,flightAngle=0,pitchLag=0,diveBlend,grounded=0,
  approach=0,landing=-1,launch=-1},
  {pitch=.56,yaw=.54,roll=.74,restYaw=1.04,restPitch=.2,zoom=1}={}) {
  const parked=launch>=0?1-ease(.02,.32,launch):landing>=0?ease(.09,.91,landing):grounded;
  const settle=landing>=0?1:launch>=0?1-ease(.27,.83,launch):Math.max(grounded,approach);
  const slope=Math.sin(flightAngle)/Math.sin(1.26);
  const dive=diveBlend??ease(0,.12,-slope);
  const elevation=pitch+.56*slope+.23*pitchLag-(pitch+.12)*dive;
  return {pitch:mix(elevation,restPitch,settle),yaw:mix(turn*yaw,restYaw,parked),
    roll:bank*roll*(1-settle),zoom};
}
