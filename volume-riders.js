// The riders share a scale and a few tailoring primitives. Positions are in
// local right, forward, up coordinates, before banking the whole silhouette.
import { mix, ease, blend, tint, stroke, loft, attitude } from './volume-flight-shape.js?v=flight-12-1';

const {sin,cos,PI,abs,sqrt}=Math;
const tau=2*PI, sides=[-1,1];
const gold=0xffbe41, straw=0xffe89c, ink=0x22182d, ivory=0xfff5df;
const skin=0xeab087, leaf=0x127966;
const shift=([x,y,z],a,b,c)=>[x+a,y+b,z+c];

function motion({phase=0,landing=-1,launch=-1,approach=0,grounded=0,turn=0,gust=0}) {
  const pulse=(t,a,b)=>ease(0,a,t)*(1-ease(a,b,t));
  const crouch=pulse(landing,.15,.62)+pulse(launch,.2,.43);
  const rest=launch>=0?1-ease(.27,.83,launch):landing>=0?1:Math.max(grounded,ease(0,1,approach));
  const air=1-rest;
  return {air,rest,crouch,phase,lean:turn*air,wind:air*(1+gust*.44)};
}

function band(m,a,b,t,width,r,color,shine=.45) {
  m.tube(blend(a,b,t),blend(a,b,t+width),r,r,color,shine,12);
}

// Rounded cheeks, tapered jaw and a cap of hair that follows the temples.
// Keep the eyes, ears and fringe in the same frame as the crown.
function head(m,p,hair,pointed=false) {
  const h=(x,y,z)=>shift(p,x,y,z);
  loft(m,[[-8,0,1],[-7,3.1,3.65],[-5,5.7,5.55],[-1,7.45,7.15],
    [3,7.63,7.36],[6,6.34,5.9],[8.8,0,0]].map(([z,w,d])=>
      [...h(0,z<-4?1.65:0,z),w,d]),skin,.1,20);
  m.oval(h(0,7,-1.5),[1,1.25,1.05],skin,.1,8);
  stroke(m,[h(-1.73,6.75,-3.2),h(0,6.98,-3.78),h(1.73,6.75,-3.2)],.29,0x8d3e42,.08,6);
  for(const s of sides) {
    const ear=h(s*7,.1,-.52);
    m.oval(ear,[1.7,1.3,2.18],skin,.1,10);
    if(pointed)m.tube(ear,h(12*s,-2.8,3),1.72,.15,skin,.1,10);
    m.oval(h(7.85*s,.65,-2.7),[.86,.83,1.37],gold,.58,8);
    m.oval(h(s*2.89,6.65,.1),[1.09,.65,1.59],ink,.24,12);
    m.oval(h(s*2.85-.25,7.25,.65),[.39,.23,.43],ivory,.24,8);
    m.tube(h(s*1.65,7.1,2.5),h(s*4.43,5.94,2.63),.47,.13,hair,.16);
  }
  m.grid(30,9,(u,v)=>{
    const a=tau*u,b=v*(1.66-.49*cos(a)+.17*sin(3*a)+.07*sin(6*a));
    return h(8.27*sin(b)*sin(a),8.6*sin(b)*cos(a)-.87,1+8.75*cos(b));
  },u=>tint(hair,1+.15*sin(tau*11*u)),.19);
  for(const s of sides) for(let j=0;j<3;j++){
    const x=s*(3.9+j*1.39);
    stroke(m,[h(0,-.73,9),h(x,3.7,7),h(s*(6.1+j*.53),4.33-j*2.3,3.8),
      h(s*7.27,3-j*2.51,-3-j)], [1,1.72,1.66,.1],tint(hair,1.12+.23*j),.16,7);
  }
}

function star(m,center,r,paint,depth=.9) {
  const rim=i=>{
    const a=PI*i/5,w=i%2?r*.44:r;
    return shift(center,w*sin(a),0,w*cos(a));
  };
  for(let i=0;i<10;i++) for(const s of sides)
    m.tri(rim(i),rim(i+1),shift(center,0,s*depth,0),i%2?paint:tint(paint,.84),.38);
}

export function drawWitch(m,state) {
  const {air,rest,crouch,phase,lean,wind}=motion(state);
  const purple=0x58348b,velvet=0x2c1d52,plum=0x412768,ribbon=0xd92d62,copper=0xa94421;
  const flutter=(y,k=0)=>wind*sin(.68*phase+.12*y+k);
  const top=10+4*air+3*crouch, height=16-4*crouch;
  const skull=[lean*3,top,height];
  const h=(x,y,z)=>shift(skull,x,y,z);
  // The shaft and both winding bands follow a shallow crooked arc.
  const shaft=y=>[.0013*y*y,y,-17+y*.158+2.2*sin((y+6)*.07)];
  const handle=[-47,-37,-18,-5,7,17,26,40,52,62].map(shaft);
  stroke(m,handle,[2.8,2.4,2.2,2.5,2,1.9,1.8,2.1,1.85,2.5],0x864626,.18,12);
  m.oval(shaft(62),[2.78,2.83,2.65],gold,.52);
  for(const y of [-35,-31,21,23,50,56])m.tube(shaft(y),shaft(y+1.38),2.51,2.51,gold,.5,10);
  // Gathered willow twigs splay out behind the binding, with irregular
  // curled tips. The bundle trails the steering impulse like the hair.
  const bristle=[0xf2b348,0x985427,0xf8c56b,0xbd7021,0xdd8f2d];
  for(let i=0;i<37;i++) {
    const a=i*2.4,f=sqrt((i+1)/37),length=29+6*cos(i*2.16);
    const points=[];
    for(let j=0;j<=5;j++){
      const t=j/5,w=f*(2.3+14*t*t*(2.2-1.4*t));
      points.push([1.4+w*sin(a+.21*t)-lean*7*t*t,-32-length*t,
        -24+cos(a)*w*.8-5*t+t*t*(2.6*flutter(-49,i*.08)+2.3*sin(i))]);
    }
    stroke(m,points,[.73,1.3,1.88,2.3,1.83,.13],bristle[i%5],.14,6);
  }
  for(const [t,w,paint] of [[0,3.6,velvet],[1,4.25,gold],[3,4.8,ribbon],[6,5.86,gold]])
    m.tube([1.4,-32-t,-24-.245*t],[1.4,-34-t,-24.5-.245*t],w,w+.48,paint,.49,12);

  // Both knees hug the handle. The boots swing down before touchdown.
  for(const s of sides){
    const knee=[14*s,10+3*rest,-26], ankle=[16*s,8-18*air+s*3*air,-49+6*air];
    m.tube([6*s,-3,-10],knee,5.21,4.52,velvet,.12);
    m.oval(knee,[4.62,4.72,4.65],purple);
    for(let j=0;j<6;j++)
      m.tube(blend(knee,ankle,j/6),blend(knee,ankle,(j+1)/6),
        4.51-j*.23,4.28-j*.23,j%2?purple:0xd689ee,.12,12);
    m.tube(blend(knee,ankle,.57),ankle,4.9,3.7,ink,.28,12);
    band(m,knee,ankle,.56,.078,5.19,gold);
    const toe=shift(ankle,2*s,10,1.6);
    stroke(m,[ankle,shift(ankle,0,2,-2),shift(ankle,s,7,-2.3),toe],
      [3.77,4.18,2.87,.26],ink,.32,10);
    m.oval(shift(ankle,s*3.4,0,.5),[1.3,2,1.5],gold,.54,8);
  }

  // Seated skirt with a scalloped double hem and a shorter mantle above.
  m.grid(48,12,(u,t)=>{
    const a=u*tau,back=(1-cos(a))*.5;
    const r=t*(11+2*sin(a*8+.7*t)+flutter(-20,a*3));
    return [(9+r)*sin(a)-lean*t*4,-3+cos(a)*(8+r*(1+1.1*back*air)),
      -4-t*(21-8*back-4*air*back)+t*t*(1.74*sin(8*a)+2*flutter(-27,a))];
  },(u,t)=>t===1?plum:t>.89?gold:t>.78?velvet:tint(purple,.78+.25*cos(8*tau*u)),.17);
  loft(m,[[0,-3,-12,9,10],[0,-2,-7,10,9],[0,0,-3,7,6.8],[0,3,1,8,7],
    [...h(0,-5,-11),10.6,7],[...h(0,-3,-9),9,6.4],[...h(0,-1,-8),4,3]],plum);
  m.tube([0,-.8,-5],[0,.3,-2],8.7,8.3,ink,.28,16);
  m.tube(h(0,-4,-14),h(0,0,-5),3.8,3.5,skin,.12);
  // The right hand surrounds the shaft, the free arm carries a star wand.
  for(const s of sides) {
    const grip=s>0;
    const shoulder=h(s*8.25,-5,-10);
    const elbow=grip?[13,16,-5]:[-24,6,1+flutter(0)];
    const palm=grip?shaft(28):[-38,12,7+4*flutter(5)+4*rest];
    stroke(m,[shoulder,elbow,blend(elbow,palm,.75)],[5.3,4.65,6.75],purple,.17,12);
    band(m,elbow,palm,.63,.105,6.85,gold);
    band(m,elbow,palm,.73,.09,7.05,velvet);
    m.tube(blend(elbow,palm,.63),palm,2.85,2.45,ink);
    m.oval(palm,[3.3,3.38,3.47],ink,.26);
    if(!grip) {
      const tip=shift(palm,-11,6,23);
      m.tube(shift(palm,2,-1,-4),tip,1.12,.72,gold,.55);
      star(m,tip,8.7,gold,2.49);
      m.oval(shift(tip,0,-2.12,0),[1.85,1,1.85],0xfff4a6,.51,8);
    }
  }
  head(m,skull,copper);
  // Locks move progressively from roots to tips. Keep the hair above the
  // caudal edge of the skirt and below the rear of the brim.
  for(let i=0;i<15;i++) {
    const k=i-7,s=k/7,reach=22+13*air+4*sin(2*i);
    const locks=[];
    for(let j=0;j<=7;j++){
      const t=j/7;
      locks.push(h(s*(6.5+11*t)+t*(2.8*sin(7*t+i)-lean*8+2.2*flutter(-38*t,i*.17)),
        -5+3*s*s-t*reach,-1+t*(-25+13*air+s*s*5)+2.1*sin(6*t+i)*t+2*flutter(-39*t,i*.33)*t));
    }
    stroke(m,locks,[1.53,2.19,2.61,2.71,2.41,2.53,1.51,.05],
      [0x883122,0xec7d32,0xc74b21,0xf7903a,0xb14220][i%5],.23,8);
  }

  // A double-piped floppy brim. The sewn cone droops sideways at the tip.
  const brim=(a,t)=>h(sin(a)*(7+20*t),cos(a)*(7+17*t),4+1.84*t*t+
    t*(2.4*sin(3*a+.72)+1.5*flutter(-7,a)+2.27*cos(a)));
  m.grid(48,10,(u,t)=>brim(tau*u,t),(_,t)=>t===1?gold:t>.8?velvet:purple,.18);
  stroke(m,Array.from({length:49},(_,i)=>brim(i*tau/48,1)),.72,gold,.46,7);
  const hook=1.45*flutter(-12);
  loft(m,[[0,0,3.5,14],[0,0,7,12.8],[0,0,13,10.4],[1,-.5,21,8.7],
    [2,-1,27,7],[5,-2.5,32,6],[9,-4,35,4.5],[15,-5,36,3.12],
    [21,-7,33+hook,1.84],[25,-9,27+hook,0]].map(([x,y,z,r])=>[...h(x,y,z),r,r*.98]),
    u=>tint(plum,.95+.18*cos(8*tau*u)),.24,28);
  loft(m,[[...h(0,0,6),13.8,13.7],[...h(0,0,11.8),11.34,11.6]],ribbon,.21,26);
  m.oval(h(25,-9,26+hook),[1.88,1.88,1.97],gold,.53);
  for(const s of sides) {
    const knot=h(0,-13,9);
    m.grid(12,6,(u,t)=>{
      const a=tau*u;
      return shift(knot,s*(14*t+sin(a)*2*t),-3*sin(PI*t)*cos(a)-t*4,5*sin(a)*t+t*2);
    },ribbon,.21);
    m.grid(5,12,(u,t)=>shift(knot,s*(4*(u-.5)+t*(18+5*sin(t*4)))-lean*t*10,
      -t*(19+12*air),4*sin(t*PI)-t*t*(16-8*air)+t*flutter(-23*t,s)*3+1.4*cos(PI*u)),
      u=>u===0||u===1?0xff8d77:ribbon,.2);
  }
  star(m,h(0,-15,9),5.24,gold,1.5);
  const pose=attitude(state,{pitch:.64,restYaw:1.1,roll:.57,zoom:1.04});
  return {...pose,shadowY:130,shadowWidth:49};
}

// Translate every ornament and each boot through the same fabric surface.
// Weight on the centre keeps it taut. The unsupported edges ride the wave.
export function drawCarpet(m,state) {
  const {air,crouch,phase,lean,wind}=motion(state);
  const crimson=0xca1740, teal=0x148f91, navy=0x132452, sky=0x44dbd7;
  const cloth=(x,y,h=0)=>{
    const u=x/47,v=y/56;
    const edge=u*u+.68*v*v;
    const curl=air*(7*v*v+5*u*u)+1.35*(u**6+v**6);
    const wave=wind*(4.12*sin(.096*y+phase*.57)+1.15*sin(.16*x+.19*y+phase*.77));
    return [x,y,-38+h+curl+edge*(wave-lean*4.5*u)];
  };
  m.grid(28,32,(u,t)=>cloth(94*u-47,112*t-56),
    (u,t)=>tint(navy,1.15+.22*cos(8*PI*t)*cos(8*PI*u)),.17);
  // Woven stepped borders and paired lozenges.
  for(const s of sides){
    for(const [a,b,color] of [[0,2,gold],[2,4,teal],[4,5,straw],[5,12,crimson],[12,13,gold],[13,15,teal]]){
      m.grid(1,24,(u,t)=>{const w=mix(a,b,u);return cloth(s*(47-w),(2*t-1)*(56-w),.35);},color);
      m.grid(24,1,(t,u)=>{const w=mix(a,b,u);return cloth((2*t-1)*(47-w),s*(56-w),.35);},color);
    }
    for(let i=-4;i<=4;i++){
      const a=s*38.5,b=i*10.25;
      m.quad(cloth(a-3,b,.8),cloth(a,b+4.15,.8),cloth(a+3,b,.8),cloth(a,b-4.15,.8),straw);
      if(abs(i)<4){
        const x=i*10.55,y=s*47.5;
        m.quad(cloth(x-4.4,y,.8),cloth(x,y+3.2,.8),cloth(x+4.4,y,.8),cloth(x,y-3.2,.8),straw);
      }
    }
    for(const n of [0,1]){
      const seam=Array.from({length:29},(_,j)=>n?cloth(s*47,4*j-56):cloth(94*j/28-47,s*56));
      stroke(m,seam,1.04,gold,.4,7);
    }
    // Little tassels trail from the weft. The corner knots are heavier.
    for(let i=-10;i<=10;i++){
      const x=i*4.57,p=cloth(x,s*56),corner=abs(i)===10;
      const flick=wind*sin(phase*.79+x*.16);
      const q=shift(p,i*.095,s*3-air,-1+flick);
      const end=shift(q,i*.12-lean*3,s*(corner?7:5)-3*air,
        (corner?-5:-2)*air+1.6*flick);
      m.tube(p,q,1.09,.73,gold,.4,7);
      m.tube(q,end,.72,corner?3.02:1.49,corner?crimson:straw,.23,8);
      if(corner)m.oval(q,[2.05,2.21,2.05],gold,.54,10);
    }
  }
  // Eight-pointed medallion, rosettes and four smaller stars in the field.
  function rosette(x,y,r,n,face=1){
    for(const [scale,color] of [[1,gold],[.82,teal],[.59,sky],[.45,crimson],[.2,straw]]){
      m.grid(2*n,4,(u,t)=>{
        const a=tau*u,rad=r*t*scale*(Math.round(2*n*u)%2?.56:1);
        return cloth(x+rad*sin(a),y+rad*cos(a),face*(1-.55*scale));
      },color,.31);
    }
  }
  rosette(0,0,29,8);
  rosette(0,0,36,8,-1);
  for(const s of sides){
    for(const [w,color] of [[0,gold],[2,teal],[5,crimson],[8,gold]]) {
      const d=w===0?2:w===8?1:3;
      m.grid(1,26,(u,t)=>cloth(s*(47-w-u*d),(2*t-1)*(56-w-u*d),-.45),color);
      m.grid(26,1,(t,u)=>cloth((2*t-1)*(47-w-u*d),s*(56-w-u*d),-.45),color);
    }
  }
  for(const s of sides){
    for(const k of sides) {
      rosette(21*k,s*31,9,5);
      rosette(26*k,s*37,8,5,-1);
    }
    rosette(0,32*s,7,4);
  }

  // Three-ball cascade. Release each throw from one palm and catch it
  // with the other, allowing a short dwell before the next throw.
  const clock=phase*.182,offset=3.7*lean+1.85*air*sin(clock*PI);
  const drop=6*crouch+air*(1.2+1.1*cos(clock*tau));
  const torso=(x,y,z)=>[x+offset,y,z-drop];
  for(const s of sides){
    const foot=cloth(s*14,s*7,5);
    const knee=blend(torso(s*8,0,0),foot,.5);
    knee[1]+=7+drop;
    const hip=torso(6*s,0,1);
    stroke(m,[hip,blend(hip,knee,.32),knee,blend(knee,foot,.64)],[5.88,6.3,4.38,3.19],ivory,.13,12);
    m.tube(blend(knee,foot,.09),foot,4.83,3.8,ink,.3,12);
    band(m,knee,foot,.08,.13,5.02,gold);
    m.oval(shift(foot,0,2,-1.91),[4.38,7.9,3.31],ink,.34,12);
    m.grid(6,8,(u,t)=>torso(s*(.4+10*u+1.8*t),-6.2-t*(7+12*air)+2.83*u*u+
        1.84*sin(phase*.75-3*t+s)*wind*t,-t*(13+8*u)+3),
        u=>u===0||u===1?gold:crimson,.15);
  }
  const coat=[[-3,12,7],[2,10.9,7],[7,8,6.3],[13,9.4,7],[20,13,7.84],[23,12.2,7.5],[26,5,4]];
  loft(m,coat.map(([z,w,d])=>[...torso(0,0,z),w,d]),crimson,.2,20);
  m.tube(torso(0,0,22),torso(0,0,31),4.85,3.9,skin,.12,14);
  m.tube(torso(0,0,23),torso(0,0,26.8),6.8,6.4,navy,.14,14);
  m.tube(torso(0,0,26),torso(0,0,27.3),6.8,6.61,gold,.47,14);
  loft(m,[[...torso(0,0,3),10.85,7.39],[...torso(0,0,7.4),8.88,6.75]],navy);
  loft(m,[[...torso(0,0,5.2),10.24,7.29],[...torso(0,0,6.4),9.74,7.14]],gold,.46);
  star(m,torso(0,-8.16,16.85),5.23,gold,1.57);
  for(const s of sides){
    stroke(m,[torso(9*s,-5.37,23),torso(7*s,-6.3,17),torso(4*s,-6.42,7)],
      [.87,.62,.56],gold,.36,7);
    for(let i=0;i<3;i++)m.oval(torso(s*5.15,6.84,11+i*4.37),[1.29,1.19,1.34],gold,.52,8);
    m.tri(torso(0,8.47,10),torso(s*7,6.17,23),torso(0,7.94,25),ivory);
  }
  const skull=torso(0,1.5,34.12);
  head(m,skull,0x492221);
  const hat=(x,y,z)=>shift(skull,x-.12*z,y,z+.12*x);
  loft(m,[[3,12,11],[5,12.88,11.24],[5.5,8.94,8.8],[10,8.85,8.86],
    [17,10.67,10.22],[18.3,10.79,10.4],[19.2,10.79,10.4],[19.3,10,9.75],[19.4,0,0]].map(([z,w,d])=>[...hat(0,0,z),w,d]),
    (u,v)=>v<.21?ink:v<.42?crimson:v>.6&&v<.8?gold:navy,.26,24);
  // The plume bends back over the band.
  for(let i=0;i<3;i++)stroke(m,[hat(8,-3,6),hat(11,-5,13),hat(13+i,-9,17+i*2),
    hat(13+i*2,-14,15+i*2)], [1,1.54,2.11,.13],i===1?gold:crimson,.2,7);
  function palm(s,t) {
    const bounce=air*sin((t-(s<0?0:1))*PI);
    return torso(41*s,9,17+6*bounce);
  }
  for(const s of sides){
    const a=torso(s*11,0,21),b=torso(s*26,2,12+air*sin(clock*PI)*s*4),c=palm(s,clock);
    stroke(m,[a,b,blend(b,c,.85)],[5,4.12,3.48],crimson,.24,12);
    band(m,b,c,.59,.25,4.21,navy);
    band(m,b,c,.59,.08,4.48,gold);
    m.tube(blend(b,c,.82),c,3.16,3,ivory,.16,10);
    m.oval(c,[4.86,3.68,2.58],ivory,.19);
    m.oval(shift(a,s*.92,0,2),[6.3,6.1,3.05],gold,.38);
    for(let i=0;i<7;i++){
      const q=shift(a,s*(1.52+4.94*sin(i*.51)),5.26*cos(i*.51),1.78);
      m.tube(q,shift(q,1.47*s,0,-4.87),.77,.76,straw,.33,6);
    }
  }
  for(let i=0;i<3;i++){
    const beat=clock+i,k=Math.floor(beat/3),t=beat-3*k,s=(i+k)%2?1:-1;
    const f=Math.min(1,t/2.64);
    const p=blend(palm(s,clock-t),palm(-s,clock+2.64-t),f);
    if(t>=2.64)p[2]=palm(-s,clock)[2];
    p[2]+=7.41+f*(1-f)*181;
    m.oval(p,[5.8,5.8,5.8],[0xfb273c,0xffbb1e,0x27e7dd][i],.65,16);
    m.grid(16,2,(u,v)=>{
      const a=u*tau,b=(v-.5)*.27+.37*sin(a+phase*.55+i);
      return shift(p,5.92*cos(a)*cos(b),5.92*sin(a)*cos(b),5.92*sin(b));
    },ivory,.29);
  }
  return {...attitude(state,{pitch:.69,restYaw:.92,restPitch:.33,roll:.56,zoom:.856}),
    shadowY:115,shadowWidth:69};
}

// The two pairs of wings pivot along a tilted hinge on the upper back.
// Each web is a fan of cells. Once the membrane flexes, its veins, edge
// spots and swallowtails follow the very same parametrization.
function wings(m,root,{phase,air,lean,rest},state) {
  const night=0x281852, iris=0x5133aa, cyan=0x60e6ef;
  const rise=Math.max(0,sin(state.flightAngle||0));
  const beat=phase*1.63,amplitude=air*(.255+.131*rise+.082*(state.lift||0));
  const lobes=[
    // Polar angle, radius, height of the scalloped margin
    [[1.29,24,2],[1.12,38,2],[.94,53,2],[.8,69,1],[.68,79,1.5],[.54,80,2.7],
      [.36,76,3.12],[.18,70,3.7],[.03,61,2.7],[-.085,39,2.2],[-.13,21,1]],
    [[-.14,20,2],[-.21,44,2.8],[-.37,58,3],[-.54,61,3.5],[-.73,59,2.1],
      [-.88,55,1],[-.99,69,1],[-1.04,51,2],[-1.24,41,3],[-1.36,22,2]]
  ];
  for(const s of sides) for(const [lower,profile] of lobes.entries()){
    const rootWing=shift(root,3*s,-2*lower,-1.8*lower);
    const edge=t=>.11+.028*lean*s+.67*rest+amplitude*
      (sin(beat-.42*lower-.78*t)+.21*cos(beat-.25)*t);
    for(let j=0;j<profile.length-1;j++){
      const [a,r,arch]=profile[j],[b,d]=profile[j+1];
      const web=(u,t,pad=0)=>{
        const angle=mix(a,b,u),radius=t*(mix(r,d,u)+arch*sin(PI*u));
        const x=radius*cos(angle),h=radius*sin(angle);
        const rot=edge(t),sweep=sin(rot),span=cos(rot);
        const off=-sweep*x-.14*x*(1-t)+.82*sin(PI*u)*t+pad;
        return shift(rootWing,s*x*span,.82*h+.572*off,.572*h-.82*off);
      };
      const pigment=lower?0x956be9:0x38bad9;
      m.grid(6,12,(u,t)=>web(u,t),(u,t)=>{
        if(t===1)return 0xf9cc86;
        if(t>.8||u===0||u===1||t===0)return night;
        if(t<.24)return iris;
        if(t<.42)return lower?0x5835bf:0x147abc;
        if(t>.71)return lower?0xfeb3fa:0xd6fff6;
        return tint(t>.56?(lower?0xdb78e4:cyan):pigment,.86+.14*sin(u*PI));
      },.36);
      if(j>0 && j<profile.length-2) {
        m.grid(10,3,(u,t)=>web(.5+.215*t*cos(tau*u),.886+.04*t*sin(tau*u),-.23),
          j%3===1?straw:0xe3fff2,.3);
        m.grid(10,3,(u,t)=>web(.5+.215*t*cos(tau*u),.886+.04*t*sin(tau*u),.23),
          j%3===1?straw:0xe3fff2,.3);
      }
      if(j%2===1)stroke(m,[web(0,0),web(0,.33),web(0,.67),web(0,.94)],
        [.55,.48,.33,.07],iris,.28,6);
    }
  }
}

// Pointed petals are cupped along the midrib. Use them on both the
// headpiece and the overlapping, individually moving layers of the skirt.
function petal(m,base,tip,angle,width,curve,color) {
  m.grid(6,8,(u,t)=>{
    const q=u*2-1,profile=sin(t*PI)**.7;
    const across=width*q*profile;
    const arc=(curve-.31*width*q*q)*profile;
    return shift(blend(base,tip,t),cos(angle)*across+sin(angle)*arc,-sin(angle)*across+cos(angle)*arc,0);
  },(u,t)=>tint(color,(.88+.18*t)*(u===.5?1.18:1)),.26);
}

export function drawFairy(m,state) {
  const motionState=motion(state);
  const {air,rest,phase,lean,crouch,wind}=motionState;
  const blush=0xff88ac,rose=0xe33671,sage=0x54c887,emerald=0x0d6156;
  const sway=sin(.61*phase)*air,drop=8*crouch;
  const body=(x,y,z)=>[x+lean*2,y+(3+z*.54)*air,z-drop];
  const waist=body(0,0,-3),skull=body(0,0,26.4);
  wings(m,body(0,-5.2,11),motionState,state);
  // The fitted lining stays closed from below as petals lift on a dive.
  m.oval(body(0,0,-8),[9.4,7.2,6.83],emerald,.13,16);
  for(const s of sides){
    const hip=body(s*4.8,0,-7);
    const knee=[s*(6+4*crouch),-12*air+14*crouch,-26-drop*.62+(s>0?6:0)*air];
    const foot=[s*(6+5*air),(-32+4*s)*air,-46+air*(s>0?28:10)+s*2*sway];
    stroke(m,[hip,blend(hip,knee,.28),knee,blend(knee,foot,.32),foot],
      [4.27,4.85,3,3.71,2.05],0xcbffe8,.11,12);
    m.tube(hip,blend(hip,knee,.58),5.36,4.59,leaf,.12,12);
    band(m,hip,knee,.52,.08,4.82,sage);
    m.oval(knee,[3,3.2,3.13],0xcbffe8,.1);
    const toe=shift(foot,s*(2+2*air),8-16*air,-3.2-3*air);
    stroke(m,[foot,shift(foot,0,0,-2),blend(foot,toe,.72),toe],
      [2.51,2.93,2.48,.38],emerald,.2,12);
    band(m,knee,foot,.84,.075,2.93,gold);
    for(let i=0;i<3;i++){
      const point=blend(knee,foot,.41+.18*i);
      petal(m,shift(point,s*2,0,-2),shift(point,s*5.57,-2.16,5),PI*.5*s,2.52,1.35,i%2?sage:leaf);
    }
  }
  const bodice=[[-8,9,6],[-3,7.3,5],[2,6.82,4.75],[10,9.1,6],[14,9.22,5],[16,6.3,4.3],[18,3.6,3.4]];
  loft(m,bodice.map(([z,w,d])=>[...body(0,0,z),w,d]),
    u=>tint(leaf,1+.22*cos(8*tau*u)),.19,20);
  m.tube(body(0,0,14),body(0,0,22),3.9,3.16,skin,.12);
  m.tube(body(0,0,16),body(0,0,17.6),4.72,4.22,gold,.47);
  for(const s of sides){
    stroke(m,[body(8.47*s,0,14),body(5*s,-4.9,8),body(0,-5,1)],1.1,sage,.19);
    stroke(m,[body(8.47*s,0,12),body(5*s,-5.4,6),body(0,-5.36,1)],.57,gold,.39);
    const shoulder=body(8.1*s,0,13.1);
    const elbow=body(s*(13+11*air),4+11*air,5.5+2*air*s-5*rest);
    const wrist=body(s*(13+25*air),5+19*air,-7+8*air+3*air*s+2*sway*s);
    const palm=shift(wrist,s*3*air,1.2,-2*rest+air*s*1.69);
    stroke(m,[shoulder,blend(shoulder,elbow,.38),elbow,blend(elbow,wrist,.33),wrist,palm],
      [3.32,3.07,2.42,2.57,1.61,2.09],skin,.1,10);
    m.oval(shoulder,[3.91,4.12,3.7],sage,.24);
    band(m,shoulder,elbow,.13,.086,3.71,gold);
    band(m,elbow,wrist,.81,.106,2.23,gold);
    for(let j=-1;j<3;j++){
      const q=shift(palm,0,j-.5,0);
      m.tube(q,shift(q,s*air*(4-.35*j*j),1,-3*rest+s*1.37*air),.65,.29,skin,.08,6);
    }
  }
  // Alternating peony petals trail from the waist, followed by leafy sepals.
  for(let layer=0;layer<3;layer++)for(let i=0;i<10;i++){
    const a=(i+.43*layer)*tau/10,c=cos(a),s=sin(a);
    const radius=layer===2?13.5:20.4-1.2*layer;
    const length=layer===2?9:18-4*layer;
    const tip=shift(waist,radius*s-lean*4,radius*c-11.3*air,
      -length+3*c*air+wind*2.52*sin(.67*phase+3*a));
    petal(m,shift(waist,5.71*s,3.72*c,2),tip,a,layer===2?4.24:7.88,
      layer===2?3:3.72,(layer===2?[leaf,sage]:layer?[0xffb5c3,blush]:[rose,0xb32561])[i%2]);
  }
  loft(m,[[...body(0,0,-2),8.12,6.3],[...body(0,0,.47),7.82,5.81]],gold,.41);
  m.oval(body(0,-6.24,-.92),[2.03,1.73,2.58],0x24d6c5,.57,10);

  head(m,skull,0x713823,true);
  const hair=(x,y,z)=>shift(skull,x,y,z);
  m.oval(hair(0,-4.5,8),[6.47,6.21,6.17],0x9c5126,.2,16);
  for(let j=0;j<11;j++){
    const a=tau*j/11,x=sin(a),y=cos(a);
    stroke(m,[hair(x*5,y*5-3,4.7),hair(x*6.54,y*6.35-4.7,8.1),
      hair(x*5.24,y*5.21-4.87,12),hair(0,-4.48,14)],
      [1.76,1.94,1.76,.86],tint(0xb0582c,1+.21*cos(j*4)),.22,8);
  }
  for(let j=0;j<12;j++){
    const a=tau*j/12,x=sin(a),y=cos(a);
    petal(m,hair(6*x,6*y-3,4.4),hair(10*x,10*y-3,11+3*cos(3*a)),a,
      2.75,1.41,j%2?rose:blush);
    m.oval(hair(7.41*x,7.41*y-3,6.04),[.96,.96,.96],gold,.53,8);
  }
  for(const s of sides) {
    for(let i=0;i<3;i++)stroke(m,[hair(s*4,-6,3),hair(s*6.4,-7.37,-2),
      hair(s*(7.3+i),-9-i-5*air,-7),hair(s*(7+sway),-12-i*2-7*air,-9-3*i)],
      [1.54,1.93,1.49,.13],i===1?0xdf8245:0xa04926,.17,8);
  }
  return {...attitude(state,{pitch:.61,restYaw:1.08,roll:.56,zoom:1.02-.11*abs(lean)}),
    shadowY:127,shadowWidth:35};
}
