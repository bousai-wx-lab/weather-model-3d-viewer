import assert from 'node:assert/strict';
import { completeFT3, recentRunTimes, loadMSMFT3 } from '../archive.js';
import { KM_LAT, kmLongitude } from '../volume-data.js';
import { flightPrecipitation } from '../volume-render.js';

const anchor = Date.parse('2026-12-15T00:01Z');
const runs = recentRunTimes(anchor);
assert.equal(runs.length, 56);
assert.equal(runs[0], '2026-12-15T00:00Z');
assert.equal(runs.at(-1), '2026-12-08T03:00Z');
assert.ok(runs.every((run, i) => !i || Date.parse(runs[i - 1]) - Date.parse(run) === 10800000));

const end = '2026-12-15T03:00Z';
const ground = { complete: true, times: [end], variables: new Set([
  'temperature_2m','relative_humidity_2m','precipitation','pressure_msl','wind_u_component_10m',
  'wind_v_component_10m','cloud_cover','cloud_cover_high','cloud_cover_mid','cloud_cover_low',
]) };
const levels = [1000,975,950,925,900,850,800,700,600,500,400,300,250,200,150,100];
const air = { complete: true, times: [end], variables: new Set(levels.flatMap(level => [
  'geopotential_height','temperature','wind_u_component','wind_v_component','vertical_velocity',
  ...(level >= 300 ? ['relative_humidity'] : []),
].map(field => field + '_' + level + 'hPa'))) };
assert.deepEqual(completeFT3(runs[0], ground, air), {run:runs[0],end});
assert.equal(completeFT3(runs[0], ground, {...air, complete:false}), null);
assert.equal(completeFT3(runs[0], ground, {...air, times:['2026-12-15T06:00Z']}), null);
air.variables.delete('vertical_velocity_975hPa');
assert.equal(completeFT3(runs[0], ground, air), null);
await assert.rejects(loadMSMFT3(runs[0], '2026-12-15T06:00Z'), /FT3/);
await assert.rejects(loadMSMFT3('2026-12-15T01:00Z', '2026-12-15T04:00Z'), /FT3/);
console.log('MSM FT3 catalogue contracts verified');

// Follow the same wet patch across a recenter, a climb and a full rebuild.
const kx = kmLongitude(36);
const profile = [0,1500,3000,6000].map(height => ({
  height, temperature: 10 - .006 * height, humidity: 100, wet: 0,
}));
const style = { density: 1, colors: Array(6).fill('#00bbff') };
const field = flightPrecipitation({
  lon: 135, lat: 36, kx,
  rainColumn: (x,y) => Math.abs(x)<3 && Math.abs(y)<3 ? {height:0, rain:2, top:6000, profile} : null,
});
function patch(x, radius, rebuild = false) {
  field.update({lon:135+x/kx, lat:36, radius}, () => {}, rebuild ? style : null);
  const band = field.bands.find(b => b.step===1);
  if (!band) return [];
  const out = [], v = band.vertices;
  for (let i=0; i<v.length; i+=11) {
    out.push([(band.grid.lon-135)*kx+v[i], (band.grid.lat-36)*KM_LAT+v[i+1],
      v[i+2], ...v.slice(i+6,i+11)]);
  }
  return out;
}
const initial = patch(1.9, 3.4, true);
assert.ok(initial.length > 0);
assert.ok(new Set(initial.map(p => p.at(-1))).size > 1);
function sameDrops(points) {
  assert.equal(points.length, initial.length);
  points.forEach(([x,y,...fall],i) => {
    const [x0,y0,...original] = initial[i];
    assert.ok(Math.hypot(x-x0,y-y0) < .00001);
    assert.deepEqual(fall, original);
  });
}
sameDrops(patch(2.1, 4.2));
assert.deepEqual(patch(40, 4.2), []);
sameDrops(patch(1.9, 3.4, true));
console.log('Flight precipitation position and fall continuity verified');
