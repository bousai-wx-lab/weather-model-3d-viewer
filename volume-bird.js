// Right, forward, up. Flight surfaces use the same perspective as the torso.
const primaries = [[48,-24],[54,-23],[62,-22],[70,-20],[78,-16],
  [84,-9],[88,0],[88,9],[84,17],[75,22]];

export function drawBird(canvas, { phase, bank, climb, grounded, lift, shadow, turn, gust = 0,
  approach=0, landing=-1, launch=-1 }) {
  const ctx = canvas.getContext("2d");
  const { sin, cos, PI, hypot, abs } = Math;
  const smooth = (start,end,t) => {
    const u=Math.min(1,Math.max(0,(t-start)/(end-start)));
    return u*u*(3-2*u);
  };
  const pulse=(t,a,b,c)=>smooth(a,b,t)*(1-smooth(b,c,t));
  // Fan the tail, check forward motion with the primaries, then absorb the
  // impact through the legs. The wing tips close after the feet have settled.
  const brake=landing>=0 ? 1-smooth(.08,.64,landing) : approach;
  const brace=landing>=0 ? pulse(landing,0,.13,.46) : pulse(launch,0,.18,.33);
  const push=pulse(launch,.19,.34,.61);
  const open=launch>=0 ? smooth(.065,.42,launch) : landing>=0 ? 1-smooth(.25,.86,landing) : 1-grounded;
  const g=grounded, air=1-g, wind=open*gust;
  const feet=launch>=0 ? 1-smooth(.35,.67,launch) : landing>=0 ? 1 : Math.max(g,smooth(.12,.93,brake));
  const stroke=launch>=0 ? smooth(.4,.62,launch) : 1-brake;
  const beat=lift*stroke;
  const dive = Math.max(0,-climb)*air, rise = Math.max(0,climb)*air;
  const pitch = .53*rise - .68*dive + .35*g + .36*brake - .16*brace + .14*push;
  const stoop = (1-(1-dive)**3)*(1-brake);
  const roll = air*bank;
  const yaw = turn*air*(.47 - .08*dive) + g*1.33 + .54*brake*air;
  // Keep the eye behind the spine, even when looking down at the ground.
  // The camera follows part of the dive. The neck has its own pitch.
  const tilt = .59 + (.29-.24*rise)*air*(1-brake) + .61*dive - .39*g - .44*brake*air;
  const flap = beat*sin(phase)+brake*(.52-.49*brace)+.7*push-.55*pulse(launch,.34,.47,.63);
  // Reserve space for a full stroke without moving or scaling the body on each beat.
  const zoom = 1 + .83*(1-open)**2 - air*(.17*abs(bank)+.045);
  const center = 75+g*4+dive*4+5*brace-6*push+brake*6;
  const cp = cos(pitch), sp = sin(pitch), cr = cos(roll), sr = sin(roll);
  const cy = cos(yaw), sy = sin(yaw), ct = cos(tilt), st = sin(tilt);

  // Bank about the spine first. The head and tail keep pointing along the
  // flight path even when the bird pulls up in the middle of a turn.
  function project(x, y, z) {
    const r = x*cr + z*sr, normal = z*cr - x*sr;
    const up = y*sp + normal*cp, f = y*cp - normal*sp;
    const depth = f*cy - r*sy;
    const scale = zoom * 420 / (420 + depth*ct - up*st);
    return [100 + scale*(r*cy + f*sy), center - scale*(depth*st + up*ct)];
  }

  ctx.save();
  ctx.setTransform(canvas.width / 200, 0, 0, canvas.height / 150, 0, 0);
  ctx.clearRect(0, 0, 200, 150);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  function gradient(a, b, ...colors) {
    const paint = ctx.createLinearGradient(...a, ...b);
    colors.forEach((color, i) => paint.addColorStop(i/(colors.length-1), color));
    return paint;
  }
  function line(color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width * zoom;
    ctx.stroke();
  }
  function finish(color, edge, width = 0.35) {
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    if (edge) line(edge, width);
  }
  function begin(point) {
    ctx.beginPath();
    ctx.moveTo(...point);
  }
  function curve(a, b, end) {
    ctx.bezierCurveTo(...a, ...b, ...end);
  }

  // An asymmetric vane follows a bowed shaft. Fingered primaries taper earlier.
  function feather([x,y], [u,v], width, bend, paint, finger = false) {
    const dx = u-x, dy = v-y, len = hypot(dx,dy) || 1;
    const nx = -dy * zoom / len, ny = dx * zoom / len;
    function at(t, w) {
      return [x + t*dx + w*nx, y + t*dy + w*ny];
    }
    const end = at(1,0), tip = finger ? 0.44 : 1.06;
    begin(at(0, -width*0.45));
    curve(at(0.34,bend-width), at(0.94,bend*.45-width*tip), end);
    curve(at(0.99,bend*.42+width*tip*.64), at(0.48,bend+width*1.25), at(0,width*.52));
    finish(paint, "#130e1599", 0.27);
    begin(at(0.08,0));
    curve(at(0.43,bend), at(0.75,bend*.62), at(0.97,0));
    curve(at(0.79,bend*.8+width*.45), at(0.32,bend+width*.9), at(0.08,width*.22));
    finish("#ffe5bd25");
    line("#f1d4aa26", 0.22);
    if (finger) {
      // Narrow shafts and uneven vanes on the separated primary feathers.
      begin(at(.12,0));
      curve(at(.35,bend),at(.78,bend*.5),at(.96,0));
      line("#d4baa246",.24);
      ctx.beginPath();
      for (let i=0;i<10;i++) {
        const f=.38+.048*i, arc=bend*2.15*f*(1-f);
        ctx.moveTo(...at(f,arc));
        ctx.lineTo(...at(f+.08,arc+width*(.56-.32*f)));
      }
      line("#16121a4a",.19);
    }
  }

  if (shadow > 0) {
    ctx.save();
    ctx.translate(100, 110+4*push-8*brake);
    ctx.scale(1+.48*open, 0.23);
    const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 36);
    shade.addColorStop(0, "rgba(15,25,34," + shadow * 0.76 + ")");
    shade.addColorStop(1, "rgba(15,25,34,0)");
    ctx.fillStyle = shade;
    ctx.fillRect(-36, -36, 72, 72);
    ctx.restore();
  }

  if (feet>0) for (const side of [-1, 1]) {
    ctx.save();
    ctx.globalAlpha=Math.min(1,feet*3);
    const leg = (x,y,z) => {
      const extension=Math.max(0,-z/16.5);
      const forward=y+.62*side+brake*(6*extension+3)-push*4*extension;
      const vertical=z+(4.6*brace-2.2*push-4*brake)*extension;
      return project(side*(4.9+x),feet*(forward*cp+vertical*sp)+(1-feet)*(z-4),feet*(vertical*cp-forward*sp));
    };
    const ankle = leg(0, 0, -16.5);
    begin(leg(0, -1, -5));
    ctx.lineTo(...leg(0, -0.9, -11));
    ctx.lineTo(...ankle);
    line("#643519", 3);
    line("#e79d27", 2.25);
    line("#ffd56c", 0.77);
    for (const toe of [-1, 0, 1]) {
      const end = toe ? 4 : 6;
      begin(ankle);
      ctx.quadraticCurveTo(...leg(toe, 3, -15), ...leg(2*toe, end, -16.5));
      line("#7e4619", 2.1);
      line("#fcb73b", 1.45);
      begin(leg(2*toe, end-.6, -16));
      ctx.quadraticCurveTo(...leg(2*toe, end+1.7, -15.2), ...leg(2*toe, end+1.5, -18));
      ctx.lineTo(...leg(2*toe, end-.5, -17));
      finish("#211a21");
    }
    begin(leg(-3, 3, -3));
    curve(leg(-4, -5, -3), leg(-3, -8, -8), leg(-1, -4, -12.5));
    ctx.lineTo(...leg(0, -1, -11));
    ctx.lineTo(...leg(1, 0, -12.7));
    curve(leg(4, 3, -10), leg(4, 4, -7), leg(-3, 3, -3));
    finish(gradient(leg(0,0,-4),ankle,"#241b17","#543523","#241518"));
    ctx.restore();
  }

  function wing(side) {
    const recovery = beat*Math.max(0,cos(phase));
    const arm = .1 + .66*flap + .14*recovery - .12*dive;
    const wrist = -.16 + .91*beat*sin(phase-.63) - .13*recovery + .39*brake +
      .56*pulse(launch,.16,.37,.52)-.49*pulse(launch,.37,.52,.66);
    const ca = cos(arm), sa = sin(arm), cw = cos(wrist), sw = sin(wrist);
    const surge = wind * (sin(phase*1.6+side) + 0.52*sin(phase*3.23-side*2));
    function point(span, chord, height = 0) {
      const inner = Math.min(span, 42), outer = span - inner;
      const sweep = .48*stoop + .19*recovery - .08*brake;
      const reach = inner*ca + outer*cw*(1-.48*sweep);
      const rise = inner*sa + outer*sw + outer*outer*(0.0029 + 0.0014*surge);
      const fold = 6 + 4*sin(span*PI/57);
      const far = side < 0 ? g : 0;
      return project(side * (open*reach + (1-open)*fold),
        open*(chord*(1-.1*stoop) + outer*.17*flap - (outer+inner*.46)*sweep) + (1-open)*(10 - span*(0.4-0.075*far) + chord*0.065),
        open*(height + rise + 0.096*chord) + (1-open)*(0.25*chord + height*0.65 + 1.7 - 5.2*far));
    }
    const down = side*roll + .5*flap > .18;
    const flight = gradient(point(30,4,3),point(30,-22),"#211619","#4e3932","#29232a","#191a24");
    const hand = gradient(point(42,3,4),point(83,2),"#644533","#3a2928","#28252c","#101420");
    const coverts = gradient(point(26,9,5),point(26,-12),"#39241b","#85593a","#58392a","#2a1d1c");
    const mantle = gradient(point(25,17,6),point(25,-4,3),
      "#af8355",down?"#493124":"#68452d","#493023","#2a1e1b");
    const flutter = i => wind*(0.84*sin(phase*3.65 + i*1.4 + side) + 0.52*sin(phase*5.2 - i*2.7));
    // The trailing edge fans aft from the elbow, then opens into the hand.
    for (let i=0; i<13; i++) {
      const x = 6 + 3.1*i;
      feather(point(x,5,4), point(x + i*0.15,-17 - 5*sin(i*0.18),0.6*flutter(i)), 3.25, side*1.6, flight);
    }
    for (const [i,[x,y]] of primaries.entries()) {
      const flex = flutter(i+13) * (0.55 + i*0.16);
      feather(point(36+i*1.45,-8+i*2.62,4), point(x,y+0.55*flex,flex),
        4.9 - i*0.115, side*(2.2 - i*0.83 + flex*0.25), hand, i>=4);
    }

    begin(point(4,8,5));
    curve(point(19,13,6), point(25,10,7), point(36,16,6));
    curve(point(45,20,5), point(56,16,3), point(66,13,1));
    curve(point(59,7,3), point(52,-9,2), point(43,-12,2));
    curve(point(29,-14,3), point(18,-16,4), point(6,-11,3));
    finish(coverts);
    for (let row=0; row<2; row++) {
      for (let i=0; i<14; i++) {
        const x = 5 + 3.47*i, sweep = (i/13)**4;
        const y = row*6 - 12 + 8.5*sweep - 2*sin(i*.23);
        feather(point(x,y+12-5*sweep,5.5),point(x+1+i*0.58,y+flutter(i)*0.45,2 + row*1.5),
          3.2, side*1.5, row ? mantle : coverts);
      }
    }
    begin(point(4,8,5));
    curve(point(19,13,6), point(25,10,7), point(36,16,6));
    curve(point(45,20,5), point(56,16,3), point(65,14,2));
    curve(point(56,15,4), point(49,5,5), point(37,3,5));
    curve(point(26,-1,5), point(16,-3,4), point(5,0,4));
    finish(mantle);
    // Two staggered rows of short coverts catch light along the leading edge.
    for (let i=0; i<14; i++) {
      const x = 6 + 3.42*i, y = 7.6 + .09*x + 2.5*sin((x-27)*.099);
      const fan = 1 + i*.37;
      begin(point(x,y,5));
      curve(point(x+1,y-4,5),point(x+fan-.8,y-7,5),point(x+fan,y-9,4));
      curve(point(x+fan+1,y-5,5),point(x+2,y-2,5),point(x,y,5));
      finish(i%2 ? "#ffd7972f" : "#edbb8133");
      begin(point(x-1,y-3,5));
      ctx.quadraticCurveTo(...point(x+fan-1,y-8,5), ...point(x+fan,y-9,4));
      line("#1e151569",.43);
    }
    begin(point(6,8,5));
    curve(point(19,13,6), point(25,10,7), point(36,16,6));
    curve(point(45,20,5), point(56,16,3), point(63,14,2));
    line("#ffdda871",.48);
    // Broken rows of small scapular feathers soften the shoulder edge.
    for (let j=0;j<2;j++) {
      ctx.beginPath();
      for (let k=0;k<27;k++) {
        const x=6+k*1.67+j*.8, y=8+.124*x-j*2.2+1.3*sin(x*.19)+.52*sin(k*13.7);
        ctx.moveTo(...point(x,y,5.4));
        ctx.quadraticCurveTo(...point(x+.1,y-2,5.3),...point(x+1+x*.026,y-3.8,5));
      }
      line(j ? "#1a101757" : "#e8bd8859",.4);
    }
  }
  wing(-1);
  if (g < .3) wing(1);
  const tail = (x, y, z=0) => project(x, y, -1 + g*4.5 + rise*1.6 + dive*4 - brake*3 + z);
  const ivory = gradient(tail(0,-10), tail(0,-34), "#3d3230","#aab2bd","#fffdf5","#dde7ed");
  for (let i=5; i>=0; i--) for (const side of [-1,1]) {
    const x = side*(i+.5);
    const spread = 2.45 + .5*abs(turn)*air - 1.35*g + .32*rise - .85*dive + 1.1*brake+.44*push;
    const curl = wind*0.85*sin(phase*3.4 + x*.65);
    feather(tail(x*.66,-9), tail(x*spread + turn*air*3,-35 + i*i*.21,curl - g*x*.37),
      2.75, side*.53, ivory);
  }

  // Project the torso as a solid even when the flight axis points almost
  // straight away from the viewer and the neck overlaps the back.
  function plumage(x,y,z,a,b,c,colors,frame=project) {
    const [cx,cy]=frame(x,y,z);
    let xx=0,xy=0,yy=0;
    for (const [u,v] of [frame(x+a,y,z),frame(x,y+b,z),frame(x,y,z+c)]) {
      xx+=(u-cx)**2; xy+=(u-cx)*(v-cy); yy+=(v-cy)**2;
    }
    const d=hypot(xx-yy,2*xy), long=Math.sqrt((xx+yy+d)/2), short=Math.sqrt(Math.max(0,(xx+yy-d)/2));
    const theta=.5*Math.atan2(2*xy,xx-yy);
    ctx.save();
    ctx.translate(cx,cy);
    ctx.rotate(theta);
    ctx.scale(long,short);
    const light=ctx.createRadialGradient(-.4*sin(theta)-.21*cos(theta),-.4*cos(theta)+.21*sin(theta),0,0,0,1);
    colors.forEach((color,i)=>light.addColorStop(i/(colors.length-1),color));
    ctx.beginPath();
    ctx.arc(0,0,1,0,2*PI);
    ctx.fillStyle=light;
    ctx.fill();
    ctx.restore();
  }
  const body=(x,t)=>project(x,12-29*t,4*(1-t));
  plumage(0,0,0,9.5,18.4,8.6,["#886347","#60422f","#3e2a21","#1c1619"]);
  const back=gradient(body(-8,.11),body(9,.74),"#332420","#76543a","#342321","#221c1e");
  for (let j=0;j<3;j++) {
    for (let i=-5;i<=5;i++) {
      const x=i*1.49, y=11-7.8*j-.06*x*x;
      const z=8.5*Math.sqrt(Math.max(.12,1-(x/10)**2-(y/20)**2));
      const tip=project(x*(j===2 ? .77 : 1.06),y-12+.9*sin(i*27+j),z-.22*j*j);
      feather(project(x*.83,y,z),tip,2.1,.21*i,back);
    }
  }
  // The neck extends from the shoulders, then the skull pivots at its base.
  // Work in the spine frame (right, forward, up). The head compensates for
  // bank so turning the wings cannot roll a downward gaze out to the side.
  const look=air*turn;
  const neckYaw=.28*look, sn=sin(neckYaw), cn=cos(neckYaw);
  const neckBend=.04+.36*rise-.39*stoop;
  const reach=(11.4+4.1*stoop)*cos(neckBend);
  const neckX=reach*sn;
  const neckY=9+reach*cn-7.9*g;
  const neckZ=4.1+reach*sin(neckBend)+9.9*g-3.8*brace-2*brake;
  const gaze=.07+.16*rise-.69*stoop;
  const cg=cos(gaze), sg=sin(gaze);
  const headYaw=.2*look, ch=cos(headYaw), sh=sin(headYaw);
  const counter=.88*roll, cc=cos(counter), sc=sin(counter);
  function headPoint(x,y,z) {
    const forward=y*cg-z*sg;
    const side=x*ch+forward*sh, up=y*sg+z*cg;
    return project(neckX+side*cc-up*sc,neckY+forward*ch-x*sh,neckZ+side*sc+up*cc);
  }
  const [hx,hy]=headPoint(0,0,0);
  const hood=["#fffef1","#faf9f1","#f3f3ed","#e5e5e3","#abb9c2"];
  // The bill and crown rotate together. From the rear the hooked tip lies
  // beyond the skull, which occludes it naturally as the bird looks down.
  if (g<.7) {
    ctx.save();
    ctx.globalAlpha=1-smooth(.12,.7,g);
    begin(headPoint(-3.15,4,0));
    curve(headPoint(-3,9,1.4),headPoint(-1.65,12.4,-.15),headPoint(0,12.9,-3.9));
    curve(headPoint(1.65,12.4,-.15),headPoint(3,9,1.4),headPoint(3.15,4,0));
    finish(gradient(headPoint(-3,7,0),headPoint(3,7,0),"#914711","#ffb526","#ffe083","#bd6815"),"#422820",.48);
    begin(headPoint(-1.45,7,.45));
    ctx.quadraticCurveTo(...headPoint(-1.5,9,.9),...headPoint(0,11.7,-1.5));
    line("#fff7b8",.44);
    ctx.restore();
  }
  plumage(0,0,0,6.25,7.1,6.15,hood,headPoint);
  plumage(neckX*.43,9+reach*cn*.46-3.8*g,3.3+.5*neckZ,6.8,8.5,5.75,hood);
  const white=gradient([hx-6,hy-4],[hx+6,hy+2],"#b3b8bc","#fffef2","#f6f6f0","#9eaab8");
  for (let i=-7;i<=7;i++) {
    const x=i*.83;
    const crown=headPoint(x*.83,-.45,5.85-.086*x*x);
    const point=project(x*1.22,6.7+.082*x*x+1.1*sin(4*i),8.9-.07*x*x+4*g-1.6*stoop);
    const w=.76+.26*sin(i*1.3);
    begin([crown[0]-w,crown[1]]);
    ctx.quadraticCurveTo((crown[0]+point[0])*.5-w*2,(crown[1]+point[1])*.5,...point);
    ctx.quadraticCurveTo((crown[0]+point[0])*.5+w*1.6,(crown[1]+point[1])*.5,crown[0]+w,crown[1]);
    finish(white,"#d2d5d625",.14);
    begin(crown);
    ctx.quadraticCurveTo((crown[0]+point[0])*.5-.04*i,(crown[1]+point[1])*.5,...point);
    line(i%2 ? "#7775724a" : "#fffffdc9",.28);
  }
  if (g>.24) {
    // In the landing turn the bill emerges gradually from behind the crown.
    ctx.save();
    ctx.globalAlpha=Math.min(1,(g-.24)/.48);
    const gaze = 0.075*g;
    const size = zoom*(.92 + .1*g);
    const ctg = cos(gaze)*size, stg = sin(gaze)*size;
    const head = (x,y) => [hx + x*ctg - y*stg, hy + x*stg + y*ctg];
    const bill = .36 + .64*g;
    const face = (x,y) => head(5+(x-5)*bill,y);
    begin(head(-7.2,2.8));
    curve(head(-7.4,-5),head(-3.2,-7.5),head(3,-6.4));
    curve(head(5,-6.3),head(5.7,-4),head(8,-3.8));
    ctx.lineTo(...head(7,3));
    curve(head(6.7,6),body(9,-.1),body(7,.17));
    for (let i=3; i>-4; i--) {
      ctx.lineTo(...body(i*2.3,.17-.008*i*i));
      ctx.lineTo(...body(i*2.3-1.15,.31-.01*i*i+.04*sin(i*2)));
    }
    curve(body(-8,-.06),head(-7.8,5),head(-7.2,2.8));
    finish(gradient(head(-2,-5),body(0,.27),"#fffce7","#fff","#dfe7ea","#a4aeb9"), "#4538338a");
    begin(head(-7.2,2.8));
    curve(head(-7.4,-5),head(-3.2,-7.5),head(3,-6.4));
    curve(head(5,-6.3),head(5.7,-4),head(8,-3.8));
    ctx.lineTo(...head(7,2.4));
    ctx.lineTo(...head(2.2,5.2));
    curve(head(0,6.6),head(-3,5.8),head(-7.2,3));
    finish(gradient(head(-2,-6),head(-2,6),"#fffce7","#fff","#edf1f3","#f2f5f6"));
    for (let i=-2; i<=2; i++) {
      begin(head(i*2.2,1.1));
      ctx.quadraticCurveTo(...head(i*2.75,5),...body(i*2.8, .22-.02*i*i));
      ctx.quadraticCurveTo(...head(i*2.15,6),...head(i*2.2+.15,1.1));
      finish(i%2 ? "#6e819343" : "#ffffffab");
    }
    begin(face(5,-2.8));
    curve(face(11,-4.5),face(15,-2.4),face(13,3.6));
    curve(face(12.7,1.7),face(11.9,1.1),face(9.3,1.5));
    ctx.lineTo(...face(4.7,2.9));
    ctx.lineTo(...face(6,.5));
    finish(gradient(face(7,-3),face(7,3),"#ffec8b","#ffbb1c","#d7790b","#ffce48"), "#533519",.34);
    begin(face(4.4,1.6));
    ctx.quadraticCurveTo(...face(10,-.4),...face(12,.9));
    line("#6e3c1d",.51);
    begin(face(7.3,-1));
    ctx.lineTo(...face(8.6,-1.7));
    line("#854618",.69);
    function iris(x,y,r,color) {
      ctx.beginPath();
      ctx.ellipse(...head(x,y), r*size,r*size,0,0,2*PI);
      finish(color);
    }
    const eye = 2.8 + (1-bill)*4.2;
    iris(eye,-1.3,1.56,"#40352b");
    iris(eye,-1.25,1.16,"#efb43b");
    iris(eye+.25,-1.25,.79,"#171313");
    iris(eye+.62,-1.64,.3,"#fff");
    begin(head(eye-4,-3.65));
    ctx.lineTo(...head(6.5,-1.5));
    ctx.lineTo(...head(6.4,-3.5));
    ctx.lineTo(...head(eye-2,-4.3));
    finish("#fffdf0");
    begin(head(eye-3.4,-2.95));
    ctx.lineTo(...head(6.4,-1.32));
    line("#352921",.64);
    ctx.restore();
  }
  if (g >= .3) wing(1);
  ctx.restore();
}
