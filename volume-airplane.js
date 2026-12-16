// Single-engine, low-wing touring aircraft. Axes are right, forward, up.
// Stations run from the tail cone to the firewall and engine cowl.
const fuselage = [
  // longitudinal position, centre height, half-beam, half-height
  [-60,3.3,.08,.1], [-57,3.3,1.9,1.7], [-49,3,2.85,2.9],
  [-36,2.3,4.4,4.2], [-23,1.4,6.35,5.85], [-12,.6,8.15,7.15],
  [-4,.1,8.95,7.85], [7,0,9.1,8.05], [16,.12,8.65,7.82],
  [24,.3,7.95,7.15], [31,.5,7.5,6.7], [39,.6,7.18,6.28],
  [43,.6,6.68,5.84], [45,.6,5.65,4.95], [45.7,.6,2.9,3.12]
];
// The greenhouse blends into the turtledeck behind the rear seats.
const canopy = [
  [-24,5.6,.25,.45], [-17,4.7,5.6,5.2], [-8,3.2,7.8,10.3],
  [1,2.96,8.66,11.62], [10,3,8.42,11.29], [16,3.5,7.95,9.12],
  [22,4.8,6.56,4.6], [25,5.6,3.8,1.05]
];
const propellers = new WeakMap();
const { PI, sin, cos, abs } = Math;
const tau = 2*PI;
const white = '#f3f7f9', pearl = '#dce7f1', navy = '#122d50';
const orange = '#ff651a', graphite = '#192634', seam = '#52687c';
const metal = '#b6c6cd', rubber = '#161b22', dark = '#0d1822';
const clamp = t => Math.max(0,Math.min(1,t));
function ease(start,end,value) {
  const t = clamp((value-start)/(end-start));
  return t*t*(3-2*t);
}

// Interpolate station dimensions smoothly, including across the widest section.
function station(rows,t) {
  const last = rows.length-1, x = clamp(t)*last, i = Math.min(last-1,Math.floor(x));
  const a = rows[Math.max(0,i-1)], b = rows[i], c = rows[i+1], d = rows[Math.min(last,i+2)];
  const s = x-i, blend = s*s*(3-2*s), lead = s*(1-s)**2*.5, trail = s*s*(s-1)*.5;
  return b.map((v,j) => v + (c[j]-v)*blend + (c[j]-a[j])*lead + (d[j]-v)*trail);
}

export function drawAirplane(mesh, {
  phase, bank, grounded, shadow, turn, gust = 0, approach = 0,
  landing = -1, launch = -1, flightAngle = 0, pitchLag = 0
}) {
  const g = grounded, arriving = landing >= 0, departing = launch >= 0;
  const flare = arriving ? 1-ease(.04,.37,landing) : ease(.06,1,approach);
  const rotation = ease(.14,.38,launch)*(1-ease(.5,.99,launch));
  const control = arriving ? 0 : departing ? ease(.36,.94,launch) : (1-g)*(1-flare);
  const gear = departing ? 1-ease(.51,.87,launch) : arriving ? 1 : Math.max(g,ease(.05,.76,approach));
  const flaps = departing ? .5*(1-ease(.58,.98,launch))
    : arriving ? 1-.5*ease(.38,.92,landing) : Math.max(.5*g,ease(0,.87,approach));
  const impact = ease(0,.09,landing)*(1-ease(.09,.28,landing));
  const settle = ease(.24,.34,landing)*(1-ease(.34,.54,landing));
  const compression = 2.65*impact + 1.1*settle + .46*ease(.03,.17,launch)*(1-ease(.17,.31,launch));
  const attitude = .16*flare + .22*rotation - .017*settle;
  const ca = cos(attitude), sa = sin(attitude);
  const roll = control*(bank + gust*.018*sin(phase*1.8));
  // Orbit from above the tail to below it continuously. A slight rear-quarter
  // view at the crossover keeps the spinner, cockpit and tail distinguishable.
  const cue = Math.tanh(1.42*flightAngle + .64*pitchLag);
  const pitch = .47 - .25*g + control*(.91*cue - .21*cue*cue);
  const quarter = .42*(1-ease(0,.47,abs(pitch)))*(1-ease(0,.8,abs(turn)));
  const taxi = arriving ? .3+.9*g : departing ? 1.2*(1-ease(.23,.87,launch)) : 1.2*g+.3*flare;
  const yaw = taxi + control*(turn*.52+quarter);
  const run = arriving ? -11*(1-landing)**3
    : departing ? 10*ease(0,.53,launch)*(1-ease(.53,1,launch)) : -11*flare;
  const zoom = 1 + .24*g*g - .21*abs(sin(roll));
  const elevator = .28*control*cue + .25*flare + .3*rotation;

  // Rotate around the tyre contact line during takeoff and touchdown.
  function p(x,y,z) {
    const h = z+21-compression;
    return [x, (y+5)*ca - h*sa - 5, h*ca + (y+5)*sa - 21];
  }
  function skin(rows,s,a,offset=0) {
    const [y,z,w,h] = station(rows,s);
    return p((w+offset)*sin(a),y,z+(h+offset)*cos(a));
  }
  const body = (s,a,offset) => skin(fuselage,s,a,offset);
  const glass = (s,a,offset) => skin(canopy,s,a,offset);

  // Painted aluminium, recessed inspection seams and paired cheatlines.
  mesh.grid(42,32,(s,t)=>body(s,tau*(t-.5)),white,.42);
  for (const side of [-1,1]) {
    const stripe = s => 1.48 + .17*sin(5*s-1.53);
    for (const [offset,width,color] of [[-.2,.24,navy],[.075,.125,orange]]) {
      mesh.grid(42,2,(s,t)=>body(s,side*(stripe(s)+offset+t*width),.072),color,.48);
    }
    // The underbelly has its own broad painted keel and access panels.
    mesh.grid(36,3,(s,t)=>body(.04+s*.912,side*(PI-.37*(1-t)),.068),navy,.42);
    mesh.grid(36,1,(s,t)=>body(.04+s*.912,side*(PI-.44+.055*t),.08),orange,.36);
    for (const s of [.204,.338,.583,.668,.771,.849]) {
      mesh.grid(1,16,(u,v)=>body(s+.002*u,side*PI*v,.105),seam,.12);
      for (const angle of [1.16,1.97,2.39,2.84]) {
        mesh.quad(body(s+.004,side*angle,.12),body(s+.007,side*angle,.12),
          body(s+.007,side*(angle+.045),.12),body(s+.004,side*(angle+.045),.12),metal,.8);
      }
    }
    // Side exhaust stacks, ventilation louvres and the two cowl inlets.
    for (let i=0;i<4;i++) {
      const s = .699+i*.018;
      mesh.grid(1,4,(u,v)=>body(s+u*.008+v*.006,side*(1.84+.38*v),.12),graphite,.16);
    }
    mesh.tube(p(side*4.3,33,-4),p(side*5.05,29,-7.2),.97,.86,metal,.65);
    mesh.tube(p(side*5.05,29,-7.2),p(side*5.16,28.74,-7.39),.66,.66,dark,.08);
    mesh.oval(p(side*4.53,44.6,1.65),[1.69,.58,1.38],graphite,.28,10);
    mesh.oval(p(side*4.53,44.93,1.65),[1.43,.41,1.08],dark,.08,10);
  }
  mesh.oval(p(0,40,-4.97),[3.24,5.26,1.86],pearl,.36,12);
  mesh.oval(p(0,44.64,-4.96),[2.38,.78,1.03],dark,.08,10);
  mesh.oval(p(0,-32,-2.08),[1.45,4,.84],pearl,.3,10);
  mesh.oval(p(0,-32,-2.78),[.88,1.52,.34],'#ff4627',.63,8);

  // The curved glazing uses a darker belt and a brighter sky reflection.
  mesh.grid(28,24,(s,t)=>glass(s,PI*(t-.5)),(s,t)=>{
    const band = abs(t-.5);
    return band<.09 ? '#6297b7' : band<.19 ? '#346583' : band<.35 ? '#1a405e' : '#10263b';
  },.95);
  for (const [s,width,color] of [[.29,.024,navy],[.46,.019,white],[.672,.028,white],[.842,.018,navy]]) {
    mesh.grid(2,24,(u,v)=>glass(s+u*width,PI*(v-.5),.115),color,.54);
  }
  mesh.grid(24,2,(u,v)=>glass(u,.067*(v-.5),.112),pearl,.43);
  for (const side of [-1,1]) {
    mesh.grid(24,2,(u,v)=>glass(u,side*(1.38+.19*v),.115),navy,.45);
    mesh.grid(13,1,(u,v)=>glass(.345+.344*u,side*(.91+.04*v),.085),'#90bcd2',.8);
  }
  mesh.tube(p(0,-19,7),p(0,-22,12.2),.58,.16,navy,.35);
  mesh.oval(p(0,-26,7.29),[1.18,2.25,.84],white,.5,8);

  // Both skins follow a tapered airfoil. A real gap separates the spar from
  // the hinged surfaces, so a raised elevator exposes its underside.
  function foil(side,tail=false,fin=false) {
    const hinge = fin ? .68 : .712;
    function section(s,t,face,angle=0,pad=0) {
      const tip = ease(.92,1,s);
      const leading = fin ? -29 - 31*s + 10*s*s : tail ? -38-9.5*s-tip : 15.5-7*s-2.8*tip;
      const chord = fin ? 28.5-27*s+9*s*s : tail ? 16.5-6*s-1.6*tip : 28.6-13.7*s-4*tip;
      const thickness = fin ? .135 : tail ? .105 : .15-.045*s;
      const profile = .2969*Math.sqrt(t)-.126*t-.3516*t*t+.2843*t**3-.1015*t**4;
      const camber = tail || fin ? 0 : .064*t*(1-t)*chord;
      const normal = camber + face*(5*thickness*chord*profile+pad);
      const aft = (t-hinge)*chord;
      const y = leading-hinge*chord-aft*cos(angle)+normal*sin(angle);
      const h = aft*sin(angle)+normal*cos(angle);
      if (fin) return p(h,y,3.6+s*22);
      const x = side*(tail ? 1+29*s : 4.4+77.6*s);
      const z = tail ? 3.85+1.45*s : -4.15+6.45*s;
      return p(x,y,z+h);
    }
    function panel(start,end,front,back,angle,nu,nv) {
      const at = (u,v,face,pad=0) => section(start+(end-start)*u,front+(back-front)*v,face,angle,pad);
      // Give the paint boundaries their own vertices on both sides, including
      // the moving surfaces. Interpolation across a stripe would blur it.
      const edges=[start,...[.68,.764,.81].filter(x=>x>start && x<end),end];
      for (let j=1;j<edges.length;j++) {
        const s=edges[j-1], a=(s-start)/(end-start), b=(edges[j]-start)/(end-start);
        const paint=s>=.81 ? orange : s>=.68 && s<.764 ? navy : white;
        const slices=Math.max(1,Math.ceil(nu*(b-a)));
        for (const face of [-1,1]) {
          mesh.grid(slices,nv,(u,v)=>at(a+(b-a)*u,front===0 ? v*v : v,face),paint,.39);
        }
        if (front>0) mesh.grid(slices,1,(u,v)=>at(a+(b-a)*u,0,2*v-1),graphite,.25);
        mesh.grid(slices,1,(u,v)=>at(a+(b-a)*u,1,2*v-1),back<1 ? seam : navy,.24);
      }
      // Close off the exposed tips and the two faces along the hinge line.
      for (const u of [0,1]) mesh.grid(nv,1,(v,w)=>at(u,front===0 ? v*v : v,2*w-1),pearl,.25);
    }
    panel(0,1,0,hinge,0,tail || fin ? 10 : 16,tail || fin ? 6 : 9);
    if (fin) {
      panel(0,1,hinge+.012,1,turn*control*.35,10,3);
      mesh.oval(section(.994,.4,0),[.8,1.5,.84],'#ff4226',.66,8);
    } else if (tail) {
      panel(0,1,hinge+.012,1,elevator,10,3);
    } else {
      panel(0,.485,hinge+.013,1,-flaps*.61,7,4);
      panel(.491,1,hinge+.013,1,side*turn*control*.36,9,4);
      // Gear doors and flap actuator fairings are visible on a low pass.
      const gearWell = gear>.03 ? dark : seam;
      mesh.grid(5,5,(u,v)=>section(.066+.218*u,.28+.396*v,-1,0,.052),gearWell,.17);
      if (gear<.99) {
        mesh.grid(5,5,(u,v)=>section(.071+.208*u,.291+.372*v,-1,0,.103+gear*5.8*u),pearl,.27);
      }
      for (const s of [.129,.41,.58,.874]) {
        mesh.oval(section(s,.685,-1,0,.15),[.56,2.45,.69],s>.81 ? orange : metal,.41,8);
      }
      const tip = section(.996,.21,0);
      mesh.oval(tip,[1.01,2.24,.97],navy,.38,10);
      mesh.oval(section(1,.16,0),[1.08,1.4,.77],side>0 ? '#22f7b1' : '#ff3032',.81,8);
      // Flush leading-edge landing lamps and fine skin joints.
      mesh.oval(section(.59,.014,0),[1.82,.93,.85],graphite,.41,10);
      mesh.oval(section(.59,.001,0),[1.55,.86,.67],'#fff3cb',.84,10);
      for (const face of [-1,1]) {
        mesh.grid(12,1,(u,v)=>section(.078+.85*u,.679+.012*v,face,0,.05),seam,.27);
        for (const s of [.32,.486,.645,.929]) {
          mesh.grid(1,7,(u,v)=>section(s+.0028*u,.015+.666*v,face,0,.05),'#8495a8',.23);
        }
      }
    }
  }
  for (const side of [-1,1]) {
    foil(side);
    foil(side,true);
    mesh.oval(p(side*6.35,1,-4),[4.2,15.6,2.49],pearl,.41,14);
  }
  foil(0,false,true);

  // Three solid, twisted propeller blades, each with a high-visibility tip.
  const throttle = departing ? ease(0,.3,launch) : arriving ? 1-ease(.03,.83,landing) : 1-g;
  const previous = propellers.get(mesh);
  const elapsed = previous ? Math.max(0,phase-previous.phase) : 0;
  const rotor = previous ? (previous.rotor+Math.min(.97,elapsed*(.38+2.62*throttle)))%tau : phase*3;
  propellers.set(mesh,{phase,rotor});
  mesh.tube(p(0,44,.6),p(0,48,.6),3.5,3.38,graphite,.48,20);
  for (let blade=0;blade<3;blade++) {
    const angle = rotor+blade*tau/3;
    mesh.grid(12,8,(u,v)=>{
      const radius = 2.5+u*15.7, twist = .76-.57*u;
      const chord = (.94+.71*sin(PI*u))*(1-.86*ease(.9,1,u));
      const edge = chord*cos(tau*v), skin = .33*(1-.7*u)*sin(tau*v);
      const tangent = edge*cos(twist) - skin*sin(twist) + .78*u*u;
      return p(radius*cos(angle)-tangent*sin(angle),46.96+edge*sin(twist)+skin*cos(twist),
        .6 + radius*sin(angle)+tangent*cos(angle));
    },u=>u>.86 ? '#ffb335' : graphite,.38);
  }
  mesh.grid(8,20,(u,v)=>{
    const r = 3.78*cos(PI*u*.5);
    return p(r*cos(tau*v),47.53+6.58*sin(PI*u*.5),.6+r*sin(tau*v));
  },u=>u<.13 ? navy : orange,.65);

  if (gear>0) {
    // Telescoping struts, torque links, tyre sidewalls and recessed hubs.
    const swing = gear*PI/2;
    for (const side of [-1,0,1]) {
      const radius = side ? 3.82 : 3.08, width = side ? 1.43 : 1.12;
      const x = side*(21.5-10*cos(swing)), y = side ? -5 : 31-10*cos(swing);
      const z = -5.8-(15.2-radius-compression)*sin(swing);
      const top = p(side*21.5,side ? -4 : 30,-4.42);
      const axle = p(x,y,z);
      const leg = p(x-side*width,y,z);
      const joint = top.map((v,i)=>v+.6*(leg[i]-v));
      mesh.tube(top,joint,1.16,.97,pearl,.48);
      mesh.tube(joint,leg,.72,.63,metal,.84);
      mesh.tube(p(x-side*width,y+1.4,z+2.4),joint,.37,.4,graphite,.42,6);
      mesh.tube(p(x-side*width,y+1.4,z+2.4),leg,.37,.4,graphite,.42,6);
      mesh.tube(leg,axle,.79,.79,graphite,.47);
      const through = (dist,r,a) => p(x+dist,y+r*cos(a),z+r*sin(a));
      mesh.grid(16,8,(u,v)=>through(width*sin(tau*v),radius*(.755+.245*cos(tau*v)),tau*u),rubber,.09);
      mesh.tube(through(-width,0,0),through(width,0,0),radius*.6,radius*.6,metal,.54,14);
      mesh.tube(through(-width-.14,0,0),through(width+.14,0,0),radius*.31,radius*.31,graphite,.42,10);
    }
  }
  return {pitch,yaw,roll,zoom,centerX:100+run,centerY:75+4*g,
    shadowY:75+4*g+21*zoom*cos(pitch)+12*(1-shadow),shadowWidth:58};
}
