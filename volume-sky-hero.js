// Body axes in centimetres: right, headward and dorsal.
export function drawSkyHero(canvas,{phase=0,bank=0,climb=0,grounded=0,shadow=0,turn=0,gust=0,
  approach=0,landing=-1,launch=-1}) {
  const ctx=canvas.getContext('2d');
  const {sin,cos,abs,PI}=Math;
  const mix=(a,b,t)=>a+(b-a)*t;
  const blend=(a,b,t)=>a.map((v,i)=>mix(v,b[i],t));
  const ease=(a,b,t)=>{
    const v=Math.max(0,Math.min(1,(t-a)/(b-a)));
    return v*v*(3-2*v);
  };
  // Brace before contact, absorb the impact, then recover in two steps.
  // At takeoff the fist leads and the trailing boot leaves the ground last.
  const departing=launch>=0, arriving=!departing && landing>=0;
  const brake=departing?0:arriving?1:ease(0,1,approach);
  const brace=brake*(1-ease(.33,.95,landing));
  const impact=arriving?ease(0,.16,landing)*(1-ease(.26,.78,landing)):0;
  const charge=ease(0,.19,launch)*(1-ease(.19,.31,launch));
  const spring=ease(.30,.48,launch)*(1-ease(.48,.85,launch));
  const g=departing?1-ease(.30,.82,launch):mix(grounded,1,brake), air=1-g;
  // The fist is already out at push-off and stays there until contact.
  const armFold=departing?1-ease(.04,.30,launch):arriving?ease(0,.37,landing):grounded;
  const grip=Math.max(air,1-armFold,impact,charge);
  const drop=3*brace+30*impact+26*charge-8*spring;
  const lean=.09*brace+.44*impact+.4*charge;
  const twist=.19*impact-.14*charge;
  const hipShift=9*impact+8*charge;
  const co=cos(lean),si=sin(lean),ct=cos(twist),st=sin(twist);
  const wave=sin(phase*.47), flutter=gust*sin(phase*1.8);
  // The chase camera pitches with a dive. Keep looking down the back so
  // the leading fist stays beyond the head and the boots stay nearest.
  const pitch=mix(.94+climb*(climb<0 ? .15 : .27)+.012*wave,1.37,g);
  const roll=bank*.32*air, yaw=turn*.055*air, tilt=bank*.33*air;
  // Turn at the waist. The chest, neck and entire leading arm share one
  // forward axis. The hips and trailing boots follow the slower bank.
  const heading=turn*.30*air, elevation=climb*.115*air, twistLead=turn*.18*air;
  const ch=cos(heading),sh=sin(heading),ce=cos(elevation),se=sin(elevation);
  const cr=cos(twistLead),sr=sin(twistLead);
  // The chest hinges forward around the hips. Convert planted leg points
  // to the same local frame so this hinge never rotates a foot off its mark.
  function lower([x,y,z]) {
    y+=drop; z-=hipShift;
    const back=x*st+z*ct;
    return [x*ct-z*st,y*co-back*si,y*si+back*co];
  }
  function project([right,along,dorsal]) {
    const weight=ease(10,42,along);
    if (weight>0) {
      const u=right*cr+dorsal*sr, v=dorsal*cr-right*sr;
      const axis=(along-10)*ce-v*se;
      const top=(along-10)*se+v*ce;
      right=mix(right,u*ch+axis*sh,weight);
      along=mix(along,10+axis*ch-u*sh,weight);
      dorsal=mix(dorsal,top,weight);
    }
    const rear=dorsal*co-along*si;
    const x=right*ct+rear*st, y=along*co+dorsal*si-drop, z=rear*ct-right*st+hipShift;
    const across=x*cos(roll)+z*sin(roll), back=z*cos(roll)-x*sin(roll);
    const forward=y*cos(yaw)-across*sin(yaw), side=across*cos(yaw)+y*sin(yaw);
    const up=forward*sin(pitch)+back*cos(pitch);
    const depth=back*sin(pitch)-forward*cos(pitch), scale=510/(510-depth);
    return [(side*cos(tilt)+up*sin(tilt))*scale,(side*sin(tilt)-up*cos(tilt))*scale,depth,scale];
  }
  const ink='#102134', graphite=['#61778b','#27394d','#0e192c'];
  const sea=['#69e2d7','#128f96','#09515f'], ice=['#ffffff','#dcecf2','#859eb8'];
  const gold=['#fff4ac','#ffb631','#a14713'], light='#adfff2';
  const parts=[];
  let extentX=0,extentY=0;
  function extent(x,y,r=0) {
    extentX=Math.max(extentX,abs(x)+r);
    extentY=Math.max(extentY,abs(y)+r);
  }
  function shade(gradient,colors) {
    if (typeof colors==='string') return colors;
    gradient.addColorStop(0,colors[0]);
    gradient.addColorStop(.55,colors[1]);
    gradient.addColorStop(1,colors[2]);
    return gradient;
  }
  function paint(fill,line) {
    ctx.closePath();
    ctx.fillStyle=fill;
    ctx.fill();
    if (line) {
      ctx.lineWidth=line;
      ctx.strokeStyle=ink;
      ctx.stroke();
    }
  }
  // Each segment is a tapered solid. Its projected ends round off as its
  // axis points towards the observer. Overlapping joints hide the seams.
  function segment(a,b,r,s,colors,line=.9,bias=0) {
    const [x,y,z,k]=project(a),[u,v,w,l]=project(b);
    r*=k; s*=l;
    extent(x,y,r); extent(u,v,s);
    const d=Math.hypot(u-x,v-y), angle=Math.atan2(v-y,u-x);
    const rim=.34+.66*abs(w-z)/Math.max(.001,Math.hypot(d,w-z));
    const width=Math.max(r,s);
    parts.push([(z+w)*.5+bias,()=>{
      ctx.save();
      ctx.translate(x,y);
      ctx.rotate(angle);
      const dir=cos(angle)-sin(angle)>0?1:-1;
      const fill=shade(ctx.createLinearGradient(0,-dir*width,0,dir*width),colors);
      ctx.beginPath();
      ctx.moveTo(0,-r);
      ctx.lineTo(d,-s);
      ctx.ellipse(d,0,s*rim,s,0,-PI/2,PI/2);
      ctx.lineTo(0,r);
      ctx.ellipse(0,0,r*rim,r,0,PI/2,1.5*PI);
      paint(fill,line);
      ctx.restore();
    }]);
  }
  function orb(point,r,colors,line=.85,bias=0) {
    const [x,y,z,k]=project(point);
    r*=k;
    extent(x,y,r);
    parts.push([z+bias,()=>{
      ctx.beginPath();
      ctx.arc(x,y,r,0,PI*2);
      paint(shade(ctx.createRadialGradient(x-r*.36,y-r*.42,0,x,y,r),colors),line);
    }]);
  }
  function panel(vertices,colors,line=.55,bias=0) {
    const points=vertices.map(project);
    for (const [x,y] of points) extent(x,y);
    parts.push([points.reduce((s,p)=>s+p[2],0)/points.length+bias,()=>{
      const [x,y]=points[0],[u,v]=points[Math.floor(points.length/2)];
      ctx.beginPath();
      for(const [a,b] of points) ctx.lineTo(a,b);
      paint(shade(ctx.createLinearGradient(x,y,u,v),colors),line);
    }]);
  }

  segment([0,-3,0],[0,13,0],14,12,graphite);
  segment([0,12,0],[0,32,0],12,14,graphite);
  segment([0,26,0],[0,50,0],14,20,sea);
  segment([0,47,0],[0,57,0],19,10,sea,.45);
  segment([0,8,1],[0,13,1],14,13,ink,.5,2);
  // Recessed power spine, separate articulated shoulder plates and belt.
  panel([[-9,51,11],[9,51,11],[7,31,11],[0,21,10],[-7,31,11]],graphite,1.1,4);
  panel([[-3,46,12],[3,46,12],[2,33,12],[0,29,12],[-2,33,12]],sea,.65,5);
  segment([0,44,13],[0,34,13],.9,.8,light,0,6);
  const skin=['#ffdbac','#c38054','#75422e'], hair=['#704639','#38231f','#201517'];
  const look=turn*.28*air+.12*impact;
  const extension=air*(.67-.19*climb)+lean*.62+.15*spring;
  // Turn the neck into the flight path ahead of the bank.
  function head(x,y,z) {
    const side=x*cos(look)-z*sin(look), fore=z*cos(look)+x*sin(look);
    return [air*turn*1.6+side,74+y*cos(extension)-fore*sin(extension),
      air*(13+climb*3)-1+y*sin(extension)+fore*cos(extension)];
  }
  segment([0,54,3],head(0,-5,2),7.3,6.2,skin,.65,1);
  segment([0,54,3],[0,58,5],9.2,7.6,graphite,.65,2);
  segment(head(0,-8,-3),head(0,1,0),8.2,10.2,skin,.75);
  segment(head(-4,-10,-5),head(4,-10,-5),3.3,3.3,skin,.5,.3);
  orb(head(0,4,2),11.6,hair,.75,.4);
  segment(head(-5,0,5),head(5,0,5),5.9,5.9,hair,.3,1);
  panel([head(-2,-6,-8.3),head(2,-6,-8.3),head(0,-7,-8.9)],'#743f35',0,1);
  segment(head(0,0,-9),head(0,-4,-11),1.2,1.7,skin,.15,1);
  for(let i=-3;i<=3;i++) {
    const x=i*2.65, y=abs(i);
    panel([head(x-2,5,10-y),head(x-2.6,13-y,5),head(x+.6,16-y,2),
      head(x+3,12-y,5),head(x+1,-6+y,10-y)],i%2?'#432922':'#35211e',0,3);
    segment(head(x-1,11-y,8-y),head(x+.4,6-y,10-y),.75,.35,'#714638',0,4);
  }
  for(const h of [-1,1]) {
    const p=(x,y,z)=>[x*h,y,z];
    const pose=(a,b)=>blend(a,b,g);
    const flex=(wave*1.1+flutter)*air;
    const leading=h===1;
    const shoulder=pose(leading?p(19,55,8):p(21,48,0),p(21,50,0));
    // Draw the elbow in front of the chest only while grounded. In the air
    // each joint is a fixed distance along the same line from the shoulder.
    const swing=PI*armFold;
    const reach=(joint,length,rest,angle)=>{
      return [mix(joint[0],rest[0],armFold),
        joint[1]+mix(length,joint[1]-rest[1],armFold)*cos(angle),
        mix(joint[2],rest[2],armFold)-length*sin(angle)];
    };
    const armBend=.55*sin(swing);
    const elbow=leading?reach(shoulder,30,[24+8*impact,21+6*charge,1-10*impact+16*charge],swing+armBend):
      pose(p(42,27,9+flex),p(24+16*brace+8*charge,21+10*brace,1+9*brace+14*charge));
    const wrist=leading?reach(elbow,26,[23+9*impact,-4+14*charge,-5-19*impact+6*charge],swing-armBend):
      pose(p(34,9,-10+flex),p(23+33*brace+3*charge,-4+20*brace,-5+19*brace));
    const hand=leading?reach(wrist,9,[22+10*impact,-15+17*charge,-6-24*impact],swing-armBend):
      pose(p(30,3,-15+flex),p(22+41*brace,-15+25*brace,-6+21*brace));

    // The two shins pivot around fixed ankles while the pelvis sinks.
    // Solve each knee on the circle halfway between hip and ankle.
    const step=leading?ease(.67,.93,landing):ease(.44,.70,landing);
    const spread=brake*(1-step), lift=brake*7*sin(PI*step)+spring*(leading?13:8);
    const legs=departing?1-ease(leading ? .34 : .42,leading ? .74 : .88,launch):g;
    const plant=p(12+7*spread,-82+lift,-h*8*spread);
    const pelvis=p(8,-drop,hipShift);
    const delta=plant.map((v,i)=>v-pelvis[i]);
    const square=delta.reduce((sum,v)=>sum+v*v,0);
    const outward=h*(.65*brace+.6*charge);
    const dot=(outward*delta[0]-delta[2])/square;
    const bend=[outward,0,-1].map((v,i)=>v-dot*delta[i]);
    const radius=Math.sqrt(Math.max(4,41*41-square/4))/Math.hypot(...bend);
    const bent=blend(plant,pelvis,.5).map((v,i)=>v+radius*bend[i]);
    const hip=lower(pelvis);
    const knee=lower(blend(p(13,-40+h*2-drop,-3+h*3),bent,legs));
    const ankle=lower(blend(p(16,-79+h*3-drop,10+h*6+flex),plant,legs));
    const toe=lower(blend(p(18,-93+h*3-drop,5+h*6+flex),p(16+7*spread,-87+lift,-15-h*8*spread),legs));
    segment(hip,knee,9,6.4,graphite);
    segment(blend(hip,knee,.15),blend(hip,knee,.53),9,7.6,sea,.6,2);
    segment(blend(hip,knee,.58),blend(hip,knee,.66),7.5,7.3,ink,.3,1);
    orb(knee,6.4,graphite);
    segment(knee,ankle,6,4.2,graphite);
    segment(blend(knee,ankle,.15),blend(knee,ankle,.76),6.8,4.9,sea,.75,1);
    segment(blend(knee,ankle,.64),blend(knee,ankle,.72),5.4,5.1,ice,.35,3);
    segment(blend(knee,ankle,.83),ankle,5.6,5.4,ink,.5,1);
    segment(ankle,toe,5.7,4.7,graphite);
    const heel=lower(blend(p(16,-82.3+h*3-drop,13.5+h*6+flex),
      p(12+7*spread,-85.3+lift,3.5-h*8*spread),legs));
    segment(heel,blend(heel,toe,.63),4.9,4.4,ink,.4,2);
    segment(heel,blend(heel,toe,.27),3.6,3.4,sea,.4,3);

    segment(shoulder,elbow,7.8,5.4,graphite);
    orb(shoulder,8.8,sea,.9,2);
    segment(blend(shoulder,elbow,.25),blend(shoulder,elbow,.45),7.6,7,ice,.55,1);
    orb(elbow,5.8,graphite);
    segment(elbow,wrist,5.7,3.9,sea);
    segment(blend(elbow,wrist,.52),blend(elbow,wrist,.83),5.6,4.6,graphite,.7,2);
    segment(blend(elbow,wrist,.82),blend(elbow,wrist,.91),4.6,4.3,gold,.45,3);
    segment(wrist,hand,4.2,3.1+(leading?2.6:1.3)*grip,graphite);
    if (leading && grip>0) {
      // The glove closes over the fingers, with the thumb tucked inside.
      const knuckle=offset=>[hand[0]+offset,hand[1]+2*sin(swing),hand[2]+2*cos(swing)];
      segment(knuckle(-3.5*grip),knuckle(3.5*grip),2.7*grip,2.4*grip,graphite,.6*grip,4);
    }
    const thumb=blend(wrist,hand,.35);
    const tucked=leading?[-5*cos(swing),5*sin(swing)+1]:[4,0];
    segment(thumb,[thumb[0]+mix(tucked[0],-4*h,armFold),thumb[1]+tucked[1]*(1-armFold),thumb[2]-1],2,1.6,ink,.4,2);
    panel([p(6,55,9),p(20,51,6),p(16,43,9),p(11,39,11),p(7,44,12)],ice,.7,3);
    panel([p(16,40,8),p(9,36,11),p(7,21,9),p(13,29,7)],graphite,.55,4);
    segment(p(11,12,7),p(11,8,7),2.9,2.9,sea,.5,3);

    const face=(x,y,z)=>head(h*x,y,z);
    segment(face(10.3,.3,0),face(10.1,-3.3,0),2,1.45,skin,.5,2);
    segment(face(10.6,0,0),face(10.6,-2.1,0),.75,.45,'#944f39',0,3);
    segment(face(2,1.5,-9.4),face(6,2,-8),.9,.65,'#39211c',0,2);
    segment(face(3,0,-9.4),face(5,.25,-8.5),.6,.55,'#261c1b',0,2);
    segment(face(9.3,4,-3.7),face(9,-1.7,-3),2,1,hair,.15,1);
    orb(p(13,46,12),2.5,gold,.55,7);
  }
  // A pleated mantle, fastened at the shoulder blades. Wind waves travel
  // down the cloth and the weighted brass hem trails the pilot's turn.
  // Send a wave down the fabric. The hem floats past the crouch, settles
  // with a smaller second ripple and catches the air after the shoulders.
  const rows=Array.from({length:15},(_,i)=>{
    const t=i/14;
    const breeze=departing?ease(.29+.25*t,.69+.27*t,launch):
      air+brake*(.16+.62*t)*(1-ease(.04+.19*t,.47+.34*t,landing));
    const lag=landing-.17*t;
    const float=arriving?sin(10*Math.max(0,lag))*(1-ease(.13,.76,lag)):0;
    const trail=ease(.19+.15*t,.38+.19*t,launch)*(1-ease(.44+.19*t,.78+.2*t,launch));
    return {breeze,float,trail};
  });
  const fabric=(u,t)=>{
    const {breeze,float,trail}=rows[Math.round(t*14)];
    const ripple=sin(phase*.63-t*6+u*1.6);
    const drift=breeze*(wave*5-27*bank*air+gust*6*sin(phase*1.37-t*4))+(1-breeze)*3-7*float;
    const wide=13+t*(9+breeze*(14+3*ripple)+4*float-4*trail);
    return [u*wide+drift*t*t,
      47-t*(80+8*abs(u))+3*t*ripple*breeze+t*t*(19*float+8*charge-5*trail),
      12+6*sin(t*PI)+t*(4+breeze*(16+gust*7+6*ripple)+11*float-5*trail)+3*t*cos(u*PI*3)];
  };
  const folds=['#bd521c','#ed781b','#ffae32','#f58c1a','#c65611','#ff9e18','#ffc748','#e26a12','#f89e1c','#fdb02c','#d06213','#ad4311'];
  for (let row=0;row<14;row++) {
    const a=row/14,b=(row+1)/14;
    for (let col=0;col<12;col++) {
      const u=col/6-1,v=(col+1)/6-1;
      const corners=[fabric(u,a),fabric(v,a),fabric(v,b),fabric(u,b)];
      const color=row===13 || col===0 || col===11?'#ffca55':folds[col];
      const pts=corners.map(project);
      for (const [x,y] of pts) extent(x,y);
      parts.push([pts.reduce((s,p)=>s+p[2],0)/4+4,()=>{
        ctx.beginPath();
        for (const [x,y] of pts) ctx.lineTo(x,y);
        ctx.closePath();
        ctx.lineWidth=.65;
        ctx.fillStyle=ctx.strokeStyle=color;
        ctx.fill();
        ctx.stroke();
      }]);
    }
  }

  ctx.save();
  ctx.setTransform(1,0,0,1,0,0);
  ctx.clearRect(0,0,canvas.width,canvas.height);
  // Allow room for the fist as it swings up, before it crosses the top
  // of the standing silhouette. Keep the soles fixed until push-off.
  const room=ease(.30,.47,launch)*(1-ease(.54,.92,launch));
  const zoom=Math.min(1.18-.36*room,141/extentX,104/extentY);
  const scale=Math.min(canvas.width/300,canvas.height/225)*zoom;
  ctx.translate(canvas.width/2,canvas.height/2);
  ctx.scale(scale,scale);
  ctx.lineJoin='round';
  if(shadow>0) {
    ctx.beginPath();
    ctx.ellipse(0,Math.min(98/zoom,extentY-2),35-8*g,5,0,0,PI*2);
    ctx.fillStyle='rgba(9,22,32,'+(.36*shadow)+')';
    ctx.fill();
  }
  parts.sort((a,b)=>a[0]-b[0]);
  for(const [,draw] of parts) draw();
  ctx.restore();
}
