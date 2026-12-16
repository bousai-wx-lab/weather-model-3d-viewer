// Independent flight suit. Pelvis origin, centimetres, +Y towards the head
// and +Z towards the back. All surfaces, including the cape, share depth.
const {PI,sin,cos,abs,hypot}=Math;
const tau=2*PI;
const mix=(a,b,t)=>a+(b-a)*t;
const blend=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t),mix(a[2],b[2],t)];
function ease(a,b,t) {
  const v=Math.max(0,Math.min(1,(t-a)/(b-a)));
  return v*v*(3-2*v);
}

// Local cross sections follow the joint, so a bent limb keeps its volume
// and the sole of a boot stays attached even when seen end-on.
function axis(a,b) {
  const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2];
  const n=hypot(dy,dz)||1, l=hypot(dx,n);
  const zy=-dz/n, zz=dy/n;
  return (t,x=0,z=0)=>[a[0]+dx*t+x*n/l,
    a[1]+dy*t-x*dx*zz/l+z*zy,a[2]+dz*t+x*dx*zy/l+z*zz];
}

export function drawSkyHero(mesh,{phase=0,bank=0,grounded=0,turn=0,gust=0,
  approach=0,landing=-1,launch=-1,flightAngle=0,pitchLag=0,diveBlend}) {
  const suit='#0c514e', sea='#13817a', jade='#27a698', deep='#103738';
  const rubber='#111c24', carbon='#20303b', steel='#465762', silver='#bacfd1';
  const gold='#e5a13a', light='#a3ffed', skin='#bd805c', hair='#321f1b';
  const departing=launch>=0, arriving=!departing && landing>=0;
  const brake=departing?0:arriving?1:ease(0,1,approach);
  const brace=brake*(1-ease(.33,.95,landing));
  const impact=arriving?ease(0,.16,landing)*(1-ease(.26,.78,landing)):0;
  const charge=ease(0,.19,launch)*(1-ease(.19,.31,launch));
  const spring=ease(.30,.48,launch)*(1-ease(.48,.85,launch));
  const g=departing?1-ease(.30,.82,launch):mix(grounded,1,brake),air=1-g;
  const armFold=departing?1-ease(.04,.30,launch):arriving?ease(0,.37,landing):grounded;
  const drop=3*brace+30*impact+26*charge-8*spring;
  const lean=.09*brace+.44*impact+.4*charge, twist=.19*impact-.14*charge;
  const hipShift=9*impact+8*charge;
  const co=cos(lean),si=sin(lean),ct=cos(twist),st=sin(twist);
  const wave=sin(phase*.47),flutter=gust*sin(phase*1.8);
  const slope=sin(flightAngle)/sin(1.26);
  const dive=Math.max(0,-slope),rise=Math.max(0,slope);
  const diving=diveBlend??ease(0,.12,dive);
  // Yaw only follows a change of course. Ease from the rear view into
  // the dive without orbiting to either side of the flight axis.
  const pitch=mix(.65+.50*rise-.96*diving-.60*dive+.16*pitchLag,1.37,g);
  const yaw=air*turn*.56;
  const roll=bank*.44*air;
  const heading=turn*.165*air,elevation=(.105*rise-.105*dive)*air,twistLead=turn*.14*air;
  const ch=cos(heading),sh=sin(heading),ce=cos(elevation),se=sin(elevation);
  const cr=cos(twistLead),sr=sin(twistLead);
  // The upper body leans into a turn first. The rigid shoulder frame also
  // drives the neck and both arms; only the abdomen flexes at the waist.
  function body(x,y,z,w=ease(7,40,y)) {
    const r=x*cr+z*sr,v=z*cr-x*sr;
    const forward=(y-9)*ce-v*se;
    const u=mix(x,r*ch+forward*sh,w);
    const along=mix(y,9+forward*ch-r*sh,w);
    const back=mix(z,(y-9)*se+v*ce,w);
    const rear=back*co-along*si;
    return [u*ct+rear*st,along*co+back*si-drop,rear*ct-u*st+hipShift];
  }
  function form(frame,rows,color,gloss=.18,sides=12) {
    mesh.grid(sides,rows.length-1,(u,v)=>{
      const [t,width,depth=width,dz=0,dx=0]=rows[Math.round(v*(rows.length-1))];
      return frame(t,dx+width*cos(u*tau),dz+depth*sin(u*tau));
    },color,gloss);
  }
  function ring(frame,start,end,width,depth,color,gloss=.42) {
    form(frame,[[start,width*.94,depth*.94],[start+.008,width,depth],
      [end-.008,width,depth],[end,width*.94,depth*.94]],color,gloss,10);
  }
  // Elliptical rib cage with a broad chest, pinched waist and hip belt.
  const sections=[[-7,3,4,1],[-3,14,9.6,1.5],[3,16,10.5,1.3],[9,14.8,9,.5],
    [15,13,8.7,0],[21,13.2,9,-.5],[28,14.6,10,-.4],[34,16.7,10.6,0],
    [41,18.4,11.4,0],[47,19.8,11.7,0],[51,19,10.7,.1],[55,14.5,8.3,1],[58,6,6,2]];
  function shell(y,a,pad=0) {
    let i=1;
    while(i<sections.length-1 && y>sections[i][0])i++;
    const [s,w,d,z]=sections[i-1],[t,b,c,k]=sections[i],f=(y-s)/(t-s);
    return body((mix(w,b,f)+pad)*sin(a),y,mix(z,k,f)-(mix(d,c,f)+pad)*cos(a));
  }
  mesh.grid(24,sections.length-1,(u,v)=>shell(sections[Math.round(v*(sections.length-1))][0],tau*u),
    (u,v)=>v<.25?carbon:abs(sin(tau*u))>.93?deep:suit,.14);
  const wrap=(a,b,pad,color)=>mesh.grid(24,3,(u,v)=>shell(mix(a,b,v),u*tau,pad+.4*sin(PI*v)),color,.35);
  wrap(8.2,13.7,.5,rubber);
  wrap(10.3,11.4,1.05,steel);
  mesh.grid(6,4,(u,v)=>shell(8.5+5.4*v,(u-.5)*.65,1.75+.4*sin(PI*v)),gold,.62);
  mesh.tube(shell(11,-.195,2.3),shell(11,.195,2.3),.86,.86,rubber,.2);
  // Separate breast plates and a flexible overlapping abdominal guard.
  for(const h of [-1,1]) {
    mesh.grid(9,6,(u,v)=>shell(36+3*u+v*(15-1.7*u)+1.1*sin(u*PI),
      h*(.025+u*(1.31-.13*v)),.35+2.5*sin(PI*u)*sin(PI*v)),sea,.26);
    mesh.grid(8,1,(u,v)=>shell(40+6*u+v*1.7,h*(.05+u*.93),
      1.3+2.4*sin(PI*u*.8)),silver,.49);
    mesh.grid(5,3,(u,v)=>shell(43+3*u+10*v,h*(PI-.29-u*.94),1.35),silver,.44);
    mesh.grid(6,5,(u,v)=>shell(16+v*22+u*3,h*(1.16+u*.8+.15*v),.8),deep,.18);
    for(let j=0;j<3;j++) {
      mesh.grid(5,3,(u,v)=>shell(15+6.6*j+6.6*v+u*2.1,
        h*(.04+(.83+.07*j)*u),.4+1.1*sin(PI*v)*cos(1.4*u)),j===2?sea:suit,.25);
      mesh.grid(5,2,(u,v)=>shell(18+j*7+u*3+3.2*v,h*(PI-.25-u*.98),1.15),carbon,.26);
    }
  }
  mesh.grid(8,8,(u,v)=>shell(16+36*v,PI+(u-.5)*(.55+.23*v),1.8+sin(u*PI)),rubber,.32);
  for(let j=0;j<5;j++) {
    const y=21+5.9*j;
    mesh.tube(shell(y,PI,3),shell(y+4.4,PI,3),1.9,2.1,steel,.56);
    mesh.tube(shell(y+.65,PI,4.95),shell(y+3.5,PI,4.95),.61,.61,light,.28);
  }
  mesh.oval(shell(43,0,1.5),[2.2,2.2,1.2],gold,.56,10);
  mesh.oval(shell(43,0,2.65),[1.15,1.15,.45],light,.32,8);
  // The swimmer's neck extends to look forward. The chin tucks slightly
  // during a dive. Jaw, ears, visor and hair rotate around the same skull.
  const look=turn*.32*air+.12*impact;
  const lift=air*(.87-.3*dive+.11*rise)+lean*.62+.13*spring;
  const sl=sin(lift),cl=cos(lift),sw=sin(look),cw=cos(look);
  function head(x,y,z) {
    const side=x*cw-z*sw,fore=z*cw+x*sw;
    return body(side+air*turn*1.6,71+y*cl-fore*sl,
      air*(12+rise*2-dive*4)+y*sl+fore*cl,1);
  }
  const neck=axis(body(0,53,1),head(0,-6,2));
  form(neck,[[0,8.6],[.35,7.6],[.64,6.1],[1,5.7]],skin,.08);
  ring(neck,.05,.49,9.2,8.3,carbon);
  ring(neck,.41,.53,8.4,8.1,steel);
  form((y,x,z)=>head(x,y,z),[[-11.1,2.7,3,-4.8],[-9,5.4,6,-2.5],
    [-5,7.1,8,-1],[-1,8.1,9.5],[4,8.3,10,.4],[8,7.6,8.9,.9],
    [11.5,4.1,5.9,1],[12,.5,.7]],skin,.08,18);
  const nose=axis(head(0,1,-8.4),head(0,-4.3,-10.6));
  form(nose,[[0,.9],[.78,1.35],[.95,1.75,1.1],[1,.75,.52]],skin,.08,8);
  mesh.tube(head(-2.9,-6.7,-8.85),head(2.9,-6.7,-8.85),.28,.25,'#74382c',.06,6);
  for(const h of [-1,1]) {
    mesh.tube(head(h*8.3,.4,.5),head(h*7.8,-3.2,.5),1.8,1.35,skin,.09);
    mesh.tube(head(h*9.72,.2,.3),head(h*9,-2,.3),.62,.53,'#8f523c',.06,6);
    const lens=(u,v,pad=0)=>head(h*(.32+u*7.72),-1.8+v*(4.9-.88*u)+.85*u,
      -10.1+6.15*u*u-pad-.55*sin(PI*v));
    mesh.grid(8,4,lens,(u,v)=>v<.5?'#0c2933':'#276572',.85);
    for(let i=0;i<4;i++)mesh.tube(lens(i/4,1,.1),lens((i+1)/4,1,.1),.47,.47,carbon,.34,6);
    mesh.tube(lens(1,.7),head(8.5*h,2,2),.78,.65,carbon,.38,6);
  }
  // A short swept hairline wraps around the occiput, above the ears.
  function scalp(u,v,extra=0) {
    const a=u*tau,t=(1-v)*(.51*PI-.69*cos(a))+.018;
    return head((8.75+extra)*sin(t)*sin(a),.8+(12.4+extra)*cos(t),
      1.1-(11.15+extra)*sin(t)*cos(a));
  }
  mesh.grid(24,10,(u,v)=>scalp(u,v),hair,.12);
  for(let i=0;i<17;i++) {
    const u=i/17;
    mesh.grid(3,5,(s,t)=>{
      return scalp(u+.064*s+.038*t,.04+.8*t,.08+1.1*sin(PI*s)*sin(t*PI));
    },i%3===0?'#4a2b20':'#39221b',.16);
  }

  // Reach along the course from the pelvis, keeping the same arm extended
  // through left/right reversals. The arm banks with the chest to leave
  // clearance for the head. Solve the elbow on the circle at
  // the intersection of the upper-arm and forearm reach spheres.
  function reachForward(shoulder) {
    const azimuth=(.205+.034*diving)*turn, elevation=.15+.063*rise-.325*diving-.046*dive;
    const x=sin(azimuth)*cos(elevation), z=sin(elevation);
    const dir=[x,cos(azimuth)*cos(elevation),z];
    const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
    const along=dot(shoulder,dir);
    const upper=30,lower=26,span=51;
    const distance=along+Math.sqrt(span*span-dot(shoulder,shoulder)+along*along);
    const wrist=dir.map(n=>n*distance);
    const hand=dir.map(n=>n*(distance+9));
    const axis=wrist.map((n,i)=>(n-shoulder[i])/span);
    const bend=[1,0,-.58*diving];
    const parallel=dot(bend,axis);
    const normal=bend.map((n,i)=>n-axis[i]*parallel);
    const run=(upper*upper+span*span-lower*lower)/(2*span);
    const radius=Math.sqrt(upper*upper-run*run)/hypot(...normal);
    const elbow=shoulder.map((n,i)=>n+run*axis[i]+radius*normal[i]);
    return [elbow,wrist,hand];
  }
  for(const h of [-1,1]) {
    const leading=h===1;
    const p=(x,y,z)=>[x*h,y,z];
    const pose=(a,b)=>blend(a,b,g);
    const flex=(wave*.92+flutter)*air;
    const shoulder=pose(leading?p(18.6,54,6):p(20,48,0),p(21,50,0));
    // With the arm straight, the elbow and fist stay on the shoulder
    // axis. A small bend leads the fist as the arm comes down to land.
    const swing=PI*armFold+(.135*dive-.06*rise)*(1-armFold)*air;
    const reach=(joint,length,rest,angle)=>[
      mix(joint[0],rest[0],armFold),
      joint[1]+mix(length,joint[1]-rest[1],armFold)*cos(angle),
      mix(joint[2],rest[2],armFold)-length*sin(angle)];
    const armBend=.55*sin(PI*armFold);
    const elbow=leading?reach(shoulder,30,[24+8*impact,21+6*charge,1-10*impact+16*charge],swing+armBend):
      pose(p(41-8*dive,27-6*dive,8+flex),p(24+16*brace+8*charge,21+10*brace,1+9*brace+14*charge));
    const wrist=leading?reach(elbow,26,[23+9*impact,-4+14*charge,-5-19*impact+6*charge],swing-armBend):
      pose(p(34-7*dive,9-11*dive,-10+4*dive+flex),p(23+33*brace+3*charge,-4+20*brace,-5+19*brace));
    const hand=leading?reach(wrist,9,[22+10*impact,-15+17*charge,-6-24*impact],swing-armBend):
      pose(p(30-6*dive,2-11*dive,-15+4*dive+flex),p(22+41*brace,-15+25*brace,-6+21*brace));
    const a=body(...shoulder,1);
    const joints=[elbow,wrist,hand].map(q=>body(...q,1));
    const extension=leading?air*(1-armFold):0;
    const [b,c,d]=extension?reachForward(a).map((q,i)=>blend(joints[i],q,extension)):joints;
    const arm=axis(a,b),forearm=axis(b,c),glove=axis(c,d);
    mesh.tube(body(h*12,49,0),a,7.6,8,sea,.15,12);
    form(arm,[[-.22,2],[-.12,7],[0,8.5],[.18,8.2],[.32,6.8],[.52,7,7.7],
      [.75,6.1,6.8],[.95,5.3],[1,4.7]],suit,.17);
    form(arm,[[-.24,.2],[-.16,6.8],[-.05,9.1],[.1,9.6],[.245,8.2],[.28,7.1]],sea,.4);
    ring(arm,.24,.36,8.12,8.05,silver);
    mesh.oval(b,[5.7,5.7,5.7],carbon,.3,10);
    form(forearm,[[0,4.8],[.18,5.9],[.34,6.2,6.4],[.64,5.3],[.93,3.9],[1.03,3.6]],sea);
    form(forearm,[[.46,5.7],[.49,6.5],[.7,5.9],[.91,4.6],[.94,4.25]],carbon,.42);
    ring(forearm,.8,.9,5.38,5.38,gold,.57);
    form(glove,[[-.14,3.7],[.25,4,3.45],[.74,4.9,3.55],[1,4.7,3.8],
      [1.2,3.8,3.1],[1.24,.76,1]],carbon,.18,10);
    for(let j=0;j<4;j++) {
      const x=(j-1.5)*2.46,t=1.11-.032*(j-1.5)**2;
      mesh.tube(glove(t,x,2.3),glove(t+.04,x,-2.25),1.37,1.2,steel,.33,7);
      mesh.tube(glove(t,x,-2.25),glove(t-.42,x,-2.65),1.21,1.09,rubber,.15,7);
    }
    mesh.tube(glove(.34,-h*3.4,-.8),glove(.7,-h*4.6,-2.1),1.92,1.75,carbon,.2,8);
    mesh.tube(glove(.7,-h*4.6,-2.1),glove(.8,-h*1.5,-3.55),1.8,1.53,carbon,.2,8);
    // Solve the knee on the circle between planted ankle and hip. The two
    // feet make contact separately and the rear leg pushes off last.
    const step=leading?ease(.67,.93,landing):ease(.44,.70,landing);
    const spread=brake*(1-step),liftFoot=brake*7*sin(PI*step)+spring*(leading?13:8);
    const legs=departing?1-ease(leading ? .34 : .42,leading ? .74 : .88,launch):g;
    const plant=p(12+7*spread,-82+liftFoot,-h*8*spread);
    const hip=p(8,-drop,hipShift);
    const delta=plant.map((v,i)=>v-hip[i]);
    const square=delta.reduce((sum,v)=>sum+v*v,0);
    const outward=h*(.65*brace+.6*charge);
    const dot=(outward*delta[0]-delta[2])/square;
    const bend=[outward,0,-1].map((v,i)=>v-dot*delta[i]);
    const radius=Math.sqrt(Math.max(4,41*41-square/4))/hypot(...bend);
    const bent=blend(plant,hip,.5).map((v,i)=>v+radius*bend[i]);
    const knee=blend(p(13+1.5*dive,-40+h*2-drop,-3+h*3),bent,legs);
    const ankle=blend(p(16+2*dive,-79+h*3-drop,10+h*6+flex-4*dive),plant,legs);
    const heel=blend(p(16+2*dive,-82.3+h*3-drop,13.5+h*6+flex-4*dive),
      p(12+7*spread,-85.3+liftFoot,3.5-h*8*spread),legs);
    const toe=blend(p(18+2*dive,-93+h*3-drop+6*dive,5+h*6+flex-12*dive),
      p(16+7*spread,-87+liftFoot,-15-h*8*spread),legs);
    const thigh=axis(hip,knee),shin=axis(knee,ankle),boot=axis(heel,toe);
    form(thigh,[[-.14,3],[-.07,7.3],[.07,8.4,9.5],[.28,8.8,9.7],
      [.5,8,9.4],[.7,7.3,8.3],[.93,6.2],[1,5.8]],carbon);
    form(thigh,[[.19,8.9,9.9],[.24,9.15,10.15],[.47,8.65,9.9],
      [.56,8.25,9.4],[.59,7.76,9]],suit,.18);
    ring(thigh,.63,.706,8,9,rubber);
    mesh.oval(knee,[6.4,6.3,6.45],rubber,.11,10);
    mesh.oval(shin(.025,0,3.3),[5.7,4.6,4.5],steel,.38,10);
    form(shin,[[0,5.25],[.13,6.3,6.7],[.32,6.2,7.3,-.82],
      [.48,5.67,6.42,-.8],[.68,4.38,5.14],[.92,3.8,4.2],[1,4.1]],sea);
    ring(shin,.56,.64,5.63,6.35,silver);
    form(shin,[[.64,5.35,6],[.7,5.5,6.2],[.89,4.75,5.3],[1,5,5.3],[1.06,4.2]],carbon,.24);
    mesh.oval(ankle,[5.18,5.65,5.29],carbon,.26,10);
    // The boot rotates with the ankle. Mold the outsole and tread into
    // the local heel-to-toe frame so they foreshorten with the foot.
    form(boot,[[-.24,.25],[-.18,3.76,3.8],[0,5.13,5.35],[.25,4.98,5.7,.75],
      [.51,4.83,5.1,.53],[.76,5.68,4.54],[.96,5.15,4.1],[1.14,4,3.3],[1.21,.24]],carbon,.22);
    form(boot,[[-.21,.28,.2,-3.46],[-.14,4.31,1.68,-3.65],[.04,5.17,1.89,-3.8],
      [.36,4.83,1.36,-3.92],[.74,5.72,1.77,-3.98],[1.03,5.42,1.57,-3.69],
      [1.18,3.44,1.27,-2.97],[1.21,.28,.22,-2.9]],rubber,.1);
    for(let j=0;j<5;j++) {
      const t=.022+.227*j;
      const w=j===2?2.71:3.23;
      mesh.tube(boot(t,-w,-4.92),boot(t,w,-4.92),.97,.97,j===0?jade:steel,.2,6);
    }
  }

  // Pleats share the shoulder frame at their roots. The free hem lags a
  // turn and draws in on a dive. Ripples travel from collar to hem.
  const rows=Array.from({length:21},(_,i)=>{
    const t=i/20;
    const breeze=departing?ease(.29+.25*t,.69+.27*t,launch):
      air+brake*(.16+.62*t)*(1-ease(.04+.19*t,.47+.34*t,landing));
    const lag=landing-.17*t;
    const float=arriving?sin(10*Math.max(0,lag))*(1-ease(.13,.76,lag)):0;
    const trail=ease(.19+.15*t,.38+.19*t,launch)*(1-ease(.44+.19*t,.78+.2*t,launch));
    const drift=breeze*(wave*5-26*bank*air+gust*6*sin(phase*1.37-t*4))+(1-breeze)*3-7*float;
    return {breeze,float,trail,drift};
  });
  function cloth(u,v) {
    const t=v,q=2*u-1;
    const {breeze,float,trail,drift}=rows[Math.round(t*20)];
    const ripple=sin(phase*.63-t*7+q*1.6);
    const width=13+t*(9+breeze*(16-6*dive+2.6*ripple)+4*float-4*trail);
    const pleat=cos(q*PI*3+.19*sin(6*t-phase*.65));
    const x=q*width+drift*t*t;
    const y=48-t*(87+8*q*q+9*dive*air)+3*t*ripple*breeze+t*t*(19*float+8*charge-5*trail);
    const z=15-5*q*q+8*sin(PI*t)+t*(4+breeze*(19-7*dive+gust*7+6*ripple)+
      11*float-5*trail)+(.7+t*3.45)*pleat;
    return body(x,y,z,1-ease(.035,.65,t));
  }
  mesh.grid(30,20,cloth,(u,v)=>v===1||u===0||u===1?'#ffcd5e':
    v<.09?'#b04413':abs(u-.5)>.44?'#d45711':'#f28020',.17);
  for(const h of [-1,1]) {
    const anchor=cloth(h<0?0:1,0);
    mesh.oval(anchor,[3.1,3.05,2.1],gold,.66,10);
    mesh.oval(body(h*13,48,11.95),[1.63,1.63,.83],deep,.28,8);
  }
  const room=ease(.13,.4,launch)*(1-ease(.57,.96,launch));
  const zoom=.64-.078*rise*air-.09*room-.08*brace;
  return {pitch,yaw,roll,zoom,centerX:100,centerY:75,shadowY:134,shadowWidth:32};
}
