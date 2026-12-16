// Two abreast. All dimensions share one ground plane, the underside of the
// runners. Reins, traces and the four feet are attached to moving joints.
import {attitude, blend, ease, loft, mix, stroke, tint} from './volume-flight-shape.js?v=flight-12-1';

const {PI, sin, cos, abs} = Math;
const tau = PI*2;
const gold = 0xf7ad38, brass = 0xc27526, lemon = 0xffdb72;
const berry = 0xad1232, red = 0xe62432, wine = 0x5b1123, leather = 0x43232a;
const white = 0xfff5dd, wool = 0xd5cfd1, pine = 0x0f645b, ink = 0x1d151f;
const sides = [-1,1], floor = -24;
const pulse = (t,a,b,c) => ease(a,b,t)*(1-ease(b,c,t));

// Gold inlay on the lacquered sides and the rear panel.
function star(mesh,at,r) {
  const peak = at(0,0,.75);
  function point(i) {
    const a = PI*i/8, d = i%2 ? .26 : i%4 ? .63 : 1;
    return at(sin(a)*r*d,cos(a)*r*d,0);
  }
  for (let i=0;i<16;i++) mesh.tri(peak,point(i),point(i+1),i%2 ? brass : lemon,.49);
}

function sleigh(mesh) {
  // The rolled rim follows the dipped side and rises again at the dash.
  // Stations are longitudinal position, half width, lower and upper edge.
  const stations = [
    [-59,19,-8,6],[-56,20,-11,4],[-51,20,-13,1],[-43,19,-14,-1],
    [-32,18,-14,-3],[-24,17,-14,-5],[-16,16,-14,-6],[-10,16,-13,-4],
    [-6,17,-11,0],[-3,18,-7,4],[-2,18,-5,5]
  ];
  const rim = (side,i,h) => {
    const [y,w,lo,hi] = stations[i];
    return [side*(w-2+2*h),y,mix(lo,hi,h)];
  };
  const last=stations.length-1;
  for (const s of sides) {
    const panel = (u,t)=>rim(s,Math.round(u*last),t);
    mesh.grid(last,4,panel,(u,t)=>t===0?wine:t===1?red:berry,.34);
    for (const h of [0,1]) {
      const line=stations.map((_,i)=>rim(s,i,h));
      stroke(mesh,line,h?1.42:1.05,h?gold:brass,.61);
    }
    stroke(mesh,stations.map((_,i)=>rim(s,i,.76)),.37,lemon,.44,6);
    star(mesh,(y,z,x)=>[s*(18.6+x),-44+y,-8+z],4.55);
    // Curled runners and swept braces.
    const skid=(y,z)=>[s*14,y,z];
    const rail=[[-63,-19],[-61,-21.8],[-56,-22.65],[-10,-22.65],[-4,-22.1],
      [2,-20],[6,-16],[7,-12],[6,-8.7],[3.5,-7.5],[1,-8.4],[.5,-10.5],[2,-11.6]];
    stroke(mesh,rail.map(([y,z])=>skid(y,z)),1.35,gold,.69,10);
    mesh.oval(skid(2,-11.6),[1.68,1.68,1.68],lemon,.52,8);
    stroke(mesh,[skid(-51,-12),skid(-47,-19),skid(-43,-22)],2,berry,.26);
    stroke(mesh,[skid(-14,-12),skid(-18,-19),skid(-22,-22)],2,berry,.26);
    stroke(mesh,[skid(-53,-12),skid(-48,-19),skid(-43,-21),skid(-34,-20),
      skid(-28,-16),skid(-27,-13)],.82,brass,.55);
  }
  mesh.grid(last,1,(u,t)=>rim(t*2-1,Math.round(u*last),0),wine,.18);
  // Two planks and a compass star sit flush against the underside.
  for(const s of sides) {
    mesh.tube([s*9,-43,-14.1],[s*9,-16,-14.1],.65,.65,brass,.31,6);
    mesh.tube([s*14,-45,-20],[s*14,-45,-12],1.14,1.14,brass,.37,6);
  }
  star(mesh,(x,y,z)=>[x,-30+y,-14.14-z],7.55);
  for (const i of [0,last]) {
    const left=rim(-1,i,1), right=rim(1,i,1);
    mesh.quad(rim(-1,i,0),rim(1,i,0),right,left,berry,.36);
    mesh.tube(left,right,1.4,1.4,gold,.61);
    for (const tip of [left,right]) mesh.oval(tip,[1.92,1.92,1.92],lemon,.54,10);
    star(mesh,(x,z,y)=>[x,left[1]+(i?1:-1)*(.21+y),z-1],5.2);
  }
  // Padded seat and a little turned-down green lining over the back rail.
  mesh.oval([0,-25,-9.6],[16,14,4.2],pine,.15,16);
  mesh.grid(18,3,(u,t)=>[36*u-18,-59.7-.8*sin(PI*t),
    5-t*(1.9+1.33*(1-cos(tau*3*u)))],pine,.12);
}

function parcels(mesh) {
  // A gathered velvet sack cinched with a gold cord.
  loft(mesh,[[-7,-45,-12,0,0],[-7,-45,-7,9,9],[-7,-45,0,11.2,10],
    [-7,-46,6,10.5,9.2],[-8,-46,11,7.2,6],[-9,-46,14,2.8,3.1],
    [-9,-46,17,5,4],[-10,-46,19,6,5],[-10,-46,17,0,0]],
    (u,v)=>tint(pine,(.85+.2*v)*(1+.14*cos(7*tau*u))),.12,28);
  mesh.oval([-9,-46,14],[4.2,4.3,1.7],gold,.47);
  stroke(mesh,[[-9,-46,14],[-7,-52,14],[-4,-54,10]],.63,lemon,.4,6);
  mesh.oval([-4,-54,10],[1.55,1.5,1.62],gold,.62,8);
  function gift(x,y,z,w,h,paint,ribbon) {
    // A fitted lid and two crossed strips of ribbon.
    const point=(i,j,k)=>[x+i*w,y+j*w,z+k*h];
    for (const s of sides) {
      for (const along of [false,true]) {
        const p=(u,v,d=1)=>along?point(u,d*s,v):point(d*s,u,v);
        mesh.quad(p(-1,0),p(1,0),p(1,1),p(-1,1),paint);
        mesh.quad(p(-1,.82,1.04),p(1,.82,1.04),p(1,1,1.04),p(-1,1,1.04),tint(paint,1.23));
        mesh.quad(p(-.17,0,1.06),p(.17,0,1.06),p(.17,1,1.06),p(-.17,1,1.06),ribbon,.37);
      }
      const bow=[[0,0,1],[.5*s,.2,1.26],[.75*s,0,1.23],[.6*s,-.19,1.09],[0,0,1]];
      stroke(mesh,bow.map(v=>point(...v)),.67,ribbon,.45,6);
    }
    mesh.quad(point(-1,-1,1),point(-1,1,1),point(1,1,1),point(1,-1,1),paint);
    for(const [a,b] of [[.17,1],[1,.17]]) {
      mesh.quad(point(-a,-b,1.01),point(-a,b,1.01),point(a,b,1.01),point(a,-b,1.01),ribbon,.36);
    }
  }
  gift(10,-50,-9,6.5,22,0x185e9c,lemon);
  gift(11,-39,-9,4.25,18,0xe7a631,red);
}

function santa(mesh,lean,flutter) {
  const headY=-18+lean, handY=-7+lean;
  const skin=0xf3aa84;
  mesh.oval([0,-22,1.3],[13.3,12.3,12.7],red,.12,20);
  // Fitted shoulder yoke meeting a loose scarlet coat at the back.
  loft(mesh,[[0,-22,-6,13,10],[0,-22,1,14.8,12.91],[0,-22,5,14.1,12.1],
    [0,-21,8.45,12.6,9.1],[0,-21,9,0,0]],(u,t)=>tint(red,1-.12*cos(tau*8*u)*(1-t)),.12,24);
  star(mesh,(x,z,y)=>[x,-34.8-y,z+2.6],3.5);
  mesh.oval([0,-23,-3],[13.3,12,3],leather,.18,16);
  mesh.oval([0,-11,-3],[3.5,1.45,2.32],gold,.65,10);
  mesh.oval([0,-20,8.5],[12.4,10,3.2],white,.12,16);
  mesh.oval([0,headY,14],[8.4,8.5,9.4],skin,.14,18);
  mesh.oval([0,headY-2.6,13.5],[9.2,7.8,7.82],wool,.08,16);
  for(let i=-3;i<=3;i++) {
    const a=i*.48;
    mesh.oval([8.1*sin(a),headY-2-7.2*cos(a),13.42+.51*cos(3*a)],
      [2.5,2.34,3.79],i%2?white:0xece4db,.08,10);
  }
  // The moustache covers the seam between the cheeks and the curled beard.
  loft(mesh,[[0,headY+11,-1,0,0],[0,headY+11,2,5,2.6],[0,headY+9,7,8,4.5],
    [0,headY+5,12,9,4.5],[0,headY+4,13,0,0]],white,.095,16);
  for (const s of sides) {
    mesh.oval([s*3.45,headY+7.65,15.1],[.82,.61,1],ink,.44,8);
    mesh.oval([s*3.35,headY+7,16.84],[2.28,.86,.64],white,.14,8);
    mesh.oval([s*3,headY+9.15,11.68],[4.4,2,1.85],white,.12,12);
    for(let i=0;i<4;i++) {
      const angle=.75*i+.41;
      mesh.oval([s*7.45*sin(angle),headY+7.77*cos(angle),10.6],
        [2.38,2.45,3.4],i%2?white:wool,.12,8);
    }
    const hand=[s*12,handY,4.6], forearm=[s*14.6,-15,3.38];
    stroke(mesh,[[s*7,-23,5],[s*12,-21,4],forearm,hand],[5.22,5.06,4.4,3.48],red,.16,12);
    mesh.oval(blend(forearm,hand,.58),[4.19,3.38,4.16],white,.1);
    mesh.oval(hand,[3.43,4.12,3.55],pine,.18);
    mesh.oval([s*10,handY+1,6.2],[1.6,2.6,1.5],pine,.18,8);
  }
  mesh.oval([0,headY+8.8,13.34],[2.8,2.1,2.05],0xf18a6c,.2);
  // The bent point trails to one side, clear of both the sack and antlers.
  const tip=[14+flutter,headY-11,22];
  loft(mesh,[[0,headY,18,9.9,9.6],[0,headY,22,9.2,8.6],
    [1,headY-1,25,7.79,7.4],[3.5,headY-3,28,5.1,5.4],
    [5,headY-5,29,3.65,3.8],[6,headY-6,30,0,0]],red,.12,18);
  stroke(mesh,[[4,headY-4,26.8],[7,headY-7,26.7],[11,headY-9,25],tip],[3.3,3,2.3,1.52],red,.13,12);
  mesh.oval(tip,[3.81,3.76,3.8],white,.1);
  mesh.grid(24,8,(u,t)=>[(9.22+1.71*cos(t*tau))*sin(u*tau),
    headY+(9+1.71*cos(t*tau))*cos(u*tau),19+2.79*sin(t*tau)-.78*sin(u*tau)],white,.12);
  return handY;
}

// Offsetting the fore and hind beats lets the knees fold in recovery and
// separates the two pairs of hooves even along the rider's line of sight.
function stride(mesh,at,s,front,beat,run,drop,fur) {
  const a=beat+.51*s+(front?0:1.89);
  const reach=sin(a), fold=.5-.5*cos(a), dir=front?1:-1;
  const x=s*4.58, y=dir*8.65;
  const hip=at(x,y,0);
  const knee=at(x+.5*s,y+dir*mix(-1.45,3.85+6.4*reach,run)+dir*drop*.83,
    -9.2+2.6*run*reach+drop*.4);
  const hock=at(x+(.72+1.46*run)*s,y+dir*mix(.5,7.9+9*reach-5*fold,run),
    -14+run*(5.66*reach+4.42*fold)+.65*drop);
  const hoof=at(x+s*(1+2.45*run),y+dir*mix(.65,10.6+10*reach-4*fold,run),
    mix(floor+3.36+drop,-16.5+7.18*reach+5.21*fold,run));
  const thigh=blend(hip,knee,.54);
  thigh[1]+=front?-.68:1.71;
  const sock=blend(hock,hoof,.6);
  stroke(mesh,[hip,thigh,knee,hock,sock],[3.88,front?2.94:3.71,1.76,1.07,.95],fur,.105,8);
  mesh.tube(sock,hoof,1,1.29,white,.09,7);
  mesh.oval(hoof,[1.42,2.12,1.36],ink,.26,8);
}

function antler(mesh,head,s) {
  const horn=(x,y,z)=>head(s*x,y,z);
  const beam=[horn(2.9,-1,3.9),horn(5,-4,8),horn(8.5,-7,11),horn(13,-7,13),
    horn(16,-5,17),horn(16.65,0,20.4),horn(15,4,22)];
  stroke(mesh,beam,[1.55,1.56,1.52,1.29,1.16,.84,.16],0xd29351,.18,8);
  for(const [n,x,y,z] of [[1,7,4,13],[2,9,0,20],[3,12,-4,22],[4,20,-7,22],[5,20,2,23]]) {
    const tip=horn(x,y,z);
    const crook=blend(beam[n],tip,.48);
    crook[1]+=.96;
    stroke(mesh,[beam[n],crook,tip],[1.14,.86,.08],0xefbc75,.18,6);
  }
}

function deer(mesh,side,phase,run,drop,sway,handY) {
  const fur=side<0?0x9c4d27:0x865036;
  const chest=side<0?0xd2844c:0xb27546;
  const beat=phase+side*.91;
  const x=side*mix(23,37,run), y=24+run*1.55*cos(beat);
  const z=-2-drop+(4+1.55*sin(beat*2))*run;
  const at=(i,j,k)=>[x+i,y+j,z+k];
  const nod=run*sin(beat*2+.65);
  const head=(i,j,k)=>at(i,17.5+j+.7*nod,13.6+k+1.6*nod);
  for(const s of sides) for(const front of [false,true]) stride(mesh,at,s,front,beat,run,drop,fur);
  mesh.oval(at(0,0,0),[7.25,15.4,7.8],fur,.095,16);
  mesh.oval(at(0,-8,.66),[7.06,8.62,7.34],chest,.09,12);
  // A leather surcingle carries the traces behind the shoulders.
  mesh.grid(16,3,(u,t)=>at(7.51*cos(tau*u),-.82+2.74*t,8.03*sin(tau*u)),
    (u,t)=>t===0||t===1?gold:leather,.23);
  mesh.oval(at(0,.48,8),[1.83,1.63,1.15],gold,.67,8);
  mesh.oval(at(0,-13,2),[5.1,3.47,5.9],white,.115,12);
  stroke(mesh,[at(0,-13,5),at(.9*sway,-17,5.6),at(1.5*sway,-19,3.35)],
    [2.4,2.2,.6],chest,.09);
  // Cream ruff, raised neck and the jingling collar move with the head.
  const neck=[at(0,6,.15),at(0,10,2.45),at(0,12,6.75),head(0,-2,-1)];
  stroke(mesh,neck,[7.52,7.91,6.33,4.56],chest,.1,14);
  stroke(mesh,[at(0,11,-5),at(0,15,1),head(0,1,-2)],[4.46,5.5,3.04],white,.09,12);
  mesh.tube(neck[2],blend(neck[2],neck[3],.39),7.45,6.98,red,.26,14);
  mesh.oval(at(0,19,4.1),[2.37,2.36,2.53],gold,.58,10);
  mesh.oval(head(0,0,0),[5.25,6.92,5.71],fur,.11,14);
  mesh.oval(head(0,5.52,-1.8),[3.96,5.65,3.91],chest,.12);
  mesh.oval(head(0,7,-3.4),[3.82,4.39,2.53],white,.12,10);
  mesh.oval(head(0,10.4,-1.6),[2.89,2.17,2.02],side<0?0xfc1931:ink,.41,10);
  for(const s of sides) {
    stroke(mesh,[head(s*3,-2,2.7),head(s*6.8,-3,4.35),head(s*10,-4,6.18)],
      [1.6,2.45,.13],chest,.11);
    mesh.oval(head(s*4.8,2.47,.74),[1,1.43,1.49],ink,.45,8);
    mesh.oval(head(s*5.37,2.96,1.2),[.42,.5,.5],white,.18,6);
    antler(mesh,head,s);
    const bit=head(s*4.42,3.33,-2.88);
    stroke(mesh,[head(s*4.43,-3,2.5),head(s*5.1,-.8,-1),bit,head(s*3.74,6.21,-.36)],
      .64,leather,.18,6);
    mesh.oval(bit,[1.22,1.17,1.16],gold,.53,8);
    // The bright sleigh bells trace the front and side of the harness.
    for(const pt of [at(s*6.84,12.2,7.18),at(s*6.05,16.4,5)]) {
      mesh.oval(pt,[1.69,1.72,1.81],gold,.56,8);
    }
    const hitch=at(s*7.37,10,1.3);
    stroke(mesh,[at(s*5.6,10,10.25),hitch,at(s*5.11,10,-4.5)],1.13,leather,.14);
    const trace=[side*17,-4,.27];
    const belly=blend(trace,hitch,.48);
    belly[2]-=2.5;
    stroke(mesh,[trace,belly,at(s*7.46,.5,-.76),hitch],[.76,.74,.86,1],leather,.14,6);
    mesh.oval(hitch,[1.54,1.62,1.65],gold,.62,8);
    if(s===-side) {
      const hand=[side*12,handY,4.6];
      const points=[hand,blend(hand,bit,.25),blend(hand,bit,.5),blend(hand,bit,.75),bit];
      for (let i=1;i<4;i++) points[i][2]-=(4.22+.64*sway)*sin(i*PI/4);
      stroke(mesh,points,.68,berry,.19,6);
    }
  }
}

export function drawSleigh(mesh,state) {
  const {phase=0,grounded=0,approach=0,landing=-1,launch=-1,gust=0}=state;
  const rest=launch>=0?1-ease(.27,.75,launch):landing>=0?1:Math.max(grounded,approach);
  const run=1-rest;
  const drop=2.6*pulse(landing,0,.12,.45)+3.1*pulse(launch,0,.18,.34);
  const sway=run*(1+.63*gust)*sin(phase*.79);
  const lean=1.22*run+.49*sway+drop*.66;
  sleigh(mesh);
  parcels(mesh);
  const handY=santa(mesh,lean,sway);
  for(const side of sides) deer(mesh,side,phase,run,drop,sway,handY);
  const pose=attitude(state,{pitch:.65,roll:.52,yaw:.54,restYaw:1.07,restPitch:.23});
  const zoom=1.19-.35*abs(pose.roll)-.105*ease(.64,1.03,pose.pitch);
  return {...pose,zoom,centerX:100,centerY:75,shadowY:75-floor*zoom,shadowWidth:73};
}
