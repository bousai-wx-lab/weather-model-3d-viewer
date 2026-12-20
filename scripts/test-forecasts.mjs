import assert from 'node:assert/strict';
import { msmForecastHour, msmHourlyCatalog, msmHourlySlots, msmTimeReached, recentRunTimes, loadMSMHourly } from '../archive.js';
import { KM_LAT, kmLongitude } from '../volume-data.js';
import { flightPrecipitation } from '../volume-render.js';
import { messages } from '../viewer-language-data.js';

assert.ok(Object.entries(messages).some(([key, translations]) =>
  key.includes('準備できたFT6〜8') && translations.length === 14));

const anchor = Date.parse('2026-12-15T00:01Z');
const runs = recentRunTimes(anchor);
assert.equal(runs.length, 56);
assert.equal(runs[0], '2026-12-15T00:00Z');
assert.equal(runs.at(-1), '2026-12-08T03:00Z');
assert.ok(runs.every((run, i) => !i || Date.parse(runs[i - 1]) - Date.parse(run) === 10800000));

const [reference] = runs;
const [ft3, ft4, ft5, ft6, ft7, ft8, ft9] =
  [3, 4, 5, 6, 7, 8, 9].map(hour => '2026-12-15T0' + hour + ':00Z');
const ground = { complete: false, times: [ft3, ft4, ft5], variables: new Set([
  'temperature_2m','relative_humidity_2m','precipitation','pressure_msl','wind_u_component_10m',
  'wind_v_component_10m','cloud_cover','cloud_cover_high','cloud_cover_mid','cloud_cover_low',
]) };
const levels = [1000,975,950,925,900,850,800,700,600,500,400,300,250,200,150,100];
const air = { complete: false, times: [ft3, ft6], variables: new Set(levels.flatMap(level => [
  'geopotential_height','temperature','wind_u_component','wind_v_component','vertical_velocity',
  ...(level >= 300 ? ['relative_humidity'] : []),
].map(field => field + '_' + level + 'hPa'))) };
const slots = [ft3, ft4, ft5].map((end, i) => ({run: reference, end, hour: i + 3}));
assert.deepEqual(msmHourlySlots(reference, ground, air), slots);
assert.deepEqual(msmHourlySlots(reference, ground, {...air, times: [ft3]}), [slots[0]]);
assert.deepEqual(msmHourlySlots(reference, {...ground, times: [ft3, ft5]}, air), [slots[0], slots[2]]);
assert.deepEqual(msmHourlySlots(reference, ground, {...air, times: [ft6]}), []);
const missing = new Set(air.variables);
missing.delete('vertical_velocity_975hPa');
assert.deepEqual(msmHourlySlots(reference, ground, {...air, variables: missing}), []);
assert.equal(msmTimeReached(ft4, Date.parse(ft4) - 1), false);
assert.equal(msmTimeReached(ft4, Date.parse(ft4)), true);
assert.deepEqual(slots.map(({run, end}) => msmForecastHour(run, end)), [3, 4, 5]);
await assert.rejects(loadMSMHourly(reference, ft9), /組み合わせ/);
await assert.rejects(loadMSMHourly('2026-12-15T01:00Z', ft4), /組み合わせ/);

const originalFetch = globalThis.fetch;
const originalNow = Date.now;
const reads = [];
const extendedGround = {...ground, times: [...ground.times, ft6, ft7, ft8]};
const extendedAir = {...air, times: [...air.times, ft9]};
let previousInputs = [ground, air];
let incoming;
globalThis.fetch = async url => {
  const path = new URL(url).pathname;
  const domain = Number(path.includes('jma_msm_upper_level'));
  const current = path.endsWith('/in-progress.json');
  if (!current && !path.endsWith('/2026/12/15/0000Z/meta.json')) {
    return new Response(null, {status: 404});
  }
  const data = current && incoming ? incoming.inputs[domain] : previousInputs[domain];
  return Response.json({
    completed: data.complete,
    reference_time: current && incoming ? incoming.run : reference,
    valid_times: data.times,
    variables: [...data.variables],
  });
};
globalThis.Worker = class {
  postMessage({ id, request }) {
    if (!request) return;
    const { mode, ends, ranges, names } = request;
    const value = mode === 'terrain' ? -999 : new Date(ends[0] * 1000).getUTCHours();
    reads.push({ mode, value, names });
    const size = ranges.reduce((count, [start, stop]) => count * (stop - start), 1);
    const data = new Float32Array(size).fill(value);
    queueMicrotask(() => this.onmessage({data: { id, fields: Object.fromEntries(names.map(name => [name, data])) }}));
  }
};
try {
  Date.now = () => Date.parse(ft4) - 1;
  const available = await msmHourlyCatalog(Date.now());
  assert.deepEqual(available.slots, slots);
  await assert.rejects(loadMSMHourly(reference, ft4), /対象日時/);
  assert.equal(reads.length, 0);
  const signal = new AbortController().signal;
  const third = await loadMSMHourly(reference, ft3, signal);
  Date.now = () => Date.parse(ft5);
  const fourth = await loadMSMHourly(reference, ft4, signal);
  const fifth = await loadMSMHourly(reference, ft5, signal);
  assert.deepEqual([third, fourth, fifth].map(frame => frame.ground.precipitation[0]), [3, 4, 5]);
  assert.deepEqual([third, fourth, fifth].map(frame => frame.air.vertical_velocity_500hPa[0]), [3, 4, 5]);
  assert.deepEqual([third, fourth, fifth].map(frame => frame.interpolated), [false, true, true]);
  assert.deepEqual(reads.filter(read => read.names.includes('vertical_velocity_500hPa')).map(read => read.value), [3, 6]);
  assert.equal(fifth.rainHours, 1);
  assert.equal(fifth.elevation[0], 0);
  assert.deepEqual(fifth.levels, levels);

  // FT6 uses the native upper-air field even if FT9 has not arrived.
  previousInputs = [extendedGround, air];
  Date.now = () => Date.parse(ft6) - 1;
  const beforeBridge = await msmHourlyCatalog(Date.now());
  assert.deepEqual(beforeBridge.slots.map(slot => slot.hour), [3, 4, 5, 6]);
  assert.equal(beforeBridge.slots.filter(slot => msmTimeReached(slot.end)).at(-1).end, ft5);
  await assert.rejects(loadMSMHourly(reference, ft6, signal), /対象日時/);
  Date.now = () => Date.parse(ft6);
  const sixth = await loadMSMHourly(reference, ft6, signal);
  assert.equal(sixth.interpolated, false);
  assert.equal(sixth.air.vertical_velocity_500hPa[0], 6);

  previousInputs = [extendedGround, extendedAir];
  Date.now = () => Date.parse(ft8);
  await msmHourlyCatalog(Date.now());
  const seventh = await loadMSMHourly(reference, ft7, signal);
  const eighth = await loadMSMHourly(reference, ft8, signal);
  assert.deepEqual([seventh, eighth].map(frame => frame.air.vertical_velocity_500hPa[0]), [7, 8]);
  assert.deepEqual([seventh, eighth].map(frame => frame.ground.precipitation[0]), [7, 8]);

  incoming = {run: ft3, inputs: [{...ground, times: [ft6, ft7, ft8]}, {...air, times: [ft6]}]};
  const partial = await msmHourlyCatalog(Date.now());
  assert.deepEqual(partial.slots.filter(slot => slot.end >= ft6), [
    {run: ft3, end: ft6, hour: 3},
    {run: reference, end: ft7, hour: 7},
    {run: reference, end: ft8, hour: 8},
  ]);
  incoming.inputs[1] = {...air, times: [ft6, ft9]};
  const replaced = await msmHourlyCatalog(Date.now());
  assert.deepEqual(replaced.slots.filter(slot => slot.end >= ft6), [ft6, ft7, ft8].map((end, i) =>
    ({run: ft3, end, hour: i + 3})));
  incoming = {run: ft6, inputs: [{...ground, times: [ft9]}, {...air, times: [ft9]}]};
  const next = await msmHourlyCatalog(Date.parse(ft9));
  assert.ok(!next.slots.some(slot => slot.run === reference && slot.hour >= 6));
} finally {
  globalThis.fetch = originalFetch;
  Date.now = originalNow;
  delete globalThis.Worker;
}
console.log('MSM hourly data, bridge availability, no-future display and replacement verified');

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
