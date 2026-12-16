// Japanese rhinoceros beetle. The two hard wing cases lift clear before
// the separate fans open. The four-pronged horn is attached to the head.
import {mix,ease,blend,tint,stroke,attitude} from './volume-flight-shape.js?v=flight-12-1';

const {sin,cos,PI,sqrt,abs}=Math;
const tau=PI*2;
const shell=0x522416, amber=0x9e5030, horn=0x321c18, coal=0x1d1314;
const joint=0x311916, russet=0x693222, vein=0x643720;
// The longitudinal veins fork at the folding line and share nodes with
// the short cross veins. Points are (span, chord) on the curved membrane.
const veins=[
  [[0,0],[.24,.054],[.55,.055],[.84,.055],[1,0]],
  [[0,.13],[.28,.18],[.55,.12],[.74,.13],[.91,.21],[.99,.42]],
  [[.28,.18],[.46,.28],[.73,.29],[.91,.21]],
  [[.55,.12],[.52,.19],[.56,.28]],
  [[.74,.13],[.73,.29],[.86,.37],[.965,.57]],
  [[0,.21],[.25,.31],[.44,.39],[.66,.4],[.84,.56],[.963,.76]],
  [[.46,.28],[.44,.39],[.6,.51],[.79,.72],[.89,.97]],
  [[.73,.29],[.66,.4],[.6,.51]],
  [[0,.3],[.33,.5],[.45,.63],[.68,.83],[.74,.99]],
  [[.25,.31],[.33,.5],[.31,.71],[.38,.99]],
  [[0,.66],[.18,.7],[.29,.86],[.3,1]],
  [[0,.78],[.13,.83],[.17,.99]],
  [[.45,.63],[.48,.78],[.58,.985]]
];

function hindwing(mesh,side,open,phase,flutter) {
  if(open<=0) return;
  const lift=sin(phase)*.51, tip=sin(phase-.49)*.52+flutter;
  const root=lift*open-.04, fan=tip*open-.11;
  const cr=cos(root),sr=sin(root),cf=cos(fan),sf=sin(fan);
  const twist=cos(phase)*.25;
  function point(t,q,h=0) {
    const lead=-3.8+11*sin(t*2.64)-8*t**8;
    const chord=2.6+30.7*sqrt(Math.max(0,sin(PI*t)))+7*sin(2*PI*t)*(1-t);
    const y=lead-q*chord;
    const z=2.7+(.15+twist)*chord*(.28-q)+1.4*sin(q*PI)+.47*cos(q*23-2*t);
    const inner=40*Math.min(1,t/.54),outer=74*Math.max(0,t-.54);
    const span=12+inner*cr+outer*cf;
    const up=inner*sr+outer*sf+z-2.5*t**4;
    // The trailing lobe pleats first, then the distal half turns back
    // along the abdomen to fit completely beneath the wing case.
    const f=ease(.08*q+.16*t,.89+.11*t,open);
    return [side*mix(11-6*t-4*q,span,f),mix(-3-25*t-4*q,y,f),mix(4-3*t,up,f)+h];
  }
  mesh.grid(28,16,point,(t,q)=>{
    const glint=.85+.072*cos(21*q-2*t)+.1*t+.06*sin(PI*q);
    return tint(q<.1?0xcc8741:q>.92?0xb67037:q>.57?0xd99b58:0xeab76e,glint);
  },.41);
  for(const [index,path] of veins.entries()) {
    const nodes=[],radii=[],base=index===0?.95:index===1?.71:.51;
    for(let j=1;j<path.length;j++) {
      const [x,y]=path[j-1],[u,v]=path[j],n=Math.ceil(Math.max(abs(x-u)*24,abs(y-v)*12));
      for(let i=j===1?0:1;i<=n;i++) {
        const t=mix(x,u,i/n);
        nodes.push(point(t,mix(y,v,i/n),0));
        radii.push(base*(1-.45*t));
      }
    }
    stroke(mesh,nodes,radii,index<2?horn:vein,.33,5);
  }
  for(const edge of [0,1]){
    const points=[];
    for(let i=0;i<=28;i++)points.push(point(i/28,edge));
    stroke(mesh,points,edge?.33:.62,vein,.38,6);
  }
}

function wingCase(mesh,side,open) {
  // Pivot around the two humeri. Retain the convex cross-section when
  // opened so that the inside, rim and fluted outer shell share an edge.
  const lift=1.27*open, sweep=1.16*open, cant=.53*open;
  const a=cos(lift),b=sin(lift),c=cos(sweep),d=sin(sweep),e=cos(cant),f=sin(cant);
  const co=cos(.34*open),si=sin(.34*open);
  function point(u,t,h=0) {
    const angle=1.68*u;
    const r=sqrt(Math.max(0,1-((t-.35)/.65)**2));
    const thickness=h+.105*cos(61*u)*sin(t*PI);
    const x=.15+sin(angle)*(18.1*r+thickness)-10;
    const y=-40.7*t+2.4*u*(1-t);
    const z=cos(angle)*(13*r+thickness)-9-4*t*t;
    const v=z*e-x*f,w=x*e+z*f;
    const aft=y*a+v*b;
    const span=w*c-aft*d,up=v*a-y*b;
    return [side*(10+span*co+up*si),w*d+aft*c,9+up*co-span*si];
  }
  mesh.grid(24,18,(u,v)=>point(u,v),(u,v)=>
    tint(u<.04||u>.95?horn:russet,1.17-.19*v+.15*cos(61*u)*sin(PI*v)),.71);
  for(const edge of [0,1]){
    const rim=[];
    for(let i=0;i<=18;i++)rim.push(point(edge,i/18));
    stroke(mesh,rim,.52,horn,.59);
  }
  const lip=[];
  for(let i=0;i<=14;i++)lip.push(point(i/14,0));
  stroke(mesh,lip,.54,amber,.53);
}

export function drawBeetle(mesh,state) {
  const {phase=0,bank=0,turn=0,grounded=0,landing=-1,launch=-1,approach=0,gust=0}=state;
  const wing=launch>=0 ? ease(.17,.47,launch) : landing>=0 ? 1-ease(.12,.66,landing) : 1-grounded;
  const cover=launch>=0 ? ease(0,.27,launch) : landing>=0 ? 1-ease(.56,.96,landing) : 1-grounded;
  const plant=launch>=0 ? 1-ease(.28,.68,launch) : landing>=0 ? 1 : Math.max(grounded,ease(.05,.95,approach));
  const spring=2.66*ease(0,.14,landing)*(1-ease(.14,.52,landing))+
    2.11*ease(0,.18,launch)*(1-ease(.18,.37,launch));
  const floor=-23+spring,air=1-plant;

  // Six overlapping abdominal plates, the metathorax and sculpted pronotum.
  mesh.oval([0,-16.75,-2.25],[16.12,21.86,11.48],coal,.33,26);
  for(let i=0;i<6;i++) {
    const angle=1.68+i*.234;
    mesh.grid(24,4,(u,v)=>{
      const a=angle+.253*v, r=sin(a)*(1.022+.04*sin(PI*v));
      return [16.07*r*cos(tau*u),-16.75+21.98*cos(a),-2.25+11.36*r*sin(tau*u)];
    },(u,v)=>tint(v>.88?coal:0x4a271f,.92+.16*cos(tau*u)),.44);
  }
  mesh.oval([0,-4,.66],[15.45,10.1,10.15],horn,.4,22);
  const plate=[[-2.8,13.75,8.12],[-.95,16.58,11.3],[2.56,17.32,12.75],
    [8.1,17.1,13.95],[13,15.48,13.4],[17.34,13.1,11.42],[20.41,10.24,8.2],[21.34,7.14,6.52]];
  mesh.grid(32,plate.length-1,(u,v)=>{
    const [y,w,h]=plate[Math.round(v*(plate.length-1))];
    return [w*cos(tau*u),y,1.18+h*sin(tau*u)*(1-.18*v*sin(PI*v)*cos(tau*u)**2)];
  },(u,v)=>tint(v===0||v===1?joint:shell,.95+.16*sin(tau*u)),.68);
  mesh.oval([0,23.6,.33],[11.27,10.55,9.33],horn,.62,22);
  mesh.oval([0,29.65,-1.21],[9.35,6.15,5.74],coal,.42,18);
  // Large cephalic horn, small bifid thoracic horn and paired mandibles.
  stroke(mesh,[[0,26.4,3.47],[0,32,7.33],[0,36.7,10.57],[0,42,13.07],
    [0,47.4,16.71],[0,51.1,20.14],[0,52.4,21.39]],
    [6.41,4.32,3.17,2.62,2.51,2.91,2.45],horn,.68,16);
  stroke(mesh,[[0,9.7,9.68],[0,12.5,14.91],[0,16.2,17.32],[0,21.56,18.2]],
    [6.4,4.03,2.12,1.61],shell,.61,14);
  for(const s of [-1,1]) {
    stroke(mesh,[[0,50.73,20.2],[s*3.8,53,22.6],[s*6.13,55.85,25.01],
      [s*6.93,59.4,28.78],[s*6.73,60.21,30.08]],[2.82,2.49,2.02,1.17,.09],horn,.68,12);
    stroke(mesh,[[s*5.25,54.96,24.37],[s*8.51,55.74,24.51],[s*12.27,57.21,26.35]],
      [2.01,1.33,.07],horn,.67,10);
    stroke(mesh,[[0,20,18.24],[s*2.41,22.87,18.51],[s*4.32,26.8,20.57]],
      [1.82,1.32,.31],shell,.66,10);
    stroke(mesh,[[s*4.8,31.5,-2],[s*5.5,35,-2.5],[s*3.74,37.5,-2.2],[s*1.24,38.1,-1]],
      [2.65,2.15,1.38,.16],joint,.54);
    mesh.oval([s*10.09,25.86,.24],[2.1,3.04,2.66],coal,.84,14);
    mesh.oval([s*11.6,27.23,1.41],[.31,.61,.51],0xffdca0,.54,8);
    const probe=1.42*sin(phase*.41+s);
    const club=[s*14.78,36.61+probe,6.91+.8*probe];
    stroke(mesh,[[s*7.8,28.06,-.31],[s*13.2,30.11,.33],[s*14.81,32.34,2.04],club],
      [1.03,.7,.56,.73],horn,.53);
    for(let j=0;j<3;j++)stroke(mesh,[club,[s*(15.37+j*.7),club[1]+2.43-j*.7,club[2]+.8*j],
      [s*(16.28+1.22*j),club[1]+4.1-j*1.14,club[2]+1.1*j]],[.54,.82,.31],russet,.57,6);

    // Femur, spined tibia, linked tarsomeres and two small hooked claws.
    for(let i=0;i<3;i++) {
      const dir=1-i, y=17-i*14;
      const kick=air*(sin(phase*.68+s+i*2)*1.8+1.8*turn*s);
      const root=[s*8,y,-5];
      const knee=[s*(22+spring-.75*i-1.7*air),y+dir*(4.7+air*2.4)-1.6*air,-4+spring+kick];
      const ankle=[s*(29+2*i-air*(6.5+3*i)),y+dir*14.5-air*(6-4*dir),floor+6+kick+air*(8+4*dir)];
      const toe=[s*(34+3*i-air*(10-6*dir+10*dir*dir)),y+dir*21.5-air*(9-9*dir),floor+1+kick+air*(8+6*dir+5*dir*dir)];
      stroke(mesh,[root,blend(root,knee,.46),knee],[2.45,3.11,1.66],joint,.52,10);
      mesh.oval(knee,[1.79,1.97,2],horn,.48,10);
      stroke(mesh,[knee,blend(knee,ankle,.52),ankle],[1.54,1.64,i===0?2.32:1.57],russet,.49,10);
      for(let j=0;j<3;j++) {
        const p=blend(knee,ankle,.52+j*.22);
        mesh.tube(p,[p[0]+s*(i===0?4.42:3.48),p[1]+dir*1.8,p[2]-.67],1.15,.07,horn,.44,6);
      }
      let p=ankle;
      for(let j=1;j<=4;j++) {
        const q=blend(ankle,toe,j/4);
        q[2]-=1.46*sin(PI*j/4);
        q[0]+=s*air*2.21*sin(PI*j/4);
        mesh.tube(p,q,1.24-j*.15,1.37-j*.12,joint,.4,7);
        p=q;
      }
      for(const hook of [-1,1])stroke(mesh,[p,[p[0]+s*1.46,p[1]+1.53*hook+dir,p[2]-.95],
        [p[0]+s*2.76,p[1]+.73*hook+1.58*dir,p[2]-.48]],[.75,.46,.08],coal,.49,6);
    }
    hindwing(mesh,s,wing,phase*2.39,.042*gust*sin(phase*2.1+s));
    wingCase(mesh,s,cover);
  }
  const zoom=.978+.48*(1-wing)-.092*abs(bank);
  const pose=attitude(state,{pitch:.76,restPitch:.46,yaw:.52,roll:.71,restYaw:.91,zoom});
  return {...pose,centerY:75+plant*(37+zoom*floor),shadowY:112,shadowWidth:54};
}
