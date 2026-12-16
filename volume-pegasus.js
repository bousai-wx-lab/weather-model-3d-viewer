// The withers carry the shoulder joints. Lengths are in the same local
// frame as the horse, with a positive Y axis from the tail to the muzzle.
import {mix,ease,blend,tint,stroke,loft,attitude} from './volume-flight-shape.js?v=flight-12-1';

const {PI,cos,sin,abs,max}=Math;
const tau=2*PI;
const pearl=0xf0f1fc, moon=0xd3dcef, milk=0xfff9ea, frost=0xb2c5da;
const gold=0xefad42, gilt=0xffdb71, azure=0x1884b7, dark=0x243452;
const locks=[0x4258a4,0x467ac4,0x87dff6,0x2464a0,0x44b4db,0xa7e7f7,0x467ccc];
const pinions=[[41,-22],[48,-24],[55,-26],[62,-26],[69,-25],[76,-22],
  [81,-18],[85,-12],[88,-5],[89,2],[87,9],[83,16],[76,21],[68,24]];
const pulse=(t,a,b,c)=>ease(a,b,t)*(1-ease(b,c,t));

// An elliptical section normal to the horse's long axis. Colour changes
// follow the contours rather than being projected onto the final pose.
function barrel(mesh,rows,colour,n=20) {
  mesh.grid(n,rows.length-1,(u,v)=>{
    const [y,z,w,h]=rows[Math.round(v*(rows.length-1))];
    return [w*cos(tau*u),y,z+h*sin(tau*u)];
  },(u,v)=>tint(colour(v),.94+.06*sin(tau*u)),.17);
}

export function drawPegasus(mesh,state) {
  const {phase=0,grounded=0,turn=0,bank=0,lift=0,approach=0,landing=-1,
    launch=-1,gust=0,flightAngle=0}=state;
  const fold=launch>=0 ? 1-ease(.025,.43,launch) : landing>=0 ? ease(.31,.94,landing) : grounded;
  const plant=launch>=0 ? 1-ease(.3,.66,launch) : landing>=0 ? 1 : max(grounded,ease(.035,.98,approach));
  const brace=3.7*pulse(landing,0,.13,.54)+4*pulse(launch,0,.18,.33)-1.7*pulse(launch,.24,.35,.53);
  const floor=-39+brace, air=1-plant, time=.69*phase;
  const dive=ease(.05,1.2,-flightAngle)*air;
  const spread=1-fold;
  const effort=(.36+.41*lift+.23*ease(.03,.65,flightAngle))*(1-.83*dive);
  const charge=pulse(launch,.04,.3,.46)-.83*pulse(launch,.3,.46,.63);
  const flight=air*effort*(launch>=0 ? ease(.43,.69,launch) : 1);
  const flare=.49*plant+.76*charge-.8*pulse(landing,0,.23,.48);
  const strokeAngle=sin(time)*flight+flare;
  const wristAngle=sin(time-.68)*flight+flare;

  barrel(mesh,[[-24,1,0,0],[-23,1,4.2,5.4],[-20,1,7.35,8.4],[-16,1,8.4,9.75],
    [-12,1.1,8.35,9.1],[-8,.55,7.45,8.55],[-3,-.45,7.85,9.1],[3,-.9,8.9,10.3],
    [9,-.25,9.2,11.4],[14,.2,8.32,11.45],[18,-.6,6,9.15],[21,-.35,3.1,5],[22,1,0,0]],()=>pearl,26);
  loft(mesh,[[0,12,1,6.2,8.3],[0,13.5,6,7.1,8.8],[0,15,10,6.7,8.65],
    [0,17,15,5.6,7.7],[0,19.7,20,4.6,6.65],[0,22.6,24,4.05,5.4],
    [0,25.7,26.4,3.6,4.2],[0,26,28,0,0]],pearl,.16,22);
  // Cheek, muzzle, lower lip and blaze.
  barrel(mesh,[[23.1,23.6,0,0],[24,23.2,3.3,4.35],[26.7,22.3,4.95,6.45],
    [29.3,22.2,5.1,6.45],[32,22.3,4.75,5.6],[34,21.4,4.1,4.8],
    [37.65,18.3,3.14,3.97],[40.4,16.6,3.61,3.78],[42.3,16.1,3.3,3.1],
    [43.72,16.1,2.5,2.23],[44,16.3,0,0]],v=>v>.72?0xabb0c5:pearl);
  stroke(mesh,[[0,31,28.1],[0,33,27],[0,35,25.2],[0,38.8,21.28],[0,41.35,19.35]],
    [.42,.94,.84,.48,.12],milk,.14);
  for(const s of [-1,1]) {
    loft(mesh,[[s*2.35,26,26,1.56,1.75],[s*2.86,26.1,29.4,1.66,2.03],
      [s*3.22,26.7,32.2,1.14,1.55],[s*3.8,28.35,35.7,0,0]],pearl,.13,12);
    mesh.tri([s*2.05,28,29.4],[s*4,27.6,29.5],[s*3.79,28.56,34.8],0xc28088);
    mesh.oval([s*4.4,32.2,23.7],[.73,1.35,1.01],dark,.43,12);
    mesh.oval([s*5,32.62,23.92],[.23,.33,.29],milk,.35,8);
    mesh.oval([s*3.19,41.9,17.38],[.61,1.13,.8],dark,.12,10);
    stroke(mesh,[[s*3.2,39.1,15.16],[s*3.39,41.26,14.74],[s*2,43.54,15.08]],
      [.052,.23,.13],dark);
    // Headstall and the two edges of a gold breast collar.
    stroke(mesh,[[s*.5,25,27.35],[s*4.45,28,25.4],[s*5.24,29.77,21.6],
      [s*4.17,33.6,20.6],[s*3.43,38.56,18.5]],[.64,.92,.97,.74,.53],gold,.64);
    stroke(mesh,[[s*3.1,37,15.3],[s*3.58,38.25,18.6],[s*2.53,39.2,20.6],[0,39.28,21.21]],.53,gilt,.6);
    mesh.oval([s*5.75,29.72,21.6],[.66,1.03,1.05],azure,.75);
    const collar=[[0,9.7,14.6],[s*4.74,12.27,13.96],[s*6.75,16,11],[s*6.1,20,7.8],
      [s*4.5,21.44,6.2],[0,23.53,3.5]];
    stroke(mesh,collar,1.45,gold,.56);
    stroke(mesh,collar.map(([x,y,z])=>[x*1.1,y+1,z+.66]),.63,azure,.4);
  }
  mesh.oval([0,24,3.45],[2.4,1.61,2.81],gilt,.63);
  mesh.oval([0,25.2,3.45],[1.45,.8,1.9],azure,.82);

  // A gallop with distinct hip / stifle / hock and shoulder / elbow / knee
  // chains. The fetlocks straighten last and the hooves share one floor.
  for(const s of [-1,1]) for(const hind of [false,true]) {
    const x=s*(hind ? 5.05 : 5.52), stagger=s*(hind ? -.6 : 1.8);
    const stride=.5+.5*sin(time*1.47+s*.84+(hind ? 1.4 : 0));
    const at=(y,z,fy,fz,width=0)=>[x+s*width,mix(y,fy,air),mix(z,fz,air)];
    const joint=at(hind?-15:12,1,hind?-15:12,1);
    const upper=hind ? at(-9+brace*.72,-9,-14-7*stride,-9+.65*stride,.5) :
      at(10-brace*.5,-8,10+5*stride,-8,.46);
    const lower=hind ? at(-19+stagger*.45-brace*.3,-22+brace*.67,-26-6*stride,-17+8*stride) :
      at(14+stagger*.5+brace*.55,-22+brace*.71,17+11*stride,-13-5*stride);
    const fetlock=hind ? at(-16+stagger,floor+5.45,-29-14*stride,-26+15*stride) :
      at(13+stagger,floor+5.45,8+31*stride,-18+2*stride);
    const foot=hind ? at(-14.66+stagger,floor+2.85,-31-15*stride,-29+16*stride) :
      at(14.37+stagger,floor+2.85,7+35*stride,-21+4*stride);
    mesh.oval(joint,hind ? [4.34,7.98,9.25] : [4.03,6.13,8.53],pearl,.16,16);
    stroke(mesh,[joint,blend(joint,upper,.55),upper,blend(upper,lower,.32),blend(upper,lower,.78),lower],
      [5.1,hind?5.32:4.22,3.68,3.35,1.84,1.74],pearl,.14,12);
    mesh.oval(lower,[1.76,2,2.21],moon,.17);
    stroke(mesh,[lower,blend(lower,fetlock,.35),blend(lower,fetlock,.8),fetlock,foot],
      [1.53,1.05,1.13,1.57,1.32],pearl,.16,10);
    mesh.tube(blend(lower,fetlock,.43),blend(lower,fetlock,.9),1.57,1.69,gold,.6,12);
    mesh.tube(blend(lower,fetlock,.53),blend(lower,fetlock,.75),1.64,1.71,azure,.48,12);
    mesh.oval(fetlock,[1.42,1.71,1.5],moon,.2,10);
    const [a,b,c]=foot;
    loft(mesh,[[a,b+.5,c,1.48,1.6],[a,b+.93,c-1.94,1.95,2.4],
      [a,b+1.1,c-2.85,2.16,2.63],[a,b+1.1,c-2.85,0,0]],(u,v)=>v>.4?gold:dark,.4,12);
  }

  // The locks stream aft at different speeds; their roots never leave
  // the crest or the dock, even at the bottom of a power stroke.
  for(const tail of [false,true]) for(let i=0;i<15;i++) {
    const t=i/14, side=i%2?1:-1, seed=sin(25.7*i);
    const length=tail ? 36+5*seed : 14+8*seed+6*t;
    const from=tail ? [1.76*side*t,-20.9,7.77+1.39*seed] :
      [side*(.34+2.3*t),28.32-17.16*t,28.37-13.74*t+1.79*sin(PI*t)];
    const nodes=[],radii=[];
    for(let j=0;j<=9;j++) {
      const u=j/9, drift=sin(phase*.61-u*5+t*2);
      const wave=sin(u*6+time-.53*t+seed*.48);
      const x=from[0]+side*(tail?5.4:3.6)*sin(u*2.1)*(.6+.8*t)
        +air*u*((tail?5:2.3)*drift-(tail?11:4)*turn+gust*wave);
      const y=from[1]-u*length*(tail ? 1-plant*(.76*u-.11) : 1);
      const z=from[2]+u*(tail ? -4-plant*(length-4-brace)-2.6*t : -10-6*plant+5*seed)+
        (tail?3.8:5)*sin(PI*u)+u*(1.8+air*2.13)*wave;
      nodes.push([x,y,z]);
      radii.push((tail?2.25:1.61)*(.64+.47*sin(PI*u))*(1-.98*u*u));
    }
    stroke(mesh,nodes,radii,locks[i%locks.length],.3,7);
  }

  // A swept, three-joint wing with delayed wrist flexion. Fold the whole
  // feather field onto a common curved surface against the flank.
  for(const side of [-1,1]) {
    const flutter=gust*.044*sin(phase*1.64+side);
    const a=.27+.57*strokeAngle+.03*turn*side;
    const b=.25+.66*strokeAngle-.15*dive;
    const c=-.23+.85*wristAngle+flutter-.15*dive;
    const ca=cos(a),sa=sin(a),cb=cos(b),sb=sin(b),cc=cos(c),sc=sin(c);
    function wing(x,y,z) {
      const arm=Math.min(22,x-4),fore=Math.min(23,max(0,x-26)),tip=max(0,x-49);
      const reach=4+ca*arm+cb*fore+cc*tip*(1-.21*dive);
      const up=5+sa*arm+sb*fore+sc*tip+.008*tip*tip+.085*y+z;
      const sweep=y-(.16*fore+.88*tip)*dive+strokeAngle*tip*.084;
      const camber=sin((x-4)*.035);
      return [side*mix(7.74+4.61*camber+.62*z-.04*y,reach,spread),
        mix(11.32-.51*x+.38*y,sweep,spread),mix(4.9+.39*y+12*camber+.41*z,up,spread)];
    }
    const leading=x=>14.8+6.9*ease(18,52,x)-.85*sin(x*.14);
    mesh.grid(19,12,(u,v)=>{
      const x=4+54*u;
      return wing(x,leading(x)-(1-cos(tau*v))*(10-6*u*u*u),sin(tau*v)*(4.24-2.86*u));
    },(u,v)=>v<.5?moon:frost,.14);
    function feather(x,y,z,X,Y,Z,width,tone,face=1,long=false) {
      const angle=Math.atan2(X-x,y-Y),cx=cos(angle),cy=sin(angle);
      mesh.grid(4,long?9:5,(u,v)=>{
        const q=2*u-1,f=v*(1-.06*q*q*v**3);
        const w=width*(.79+.32*sin(PI*v))*(1-.86*ease(.62,1,v));
        const across=q*w+v*(1-v)*width*.74;
        return wing(mix(x,X,f)+cx*across,mix(y,Y,f)+cy*across,
          mix(z,Z,f)+face*w*(.27-.27*q*q));
      },(u,v)=>tint(tone,(.86+.14*v)*(u===.5?1.09:u===0?.79:u===1?.85:1)),.11,true);
    }
    for(let i=0;i<12;i++){
      const x=6+i*2.74;
      feather(x,6,.44,x+1+.22*i,-13.8-7*sin(i*.132),-2+sin(i*4.43),3.29,pearl,1,true);
    }
    for(let i=0;i<pinions.length;i++) {
      const [x,y]=pinions[i];
      feather(34+1.44*i,-5+1.86*i,.45,x,y,-1.91+.26*i+gust*sin(phase+2.3*i),
        5.73-.1*i,i%2?milk:pearl,1,true);
    }
    // Overlapping coverts, a narrow blue band and a gilded leading edge.
    for(const face of [-1,1]) for(let row=0;row<3;row++) {
      const n=14+row*2;
      for(let i=0;i<n;i++) {
        const t=i/(n-1),x=5+t*48, y=leading(x)-11+4.22*row;
        const h=face*(4.46-2.46*t+.51*row);
        feather(x,y,h,x+3+13*t**3,y-17+3.66*row+2*t+sin(i*4)*.8,h*.55,
          3.91-.35*row,row===1?0x86c5e5:row===2?milk:moon,face);
      }
    }
    const rim=[];
    for(let x=5;x<=53;x+=4)rim.push(wing(x,leading(x),.66));
    stroke(mesh,rim,rim.map((_,i)=>1.64-.11*i),gold,.55);
    for(let i=0;i<7;i++) {
      const x=6+3*i;
      feather(x,leading(x),5.13,x+3.2,leading(x)-11+i*.56,5.53,2.03,i%2?gold:gilt);
    }
    mesh.oval(wing(11,12,6.2),[3.1,3.2,2.18],gold,.62,12);
    mesh.oval(wing(11,12,7.33),[2.08,2.21,1.69],azure,.73,12);
  }
  const zoom=.952-.12*abs(bank)*air+.43*fold;
  const pose=attitude(state,{pitch:.64,yaw:.58,roll:.74,restYaw:1.09,restPitch:.14,zoom});
  return {...pose,centerY:75+plant*(49+zoom*floor),shadowY:124,shadowWidth:46+14*fold};
}
