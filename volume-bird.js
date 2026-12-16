// A bald eagle in body coordinates: right, bill, dorsal. The shoulders stay
// anchored while the humerus, forearm, wrist and flight feathers articulate.
const {sin,cos,abs,PI,sqrt}=Math;
const tau=2*PI;
const mix=(a,b,t)=>a+(b-a)*t;
const ease=(a,b,t)=>{const x=Math.min(1,Math.max(0,(t-a)/(b-a)));return x*x*(3-2*x);};
const pulse=(t,a,b,c)=>ease(a,b,t)*(1-ease(b,c,t));
const between=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t),mix(a[2],b[2],t)];
const scale=(color,t)=>Math.min(255,(color>>16)*t)<<16 |
  Math.min(255,(color>>8&255)*t)<<8 | Math.min(255,(color&255)*t);
const flight=[0x382d29,0x302723,0x40332b,0x342b29,0x3a302b,0x392d26,0x2e2526];
const mantle=[0x6e4b31,0x805b3f,0x5a3c2c,0x78543a,0x694834,0x644530,0x855e40];
const ivory=[0xece7dd,0xf1ecdf,0xe9e7df,0xf7f3e7,0xe0ded6];
const fingers=[[46,-23],[52,-23],[59,-22],[65,-20],[72,-17],
  [79,-12],[85,-6],[89,1],[88,8],[84,14],[77,18]];
const brown=0x513527;

export function drawBird(mesh,{phase,wingPhase=phase,bank,turn,grounded,lift,shadow,gust=0,
  approach=0,landing=-1,launch=-1,flightAngle=0,pitchLag=0,diveBlend}){
  const landingNow=landing>=0, takingOff=launch>=0;
  const fold=takingOff?1-ease(.035,.43,launch):landingNow?ease(.31,.95,landing):grounded;
  const brake=landingNow?1-ease(.065,.6,landing):approach;
  const planted=landingNow?1:takingOff?1-ease(.285,.58,launch):ease(.16,.995,brake);
  const crouch=pulse(landing,0,.14,.48)+pulse(launch,0,.18,.35);
  const push=pulse(launch,.22,.35,.57);
  const g=takingOff?1-ease(.24,.56,launch):landingNow?ease(.1,.76,landing):grounded;
  const deployed=takingOff?1-ease(.34,.74,launch):landingNow?1:Math.max(g,ease(.05,.87,brake));
  const air=(1-g)*(1-brake);
  const dive=Math.max(0,-flightAngle)*air, rise=Math.max(0,flightAngle)*air;
  const stoop=ease(.04,1.25,dive);
  const roll=bank*air;
  const diving=diveBlend??ease(0,.12,-sin(flightAngle)/sin(1.26));
  const pitch=.625+.61*rise-.69*dive+(.34*pitchLag-.62*diving)*air;
  // The model straightens over its feet as the wings flare. The head pivots
  // back toward the horizon rather than looking at the sky while perching.
  const stand=.81*g+.43*brake*(1-g)-.195*crouch+.09*push;
  const cs=cos(stand),ss=sin(stand);
  const moving=1-fold;
  const fleck=i=>sin(48.31*i+2.04);
  const cycle=takingOff?ease(.465,.59,launch):1;
  const beat=lift*(1-brake)*(1-stoop)*cycle;
  const wristLag=sin(wingPhase-.59)*beat;
  const flap=sin(wingPhase)*beat+.64*brake-.45*pulse(landing,0,.225,.44)+
    .98*pulse(launch,.07,.32,.46)-.90*pulse(launch,.32,.465,.61)*(1-cycle);
  const recovery=Math.max(0,cos(wingPhase))*beat;
  const sweep=.40*stoop+.14*recovery-.09*brake;
  const plume=(center,r,color,n=14)=>mesh.oval(center,r,color,.065,n);

  // Cambered vanes with separate leading and trailing webs. The dark vane
  // edges, lighter shafts and different tip lengths stay attached in a roll.
  function vane(base,end,direction,width,paint,bend,sign=1,long=false,pointed=false){
    const dx=end[0]-base[0],dy=end[1]-base[1],dz=end[2]-base[2];
    const count=long?8:4;
    const start=mesh.vertexCount;
    mesh.grid(4,count,(u,t)=>{
      const w=(2*u-1),bow=t*(1-t)*4;
      const profile=(.60+.4*ease(0,.38,t))*(pointed?1-.84*ease(.38,1,t):1-.37*ease(.68,1,t));
      const side=width*(w*profile*(w>0?1:.89)+bend*bow);
      const arc=sign*width*((.18-.17*w*w)*profile+.07*bow)+(long&&pointed?.56:0)*bow;
      const f=t-(pointed?.017:.055)*t*t*t*w*w;
      return [base[0]+dx*f+direction[0]*side,base[1]+dy*f+direction[1]*side,
        base[2]+dz*f+direction[2]*side+arc];
    },(u,t)=>{
      const edge=u===0?.69:u===1?.79:u===.5?1.08:u<.5?.97:1.02;
      const tint=(.8+.21*t)*edge*(t===1?1.065:1);
      return scale(paint,paint>0xd00000?.68+.32*tint:tint);
    },.072,true);
    if (long) {
      // One thin ridge from the quill almost to the tip.
      const v=mesh.vertices;
      const shade=scale(paint,1.40);
      for(let j=1;j<count;j++){
        const k=(start+j*5+2)*10;
        const index=mesh.vertex([v[k],v[k+1],v[k+2]+.053*sign],[v[k+3],v[k+4],v[k+5]],shade,.10);
        const w=.115*(1-j/count);
        mesh.vertex([v[k]+w*direction[0],v[k+1]+w*direction[1],v[k+2]+w*direction[2]+.05*sign],
          [v[k+3],v[k+4],v[k+5]],shade,.1);
        if(j>1){mesh.face(index-2,index-1,index);mesh.face(index,index-1,index+1);}
      }
    }
  }

  // The proximal wing rises before the hand. The primaries bend in the
  // slipstream and close into a swept bundle as the bird picks up speed.
  function wing(side){
    const buffet=gust*moving*(sin(phase*1.14+side)*.038+sin(phase*2.12-side)*.021);
    const arch=.20*pulse(dive,.12,.53,1.06);
    const upper=.105+.62*flap+.18*recovery-.105*stoop+.018*side*turn+arch;
    const fore=.015+.76*flap+.17*recovery+.07*brake+.32*arch;
    const hand=-.22-.96*arch+.91*wristLag+.83*(flap-sin(wingPhase)*beat)-.15*recovery+.10*stoop+buffet;
    const c1=cos(upper),s1=sin(upper),c2=cos(fore),s2=sin(fore);
    const c3=cos(hand),s3=sin(hand);
    const pull=1-.46*sweep;
    function wingPoint(x,y,z) {
      const a=Math.min(19,x-5), b=Math.min(22,Math.max(0,x-24)), c=Math.max(0,x-46);
      const reach=5+a*c1+b*c2+c*c3*pull;
      const height=1.9+a*s1+b*s2+c*s3+c*c*(.0048+.001*stoop+.24*arch/43)+.085*y;
      const shift=-(.35*(a+b)+c)*sweep+c*.15*flap;
      // Primaries fold against the flank, with the wrist ahead of the elbow.
      const inner=ease(6,44,x),tip=ease(40,92,x);
      const tuck=7.1+2.95*inner-3.1*tip+.047*y+.25*z;
      const aft=9-x*.38+inner*3+.13*y;
      const down=2.4+.34*y-5*tip+.28*z;
      return [side*mix(tuck,reach,moving),mix(aft,y*(1-.15*stoop)+shift,moving),
        mix(down,height+z,moving)];
    }
    function wingFeather(x,y,u,v,z,h,width,paint,bend,long=false,pointed=false,under=false) {
      const p=wingPoint(x,y,z),q=wingPoint(u,v,h);
      const t=(x+u)*.5;
      const ang=t<24?upper:t<46?fore:hand;
      const along=Math.atan2(u-x,y-v);
      const dx=cos(along),dy=sin(along);
      const dir=[side*mix(.10*dx,cos(ang)*dx,moving),mix(.16*dy-.38*dx,dy,moving),
        mix(.33*dy+.13*dx,sin(ang)*dx,moving)];
      vane(p,q,dir,width,paint,bend,under?-1:1,long,pointed);
    }
    // Continuous tapered airfoil between the shoulders and the wrist.
    const leading=x=>10+4.7*ease(26,42,x)-1.6*sin((x-6)*.10)-4*ease(45,61,x);
    mesh.grid(17,14,(u,v)=>{
      const x=4+54*u, a=tau*v;
      const chord=(8.85-3.55*ease(.75,1,u))*(1-.15*stoop);
      return wingPoint(x,leading(x)-chord*(1-cos(a)),(3.38-2.43*u)*sin(a)+.48);
    },(u,v)=>scale(v<.5?0x583925:0x4a3629,1.1-.22*u),.08);
    const flutter=i=>gust*moving*(.61*sin(phase*2.7+1.6*i+side)+.4*sin(phase*4.5-2*i));
    for(let i=0;i<15;i++){
      const x=5+i*2.89;
      wingFeather(x,3,x+1.4+i*.19,-16.9-5.7*sin(i*.149)+.51*fleck(i),.4,
        -.85+.37*flutter(i),2.50,flight[i%7],.16,true);
    }
    for(let i=0;i<fingers.length;i++){
      const [x,y]=fingers[i], flex=flutter(i+17)+.67*sin(i*.8);
      wingFeather(37+i*1.58,-8.5+i*1.95,x,y+.49*flex,.6,
        -1.25+flex+.50*i,4.55-.057*i,flight[(i+1)%7],.39-.073*i,true,i>=5);
    }
    // Different overlapping rows above and below the arm. The underwing
    // lining is darker at the shoulder and lighter near the trailing edge.
    for(const sign of [-1,1]) for(let row=0;row<(sign===1?3:2);row++){
      const n=row===2?24:18;
      for(let i=0;i<n;i++){
        const jitter=fleck(i+row*1.72+.026*side);
        const x=5+i*(48/(n-1))+.42*row+.28*jitter, fan=(i/(n-1))**3;
        const length=row===0?15:row===1?11:8;
        const y=leading(x)-(row===0?10:row===1?5:1.5);
        const h=4.14-.038*x;
        const tone=scale(mantle[(i*2+row)%7],.91+.068*jitter);
        wingFeather(x,y,x+2+7*fan+.53*jitter,y-length+2.1*fan+1.34*fleck(i+row*.7)+.28*side,.7+sign*h*(row===0?.84:.94),
          .8+sign*(h*(row===0?.31:row===1?.71:.96)),(row===2?2.04:2.55)+.13*jitter,
          scale(tone,(sign<0?.83:1)*(.81+row*.14)),.17,false,false,sign<0);
      }
    }
  }
  wing(-1);wing(1);
  // Tail vanes fan from the rump. The fan tilts up in a dive so that the
  // thighs and the feet tucked against the abdomen show beneath the tail.
  const spread=2.25+.3*abs(turn)+.12*rise-.84*stoop+1.13*brake-.96*g;
  for(let j=0;j<12;j++){
    const x=j-5.5;
    const curl=gust*moving*.52*sin(phase*2.5+x*.43);
    vane([x*.63,-10,-.64],[x*spread+2.9*turn*air,-36+x*x*.17+3*g,
      -.34+g*5.3+rise*.8+5.6*dive-3.2*brake+curl-.095*x*x-.45*x*turn],
      [1,0,-.052*x],2.62,ivory[j%5],-.012*x,1,true);
  }
  // Breast and mantle. Small individual scapulars cover both shoulders.
  plume([0,0,0],[9.27,17.75,8.65],brown,26);
  for(let row=0;row<4;row++){
    const n=24-row*2;
    for(let i=0;i<n;i++){
      const a=(i+row*.44)*tau/n;
      const y=12.6-row*6.25+fleck(i)*.58;
      const r=t=>sqrt(Math.max(.044,1-(t/18.9)**2));
      const p=t=>[9.6*r(t)*sin(a),t,9.1*r(t)*cos(a)];
      const tip=y-10+fleck(i+row)*.73;
      const paint=scale(mantle[(i+row)%7],.80+.12*cos(a)-row*.045);
      vane(p(y),p(tip),[cos(a),0,-sin(a)],1.95,paint,.085*fleck(i),cos(a)*.8);
    }
  }

  // The leg folds at the hock. During the landing flare the toes spread
  // ahead of the body; both soles stay planted through the squat and push.
  const footHeight=-21.5+4.3*crouch-2.1*push;
  for(const s of [-1,1]){
    const leg=(x,y,z)=>[s*x,cs*y+ss*z,cs*z-ss*y];
    const root=[s*4.05,-3,-3];
    const hock=between([s*4.35,-11.15,-6.95],leg(5,-4.4-1.8*crouch,footHeight+8),deployed);
    const ankle=between([s*4.55,-16.1,-6.48],leg(5.25,1.75+6.9*brake+1.22*s-4.85*push,footHeight),deployed);
    const center=between(root,hock,.54);
    mesh.tube(root,hock,4.45,2.38,0x523625,.08,13);
    plume(center,[4.2,5.4,4.58],0x593921,14);
    for(let i=0;i<12;i++){
      const a=i*tau/12,u=cos(a),v=sin(a);
      vane([center[0]+4.02*u,center[1]-.2,center[2]+4.4*v],
        [hock[0]+2*u,hock[1]-1.8,hock[2]+2.6*v-1.9*deployed],[v,-.18,-u],
        1.64,scale(mantle[i%7],.89),.12,v);
    }
    const gold=0xe89c23;
    mesh.tube(hock,ankle,1.04,.91,gold,.19,10);
    for(let j=1;j<7;j++){
      const t=j/8;
      mesh.tube(between(hock,ankle,t),between(hock,ankle,t+.032),1.06-.1*t,1.09-.1*t,0xb87719,.12,8);
    }
    plume(ankle,[1.18,1.32,1.08],gold,10);
    for(const toe of [-1,0,1,2]){
      const rear=toe===2,reach=rear?-3.2:toe?3.75:5.42;
      const x=rear?-.43:toe*1.95;
      const toePoint=(t,z,curl)=>{
        const boot=leg(x*t,reach*t,z);
        return [ankle[0]+s*x*t,ankle[1]+mix(-2.35*t+curl,boot[1],deployed),
          ankle[2]+mix(-.44*t+z*.34,boot[2],deployed)];
      };
      const joint=toePoint(.47,.43,0), tip=toePoint(1,-.14,.1);
      mesh.tube(ankle,joint,.64,.59,gold,.16,7);
      mesh.tube(joint,tip,.59,.38,0xf1b436,.19,7);
      const hook=toePoint(1.26,-.51,.59);
      mesh.tube(tip,hook,.45,.30,0x352522,.24,7);
      mesh.tube(hook,toePoint(1.3,-1.39,1.57),.31,.035,0x211b18,.24,6);
    }
  }

  // Neck, skull and bill form separate, overlapping volumes. Counter-roll
  // keeps the gaze stable through banks; the hook is part of the upper bill.
  const glance=.24*turn*air-.13*g+.048*g*sin(phase*.39)
    +.31*pulse(landing,.54,.81,1)-.13*pulse(launch,.03,.21,.47);
  const neck=stand*.42+rise*.23-dive*.24-.10*brake;
  const reach=10.5+stoop*1.8-3.1*g;
  const nx=reach*sin(glance),ny=9.4+reach*cos(neck)*cos(glance),nz=4.62+reach*sin(neck)+1.45*g;
  const bend=-stand+.026-.29*rise+.16*dive-.14*brake;
  const cb=cos(bend),sb=sin(bend),ca=cos(glance),sa=sin(glance);
  const cr=cos(roll*.82),sr=sin(roll*.82);
  function head(x,y,z){
    const f=y*cb-z*sb, r=x*ca+f*sa,h=y*sb+z*cb;
    return [nx+r*cr-h*sr,ny+f*ca-x*sa,nz+h*cr+r*sr];
  }
  plume([nx*.46,9.1+reach*.44,1.35+.49*nz],[6.05,7.3,5.89],0xdcd9d2,18);
  mesh.grid(22,14,(u,v)=>{
    const a=u*tau,b=(v-.5)*PI;
    return head(5.94*cos(b)*sin(a),7.05*cos(b)*cos(a),6.3*sin(b));
  },(u,v)=>scale(0xf4f3e9,.83+.17*v),.1);
  for(let row=0;row<2;row++)for(let i=0;i<26;i++){
    const a=(i+row*.51+.14*fleck(i))*tau/26,c=cos(a),s=sin(a);
    const end=[nx*.17+(6.2+.56*row)*s,10.86-2.34*row+.79*fleck(i)+2.02*s*s,
      2.28+.24*nz+(6+.33*row)*c];
    vane(head(s*5.57,-.76-1.27*row,c*5.88),end,[c,0,-s],
      1.59,ivory[(i+row)%5],.22*fleck(i),c*.3,false,true);
  }
  for(const side of [-1,1]){
    plume(head(5*side,2.38,.58),[.86,1.44,1.16],0x452c18,12);
    plume(head(5.47*side,2.74,.63),[.71,1.07,.87],0xf6cc59,12);
    plume(head(5.79*side,2.96,.66),[.45,.61,.59],0x160e08,10);
    plume(head(6.05*side,3.13,.86),[.16,.16,.16],0xffffff,8);
    mesh.tube(head(5.32*side,.93,2.01),head(4.56*side,5.33,1.08),.78,.51,0xf0ecdb,.15,10);
    mesh.tube(head(5.71*side,1.25,1.42),head(4.71*side,5.29,.67),.19,.1,0x653f1a,.09);
  }
  const bill=[[3.4,-.48,3.36,2.5],[6.7,-.6,2.98,2.6],[9.2,-.77,2.11,2.19],
    [11.3,-1.51,1.34,1.42],[12.08,-2.97,.82,.9],[11.81,-4.39,.21,.19]];
  mesh.grid(18,5,(u,v)=>{
    const [y,z,w,h]=bill[Math.round(v*5)];
    return head(w*cos(tau*u),y,z+h*sin(tau*u));
  },(u,v)=>scale(0xffbc20,1-.18*v+.11*sin(tau*u)),.25);
  for(const s of [-1,1]){
    mesh.tube(head(2.92*s,5.53,-1.61),head(1.61*s,10.24,-2.32),.21,.11,0x60360e,.02,7);
    plume(head(2.88*s,7.08,.28),[.33,.61,.32],0x6e4019,8);
  }
  // Plant both feet in the same ground plane before turning the body.
  // Doing this after yaw would lift the far leg and bury the near one.
  if(stand){
    const v=mesh.vertices;
    for(let k=0;k<mesh.vertexCount*10;k+=10)for(let i=k+1;i<=k+4;i+=3){
      const y=v[i],z=v[i+1];
      v[i]=y*cs-z*ss;
      v[i+1]=y*ss+z*cs;
    }
  }
  const zoom=.97+.92*fold*fold-.18*abs(roll);
  // Keep the ground fixed while the wings open and the body changes size.
  // Compression moves the hip, leaving the tips of the talons planted.
  const floor=44;
  const anchor=planted*(floor+zoom*(footHeight-1.39));
  // Only turn the bird to its resting profile once it is on the ground.
  const perch=takingOff?1-ease(.015,.30,launch):g;
  return {roll,yaw:turn*.45*air+1.16*perch,
    pitch:mix(pitch,.115,Math.max(g,brake)),zoom,centerX:100,centerY:75+anchor,
    shadowY:75+floor+9*(1-planted),shadowWidth:zoom*(19+24*moving)};
}
