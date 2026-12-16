import { FlightMesh } from './volume-flight-mesh.js?v=flight-solid-1';

// Flight coordinates are right, forward and up. Apply roll about the spine,
// yaw about the vertical, and elevation about the camera's right axis.
function cameraBasis({roll=0,yaw=0,pitch=0}) {
  const {cos,sin}=Math;
  const c=cos(roll),s=sin(roll),u=cos(yaw),v=sin(yaw),a=cos(pitch),b=sin(pitch);
  return new Float32Array([
    c*u, -v*c*a+s*b, -v*c*b-s*a,
    v, u*a, u*b,
    s*u, -v*s*a-c*b, -v*s*b+c*a,
  ]);
}

const space=`
const vec3 light=vec3(-.461,-.388,.798);
vec3 lightSpace(vec3 p) {
  vec3 right=normalize(cross(vec3(0.,0.,1.),light));
  return vec3(dot(right,p),dot(cross(light,right),p),-dot(light,p))/232.;
}`;
const vertex=`#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec4 material;
layout(location=3) in vec2 featherUV;
uniform mat3 basis;
uniform vec4 lens;
uniform bool depths;
out vec3 point, surface;
out vec4 paint;
out vec2 vane;
${space}
void main() {
  point=basis*position;
  surface=basis*normal;
  paint=material;
  vane=featherUV;
  float w=1.+point.y/440.;
  vec2 xy=(point.xz*lens.z+lens.xy*w)/vec2(100.,lens.w);
  gl_Position=depths ? vec4(lightSpace(point)*2.,1.) : vec4(xy,point.y/210.,w);
}`;
const fragment=`#version 300 es
precision highp float;
precision highp sampler2DShadow;
uniform sampler2DShadow shadows;
in vec3 point, surface;
in vec4 paint;
in vec2 vane;
out vec4 pixel;
${space}
float visibility(float facing) {
  vec3 q=lightSpace(point)+.5;
  if (any(greaterThan(abs(q-.5),vec3(.498)))) return 1.;
  q.z-=(.22+.35*(1.-facing))/232.;
  vec2 s=vec2(.65,-.65)/768.;
  return .25*(texture(shadows,q+vec3(s.xx,0.))+texture(shadows,q+vec3(s.xy,0.))
       +texture(shadows,q+vec3(s.yx,0.))+texture(shadows,q+vec3(s.yy,0.)));
}
void main() {
  vec3 eye=normalize(vec3(0.,-440.,0.)-point);
  vec3 n=normalize(surface+vec3(.00001));
  if (dot(n,eye)<0.) n=-n;
  float diffuse=max(0.,dot(n,light));
  float vis=visibility(diffuse);
  float gloss=paint.a;
  vec3 ambient=mix(vec3(.64,.65,.71),vec3(.69,.74,.81),n.z*.5+.5);
  vec3 sun=vec3(1.,.93,.825);
  vec3 irradiance=ambient*(.87+.13*vis)+sun*.57*diffuse*vis;
  vec3 reflection=reflect(-eye,n);
  float edge=pow(1.-max(0.,dot(eye,n)),3.);
  float sheen=pow(max(0.,dot(n,normalize(light+eye))),mix(13.,124.,gloss));
  vec3 color=paint.rgb*irradiance;
  // Feather barbs sweep back from a tapered rachis. Fade the fine detail
  // before the pattern falls below pixel size on distant and edge-on wings.
  float across=abs((vane.x-128.)/127.);
  float t=vane.y/255.;
  float grain=16.*t-(3.7-1.9*t)*across;
  float detail=1.-smoothstep(.24,.59,fwidth(grain));
  float aa=max(.02,fwidth(across));
  if (vane.x>.5) {
    float barbs=cos(6.2831853*grain+.52*sin(9.*grain));
    float shaft=(1.-smoothstep(0.,aa+.07-.055*t,across))*min(1.,.11/aa);
    float margin=smoothstep(.72,1.,across);
    color*=1.+.18*shaft+.082*barbs*detail-.095*margin;
    color+=sun*vis*sheen*(.033+.041*shaft);
  }
  color+=gloss*sun*vis*sheen*.84;
  color+=(.045+.28*gloss)*edge*vec3(.84,.94,1.);
  float sky=smoothstep(-.34,.7,reflection.z);
  color+=pow(gloss,3.)*(vec3(.08,.14,.2)*sky+vec3(.21,.21,.19)*exp(-abs(reflection.z)*11.));
  // Compress only the shoulder of the highlights to keep pale plumage
  // and the white fuselage legible under direct sunlight.
  vec3 over=max(vec3(0.),color-.79);
  color=min(color,vec3(.79))+.21*(1.-exp(-over/.21));
  pixel=vec4(color,1.);
}`;

function gpu(gl) {
  function program(v,f) {
    const p=gl.createProgram();
    for (const [kind,src] of [[gl.VERTEX_SHADER,v],[gl.FRAGMENT_SHADER,f]]) {
      const shader=gl.createShader(kind);
      gl.shaderSource(shader,src);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(p,shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    return p;
  }
  const lit=program(vertex,fragment);
  const depth=program(vertex,'#version 300 es\nprecision highp float; void main(){}');
  const shade=program(`#version 300 es
    uniform vec4 rect;
    out vec2 uv;
    void main() {
      uv=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;
      gl_Position=vec4((rect.xy+rect.zw*uv)/vec2(100.,75.),.99,1.);
    }`,`#version 300 es
    precision highp float;
    uniform float strength;
    in vec2 uv;
    out vec4 pixel;
    void main(){pixel=vec4(.035,.057,.092,1.)*strength*max(0.,exp(-4.3*dot(uv,uv))-.014);}`);
  const halfHeight=100*gl.drawingBufferHeight/gl.drawingBufferWidth;
  const rect=gl.getUniformLocation(shade,'rect'), strength=gl.getUniformLocation(shade,'strength');
  const lens=gl.getUniformLocation(lit,'lens');
  const normalBasis=gl.getUniformLocation(lit,'basis'),depthBasis=gl.getUniformLocation(depth,'basis');
  gl.useProgram(depth);
  gl.uniform1i(gl.getUniformLocation(depth,'depths'),1);
  const map=gl.createTexture(),fb=gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D,map);
  gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT24,768,768);
  for (const edge of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,edge,gl.CLAMP_TO_EDGE);
  for (const filter of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,filter,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);
  gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,map,0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw Error('Flight depth buffer unavailable');
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  const vertices=gl.createBuffer(),feathers=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,feathers);
  gl.vertexAttribPointer(3,2,gl.UNSIGNED_BYTE,false,0,0);
  gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
  for(let i=0;i<3;i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i,i===2?4:3,gl.FLOAT,false,40,i*12);
  }
  gl.enable(gl.DEPTH_TEST);
  return (m,basis,{zoom,centerX=100,centerY=75,shadowY=94,shadowWidth=48},shadow)=>{
    if (m.hasFeathers) {
      gl.enableVertexAttribArray(3);
      gl.bindBuffer(gl.ARRAY_BUFFER,feathers);
      gl.bufferData(gl.ARRAY_BUFFER,m.feathers,gl.STREAM_DRAW,0,m.vertexCount*2);
      gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
    } else gl.disableVertexAttribArray(3);
    gl.bufferData(gl.ARRAY_BUFFER,m.vertices,gl.STREAM_DRAW,0,m.vertexCount*10);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,m.indices,gl.STREAM_DRAW,0,m.indexCount);
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
    gl.viewport(0,0,768,768);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(depth);
    gl.uniformMatrix3fv(depthBasis,false,basis);
    gl.drawElements(gl.TRIANGLES,m.indexCount,gl.UNSIGNED_INT,0);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight);
    gl.clear(gl.DEPTH_BUFFER_BIT|gl.COLOR_BUFFER_BIT);
    if(shadow>0){
      gl.useProgram(shade);
      gl.uniform4f(rect,centerX-100,(75-shadowY)*75/halfHeight,shadowWidth,shadowWidth*.21*75/halfHeight);
      gl.uniform1f(strength,.84*shadow);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    }
    gl.useProgram(lit);
    gl.uniformMatrix3fv(normalBasis,false,basis);
    gl.uniform4f(lens,centerX-100,75-centerY,zoom,halfHeight);
    gl.drawElements(gl.TRIANGLES,m.indexCount,gl.UNSIGNED_INT,0);
  };
}

// Same triangles and depth test on devices without WebGL 2.
function software(canvas) {
  const ctx=canvas.getContext('2d'), w=canvas.width,h=canvas.height;
  const frame=ctx.createImageData(w,h), rgba=frame.data, z=new Float32Array(w*h);
  let points=new Float32Array(0);
  return (m,r,{zoom,centerX=100,centerY=75,shadowY=94,shadowWidth=48},shadow)=>{
    if(points.length<m.vertexCount*6) points=new Float32Array(m.vertices.length);
    const p=points, verts=m.vertices, ids=m.indices;
    z.fill(Infinity);
    rgba.fill(0);
    for(let i=0,j=0;i<m.vertexCount*10;i+=10,j+=6){
      const x=verts[i],y=verts[i+1],height=verts[i+2];
      const d=x*r[1]+y*r[4]+height*r[7],s=zoom/(1+d/440);
      p[j]=(centerX+s*(x*r[0]+y*r[3]+height*r[6]))*w/200;
      p[j+1]=h/2+(centerY-75-s*(x*r[2]+y*r[5]+height*r[8]))*w/200;
      p[j+2]=d*s;
      const a=verts[i+3],b=verts[i+4],c=verts[i+5];
      const nx=a*r[0]+b*r[3]+c*r[6],ny=a*r[1]+b*r[4]+c*r[7],nz=a*r[2]+b*r[5]+c*r[8];
      const sign=ny>0?-1:1;
      const light=255*(.66+.065*sign*nz+.48*Math.max(0,sign*(-.46*nx-.39*ny+.8*nz)));
      for(let k=0;k<3;k++)p[j+3+k]=light*verts[i+6+k];
    }
    for(let i=0;i<m.indexCount;i+=3){
      const a=ids[i]*6,b=ids[i+1]*6,c=ids[i+2]*6;
      const x=p[a],y=p[a+1],x1=p[b],y1=p[b+1],x2=p[c],y2=p[c+1];
      const det=(x1-x)*(y2-y)-(x2-x)*(y1-y);
      if(Math.abs(det)<1e-5) continue;
      const lastY=Math.min(h-1,Math.max(y,y1,y2)),lastX=Math.min(w-1,Math.max(x,x1,x2));
      const firstX=Math.max(0,Math.ceil(Math.min(x,x1,x2)));
      for(let v=Math.max(0,Math.ceil(Math.min(y,y1,y2)));v<=lastY;v++){
        for(let u=firstX;u<=lastX;u++){
          const f=((u-x)*(y2-y)-(v-y)*(x2-x))/det;
          const g=((v-y)*(x1-x)-(u-x)*(y1-y))/det,k=1-f-g;
          if(f<0||g<0||k<0)continue;
          const pos=v*w+u,d=f*p[b+2]+g*p[c+2]+k*p[a+2];
          if(d>=z[pos])continue;
          z[pos]=d;
          for(let t=3;t<6;t++)rgba[pos*4+t-3]=f*p[b+t]+g*p[c+t]+k*p[a+t];
          rgba[pos*4+3]=255;
        }
      }
    }
    ctx.putImageData(frame,0,0);
    if(shadow>0){
      ctx.save();
      ctx.globalCompositeOperation='destination-over';
      ctx.setTransform(w/200,0,0,w/200,centerX*w/200,h/2+(shadowY-75)*w/200);
      ctx.scale(1,.21);
      const gradient=ctx.createRadialGradient(0,0,0,0,0,shadowWidth);
      gradient.addColorStop(0,'rgba(9,15,23,'+shadow*.75+')');
      gradient.addColorStop(1,'transparent');
      ctx.fillStyle=gradient;
      ctx.fillRect(-shadowWidth,-shadowWidth,shadowWidth*2,shadowWidth*2);
      ctx.restore();
    }
  };
}

export function flightRenderer(canvas) {
  const mesh=new FlightMesh();
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,preserveDrawingBuffer:true});
  let draw=gl?gpu(gl):software(canvas);
  let previous;
  if(gl){
    canvas.addEventListener('webglcontextlost',event=>event.preventDefault());
    canvas.addEventListener('webglcontextrestored',()=>{
      draw=gpu(gl);
      if(previous)paint(...previous);
    });
  }
  function paint(model,state,orbit){
    previous=[model,state,orbit];
    if(gl?.isContextLost())return;
    mesh.reset();
    const pose=model(mesh,state);
    if(orbit) {
      pose.yaw+=orbit.yaw;
      pose.pitch+=orbit.pitch;
    }
    const basis=cameraBasis(pose);
    // Fit a rotated wing tip or a raised hand using projected depth. In
    // flight keep scale constant across strokes, reserving room for a bank.
    if(orbit){
      const v=mesh.vertices;
      let zoom=pose.zoom*1.12;
      for(let i=0;i<mesh.vertexCount*10;i+=10){
        const x=v[i],y=v[i+1],z=v[i+2];
        const w=1+(basis[1]*x+basis[4]*y+basis[7]*z)/440;
        const right=Math.abs(basis[0]*x+basis[3]*y+basis[6]*z);
        const up=Math.abs(basis[2]*x+basis[5]*y+basis[8]*z);
        zoom=Math.min(zoom,95*w/right,70*w/up);
      }
      pose.zoom=zoom;
      pose.centerX=100;pose.centerY=75;
    }
    draw(mesh,basis,pose,orbit?0:state.shadow);
  }
  return paint;
}
