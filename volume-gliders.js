import {attitude,blend,ease,mix,stroke,tint} from './volume-flight-shape.js?v=flight-12-1';

const {PI,cos,sin,abs}=Math;
const tau=2*PI;
const sides=[-1,1];
const pulse=(t,a,b,c)=>ease(a,b,t)*(1-ease(b,c,t));

export function drawPaperPlane(mesh,state) {
  const {phase=0,grounded=0,turn=0,gust=0,approach=0,landing=-1,launch=-1}=state;
  const g=launch>=0?1-ease(.23,.54,launch):landing>=0?1:Math.max(approach,grounded);
  const creak=4.8*pulse(landing,0,.09,.43)-3.4*pulse(launch,.08,.29,.58);
  const bone=0xede4cf,ink=0x2b579a,red=0xc63b35;
  // A single dart with a deep V fold and two folded-over leading edges.
  // Coordinates on the stationery run from the centre seam to the tip
  // and from the nose to the diagonal trailing edge.
  for(const s of sides) {
    const flex=(1-g)*(sin(phase*.7)*1.7+gust*sin(1.26*phase+s*.42)*2.75-1.45*s*turn);
    const wing=(u,v,h=0)=>{
      const lift=(16+flex-6*g-creak)*u+3.7*u**6;
      return [s*v*(4+57*u),78-v*(125+12*u),v*(lift-5+3*sin(u*PI)+h)];
    };
    const depth=(u,v)=>[s*v*(.34+3.66*u),78-v*(125+7*(1-u)),v*(-23+18*u)];
    mesh.grid(3,4,depth,(u,v)=>tint(0x9aaabd,.74+.23*u+.08*v),.04);
    mesh.grid(1,4,(u,v)=>[s*v*(.34-.34*u),78-132*v,-23*v],bone,.02);
    mesh.grid(24,10,wing,(u,v)=>tint(s<0?0xfff9e9:0xe9eced,
      .82+.18*ease(0,.19,u)-.056*u**5+.02*v),.055);
    // The underside has a second flap. Its free edge lifts slightly away
    // from the sheet and tapers back to the nose.
    mesh.grid(8,7,(u,v)=>wing(.37+.63*u,v*(.40+.49*u),-.24-1.8*(1-u)),
      u=>tint(bone,.77+.23*u),.03);
    mesh.grid(3,9,(u,v)=>wing(1,v*(.89+.11*u),-.24*(1-u)),bone,.02);
    const line=(a,b,v,w,h,color,n=12)=>{
      mesh.grid(n,1,(x,y)=>wing(mix(a,b,x),v+w*y,h),color,.04);
    };
    // Blue rules and an airmail border wrap over each tip. The red and
    // blue lozenges are separate from the cream edge of the paper.
    for(let j=0;j<10;j++){
      const v=.31+j*.066;
      line(.015,.989,v,.0036,.21,0x99bcd1);
    }
    for(const sign of [-1,1]){
      const h=sign*.36;
      line(.02,.996,.93,.008,h,ink);
      for(let i=0;i<8;i++){
        mesh.grid(4,2,(u,v)=>wing(.014+i*.119+u*.066+v*.073,.948+.05*v,h),
          i%2?red:ink,.04);
      }
      mesh.grid(3,12,(u,v)=>wing(.94+.06*u,v*.924,h),s===1?red:ink,.06);
      mesh.grid(1,12,(u,v)=>wing(.896+.015*u,v*.924,h),s===1?red:ink,.04);
    }
    // A small postmark, drawn on the paper itself, stays flush in gusts.
    if(s===1) {
      const stamp=(x,y,h=.48)=>wing(.53+.024*x,.697-.0076*y,h);
      for(const r of [10,12]) mesh.grid(32,1,(u,v)=>stamp((r+v)*cos(tau*u),(r+v)*sin(tau*u)),red,.03);
      for(const t of sides) {
        mesh.tri(stamp(0,8),stamp(t*7,-6),stamp(0,-2),red,.03);
        mesh.tri(stamp(0,8),stamp(t*1.4,-6),stamp(0,-2,.51),ink,.03);
      }
    } else {
      for(let i=0;i<3;i++) mesh.grid(24,1,(u,v)=>stampWave(u,v,i),ink,.03);
      function stampWave(u,v,i) {return wing(.31+.48*u,.69+.034*i+.011*sin(4*PI*u)+.009*v,.48);}
    }
    stroke(mesh,[wing(0,0),wing(0,.61),wing(0,1)],[.01,.34,.46],0x89a4be,.03,5);
  }
  const pose=attitude(state,{pitch:.69,yaw:.64,roll:.78,restPitch:.32,restYaw:1.02,zoom:1.04-.093*abs(state.bank||0)});
  return {...pose,centerY:75+12*g+creak*.5,shadowY:110,shadowWidth:65};
}

const navy=0x142945,carbon=0x17212b,steel=0x8ca6b3,alloy=0xdee9ee;
const orange=0xf45817,sun=0xffc223,white=0xfef9e6,cyan=0x0dacc9;
const stations=[0,.117,.231,.343,.45,.55,.644,.731,.808,.876,.934,1];

// The tip washout, scalloped leech and batten pockets are part of the
// sail surface. The kingpost, flying wires and A-frame use its hard points.
export function drawHangGlider(mesh,state) {
  const {phase=0,bank=0,turn=0,gust=0,flightAngle=0,grounded=0,approach=0,landing=-1,launch=-1}=state;
  const deploy=launch>=0?1-ease(.3,.91,launch):landing>=0?1:Math.max(grounded,ease(.03,.91,approach));
  const brace=pulse(landing,0,.16,.54)+pulse(launch,0,.21,.41);
  const flare=deploy*(1-ease(.02,.73,landing))*(launch>=0?ease(.15,.47,launch):1);
  const aim=turn*(1-deploy);
  const frame=[0,8,10],mast=[0,3,32],keel=[0,-17,11];
  const cable=(a,b,r=.29)=>mesh.tube(a,b,r,r,steel,.45,5);
  const bar=(a,b,r=1)=>mesh.tube(a,b,r,r,alloy,.65,9);
  const grips=[];
  for(const s of sides) {
    const flex=(1-deploy)*(.64+gust)*sin(phase*.78+s*.26);
    const sail=(u,v,h=0)=>{
      const sweep=49-72*u-.9*u*u,root=-5-38*u**1.68;
      const pocket=sin(PI*v),ripple=flex*sin(phase*.68-4*u)*v*v;
      const z=13+3.8*sin(u*PI)-8*u*u+6.2*pocket*(1-.63*u)
        +v*(-2+6*u*u)+u*u*(flex+3.8*aim*s)+ripple*u;
      return [s*u*(90-2.1*v**3),mix(sweep,root,v),z+h];
    };
    for(let j=0;j<stations.length-1;j++) {
      const a=stations[j],b=stations[j+1];
      const panel=(u,v,h=0)=>{
        const p=sail(mix(a,b,u),v,h),f=sin(u*PI);
        p[2]+=f*sin(v*PI)*1.22;
        p[1]+=f*v**5*1.32;
        return p;
      };
      // Offset chevrons run across the panels rather than along the seams.
      const stripe=u=>.21+.42*abs(1.65*u-1);
      const cuts=[()=>0,()=>.095,stripe,u=>stripe(u)+.076,u=>stripe(u)+.118,
        u=>stripe(u)+.3,()=>.963,()=>1];
      const swatches=[orange,sun,white,navy,cyan,j===10?orange:navy,orange];
      for(let k=0;k<swatches.length;k++) {
        mesh.grid(4,k===1||k===5?5:2,(u,v)=>{
          const span=mix(a,b,u);
          return panel(u,mix(cuts[k](span),cuts[k+1](span),v));
        },(u,v)=>tint(swatches[k],.87+.13*sin(u*PI)),.12);
      }
      stroke(mesh,Array.from({length:11},(_,k)=>sail(b,k/10,.04)),.32,
        j===10?orange:0x9f5746,.16,5);
      stroke(mesh,[sail(a,0),sail((a+b)/2,0),sail(b,0)],1.49,orange,.29,9);
      mesh.tube(sail(a,0,-.42),sail(b,0,-.42),1.26,1.26,alloy,.56);
    }
    // Double surface under the nose, crossbar and landing wires.
    mesh.grid(16,5,(u,v)=>sail(u,v*.37,-1.45+.86*v),v=>v>.75?white:sun,.12);
    const cross=sail(.644,.08,-2),grip=[s*16,14,-31];
    grips.push(grip);
    bar(frame,cross,1.17);
    cable(mast,cross);
    cable(mast,sail(.731,1));
    cable(mast,sail(.343,1));
    bar(frame,grip,1.05);
    cable(cross,grip,.37);
    cable(keel,grip);
    cable(sail(0,0),grip);
    mesh.oval(grip,[1.65,1.65,1.65],carbon,.32);
    mesh.oval(cross,[1.82,1.82,1.73],navy,.5);
    const tip=sail(1,.07);
    mesh.oval(tip,[1.9,2.6,1.65],navy,.4);
  }
  bar(keel,[0,49,13],1.19);
  bar(frame,mast,.73);
  mesh.oval(mast,[1.4,1.4,1.2],orange,.35);
  mesh.oval([0,48,13],[2.9,3.45,2.36],navy,.33);
  cable([0,47,13],mast);
  cable(mast,keel);
  bar(...grips,1.23);
  mesh.tube([-13,14,-31],[13,14,-31],1.36,1.36,carbon,.11,10);

  // Weight shift moves the suspended harness; both wrists stay locked
  // to the bar. Rotate towards upright and bring the legs out to flare.
  const swing=1.39*deploy-.09*flightAngle*(1-deploy);
  const cx=cos(swing),sx=sin(swing),shift=aim*9;
  const torso=(x,y,z)=>[shift*(1-y*.018)+x,1+y*cx-z*sx+5*deploy,
    -16-3*deploy-2.6*brace+y*sx+z*cx];
  function section(rows,color,gloss=.16) {
    mesh.grid(16,rows.length-1,(u,v)=>{
      const [y,w,h,z]=rows[Math.round(v*(rows.length-1))];
      return torso(w*cos(u*tau),y,z+h*sin(u*tau));
    },color,gloss);
  }
  const back=-31+21*deploy;
  section([[back,0,0,-1],[back+1,2.7,2.1,-1],[back+4,4,3,-.7],[-5,5.6,4.6,0],
    [2,5.25,4.6,0],[7,5.8,4.35,.2],[10,4.6,4,0],[12,2.7,2.6,0],[13,0,0,0]],
    (u,v)=>v>.78?orange:v>.64?0xe9441b:sin(tau*u)>.55?0x245886:navy);
  section([[-9,4.5,1.1,2.4],[-5,5.18,2.7,3.5],[2,5.3,2.74,3.6],[7,4.9,2.45,3.4],[9,4.1,.2,3.1]],
    (u,v)=>abs(v-.5)<.15?cyan:carbon,.21);
  const head=torso(0,16.4,2.2);
  mesh.oval(head,[5.56,5.89,5.64],white,.34,18);
  mesh.oval([head[0],head[1]+3.15,head[2]-.12],[5.17,3.55,3.58],0x163651,.86,18);
  mesh.grid(14,4,(u,v)=>{
    const t=(u-.41)*PI,b=(v-.5)*.67;
    return [head[0]+5.68*sin(b),head[1]-5.97*cos(t)*cos(b),head[2]+5.78*sin(t)*cos(b)];
  },(u,v)=>v===.5?sun:orange,.23);
  for(const s of sides) {
    mesh.oval([head[0]+s*5,head[1],head[2]-.65],[.87,1.82,2.16],carbon,.36);
    const hip=torso(s*2.65,-5,-.8),anchor=torso(s*4,1,3.8);
    mesh.tube(frame,anchor,.69,.87,carbon,.16);
    mesh.tube(anchor,hip,.73,1.1,carbon,.22);
    mesh.oval(anchor,[1.3,1.3,1.3],alloy,.68);
    const shoulder=torso(s*5.23,9,0);
    const hand=blend([s*11.4,14,-31],blend(grips[s===1?1:0],frame,.52),deploy);
    const elbow=blend(shoulder,hand,.54);
    elbow[0]+=s*(3.84+deploy); elbow[1]-=5.3;
    mesh.oval(shoulder,[3.14,3.54,3.25],orange,.16);
    stroke(mesh,[shoulder,blend(shoulder,elbow,.49),elbow,blend(elbow,hand,.19)],
      [3.05,2.75,2.31,2.21],orange,.15,12);
    stroke(mesh,[elbow,blend(elbow,hand,.55),hand],[2.4,2.24,1.48],navy,.19,12);
    mesh.tube(blend(elbow,hand,.71),blend(elbow,hand,.89),1.96,1.86,sun,.18);
    mesh.oval(hand,[2.03,2.34,2.08],carbon,.22);
    const foot=torso(s*2.4,-29+4.5*brace,-1.52+deploy*1.2);
    foot[1]+=s*deploy*(4.8+sin(phase)*2*(1-grounded));
    const knee=blend(hip,foot,.47);
    knee[1]+=deploy*(4+brace*3);
    stroke(mesh,[hip,knee,foot],[2.54,2.38,1.6],0x243956,.12,10);
    mesh.oval(foot,[2.28,2.45+1.67*deploy,3.6-1.19*deploy],carbon,.2,12);
    mesh.oval([foot[0],foot[1]-1.7*(1-deploy),foot[2]-1.47*deploy],
      [2.16,1.25+2.45*deploy,3.33-2.38*deploy],0x657588,.1,10);
  }
  const pose=attitude(state,{pitch:.54,roll:.83,restYaw:.93,restPitch:.12,zoom:.938-.065*abs(bank)});
  pose.pitch+=.26*flare;
  return {...pose,shadowY:126,shadowWidth:62};
}
