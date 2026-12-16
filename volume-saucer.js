import {attitude,ease,tint,loft} from './volume-flight-shape.js?v=flight-12-1';

const {sin,cos,PI}=Math;
const tau=2*PI;
const alloy=0xb8cedf,pearl=0xe4eff4,gunmetal=0x364561,night=0x101830;
const copper=0xe8873d,ice=0x8bffff,blue=0x148cbe;
const at=(a,r,z)=>[r*sin(a),r*cos(a),z];
const shell=[
  [0,-18,night],[17,-17,gunmetal],[25,-16,alloy],[35,-13.7,pearl],
  [43,-11.7,alloy],[55,-8,0x68839f],[65,-6,gunmetal],[72,-5,0x253045],
  [76,-4.9,pearl],[78,-4.1,alloy],[79,-2.9,0x72859e],[79,2.9,gunmetal],
  [78,4.1,0x9fb5d1],[76,4.9,pearl],[70,5.3,alloy],[64,6.4,0x819bb9],
  [54,9.7,pearl],[44,13,alloy],[35,15.2,0x708eab],[0,16,night]
];

export function drawSaucer(mesh,state) {
  const {phase=0,grounded=0,launch=-1,landing=-1,approach=0}=state;
  const legs=launch>=0?1-ease(.36,.81,launch):landing>=0?1:Math.max(grounded,ease(.03,.82,approach));
  const compression=3*ease(0,.13,landing)*(1-ease(.13,.48,landing));
  const power=launch>=0?ease(0,.28,launch):landing>=0?1-ease(.14,.89,landing):1-grounded;
  const pulse=.76+.24*cos(phase*.5);
  const ring=(r,z,w,h,color,gloss=.6)=>{
    mesh.grid(72,6,(u,v)=>at(u*tau,r+w*cos(v*tau),z+h*sin(v*tau)),color,gloss);
  };
  // Spun metal. The rim lights travel around the hull independently of
  // the fixed gold bow markings, so the pilot can still read the heading.
  mesh.grid(84,shell.length-1,(u,v)=>{
    const [r,z]=shell[Math.round(v*(shell.length-1))];
    return at(u*tau,r,z);
  },(u,v)=>tint(shell[Math.round(v*(shell.length-1))][2],.94+.06*cos(12*PI*u)),.71);
  ring(78.9,0,.6,3.1,night,.22);
  ring(79.1,0,.8,1.13,tint(blue,.6+.56*power));
  for(let i=0;i<24;i++) {
    const a=tau*i/24;
    const wave=.5+.5*cos(3*a-phase*1.48);
    const light=tint(i%4===0?0xff9644:ice,.56+power*(.22+.52*wave));
    mesh.grid(5,4,(u,v)=>at(a+(u-.5)*.17,80.3,2.3*(v*2-1)*(.84+.16*sin(PI*u))),light,.24);
  }
  for(const sign of [-1,1]) {
    const z=sign*5.5;
    ring(67,z,.63,.48,gunmetal);
    ring(69,z,.64,.48,copper);
  }
  // Recessed scallops, ports and countersunk fasteners on the shoulder.
  for(let i=0;i<12;i++) {
    const a=tau*i/12;
    const panel=(r,w,h,color)=>{
      mesh.grid(16,3,(u,v)=>{
        const t=u*tau,s=r*v;
        return at(a+sin(t)*s*w,51+cos(t)*s*6,10.72+h-cos(t)*s*1.97);
      },color,.46);
    };
    panel(1.14,.169,.26,gunmetal);
    panel(.94,.166,.49,night);
    panel(.72,.156,.72,i===0?0xff9c36:tint(ice,.43+.72*power*(.7+.3*cos(phase*.82+2*a))));
    const edge=a+PI/12;
    mesh.tube(at(edge,41,13.93),at(edge,63,6.82),.37,.29,0x47617a,.42,5);
    for(const r of [43,61]) mesh.oval(at(edge,r,13.6-(r-43)*.327),[.88,.88,.57],pearl,.8,6);
  }
  ring(36,15.2,3,2.06,gunmetal);
  ring(36.2,16.4,1.83,1.22,copper);
  ring(34.3,17.3,1.61,1.16,night);
  // Canopy glass is shaded from a dark horizon to a turquoise skylight.
  // The asymmetrical reflected bands follow the curved surface.
  const glass=(a,t,off=0)=>at(a,(33.6+off)*cos(t*PI/2),16.7+(27.4+off)*sin(t*PI/2));
  mesh.grid(64,16,(u,v)=>glass(u*tau,v),(u,v)=>{
    const h=sin(v*PI/2),f=.5+.5*cos(u*tau+1.21);
    const light=h*(.39+.61*f);
    return (10+29*light)<<16 | (36+168*light)<<8 | (78+155*light)|0;
  },.91);
  for(const [a,w,t,h] of [[4.03,.58,.55,.082],[4.87,.18,.55,.045],[2.5,.36,.19,.018]]) {
    mesh.grid(12,3,(u,v)=>glass(a+(u-.5)*w,t+.09*u+(v-.5)*h*sin(PI*u)**.53,.18),0xa9f9ff,.38);
  }
  // A fluted underside surrounds the annular ion engine.
  ring(29,-15.7,2.4,1.54,gunmetal);
  ring(25.5,-17,1.64,1.42,copper);
  ring(21,-17.7,2.92,1.76,night);
  ring(18,-18.2,2.1,1.6,tint(ice,.4+power*pulse));
  mesh.oval([0,0,-17],[15.7,15.7,6.4],tint(blue,.55+power*pulse),.8,24);
  for(let i=0;i<24;i++){
    const a=i*tau/24+phase*.093;
    mesh.grid(3,2,(u,v)=>at(a+u*.127+.19*v,5+9*v,-23.75+3.95*v*v),
      tint(ice,.47+.68*power),.52);
  }
  for(let i=0;i<3;i++){
    const a=i*tau/3;
    mesh.oval(at(a,44,-10.1),[8.9,8.9,4.54],gunmetal,.47);
    mesh.oval(at(a,44,-12.8),[6.6,6.6,2.39],night,.4);
    if(!legs) continue;
    const z=-10.4-legs*21.7+compression;
    const b=at(a,44+legs*8,z),k=at(a,44+legs*3,z*.46-6);
    mesh.tube(at(a,44,-11),k,3.43,3.04,gunmetal,.53,12);
    mesh.tube(k,b,1.84,1.62,alloy,.86,12);
    mesh.oval(k,[3.5,3.5,2.4],copper,.64);
    loft(mesh,[[...b,4,4],[b[0],b[1],z-2.2,8,8],[b[0],b[1],z-3.6,8,8],
      [b[0],b[1],z-3.6,0,0]],(u,v)=>v<.5?alloy:gunmetal,.58);
  }
  // Scale about the steering centre, including the suspension and shadow.
  const scale=2/3;
  const pose=attitude(state,{pitch:.43,roll:.52,restPitch:.16,restYaw:.45,zoom:1.06*scale});
  return {...pose,centerY:75+(3+compression)*legs*scale,shadowY:75+42*scale,shadowWidth:78*scale};
}
