import assert from 'node:assert/strict';
import { completeFT3, recentRunTimes, loadMSMFT3 } from '../archive.js';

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
