// The airframe is built in right, forward, up coordinates. Each rigid part
// shares the same camera, including the spinning propeller and landing gear.
const propellers = new WeakMap();

function ease(start, end, value) {
  const t = Math.max(0, Math.min(1, (value-start)/(end-start)));
  return t*t*(3-2*t);
}

export function drawAirplane(canvas, {
  phase, bank, climb, grounded, shadow, turn, gust = 0,
  approach = 0, landing = -1, launch = -1
}) {
  const ctx = canvas.getContext("2d");
  const { sin, cos, PI, abs } = Math;
  const g = grounded, arriving = landing >= 0, departing = launch >= 0;
  const flare = arriving ? 1-ease(.04,.37,landing) : ease(.06,1,approach);
  const rotation = ease(.14,.38,launch)*(1-ease(.5,.99,launch));
  const control = arriving ? 0 : departing ? ease(.36,.94,launch) : (1-g)*(1-flare);
  const gear = departing ? 1-ease(.51,.87,launch) : arriving ? 1 : Math.max(g,ease(.05,.76,approach));
  const flaps = departing ? .5*(1-ease(.58,.98,launch))
    : arriving ? 1-.5*ease(.38,.92,landing) : Math.max(.5*g,ease(0,.87,approach));
  // Main struts compress first. The nose wheel settles after the tail has lifted.
  const impact = ease(0,.09,landing)*(1-ease(.09,.28,landing));
  const settle = ease(.24,.34,landing)*(1-ease(.34,.54,landing));
  const compression = 2.65*impact + 1.1*settle + .46*ease(.03,.17,launch)*(1-ease(.17,.31,launch));
  const attitude = .16*flare + .22*rotation - .017*settle;
  const ca = cos(attitude), sa = sin(attitude);
  const roll = control * (bank + gust * .018 * sin(phase * 1.8));
  // Follow the nose into a descent without crossing under the aircraft
  // immediately before the flare.
  const pitch = .54 - .32*g + control*(climb > 0 ? .88 : .25)*climb;
  const taxi = arriving ? .3 + .9*g : departing ? 1.2*(1-ease(.23,.87,launch)) : 1.2*g + .3*flare;
  const yaw = taxi + control*turn*.52;
  const run = arriving ? -11*(1-landing)**3
    : departing ? 10*ease(0,.53,launch)*(1-ease(.53,1,launch)) : -11*flare;
  const centerX = 100 + run;
  const centerY = 75 + 5*g;
  const cr = cos(roll), sr = sin(roll), cp = cos(pitch), sp = sin(pitch);
  const cy = cos(yaw), sy = sin(yaw);
  const zoom = 1 + .32*g*g - .2*abs(sr);
  const scene = [];

  function p(x,y,z) {
    // Rotate around the main axle, keeping both tires on the ground at rotation.
    const r = x*cr + z*sr, h = z*cr - x*sr + 15 - compression;
    const up = h*ca + (y+5)*sa - 15;
    const forward = (y+5)*ca - h*sa - 5;
    const along = forward*cy - r*sy;
    const depth = along*cp - up*sp;
    const s = 440*zoom/(440+depth);
    return [centerX + s*(r*cy + forward*sy), centerY - s*(along*sp + up*cp), depth];
  }

  ctx.save();
  ctx.setTransform(canvas.width/200,0,0,canvas.height/150,0,0);
  ctx.clearRect(0,0,200,150);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  function shade(a,b,...colors) {
    const paint = ctx.createLinearGradient(a[0],a[1],b[0],b[1]);
    colors.forEach((color,i) => paint.addColorStop(i/(colors.length-1),color));
    return paint;
  }
  function path(points, fill, edge, width = .48) {
    ctx.beginPath();
    for (const [x,y] of points) ctx.lineTo(x,y);
    if (fill) {
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (edge) {
      ctx.strokeStyle = edge;
      ctx.lineWidth = width*zoom;
      ctx.stroke();
    }
  }
  function oval([x,y], rx, ry, color) {
    ctx.beginPath();
    ctx.ellipse(x,y,rx*zoom,ry*zoom,0,0,2*PI);
    ctx.fillStyle = color;
    ctx.fill();
  }
  function layer(point, draw) {
    scene.push({ depth: point[2], draw });
  }

  if (shadow > 0) {
    ctx.save();
    ctx.translate(centerX,centerY + 18.5*cp*zoom + 12*(1-shadow));
    ctx.scale(.83 + .17*g,.2 + .13*(1-g));
    const blur = ctx.createRadialGradient(0,0,0,0,0,63);
    blur.addColorStop(0,"rgba(9,19,36," + shadow*.76 + ")");
    blur.addColorStop(1,"rgba(9,19,36,0)");
    ctx.fillStyle = blur;
    ctx.fillRect(-64,-64,128,128);
    ctx.restore();
  }

  const navy = "#132d50", orange = "#ff641d";
  function wing(side, tail) {
    const length = tail ? 31 : 83;
    const q = (s,t,h = 0) => p(side*s*length,
      tail ? -32 - 10*s - t*(13-6*s) : 17 - s*8 - t*(31-16*s),
      (tail ? 2 : -3) + s*(tail ? 2 : 6) + h);
    layer(q(.52,.5), () => {
      path([q(.05,0),q(.95,0),q(1,.1),q(1,.82),q(.96,1),q(.24,1),q(.05,1.13)],
        shade(q(.55,0),q(.55,1),"#8e9ba6","#fcfeff","#e0e8f0","#98abba"),"#24384d",.72);
      path([q(.07,.09),q(.96,.09)],null,"#fff",.85);
      path([q(.73,0),q(.78,0),q(.7,1),q(.65,1)],navy);
      path([q(.82,0),q(.95,0),q(1,.1),q(1,.82),q(.96,1),q(.74,1)],
        shade(q(.9,0),q(.9,1),"#ffb337",orange,"#c22f0d"));
      path([q(.12,.7),q(.95,.7),q(.95,.99)],null,"#29394e",.56);
      path([q(.12,.75),q(.94,.75)],null,"#ffffffbd");
      if (!tail) {
        for (const s of [.14,.32,.54,.7]) {
          path([q(s,.7),q(s,1)],null,"#526478");
          path([q(s,.12),q(s,.69)],null,"#62738973",.3);
        }
        // Ailerons oppose each other. Inboard flaps lower together.
        const drop = 4.8*flaps, deflect = side*turn*control*2.8;
        path([q(.14,.7),q(.54,.7),q(.54,1,-drop),q(.14,1,-drop)],
          shade(q(.32,.7),q(.32,1,-drop),"#788fa2","#dee4eb"),"#455e72");
        path([q(.54,.7),q(.92,.7),q(.92,1,deflect),q(.54,1,deflect)],
          shade(q(.54,.8),q(.92,.8),"#a5b5c7","#e1e8eb","#f25213"),"#455e72");
        path([q(.98,.17),q(1,.06,4),q(1,.45,6),q(.995,.89)],navy,"#96b5c7");
        oval(q(1,.18,4),1.1,.9,side > 0 ? "#47ffc0" : "#ff3f38");
      }
    });
  }
  for (const side of [-1,1]) {
    wing(side,false);
    wing(side,true);
  }
  layer(p(0,-40,11), () => {
    const fin = (y,z) => p(0,y,z);
    path([fin(-23,4),fin(-32,10),fin(-42,24),fin(-49,24),fin(-47,3)],
      shade(fin(-31,5),fin(-41,23),"#abbac6","#fff","#d3dde9"),"#203953",.7);
    path([fin(-34,12.8),fin(-48,9),fin(-48,14),fin(-38,18)],navy);
    path([fin(-39,20),fin(-42,24),fin(-49,24),fin(-48,16)],orange);
    path([fin(-45,24),fin(-43,4)],null,"#34516b");
    oval(fin(-45,24),1,.72,"#ffeed8");
  });

  // Loft elliptical sections. Face winding selects only the visible skin.
  function hull(stations,glass) {
    const n = glass ? 10 : 20;
    const rings = stations.map(([y,z,w,h]) => Array.from({length:n+1},(_,i) => {
      const angle = glass ? PI*(i/n-.5) : 2*PI*i/n;
      return p(w*sin(angle),y,z+h*cos(angle));
    }));
    for (let i=1; i<rings.length; i++) {
      for (let j=0; j<n; j++) {
        const a = rings[i-1][j], b = rings[i-1][j+1], c = rings[i][j+1], d = rings[i][j];
        if ((b[0]-a[0])*(d[1]-a[1]) >= (b[1]-a[1])*(d[0]-a[0])) continue;
        const k = Math.min(j,n-1-j);
        const lit = angle => Math.round(140 + 104*(.5 + .5*cos(angle + .54 + roll)));
        const metal = index => {
          const v = lit(index*2*PI/n);
          return "rgb(" + (v-8) + "," + v + "," + (v+10) + ")";
        };
        const panel = glass ? ["#152237","#285274","#4682a1","#83b9d0","#244563"][k]
          : i >= 8 || k === 5 ? orange : k === 4 || k === 6 ? navy : shade(a,b,metal(j),metal(j+1));
        layer([0,0,(a[2]+b[2]+c[2]+d[2])/4], () => {
          path([a,b,c,d],panel,panel,.53);
          if (glass && (i===2 || i===4)) path([a,b],null,"#162c44",1.12);
          if (glass && j===4) path([a,d],null,"#c8efffd4",.68);
          if (!glass && (i===7 || i===8)) path([a,b],null,"#455665",.6);
        });
      }
    }
  }
  hull([[-49,2,.2,.3],[-43,2,2.9,3.5],[-27,1,4.5,5.2],[-9,0,8.4,7.4],
    [7,0,9.1,8.4],[24,0,8.2,7.7],[35,0,7.8,7],[40,0,6,5.8],[42,0,4,4],[48,0,.1,.1]],false);
  hull([[-13,5,.4,.3],[-6,5,6.7,6],[6,5.4,7.8,9.4],[15,5,7.2,8.8],
    [24,5,6,4.7],[28,5,.2,.1]],true);

  // Integrate angular speed to avoid a backward jump when the throttle changes.
  const throttle = departing ? ease(0,.3,launch)
    : arriving ? 1-ease(.03,.83,landing) : 1-g;
  const previous = propellers.get(canvas);
  const elapsed = previous ? Math.max(0,phase-previous.phase) : 0;
  // Keep each step below half the spacing of three blades to avoid strobing backward.
  const advance = Math.min(.97,elapsed*(.38 + 2.62*throttle));
  const rotor = previous ? (previous.rotor+advance)%(2*PI) : phase*3;
  propellers.set(canvas, { phase, rotor });
  layer(p(0,43,0), () => {
    const prop = (angle,r) => p(cos(angle)*r,43,sin(angle)*r);
    const disc = Array.from({length:40},(_,i)=>prop(PI*i/20,17));
    ctx.save();
    ctx.globalAlpha = .16+.84*throttle;
    path(disc,"#e5f5ff1e","#e5f5ff63",.6);
    ctx.globalAlpha = 1-.55*throttle;
    for (let i=0; i<3; i++) {
      const angle = rotor + i*2*PI/3;
      path([prop(angle,3),prop(angle-.2,14),prop(angle-.13,17),prop(angle+.04,16),prop(angle+.17,4)],
        "#243245db");
      path([prop(angle-.22,16),prop(angle+.1,16)],null,"#ffbb5ca3",1.3);
    }
    ctx.restore();
  });

  if (gear > 0) {
    for (const [x,y] of [[-14,-5],[14,-5],[0,29]]) {
      const angle = gear*PI/2;
      const foot = p(x*(1-.46*cos(angle)),y-7*cos(angle),-5-10*sin(angle)+compression);
      const tire = ease(0,.34,gear);
      if (shadow > 0 && gear === 1) {
        const floor = p(x,y,-15+compression);
        const contact = x ? 1 : 1-ease(0,.1,attitude);
        oval([floor[0],floor[1]+3.4],4,1.1,"rgba(12,17,28," + .55*shadow*contact + ")");
      }
      layer(foot, () => {
        const leg = [p(x*.6,y,-2),foot];
        path(leg,null,"#243245",2.2*tire);
        path(leg,null,"#b8c8ce",tire);
        oval(foot,2.5*tire,3.55*tire,"#101820");
        oval(foot,1.5*tire,2*tire,"#526270");
        oval(foot,.79*tire,1.15*tire,"#cdd7de");
      });
    }
  }
  scene.sort((a,b)=>b.depth-a.depth);
  for (const item of scene) item.draw();
  ctx.restore();
}
