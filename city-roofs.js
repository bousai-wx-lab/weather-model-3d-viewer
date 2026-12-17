// Overture attributes describe a roof type, not a surveyed surface. Preserve
// the original footprint, courtyards and total height when fitting profiles.
const palette={
  brick:[.68,.37,.27],red:[.72,.31,.24],brown:[.52,.36,.27],copper:[.37,.58,.52],
  terracotta:[.75,.41,.25],roof_tiles:[.64,.36,.26],tile:[.68,.39,.27],tiles:[.66,.38,.24],
  slate:[.34,.39,.44],concrete:[.72,.71,.67],stone:[.73,.69,.59],plaster:[.85,.82,.76],
  glass:[.47,.64,.73],metal:[.6,.67,.7],zinc:[.52,.57,.6],steel:[.53,.62,.67],
  asphalt:[.38,.39,.4],wood:[.62,.46,.3],grass:[.42,.55,.31],green:[.31,.51,.36],
  grey:[.59,.6,.61],gray:[.59,.6,.61],dark_grey:[.36,.38,.41],white:[.92,.92,.91],
  black:[.22,.24,.27],blue:[.34,.45,.66],yellow:[.9,.79,.52],beige:[.86,.8,.68]
};
export function pigment(color,material,fallback) {
  const key=(color || '').toLowerCase();
  if (/^#[0-9a-f]{3}([0-9a-f]{3})?$/.test(key)) {
    const n=Number.parseInt(key.length===4 ? key.slice(1).replace(/./g,'$&$&') : key.slice(1),16);
    return [16,8,0].map(i=>.08+.86*((n>>i)&255)/255);
  }
  return Object.hasOwn(palette,key) ? palette[key] :
    Object.hasOwn(palette,material) ? palette[material] : fallback;
}

const slopes=new Set(['gabled','hipped','half_hipped','pyramidal','skillion','mansard','gambrel',
  'saltbox','round','dome','onion','conical','cone','gabled_height_moved','quadruple_saltbox']);

// Clip a triangular patch to the two sides of a crease. Linear interpolation
// preserves the outside edge, including shared vertices of courtyard roofs.
function divide(polygons,plane) {
  const result=[];
  for (const poly of polygons) {
    let a=poly.at(-1),u=plane(a);
    const lo=[],hi=[];
    for (const b of poly) {
      const v=plane(b);
      if (u*v<0) {
        const t=u/(u-v),p=[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])];
        hi.push(p);lo.push(p);
      }
      if (v<=0) lo.push(b);
      if (v>=0) hi.push(b);
      a=b;u=v;
    }
    if (lo.length>=3) result.push(lo);
    if (hi.length>=3 && !(hi.length===poly.length && lo.length===poly.length)) result.push(hi);
  }
  return result;
}

export function roofMesh(b,rings,x,y) {
  const shape=b.shape;
  if (!slopes.has(shape) || b.roof.length>90 || b.height-b.minHeight<.35) return null;
  const outer=rings[0];
  let longest=0,nx=0,ny=1,a=outer.at(-1);
  for (const p of outer) {
    const dx=p[0]-a[0],dy=p[1]-a[1],length=Math.hypot(dx,dy);
    if (length>longest) {longest=length;nx=-dy/length;ny=dx/length;}
    a=p;
  }
  if (Number.isFinite(b.direction)) {
    nx=Math.sin(b.direction*Math.PI/180);ny=Math.cos(b.direction*Math.PI/180);
  } else if (b.orientation==='across') [nx,ny]=[-ny,nx];
  const u=p=>p[0]*nx+p[1]*ny,v=p=>p[1]*nx-p[0]*ny;
  const left=Math.min(...outer.map(u)),right=Math.max(...outer.map(u));
  const front=Math.min(...outer.map(v)),back=Math.max(...outer.map(v));
  const w=(right-left)/2,l=(back-front)/2;
  if (!(w>.0001 && l>.0001)) return null;
  const top=b.height,span=top-b.minHeight;
  const rise=b.roofHeight>0 ? Math.min(b.roofHeight,span) :
    Math.min(span*.42,shape==='skillion' ? 2.2 : 6,Math.max(.65,w*530));
  const bottom=top-rise;
  const X=p=>(u(p)-left)/w-1,Y=p=>(v(p)-front)/l-1;
  const faces=[];
  if (rings.length===1 && ['dome','onion','cone','conical','pyramidal'].includes(shape)) {
    const cx=outer.reduce((sum,p)=>sum+p[0],0)/outer.length;
    const cy=outer.reduce((sum,p)=>sum+p[1],0)/outer.length;
    const sides=outer.map((p,i)=>{
      const q=outer[(i+1)%outer.length];
      return (p[0]-cx)*(q[1]-cy)-(p[1]-cy)*(q[0]-cx);
    });
    if (sides.every(k=>k>=-1e-12) || sides.every(k=>k<=1e-12)) {
      let low=outer.map(p=>[p[0],p[1],bottom]);
      const bands=shape==='dome' ? [[.924,.383],[.707,.707],[.383,.924]] :
        shape==='onion' ? [[1,.22],[.76,.52],[.27,.76]] : [];
      for (const [radius,h] of bands) {
        const high=outer.map(p=>[cx+radius*(p[0]-cx),cy+radius*(p[1]-cy),bottom+h*rise]);
        for (let i=0;i<low.length;i++) {
          const j=(i+1)%low.length;
          faces.push([low[i],low[j],high[i]],[high[i],low[j],high[j]]);
        }
        low=high;
      }
      const apex=[cx,cy,top];
      for (let i=0;i<low.length;i++) faces.push([low[i],low[(i+1)%low.length],apex]);
      return {faces,bottom};
    }
  }
  // The distance to the nearest eave defines a pitched or hipped roof.
  // Split on each crease before lifting, even if no footprint point lies
  // there. Gable end walls are closed with the same edge breakpoints.
  const cut=[],ridge=shape==='saltbox' ? .3 : 0;
  let height;
  if (shape==='skillion') height=p=>(1-X(p))*.5;
  else if (shape==='round') {
    for (let k=-3;k<=3;k++) cut.push(p=>X(p)-k/4);
    height=p=>Math.sqrt(Math.max(0,1-X(p)**2));
  } else {
    const hip=['hipped','half_hipped','pyramidal','mansard','quadruple_saltbox'].includes(shape);
    const scale=shape==='pyramidal' ? 1 : Math.max(1,l/w);
    const hipped=p=>(1-Math.abs(Y(p)))*scale+(shape==='half_hipped' ? .5 : 0);
    cut.push(p=>X(p)-ridge);
    if (hip) {
      cut.push(Y);
      for (const i of [-1,1]) for (const j of [-1,1])
        cut.push(p=>1+i*X(p)-((1+j*Y(p))*scale+(shape==='half_hipped' ? .5 : 0)));
    }
    height=p=>Math.min(hip ? hipped(p) : 1,X(p)<ridge ? (1+X(p))/(1+ridge) : (1-X(p))/(1-ridge));
    if (shape==='mansard' || shape==='gambrel') {
      const h=height;
      for (const i of [-1,1]) {
        cut.push(p=>X(p)-i*.67);
        if (hip) cut.push(p=>Y(p)-i*(1-.33/scale));
      }
      height=p=>Math.min(1,h(p)*2.15,.567+h(p)*.433);
    }
  }
  const lift=p=>[p[0],p[1],bottom+rise*Math.max(0,Math.min(1,height(p)))];
  for (const tri of b.roof) {
    let polygons=[tri.map(p=>[x(p[0]),y(p[1])])];
    for (const plane of cut) polygons=divide(polygons,plane);
    for (const poly of polygons) for (let k=2;k<poly.length;k++)
      faces.push([lift(poly[0]),lift(poly[k-1]),lift(poly[k])]);
    if (faces.length>420) return null;
  }
  const roofCount=faces.length;
  for (const ring of rings) {
    a=ring.at(-1);
    for (const p of ring) {
      const stops=[0,1];
      for (const plane of cut) {
        const da=plane(a),db=plane(p);
        if (da*db<0) stops.push(da/(da-db));
      }
      stops.sort((i,j)=>i-j);
      let prev=[a[0],a[1],bottom];
      for (const f of stops.slice(1)) {
        const next=[a[0]+(p[0]-a[0])*f,a[1]+(p[1]-a[1])*f,bottom];
        const m=lift(prev),n=lift(next);
        if (n[2]-bottom>.002) faces.push([prev,next,n]);
        if (m[2]-bottom>.002) faces.push([prev,n,m]);
        prev=next;
      }
      a=p;
    }
  }
  return {faces,roofCount,bottom};
}
