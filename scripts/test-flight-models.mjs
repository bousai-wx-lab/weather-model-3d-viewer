// Run with Node. Reuse a single mesh and draw through the viewer's software
// renderer so this exercises switching, projection and the depth test too.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {flightModels} from '../volume-flight-models.js';
import {flightRenderer} from '../volume-flight-render.js';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const selector=html.match(/<select id="volume-avatar"[^>]*>([\s\S]*?)<\/select>/)[1];
const ids=[...selector.matchAll(/<option value="([^"]+)">/g)].map(m=>m[1]);
assert.deepEqual(ids,Object.keys(flightModels));
assert(selector.includes('<option value="none">飛行モデルなし</option>'));
assert.equal(flightModels.none.draw,null);
assert.equal(flightModels.none.land,flightModels.eagle.land);
assert.equal(flightModels.none.launch,flightModels.eagle.launch);
const visibleIds=ids.filter(id=>id!=='none');
assert.equal(new Set(visibleIds.map(id=>flightModels[id].draw)).size,12);

const width=200,height=180;
let pixels;
const ctx={
  createImageData:()=>({data:new Uint8ClampedArray(width*height*4)}),
  putImageData:frame=>{pixels=frame.data;},
};
const paint=flightRenderer({width,height,getContext:type=>type==='2d'?ctx:null});
const level={phase:1.42,bank:0,turn:0,climb:0,flightAngle:0,pitchLag:0,lift:.8,
  grounded:0,approach:0,landing:-1,launch:-1,shadow:0,gust:.92};

for(const id of visibleIds) {
  const {draw,land,launch}=flightModels[id];
  assert(land>0 && launch>0,id);
  function render(changes) {
    const state={...level,...changes};
    let pose;
    paint((mesh,s)=>{
      pose=draw(mesh,s);
      assert(mesh.indexCount>0 && mesh.indexCount%3===0,id);
      assert(mesh.vertices.subarray(0,mesh.vertexCount*10).every(Number.isFinite),id);
      assert(mesh.indices.subarray(0,mesh.indexCount).every(k=>k<mesh.vertexCount),id);
      return pose;
    },state);
    assert(pose.zoom>0 && Number.isFinite(pose.pitch+pose.roll+pose.yaw),id);
    let count=0;
    for(let i=0;i<width*height;i++) {
      if(!pixels[4*i+3])continue;
      count++;
      const x=i%width,y=Math.floor(i/width);
      if(x===0||x===width-1||y===0||y===height-1)assert.fail(id+' clipped '+JSON.stringify(changes));
    }
    assert(count>100,id+' invisible');
    return pose;
  }
  const cruise=render({});
  const climb=render({flightAngle:1.2});
  const dive=render({flightAngle:-1.2});
  assert(climb.pitch>cruise.pitch && cruise.pitch>dive.pitch,id);
  for(const pose of [cruise,climb,dive]){
    assert(pose.yaw===0 && pose.roll===0,id+' turned without steering');
    assert.equal(pose.centerX??100,100);
    assert.equal(pose.centerY??75,75);
  }
  for(const turn of [-1,1]){
    // A bank just after levelling can bring the trailing corner of a
    // folded wing closer to the edge than a fully developed climb.
    const pose=render({phase:7.45,flightAngle:.12,pitchLag:.14,turn,bank:1.04*turn});
    assert(pose.yaw*turn>0 && pose.roll*turn>0,id+' wrong turn');
  }
  render({approach:.8,flightAngle:-.7});
  render({landing:.37,grounded:.3});
  render({landing:1,grounded:1});
  render({launch:.34,grounded:.65});
}
console.log('Flight selectors, hidden model and visible model geometry verified:',ids.length);
