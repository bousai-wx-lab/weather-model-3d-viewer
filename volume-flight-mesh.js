// Positions, unit normals, sRGB and gloss share the main vertex buffer.
const stride=10;
const rgb=color=>typeof color==='number' ? color : parseInt(color.slice(1),16);
const circles=new Map();
function circle(n) {
  let ring=circles.get(n);
  if (!ring) {
    ring=new Float64Array(2*n);
    for (let i=0;i<n;i++) {
      const t=2*Math.PI*i/n;
      ring[i*2]=Math.cos(t);
      ring[i*2+1]=Math.sin(t);
    }
    circles.set(n,ring);
  }
  return ring;
}

function grow(array,size) {
  let length=array.length;
  while (length<size) length*=2;
  const larger=new array.constructor(length);
  larger.set(array);
  return larger;
}

function put(v,k,x,y,z,nx,ny,nz,color,gloss) {
  v[k]=x; v[k+1]=y; v[k+2]=z;
  v[k+3]=nx; v[k+4]=ny; v[k+5]=nz;
  v[k+6]=(color>>16&255)/255;
  v[k+7]=(color>>8&255)/255;
  v[k+8]=(color&255)/255;
  v[k+9]=gloss;
}

function same(v,k,l) {
  const x=v[k]-v[l],y=v[k+1]-v[l+1],z=v[k+2]-v[l+2];
  return x*x+y*y+z*z<1e-12;
}

function accumulate(v,k,x,y,z) {
  v[k+3]+=x; v[k+4]+=y; v[k+5]+=z;
}

function normalize(v,k) {
  const x=v[k+3],y=v[k+4],z=v[k+5];
  const length=Math.sqrt(x*x+y*y+z*z);
  if (length>0) {
    v[k+3]=x/length; v[k+4]=y/length; v[k+5]=z/length;
  } else v[k+5]=1;
}

export class FlightMesh {
  constructor() {
    this.vertices=new Float32Array(8192*stride);
    this.indices=new Uint32Array(32768);
    this.shared=new Uint32Array(512);
    this.reset();
  }
  reset() {
    if (this.feathers) this.feathers.fill(0,0,this.vertexCount*2);
    this.hasFeathers=false;
    this.vertexCount=0;
    this.indexCount=0;
  }
  reserve(vertices,indices) {
    const size=(this.vertexCount+vertices)*stride;
    if (size>this.vertices.length) this.vertices=grow(this.vertices,size);
    if (this.feathers && size>5*this.feathers.length) this.feathers=grow(this.feathers,2*(this.vertexCount+vertices));
    const count=this.indexCount+indices;
    if (count>this.indices.length) this.indices=grow(this.indices,count);
  }
  vertex(p,normal,color,gloss=.2) {
    this.reserve(1,0);
    const i=this.vertexCount++;
    put(this.vertices,i*stride,p[0],p[1],p[2],normal[0],normal[1],normal[2],rgb(color),gloss);
    normalize(this.vertices,i*stride);
    return i;
  }
  face(i,j,k) {
    const at=this.indexCount;
    if (at+3>this.indices.length) this.reserve(0,3);
    const t=this.indices;
    t[at]=i; t[at+1]=j; t[at+2]=k;
    this.indexCount=at+3;
  }
  tri(a,b,c,color,gloss=.2) {
    this.flat(a,b,c,null,rgb(color),gloss);
  }
  quad(a,b,c,d,color,gloss=.2) {
    this.flat(a,b,c,d,rgb(color),gloss);
  }
  flat(a,b,c,d,color,gloss) {
    this.reserve(d ? 4 : 3,d ? 6 : 3);
    const i=this.vertexCount,v=this.vertices;
    // Cross the diagonals for quads, including those with a collapsed edge.
    const end=d || a;
    const x=c[0]-a[0],y=c[1]-a[1],z=c[2]-a[2];
    const u=end[0]-b[0],w=end[1]-b[1],h=end[2]-b[2];
    const nx=y*h-z*w,ny=z*u-x*h,nz=x*w-y*u;
    const length=Math.sqrt(nx*nx+ny*ny+nz*nz);
    if (!length) return;
    const count=d ? 4 : 3;
    for (let j=0;j<count;j++) {
      const p=j===0 ? a : j===1 ? b : j===2 ? c : d;
      put(v,(i+j)*stride,p[0],p[1],p[2],nx/length,ny/length,nz/length,color,gloss);
    }
    this.vertexCount+=count;
    this.face(i,i+1,i+2);
    if (d) this.face(i,i+2,i+3);
  }

  // du × dv gives the front face. The renderer lights both sides of a
  // single sheet, so feathers and other thin surfaces need only one pass.
  grid(nu,nv,point,color,gloss=.2,feather=false) {
    const width=nu+1,count=width*(nv+1),base=this.vertexCount;
    this.reserve(count,nu*nv*6);
    if (count>this.shared.length) this.shared=grow(this.shared,count);
    const v=this.vertices,shared=this.shared;
    if (feather) {
      this.hasFeathers=true;
      this.feathers??=new Uint8Array(2*v.length/stride);
    }
    const varying=typeof color==='function',paint=varying ? 0 : rgb(color);
    for (let j=0;j<=nv;j++) for (let i=0;i<=nu;i++) {
      const u=i/nu,t=j/nv,p=point(u,t);
      const l=j*width+i,k=(base+l)*stride;
      if(feather) {
        // Reserve zero for untextured surfaces. Local coordinates keep
        // the shaft and barbs attached while the wing bends.
        this.feathers[(base+l)*2]=1+Math.round(254*u);
        this.feathers[(base+l)*2+1]=Math.round(255*t);
      }
      put(v,k,p[0],p[1],p[2],0,0,0,varying ? rgb(color(u,t)) : paint,gloss);
      // Keep separate colours on closed seams, but accumulate area normals
      // in one location there and at collapsed rows/columns such as poles.
      let source=k;
      if (i && same(v,k,k-stride)) source=shared[l-1];
      else if (j && same(v,k,k-width*stride)) source=shared[l-width];
      else if (i===nu && same(v,k,k-nu*stride)) source=shared[l-nu];
      else if (j===nv && same(v,k,k-nv*width*stride)) source=shared[i];
      shared[l]=source;
    }
    this.vertexCount+=count;
    for (let j=0;j<nv;j++) for (let i=0;i<nu;i++) {
      const l=j*width+i,k=base+l;
      const a=shared[l],b=shared[l+1],c=shared[l+width],d=shared[l+width+1];
      if (a!==b && b!==d && a!==d) this.face(k,k+1,k+width+1);
      if (a!==c && c!==d && a!==d) this.face(k,k+width+1,k+width);
      // The cross of these diagonals sums both triangle normals without
      // favouring either endpoint of the triangulation diagonal.
      const dx=v[d]-v[a],dy=v[d+1]-v[a+1],dz=v[d+2]-v[a+2];
      const ex=v[c]-v[b],ey=v[c+1]-v[b+1],ez=v[c+2]-v[b+2];
      const x=dy*ez-dz*ey,y=dz*ex-dx*ez,z=dx*ey-dy*ex;
      accumulate(v,a,x,y,z); accumulate(v,b,x,y,z);
      accumulate(v,c,x,y,z); accumulate(v,d,x,y,z);
    }
    for (let l=0;l<count;l++) {
      const k=(base+l)*stride,source=shared[l];
      if (source===k) normalize(v,k);
      else {
        v[k+3]=v[source+3]; v[k+4]=v[source+4]; v[k+5]=v[source+5];
      }
    }
  }

  oval(center,radii,color,gloss=.2,n=12) {
    n=Math.max(3,Math.floor(n));
    const rows=Math.max(3,Math.ceil(n/2)),base=this.vertexCount;
    this.reserve(2+(rows-1)*n,6*(rows-1)*n);
    const v=this.vertices,ring=circle(n),latitude=circle(2*rows);
    const x=center[0],y=center[1],z=center[2];
    const rx=Math.abs(radii[0]),ry=Math.abs(radii[1]),rz=Math.abs(radii[2]);
    const ix=1/Math.max(rx,1e-9),iy=1/Math.max(ry,1e-9),iz=1/Math.max(rz,1e-9);
    const paint=rgb(color);
    put(v,this.vertexCount++*stride,x,y,z-rz,0,0,-1,paint,gloss);
    for (let j=1;j<rows;j++) {
      const r=latitude[2*j+1],h=-latitude[2*j],start=this.vertexCount;
      for (let i=0;i<n;i++) {
        const u=ring[i*2]*r,w=ring[i*2+1]*r;
        // Transform a sphere normal by the inverse transpose of its scale.
        const nx=u*ix,ny=w*iy,nz=h*iz,s=1/Math.sqrt(nx*nx+ny*ny+nz*nz);
        put(v,this.vertexCount++*stride,x+rx*u,y+ry*w,z+rz*h,nx*s,ny*s,nz*s,paint,gloss);
        const a=start+i,b=start+(i+1)%n;
        if (j===1) this.face(base,b,a);
        else {
          this.face(a-n,b-n,b);
          this.face(a-n,b,a);
        }
      }
    }
    const top=this.vertexCount++;
    put(v,top*stride,x,y,z+rz,0,0,1,paint,gloss);
    for (let i=0;i<n;i++) this.face(top-n+i,top-n+(i+1)%n,top);
  }

  tube(a,b,ra,rb,color,gloss=.2,n=8) {
    const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2];
    const length=Math.sqrt(dx*dx+dy*dy+dz*dz);
    if (!length || (!ra && !rb)) return;
    n=Math.max(3,Math.floor(n));
    this.reserve(2+4*n,12*n);
    const v=this.vertices,ring=circle(n),paint=rgb(color);
    const x=dx/length,y=dy/length,z=dz/length;
    // Choose a reference away from the tube axis, including vertical tubes.
    const vertical=Math.abs(z)>.9;
    const s=1/Math.sqrt(y*y+(vertical ? z*z : x*x));
    const ux=vertical ? 0 : y*s,uy=vertical ? z*s : -x*s,uz=vertical ? -y*s : 0;
    const vx=y*uz-z*uy,vy=z*ux-x*uz,vz=x*uy-y*ux;
    const slope=(ra-rb)/length,cos=1/Math.sqrt(1+slope*slope);
    const start=this.vertexCount,end=start+1;
    put(v,this.vertexCount++*stride,a[0],a[1],a[2],-x,-y,-z,paint,gloss);
    put(v,this.vertexCount++*stride,b[0],b[1],b[2],x,y,z,paint,gloss);
    for (let i=0;i<n;i++) {
      const u=ring[2*i],w=ring[2*i+1];
      const rx=u*ux+w*vx,ry=u*uy+w*vy,rz=u*uz+w*vz;
      const nx=(rx+slope*x)*cos,ny=(ry+slope*y)*cos,nz=(rz+slope*z)*cos;
      const ax=a[0]+ra*rx,ay=a[1]+ra*ry,az=a[2]+ra*rz;
      const bx=b[0]+rb*rx,by=b[1]+rb*ry,bz=b[2]+rb*rz;
      // Duplicate the rims so the caps stay flat and the sides stay smooth.
      const k=this.vertexCount,next=start+2+4*((i+1)%n);
      put(v,this.vertexCount++*stride,ax,ay,az,nx,ny,nz,paint,gloss);
      put(v,this.vertexCount++*stride,bx,by,bz,nx,ny,nz,paint,gloss);
      put(v,this.vertexCount++*stride,ax,ay,az,-x,-y,-z,paint,gloss);
      put(v,this.vertexCount++*stride,bx,by,bz,x,y,z,paint,gloss);
      if (ra) {
        this.face(k,next,next+1);
        this.face(start,next+2,k+2);
      }
      if (rb) {
        this.face(k,next+1,k+1);
        this.face(end,k+3,next+3);
      }
    }
  }
}
