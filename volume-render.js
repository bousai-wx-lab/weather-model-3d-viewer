import { cloudSpace, cloudSpaceGLSL, opticalLayers } from './volume-cloud-space.js?v=cloud-flight-1';
import { cloudProjection, coverGLSL } from './volume-reprojection.js?v=cloud-flight-1';
import { cloudScheduler } from './volume-gpu.js?v=cloud-flight-1';
import { gradientDirections } from './volume-clouds.js?v=cloud-flight-1';
import { camera } from './volume-ground-cpu.js?v=reuse-1';
import { horizontalThreshold, windDrawStride, windStride } from './volume-wind-colors.js?v=lean-ft3-1';
import { atHeight, cameraPosition, clamp, earthRadius, freezingPolygon, KM_LAT, kmLongitude, rainSource, windNode, windStep } from './volume-data.js?v=lean-ft3-1';

const stationNear=120, stationFar=1400, stationShrink=.40;

const vertex = `
attribute vec3 position, color;
attribute vec4 extra;
attribute float symbol;
attribute vec3 destination;
attribute vec4 endInk;
attribute vec2 corner;
uniform vec2 windPixel;
uniform vec3 linePixel;
uniform vec4 camera; // yaw, pitch, view radius in km, vertical exaggeration
uniform vec2 originDelta, radiansPerKm, meridian, lens, clip, extent;
varying vec2 localPoint;
varying vec2 uv;
varying vec3 sceneVector, eyeRay;
uniform bool toneSea;
uniform float kind, clock, pixels, focusHeight, solarLight, terrainRemaining, rainReach;
uniform vec3 sun;
varying vec3 ink;
varying float elapsed, glyph, distanceFade;
// On some GPUs sin rounds tiny offsets to steps that become visible
// after multiplication by Earth's radius. Blend each axis independently
// back to native sine between 0.002 and 0.01 radians.
vec2 projectionSin(vec2 a) {
  vec2 small = a * (1. - a*a/6.);
  return mix(small, sin(a), smoothstep(vec2(.002), vec2(.01), abs(a)));
}
// Project spherical geographic coordinates in the camera's local tangent frame.
vec4 project(vec3 p) {
  vec2 d = originDelta + p.xy * radiansPerKm;
  vec2 sinDelta = projectionSin(d);
  float cosLat = meridian.y*cos(d.y) - meridian.x*sinDelta.y;
  vec2 halfSin = projectionSin(.5*d);
  float longitudeDrop = 2.*halfSin.x*halfSin.x;
  float radius = ${earthRadius.toFixed(7)} + p.z*camera.w/1000.;
  float east = radius*cosLat*sinDelta.x;
  float north = radius*(sinDelta.y + meridian.x*cosLat*longitudeDrop);
  float drop = 2.*halfSin.y*halfSin.y + meridian.y*cosLat*longitudeDrop;
  float height = (p.z-focusHeight)*camera.w/1000. - radius*drop;
  // The overview eye is pulled back from the map centre. Reflect the sky
  // along the actual sightline, keeping the wave phase fixed to the map.
  if (kind==5. && toneSea) {
    vec3 forward=vec3(-sin(camera.x)*cos(camera.y),cos(camera.x)*cos(camera.y),-sin(camera.y));
    eyeRay=vec3(east,north,height)+clip.x*forward;
  }
  float right = cos(camera.x)*east + sin(camera.x)*north;
  float ahead = -sin(camera.x)*east + cos(camera.x)*north;
  float up = ahead*sin(camera.y) + height*cos(camera.y);
  float dist = clip.x + ahead*cos(camera.y) - height*sin(camera.y);
  return vec4(vec2(right,up)*lens, dist-2.*clip.y, dist);
}
void main() {
  if (kind == 15.) {
    // Expand each projected segment in CSS pixels. The terrain projection
    // stores 1-near/depth in the depth buffer. Its reciprocal depth, not
    // the distance itself, interpolates linearly across a screen segment.
    vec2 delta=destination.xy-position.xy;
    float span=length(delta);
    vec2 tangent=span>.0001 ? delta/span : vec2(1.,0.);
    float radius=pixels*.5, pad=radius+.5*linePixel.z;
    uv=vec2(mix(-pad,span+pad,corner.x),pad*corner.y);
    vec2 p=position.xy+tangent*uv.x+vec2(-tangent.y,tangent.x)*uv.y;
    float t=span>.0001 ? uv.x/span : 0.;
    float invDepth=mix(1./position.z,1./destination.z,t);
    float z=clamp(1.-2.*clip.y*invDepth*1.003,-1.,1.);
    gl_Position=vec4(p*linePixel.xy+vec2(-1.,1.),z,1.);
    ink=color; glyph=span; elapsed=radius; distanceFade=linePixel.z;
    return;
  }
  if (kind == 16.) {
    // The inverse camera basis gives the same horizon as the terrain pass.
    vec2 q=position.xy/lens;
    float ahead=cos(camera.y)+q.y*sin(camera.y);
    sceneVector=vec3(q.x*cos(camera.x)-ahead*sin(camera.x),
      q.x*sin(camera.x)+ahead*cos(camera.x),q.y*cos(camera.y)-sin(camera.y));
    gl_Position=vec4(position.xy,0.,1.);
    return;
  }
  if (kind == 12. || kind == 13.) {
    uv=position.xy;
    gl_Position=vec4(position.xy,0.,1.);
    return;
  }
  vec3 p = position;
  if (kind == 5. || kind == 11.) p.z += extra.w*terrainRemaining;
  // Keep footprint aspect when the weather and the relief are exaggerated.
  if (kind == 17. || kind == 18. || kind == 19. || kind == 20.) p.z += extra.x/camera.w;
  uv = vec2(.5) + position.xy / extent * vec2(1., -1.);
  glyph = symbol;
  if (kind == 4.) {
    float f = fract(p.z - clock * 160. / max(100., extra.y - extra.x));
    if (f < extra.z || f >= extra.w) { gl_Position = vec4(2.,2.,2.,1.); return; }
    p.z = mix(extra.x, extra.y, f);
  }
  localPoint = p.xy;
  gl_Position = project(p);
  gl_PointSize = clamp(pixels*camera.z/max(gl_Position.w,camera.z*.25),1.,100.);
  distanceFade = clamp(2.15*camera.z/max(camera.z*.25,gl_Position.w),.12,1.);
  if (kind == 4.) {
    distanceFade = 1.;
    if (rainReach > 0.) {
      vec2 offset = originDelta / radiansPerKm + p.xy;
      float range = max(length(offset),1.2*camera.z);
      distanceFade = (1.-smoothstep(.48*rainReach,rainReach,range))
                   * smoothstep(.1*camera.z,.5*camera.z,gl_Position.w);
      if (distanceFade <= 0.) { gl_Position=vec4(2.,2.,2.,1.); return; }
    }
  }
  ink = color; elapsed = extra.x;
  if (kind == 17. || kind == 18. || kind == 20.) {
    uv=extra.yz;
    if (solarLight>.5) ink*=.56+.44*smoothstep(-.17,.22,sun.z);
  }
  if (kind == 14.) {
    // A ribbon with a soft edge stays visible between pixel centres. Use
    // clip coordinates directly so a near-plane crossing cannot flip it.
    vec4 from=gl_Position, to=project(destination);
    vec2 d=(to.xy*from.w-from.xy*to.w)/windPixel;
    vec2 normal=vec2(-d.y,d.x)/max(.000001,length(d));
    gl_Position=mix(from,to,corner.x);
    gl_Position.xy+=normal*windPixel*corner.y*gl_Position.w;
    uv=corner;
    ink=mix(color,endInk.xyz,corner.x);
    elapsed=mix(extra.x,endInk.w,corner.x);
    distanceFade=clamp(2.15*camera.z/max(camera.z*.25,gl_Position.w),.12,1.);
  }
  if (kind == 6.) {
    bool mark=color.x<.5;
    gl_PointSize = pixels*(mark ? mix(3.9,4.15,distanceFade) : mix(1.55,1.85,distanceFade));
    elapsed = color.x>.5 ? 0. : extra.w;
  }
  if (kind == 9.) {
    gl_PointSize = pixels*(1.-${stationShrink.toFixed(2)}*smoothstep(${stationNear.toFixed(1)},${stationFar.toFixed(1)},gl_Position.w));
  }
  if (kind == 5.) {
    ink=vec3(1.);
    if (toneSea) {
      sceneVector=vec3((originDelta+p.xy*radiansPerKm)*${earthRadius.toFixed(7)},p.z*.001);
      ink=vec3(extra.xy,color.r);
      elapsed=color.g;
    } else if (solarLight > .5) {
      float daylight = smoothstep(-.12,.15,sun.z);
      ink *= .46 + .36*daylight + .27*daylight*max(0.,dot(normalize(extra.xyz),sun));
    }
  }
  if (kind == 7.) {
    float right = cos(camera.x)*sun.x + sin(camera.x)*sun.y;
    float ahead = -sin(camera.x)*sun.x + cos(camera.x)*sun.y;
    float depth = ahead*cos(camera.y)-sun.z*sin(camera.y);
    gl_Position = vec4(vec2(right,ahead*sin(camera.y)+sun.z*cos(camera.y))*lens,.999*depth,depth);
    gl_PointSize = pixels / max(.25,depth);
  }
}`;
const structureGLSL = `
// Compact, overlapping gradient kernels in 3D. Hash the global simplex
// coordinates, never the forecast indices. Each contribution and its
// derivative vanish before a neighbour leaves the support. xyz stores
// the analytic gradient (scaled for lighting), w the scalar field.
vec4 impulse(vec3 key,vec3 v) {
  // Two coprime reductions keep all integer products exactly representable
  // in highp floats. The texture contains directions only, no spatial tile.
  if (bakeHeight< -1.) key=mod(key,20.);
  vec3 a=floor(mod(key+.5,251.));
  vec3 b=floor(mod(key+.5,241.));
  vec2 hash=vec2(dot(a,a.yzx+vec3(37.,89.,113.)),
                 dot(b,b.zxy*vec3(1.,3.,7.)+vec3(151.,19.,71.)));
  vec3 g=texture2D(gradients,fract((hash+.5)/256.)).xyz*2.-1.;
  float t=max(0.,.5-dot(v,v)),t2=t*t;
  float f=dot(g,v);
  return 37.*t2*t*vec4(.17*(t*g-8.*f*v),t*f);
}
vec4 field3(vec3 p) {
  vec3 i=floor(p+dot(p,vec3(1./3.)));
  vec3 v=p-i+dot(i,vec3(1./6.));
  vec3 mask=vec3(step(v.y,v.x),step(v.z,v.y),1.-step(v.z,v.x));
  vec3 a=min(mask,1.-mask.zxy),b=max(mask,1.-mask.zxy);
  return impulse(i,v)+impulse(i+a,v-a+1./6.)+
         impulse(i+b,v-b+1./3.)+impulse(i+1.,v-.5);
}
`;
// Wave phase and projected cloud shadows use geographic kilometres.
const sceneryGLSL = `
vec3 sunlightTint() {
  return mix(vec3(1.,.53,.26),vec3(1.,.975,.93),smoothstep(.0,.46,sun.z));
}
vec3 horizonLight(float alignment) {
  float day=smoothstep(-.13,.14,sun.z);
  float dusk=smoothstep(-.16,.025,sun.z)*(1.-smoothstep(.025,.38,sun.z));
  vec3 horizon=mix(vec3(.061,.106,.185),vec3(.787,.888,.954),day);
  return mix(horizon,vec3(1.,.596,.338),dusk*(.26+.69*max(0.,alignment)));
}
vec3 skyColour(vec3 ray) {
  float alignment=solarLight*dot(ray,sun);
  float day=smoothstep(-.17,.18,sun.z);
  float altitude=max(0.,eyeHeightKm);
  float depression=min(.25,sqrt(.000314*altitude*camera.w));
  float h=max(0.,ray.z+depression);
  vec3 zenith=mix(vec3(.009,.024,.071),vec3(.079,.344,.692),day);
  zenith*=1.-.46*smoothstep(3.,19.,altitude);
  vec3 sky=mix(horizonLight(alignment),zenith,1.-exp(-3.85*h));
  sky+=vec3(.008,.058,.109)*day*(1.-exp(-9.*h))*exp(-2.4*h);
  float angle=max(0.,1.-alignment);
  float halo=.16*exp(-6.*angle)+.31*exp(-71.*angle)+.46*exp(-850.*angle);
  float disc=1.-smoothstep(.000009,.000032,angle);
  return sky+sunlightTint()*(halo+disc)*smoothstep(-.08,.035,sun.z)*solarLight;
}

// During the terrain pass units 5 and 6 contain the four optical-depth
// layers and the original cover grid. Project each layer towards the sun.
float layerShade(vec2 coord,vec4 channel) {
  vec2 p=coord*formUV.zw+formUV.xy;
  vec2 nativeUV=coord*amountUV.zw+amountUV.xy;
  if (any(lessThan(nativeUV,vec2(0.))) || any(greaterThan(nativeUV,vec2(1.)))) return 0.;
  return dot(texture2D(overviewOptics,p),channel)*texture2D(cloudWeather,nativeUV).r;
}
float cloudShade(vec2 geo,float height) {
  if (shadowAmount<=0.) return 0.;
  vec2 toward=sun.xy/(max(.105,sun.z)*vec2(max(.1,landscape.z),1.)*${KM_LAT.toFixed(7)});
  vec4 dz=vec4(1.25,3.8,7.1,11.6)-height;
  vec4 mass=vec4(layerShade(geo+toward*dz.x,vec4(1.,0.,0.,0.)),
                 layerShade(geo+toward*dz.y,vec4(0.,1.,0.,0.)),
                 layerShade(geo+toward*dz.z,vec4(0.,0.,1.,0.)),
                 layerShade(geo+toward*dz.w,vec4(0.,0.,0.,1.)));
  return shadowAmount*(1.-exp(-1.45*dot(mass,smoothstep(vec4(-.4),vec4(.8),dz))));
}

// Small waves perturb only the reflected sky and sun. Their phase is fixed
// to longitude and latitude, so crossing a map tile cannot move the sea.
vec3 seaColour(vec2 km,vec3 ray,float range,float light) {
  float t=landscape.w;
  vec2 p=km+landscape.xy;
  // One screen pixel spans a long stretch of water at grazing angles.
  // Fade each frequency before it aliases, including on WebGL 1.
  float footprint=pixelAngle*range/max(.035,abs(ray.z));
  vec2 slope=vec2(0.);
  if (footprint<.125) {
    vec2 drift=sin(vec2(dot(p,vec2(3.2,-4.8)),dot(p,vec2(6.7,2.5)))+t*vec2(.33,-.41));
    vec2 crossSea=sin(vec2(dot(p,vec2(-11.,12.)),dot(p,vec2(19.,5.)))+drift.yx*1.6+t*vec2(.82,.67));
    vec2 swell=sin(vec2(dot(p,vec2(18.,-9.)),dot(p,vec2(6.,23.)))+drift*2.5+t*vec2(1.3,-1.1));
    slope=(.023*swell+.017*crossSea)*(1.-smoothstep(.035,.125,footprint));
    if (footprint<.022) {
      vec2 chop=sin(vec2(dot(p,vec2(79.,88.)),dot(p,vec2(-51.,124.)))+swell*1.7+crossSea*2.3+t*vec2(-2.2,2.5));
      slope+=.034*chop*(1.-smoothstep(.006,.022,footprint));
      vec2 ripple=sin(vec2(dot(p,vec2(172.,-280.)),dot(p,vec2(75.,423.)))+chop*1.8+t*vec2(3.6,3.1));
      slope+=.037*ripple*(1.-smoothstep(.0015,.008,footprint));
    }
  }
  vec3 normal=normalize(vec3(slope,1.));
  float grazing=1.-clamp(dot(-ray,normal),0.,1.);
  float fresnel=.046+.84*pow(grazing,4.);
  vec3 reflection=reflect(ray,normal);
  float day=smoothstep(-.13,.18,sun.z);
  vec3 water=mix(vec3(.012,.053,.099),vec3(.014,.218,.342),day);
  float shine=max(0.,dot(reflection,sun))*solarLight;
  float glint=.25*pow(shine,36.)+1.12*pow(shine,380.);
  vec3 sky=mix(horizonLight(shine),vec3(.16,.43,.76)*day,clamp(2.3*reflection.z,0.,1.));
  return mix(water*(.66+.34*light),sky,fresnel)+
    sunlightTint()*glint*light*smoothstep(0.,.16,sun.z);
}
// At the spherical horizon the viewing ray is tangent to sea level. Its
// dot product with the radial unit vector equals -sin(dip). Differentiate
// that contour in screen space to get its normal and signed pixel distance.
vec3 oceanEdge() {
  vec2 q=gl_FragCoord.xy*pixelAngle-1./lens;
  float len=sqrt(1.+dot(q,q));
  float side=limb.x+limb.y*q.y+limb.z*len;
  vec2 gradient=vec2(0.,limb.y)+q*(limb.z/len);
  return vec3(gradient,side/pixelAngle)/max(.0001,length(gradient));
}
float skyWeight(float pixels) {
  return smoothstep(-.95,.95,pixels);
}
vec3 shadeScenery(vec3 photo) {
  float height=sceneVector.z;
  float day=smoothstep(-.14,.15,sun.z);
  vec2 geo=vec2(135.,36.)+(sceneVector.xy+landscape.xy)/${KM_LAT.toFixed(7)};
  float cloud=cloudShade(geo,height);
  float ridge=solarLight>.5 ? ink.z : 1.;
  float light=ridge*(1.-cloud);
  // Keep the colour of the photograph under diffuse skylight even where
  // the displayed relief has made a slope nearly vertical.
  float gain=min(2.55,sqrt(camera.w));
  vec3 normal=normalize(vec3(ink.xy*gain,1.));
  float lambert=max(0.,dot(normal,sun));
  vec3 ambient=mix(vec3(.32,.39,.52),vec3(.64,.73,.84),day);
  vec3 direct=sunlightTint()*(.23+.54*lambert);
  vec3 tint=solarLight>.5 ? ambient+direct*day*light : vec3(1.);
  float luma=dot(photo,vec3(.2126,.7152,.0722));
  vec3 surface=mix(vec3(luma),photo,1.06)*tint*(solarLight>.5 ? elapsed : 1.);
  // Compress only the top of the range to retain snow detail.
  vec3 excess=max(vec3(0.),surface-.82);
  surface=surface-excess+excess/(1.+4.*excess);
  if (glyph>.35) {
    float range=max(.00001,length(eyeRay));
    vec3 ray=eyeRay/range;
    vec3 sea=seaColour(sceneVector.xy,ray,range,light);
    if (glyph>.99 && range>.55*limb.w) {
      float d=oceanEdge().z;
      if (d>-.95) sea=mix(sea,skyColour(ray),skyWeight(d));
    }
    surface=mix(surface,sea,smoothstep(.35,.95,glyph));
  }
  return surface;
}
`;
const fragment = `
precision highp float;
precision highp sampler2D;
uniform sampler2D basemap, outerBasemap;
uniform vec4 outerUV;
uniform bool flightPhoto, detailedFlight, toneSea;
uniform vec4 camera, landscape, limb;
uniform vec2 lens;
uniform vec3 sun;
uniform float eyeHeightKm, shadowAmount, pixelAngle;
varying vec3 sceneVector, eyeRay;
uniform vec2 photoMix;
uniform vec4 previousUV,previousOuterUV;
varying vec2 uv;
uniform float kind, alpha;
uniform vec3 tipColors[3];
uniform vec2 innerCenter, innerExtent, profileSize, cloudPixel;
varying vec2 localPoint;
varying vec3 ink;
varying float elapsed, glyph, distanceFade;
uniform sampler2D gradients, cloudAmount, overviewForm, overviewOptics, cloudWeather, overviewMotifs;
uniform vec4 amountUV, formUV, worldUV, layerUV;
uniform float solarLight, bakeHeight;
uniform vec4 bakeBox;
uniform vec3 sunWorld;
vec3 incident;
${sceneryGLSL}

// All atlases share the same geographic grid and nonlinear height bins.
vec2 sliceUV(vec2 uv,float bin) {
  vec2 halfTexel=.5/profileSize;
  return (vec2(mod(bin,8.),floor(bin/8.))+clamp(uv,halfTexel,1.-halfTexel))/8.;
}
// C1 monotone Hermite interpolation across altitude. At an extremum the
// tangent is zero. A dry pair stays empty, including between wet layers.
vec4 tangent(vec4 left,vec4 right) {
  return (sign(left)+sign(right))*abs(left*right)/max(abs(left)+abs(right),vec4(.000001));
}
vec4 verticalProfile(vec4 prev,vec4 a,vec4 b,vec4 next,float t) {
  vec4 delta=b-a;
  return mix(a,b,t*t*(3.-2.*t))+t*(1.-t)*((1.-t)*tangent(a-prev,delta)-t*tangent(delta,next-b));
}
vec4 interpolateAtlas(sampler2D atlas,vec2 coord,float bin,float f) {
  return verticalProfile(texture2D(atlas,sliceUV(coord,max(0.,bin-1.))),
    texture2D(atlas,sliceUV(coord,bin)),texture2D(atlas,sliceUV(coord,min(63.,bin+1.))),
    texture2D(atlas,sliceUV(coord,min(63.,bin+2.))),f);
}
${structureGLSL}
${coverGLSL}
${cloudSpaceGLSL}

// Stretch one irregular field along the supported wind axis. Blend
// neighbouring fixed frames so local changes of direction cannot tear
// the cloud field or superimpose two orthogonal sets of waves.
float filaments(vec2 p,float z,float sector,float jet) {
  float theta=mod(sector,12.)*.261799388;
  vec2 axis=vec2(cos(theta),sin(theta));
  vec2 q=vec2(dot(axis,p),dot(vec2(-axis.y,axis.x),p));
  vec4 stream=field3(vec3(q*vec2(.0065,.065),z*.39));
  vec4 wisps=field3(vec3(q*vec2(.018,.26)+stream.yw*.32,z*1.34));
  // Retain a broad sheet underneath finer parallel strands at jet level.
  return .81*stream.w+(.45+.55*jet)*wisps.w;
}
// In-cloud extinction, light, cellularity and effective extinction at
// altitude (km MSL). No eye, projection, pixel size, clock or range inputs.
vec4 shapedCloud(vec2 uv,vec2 amountCoord,float z) {
  vec4 fractions=texture2D(cloudAmount,amountCoord);
  float total=fractions.r;
  if (total<=0.) return vec4(0.);
  float k=clamp(64.*(sqrt(.0784+2.88*max(0.,(z+.5)/24.5))-.28)/1.44-.5,0.,63.);
  float a=floor(k),f=fract(k);
  float space=cloudInterval(uv,a);
  if (space<.5) return vec4(0.);
  vec4 shape=cloudShape(uv,a,f,space);
  // Measure horizontal displacement in the same fixed coordinate system
  // throughout the forecast. Correct zonal wind for local meridian spacing.
  vec2 world=uv*worldUV.zw+worldUV.xy;
  float latitude=radians(36.+world.y/${KM_LAT.toFixed(7)});
  vec2 drift=shape.xy*.02;
  drift.x*=91./(${KM_LAT.toFixed(7)}*max(.1,cos(latitude)));
  vec2 source=uv-drift/worldUV.zw;
  float optics=cloudOpticalInterval(source,a,space);
  if (optics<.5) return vec4(0.);
  vec4 column=cloudColumn(source,a,f,optics);
  if (column.r<=.0001) return vec4(0.);
  vec4 bounds=cloudBounds(source,a,f,optics);
  if (bounds.a<.0001) return vec4(0.);
  vec4 air=clamp(cloudAir(source,a,f,optics)/bounds.a,0.,1.);
  // Interpolate the square root, then recover extinction. Keep the
  // weighted support at a cloud/clear boundary to avoid a hard contour.
  float mass=3.*column.r*column.r/bounds.a;
  float h=clamp(5.*column.b/bounds.a-2.,0.,1.);
  float skylight=clamp(column.g/bounds.a,0.,1.);
  float inv=bounds.g/bounds.a;
  float depth=.09/max(.003,inv*inv);
  float regime=clamp((255.*column.a/bounds.a-128.)/127.,-1.,1.);
  float sheet=smoothstep(.03,.84,-regime);
  float lift=air.r, wet=air.g, shear=air.b;
  float layerCover=clamp(bounds.r/bounds.a,0.,1.);
  // During baking texture unit 1 holds the native Surface corrections.
  // Blend across the local pressure boundaries in metres. Never move a
  // band into a clear altitude, even if another layer is overcast.
  vec2 texelGap=.5/profileSize;
  vec3 cuts=texture2D(overviewMotifs,(vec2(0.,5.)+clamp(uv,texelGap,1.-texelGap))/vec2(4.,6.)).gba;
  vec2 limits=12.75*cuts.xy/max(.001,cuts.z)-.5;
  vec2 blend=smoothstep(limits-vec2(.14,.25),limits+vec2(.14,.25),vec2(z));
  vec3 correction=texture2D(outerBasemap,layerUV.xy+uv*layerUV.zw).rgb*(255./128.);
  float ratio=mix(1.,mix(mix(correction.x,correction.y,blend.x),correction.z,blend.y),cuts.z);
  mass*=ratio;
  layerCover=min(1.,layerCover*ratio);
  float cover=min(total,layerCover);
  float organised=clamp((255.*bounds.b/bounds.a-128.)/127.,-1.,1.);
  float ice=max(air.a,max(0.,organised));
  float rolls=max(0.,-organised);
  vec4 motifs=cloudMap(source,0.);
  vec4 tower=cloudMap(source,1.);
  float level=(z+.5-12.*tower.r/max(tower.b,.001))/max(.01,24.*tower.g/max(tower.b,.001));
  float rooted=tower.b*smoothstep(-.05,.17,level)*(1.-smoothstep(.76,1.05,level));
  float focused=smoothstep(.035,.64,regime);
  float growth=clamp(max(focused,rooted)*(.1+.90*lift)*(.29+.71*wet)*(1.-.83*ice),0.,1.);
  // Keep the broad canopy continuous while retaining a local moist plume.
  float peak=smoothstep(.08,.64,max(focused,rooted))*smoothstep(.035,.52,lift)
    *smoothstep(.13,.72,wet)*(1.-ice);
  float streets=smoothstep(.025,.58,rolls);
  float puffs=max(peak,streets);
  // Broad wet shields tend to merge aloft. Protrusions are local to the
  // supported updraft, and fade into the spreading ice canopy.
  float canopy=smoothstep(.64,.98,h)*max(ice,tower.a);
  float deck=clamp(max(sheet,wet*cover*(1.-growth))+.52*canopy,0.,1.);

  // One spatial hierarchy. A synoptic moisture envelope carries broad
  // plumes, and the same plumes displace every finer scale. Changing
  // the weather varies amplitudes and alignment, never the noise origin.
  vec2 p=world-drift;
  mat2 m0=mat2(.78,.626,-.626,.78),m1=mat2(.52,-.854,.854,.52);
  mat2 m2=mat2(.946,.324,-.324,.946),m3=mat2(.363,.932,-.932,.363);
  vec4 belt=field3(vec3(m0*p*.0052,z*.061));
  vec4 cloudPatch=field3(vec3(m1*(p+11.*belt.yw)*.0145,z*.089));
  vec2 q=p+4.*cloudPatch.wx+3.*belt.xw;
  vec4 bank=field3(vec3(m2*q*.041,z*.157));
  vec4 plume=field3(vec3(m3*(q+bank.wy*1.45)*.107,z*.267+bank.x*.15));
  // Broaden the head of a sheared updraft slightly back toward its
  // source. Use the cloud-base-relative wind, never absolute wind speed.
  float lean=peak*smoothstep(.24,.68,shear)*smoothstep(.15,.80,h);
  if (lean>.01) {
    vec4 trail=field3(vec3(m3*(q+bank.wy*1.45+drift)*.107,z*.267+bank.x*.15));
    plume=mix(plume,trail,.32*lean);
  }
  vec2 ragged=p+cloudPatch.wx*1.72+bank.wy*.64+plume.yw*.33;
  // Resolve the turnover of a lobe within a moist layer. Vary the
  // displacement in three dimensions before adding the smaller edges.
  float zeta=z+.254*plume.w+.091*bank.x+.082*plume.y;
  vec4 lobe=field3(vec3(m1*ragged*.205,zeta*1.66));
  ragged+=lobe.xz*.62+lobe.wy*.22;
  vec4 eddy=field3(vec3(m3*ragged*.484,zeta*3.32+lobe.w*.36));
  vec4 curl=field3(vec3(m0*(ragged+.26*eddy.xy)*.97,zeta*5.29+eddy.w*.26));
  vec4 edge=field3(vec3(m1*(ragged+.12*curl.wz)*2.38,zeta*8.18+curl.y*.19));
  float broken=(1.-deck)*(1.-ice)*(1.-smoothstep(.15,.85,cover));
  float activeLift=smoothstep(.035,.65,max(focused,rooted))*wet*(.24+.76*sqrt(lift))*(1.-ice);
  float deep=smoothstep(.7,5.,depth);
  float core=mix(plume.w,bank.w,.26+.38*deep);
  float activity=max(growth,.38*activeLift)*smoothstep(-.32,.29,core+.5*cloudPatch.w+.25*belt.w);
  float small=.57*curl.w+.43*edge.w;
  float clusters=.47*belt.w+.58*cloudPatch.w+.35*bank.w;
  float local=.73*core+.414*lobe.w+.184*eddy.w;
  float plumeWeight=smoothstep(-.24,.28,.68*cloudPatch.w+.38*belt.w+.57*bank.w);
  float textureValue=mix(clusters,local,.15+.44*activeLift+.29*broken+.14*plumeWeight);
  // Blend axes, not angles. A strong gradient bends the fibres around
  // a forecast hook. In a flat interior the wind alone organises rows.
  vec2 contour=(fractions.ga*255.-128.)/127.;
  float coherence=min(1.,length(contour));
  vec2 wind=shape.zw/(127.*bounds.a);
  vec2 orient=wind*(1.-.35*coherence)+contour*(1.-.46*activeLift)*(.93-.6*min(1.,length(wind)));
  float stretch=min(1.,length(orient))*clamp(.67+.4*shear+.52*ice+rolls+motifs.z+.3*coherence,0.,1.);
  float shallow=(1.-smoothstep(2.,5.,z))*smoothstep(.17,.78,wet)*(1.-sheet);
  float cellular=clamp(.23+.62*activeLift+.36*broken+.46*activity+.48*shallow,0.,1.)
    *(1.-.89*ice)*(1.-.71*sheet)*(1.-.44*coherence);
  cellular=mix(cellular,1.,puffs);
  // Resolve the smaller wind-aligned cells on each ray. Do not bake
  // narrow filaments into widely spaced samples of the regional volume.
  stretch*=1.-.87*puffs;
  float envelope=streets*(1.-.65*activeLift);
  stretch=mix(stretch,.74*min(1.,length(orient)),envelope);
  if (stretch>.005) {
    float sector=atan(orient.y,orient.x)*1.90985932;
    float j=floor(sector);
    vec2 flow=p+cloudPatch.xy*3.2+bank.zw*.86+curl.xy*(.04+.32*cellular);
    float jet=max(0.,organised);
    float fibre=mix(filaments(flow,z,j,jet),filaments(flow,z,j+1.,jet),smoothstep(0.,1.,fract(sector)));
    if (motifs.w>.01 && ice>.15) {
      float across=mix(filaments(flow,z,j+6.,jet),filaments(flow,z,j+7.,jet),smoothstep(0.,1.,fract(sector)));
      fibre=mix(fibre,across,motifs.w*ice);
    }
    textureValue=mix(textureValue,.21*clusters+(.91+.28*jet)*fibre,stretch);
  }
  textureValue+=motifs.x*(.17-abs(core)*1.18)+motifs.y*.31*core;
  float detail=.48*lobe.w+.6*eddy.w+.618*small;
  float frayed=cellular*broken*smoothstep(-.08,.24,local+.39*clusters);
  float structure=(textureValue+cellular*(.19+.21*activity+.115*broken)*detail)
    *(1.-.52*envelope)*(1.-.24*coherence);
  // Thin sheets have a continuous optical gradient. Only the cellular
  // fraction breaks into separate puffs, without cutting off a taper.
  float occupancy=cover+.12*(wet-.5)-.12*activeLift
    +(.52+1.21*cellular+.28*stretch)*structure+frayed*.16*detail;
  float pockets=smoothstep(.13+.15*broken,.69-.08*broken,occupancy);
  float occupied=mix(1.,pockets,clamp(.12+.82*cellular+.22*broken,0.,1.)*(1.-.72*puffs));

  // Let the interior protrude in rising cores. Keep stretched margins
  // thin and smooth in three dimensions, including from underneath.
  float boil=.24+.31*broken+.28*activeLift+.21*plumeWeight;
  float billow=cellular*(.41*core+boil*(.49*lobe.w+.25*eddy.w+.19*small)+.064*edge.w);
  float rise=clamp(.46+.87*structure+1.14*billow+.23*activity,0.,1.);
  float relief=.095+.12*(1.-cover)+cellular*(.46+.22*activeLift)*(1.-.52*streets);
  float cap=rise*rise*(3.-2.*rise);
  float top=1.-relief*(1.-cap)-.048*cellular*(.55-edge.w);
  top+=.14*frayed*(curl.w+.75*edge.w);
  float height=5.*column.b/bounds.a-2.;
  float thin=1.-smoothstep(.19,1.28,depth);
  float base=smoothstep(-.085-.13*thin,.135,height+.082*cellular*detail);
  float crown=1.-smoothstep(top-.14,top+.04,height+(.022*edge.w+.023*curl.w+.025*eddy.w)*cellular);
  float cloud=occupied*mix(.025+.095*thin,1.,base)*crown;
  if (cloud<=0.) return vec4(0.);
  float body=cloud*max(.12,1.+(.73+.71*cellular+.38*stretch)*structure+.46*billow);
  float opacity=mix(.52+.34*wet+.83*activity+.79*thin+.40*broken,.49+.29*thin,ice);
  // The profile contains layer fraction. Where humid shallow air
  // supports broken cloud, recover the in-cloud value before applying
  // the surface fraction once along the ray. Bound sparse dry fringes.
  float low=(1.-smoothstep(2.6,4.6,z))*smoothstep(.08,.56,wet)*(1.-ice);
  float patchy=low*(1.-smoothstep(.50,.91,layerCover))*(1.-.66*sheet);
  float compensate=max(patchy,puffs);
  // A thin lower deck can share a column with much more extensive ice.
  // Only recover the portion of cover common to both factors.
  float fraction=mix(.36+.64*layerCover,max(.13,max(total,layerCover)),compensate);
  float sigma=mass/fraction*body*opacity*(1.+thin*(.82*patchy+.92*streets+.38*peak));
  sigma*=1.+.76*envelope*wet+.22*thin*low*(1.-sheet);
  sigma/=1.+sigma*(.26-.14*activity);
  // Local optical slope under the sun, in the unstretched air.
  float overburden=max(0.,top-height)*min(depth,2.6)*occupied;
  float self=(.20+.86*broken+.42*activeLift)*(1.-ice);
  float sky=pow(skylight,1./(.55+1.02*max(0.,incident.z)))*exp(-self*overburden);
  float rim=.39*dot(plume.xyz,vec3(m3*incident.xy,incident.z))+.49*dot(lobe.xyz,vec3(m1*incident.xy,incident.z))
    +.22*dot(eddy.xyz,vec3(m3*incident.xy,incident.z))+.085*dot(curl.xyz,vec3(m0*incident.xy,incident.z));
  float scatter=.375+.445*sky+.164*(h-.5)+.026*ice;
  float edgeLight=cellular*(1.-.79*canopy)*(.48+.52*plumeWeight);
  scatter+=.18*structure+.081*billow+.045*small*cellular;
  scatter+=edgeLight*(.152*small+.079*eddy.w-rim*(.44+.46*activeLift));
  float cells=max(.47*cellular,puffs);
  return vec4(sigma,clamp(scatter+.055*puffs,.38,1.08),cells,sigma*coverWeight(total));
}
// Sample sunward extinction from this same field in physical kilometres.
// The broad overhead light term covers the more distant layers.
float sunTransmission(vec2 styleUV,vec2 uv,float z,float latitude,float sigma) {
  vec2 offset=.46*incident.xy*vec2(1./max(.1,cos(latitude)),1.)/${KM_LAT.toFixed(7)};
  vec2 at=uv+offset*amountUV.zw;
  float tau=.21*sigma;
  if (all(greaterThanEqual(at,vec2(0.))) && all(lessThan(at,vec2(1.)))) {
    tau+=.88*shapedCloud(styleUV+offset*formUV.zw,at,z+.46*incident.z).w;
  }
  return exp(-.68*tau);
}

// Calculate density, self-shadow and direct illumination once per geographic
// sample. Store premultiplied radiance so clear neighbours cannot darken edges.
vec4 bakeVoxel(vec2 p) {
  vec2 loc=bakeBox.xy+p*bakeBox.zw;
  vec2 point=amountUV.xy+loc*amountUV.zw;
  if (any(lessThan(point,vec2(0.))) || any(greaterThanEqual(point,vec2(1.)))) return vec4(0.);
  vec2 styleUV=formUV.xy+loc*formUV.zw;
  float z=bakeHeight, lat=radians(loc.y), lon=radians(loc.x);
  vec3 east=vec3(-sin(lon),cos(lon),0.);
  vec3 up=vec3(cos(lat)*cos(lon),cos(lat)*sin(lon),sin(lat));
  vec3 north=cross(up,east);
  incident=solarLight>.5 ? vec3(dot(sunWorld,east),dot(sunWorld,north),dot(sunWorld,up)) : vec3(0.,0.,1.);
  vec4 sampleValue=shapedCloud(styleUV,point,z);
  if (sampleValue.x<=0.) return vec4(0.);
  vec3 albedo=sampleValue.y*vec3(.94,.965,1.);
  if (solarLight>.5 && incident.z>0. && sampleValue.w>.035) {
    float solar=sunTransmission(styleUV,point,z,lat,sampleValue.w);
    float warm=smoothstep(.12,.6,incident.z);
    vec3 direct=mix(vec3(1.,.82,.63),vec3(1.,.986,.94),warm);
    vec3 diffuse=sampleValue.y*vec3(.616,.682,.768);
    vec3 lit=diffuse+direct*(.064+.401*solar)*(.17+.83*sampleValue.y);
    // Soft light scattered by the surrounding deck. Lift the shadow
    // tones at each location without changing extinction or night scenes.
    float fill=.43*smoothstep(.03,.40,incident.z);
    lit+=fill*max(vec3(0.),vec3(.98,.99,1.)-lit);
    albedo=mix(albedo,lit,smoothstep(0.,.15,incident.z)*smoothstep(.035,.31,sampleValue.w));
  }
  // A finite slope at clear edges limits losses when a short wet
  // interval meets empty space on the coarser volume grids.
  float code=(sqrt(sampleValue.x+.0144)-.12)/2.8;
  // Daylight and sunset tints lie close to the red-blue line. Carry
  // cellularity in G so the fine-scale ray detail follows the 3D layer.
  return vec4(.8*albedo.r,sampleValue.z,.8*albedo.b,1.)*code;
}
vec4 blendPhoto(vec4 current,sampler2D prior,vec2 coord,vec4 transform,float t) {
  vec2 old=coord*transform.xy+transform.zw;
  float edge=max(abs(old.x-.5),abs(old.y-.5));
  float valid=1.-smoothstep(.48,.5,edge);
  return mix(current,texture2D(prior,old),valid*(1.-t));
}
void main() {
  if (kind == 16.) {
    vec3 ray=normalize(sceneVector);
    vec3 sky=skyColour(ray);
    // Cover the other half of the silhouette, beyond the last water
    // triangle. Nearby terrain is drawn afterwards with its own depth.
    if (toneSea && limb.w>0.) {
      float d=oceanEdge().z;
      if (abs(d)<1.) sky=mix(seaColour(vec2(0.),ray,limb.w,1.),sky,skyWeight(d));
    }
    gl_FragColor=vec4(sky,1.);
    return;
  }
  if (kind == 12.) {
    if (bakeHeight< -1.) {
      // Wrap only the fine gradient kernel, in simplex lattice coordinates.
      vec3 lattice=20.*vec3(bakeBox.xy+(uv*.5+.5)*bakeBox.zw,-2.-bakeHeight);
      gl_FragColor=.5+.5*field3(lattice-dot(lattice,vec3(1./6.)));
    } else gl_FragColor=bakeVoxel(uv*.5+.5);
    return;
  }
  if (kind == 13.) {
    // Suppress isolated ray noise inside a bank. Opposing samples across
    // a resolved edge disagree, so leave the edge and its opacity intact.
    vec2 p=uv*.5+.5;
    vec4 c=texture2D(basemap,p);
    if (c.a>.05) {
      vec2 offset=.83*cloudPixel;
      vec4 a=texture2D(basemap,p+offset), b=texture2D(basemap,p-offset);
      offset.x=-offset.x;
      vec4 d=texture2D(basemap,p+offset), e=texture2D(basemap,p-offset);
      vec2 slope=max(abs(a.ga-b.ga),abs(d.ga-e.ga));
      float flatness=1.-smoothstep(.035,.15,max(slope.x,slope.y));
      vec4 mean=.25*(a+b+d+e);
      // A single extreme sample with four similar neighbours is more
      // likely to be a missed interval than a gap or a bright cloud edge.
      float spread=max(max(a.a,b.a),max(d.a,e.a))-min(min(a.a,b.a),min(d.a,e.a));
      float isolated=smoothstep(spread+.035,spread+.13,abs(c.a-mean.a));
      c=mix(c,mean,max(.68*flatness*(1.-smoothstep(.025,.11,abs(c.a-mean.a))),.56*isolated));
    }
    // The cloud buffer can be coarser than the display. At an open-water
    // horizon sample each side separately, then blend the premultiplied
    // cloud colours at display resolution. Leave land silhouettes alone.
    if (toneSea && limb.w>0.) {
      vec3 edge=oceanEdge();
      float d=edge.z*(pixelAngle*lens.y)/(2.*cloudPixel.y);
      if (abs(d)<1.75) {
        vec2 stepUV=edge.xy*cloudPixel;
        vec2 below=p-stepUV*(1.75+d),above=p+stepUV*(1.75-d);
        if (texture2D(outerBasemap,below).b>.99 && texture2D(outerBasemap,above).a<.5) {
          vec4 hit=texture2D(outerBasemap,p);
          if (hit.a<.5 || hit.b>.99) {
            vec4 water=texture2D(basemap,below),sky=texture2D(basemap,above);
            vec4 resolved=mix(water,sky,skyWeight(edge.z));
            c=mix(resolved,c,smoothstep(1.,1.75,abs(d)));
          }
        }
      }
    }
    gl_FragColor=c;
    return;
  }
  if (kind == 15.) {
    // Round caps join independent line segments without corner gaps.
    float along=uv.x-clamp(uv.x,0.,glyph);
    float d=length(vec2(along,uv.y));
    gl_FragColor=vec4(ink,alpha*clamp(.5+(elapsed-d)/distanceFade,0.,1.));
    return;
  }
  float a = alpha;
  if (all(lessThan(abs(localPoint-innerCenter),innerExtent))) discard;
  if (kind == 20.) {
    gl_FragColor=vec4(ink*texture2D(basemap,uv).rgb,1.);
    return;
  }
  if (kind == 17.) {
    // Wall coordinates are in metres. Fade out fine structure before
    // individual window bays become smaller than a screen pixel.
    vec3 base=ink;
    if (glyph>.5) {
      float nearWall=smoothstep(.45,2.5,gl_FragCoord.w);
      vec2 q=abs(fract(uv/vec2(3.25,3.55))-.5);
      float glass=(1.-smoothstep(.31,.47,q.x))*(1.-smoothstep(.22,.39,q.y));
      base=mix(base,base*vec3(.53,.67,.78),nearWall*.66*glass);
    }
    gl_FragColor=vec4(base,1.);
    return;
  }
  if (kind == 18.) {
    vec3 base=ink;
    float edge=smoothstep(.65,1.,abs(uv.x));
    if (glyph==1.) base=mix(ink,vec3(.88,.86,.77),.7*step(.5,fract(uv.y/13.))*(1.-edge));
    gl_FragColor=vec4(base*(1.-.29*edge),alpha*(1.-.2*edge));
    return;
  }
  if (kind == 11. || kind == 19.) {
    float z=clamp(log2(1.+1./gl_FragCoord.w)/16.,0.,.99999)*255.;
    // Blue is unused by cloud integration. Keep the water mask with depth.
    gl_FragColor=vec4(floor(z)/255.,fract(z),kind==19. ? 0. : glyph,1.);
    return;
  }
  vec3 pigment=ink;
  if (kind == 6.) {
    vec3 glow = elapsed > ${horizontalThreshold} ? tipColors[0] : elapsed < -${horizontalThreshold} ? tipColors[2] : tipColors[1];
    pigment=ink.x>.5 ? vec3(.9,.94,1.) : glow;
  }
  if (kind == 4.) a *= distanceFade;
  if (kind == 6.) a *= glyph;
  if (kind == 1. || kind == 14.) a *= glyph*mix(.68,1.,distanceFade);
  if (kind == 1. || kind == 14.) {
    if (elapsed<0. || elapsed>=1.) discard;
    a *= 1.-smoothstep(.01,1.,elapsed);
    pigment = mix(pigment,vec3(1.),.26*(1.-smoothstep(0.,.16,elapsed)));
    if (kind == 14.) {
      float side=abs(uv.y);
      float core=1.-smoothstep(.16,.53,side);
      float edge=.38*(1.-smoothstep(.42,1.,side));
      pigment=mix(vec3(.025,.07,.13),pigment,core);
      a*=mix(edge,1.,core);
    }
  }
  if (kind == 2. || kind == 4. || kind == 6. || kind == 7.) {
    vec2 xy = gl_PointCoord * 2. - 1.;
    float r = length(xy);
    if (r > 1.) discard;
    if (kind == 2.) a *= (1. - smoothstep(.05,1.,r));
    else if (kind == 6. && ink.x<.5) {
      pigment=mix(pigment,vec3(.03,.08,.14),smoothstep(.66,.80,r));
      a *= 1.-smoothstep(.80,1.,r);
    }
    else if (kind == 6. || kind == 7.) a *= (1. - smoothstep(.6,1.,r));
    else if (glyph == 1. || glyph == 4. || glyph == 5.) {
      if (abs(xy.x + xy.y*.2) > .20 + .18 * gl_PointCoord.y) discard;
    } else if (glyph == 3.) {
      if (min(abs(xy.x), min(abs(.5*xy.x+.866*xy.y),abs(.5*xy.x-.866*xy.y))) > .17) discard;
    } else if (glyph == 6. && abs(xy.x)+abs(xy.y) > 1.) discard;
  }
  if (kind == 9.) {
    float r = length(gl_PointCoord * 2. - 1.);
    if (r >= 1.) discard;
    pigment = mix(pigment,vec3(.06,.09,.13),smoothstep(.62,.78,r));
    a *= 1. - smoothstep(.82,1.,r);
  }
  if (kind == 5.) {
    vec4 local=texture2D(basemap,uv);
    // Reproject only the common area of successive photographs. Units 3
    // and 4 are available until the cloud pass rebinds them separately.
    if (photoMix.x<1.) local=blendPhoto(local,cloudAmount,uv,previousUV,photoMix.x);
    vec3 base=local.rgb;
    float coverage=local.a;
    if (outerUV.x>0.) {
      vec2 parent=outerUV.zw+(uv-.5)*outerUV.xy;
      float edge=max(abs(uv.x-.5),abs(uv.y-.5));
      vec4 wider=texture2D(outerBasemap,parent);
      if (photoMix.y<1.) wider=blendPhoto(wider,overviewForm,parent,previousOuterUV,photoMix.y);
      float blend=smoothstep(.29,.5,edge);
      if (flightPhoto) {
        // Missing pixels have zero alpha. Do not blend a valid photograph
        // toward an empty tile when crossing the boundary between rings.
        if (max(base.r,max(base.g,base.b))<.005) coverage=0.;
        if (max(wider.r,max(wider.g,wider.b))<.005) wider.a=0.;
        if (detailedFlight) {
          // With partial coverage, favour the complete image continuously,
          // including through mip levels and during a tile handoff.
          blend=clamp(blend + max(0.,wider.a-coverage)*(1.-blend)
            - max(0.,coverage-wider.a)*blend,0.,1.);
        } else if (coverage<.98 || wider.a<.98) blend=wider.a>coverage ? 1. : 0.;
        coverage=mix(coverage,wider.a,blend);
      }
      base=mix(base,wider.rgb,blend);
    }
    // Unit 2 holds the coast-based fallback during the terrain pass and
    // the gradient table during the separate cloud pass (eight units total).
    if (flightPhoto) {
      vec3 simple=texture2D(gradients,uv).rgb;
      // Mipmaps average the RGB with transparent black along tile edges.
      float weight=detailedFlight ? smoothstep(0.,.98,coverage) : smoothstep(.01,.1,coverage);
      base=mix(simple,min(base/max(coverage,.01),vec3(1.)),weight);
      if (toneSea) {
        gl_FragColor=vec4(shadeScenery(base),1.);
        return;
      }
    }
    pigment*=base;
  }
  gl_FragColor = vec4(pigment, a);
}`;

const rgb = hex => [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)/255);
const basic = [0,0,0,0];
function add(out, p, color, extra = basic, shape = 0) {
  out.push(...p, ...color, ...extra, shape);
}
function randomSource(n=618937) {
  return () => ((n = (Math.imul(1664525, n) + 1013904223) >>> 0) / 4294967296);
}

// A canvas stays bound to the first context type it acquired. Keep the input
// surface stable, and never reuse a failed or lost context for another attempt.
export function volumeGraphics(input,notify,onLost,onFailure) {
  let disabled=false, initialized=false;
  for (const type of ['webgl2','webgl']) {
    const canvas=document.createElement('canvas');
    canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
    canvas.setAttribute('aria-hidden','true');
    canvas.addEventListener('webglcontextcreationerror',event=>{
      disabled ||= /GL_(?:VENDOR|RENDERER)\s*=\s*Disabled\b/i.test(event.statusMessage);
    });
    let gl;
    function dispose() {
      canvas.removeEventListener('webglcontextlost',lost);
      canvas.remove();
      if (gl && !gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    function lost() {
      canvas.remove();
      onLost(canvas);
    }
    try {
      const antialias=(devicePixelRatio || 1)<2;
      gl=canvas.getContext(type,{alpha:false,antialias});
      if (!gl && antialias && !disabled) gl=canvas.getContext(type,{alpha:false,antialias:false});
      if (!gl || gl.isContextLost()) continue;
      initialized=true;
      const renderer=createRenderer(gl,notify);
      if (renderer && !gl.isContextLost()) {
        canvas.addEventListener('webglcontextlost',lost,{once:true});
        input.after(canvas);
        return {...renderer,canvas,dispose,ready:()=>!gl.isContextLost() && gl.getError()===gl.NO_ERROR};
      }
    } catch (error) {
      console.warn('3D Viewer: WebGL initialization failed',type,error.name);
    }
    dispose();
  }
  onFailure(initialized ? 'shader' : disabled ? 'disabled' : 'context');
  return null;
}

function createRenderer(gl,notify) {
  const canvas=gl.canvas;
  function link() {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader,source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) {
        console.warn('3D Viewer: shader compilation failed',gl.getShaderInfoLog(shader));
        gl.deleteShader(shader);
        gl.deleteProgram(program);
        return null;
      }
      gl.attachShader(program,shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) {
      console.warn('3D Viewer: program link failed',gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return null;
    }
    return program;
  }
  const program=link();
  if (!program) return null;
  gl.useProgram(program);
  const attrs = ['position','color','extra','symbol'].map(k => gl.getAttribLocation(program,k));
  const ribbonAttrs=[...attrs,...['destination','endInk','corner'].map(k=>gl.getAttribLocation(program,k))];
  const pixelSize=gl.getUniformLocation(program,'windPixel');
  const linePixel=gl.getUniformLocation(program,'linePixel');
  const angle=gl.drawArraysInstanced ? null : gl.getExtension('ANGLE_instanced_arrays');
  const instanced=gl.drawArraysInstanced || angle;
  const corners=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,corners);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([0,-1,0,1,1,-1,1,1]),gl.STATIC_DRAW);
  let groundReady=false;
  const lineBuffers=new Map();
  const lineCorners=[0,-1,0,1,1,-1,1,-1,0,1,1,1];
  function releaseGroundLines(layer) {
    const batch=lineBuffers.get(layer);
    if (!batch) return;
    gl.deleteBuffer(batch.buffer);
    lineBuffers.delete(layer);
  }
  function drawGroundLines(segments,color,width,opacity,view,layer) {
    if (!groundReady || !segments?.length || !(width>0 && opacity>0)) return;
    const count=segments.length/6;
    const start=attrs[0], end=ribbonAttrs[4], corner=ribbonAttrs[6];
    const divisor=(i,n)=>angle ? angle.vertexAttribDivisorANGLE(i,n) : gl.vertexAttribDivisor(i,n);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1f(uniforms.kind,15);
    gl.uniform2f(uniforms.clip,view.distance,view.near);
    gl.uniform3f(linePixel,2/canvas.clientWidth,-2/canvas.clientHeight,canvas.clientWidth/canvas.width);
    for (const i of attrs) gl.disableVertexAttribArray(i);
    // Each overlay produces a new array only when its projection changes.
    // Keep both layers resident while weather and stroke styles animate.
    let batch=lineBuffers.get(layer);
    if (!batch) {
      batch={buffer:gl.createBuffer()};
      lineBuffers.set(layer,batch);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,batch.buffer);
    if (batch.segments!==segments) {
      let vertices=segments;
      if (!instanced) {
        // WebGL 1 without ANGLE_instanced_arrays still needs wide strokes.
        vertices=new Float32Array(count*48);
        let at=0;
        for (let i=0;i<segments.length;i+=6) {
          for (let j=0;j<12;j+=2) {
            for (let k=0;k<6;k++) vertices[at++]=segments[i+k];
            vertices[at++]=lineCorners[j];
            vertices[at++]=lineCorners[j+1];
          }
        }
      }
      gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STREAM_DRAW);
      batch.segments=segments;
    }
    if (instanced) { divisor(start,1); divisor(end,1); }
    const stride=instanced ? 24 : 32;
    gl.enableVertexAttribArray(start);
    gl.enableVertexAttribArray(end);
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(start,3,gl.FLOAT,false,stride,0);
    gl.vertexAttribPointer(end,3,gl.FLOAT,false,stride,12);
    if (instanced) gl.bindBuffer(gl.ARRAY_BUFFER,corners);
    gl.vertexAttribPointer(corner,2,gl.FLOAT,false,instanced?0:32,instanced?0:24);
    function stroke(size,r,g,b,a) {
      gl.vertexAttrib3f(attrs[1],r,g,b);
      gl.uniform1f(uniforms.pixels,size);
      gl.uniform1f(uniforms.alpha,opacity*a);
      if (!instanced) gl.drawArrays(gl.TRIANGLES,0,count*6);
      else if (angle) angle.drawArraysInstancedANGLE(gl.TRIANGLE_STRIP,0,4,count);
      else gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,count);
    }
    const [r,g,b]=rgb(color);
    if (.2126*r+.7152*g+.0722*b<128/255) stroke(width+1.5,1,1,1,133/255);
    else stroke(width+1.5,16/255,25/255,33/255,166/255);
    stroke(width,r,g,b,1);
    if (instanced) { divisor(start,0); divisor(end,0); }
    gl.disableVertexAttribArray(start);
    gl.disableVertexAttribArray(end);
    gl.disableVertexAttribArray(corner);
  }
  function drawRibbons(batch,opacity,width,height) {
    const divisor=(index,n)=>angle ? angle.vertexAttribDivisorANGLE(index,n) : gl.vertexAttribDivisor(index,n);
    gl.uniform1f(uniforms.kind,14);
    gl.uniform1f(uniforms.alpha,opacity);
    gl.uniform2f(pixelSize,2.8/width,2.8/height);
    gl.bindBuffer(gl.ARRAY_BUFFER,batch.buffer);
    const offsets=[0,3,6,7,windDrawStride,windDrawStride+3];
    const sizes=[3,3,1,1,3,4];
    for (let i=0;i<offsets.length;i++) {
      const index=ribbonAttrs[i];
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index,sizes[i],gl.FLOAT,false,windDrawStride*8,offsets[i]*4);
      divisor(index,1);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,corners);
    const corner=ribbonAttrs[6];
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner,2,gl.FLOAT,false,0,0);
    if (angle) angle.drawArraysInstancedANGLE(gl.TRIANGLE_STRIP,0,4,batch.count/2);
    else gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,batch.count/2);
    for (const index of ribbonAttrs) {
      divisor(index,0);
      gl.disableVertexAttribArray(index);
    }
  }
  const uniforms = Object.fromEntries(['landscape','limb','shadowAmount','pixelAngle','eyeHeightKm','terrainRemaining','detailedFlight','toneSea','photoMix','previousUV','previousOuterUV',
    'camera','originDelta','radiansPerKm','meridian','innerCenter','innerExtent','clip','lens','kind','clock','rainReach','tipColors','pixels','alpha','extent','basemap','outerBasemap','outerUV','flightPhoto','sun','solarLight','focusHeight','worldUV','bakeBox','bakeHeight','sunWorld','gradients','cloudAmount','overviewForm','overviewOptics','cloudWeather','overviewMotifs','layerUV','amountUV','formUV','profileSize','cloudPixel']
    .map(k => [k,gl.getUniformLocation(program,k)]));
  let directionsTexture,previousTips;
  function bindGradients() {
    gl.activeTexture(gl.TEXTURE2);
    if (!directionsTexture) {
      const {pixels,size}=gradientDirections();
      directionsTexture=gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D,directionsTexture);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,size,size,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    } else gl.bindTexture(gl.TEXTURE_2D,directionsTexture);
    gl.uniform1i(uniforms.gradients,2);
    gl.activeTexture(gl.TEXTURE0);
  }
  let currentOverview,profileTexture,shadowTexture;
  const atmosphereTextures=[];
  let uploading=false;
  function bindOverview(overview,flight=false) {
    if (overview!==currentOverview) {
      field.clear();
      cloudKey=null;
      notify('');
      currentOverview=overview;
      if (shadowTexture) { gl.deleteTexture(shadowTexture); shadowTexture=null; }
      while (atmosphereTextures.length) gl.deleteTexture(atmosphereTextures.pop());
      profileTexture=null;
      uploading=!!overview;
    }
    if (!uploading) return false;
    const {grid,styleGrid}=overview;
    const space=overview.space ??= cloudSpace(overview);
    const atlas=[0,0,0,0,styleGrid[4]*8,styleGrid[5]*8];
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    const images=[
      [0,'basemap',gl.RGBA,atlas,overview.volume],
      [3,'cloudAmount',gl.RGBA,grid,overview.guide],
      [4,'overviewForm',gl.RGBA,atlas,overview.shape],
      [5,'overviewOptics',gl.RGBA,atlas,overview.bounds],
      [6,'cloudWeather',gl.RGBA,atlas,overview.weather],
      [7,'overviewMotifs',gl.RGBA,[0,0,0,0,space.width,space.height],space.pixels],
      [1,'outerBasemap',gl.RGBA,overview.fieldGrid,overview.detail],
    ];
    // Upload one atlas per flight frame. Publish only the complete set
    // to the cloud shader and discard any superseded set on time change.
    do {
      const [unit,name,format,dims,pixels]=images[atmosphereTextures.length];
      const texture=gl.createTexture(); atmosphereTextures.push(texture);
      if (unit===0) profileTexture=texture;
      gl.activeTexture(gl.TEXTURE0+unit);
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texImage2D(gl.TEXTURE_2D,0,format,dims[4],dims[5],0,format,gl.UNSIGNED_BYTE,pixels);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.uniform1i(uniforms[name],unit);
      uploading=atmosphereTextures.length<images.length;
    } while (uploading && !flight);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);
    gl.activeTexture(gl.TEXTURE0);
    if (uploading) return true;
    // The seven textures now own all the pixels for this forecast. Preserve
    // the small shadow grid for later sunlight changes, including night to day.
    // A lost context rebuilds from the native inputs, never from a partial upload.
    overview.shadow ??= opticalLayers(overview);
    overview.afterUpload?.();
    overview.volume=overview.shape=overview.bounds=overview.weather=null;
    overview.bases=overview.space=overview.detail=overview.guide=null;
    overview.amount=overview.cuts=overview.cirrus=overview.streets=overview.motifs=null;
    const [west,south,dx,dy,nx,ny]=styleGrid;
    gl.uniform4f(uniforms.worldUV,(west-.5*dx-135)*91,(south-.5*dy-36)*KM_LAT,dx*nx*91,dy*ny*KM_LAT);
    gl.uniform2f(uniforms.profileSize,styleGrid[4],styleGrid[5]);
    const [x0,y0,sx,sy,w,h]=overview.fieldGrid;
    gl.uniform4f(uniforms.layerUV,(.5+(west-.5*dx-x0)/sx)/w,(.5+(south-.5*dy-y0)/sy)/h,
      dx*nx/(sx*w),dy*ny/(sy*h));
  }
  function geographicUV(uniform,[west,south,dx,dy,nx,ny]) {
    gl.uniform4f(uniform,(.5-west/dx)/nx,(.5-south/dy)/ny,1/(nx*dx),1/(ny*dy));
  }
  function bindCloudShadow(overview,style,sun) {
    const {styleGrid,grid}=overview;
    gl.activeTexture(gl.TEXTURE5);
    if (!shadowTexture) {
      shadowTexture=gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D,shadowTexture);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,styleGrid[4],styleGrid[5],0,gl.RGBA,gl.UNSIGNED_BYTE,overview.shadow);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    } else gl.bindTexture(gl.TEXTURE_2D,shadowTexture);
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D,atmosphereTextures[1]);
    gl.uniform1i(uniforms.overviewOptics,5);
    gl.uniform1i(uniforms.cloudWeather,6);
    geographicUV(uniforms.formUV,styleGrid);
    geographicUV(uniforms.amountUV,grid);
    gl.uniform1f(uniforms.shadowAmount,clamp(sun[2]*7,0,1)*clamp(style.opacity*style.density,0,1));
    gl.activeTexture(gl.TEXTURE0);
  }
  // Only current entries can be drawn. After a recenter, reclaim storage by
  // band and layer, never pixels or geometry from the previous location.
  let textures=new Map(), spareTextures=new Map();
  let buffers=new Map(), spareBuffers=new Map();
  const wideIndices=gl.texStorage2D || gl.getExtension('OES_element_index_uint');
  const maxTextureSize=gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const plateau=[];
  const pendingMaps=new Map();
  let smallMap;
  function prepareSimpleMap(band) {
    const key='coast-'+band.index;
    if (textures.get(key)?.source!==band.fallback) {
      if (!smallMap) {
        smallMap=document.createElement('canvas');
        smallMap.width=smallMap.height=256;
        smallMap.getContext('2d').globalCompositeOperation='copy';
      }
      smallMap.getContext('2d').drawImage(band.fallback,0,0,256,256);
      // All coast bands share this scratch canvas. Copy each one now.
      uploadMap(smallMap,key);
      textures.get(key).source=band.fallback;
    }
  }
  const anisotropy=gl.getExtension('EXT_texture_filter_anisotropic');
  const maxAnisotropy=anisotropy && Math.min(8,gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT));
  function setBasemap(image, band=0, changes) {
    // Tile, pressure and style updates can coalesce while the GPU is busy.
    // A mutable canvas may change even when its identity stays the same.
    const pending=pendingMaps.get(band);
    const partial=gl.texStorage2D && changes?.length && textures.get(band)?.source===image
      && (!pending || (pending.image===image && pending.rect));
    let rect=null;
    if (partial && changes.every(Boolean)) {
      let x=image.width,y=image.height,right=0,bottom=0;
      for (const r of pending ? [...changes,pending.rect] : changes) {
        x=Math.min(x,r.x); y=Math.min(y,r.y);
        right=Math.max(right,r.x+r.width); bottom=Math.max(bottom,r.y+r.height);
      }
      const width=right-x,height=bottom-y;
      if (width*height<image.width*image.height*.8) rect={x,y,width,height};
    }
    pendingMaps.set(band,{image,rect,tiles:!!changes?.length});
  }
  function endFade(slot,release=false) {
    if (release && slot.previous) {
      gl.deleteTexture(slot.previous);
      slot.previous=null;
    }
    slot.mix=1;
  }
  function uploadMap(image,band,rect,map=null) {
    let slot=textures.get(band) ?? spareTextures.get(band);
    spareTextures.delete(band);
    const old=slot?.map;
    const previous=map && old && slot.width===image.width && slot.height===image.height ? slot.texture : null;
    const changed=rect;
    if (previous) {
      // Ping-pong the two textures. The back one is one update behind, so
      // refresh the union of the last two dirty rectangles before blending.
      const last=slot.changed;
      if (slot.previous && rect && last) {
        const x=Math.min(last.x,rect.x),y=Math.min(last.y,rect.y);
        rect={x,y,width:Math.max(last.x+last.width,rect.x+rect.width)-x,
          height:Math.max(last.y+last.height,rect.y+rect.height)-y};
      } else rect=null;
      if (slot.previous) slot.texture=slot.previous;
      else slot=null;
    } else if (slot) {
      endFade(slot,true);
    }
    const fresh=!slot;
    if (fresh) slot={texture:gl.createTexture()};
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,slot.texture);
    // Unlike map canvases, building atlases can have arbitrary dimensions.
    const mip=!!gl.texStorage2D || !(image.width & (image.width-1) || image.height & (image.height-1));
    if (fresh || slot.mip!==mip) {
      slot.mip=mip;
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      if (anisotropy) gl.texParameterf(gl.TEXTURE_2D,anisotropy.TEXTURE_MAX_ANISOTROPY_EXT,maxAnisotropy);
    }
    if (rect) {
      // WebGL 2 accepts a subrectangle of a canvas directly. Reset the
      // source offset before uploading a different map or cloud texture.
      const {x,y,width,height}=rect;
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS,x);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS,y);
      try {
        gl.texSubImage2D(gl.TEXTURE_2D,0,x,y,width,height,gl.RGBA,gl.UNSIGNED_BYTE,image);
      } finally {
        gl.pixelStorei(gl.UNPACK_SKIP_PIXELS,0);
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS,0);
      }
    } else if (slot.width===image.width && slot.height===image.height) {
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,image);
    } else {
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
      slot.width=image.width;
      slot.height=image.height;
    }
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    slot.source=image;
    slot.map=map;
    slot.changed=changed;
    if (previous) {
      const [x,y]=old.pixel(map.coordinates([0,0]));
      const [u,v]=old.pixel(map.coordinates([map.width,map.height]));
      slot.previousUV=[(u-x)/old.width,(v-y)/old.height,x/old.width,y/old.height];
      slot.previous=previous;
      slot.started=performance.now();
      slot.mix=0;
    }
    textures.set(band,slot);
  }
  function releaseBatch(batch) {
    gl.deleteBuffer(batch.buffer);
    if (batch.indices) gl.deleteBuffer(batch.indices);
  }
  function releaseSpares() {
    for (const batch of spareBuffers.values()) releaseBatch(batch);
    spareBuffers.clear();
    for (const slot of spareTextures.values()) {
      endFade(slot,true);
      gl.deleteTexture(slot.texture);
    }
    spareTextures.clear();
  }
  // Cache cloud radiance independently of the animated wind overlay. The two
  // offscreen images hold the opaque scene distance and premultiplied cloud.
  const screenTriangle=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,screenTriangle);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  let imageTarget, cloudKey, terrainRevision=0;
  const scheduler=cloudScheduler(gl);
  const field=cloudProjection(gl,screenTriangle);
  if (!field) {
    console.warn('3D Viewer: cloud program initialization failed');
    gl.deleteProgram(program);
    return null;
  }
  function disposeTarget(target) {
    if (!target) return;
    gl.deleteTexture(target.range); gl.deleteTexture(target.cloud);
    gl.deleteRenderbuffer(target.depth); gl.deleteFramebuffer(target.frame);
  }
  function cloudTarget(target,width,height) {
    if (target?.width===width && target.height===height) return target;
    disposeTarget(target);
    function image(filter) {
      const texture=gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,filter);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,filter);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      return texture;
    }
    gl.activeTexture(gl.TEXTURE0);
    const depth=gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
    gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,width,height);
    return {
      width,height,range:image(gl.NEAREST),cloud:image(gl.LINEAR),frame:gl.createFramebuffer(),depth,
    };
  }
  function scaledTarget(target,width,height,budget,cloudScale,canvasScale) {
    // Both scales refer to the original resolution. Avoid a double
    // reduction when a small canvas already fits the cloud pixel budget.
    const scale=Math.min(1/canvasScale,Math.sqrt(budget/(width*height)))*cloudScale;
    return cloudTarget(target,Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale)));
  }
  function drawScreen(kind,opacity=1) {
    for (const attr of attrs) gl.disableVertexAttribArray(attr);
    gl.bindBuffer(gl.ARRAY_BUFFER,screenTriangle);
    gl.enableVertexAttribArray(attrs[0]);
    gl.vertexAttribPointer(attrs[0],2,gl.FLOAT,false,0,0);
    gl.uniform1f(uniforms.kind,kind); gl.uniform1f(uniforms.alpha,opacity);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
  function clear(close=false) {
    groundReady=false;
    plateau.length=0;
    pendingMaps.clear();
    // A second clear can arrive before the next draw. Keep at most one
    // generation of spares, including when a forecast load is cancelled.
    releaseSpares();
    [buffers,spareBuffers]=[spareBuffers,buffers];
    [textures,spareTextures]=[spareTextures,textures];
    if (close) for (const layer of lineBuffers.keys()) releaseGroundLines(layer);
    cloudKey=null;
    notify('');
    if (close) {
      canvas.width=canvas.height=1;
      disposeTarget(imageTarget);
      imageTarget=null;
      scheduler.reset();
      if (directionsTexture) gl.deleteTexture(directionsTexture);
      directionsTexture=null;
      bindOverview(null);
      releaseSpares();
      smallMap=null;
    }
  }
  function upload(layer, vertices, mode, band=0, indices=null) {
    if (layer==='terrain' || layer==='buildings') terrainRevision++;
    const name=band+'/'+layer;
    const dynamic=layer==='windMotion' || layer==='wind';
    const data=vertices instanceof Float32Array ? vertices : new Float32Array(vertices);
    const batch=buffers.get(name) ?? spareBuffers.get(name) ?? {buffer:gl.createBuffer()};
    spareBuffers.delete(name);
    batch.mode=gl[mode];
    batch.stride=layer==='wind' ? windDrawStride : 11;
    batch.count=indices ? indices.length : data.length/batch.stride;
    if (indices) {
      batch.indexType=indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
      batch.indices ??=gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,batch.indices);
      if (batch.indexBytes===indices.byteLength && indices.length) {
        gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER,0,indices);
      } else {
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
        batch.indexBytes=indices.byteLength;
      }
    } else if (batch.indices) {
      gl.deleteBuffer(batch.indices);
      batch.indices=null;
      batch.indexBytes=0;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,batch.buffer);
    if (dynamic) {
      if (!batch.capacity || batch.capacity<data.byteLength) {
        // A visible prefix may be tiny compared with the entire history.
        // Grow geometrically with actual submissions, never reserve the
        // maximum possible trajectory budget on a mobile GPU.
        batch.capacity=Math.max(4096,2**Math.ceil(Math.log2(Math.max(1,data.byteLength))));
        gl.bufferData(gl.ARRAY_BUFFER,batch.capacity,gl.DYNAMIC_DRAW);
      }
      if (data.length) gl.bufferSubData(gl.ARRAY_BUFFER,0,data);
    } else if (batch.capacity===data.byteLength && data.length) {
      gl.bufferSubData(gl.ARRAY_BUFFER,0,data);
    } else {
      gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
      batch.capacity=data.byteLength;
    }
    buffers.set(name,batch);
  }
  function setPlateau(parts) {
    if (!parts.length && !plateau.length) return;
    terrainRevision++;
    // Reuse buffers by draw slot and immutable atlases by ImageBitmap.
    // Terrain recentering changes the projected vertices but not the photos.
    const needed=new Set(parts.map(p=>p.texture));
    for (let i=0;i<plateau.length;i++) {
      const {name,image}=plateau[i];
      if (i>=parts.length) {
        releaseBatch(buffers.get('0/'+name));
        buffers.delete('0/'+name);
      }
      if (textures.has(image) && !needed.has(image)) {
        gl.deleteTexture(textures.get(image).texture);
        textures.delete(image);
      }
    }
    plateau.length=0;
    for (const part of parts) {
      let {vertices,indices}=part;
      if (!wideIndices && indices instanceof Uint32Array) {
        // Old WebGL 1 drivers may support only 16-bit element indices.
        if (vertices.length<=65536*11) indices=new Uint16Array(indices);
        else {
          const expanded=new Float32Array(indices.length*11);
          for (let i=0;i<indices.length;i++) {
            const k=indices[i]*11;
            for (let j=0;j<11;j++) expanded[i*11+j]=vertices[k+j];
          }
          vertices=expanded;
          indices=null;
        }
      }
      const name='plateau'+plateau.length;
      upload(name,vertices,'TRIANGLES',0,indices);
      const image=part.texture;
      if (image?.width && image.height && Math.max(image.width,image.height)<=maxTextureSize && !textures.has(image)) {
        if (spareTextures.has(image)) {
          textures.set(image,spareTextures.get(image));
          spareTextures.delete(image);
        } else uploadMap(image,image);
      }
      plateau.push({name,image});
    }
  }
  function render(view, grid, layers, clock, bands, overview, flightPhoto=false, staggerUploads=false, lightQuality=false, windGrid=null,
      detailed=false,pressure=false,maxPixelRatio=2,fastMotion=false) {
    groundReady=false;
    if (scheduler.busy()) return true;
    // Pace uploads immediately, but begin each flight at the selected
    // resolution. Preserve native terrain through the first high-detail step.
    const paced=staggerUploads || fastMotion;
    const scale=scheduler.motionScale(paced && !lightQuality && grid && bands?.length,detailed,staggerUploads);
    const cloudScale=lightQuality ? .7 : scale;
    const canvasScale=Math.min(1,scale+.08);
    const nativeRatio=Math.min(devicePixelRatio || 1,maxPixelRatio);
    const ratio=lightQuality && fastMotion ? Math.min(1.25,nativeRatio*.82) : nativeRatio*canvasScale;
    const width = Math.max(1,Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1,Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    gl.viewport(0,0,width,height);
    const daylight=view?.sun ? clamp((view.sun[2]+.12)*3,0,1) : 0;
    gl.clearColor(.044+.19*daylight,.074+.30*daylight,.108+.38*daylight,1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const pendingClouds=bindOverview(overview,paced);
    if (!grid || !bands?.length) {
      releaseSpares();
      return;
    }
    // Finish all uploads before sampling any band. No mipmap work for
    // superseded frames, and no interleaved canvas copies during drawing.
    // A new footprint must never sample imagery from the previous location.
    // Subsequent tile deliveries can be spread across flight frames.
    const fade=detailed && flightPhoto && !pressure;
    let uploaded=false,blending=false;
    const now=performance.now();
    for (const slot of textures.values()) {
      if (!slot.previous || slot.mix===1) continue;
      const t=(now-slot.started)/320;
      if (t>=1 || !fade) endFade(slot,!fade);
      else { slot.mix=t*t*(3-2*t); blending=true; }
    }
    for (const [band,{image,rect,tiles}] of pendingMaps) {
      const old=textures.get(band);
      if (old?.source===image && ((paced && uploaded) || (tiles && old.mix<1))) continue;
      uploadMap(image,band,rect,fade ? bands[band].map : null);
      if (textures.get(band).mix<1) blending=true;
      pendingMaps.delete(band);
      uploaded=true;
    }
    if (flightPhoto) {
      for (const band of bands) prepareSimpleMap(band);
      gl.uniform1i(uniforms.gradients,2);
    }
    if (spareBuffers.size || spareTextures.size) releaseSpares();
    const cloudRange=layers.clouds.range || 0;
    if (!layers.clouds.on || !layers.clouds.opacity || !overview?.volumeTop) notify('');
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    const rad=Math.PI/180;
    function projection(v) {
      gl.uniform3fv(uniforms.sun,v.sun ?? [0,0,1]);
      gl.uniform1f(uniforms.solarLight,v.sun ? 1 : 0);
      gl.uniform1f(uniforms.focusHeight,v.focusHeight);
      gl.uniform4f(uniforms.camera,v.yaw,v.pitch,v.radius,v.exaggeration);
      gl.uniform2f(uniforms.meridian,Math.sin(v.lat*rad),Math.cos(v.lat*rad));
      gl.uniform2f(uniforms.lens,v.lens*height/width,v.lens);
      gl.uniform2f(uniforms.clip,v.distance,v.near);
    }
    projection(view);
    gl.uniform1f(uniforms.shadowAmount,0);
    gl.uniform1i(uniforms.flightPhoto,flightPhoto ? 1 : 0);
    gl.uniform1i(uniforms.detailedFlight,detailed ? 1 : 0);
    gl.uniform1i(uniforms.toneSea,fade ? 1 : 0);
    gl.uniform2f(uniforms.photoMix,1,1);
    if (fade) {
      gl.uniform1i(uniforms.cloudAmount,3);
      gl.uniform1i(uniforms.overviewForm,4);
      gl.uniform1f(uniforms.pixelAngle,2/(height*view.lens));
      gl.uniform4f(uniforms.landscape,(view.lon-135)*KM_LAT,(view.lat-36)*KM_LAT,Math.cos(view.lat*rad),view.waterTime || 0);
      if (layers.clouds.on && layers.clouds.opacity>0 && layers.clouds.density>0 &&
          !pendingClouds && overview?.volumeTop>0 && view.sun?.[2]>0) bindCloudShadow(overview,layers.clouds,view.sun);
    }
    let activeBand=0;
    function selectBand(band, terrain = false, g=band.grid) {
      activeBand=band.index;
      if (terrain) gl.uniform1f(uniforms.terrainRemaining,band.remaining || 0);
      gl.uniform2f(uniforms.originDelta,(g.lon-view.lon)*rad,(g.lat-view.lat)*rad);
      gl.uniform2f(uniforms.radiansPerKm,rad/g.kx,rad/KM_LAT);
      gl.uniform2f(uniforms.extent,g.step*(g.nx-1),g.step*(g.ny-1));
      const previous=band.rainReach ? null : bands[band.index-1]?.grid;
      const cutout=Boolean(previous);
      gl.uniform2f(uniforms.innerCenter,cutout ? (previous.lon-g.lon)*g.kx : 0,cutout ? (previous.lat-g.lat)*KM_LAT : 0);
      // Overlap terrain at resolution boundaries so no vertical wall is needed.
      const edge = terrain ? .98 : 1;
      gl.uniform2f(uniforms.innerExtent,cutout ? edge*previous.step*(previous.nx-1)*.5*g.kx/previous.kx : 0,
        cutout ? edge*previous.step*(previous.ny-1)*.5 : 0);
    }
    gl.uniform1f(uniforms.clock,clock);
    if (previousTips!==layers.wind.tipColors) {
      previousTips=layers.wind.tipColors;
      gl.uniform3fv(uniforms.tipColors,previousTips.flatMap(rgb));
    }
    const draw = (name,kind,alpha,pixels=1) => {
      const batch = buffers.get(activeBand+'/'+name);
      if (!batch?.count || !alpha) return;
      if (kind===1 && instanced) return drawRibbons(batch,alpha,canvas.clientWidth,canvas.clientHeight);
      gl.bindBuffer(gl.ARRAY_BUFFER,batch.buffer);
      // The non-instanced WebGL 1 path uses the same compact trail layout.
      const sizes=kind===1 ? [3,3,1,1] : [3,3,4,1];
      const offsets=[0,12,24,(batch.stride-1)*4];
      sizes.forEach((size,i) => {
        gl.enableVertexAttribArray(attrs[i]);
        gl.vertexAttribPointer(attrs[i],size,gl.FLOAT,false,batch.stride*4,offsets[i]);
      });
      gl.uniform1f(uniforms.kind,kind);
      gl.uniform1f(uniforms.alpha,alpha);
      gl.uniform1f(uniforms.pixels,pixels * ratio);
      if (batch.indices) {
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,batch.indices);
        gl.drawElements(batch.mode,batch.count,batch.indexType,0);
      } else gl.drawArrays(batch.mode,0,batch.count);
    };
    selectBand(bands[0]);
    if (detailed) {
      const eyeHeight=view.distance ? cameraPosition(view).altitude : view.focusHeight;
      gl.uniform1f(uniforms.eyeHeightKm,eyeHeight*.001);
      if (fade) {
        // In camera coordinates the eye lies directly behind the focus.
        // Use the same vertical exaggeration and radius as project().
        const h=Math.max(0,eyeHeight*view.exaggeration*.001);
        const r=earthRadius+h,focus=earthRadius+view.focusHeight*view.exaggeration*.001;
        const tangent=Math.sqrt(h*(2*earthRadius+h));
        gl.uniform4f(uniforms.limb,(-focus*Math.sin(view.pitch)-view.distance)/r,
          focus*Math.cos(view.pitch)/r,tangent/r,tangent);
      }
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      drawScreen(16);
      gl.depthMask(true);
      gl.enable(gl.DEPTH_TEST);
    } else if (view.sun?.[2]>0) {
      gl.depthMask(false);
      draw('sun',7,1,Math.max(3,canvas.clientHeight*.0125));
      gl.depthMask(true);
    }
    gl.enable(gl.POLYGON_OFFSET_FILL);
    // The terrain is opaque. In dense flight meshes draw near first so the
    // depth test can reject distant slopes, and skip their hidden backs.
    gl.depthFunc(gl.LEQUAL);
    if (detailed) { gl.disable(gl.BLEND); gl.enable(gl.CULL_FACE); }
    for (let pass=0;pass<bands.length;pass++) {
      const i=detailed ? pass : bands.length-1-pass;
      selectBand(bands[i],true);
      gl.polygonOffset(2+i*2,2+i*2);
      const g=bands[i].grid, outer=bands[i+1]?.grid;
      if (fade) {
        const local=textures.get(i),parent=textures.get(outer ? i+1 : i);
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D,local.previous ?? local.texture);
        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_2D,parent.previous ?? parent.texture);
        gl.uniform2f(uniforms.photoMix,local.mix ?? 1,parent.mix ?? 1);
        if (local.mix<1) gl.uniform4fv(uniforms.previousUV,local.previousUV);
        if (parent.mix<1) gl.uniform4fv(uniforms.previousOuterUV,parent.previousUV);
      }
      if (flightPhoto) {
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D,textures.get('coast-'+i).texture);
      }
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D,textures.get(outer ? i+1 : i)?.texture ?? null);
      gl.uniform1i(uniforms.outerBasemap,1);
      if (outer) {
        const width=outer.step*(outer.nx-1),height=outer.step*(outer.ny-1);
        gl.uniform4f(uniforms.outerUV,g.step*(g.nx-1)*outer.kx/g.kx/width,g.step*(g.ny-1)/height,
          .5+(g.lon-outer.lon)*outer.kx/width,.5-(g.lat-outer.lat)*KM_LAT/height);
      } else gl.uniform4f(uniforms.outerUV,0,0,0,0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D,textures.get(i)?.texture ?? null);
      draw('terrain',5,1);
    }
    if (detailed) { gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); }
    selectBand(bands[0]);
    gl.polygonOffset(-1,-1);
    gl.depthMask(false);
    draw('ways',18,.76);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.depthMask(true);
    draw('buildings',17,1);
    for (const {name,image} of plateau) {
      const atlas=textures.get(image);
      if (atlas) gl.bindTexture(gl.TEXTURE_2D,atlas.texture);
      draw(name,atlas ? 20 : 17,1);
    }
    gl.depthMask(false);
    let refiningClouds=pendingClouds;
    function drawAtmosphere() {
      const style=layers.clouds;
      const top=Math.min(24,overview.volumeTop/1000+.65);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      refiningClouds=field.prepare(view,overview,scheduler,(reference,box)=>{
        bindGradients();
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D,atmosphereTextures[6]);
        for (let unit=3;unit<=7;unit++) {
          gl.activeTexture(gl.TEXTURE0+unit);
          gl.bindTexture(gl.TEXTURE_2D,atmosphereTextures[unit-2]);
        }
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D,profileTexture);
        geographicUV(uniforms.amountUV,overview.grid);
        geographicUV(uniforms.formUV,overview.styleGrid);
        gl.uniform4fv(uniforms.bakeBox,box);
        // Rotate local east/north/up to a fixed Earth-centred direction.
        const [east,north,up]=reference.sun;
        const lon=reference.lon*rad, lat=reference.lat*rad;
        const a=up*Math.cos(lat)-north*Math.sin(lat);
        gl.uniform3f(uniforms.sunWorld,a*Math.cos(lon)-east*Math.sin(lon),
          a*Math.sin(lon)+east*Math.cos(lon),up*Math.sin(lat)+north*Math.cos(lat));
      },(f,kernel)=>{
        gl.uniform1f(uniforms.bakeHeight,kernel ? -2-f : (top+.5)*f*(.28+.72*f)-.5);
        drawScreen(12);
      },paced);
      gl.viewport(0,0,width,height);
      if (refiningClouds) cloudKey=null;
      gl.enable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      if (!field.ready()) {
        notify('雲の立体データを準備中');
        return;
      }
      notify('');
      const light=view.sun ? (.48+.52*daylight)*(.71+.29*Math.sqrt(Math.max(0,view.sun[2]))) : 1;
      const key=[terrainRevision,detailed && bands.map(b=>b.remaining).join(','),width,height,view.lon,view.lat,view.pitch,view.yaw,
        view.focusHeight,view.distance,view.near,view.lens,view.exaggeration,style.density,style.opacity,cloudRange,light,cloudScale,canvasScale].join('/');
      if (cloudKey!==key) {
        const budget=gl.texStorage3D ? (detailed ? 1080000 : 740000) : 360000;
        const image=imageTarget=scaledTarget(imageTarget,width,height,budget,cloudScale,canvasScale);
        image.aspect=height/width;
        gl.bindFramebuffer(gl.FRAMEBUFFER,image.frame);
        gl.viewport(0,0,image.width,image.height);
        gl.disable(gl.BLEND);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,image.depth);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,image.range,0);
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
        gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        // Draw the opaque terrain into the distance image. The atmosphere ray
        // then stops at the terrain surface or exits into sky.
        for (const unit of [0,1]) {
          gl.activeTexture(gl.TEXTURE0+unit);
          gl.bindTexture(gl.TEXTURE_2D,textures.get(0)?.texture ?? null);
        }
        if (detailed) gl.enable(gl.CULL_FACE);
        for (let i=bands.length-1;i>=0;i--) {
          selectBand(bands[i],true); draw('terrain',11,1);
        }
        if (detailed) gl.disable(gl.CULL_FACE);
        selectBand(bands[0]);
        draw('buildings',19,1);
        for (const {name} of plateau) draw(name,19,1);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,image.cloud,0);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,null);
        gl.disable(gl.DEPTH_TEST);
        gl.depthMask(false);
        for (const attr of attrs) gl.disableVertexAttribArray(attr);
        if (!refiningClouds) scheduler.begin(null,image.width*image.height);
        field.draw(view,image,style,top,light,program,atmosphereTextures[1],atmosphereTextures[2],atmosphereTextures[5],detailed);
        if (!refiningClouds) scheduler.end();
        gl.bindFramebuffer(gl.FRAMEBUFFER,null);
        gl.viewport(0,0,width,height);
        if (!refiningClouds) cloudKey=key;
      }
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      if (fade) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D,imageTarget.range);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D,imageTarget.cloud);
      gl.uniform2f(uniforms.cloudPixel,1/imageTarget.width,1/imageTarget.height);
      drawScreen(13);
      gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.DEPTH_TEST);
    }
    for (const layer of ['freezing','wet','clouds','wind','rain','windMotion']) {
      const style=layers[layer==='windMotion' ? 'wind' : layer];
      if (!style?.on || (layer==='windMotion' && !style.verticalFlow)) continue;
      if (layer==='clouds') {
        if (style.opacity>0 && overview?.volumeTop>0) {
          if (pendingClouds) notify('雲の立体データを準備中');
          else drawAtmosphere();
        }
        continue;
      }
      gl.uniform1f(uniforms.clock,clock);
      const slices=layer==='rain' && style.flight ? style.flight.bands : bands;
      for (let i=slices.length-1;i>=0;i--) {
        const band=slices[i];
        if (!band.weather) continue;
        const windOrigin=windGrid && (layer==='wind' || layer==='windMotion') && i===0;
        selectBand(band,false,windOrigin ? windGrid : band.grid);
        if (layer==='wind') draw(layer,1,style.opacity);
        else if (layer==='windMotion') draw(layer,6,style.opacity);
        else if (layer==='rain') {
          gl.uniform1f(uniforms.rainReach,band.rainReach || 0);
          draw(layer,4,style.opacity,14);
        }
        else draw(layer,3,style.opacity*(layer==='wet' ? .72 : 1));
      }
    }
    for (const band of bands) {
      if (!buffers.get(band.index+'/amedas')?.count) continue;
      selectBand(band);
      draw('amedas',9,1,7);
    }
    selectBand(bands[0]);
    draw('probe',0,.9);
    groundReady=true;
    return refiningClouds || blending || pendingMaps.size>0;
  }
  return { clear, upload, render, setBasemap, setPlateau, drawGroundLines, releaseGroundLines, busy:scheduler.busy, maxTextureSize };
}

export function baseImage(grid,geometry,size,originalSize=size) {
  const { nx, ny, lon, lat, kx, step } = grid;
  const width=(nx-1)*step, height=(ny-1)*step;
  const image=document.createElement('canvas');
  image.width=image.height=size;
  const ctx=image.getContext('2d');
  ctx.fillStyle='#1f4256';
  ctx.fillRect(0,0,image.width,image.height);
  ctx.beginPath();
  for (const ring of geometry.coast) {
    ring.forEach(([east,north],i)=>{
      const x=(.5+(east-lon)*kx/width)*image.width;
      const y=(.5-(north-lat)*KM_LAT/height)*image.height;
      if (i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
    });
    ctx.closePath();
  }
  ctx.fillStyle='#485f53'; ctx.fill();
  ctx.lineWidth=1.45*size/originalSize; ctx.strokeStyle='#b3cec2'; ctx.stroke();
  return image;
}

export function amedasGeometry(grid,heightAt,stations) {
  const vertices=[];
  const color=rgb('#ffdc78');
  for (const {point} of stations) {
    const height=heightAt(point);
    if (!Number.isFinite(height)) continue;
    const [lon,lat]=point;
    add(vertices,[(lon-grid.lon)*grid.kx,(lat-grid.lat)*KM_LAT,height+1],color);
  }
  return vertices;
}

// Sweep the horizon from the sunward edge. The preceding row stores the
// highest upstream ridge projected onto that row, in metres MSL. A fractional
// step across it follows the actual azimuth rather than snapping to an axis.
function ridgeLighting(points,n,dx,dy,sun) {
  const east=sun[0]/dx,north=sun[1]/dy;
  const alongX=Math.abs(east)>Math.abs(north);
  const major=alongX ? east : north,minor=alongX ? north : east;
  const magnitude=Math.abs(major);
  if (sun[2]<=0 || magnitude<1e-7) return;
  const drop=sun[2]/magnitude;
  const f=Math.abs(minor)/magnitude,side=Math.sign(minor);
  const soft=Math.max(3,.23/magnitude);
  let last=new Float32Array(n),row=new Float32Array(n);
  const stride=alongX ? n : 1;
  for (let line=0;line<n;line++) {
    const at=major>0 ? n-1-line : line;
    const first=alongX ? at : at*n;
    for (let i=0;i<n;i++) {
      const k=(first+i*stride)*11;
      const z=points[k+2];
      if (!Number.isFinite(z)) { row[i]=-1e6; continue; }
      const edge=Math.min(i,n-1-i,line);
      const horizon=edge ? last[i]+(last[i+side]-last[i])*f-drop : z;
      row[i]=Math.max(z,horizon);
      if (horizon>z) {
        const q=Math.min(1,(horizon-z)/soft);
        points[k+3]=1-q*q*(3-2*q)*Math.min(1,edge/6);
      }
    }
    const swap=row; row=last; last=swap;
  }
}

export function terrainMesh(grid,elevation,subdivisions,indexed=false,detail) {
  const width=(grid.nx-1)*grid.step, height=(grid.ny-1)*grid.step;
  const n=subdivisions+1, count=n*n;
  const points=new Float32Array(count*11);
  let morph=false;
  for (let j=0;j<n;j++) for (let i=0;i<n;i++) {
    const k=(j*n+i)*11, x=(i/subdivisions-.5)*width, y=(j/subdivisions-.5)*height;
    points[k]=x; points[k+1]=y;
    const lat=grid.lat+y/KM_LAT;
    const point=[grid.lon+x/grid.kx,lat];
    const sea=detail?.sea?.(point);
    const sample=Math.abs(lat)<=90.00001 && Math.abs(x/grid.kx)<=180.00001
      ? elevation(point,sea) : NaN;
    const z=sample ?? 0;
    points[k+2]=z;
    if (sample===null || (sea && z===0)) points[k+10]=1;
    else if (detail?.previous && Number.isFinite(z)) {
      const old=detail.previous(point);
      if (Number.isFinite(old)) {
        points[k+9]=old-z;
        if (Math.abs(old-z)>.05) morph=true;
      }
    }
    points[k+3]=points[k+4]=points[k+5]=1;
  }
  function slope(a,b,dx) {
    const dz=points[b*11+2]-points[a*11+2];
    return Number.isFinite(dz) && dx ? -dz/dx : 0;
  }
  for (let j=0;j<n;j++) for (let i=0;i<n;i++) {
    const k=(j*n+i)*11;
    const left=Math.max(0,i-1),right=Math.min(n-1,i+1),south=Math.max(0,j-1),north=Math.min(n-1,j+1);
    points[k+6]=slope(j*n+left,j*n+right,(right-left)*width/subdivisions*1000);
    points[k+7]=slope(south*n+i,north*n+i,(north-south)*height/subdivisions*1000);
    points[k+8]=1;
    if (detail?.sun && i>=3 && i<n-3 && j>=3 && j<n-3) {
      // A small loss of diffuse skylight in hollows softens the contrast
      // between crests and valleys. Never displace the underlying DEM.
      const mean=(points[k-33+2]+points[k+33+2]+points[k-33*n+2]+points[k+33*n+2])*.25;
      if (Number.isFinite(mean)) points[k+4]=1-clamp((mean-points[k+2])*subdivisions/(height*3000),0,.19);
    }
  }
  if (detail?.sun) ridgeLighting(points,n,width*1000/subdivisions,height*1000/subdivisions,detail.sun);
  // The two triangles in neighbouring cells share positions, UVs and normals.
  // Keep the expanded triangle list for the software renderer.
  const indices=indexed && count<=65535 ? new Uint16Array(subdivisions*subdivisions*6) : null;
  const reversed=detail && indices ? new Uint8Array(count) : null;
  const terrain=indices ? points : new Float32Array(subdivisions*subdivisions*6*11);
  let at=0;
  for (let j=0;j<n-1;j++) for (let i=0;i<n-1;i++) {
    const a=j*n+i,b=a+1,c=a+n,d=c+1;
    if (!Number.isFinite(points[a*11+2]) || !Number.isFinite(points[b*11+2]) ||
        !Number.isFinite(points[c*11+2]) || !Number.isFinite(points[d*11+2])) continue;
    // Prefer the shallower diagonal in steep cells. This prevents a single
    // high sample from forming a long, artificial ridge across a valley.
    if (reversed && Math.abs(points[b*11+2]-points[c*11+2])<Math.abs(points[a*11+2]-points[d*11+2])) {
      reversed[a]=1;
      indices[at++]=a; indices[at++]=b; indices[at++]=c;
      indices[at++]=b; indices[at++]=d; indices[at++]=c;
    } else if (indices) {
      indices[at++]=a; indices[at++]=b; indices[at++]=d;
      indices[at++]=a; indices[at++]=d; indices[at++]=c;
    } else {
      for (const v of [a,b,d,a,d,c]) { terrain.set(points.subarray(v*11,v*11+11),at); at+=11; }
    }
  }
  const vertexHeight=(v,t)=>points[v*11+2]+t*points[v*11+9];
  function heightAt([lon,lat],remaining=0) {
    const x=((lon-grid.lon)*grid.kx/width+.5)*subdivisions;
    const y=((lat-grid.lat)*KM_LAT/height+.5)*subdivisions;
    if (x<0 || y<0 || x>subdivisions || y>subdivisions) return NaN;
    const i=Math.min(subdivisions-1,Math.floor(x)), j=Math.min(subdivisions-1,Math.floor(y));
    const fromWest=x-i, fromSouth=y-j, index=j*n+i;
    const sw=vertexHeight(index,remaining),se=vertexHeight(index+1,remaining);
    const nw=vertexHeight(index+n,remaining),ne=vertexHeight(index+n+1,remaining);
    if (!Number.isFinite(sw+se+nw+ne)) return NaN;
    // Match the diagonal used by the two rendered triangles.
    if (reversed?.[index]) return fromWest+fromSouth<=1
      ? sw+(se-sw)*fromWest+(nw-sw)*fromSouth
      : ne+(nw-ne)*(1-fromWest)+(se-ne)*(1-fromSouth);
    return fromWest>=fromSouth
      ? sw+(se-sw)*fromWest+(ne-se)*fromSouth
      : sw+(nw-sw)*fromSouth+(ne-nw)*fromWest;
  }
  return {vertices:indices ? terrain : terrain.subarray(0,at),indices:indices?.subarray(0,at),heightAt,morph};
}

// A whole trail is outside only if every node is beyond the same frustum
// plane. Include both ends of the interpolated tip and keep a ribbon margin.
// Cache immutable nodes only for this camera, never screen-space particles.
function windVisibility(grid,pose,aspect,margin=1.02,pad=0) {
  const projection=camera(pose,aspect,1), scratch={}, stamp={};
  const width=margin*aspect/pose.lens,height=margin/pose.lens;
  function mask(node) {
    if (node.stamp===stamp) return node.mask;
    const {depth,right,up}=projection.transform(grid,node.x,node.y,node.z,scratch);
    node.stamp=stamp;
    const w=width*(depth+pad)+pad,h=height*(depth+pad)+pad;
    node.mask=(depth < -pad ? 1 : 0) | (right < -w ? 2 : 0) | (right > w ? 4 : 0)
      | (up < -h ? 8 : 0) | (up > h ? 16 : 0);
    return node.mask;
  }
  return (a,b,history)=>{
    // Many frames advance within the same interval. Recheck only after
    // the tip advances to a different interval, the tail grows, or the
    // frustum changes. The cached stamp owns no references to particles.
    const end=history[history.length-1].time;
    if (a.clipStamp===stamp && a.clipEnd===end) return a.inView;
    let sides=mask(a);
    if (sides && b) sides&=mask(b);
    for (let i=history.length-1;sides && i>=0;i--) sides&=mask(history[i]);
    a.clipStamp=stamp; a.clipEnd=end; a.inView=!sides;
    return a.inView;
  };
}

// Mix overlapping footprints so the ground density of tracers falls like
// (1 + r²)^(-3/2), the solid angle of a patch at horizontal range r in
// units of layer depth. Integrating the disc weights up to r gives this
// cumulative share. Unlike disjoint belts, no release edge spans the sky.
function windDiscShare(r) {
  const f=1/Math.sqrt(1+r*r);
  return 1-f*(1.5-.5*f*f);
}

// A short Hermite arc through two consecutive samples of a single tracer.
// Tangents use model seconds (negative towards the tail), km horizontally
// and metres vertically. Exaggeration only affects the subdivision decision.
function windArc(grid,layer,a,b,scale,view) {
  const dt=b.time-a.time;
  if (!(dt<0) || (a.u===b.u && a.v===b.v && a.w===b.w)) return null;
  const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z;
  const length2=dx*dx+dy*dy+dz*dz*scale*scale;
  if (!(length2>0)) return null;
  const range2=Math.max(a.x*a.x+a.y*a.y+((a.z-view.focusHeight)*scale)**2,
    view.radius**2*(view.mode==='eye' ? .0025 : 1));
  // Screen error estimate for a 600 CSS pixel high viewport. A short or
  // straight chord needs no extra vertices, even when the wind accelerates.
  const tolerance=range2*(.22/(300*view.lens))**2;
  if (length2<4*tolerance) return null;
  // Reject subpixel bends before doing latitude corrections or sampling
  // the weather field. A constant acceleration displaces the midpoint by
  // one eighth of the velocity change times the elapsed model seconds.
  const change=((a.u-b.u)**2+(a.v-b.v)**2)*1e-6+(layer ? 0 : ((a.w-b.w)*scale)**2);
  if (change*dt*dt<32*tolerance) return null;
  const ax=a.u*dt*.001*grid.kx/kmLongitude(grid.lat+a.y/KM_LAT);
  const bx=b.u*dt*.001*grid.kx/kmLongitude(grid.lat+b.y/KM_LAT);
  const ay=a.v*dt*.001,by=b.v*dt*.001;
  const az=layer ? dz : a.w*dt,bz=layer ? dz : b.w*dt;
  const aa=ax*ax+ay*ay+(az*scale)**2,bb=bx*bx+by*by+(bz*scale)**2;
  const ad=ax*dx+ay*dy+az*dz*scale*scale,bd=bx*dx+by*dy+bz*dz*scale*scale;
  // Limit both handles to half the chord. Do not introduce loops at a
  // reversal or a stagnation point.
  if (ad<=0 || bd<=0) return null;
  const error=Math.max(aa-ad*ad/length2,bb-bd*bd/length2)/16;
  if (error<=tolerance) return null;
  const sa=Math.min(1,1.5*Math.sqrt(length2/aa)),sb=Math.min(1,1.5*Math.sqrt(length2/bb));
  const n=error>144*tolerance ? 10 : error>36*tolerance ? 7 : error>9*tolerance ? 5 : error>3*tolerance ? 4 : 3;
  const arc=new Float32Array((n+1)*3);
  arc[0]=a.x; arc[1]=a.y; arc[2]=a.z;
  arc[n*3]=b.x; arc[n*3+1]=b.y; arc[n*3+2]=b.z;
  for (let j=1;j<n;j++) {
    const t=j/n, u=1-t, h=t*t*(3-2*t), left=sa*u*u*t, right=sb*u*t*t;
    const x=a.x+dx*h+ax*left-bx*right, y=a.y+dy*h+ay*left-by*right;
    const z=a.z+dz*h+az*left-bz*right;
    const sample=windNode(grid,layer,x,y,z,a.time+t*dt);
    if (!sample) return false;
    arc[j*3]=x; arc[j*3+1]=y; arc[j*3+2]=sample.z;
  }
  return arc;
}

// One population in geographic space, shared by all terrain bands. Samples
// behind a tip expire individually. The tip has no lifetime or wrap phase.
export function windGeometry(grid, style, levels, view, previous=null, flightPose=null, density=style.density) {
  const compare=Array.isArray(style.scope);
  const immersed=!compare && view.mode==='eye';
  const strata=compare ? style.scope : ['10m',...levels];
  if (immersed) strata.push('eye');
  const [west,south,east,north]=grid.windBounds;
  const limit=grid.step*(grid.ny-1)/2, scale=view.exaggeration/1000;
  const reach=Math.min(limit,Math.max(-west,-south,east,north));
  const budget=compare ? 7400/Math.max(1,strata.length) :
    immersed ? Math.min(285,5000/strata.length) : 285;
  const groups=new Map(), seeded=new Map();
  const surfaceOnly=compare && strata.length===1 && strata[0]==='10m';
  // One model clock for all heights, including when a particle crosses
  // into another layer. Only the scale of the view changes playback speed.
  const pace=clamp(view.radius*5,1,surfaceOnly ? 4300 : 1800);
  const carry=previous?.compare===compare;
  let time=carry ? previous.time : 0, count=0;
  let elapsed=carry ? previous.elapsed : 0;

  function seed(g,x,y) {
    let z=0;
    if (g.eye) z=view.focusHeight+(g.rand()-.5)*Math.min(1000,g.radius*.9/scale);
    else if (!g.layer) {
      // Vary the release height within the local layer, not the wind vector.
      const here=grid.layerWind(x,y,g.stratum);
      if (!here) return null;
      z=here.z;
      const other=g.rand()>.5 ? g.above : g.below;
      if (other) {
        const next=grid.layerWind(x,y,other);
        if (next) z+=(next.z-z)*g.rand()*.48;
      }
    }
    const a=windNode(grid,g.layer,x,y,z,time);
    return a && a.speed>.01 ? a : null;
  }

  // The head still advances on model time. Measure the tail along the
  // actual streamline, with a gentle speed dependence instead of a fixed
  // lifetime. In steady flow 5 m/s gives ~81% of the length at 65 m/s.
  function trailRate(speed) {
    return Math.max(.6,speed)/(62+.25*speed+.87*Math.max(0,speed-70));
  }
  function trace(g,a,dt) {
    const b=windStep(grid,g.layer,a,dt);
    if (b) b.trail=a.trail+(b.time-a.time)*trailRate((a.speed+b.speed)*.5);
    return b;
  }
  function keepNode(g,a,b) {
    const span=Math.abs(a.trail-b.trail)/g.length;
    return span>=.124 || (span>.025 && a.u*b.u+a.v*b.v+a.w*b.w<.96*a.speed*b.speed);
  }
  // Fill the windward end in small batches. Each step samples the field,
  // including curves and gaps. Nothing here changes the moving tip.
  function extend(g,p,steps) {
    while (p.back && steps-- > 0) {
      const a=p.back;
      if (p.a.trail-a.trail>=g.length || p.history.length>=maxHistory-1 || a.speed<.01) {
        p.back=null;
        break;
      }
      const b=trace(g,a,-g.length/(8*trailRate(a.speed)));
      if (!b) {
        if (p.history.at(-1)!==a) p.history.push(a);
        p.back=null;
        break;
      }
      if (keepNode(g,p.history.at(-1),b) || p.a.trail-b.trail>=g.length) p.history.push(b);
      p.back=b;
    }
  }
  function start(g,a,initial) {
    a.trail=0;
    const b=trace(g,a,g.interval*(.1+.9*g.rand()));
    const p={a,b,history:[a],back:a,born:initial ? -Infinity : elapsed};
    extend(g,p,style.lineSpeed===0 || view.still ? 512 : 8);
    return p;
  }

  // Closed or converging winds trap tracers indefinitely. Only thin nearly
  // parallel neighbours in crowded cells, leaving their shared flow in place.
  // Stagger these checks across layers.
  function balance(g) {
    const {x0,x1,y0,y1,particles}=g;
    const cols=Math.max(1,Math.round(Math.sqrt(particles.length*.25*(x1-x0)/(y1-y0))));
    const rows=Math.max(1,Math.round(particles.length*.25/cols));
    const cells=new Array(cols*rows), fills=[];
    for (const p of particles) {
      if (!p?.b || p.merge!=null) continue;
      const a=p.a;
      const x=Math.floor(cols*(a.x-x0)/(x1-x0)),y=Math.floor(rows*(a.y-y0)/(y1-y0));
      if (x<0 || y<0 || x>=cols || y>=rows) continue;
      const cell=cells[y*cols+x] ??= [];
      if (cell.length>=7 && elapsed-p.born>2 && cell.some(b=>
          a.u*b.u+a.v*b.v>.94*a.speed*b.speed &&
          Math.abs(a.x-b.x)<.35*(x1-x0)/cols && Math.abs(a.y-b.y)<.35*(y1-y0)/rows &&
          Math.abs(a.z-b.z)*scale<.02*g.radius)) {
        p.merge=elapsed+g.rand()*.5;
      } else cell.push(a);
    }
    for (let i=0;i<cells.length;i++) {
      if (cells[i]?.length>1) continue;
      const x=x0+(i%cols+g.rand())*(x1-x0)/cols;
      const y=y0+(Math.floor(i/cols)+g.rand())*(y1-y0)/rows;
      if (Math.max(Math.abs(x),Math.abs(y))>=g.inner) fills.push([x,y]);
    }
    g.fills=fills;
    g.check=elapsed+.38+g.rand()*.14;
  }

  function enter(g) {
    const {x0,x1,y0,y1,rand}=g;
    if (g.fills?.length && rand()<.62) {
      const index=Math.floor(rand()*g.fills.length);
      const [x,y]=g.fills[index];
      g.fills[index]=g.fills.at(-1);
      g.fills.pop();
      const a=seed(g,x,y);
      if (a) return start(g,a,false);
    }
    // Sample incoming flux. At a model edge or in a closed circulation
    // there may be no inflow, so gently fill a gap inside the valid field.
    for (let i=0;i<8;i++) {
      const edge=i<6 ? Math.floor(rand()*4) : -1;
      const x=x0+(x1-x0)*(edge===0 ? .001 : edge===1 ? .999 : rand());
      const y=y0+(y1-y0)*(edge===2 ? .001 : edge===3 ? .999 : rand());
      if (Math.max(Math.abs(x),Math.abs(y))<g.inner) continue;
      const a=seed(g,x,y);
      if (!a) continue;
      const flux=edge===0 ? a.u : edge===1 ? -a.u : edge===2 ? a.v : -a.v;
      if (edge<0 || flux>a.speed*rand()) return start(g,a,false);
    }
    return null;
  }

  function retain(g,old) {
    if (!old || g.radius/old.radius>3 || old.radius/g.radius>3) return;
    const origin=previous.grid;
    const dx=(origin.lon-grid.lon)*grid.kx, dy=(origin.lat-grid.lat)*KM_LAT;
    function reproject(node) {
      node.x=dx+node.x*grid.kx/origin.kx;
      node.y+=dy;
    }
    // The initial order is geographic. Decimate across the whole layer
    // when the density is reduced instead of dropping the southern half.
    const stride=Math.max(1,old.particles.length/g.target);
    for (let i=0;i<old.particles.length && g.particles.length<g.target;i+=stride) {
      const p=old.particles[Math.floor(i)];
      if (!p) continue;
      const x=dx+p.a.x*grid.kx/origin.kx, y=dy+p.a.y;
      const d=Math.max(Math.abs(x),Math.abs(y));
      if (d>g.radius*1.25 || (!immersed && d<g.inner*.8)) continue;
      if (g.eye && Math.abs(p.a.z-view.focusHeight)*scale>g.radius) continue;
      const history=p.history;
      if (dx || dy) {
        // History contains unique nodes, newest first. The anchor may be
        // its first entry and the backward trace may share the last one.
        // The forward endpoint is always a separate, newly sampled node.
        p.a.x=x; p.a.y=y;
        if (p.b) reproject(p.b);
        for (let j=history[0]===p.a ? 1 : 0;j<history.length;j++) reproject(history[j]);
        if (p.back && p.back!==p.a && p.back!==history[history.length-1]) reproject(p.back);
      }
      // When pulling back, make room for older points without moving the
      // tip. A weak current could otherwise take minutes to refill the tail.
      if (g.length>old.length && p.a.trail-history[history.length-1].trail<g.length) {
        let kept=1;
        for (let j=1;j<history.length;j++) {
          if (keepNode(g,history[kept-1],history[j])) history[kept++]=history[j];
        }
        history.length=kept;
        p.back=history[kept-1];
        if (view.still || style.lineSpeed===0) extend(g,p,512);
      }
      g.particles.push(p);
    }
  }

  // Most model levels are near the ground. Aloft, share the existing
  // budget between the two hemispheres as the eye passes each level.
  const heights=strata.map(level=>level==='eye' ? view.focusHeight :
    grid.layerWind(0,0,level)?.z ?? (level==='10m' ? view.focusHeight : 44330*(1-(level/1013.25)**.1903)));
  const sky=heights.map(z=>smoothWind(.5+(z-view.focusHeight)/3000));
  const above=sky.reduce((sum,v)=>sum+v,0);
  const boost=immersed && above<strata.length/2 ? Math.min(2.2,strata.length/(2*above)) : 1;
  const below=boost>1 ? (strata.length-above*boost)/(strata.length-above) : 1;
  const maxHistory=11;
  for (const [i,stratum] of strata.entries()) {
    const eye=stratum==='eye', layer=compare || stratum==='10m' ? stratum : null;
    const share=below+(boost-below)*sky[i];
    const depth=Math.abs(heights[i]-view.focusHeight)*scale;
    const near=layer && view.mode==='eye' ? .006 : view.radius*(immersed && !eye ? .55 : 1.30);
    const span=Math.hypot(near,depth*Math.max(1,view.aspect)*1.12/view.lens);
    const index=levels.indexOf(stratum);
    const key=eye ? 1 : stratum==='10m' ? 2 : stratum;
    // Keep the same geographic population when looking around. Overlap
    // scales in flight, keeping the local eye sample and map view separate.
    const graded=view.mode==='eye' && !eye;
    const growth=graded ? 1.7 : 4;
    const regional=graded ? smoothWind(span/reach) : 0;
    let inner=0, ring=0, cumulative=0;
    for (let radius=Math.min(span,limit);radius>inner && inner<reach;radius=Math.min(limit,radius*growth),ring++) {
      const x0=Math.max(-radius,west),y0=Math.max(-radius,south);
      const x1=Math.min(radius,east),y1=Math.min(radius,north);
      if (x1<=x0 || y1<=y0) { inner=radius; continue; }
      const id=stratum+'/'+ring;
      const old=carry && previous.groups.get(id);
      const rand=old?.rand ?? randomSource(618937+Math.imul(key,2654435761)+Math.imul(ring,2246822519));
      let weight=ring ? .15/(1+.4*ring) : 1;
      if (graded) {
        // Divide the per-level budget by apparent area. Ease down to a
        // single sample of the domain as it fits inside the first footprint.
        const next=windDiscShare(radius*Math.sqrt(growth)/span);
        const fraction=ring ? smoothWind((reach-inner)/(radius-inner)) : 1;
        weight=(next-cumulative)*(compare ? 1.35 : 2.55)*fraction*(1-regional);
        if (!ring) weight+=regional;
        cumulative=next;
      }
      const target=Math.ceil((eye ? 180 : budget*share*weight)*density);
      const exposure=Math.min(surfaceOnly ? 8900 : 4500,Math.max(.1,radius*(surfaceOnly ? 7.5 : compare ? 5.2 : 3.6)));
      const g={eye,layer,stratum,above:levels[index+1],below:levels[index-1],inner:graded ? 0 : inner,radius,
        radial:graded ? 1-regional : 0,
        x0,y0,x1,y1,target,rand,exposure,interval:exposure/6,particles:[],
        length:exposure*(surfaceOnly ? .49 : 1),check:elapsed+rand()*.5};
      retain(g,old);
      const fadeIn=immersed && g.particles.length>0 && !view.still && style.lineSpeed>0;
      const needed=target-g.particles.length;
      if (needed) {
        const cols=clamp(Math.round(Math.sqrt(needed*(x1-x0)/(y1-y0))),1,needed);
        const rows=Math.ceil(needed/cols);
        for (let n=0;n<cols*rows && g.particles.length<target;n++) {
          const x=x0+(n%cols+rand())/cols*(x1-x0);
          const y=y0+(Math.floor(n/cols)+rand())/rows*(y1-y0);
          if (Math.max(Math.abs(x),Math.abs(y))<g.inner) continue;
          const a=seed(g,x,y);
          if (a) g.particles.push(start(g,a,!fadeIn));
        }
      }
      if (g.particles.length) {
        groups.set(id,g);
        count+=g.particles.length;
        seeded.set(stratum,(seeded.get(stratum) ?? 0)+g.particles.length);
      }
      if (eye) break;
      inner=radius;
    }
  }

  // A recenter transfers ownership of the previous display storage. No
  // element of that storage is rendered until the new population fills it.
  const lineSize=count*maxHistory*2*windStride,motionSize=count*windStride;
  const reuse=previous?.lines.buffer,heads=previous?.motion.buffer;
  let lines=reuse && reuse.byteLength>=4*lineSize ? new Float32Array(reuse) : new Float32Array(lineSize);
  const motion=heads && heads.byteLength>=4*motionSize ? new Float32Array(heads) : new Float32Array(motionSize);
  previous=null;
  let l=0,m=0,visible,previousPose,clipPose;
  // Test a slightly wider frustum once per short stretch of flight, with
  // extra room for lateral travel very near the camera. Always draw with
  // the exact current view. Only rejection of invisible trails is cached.
  function flightClip(pose,aspect) {
    const last=clipPose, pad=.16*pose.radius;
    if (last && last.aspect===aspect && pose.exaggeration===last.exaggeration && pose.lens===last.lens &&
        Math.abs(pose.yaw-last.yaw)+Math.abs(pose.pitch-last.pitch)<.046 &&
        Math.abs(pose.lon-last.lon)*grid.kx+Math.abs(pose.lat-last.lat)*KM_LAT+
        Math.abs(pose.focusHeight-last.focusHeight)*pose.exaggeration/1000 < pad*.68) return;
    clipPose={...pose,aspect};
    visible=windVisibility(grid,clipPose,aspect,1.26,pad);
  }
  // A sample may survive a recenter or a change of vertical exaggeration.
  // Invalidate its display arc without retaining any older particle nodes.
  const frame={};
  function arcFor(g,a,b) {
    if (a.arcFrame!==frame || a.arcEnd!==b.time) {
      a.arcFrame=frame;
      a.arcEnd=b.time;
      a.arc=windArc(grid,g.layer,a,b,scale,view);
    }
    return a.arc;
  }
  function positionOnArc(buffer,i,arc,t) {
    const n=arc.length/3-1, k=Math.min(n-1,Math.floor(t*n)), f=t*n-k;
    for (let j=0;j<3;j++) {
      const at=k*3+j;
      buffer[i+j]=arc[at]+(arc[at+3]-arc[at])*f;
    }
  }
  function put(buffer,i,a,age,g,opacity,b=a,f=0) {
    buffer[i]=a.x+(b.x-a.x)*f;
    buffer[i+1]=a.y+(b.y-a.y)*f;
    buffer[i+2]=a.z+(b.z-a.z)*f;
    buffer[i+6]=age;
    buffer[i+7]=a.speed+(b.speed-a.speed)*f;
    buffer[i+8]=a.pressure+(b.pressure-a.pressure)*f;
    buffer[i+9]=g.layer ? NaN : a.w+(b.w-a.w)*f;
    buffer[i+10]=opacity;
  }
  function advance(g,p) {
    const merge=p.merge==null ? 1 : 1-smoothWind((elapsed-p.merge)/1.4);
    if (!merge) return false;
    // The physical step bound is independent of screen refresh rate.
    while (p.b && p.b.time<=time) {
      p.a=p.b;
      const {x,y}=p.a;
      if (Math.max(Math.abs(x),Math.abs(y))>g.radius*1.25) return false;
      if (keepNode(g,p.a,p.history[0])) {
        p.history.unshift(p.a);
        if (p.history.length>maxHistory-1) p.history.pop();
      }
      p.b=trace(g,p.a,g.interval);
    }
    const {a,b,history}=p;
    const age=(time-a.time)/g.exposure;
    if (!b && age>=1) return false;
    const f=b ? (time-a.time)/(b.time-a.time) : 0;
    // Continue moving across the margin into the next footprint. Only
    // actual missing wind / terrain / domain limits stop the moving tip.
    const x=b ? a.x+(b.x-a.x)*f : a.x, y=b ? a.y+(b.y-a.y)*f : a.y;
    const distance=Math.max(Math.abs(x),Math.abs(y));
    // Fade the entire moving trail with its head. Adjacent scales overlap
    // well before the edge of the sampling square, in every direction.
    const taper=g.radial ? g.radial*smoothWind((Math.sqrt(x*x+y*y)/g.radius-.38)/.87) : 0;
    const opacity=merge*smoothWind((elapsed-p.born)/.65)*
      (1-taper)*(1-smoothWind((distance/g.radius-1)*4))*(b ? 1 : 1-smoothWind(age));
    if (p.back) extend(g,p,2);
    const show=!visible || visible(a,b,history);
    // Distant trails viewed end-on can bend sharply on the screen too.
    // Test projected error across the visible field, including the horizon.
    const front=(show || style.verticalFlow) && b && f>0 ? arcFor(g,b,a) : null;
    if (b) {
      put(motion,m,a,0,g,opacity,b,f);
      if (front) positionOnArc(motion,m,front,1-f);
      motion[m+3]=Number.isFinite(motion[m+9]) ? 0 : 1;
      m+=windStride;
    }
    if (!show) return true;
    const tip=b ? a.trail+(b.trail-a.trail)*f : a.trail;
    const fade=b ? 0 : age;
    // At regional scale many levels overlap. Keep the coloured tips
    // crisp while letting the terrain and the other levels show through.
    const lineOpacity=compare ? opacity : opacity*(1-.19*smoothWind(view.radius/400));
    let last=a;
    for (let j=b && f>0 ? -1 : 0;j<history.length;j++) {
      const node=j<0 ? a : history[j];
      if (j>=0 && node===last) continue;
      const from=j<0 ? b : last;
      const arc=j<0 ? front : arcFor(g,from,node);
      if (arc===false) break;
      const pieces=arc ? arc.length/3-1 : 1;
      const start=j<0 ? 1-f : 0;
      const first=arc ? Math.min(pieces,Math.floor(start*pieces)+1) : 1;
      const end=l+(pieces-first+1)*2*windStride;
      if (end>lines.length) {
        const larger=new Float32Array(Math.max(end,Math.ceil(lines.length*1.25)));
        larger.set(lines);
        lines=larger;
      }
      const head=j<0 ? fade : fade+(tip-from.trail)/g.length;
      const tail=fade+(tip-node.trail)/g.length;
      if (j<0) put(lines,l,a,head,g,lineOpacity,b,f);
      else put(lines,l,from,head,g,lineOpacity);
      if (arc) {
        if (j<0) positionOnArc(lines,l,arc,start);
        for (let k=first;k<pieces;k++) {
          const t=k/pieces, at=l+windStride;
          const age=fade+(tip-from.trail+(from.trail-node.trail)*t)/g.length;
          put(lines,at,from,age,g,lineOpacity,node,t);
          lines[at]=arc[3*k]; lines[at+1]=arc[3*k+1]; lines[at+2]=arc[3*k+2];
          l+=2*windStride;
          lines.copyWithin(l,at,at+windStride);
        }
      }
      put(lines,l+windStride,node,tail,g,lineOpacity);
      l+=2*windStride;
      if (tail>=1) break;
      last=node;
    }
    return true;
  }
  function step(delta,pose,aspect=view.aspect,flight=false) {
    if (!delta && !visible) return;
    // Keep integrating every particle. During flight skip the CPU colour
    // pass and GPU upload for trails outside a padded moving frustum. A
    // margin covers turns between the camera and wind update cadences.
    if (immersed && flight && delta && pose) {
      flightClip(pose,aspect);
      previousPose=null;
    } else if (immersed) {
      clipPose=null;
      const key=delta && pose ? [pose.lon,pose.lat,pose.yaw,pose.pitch,pose.focusHeight,
        pose.exaggeration,pose.distance,pose.lens,aspect].join('/') : null;
      if (!key || key!==previousPose) visible=null;
      else visible ??=windVisibility(grid,pose,aspect);
      previousPose=key;
    }
    // A ground-level camera tilted skyward sees a much larger footprint.
    // Ease the entire steady field together, never by particle or level.
    const skyPace=immersed && pose
      ? 11*view.exaggeration/view.lens*smoothWind(.24-1.4*Math.sin(pose.pitch)) : 0;
    time+=Math.max(pace,skyPace)*delta;
    elapsed+=delta;
    l=m=0;
    for (const g of groups.values()) {
      if (delta && elapsed>=g.check) balance(g);
      for (let i=0;i<g.particles.length;i++) {
        const p=g.particles[i];
        if (p && advance(g,p)) continue;
        if (delta) g.particles[i]=enter(g);
      }
    }
  }
  if (immersed && flightPose && style.lineSpeed && !view.still)
    flightClip(flightPose,view.aspect);
  for (const g of groups.values()) for (const p of g.particles) advance(g,p);
  return {grid,groups,compare,seeded,step,get clipped(){return !!visible},get time(){return time},get elapsed(){return elapsed},
    get lines(){return lines.subarray(0,l)}, get motion(){return motion.subarray(0,m)}};
}

export function weatherGeometry(id, grid, style, levels, threshold) {
  const out=[], rand=randomSource(), colors=style.colors.map(rgb), { nx,ny,step }=grid;
  const density=style.density;
  if (id === 'freezing' || id === 'wet') {
    const wet=id==='wet', stride=density<.7 ? 3 : density<1.3 && !wet ? 2 : 1;
    const refinement=wet && density>1.3 ? 2 : 1;
    const spacing=step/refinement;
    const cols=(nx-1)*refinement+1, lineCount=(ny-1)*refinement+1;
    const nodes=refinement===1 ? grid.rows : Array.from({length:cols*lineCount},(_,i)=>{
      const x=(i%cols-(cols-1)/2)*spacing, y=(Math.floor(i/cols)-(lineCount-1)/2)*spacing;
      return {x,y,column:grid.column(x,y)};
    });
    const stacks=nodes.map(({x,y,column})=>{
      if (!column) return [];
      const byPressure=new Map(column.profile.map(v=>[v.pressure,v]));
      const surface=column.profile[0];
      const samples=[surface,...levels.map(p=>p>=surface.pressure ? surface : byPressure.get(p))];
      const vertices=[];
      for (let i=0;i<samples.length;i++) {
        const v=samples[i];
        if (wet && i) {
          const z=(samples[i-1]?.height+v?.height)/2;
          vertices.push([x,y,z,Number.isFinite(z) ? atHeight(column,z,'wet')-threshold-1e-9 : NaN]);
        }
        vertices.push([x,y,v?.height,wet ? v?.wet-threshold-1e-9 : v?.temperature]);
      }
      return vertices;
    });
    const tetrahedra=[[0,1,3,7],[0,3,2,7],[0,2,6,7],[0,6,4,7],[0,4,5,7],[0,5,1,7]];
    const face=(polygon)=>{
      for (let v=1;v<polygon.length-1;v++) for (const p of [polygon[0],polygon[v],polygon[v+1]]) add(out,p.slice(0,3),colors[0]);
    };
    function cap(triangle) {
      if (!triangle.every(p=>Number.isFinite(p[3]))) return;
      const poly=[];
      for (let i=0;i<3;i++) {
        const a=triangle[i],b=triangle[(i+1)%3];
        if (a[3]<=0) poly.push(a);
        if ((a[3]<=0)!==(b[3]<=0)) {
          const f=a[3]/(a[3]-b[3]);
          poly.push([0,1,2].map(k=>a[k]+f*(b[k]-a[k])));
        }
      }
      face(poly);
    }
    for (let j=0;j<lineCount-1;j+=stride) for (let i=0;i<cols-1;i+=stride) {
      const right=Math.min(i+stride,cols-1),top=Math.min(j+stride,lineCount-1);
      const col=[j*cols+i,j*cols+right,top*cols+i,top*cols+right].map(n=>stacks[n]);
      if (col.some(s=>!s.length)) continue;
      for (let k=0;k<col[0].length-1;k++) {
        const v=[...col.map(s=>s[k]),...col.map(s=>s[k+1])];
        if (v.some(p=>p[3]<=0) && v.some(p=>p[3]>=0)) {
          for (const ids of tetrahedra) face(freezingPolygon(ids.map(n=>v[n])));
        }
        if (!wet) continue;
        for (const [boundary,a,b,c,d] of [[!k,0,1,2,3],[k===col[0].length-2,4,5,6,7],
          [!i,0,2,4,6],[right===cols-1,1,3,5,7],[!j,0,1,4,5],[top===lineCount-1,2,3,6,7]]) {
          if (boundary) {cap([v[a],v[b],v[d]]);cap([v[a],v[d],v[c]]);}
        }
      }
    }
    return out;
  }
  // Preserve the per-cell jitter and random sequence even in dry areas.
  for (let i=0;i<nx*ny;i++) {
    const x=(i%nx-(nx-1)/2)*step+(rand()-.5)*step;
    const y=(Math.floor(i/nx)-(ny-1)/2)*step+(rand()-.5)*step;
    appendRain(out,x,y,grid.rainColumn(x,y),density,colors,rand);
  }
  return out;
}

function appendRain(out,x,y,column,density,colors,rand) {
  const source=rainSource(column);
  if (!source) return;
  const count=Math.min(12,Math.ceil(Math.sqrt(column.rain)*2*density));
  const seeds=Array.from({length:count},()=>rand());
  let first=0;
  while (first<source.phases.length) {
    const phase=source.phases[first];
    let end=first+1;
    while(end<source.phases.length && source.phases[end]===phase) end++;
    if (phase>=1 && phase<=6) {
      const depth=source.ceiling-column.height;
      const lo=clamp((first*100-50)/depth,0,1);
      const hi=end===source.phases.length ? 1 : clamp((end*100-50)/depth,0,1);
      for (const seed of seeds) add(out,[x,y,seed],colors[phase-1],[column.height,source.ceiling,lo,hi],phase);
    }
    first=end;
  }
}

// A fixed geographic lattice at each spacing. Fine layers fill the foreground
// and fade out before their edges enter the view. The wider, sparser layers
// remain in place, including during a terrain recenter or a change of height.
export function flightPrecipitation(sourceGrid) {
  const kx=kmLongitude(36), reach=9, margin=2, half=reach+margin;
  const levels=[], bands=[];
  for (let step=1/16;step<=512;step*=2) {
    levels.push({index:levels.length,step,rainReach:step*reach,weather:true});
  }
  let colors,density,palette,ground;
  function sample(i,j,level) {
    // Seed by absolute cell, never by the order of wet columns in the window.
    let hash=Math.imul(i,0x1f123bb5)^Math.imul(j,0x5f356495)^Math.imul(level.index+1,0x9e3779b9);
    hash=Math.imul(hash^(hash>>>16),0x7feb352d);
    const rand=randomSource(hash^(hash>>>15));
    const x=(i+rand())*level.step, y=(j+rand())*level.step;
    const column=sourceGrid.rainColumn((135-sourceGrid.lon+x/kx)*sourceGrid.kx,
      (36-sourceGrid.lat)*KM_LAT+y);
    if (!column) return null;
    const points=[];
    appendRain(points,x,y,column,density,colors,rand);
    return points;
  }
  function collect(level,cx,cy) {
    const {step,cells}=level, next=new Map(), points=[];
    const x0=cx*step,y0=cy*step;
    for (let j=cy-half;j<cy+half;j++) for (let i=cx-half;i<cx+half;i++) {
      const key=i+','+j;
      const cell=cells?.has(key) ? cells.get(key) : sample(i,j,level);
      next.set(key,cell);
      if (!cell) continue;
      const at=points.length;
      points.push(...cell);
      // Store small offsets even near the edge of the model on a float GPU.
      for (let k=at;k<points.length;k+=11) {
        points[k]-=x0;
        points[k+1]-=y0;
      }
    }
    level.cells=next;
    level.cx=cx; level.cy=cy;
    level.grid={lon:135+x0/kx,lat:36+y0/KM_LAT,kx,step,nx:half*2+1,ny:half*2+1};
    level.vertices=new Float32Array(points);
  }
  function update(view,upload,style,groundPhase) {
    if (style) {
      const key=style.colors.join('/');
      if (density!==style.density || palette!==key || ground!==groundPhase) {
        colors=style.colors.map(rgb);
        density=style.density; palette=key; ground=groundPhase;
        for (const level of levels) level.cells=null;
      }
      // A full rebuild clears the GPU buffers, but not the geographic samples.
      for (const level of levels) level.uploaded=false;
    }
    const x=(view.lon-135)*kx, y=(view.lat-36)*KM_LAT;
    let count=0;
    bands.length=0;
    for (const level of levels) {
      if (view.radius>=level.rainReach) continue;
      const span=2*margin*level.step;
      // Cross each boundary at an odd half-span, so doubling the spacing
      // staggers the work instead of refreshing all the layers at once.
      const cx=Math.round(x/span)*2*margin, cy=Math.round(y/span)*2*margin;
      if (!level.cells || level.cx!==cx || level.cy!==cy) {
        collect(level,cx,cy);
        level.uploaded=false;
      }
      if (!level.uploaded) {
        upload('rain',level.vertices,'POINTS',level.index);
        level.uploaded=true;
      }
      if (1.2*view.radius<level.rainReach && level.vertices.length) {
        bands.push(level);
        count+=level.vertices.length/11;
      }
    }
    return count;
  }
  return {bands,update};
}

const segmentSize=2*windStride;
function smoothWind(value) {
  const t=clamp(value,0,1);
  return t*t*(3-2*t);
}
export function drawCanvasWeather(ctx, bands, layers, buffers, project, clock, view) {
  const {wind, rain} = layers;
  const fract = value => value - Math.floor(value);
  const channel = value => Math.round(value * 15) * 17;
  const dot = (p, radius) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, 2 * Math.PI);
    ctx.fill();
  };
  ctx.save();
  ctx.lineWidth = 1.25;
  ctx.lineCap = 'round';
  for (const band of bands) {
    if (!band.weather) continue;
    const prefix = band.index + '/';
    const lines = buffers.get(prefix + 'wind');
    if (wind.on && wind.opacity && lines) {
      const paths = new Map();
      ctx.globalAlpha = wind.opacity;
      for (let i=0;i<lines.length;i+=segmentSize) {
        const k=i+windStride;
        const a=project(band,lines[i],lines[i+1],lines[i+2]);
        if (!a) continue;
        const b=project(band,lines[k],lines[k+1],lines[k+2]);
        if (!b) continue;
        const age=(lines[i+6]+lines[k+6])*.5;
        const alpha=Math.round(15*lines[i+10]*(1-smoothWind((age-.01)/.99)));
        if (age>=1 || alpha<=0) continue;
        // Use the segment midpoint on either side of w=0. Sampling only
        // its first vertex would paint the entire outgoing half neutral.
        const first=wind.verticalColor ? .5 : 1;
        const red=lines[i+3]*first+lines[k+3]*(1-first);
        const green=lines[i+4]*first+lines[k+4]*(1-first);
        const blue=lines[i+5]*first+lines[k+5]*(1-first);
        const color=`rgba(${channel(red)},${channel(green)},${channel(blue)},${alpha/15})`;
        if (!paths.has(color)) paths.set(color,new Path2D());
        const path=paths.get(color);
        path.moveTo(a.x,a.y);
        path.lineTo(b.x,b.y);
      }
      for (const [color,path] of paths) {
        ctx.strokeStyle=color;
        ctx.stroke(path);
      }
    }
  }
  for (const band of rain.flight?.bands ?? bands) {
    if (!band.weather) continue;
    const drops = buffers.get(band.index + '/rain');
    if (rain.on && rain.opacity && drops?.length) {
      ctx.globalAlpha = rain.opacity;
      const sample = band.rainReach ? 1 : 2500 * rain.density * 11 / drops.length;
      const dx=band.rainReach && (band.grid.lon-view.lon)*band.grid.kx;
      const dy=band.rainReach && (band.grid.lat-view.lat)*KM_LAT;
      for (let i = 0; i < drops.length; i += 11) {
        const seed = drops[i + 2];
        // Sample independently of drop height; all phases share this seed.
        if (fract(seed * 997) > sample) continue;
        const height = drops[i + 7] - drops[i + 6];
        const f = fract(seed - clock * 160 / Math.max(100, height));
        if (f < drops[i + 8] || f >= drops[i + 9]) continue;
        const p = project(band, drops[i], drops[i + 1], drops[i + 6] + height * f);
        if (!p) continue;
        if (band.rainReach) {
          const range=Math.max(Math.hypot(dx+drops[i],dy+drops[i+1]),1.2*view.radius);
          if (range>=band.rainReach) continue;
          ctx.globalAlpha=rain.opacity*(1-smoothWind((range/band.rainReach-.48)/.52))
            *smoothWind((p.depth/view.radius-.1)/.4);
        }
        const phase = drops[i + 10];
        ctx.fillStyle = rain.colors[phase - 1];
        if (phase === 1 || phase === 4 || phase === 5) ctx.fillRect(p.x - 1, p.y - 4, 2, 8);
        else dot(p, 2.5);
      }
    }
  }
  const motion=buffers.get('0/windMotion');
  if (wind.on && wind.opacity && wind.verticalFlow && motion) {
    for (let j=0;j<motion.length;j+=windStride) {
      const p=project(bands[0],motion[j],motion[j+1],motion[j+2]);
      if (!p) continue;
      const vertical=motion[j+9],mark=!motion[j+3];
      ctx.globalAlpha=wind.opacity*motion[j+10];
      if (mark) {
        ctx.fillStyle='#081423';
        dot(p,2.05);
      }
      ctx.fillStyle=!mark ? '#e6f0ff' : wind.tipColors[vertical>horizontalThreshold ? 0 : vertical< -horizontalThreshold ? 2 : 1];
      dot(p,mark ? 1.5 : .92);
    }
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#ffdc78';
  ctx.strokeStyle = '#0f1721';
  for (const band of bands) {
    const sites = buffers.get(band.index + '/amedas');
    for (let i = 0; i < sites?.length; i += 11) {
      const p = project(band, sites[i], sites[i + 1], sites[i + 2]);
      if (!p) continue;
      const f=clamp((p.depth-stationNear)/(stationFar-stationNear),0,1);
      const scale=1-stationShrink*f*f*(3-2*f);
      dot(p, 3*scale);
      ctx.lineWidth=1.25*scale;
      ctx.stroke();
    }
  }
  const probe = buffers.get('0/probe');
  ctx.lineWidth=1.25;
  ctx.strokeStyle = '#ffd68a';
  ctx.beginPath();
  for (let i = 0; i < probe?.length; i += 22) {
    const a = project(bands[0], probe[i], probe[i + 1], probe[i + 2]);
    const b = project(bands[0], probe[i + 11], probe[i + 12], probe[i + 13]);
    if (!a || !b) continue;
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }
  ctx.stroke();
  ctx.restore();
}
