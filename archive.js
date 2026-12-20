import { MISSING, SHOWALTER_LEVELS, WEATHER_CLOUD_FIELDS, cellIndex, classifyWeather, dewpointDepression, equivalentPotentialTemperature, fieldAt, gridSample, layerFile, relativeVorticity, snowGrid, needsElapsedTime, surfaceMoistureInputs, upperMoistureInputs } from './layers.js?v=gsm-native-times';
import { calculateUpperSnow } from './upper-snow.js?v=section-precipitation-height';
import { EXTERNAL_MODELS, amountHours, expectedTimes, interpolatesUpper, mixedCadence } from './forecast-models.js';

const SOURCE = 'https://openmeteo.s3.amazonaws.com';
const HOUR = 3600000;
const DAY = 24 * HOUR;
const JST = 9 * HOUR;
const LEVELS = [1000, 925, 850, 700, 600, 500, 400, 300, 250, 200, 150, 100];
const MSM_LEVELS = [1000, 975, 950, 925, 900, 850, 800, ...LEVELS.slice(3)];
const analysisLevels = (spec) => spec.name === 'ncep_gfs025' ? MSM_LEVELS : spec.levels;
const GSM = { name: 'jma_gsm', shape: [361, 720], bounds: [-90, -180, 90, 179.5], start: [227, 603],
  grid: [121.5, 23.5, .5, .5, 59, 49], interval: 6 };
const SPEC = {
  msm: {
    surface: { name: 'jma_msm', shape: [505, 481], bounds: [22.4, 120, 47.6, 150], start: [31, 31],
      grid: [121.9375, 23.95, .0625, .05, 450, 463], interval: 1 },
    upper: { name: 'jma_msm_upper_level', shape: [253, 241], bounds: [22.4, 120, 47.6, 150], start: [15, 15],
      grid: [121.875, 23.9, .125, .1, 226, 233], interval: 3, levels: MSM_LEVELS },
  },
  gsm: { surface: GSM, upper: { ...GSM, levels: LEVELS } },
  ...EXTERNAL_MODELS,
};
const SURFACE = {
  rain: ['precipitation', 10, 0, 1000],
  temperature: ['temperature_2m', 10, -100, 75],
  humidity: ['relative_humidity_2m', 10, 0, 100],
  pressure: ['pressure_msl', 10, 750, 1150],
  u: ['wind_u_component_10m', 10, -160, 160],
  v: ['wind_v_component_10m', 10, -160, 160],
  cloud_total: ['cloud_cover', 1, 0, 100],
  cloud_high: ['cloud_cover_high', 1, 0, 100],
  cloud_mid: ['cloud_cover_mid', 1, 0, 100],
  cloud_low: ['cloud_cover_low', 1, 0, 100],
  shortwave: ['shortwave_radiation', 1, 0, 1600],
};
const UPPER = {
  height: ['geopotential_height', 1, -2000, 25000, 9.80665],
  upper_temperature: ['temperature', 10, -120, 75],
  u: ['wind_u_component', 10, -200, 200],
  v: ['wind_v_component', 10, -200, 200],
  omega: ['vertical_velocity', 100, -300, 300],
  upper_humidity: ['relative_humidity', 10, 0, 100],
};
const tileCache = new WeakMap();
const rawCache = new Map();
const timedGridCache = new Map();
const mapRunCache = new Map();
const catalogCache = new Map();
const rainSeriesCache = new Map();
const temperatureSeriesCache = new Map();
const indexInputsCache = new Map();
const indexFieldsCache = new Map();
const upperSnowCache = new Map();
const terrainCache = new Map();
const terrainAboveSea = new WeakMap();
let worker;
let requestId = 0;
const requests = new Map();

const iso = (time) => new Date(time).toISOString().slice(0, 16) + 'Z';
const utcDay = (time) => iso(time).slice(0, 10);
const jstDay = (time) => utcDay(time + JST);
const runPath = (time) => time.slice(0, 10).replaceAll('-', '/') + '/' + time.slice(11, 16).replace(':', '') + 'Z';
const validPath = (time) => time.slice(0, 16).replace(':', '') + '.om';
const modeFor = () => 'data_spatial';

function cached(cache, limit, key, load) {
  const pending = cache.get(key) ?? Promise.resolve().then(load);
  cache.delete(key);
  cache.set(key, pending);
  if (cache.size > limit) cache.delete(cache.keys().next().value);
  pending.catch(() => { if (cache.get(key) === pending) cache.delete(key); });
  return pending;
}

async function get(url, { cache = 'default' } = {}) {
  return fetch(url, { cache, credentials: 'omit', signal: AbortSignal.timeout(12000) });
}

function historyStart(now) {
  const start = new Date(jstDay(now) + 'T00:00:00Z');
  const day = start.getUTCDate();
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth() - 3);
  const monthEnd = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  start.setUTCDate(Math.min(day, monthEnd));
  return start.getTime() - JST;
}

export async function historyCatalog(key, latest, now = Date.now()) {
  if (key === 'ecmwf') {
    const metadata = await regionalIFS();
    const pair = new Map(metadata ? [[metadata.run, { run: metadata.run, source: 'data_spatial' }]] : []);
    return { surface: pair, upper: pair };
  }
  const start = historyStart(now);
  const lists = new Map();
  async function runsFor(domain, spec) {
    const sources = await Promise.all(['data_spatial', 'data_run'].map((source) => {
      const listKey = source + '/' + spec.name;
      const earliest = source === 'data_spatial' ? now - 7 * DAY : start;
      if (!lists.has(listKey)) lists.set(listKey, listRuns(source, spec.name, earliest));
      return lists.get(listKey);
    }));
    const step = key === 'msm' ? 3 : 6;
    const candidates = sources.flat().filter(({ run, source }) => {
      const time = Date.parse(run);
      return time >= start && time <= now && modeFor(time, now) === source &&
        new Date(time).getUTCHours() % step === 0;
    });
    // The newest spatial folder can exist before Open-Meteo finishes writing it.
    const checked = await Promise.all(candidates.map(async (candidate) => {
      if (candidate.source !== 'data_spatial' || !latest[domain] || candidate.run <= latest[domain]) return candidate;
      return await openMetadata(candidate.source, spec, candidate.run) ? candidate : null;
    }));
    return new Map(checked.filter(Boolean).map((candidate) => [candidate.run, candidate]));
  }
  const [surface, upper] = await Promise.all([
    runsFor('surface', SPEC[key].surface), runsFor('upper', SPEC[key].upper),
  ]);
  return { surface, upper };
}

async function regionalIFS() {
  const response = await get(new URL('./data/ifs-upper.json', import.meta.url), { cache: 'no-cache' });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('ECMWF上層の初期値を取得できませんでした。');
  const { run, times, files } = await response.json();
  if (!/^\d{4}-\d{2}-\d{2}T(?:00|06|12|18):00Z$/.test(run) ||
      !Number.isFinite(Date.parse(run)) ||
      JSON.stringify(times) !== JSON.stringify(expectedTimes('ecmwf', run, true)) ||
      !files || typeof files !== 'object') throw new Error('ECMWF上層の配信時刻が一致しません。');
  const stamp = run.replace(/\D/g, '').slice(0, 10);
  const variables = Object.keys(files);
  if (!variables.length || variables.some((name) =>
    !/^(?:geopotential_height|temperature|relative_humidity|wind_[uv]_component|vertical_velocity)_\d{1,4}hPa$/.test(name) ||
    files[name] !== 'ifs-' + stamp + '-' + name + '.om')) throw new Error('ECMWF上層の要素が一致しません。');
  return { run, times, variables: new Set(variables), files, path: 'ifs-upper/' + stamp };
}

export async function latestSourceRun(key, after = '') {
  if (key === 'ecmwf') {
    const metadata = await regionalIFS();
    return metadata?.run > after ? openHistory(key, { run: metadata.run }) : {};
  }
  // Surface and upper-air data can finish in different cycles.
  const sources = new Set(Object.values(SPEC[key]).map(({ name }) => name));
  const runs = await Promise.all([...sources].map(async (name) => {
    const response = await get(SOURCE + '/data_spatial/' + name + '/latest.json', { cache: 'no-cache' });
    if (!response.ok) throw new Error('配信元の最新初期値を取得できませんでした。');
    return Date.parse((await response.json()).reference_time);
  }));
  const first = Math.min(...runs);
  if (!Number.isFinite(first) || first > Date.now()) throw new Error('配信元の最新初期値の形式が不正です。');
  const step = key === 'msm' ? 3 : 6;
  for (let offset = 0; offset < 4; offset += 1) {
    const run = iso(first - offset * step * HOUR);
    if (run <= after) break;
    const pair = await openHistory(key, { run, source: 'data_spatial' });
    if (pair.surface && pair.upper && !pair.missingData) return pair;
  }
  return {};
}

async function listRuns(source, domain, earliest) {
  const prefix = source + '/' + domain + '/';
  const bucket = new URL('/', SOURCE);
  // Group every forecast object for a run under a single prefix ending in Z/.
  const params = new URLSearchParams({
    'list-type': '2', delimiter: 'Z/', prefix, 'start-after': prefix + utcDay(earliest).replaceAll('-', '/') + '/',
  });
  const runs = [];
  const seenTokens = new Set();
  while (true) {
    bucket.search = params;
    const response = await get(bucket);
    if (!response.ok) throw new Error('配信元の初期値一覧を取得できませんでした。');
    const xml = new DOMParser().parseFromString(await response.text(), 'application/xml');
    if (xml.documentElement.localName !== 'ListBucketResult') throw new Error('配信元の初期値一覧を読み取れませんでした。');
    for (const entry of xml.getElementsByTagName('CommonPrefixes')) {
      const path = entry.textContent.trim();
      if (!path.startsWith(prefix)) continue;
      const parts = /^(\d{4})\/(\d{2})\/(\d{2})\/(\d{2})(\d{2})Z\/$/.exec(path.slice(prefix.length));
      if (!parts) continue;
      const [, year, month, day, hour, minute] = parts;
      const run = year + '-' + month + '-' + day + 'T' + hour + ':' + minute + 'Z';
      const time = Date.parse(run);
      if (Number.isFinite(time) && iso(time) === run) runs.push({ run, source });
    }
    const more = xml.getElementsByTagName('IsTruncated')[0]?.textContent;
    if (more === 'false') return runs;
    const token = xml.getElementsByTagName('NextContinuationToken')[0]?.textContent;
    if (more !== 'true' || !token || seenTokens.has(token)) throw new Error('配信元の初期値一覧が途中で途切れました。');
    seenTokens.add(token);
    params.set('continuation-token', token);
  }
}

function decodeMetadata(meta, path, source, spec, run, partial) {
  if (source === 'data_spatial' && !meta.completed && !partial && !spec.name.startsWith('ncep_gfs')) return null;
  if (!meta.valid_times?.length && !meta.completed) return null;
  const reference = Date.parse(run);
  const times = meta.valid_times?.map(time => Date.parse(time));
  const step = spec.interval * HOUR;
  if (Date.parse(meta.reference_time) !== reference || !times?.length || times.length > (spec.varying ? 400 : 120) ||
      !times.every((time, i) => Number.isFinite(time) && time >= reference &&
        (!partial || (time - reference) % step === 0) &&
        (i === 0 || (spec.varying || partial ? time > times[i - 1] : time - times[i - 1] === step))) ||
      !Array.isArray(meta.variables) || !meta.variables.every(name => /^[a-zA-Z0-9_]+$/.test(name))) {
    throw new Error('配信元の予報時刻や要素一覧が一致しません。');
  }
  if (spec.varying) {
    const allowed = new Set(expectedTimes(spec.name === 'ecmwf_ifs' ? 'ecmwf' : 'gfs', run, false));
    if (times.some(time => !allowed.has(iso(time)))) throw new Error('未定義の予報時刻');
  }
  const variables = new Set(meta.variables);
  if (spec.octahedral && variables.has('temperature_2m') && variables.has('dew_point_2m')) variables.add('relative_humidity_2m');
  const date = times.map(iso);
  return { path, times: spec.name === 'ncep_gfs025' ? date.filter(time =>
    (Date.parse(time) - reference) % (3 * HOUR) === 0) : date, variables,
    complete: source !== 'data_spatial' || meta.completed === true };
}

function openMetadata(source, spec, run, partial = false) {
  if (spec.regional) return regionalIFS().then(meta => meta?.run === run ? meta : null);
  const path = source + '/' + spec.name + '/' + runPath(run);
  const key = partial ? path + '/partial' : path;
  const pending = cached(catalogCache, 128, key, async () => {
    const response = await get(SOURCE + '/' + path + '/meta.json');
    if (response.status === 404 || response.status === 403) return null;
    if (!response.ok) throw new Error('配信元の予報情報を取得できませんでした。');
    return decodeMetadata(await response.json(), path, source, spec, run, partial);
  });
  return pending.then((meta) => {
    if ((!meta || !meta.complete) && catalogCache.get(key) === pending) catalogCache.delete(key);
    return meta;
  });
}

function gfsAvailability(run, pair) {
  const unavailable = [];
  const pending = [];
  for (const [domain, label] of [['surface', '地上'], ['upper', '上層']]) {
    const meta = pair[domain]?.archive.meta;
    if (!meta) {
      unavailable.push(label + 'データ全体');
      continue;
    }
    const missing = [];
    let range;
    for (const time of expectedTimes('gfs', run, domain === 'upper')) {
      if (meta.times.includes(time)) {
        range = undefined;
      } else {
        const hour = (Date.parse(time) - Date.parse(run)) / HOUR;
        if (range) range[1] = hour;
        else missing.push(range = [hour, hour]);
      }
    }
    const hours = missing.map(([first, last]) => first === last ? 'FT' + first : 'FT' + first + '〜FT' + last);
    if (hours.length) unavailable.push(label + 'データ ' + hours.join('・'));
    else if (!meta.complete) pending.push(label);
  }
  if (unavailable.length) return '取得元でデータが欠損しています（' + unavailable.join('、') + '）。取得できたデータを表示中です。';
  return pending.length ? '取得元で' + pending.join('・') + 'データの配信完了を確認できていません。' : '';
}

export async function openHistory(key, { run, source = 'data_spatial' }, refresh = false) {
  const specs = SPEC[key];
  const mapKey = [key, source, run].join('/');
  if (refresh) {
    for (const { name } of Object.values(specs)) catalogCache.delete(source + '/' + name + '/' + runPath(run));
    mapRunCache.delete(mapKey);
  }
  const [surfaceMeta, upperMeta] = await Promise.all([
    openMetadata(source, specs.surface, run), openMetadata(source, specs.upper, run),
  ]);
  if (key === 'ecmwf' && (!surfaceMeta || !upperMeta)) return {};
  if (key === 'gfs' && upperMeta?.variables.has('pressure_msl')) surfaceMeta?.variables.add('pressure_msl');
  const pair = {};
  for (const [domain, meta] of Object.entries({ surface: surfaceMeta, upper: upperMeta })) {
    if (!meta) continue;
    const spec = specs[domain];
    const upper = domain === 'upper';
    const runModel = {
      run, grid: spec.grid, interval: spec.interval,
      frames: meta.times.filter((end) => upper || end !== run).map((end) => ({ end })),
      layers: { revision: 3 },
    };
    if (!runModel.frames.length) continue;
    if (upper) {
      runModel.levels = Object.fromEntries(spec.levels
        .filter((level) => Object.values(UPPER).some(([name]) => meta.variables.has(name + '_' + level + 'hPa')))
        .map((level) => [level, {}]));
    }
    const missing = upper ? spec.levels.filter((level) => !runModel.levels[level]) : [];
    const archive = {
      source, missing, spec, meta,
      amountHours: (end) => amountHours(runModel, end, key),
      reason: (level, element) => unavailable(runModel, level, element),
      frame: (level, element, end) => archiveFrame(key, runModel, pair, level, element, end),
    };
    runModel.archive = archive;
    const fullSurface = key !== 'gfs' || expectedTimes('gfs', run, false).length === meta.times.length;
    if (!upper && fullSurface && meta.variables.has('precipitation') && meta.complete) {
      runModel.rain_series = {};
      archive.rainSeries = () => rainSeries(key, runModel);
    }
    pair[domain] = runModel;
  }
  if (pair.surface) {
    const needed = (key === 'gfs' ? LEVELS : specs.upper.levels).filter((level) => level >= 300);
    const missing = needed.filter((level) => [
      'temperature_' + level + 'hPa', 'relative_humidity_' + level + 'hPa',
    ].some((name) => !upperMeta?.variables.has(name)));
    pair.surface.archive.pwReason = missing.length
      ? '可降水量は描画できません。' + missing.join('・') + ' hPa の気温・湿度の組が揃っていません。'
      : ['temperature_2m', 'relative_humidity_2m', 'pressure_msl'].some((name) => !surfaceMeta.variables.has(name))
        ? '可降水量は描画できません。地上の気温・湿度・海面更正気圧の組が揃っていません。' : '';
    if (!pair.surface.archive.pwReason) pair.surface.pw_series = {};
  }
  if (key === 'gfs' && (pair.surface || pair.upper)) pair.missingData = gfsAvailability(run, pair);
  if (refresh) await cached(mapRunCache, 8, mapKey, () => pair);
  return pair;
}

function inputs(element) {
  const moisture = surfaceMoistureInputs(element) ?? upperMoistureInputs(element);
  if (moisture) return moisture;
  if (element === 'wind' || element.endsWith('vorticity')) return ['u', 'v'];
  if (element === 'theta_e' || element === 'wet_area') return ['upper_temperature', 'upper_humidity'];
  if (element === 'snow' || element === 'rain_snow' || element === 'snow_total') return ['rain', 'temperature'];
  if (element === 'rain_total') return ['rain'];
  return [element];
}

function variable(field, level) {
  return level ? UPPER[field]?.[0] + '_' + level + 'hPa' : SURFACE[field]?.[0];
}

function unavailable(model, level, element) {
  const { meta, pwReason } = model.archive;
  if (element === 'pw') return pwReason;
  if (level && !model.levels[level]) return level + ' hPa はこの初期値で配信されていません。';
  const missing = inputs(element).filter((field) => !meta.variables.has(variable(field, level)));
  if (!missing.length) return '';
  if (upperMoistureInputs(element)) {
    return 'この気圧面の' + missing.map((field) => field === 'upper_temperature' ? '気温' : '湿度').join('・') + 'データなし';
  }
  return '必要な配信データなし（' + missing.map((field) => variable(field, level)).join('、') + '）';
}

function sourceRead(request, signal) {
  signal?.throwIfAborted();
  if (!worker) {
    worker = new Worker(new URL('./om-codec/worker.js?v=reuse-1', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: { id, fields, error } }) => {
      requests.get(id)?.(error ? new Error(error) : null, fields);
    };
    worker.onerror = () => {
      worker.terminate();
      worker = undefined;
      for (const finish of requests.values()) finish(new Error('OM decoder unavailable'));
    };
  }
  return new Promise((resolve, reject) => {
    const id = ++requestId;
    function finish(error, fields) {
      if (!requests.delete(id)) return;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve(fields);
    }
    function abort() {
      worker.postMessage({ id, cancel: true });
      finish(signal?.reason ?? new Error('OM request timed out'));
    }
    const timer = setTimeout(abort, 45000);
    requests.set(id, finish);
    signal?.addEventListener('abort', abort, { once: true });
    try { worker.postMessage({ id, request }); }
    catch (error) { finish(error); }
  });
}

function gridWindow({ start, grid }) {
  return [[start[0], start[0] + grid[5]], [start[1], start[1] + grid[4]]];
}

function readSpatial(model, names, end, ranges, signal) {
  const { spec, meta } = model.archive;
  return sourceRead({ ...gridRequest(spec, model.run, [end], ranges ?? gridWindow(spec)),
    names, path: meta.path + '/' + validPath(end),
    whole: spec.name.startsWith('jma_msm'), mode: 'spatial' }, signal);
}

function readSource(model, names, ends, runBased, ranges, precipitationSeries = false) {
  const { source, spec, meta } = model.archive;
  if (!runBased && source === 'data_spatial' && !spec.regional) {
    return readSpatial(model, names, ends[0], ranges);
  }
  const common = gridRequest(spec, model.run, ends, ranges);
  const folder = 'data_run/' + spec.name + '/' + runPath(model.run);
  return Promise.all(names.map((name) => sourceRead({
    ...common, names: [name], path: spec.regional ? meta.files[name] : folder + '/' + name + '.om',
    mode: precipitationSeries ? 'series' : 'run',
  }))).then((results) => Object.assign({}, ...results));
}

async function pressureOnGfsSurface(run, source, ranges, ends, series) {
  const spec = SPEC.gfs.upper;
  const meta = await openMetadata(source, spec, run);
  if (!meta?.variables.has('pressure_msl')) throw new Error('GFSの海面更正気圧がありません。');
  const [west, south, dx, dy] = SPEC.gfs.surface.grid;
  const [gfsSouth, gfsWest] = spec.bounds;
  const [height, width] = spec.shape;
  const [, , gfsDx, gfsDy] = spec.grid;
  const x = ranges[1].map(n => n - SPEC.gfs.surface.start[1]);
  const y = ranges[0].map(n => n - SPEC.gfs.surface.start[0]);
  const columns = x.map((n, i) => Math.min(width, Math.max(0, Math.floor((west + (n - i) * dx - gfsWest) / gfsDx) + 2 * i)));
  const rows = y.map((n, i) => Math.min(height, Math.max(0, Math.floor((south + (n - i) * dy - gfsSouth) / gfsDy) + 2 * i)));
  const { pressure_msl: pressure } = await readSource({ run, archive: { source, spec, meta } },
    ['pressure_msl'], ends, series, [rows, columns]);
  const sourceWidth = columns[1] - columns[0];
  const result = new Float32Array((x[1] - x[0]) * (y[1] - y[0]) * ends.length);
  let out = 0;
  for (let row = y[0]; row < y[1]; row += 1) for (let col = x[0]; col < x[1]; col += 1) {
    const gx = (west + col * dx - gfsWest) / gfsDx - columns[0];
    const gy = (south + row * dy - gfsSouth) / gfsDy - rows[0];
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = gx - x0;
    const fy = gy - y0;
    const cell = y0 * sourceWidth + x0;
    for (let time = 0; time < ends.length; time += 1) {
      const a = pressure[cell * ends.length + time];
      const b = pressure[(cell + 1) * ends.length + time];
      const c = pressure[(cell + sourceWidth) * ends.length + time];
      const d = pressure[(cell + sourceWidth + 1) * ends.length + time];
      result[out++] = (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
    }
  }
  return result;
}

async function sourceGrid(key, model, names, ends, series = false, ranges, useTimeSeries = series) {
  const { spec, source } = model.archive;
  const window = ranges ?? gridWindow(spec);
  const humidity = spec.octahedral && names.includes('relative_humidity_2m');
  const msl = spec.name === 'ncep_gfs013' && names.includes('pressure_msl');
  const omega = key === 'gfs' && spec.levels
    ? names.filter((name) => name.startsWith('vertical_velocity_'))
    : [];
  const fields = new Set(names.filter(name => !(humidity && name === 'relative_humidity_2m') && !(msl && name === 'pressure_msl')));
  if (humidity) {
    fields.add('temperature_2m');
    fields.add('dew_point_2m');
  }
  for (const name of omega) fields.add(name.replace('vertical_velocity_', 'temperature_'));
  const [raw, pressure] = await Promise.all([
    fields.size ? readSource(model, [...fields], ends, useTimeSeries, window, series) : {},
    msl ? pressureOnGfsSurface(model.run, source, window, ends, useTimeSeries) : null,
  ]);
  if (humidity) {
    const vapor = (temp) => Math.exp(17.67 * temp / (temp + 243.5));
    raw.relative_humidity_2m = raw.dew_point_2m.map((td, i) =>
      Math.min(100, 100 * vapor(td) / vapor(raw.temperature_2m[i])));
  }
  if (pressure) raw.pressure_msl = pressure;
  for (const name of omega) {
    const level = Number(name.match(/_(\d+)hPa$/)[1]);
    const temperature = raw['temperature_' + level + 'hPa'];
    raw[name] = raw[name].map((w, i) => -w * 9.80665 * level * 100 / (287.05 * (temperature[i] + 273.15)));
  }
  if (key === 'gfs' && spec.levels) for (const name of names.filter(n => n.startsWith('geopotential_height_'))) {
    raw[name] = raw[name].map((height) => height / UPPER.height[4]);
  }
  return Object.fromEntries(names.map(name => [name, raw[name]]));
}

export function sourceBracket(times, end, intervalHours, interpolate) {
  if (times.includes(end)) return [end];
  if (!interpolate) return [];
  const at = times.findIndex((time) => time > end);
  if (at <= 0 || Date.parse(times[at]) - Date.parse(times[at - 1]) !== intervalHours * HOUR) return [];
  return times.slice(at - 1, at + 1);
}

export function interpolateGrid(before, after, fraction) {
  return Float32Array.from(before, (first, i) => Number.isFinite(first) && Number.isFinite(after[i])
    ? first + fraction * (after[i] - first) : NaN);
}

function weatherTimes(key, model, end) {
  if (!model) return [];
  const { meta, spec } = model.archive;
  const expanded = spec.regional && Date.parse(end) - Date.parse(model.run) > 144 * HOUR;
  return sourceBracket(meta.times, end, expanded ? 6 : spec.interval, interpolatesUpper(key) && Boolean(spec.levels));
}

async function weatherGrid(key, model, names, end, signal) {
  const times = weatherTimes(key, model, end);
  if (!times.length) return null;
  const { meta } = model.archive;
  if (!names.length) return {};
  // A cancellable FT3 selection owns its work. Only complete frames are
  // shared, so a rapid re-selection never inherits an aborted promise.
  if (signal && key === 'msm' && model.archive.source === 'data_spatial' && times.length === 1) {
    return readSpatial(model, names, end, undefined, signal);
  }
  const read = (time) => cached(timedGridCache, 12, [meta.path, time, ...names].join('/'), () =>
    readAirGrid(key, model, names, time));
  if (times.length === 1) return read(times[0]);
  const [before, after] = await Promise.all(times.map(read));
  const fraction = (Date.parse(end) - Date.parse(times[0])) / (Date.parse(times[1]) - Date.parse(times[0]));
  return Object.fromEntries(names.map((name) => [name, interpolateGrid(before[name], after[name], fraction)]));
}

function getMapRun(key, run) {
  const source = modeFor(Date.parse(run), Date.now());
  return cached(mapRunCache, 8, [key, source, run].join('/'), () => openHistory(key, { run, source }));
}

export async function mapFrame(key, domain, run, level, element, end) {
  if (end === run && needsElapsedTime(element)) return {};
  const pair = await getMapRun(key, run);
  return pair[domain] ? pair[domain].archive.frame(level, element, end) : {};
}

async function surfaceMoisture(key, spec, element, [temperature, humidity, pressure]) {
  const { elevation } = pressure ? await modelTerrain(key, spec) : {};
  return sourceRead({ mode: 'moisture-temperature', element, temperature, humidity, pressure, elevation });
}

function upperMoisture(element, level, [temperature, humidity], scale) {
  return sourceRead({ mode: 'moisture-temperature', element, temperature, humidity, level, scale });
}

async function bundledMoistureInputs(key, model, level, end, names, grid) {
  const position = model.frames.findIndex((frame) => frame.end === end);
  if (position < 0 || !grid.every((value, i) => Math.abs(value - model.grid[i]) < 1e-8)) return null;
  return layerFile(model, key, level).then((file) => {
    const start = position * file.gridSize;
    return Promise.all(names.map(async (field) => {
      const values = await file.load(field);
      // Copy only the selected forecast frame when passing it to the worker.
      return values.slice(start, start + file.gridSize);
    }));
  }).catch(() => null);
}

export async function surfaceMoistureFrame(key, model, element, end) {
  const spec = SPEC[key].surface;
  const packed = await bundledMoistureInputs(key, model, undefined, end, surfaceMoistureInputs(element), spec.grid);
  if (packed) return surfaceMoisture(key, spec, element, packed);
  return { ...await mapFrame(key, 'surface', model.run, undefined, element, end), grid: spec.grid };
}

export async function upperMoistureFrame(key, model, level, element, end) {
  const { grid } = SPEC[key].upper;
  const packed = await bundledMoistureInputs(key, model, level, end, upperMoistureInputs(element), grid);
  if (packed?.[0].some((value, i) => value !== MISSING && packed[1][i] > 0)) {
    return upperMoisture(element, level, packed, 10);
  }
  return { ...await mapFrame(key, 'upper', model.run, level, element, end), grid };
}

export async function weatherCloudFrame(key, run, end, signal) {
  const { surface } = await getMapRun(key, run);
  signal?.throwIfAborted();
  if (!surface) return {};
  const fields = WEATHER_CLOUD_FIELDS.filter((field) => surface.archive.meta.variables.has(SURFACE[field][0]));
  const raw = await weatherGrid(key, surface, fields.map((field) => SURFACE[field][0]), end, signal);
  return raw ? Object.fromEntries(fields.map((field) => [field, quantize(raw[SURFACE[field][0]], SURFACE[field])])) : {};
}

function gridMissing(error) {
  return /Unavailable OM forecast time|Missing variable|HTTP (403|404)|No valid data cells/i.test(error.message);
}

function modelTerrain(key, spec) {
  const { name, shape, start: [row, col], grid } = spec;
  return cached(rawCache, 18, key + '/terrain', () => sourceRead({
    path: 'data/' + name + '/static/HSURF.om', mode: 'terrain', whole: key === 'msm',
    shape, names: ['elevation'], ranges: [[row, row + grid[5]], [col, col + grid[4]]],
    octahedral: spec.octahedral ? grid : null,
  }));
}

function pressureAtModelSurface(msl, temperature, elevation) {
  const kelvin = temperature + 273.15;
  return msl * (kelvin / (kelvin + .0065 * elevation)) ** (9.80665 / (287.05 * .0065));
}

function quantize(raw, [, scale, min, max, factor = 1]) {
  const result = new Int16Array(raw.length);
  for (let i = 0; i < result.length; i += 1) {
    const value = raw[i] * factor;
    result[i] = value >= min && value <= max ? Math.round(value * scale) : MISSING;
  }
  return result;
}

export const PROFILE_LAST_HOUR = 39;

function gridRequest(spec, run, ends, ranges) {
  return { shape: spec.shape, bounds: spec.bounds, run: Date.parse(run) / 1000,
    ends: ends.map((end) => Date.parse(end) / 1000), ranges, octahedral: spec.octahedral ? spec.grid : null };
}

async function batch(items, read, signal, onBatch) {
  for (let i = 0; i < items.length; i += 4) {
    signal?.throwIfAborted();
    await Promise.all(items.slice(i, i + 4).map(read));
    signal?.throwIfAborted();
    onBatch?.(i + 4);
  }
  signal?.throwIfAborted();
}

export async function pointFields(key, domain, run, point, fields, [minLevel, maxLevel], signal,
  lastHour = PROFILE_LAST_HOUR, { from = 0, through = lastHour, spatialFirst = false, onProgress } = {}) {
  const spec = SPEC[key][domain];
  const cell = cellIndex(spec.grid, point);
  const rowLevels = analysisLevels(spec)?.filter((level) => level >= minLevel && level <= maxLevel) ?? [null];
  const rows = rowLevels.map((level) => ({ level, fields: {} }));
  if (!cell || !fields.length) return { rows, cell, failed: false };
  const runTime = Date.parse(run);
  const row = Math.floor(cell.index / spec.grid[4]) + spec.start[0];
  const col = cell.index % spec.grid[4] + spec.start[1];
  const ranges = [[row, row + 1], [col, col + 1]];
  let failed = false;
  const surfacePressure = domain === 'surface' && fields.includes('surface_pressure');
  const sourceFields = surfacePressure
    ? [...new Set([...fields.filter((field) => field !== 'surface_pressure'), 'pressure', 'temperature'])]
    : fields;
  const terrain = surfacePressure ? modelTerrain(key, spec).catch(() => {
    failed = true;
    return null;
  }) : null;
  const metadata = async (source) => {
    try {
      const meta = await openMetadata(source, spec, run);
      if (meta && key === 'gfs' && domain === 'surface') {
        const upper = await openMetadata(source, SPEC.gfs.upper, run);
        if (upper?.variables.has('pressure_msl')) meta.variables.add('pressure_msl');
      }
      return meta;
    } catch {
      failed = true;
      return null;
    }
  };
  const [series, spatial] = await Promise.all([metadata('data_run'), metadata('data_spatial')]);
  signal.throwIfAborted();
  const fieldsToRead = rows.flatMap(({ level, fields: values }) => sourceFields.map((field) => {
    const samples = new Int16Array(lastHour + 1).fill(MISSING);
    values[field] = samples;
    return { name: variable(field, level), field, samples, format: (level ? UPPER : SURFACE)[field] };
  }));
  const hour = (end) => (Date.parse(end) - runTime) / HOUR;
  const covers = (field, end) => hour(end) >= from && hour(end) <= through && (field !== 'rain' || hour(end) > 0);
  const readSeries = () => batch(fieldsToRead.filter(({ name }) => series?.variables.has(name)), async (entry) => {
    const { name, field, samples, format, read } = entry;
    const ends = series.times.filter((end) => covers(field, end) && !read?.has(end));
    if (!ends.length) return;
    try {
      const model = { run, archive: { source: 'data_run', spec, meta: series } };
      const result = await sourceGrid(key, model, [name], ends, false, ranges, true);
      const values = quantize(result[name], format);
      ends.forEach((end, i) => { samples[hour(end)] = values[i]; });
      entry.read = new Set([...(read ?? []), ...ends]);
    } catch {
      failed = true;
    }
  }, signal);
  const interpolate = interpolatesUpper(key) && domain === 'upper';
  const result = () => ({
    rows: interpolate ? rows.map(({ level, fields: values }) => ({
      level,
      fields: Object.fromEntries(Object.entries(values).map(([field, samples]) => [field, needsElapsedTime(field)
        ? samples : interpolatePointSeries(samples, spec.interval, spec.regional ? 144 : Infinity)])),
    })) : rows,
    cell, failed,
  });
  async function readSpatial() {
    const remaining = (spatial?.times ?? []).filter((end) => hour(end) >= from && hour(end) <= through).map((end) => ({
      end,
      fields: fieldsToRead.filter(({ name, field, read }) => spatial.variables.has(name) && covers(field, end) && !read?.has(end)),
    })).filter(({ fields }) => fields.length);
    const publish = onProgress && ((position) => {
      const next = remaining[position]?.end;
      // The hourly values before the next native upper-air frame may still depend on it.
      const readyThrough = next ? hour(next) - (interpolate ? spec.interval : 1) : through;
      if (readyThrough >= from) onProgress(result(), readyThrough);
    });
    publish?.(0);
    await batch(remaining, async ({ end, fields }) => {
      const model = { run, archive: { source: 'data_spatial', spec, meta: spatial } };
      const chunks = [];
      const size = spatialFirst ? 24 : fields.length;
      for (let i = 0; i < fields.length; i += size) chunks.push(fields.slice(i, i + size));
      await Promise.all(chunks.map(async (chunk) => {
        try {
          const values = await sourceGrid(key, model, chunk.map(({ name }) => name), [end], false, ranges);
          for (const entry of chunk) {
            entry.samples[hour(end)] = quantize(values[entry.name], entry.format)[0];
            if (spatialFirst) (entry.read ??= new Set()).add(end);
          }
        } catch {
          failed = true;
        }
      }));
    }, signal, publish);
  }
  if (spatialFirst) { await readSpatial(); await readSeries(); }
  else { await readSeries(); await readSpatial(); }
  if (terrain) {
    const terrainGrid = await terrain;
    signal.throwIfAborted();
    const elevation = terrainGrid?.elevation[cell.index];
    const ground = rows[0].fields;
    if (Number.isFinite(elevation)) {
      const values = Float64Array.from(ground.pressure, (_, hour) =>
        pressureAtModelSurface(fieldAt(ground.pressure, hour), fieldAt(ground.temperature, hour), elevation));
      ground.surface_pressure = quantize(values, [null, 10, 400, 1150]);
    }
  }
  return result();
}

function interpolatePointSeries(samples, interval, threeHourLimit) {
  return Float32Array.from(samples, (value, hour) => {
    const step = hour > threeHourLimit ? 6 : interval;
    const offset = hour % step;
    if (!offset) return value;
    const before = samples[hour - offset];
    const after = samples[hour + step - offset];
    if (!Number.isFinite(before) || !Number.isFinite(after) || before === MISSING || after === MISSING) return MISSING;
    return before + (after - before) * offset / step;
  });
}

export async function marinePointFields(key, run, point, seaAt, signal, lastHour) {
  const { grid } = SPEC[key].surface;
  const center = cellIndex(grid, point);
  if (!center) return null;
  const [, , dx, dy] = grid;
  const [lon, lat] = center.coordinates;
  const lonScale = Math.cos(point[1] * Math.PI / 180);
  const candidates = [-1, 0, 1].flatMap((row) => [-1, 0, 1].map((col) => [lon + col * dx, lat + row * dy]))
    .filter((candidate) => cellIndex(grid, candidate))
    .sort((a, b) => distance(a) - distance(b));
  function distance([x, y]) {
    return Math.hypot((x - point[0]) * lonScale, y - point[1]);
  }
  let lookupFailed = false;
  for (const candidate of candidates) {
    signal.throwIfAborted();
    const marine = await seaAt(candidate).catch(() => { lookupFailed = true; return false; });
    signal.throwIfAborted();
    if (marine) return pointFields(key, 'surface', run, candidate, ['pressure', 'temperature', 'humidity'], [0, 0], signal, lastHour);
  }
  if (lookupFailed) throw new Error('Marine grid lookup unavailable');
  return null;
}

export function surfaceTemperatureSeries(key, run, ends) {
  return cached(temperatureSeriesCache, 1, key + '/' + run + '/' + ends.join(','), async () => {
    const spec = SPEC[key].surface;
    const [, , , , width, height] = spec.grid;
    const [row, col] = spec.start;
    const ranges = [[row, row + height], [col, col + width]];
    const [name] = SURFACE.temperature;
    try {
      const series = await openMetadata('data_run', spec, run);
      if (!series?.variables.has(name)) throw new Error('Temperature series unavailable');
      const model = { run, archive: { source: 'data_run', spec, meta: series } };
      const result = await sourceGrid(key, model, [name], ends, false, ranges, true);
      return quantize(result[name], SURFACE.temperature);
    } catch {
      const spatial = await openMetadata('data_spatial', spec, run);
      if (!spatial?.variables.has(name) || !ends.every((end) => spatial.times.includes(end))) {
        throw new Error('Temperature series unavailable');
      }
      const count = ends.length;
      const temperatures = new Int16Array(width * height * count);
      await batch(ends, async (end) => {
        const i = ends.indexOf(end);
        const model = { run, archive: { source: 'data_spatial', spec, meta: spatial } };
        const result = await sourceGrid(key, model, [name], [end], false, ranges);
        const values = quantize(result[name], SURFACE.temperature);
        for (let cell = 0; cell < values.length; cell += 1) temperatures[cell * count + i] = values[cell];
      });
      return temperatures;
    }
  });
}

function archiveFrame(key, model, pair, level, element, end) {
  const { source } = model.archive;
  if (end === model.run && needsElapsedTime(element)) return {};
  const showSnow = element === 'snow' || element === 'rain_snow';
  if (!tileCache.has(model)) tileCache.set(model, new Map());
  return cached(tileCache.get(model), 14, [end, level, showSnow ? 'snow' : element].join('/'), async () => {
    const unavailable = model.archive.reason(level, element);
    if (unavailable) {
      if (end === model.run) return {};
      throw new Error(unavailable);
    }
    try {
      if (element === 'pw') return await water(key, pair, end);
      const names = inputs(element);
      const raw = element === 'rain' || showSnow ? await precipitationGrid(key, model, end)
        : await weatherGrid(key, model, names.map((field) => variable(field, level)), end);
      if (!raw) return {};
      if (showSnow && !raw.temperature_2m) {
        if (element === 'rain_snow') return { rain: quantize(raw.precipitation, SURFACE.rain), snowUnavailable: true };
        throw new Error('この予報時刻の地上気温がありません。');
      }
      if (upperMoistureInputs(element)) {
        // Keep the original humidity precision on dry upper pressure surfaces.
        return await upperMoisture(element, level, names.map((field) => raw[variable(field, level)]), 1);
      }
      const packed = names.map((field) => quantize(raw[variable(field, level)], (level ? UPPER : SURFACE)[field]));
      const [first, second] = packed;
      if (!packed.every((values) => values.some((value) => value !== MISSING))) {
        throw new Error('No valid data cells');
      }
      if (surfaceMoistureInputs(element)) return await surfaceMoisture(key, model.archive.spec, element, packed);
      if (element === 'wind') return { u: first, v: second };
      if (element.endsWith('vorticity')) return { [element]: relativeVorticity(model.grid, first, second, element) };
      if (element === 'theta_e') return { theta_e: equivalentPotentialTemperature(level, first, second) };
      if (element === 'wet_area') return { wet_area: dewpointDepression(first, second) };
      if (showSnow) return { rain: first, snow: snowGrid(first, second) };
      return { [element]: first };
    } catch (error) {
      if (upperMoistureInputs(element) && error.message === 'No valid data cells') {
        throw new Error('この時刻の配信値から露点温度・湿球温度を算出できません。', { cause: error });
      }
      const missing = gridMissing(error);
      if (missing && (end === model.run || !model.archive.meta.times.includes(end))) return {};
      const reason = missing ? 'この予報時刻に必要な格子データがありません。'
        : '気象データを取得できませんでした。もう一度選択してください。';
      throw new Error(source + ' · ' + reason, { cause: error });
    }
  });
}

function rainSeries(key, model) {
  return cached(rainSeriesCache, 1, model.archive.meta.path, async () => {
    const ends = model.frames.map((frame) => frame.end);
    const { precipitation } = await sourceGrid(key, model, ['precipitation'], ends, true);
    const gridSize = model.grid[4] * model.grid[5];
    const rain = new Int16Array(precipitation.length);
    for (let i = 0; i < gridSize; i += 1) for (let t = 0; t < ends.length; t += 1) {
      const value = precipitation[i * ends.length + t];
      rain[t * gridSize + i] = value >= 0 && value <= 1000 ? Math.round(value * 10) : MISSING;
    }
    return { times: [model.run, ...ends], gridSize, rain };
  });
}

// Index maps use the same run and valid time from both grids.
async function readIndexInputs(key, run, end, kind, parcel) {
  const pair = await getMapRun(key, run);
  const { surface, upper } = pair;
  if (!weatherTimes(key, surface, end).length || !weatherTimes(key, upper, end).length) return null;
  if (kind === 'pw') {
    if (surface.archive.pwReason) {
      if (end === run) return null;
      throw new Error(surface.archive.pwReason);
    }
    return water(key, pair, end);
  }

  const isobaric = parcel?.startsWith('p');
  const showalter = SHOWALTER_LEVELS[kind];
  const groundNames = ['temperature_2m', 'pressure_msl'];
  if (!showalter && !isobaric) groundNames.push('relative_humidity_2m');
  const airVariables = upper.archive.meta.variables;
  const temperature = (p) => 'temperature_' + p + 'hPa';
  const humidity = (p) => 'relative_humidity_' + p + 'hPa';
  const hasLevel = (p) => airVariables.has(temperature(p)) && (p < 300 || airVariables.has(humidity(p)));
  const launchPressure = isobaric ? Number(parcel.slice(1)) : null;
  let required = showalter ?? LEVELS;
  if (kind === 'lcl') {
    required = isobaric ? [launchPressure] : parcel === 'sfc' ? [] : LEVELS.filter((p) => p >= 300);
  }
  const levels = showalter || (kind === 'lcl' && (isobaric || parcel === 'sfc')) ? required
    : analysisLevels(upper.archive.spec).filter((p) => hasLevel(p) && (kind !== 'lcl' || p >= 300));
  const upperNames = levels.flatMap((p) => [temperature(p), ...(
    (showalter ? p === showalter[0] : airVariables.has(humidity(p))) ? [humidity(p)] : [])]);
  const needsHumidity = (p) => showalter ? p === showalter[0] : p >= 300;
  const missing = [...new Set([...required, ...(isobaric ? [launchPressure] : [])])]
    .filter((p) => !airVariables.has(temperature(p)) || (needsHumidity(p) && !airVariables.has(humidity(p))));
  if (missing.length || groundNames.some((name) => !surface.archive.meta.variables.has(name))) {
    if (end === run) return null;
    throw new Error(missing.length
      ? missing.join('・') + ' hPa の必要な気温・湿度が配信されていません。'
      : '地上の計算に必要なデータが配信されていません。');
  }
  const [ground, { elevation }, air] = await Promise.all([
    weatherGrid(key, surface, groundNames, end),
    modelTerrain(key, surface.archive.spec),
    weatherGrid(key, upper, upperNames, end),
  ]);
  return { grid: upper.grid, groundGrid: surface.grid, ground, elevation, air, levels };
}

async function readAirGrid(key, upper, names, end) {
  if (!names.length) return {};
  if (key === 'gfs' && upper.archive.spec.levels && names.length > 6) {
    const chunks = [];
    for (let i = 0; i < names.length; i += 6) chunks.push(names.slice(i, i + 6));
    const fields = {};
    await batch(chunks, async (chunk) => Object.assign(fields, await sourceGrid(key, upper, chunk, [end])));
    return fields;
  }
  if (upper.archive.source === 'data_spatial' && !upper.archive.spec.regional) return sourceGrid(key, upper, names, [end]);
  const air = {};
  for (let i = 0; i < names.length; i += 4) {
    Object.assign(air, await sourceGrid(key, upper, names.slice(i, i + 4), [end]));
  }
  return air;
}

function calculateIndexRows(inputs, kind, parcel, firstRow, lastRow, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const calculator = new Worker(new URL('./index-grid.js?v=reuse-1', import.meta.url), { type: 'module' });
    function finish(callback, value) {
      calculator.terminate();
      signal.removeEventListener('abort', abort);
      callback(value);
    }
    const abort = () => finish(reject, signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    calculator.onmessage = ({ data: { fields, error } }) => error
      ? finish(reject, new Error(error)) : finish(resolve, fields);
    calculator.onerror = () => finish(reject, new Error('指数の計算を開始できませんでした。'));
    calculator.postMessage({ ...inputs, kind, parcel, firstRow, lastRow });
  });
}

async function calculateIndex(inputs, kind, parcel, signal) {
  const [,,,, width, height] = inputs.grid;
  if (parcel !== 'mu' || width * height < 10000) {
    return calculateIndexRows(inputs, kind, parcel, 0, height, signal);
  }
  const count = Math.min(4, navigator.hardwareConcurrency || 2);
  const tasks = new AbortController();
  const combined = AbortSignal.any([signal, tasks.signal]);
  try {
    const strips = await Promise.all(Array.from({ length: count }, (_, i) => {
      const first = Math.floor(i * height / count);
      const last = Math.floor((i + 1) * height / count);
      return calculateIndexRows(inputs, kind, parcel, first, last, combined).then((fields) => ({ first, fields }));
    }));
    return Object.fromEntries(Object.keys(strips[0].fields).map((field) => {
      const values = new Float32Array(width * height);
      for (const { first, fields } of strips) values.set(fields[field], first * width);
      return [field, values];
    }));
  } finally {
    tasks.abort();
  }
}

export async function indexFrame(key, run, end, element, signal) {
  const [field, parcel] = element.split('_');
  const kind = ['cape', 'cin', 'lfc', 'el'].includes(field) ? 'convection' : field;
  const frame = [key, run, end].join('/');
  const resultKey = [frame, kind, parcel].join('/');
  let fields = indexFieldsCache.get(resultKey);
  if (!fields) {
    const inputKey = [frame, kind, parcel?.startsWith('p') ? (kind === 'lcl' ? parcel : 'pressure')
      : kind === 'lcl' && parcel === 'sfc' ? 'surface' : 'ground'].join('/');
    try {
      const inputs = await cached(indexInputsCache, 2, inputKey, () => readIndexInputs(key, run, end, kind, parcel));
      signal.throwIfAborted();
      if (inputs === null) return {};
      if (kind === 'pw') return inputs;
      fields = await calculateIndex(inputs, kind, parcel, signal);
    } catch (error) {
      if (signal.aborted) throw signal.reason;
      if (gridMissing(error)) return {};
      if (/[ぁ-ん一-龯]/.test(error.message)) throw error;
      throw new Error('指数の入力データを取得または計算できませんでした。時間をおいて選び直してください。', { cause: error });
    }
    indexFieldsCache.set(resultKey, fields);
    if (indexFieldsCache.size > 8) indexFieldsCache.delete(indexFieldsCache.keys().next().value);
  }
  return { [element]: fields[field] };
}

function terrainElevation(key, grid) {
  return cached(terrainCache, 6, key, async () => {
    if (mixedCadence(key)) {
      const { grid: fineGrid } = SPEC.msm.surface;
      const fine = (await terrainElevation('msm', fineGrid)).map(height => height === MISSING ? NaN : height);
      const [west, south, dx, dy, width, height] = grid;
      return Float32Array.from({ length: width * height }, (_, i) => {
        const point = [west + i % width * dx, south + Math.floor(i / width) * dy];
        return gridSample(fineGrid, point)(fine);
      });
    }
    const data = await cached(terrainCache, 6, 'terrain', async () => {
      const response = await get(new URL('./terrain.json?v=lake-levels-gsm-hourly', import.meta.url));
      if (!response.ok) throw new Error('実標高データを取得できませんでした。');
      return response.json();
    });
    const model = data.models?.[key];
    if (data.schema !== 1 || model?.grid?.length !== 6 || !grid.every((value, i) => value === model.grid[i]) ||
        !Array.isArray(model.cells) || model.cells.length % 2) throw new Error('実標高の格子が一致しません。');
    const values = new Float32Array(grid[4] * grid[5]);
    let start = 0;
    for (let i = 0; i < model.cells.length; i += 2) {
      const end = model.cells[i];
      const height = model.cells[i + 1];
      if (!Number.isInteger(end) || end <= start || end > values.length || !Number.isFinite(height) ||
          (height !== MISSING && (height < -500 || height > 9000))) throw new Error('実標高の格子が不正です。');
      values.fill(height, start, end);
      start = end;
    }
    if (start !== values.length) throw new Error('実標高の格子が途中で途切れています。');
    return values;
  });
}

function calculateSnowFields(input, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./upper-snow.js?v=section-precipitation-height', import.meta.url), { type: 'module' });
    function finish(callback, result) {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
      worker.terminate();
      callback(result);
    }
    const abort = () => finish(reject, signal.reason);
    const fail = () => finish(reject, new Error('降雪（上空考慮）と降水相を計算できませんでした。'));
    const timeout = setTimeout(fail, 15000);
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }) => finish(resolve, data);
    worker.onerror = worker.onmessageerror = fail;
    try { worker.postMessage(input); }
    catch (error) { finish(reject, error); }
  });
}

const snowInputNames = (p) => [variable('upper_temperature', p), variable('height', p)];

function precipitationGrid(key, surface, end) {
  const names = ['precipitation', 'temperature_2m'].filter((name) => surface.archive.meta.variables.has(name));
  const read = () => weatherGrid(key, surface, ['precipitation'], end);
  return names.length === 2 ? weatherGrid(key, surface, names, end).catch(read) : read();
}

function snowLevels(upper) {
  return analysisLevels(upper.archive.spec)
    .filter((p) => snowInputNames(p).every((name) => upper.archive.meta.variables.has(name)));
}

async function classifySnow(grid, upperGrid, levels, ground, air, elevation, signal) {
  const rain = quantize(ground.precipitation, SURFACE.rain);
  const fields = await calculateSnowFields({ grid, upperGrid, air, levels, elevation,
    heightFactor: UPPER.height[4], rain,
    temperature: ground.temperature_2m ? quantize(ground.temperature_2m, SURFACE.temperature) : null }, signal);
  return { ...fields, rain, grid };
}

export function upperSnowFrame(key, run, end) {
  return cached(upperSnowCache, 5, [key, run, end].join('/'), async () => {
    if (end === run) return {};
    const { surface, upper } = await getMapRun(key, run);
    if (!weatherTimes(key, surface, end).length || !weatherTimes(key, upper, end).length) {
      throw new Error('同じ初期値・予報時刻の地上と上層のデータがそろっていません。');
    }
    const levels = snowLevels(upper);
    if (!LEVELS.every((p) => levels.includes(p))) throw new Error('上層の気温と高度がそろっていません。');
    if (!surface.archive.meta.variables.has('precipitation')) throw new Error('この予報時刻に降水量がありません。');
    const [ground, air, elevation] = await Promise.all([
      precipitationGrid(key, surface, end),
      weatherGrid(key, upper, levels.flatMap(snowInputNames), end),
      terrainElevation(key, surface.grid),
    ]);
    return classifySnow(surface.grid, upper.grid, levels, ground, air, elevation);
  });
}

export async function sectionPrecipitationFrame(key, run, end, points, signal) {
  const { upper } = await getMapRun(key, run);
  signal.throwIfAborted();
  if (!upper) throw new Error('降水相に必要な高層データがありません。');
  const levels = snowLevels(upper);
  const [frame, air] = await Promise.all([
    upperSnowFrame(key, run, end),
    weatherGrid(key, upper, levels.flatMap(snowInputNames), end),
  ]);
  signal.throwIfAborted();
  const profiles = points.map((point) => {
    const sample = gridSample(upper.grid, point);
    return levels.map((pressure) => {
      const [temperature, height] = snowInputNames(pressure);
      return { pressure, temperature: sample(air[temperature]), height: sample(air[height]) * UPPER.height[4] };
    });
  });
  return { ...frame, profiles };
}

function pointAirWindow({ grid, start }, [lon, lat]) {
  const [west, south, dx, dy, width, height] = grid;
  const x = (lon - west) / dx;
  const y = (lat - south) / dy;
  if (x < -1e-6 || y < -1e-6 || x > width - 1 + 1e-6 || y > height - 1 + 1e-6) return null;
  const col = Math.min(width - 2, Math.max(0, Math.floor(x)));
  const row = Math.min(height - 2, Math.max(0, Math.floor(y)));
  return {
    grid: [west + col * dx, south + row * dy, dx, dy, 2, 2],
    ranges: [[start[0] + row, start[0] + row + 2], [start[1] + col, start[1] + col + 2]],
  };
}

async function readPointAir(key, upper, times, names, ranges, signal) {
  const { spec, source, meta } = upper.archive;
  const { run } = upper;
  const series = source === 'data_run' ? meta : await openMetadata('data_run', spec, run).catch(() => null);
  if (series && times.every((time) => series.times.includes(time)) && names.every((name) => series.variables.has(name))) {
    const frames = new Map(times.map((time) => [time, {}]));
    try {
      await batch(names, async (name) => {
        const model = { run, archive: { source: 'data_run', spec, meta: series } };
        const { [name]: values } = await sourceGrid(key, model, [name], times, false, ranges, true);
        times.forEach((end, i) => {
          frames.get(end)[name] = Float32Array.from({ length: 4 }, (_, corner) => values[corner * times.length + i]);
        });
      }, signal);
      return frames;
    } catch {
      signal.throwIfAborted();
    }
  }
  const spatial = source === 'data_spatial' ? meta : await openMetadata('data_spatial', spec, run).catch(() => null);
  const frames = new Map();
  if (spatial) {
    await batch(times.filter((time) => spatial.times.includes(time)), async (end) => {
      const model = { run, archive: { source: 'data_spatial', spec, meta: spatial } };
      const fields = await sourceGrid(key, model, names, [end], false, ranges).catch(() => null);
      if (fields) frames.set(end, fields);
    }, signal);
  }
  return frames;
}

async function completePointSnow(key, run, cell, fields, times, signal) {
  const fieldsAt = (end) => (Date.parse(end) - Date.parse(run)) / HOUR;
  const wet = times.filter((time) => fields.rain[fieldsAt(time)] > 0);
  if (!wet.length) return;
  const { upper, surface } = await getMapRun(key, run);
  if (!upper || !surface) return;
  const levels = snowLevels(upper);
  if (!LEVELS.every((p) => levels.includes(p))) return;
  const window = pointAirWindow(upper.archive.spec, cell.coordinates);
  if (!window) return;
  const needed = new Set(wet.flatMap((time) => weatherTimes(key, upper, time)));
  if (!needed.size) return;
  // The OM reader takes a contiguous time range. Fetch only the four cells used by the map's interpolation.
  const ordered = [...needed].sort();
  const nativeTimes = upper.archive.meta.times.filter((time) => time >= ordered[0] && time <= ordered.at(-1));
  const names = levels.flatMap(snowInputNames);
  const [elevation, air] = await Promise.all([
    terrainElevation(key, surface.grid),
    readPointAir(key, upper, nativeTimes, names, window.ranges, signal),
  ]);
  signal.throwIfAborted();
  const grid = [...cell.coordinates, surface.grid[2], surface.grid[3], 1, 1];
  for (const end of wet) {
    const bracket = weatherTimes(key, upper, end);
    const before = air.get(bracket[0]);
    if (!before) continue;
    let inputs = before;
    if (bracket.length === 2) {
      const after = air.get(bracket[1]);
      if (!after) continue;
      const fraction = (Date.parse(end) - Date.parse(bracket[0])) / (Date.parse(bracket[1]) - Date.parse(bracket[0]));
      inputs = Object.fromEntries(names.map((name) => [name, interpolateGrid(before[name], after[name], fraction)]));
    }
    const i = fieldsAt(end);
    const result = calculateUpperSnow({
      grid, upperGrid: window.grid, levels, air: inputs, heightFactor: UPPER.height[4],
      elevation: [elevation[cell.index]], rain: [fields.rain[i]], temperature: [fields.temperature[i]],
    });
    fields.precipitation_phase[i] = result.precipitation_phase[0];
    fields.snow_upper[i] = result.snow_upper[0];
  }
}

export async function pointWeatherForecast(key, run, point, times, signal, onSurface) {
  const lastHour = (Date.parse(times.at(-1)) - Date.parse(run)) / HOUR;
  const requested = ['rain', 'temperature', 'u', 'v', 'humidity', ...WEATHER_CLOUD_FIELDS];
  const { rows, cell } = await pointFields(key, 'surface', run, point, requested, [0, 0], signal, lastHour);
  if (!cell) return { cell: null };
  const { fields } = rows[0];
  fields.precipitation_phase = new Int16Array(lastHour + 1).fill(MISSING);
  fields.snow_upper = Float32Array.from(fields.rain, (value) => value === 0 ? 0 : MISSING);
  const forecast = () => ({ cell, fields: { ...fields, weather: classifyWeather(fields, lastHour + 1, 1) } });
  if (fields.rain.some((value) => value > 0)) onSurface?.(forecast());
  await completePointSnow(key, run, cell, fields, times, signal).catch(() => signal.throwIfAborted());
  return forecast();
}

export async function crossSectionFields(key, run, end, signal, { fullColumn = false } = {}) {
  const { surface, upper } = await getMapRun(key, run);
  signal.throwIfAborted();
  if (!weatherTimes(key, surface, end).length || !upper) {
    throw new Error('この時刻には、同じ初期値の地上・上層データがそろっていません。');
  }
  const times = weatherTimes(key, upper, end);
  if (!times.length) throw new Error('この時刻には上層データがありません。');
  const groundNames = ['temperature_2m', 'relative_humidity_2m', 'pressure_msl'];
  if (groundNames.some((name) => !surface.archive.meta.variables.has(name))) {
    throw new Error('地上の気温・湿度・海面更正気圧がそろっていません。');
  }
  const airVariables = upper.archive.meta.variables;
  const levels = fullColumn && key !== 'gfs' ? [...new Set([...airVariables]
    .map(name => /^(?:geopotential_height|temperature|wind_[uv]_component|vertical_velocity)_(\d+)hPa$/.exec(name))
    .filter(Boolean).map(match => Number(match[1])))].sort((a,b) => b-a)
    : analysisLevels(upper.archive.spec).filter(p => fullColumn || p >= 300);
  const names = (p) => ['temperature_' + p + 'hPa', 'relative_humidity_' + p + 'hPa'];
  if (!fullColumn && names(300).some((name) => !airVariables.has(name))) {
    throw new Error('300 hPaの気温・湿度がそろっていません。');
  }
  const airNames = levels.flatMap((p) => [...names(p), ...['u', 'v', 'omega', 'height'].map((field) => variable(field, p))])
    .filter((name) => airVariables.has(name));
  groundNames.push(...[SURFACE.u[0], SURFACE.v[0]].filter((name) => surface.archive.meta.variables.has(name)));
  if (end !== run && surface.archive.meta.variables.has(SURFACE.rain[0])) {
    groundNames.push(SURFACE.rain[0]);
  }
  const [ground, { elevation }, air] = await Promise.all([
    weatherGrid(key, surface, groundNames, end, signal),
    modelTerrain(key, surface.archive.spec),
    weatherGrid(key, upper, airNames, end, signal),
  ]);
  signal.throwIfAborted();
  // Open-Meteo marks sea cells with -999 in its model elevation grids.
  if (fullColumn && !terrainAboveSea.has(elevation)) {
    terrainAboveSea.set(elevation, elevation.map(height => height <= -999 ? 0 : height));
  }
  const terrain = fullColumn ? terrainAboveSea.get(elevation) : elevation;
  return { surfaceGrid: surface.grid, upperGrid: upper.grid, levels, elevation: terrain, ground, air,
    heightFactor: UPPER.height[4], rainHours: amountHours(surface, end, key), interpolated: times.length > 1 };
}

function specificHumidity(pressure, temperature, humidity) {
  const vapor = humidity / 100 * 6.112 * Math.exp(17.67 * temperature / (temperature + 243.5));
  return vapor >= 0 && vapor < pressure ? .622 * vapor / (pressure - .378 * vapor) : NaN;
}

async function water(key, { surface, upper }, end) {
  if (!weatherTimes(key, surface, end).length || !weatherTimes(key, upper, end).length) return {};
  const levels = analysisLevels(upper.archive.spec).filter(level => level >= 300 && upper.levels[level]);
  const [west, south, dx, dy, width, height] = upper.grid;
  const [sw, ss, sdx, sdy, sWidth, sHeight] = surface.grid;
  const { spec } = surface.archive;
  const names = ['temperature_2m', 'relative_humidity_2m', 'pressure_msl'];
  const profileNames = levels.flatMap((level) => ['temperature_' + level + 'hPa', 'relative_humidity_' + level + 'hPa']);
  const ground = weatherGrid(key, surface, names, end);
  const terrain = modelTerrain(key, spec);
  const profile = weatherGrid(key, upper, profileNames, end);
  const [{ temperature_2m: t, relative_humidity_2m: rh, pressure_msl: msl }, { elevation }, air] =
    await Promise.all([ground, terrain, profile]);
  const pw = new Int16Array(width * height).fill(MISSING);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const row = Math.round((south + y * dy - ss) / sdy);
    const col = Math.round((west + x * dx - sw) / sdx);
    if (row < 0 || row >= sHeight || col < 0 || col >= sWidth) continue;
    const i = y * width + x;
    const s = row * sWidth + col;
    let pressure = pressureAtModelSurface(msl[s], t[s], elevation[s]);
    let q = specificHumidity(pressure, t[s], rh[s]);
    let total = 0;
    for (const p of levels) {
      if (!(p < pressure)) continue;
      const next = specificHumidity(p, air['temperature_' + p + 'hPa'][i], air['relative_humidity_' + p + 'hPa'][i]);
      total += (pressure - p) * (q + next) / 2;
      pressure = p;
      q = next;
    }
    if (pressure === 300 && Number.isFinite(total) && total >= 0 && total * 100 / 9.80665 <= 200) {
      pw[i] = Math.round(total * 1000 / 9.80665);
    }
  }
  if (!pw.some((value) => value !== MISSING)) throw new Error('No valid data cells');
  return { pw, grid: upper.grid };
}

// Keep three hours per archived run and bridge a delayed cycle with its predecessor.
const THREE_HOURS = 3 * HOUR;
const FORECAST_HOURS = [3, 4, 5];
const BRIDGE_HOURS = [6, 7, 8];
const requiredGround = Object.keys(SURFACE).filter(field => field !== 'shortwave').map(field => variable(field));
const requiredAir = MSM_LEVELS.flatMap(level =>
  Object.keys(UPPER).filter(field => field !== 'upper_humidity' || level >= 300)
    .map(field => variable(field, level)));

export function recentRunTimes(now) {
  const newest = Math.floor(now / THREE_HOURS) * THREE_HOURS;
  return Array.from({ length: 56 }, (_, i) => iso(newest - i * THREE_HOURS));
}

function msmRunStart(run) {
  const start = Date.parse(run);
  return Number.isFinite(start) && start % THREE_HOURS === 0 && iso(start) === run ? start : NaN;
}

export function msmForecastHour(run, end) {
  const valid = Date.parse(end);
  const hour = (valid - msmRunStart(run)) / HOUR;
  return Number.isInteger(hour) && hour >= FORECAST_HOURS[0] &&
    hour <= BRIDGE_HOURS.at(-1) && iso(valid) === end ? hour : null;
}

export function msmTimeReached(end, now = Date.now()) {
  return Date.parse(end) <= now;
}

function msmUpperTimes(run, hour) {
  const start = msmRunStart(run);
  const before = start + Math.floor(hour / 3) * THREE_HOURS;
  return hour % 3 === 0 ? [iso(before)] : [iso(before), iso(before + THREE_HOURS)];
}

export function msmHourlySlots(run, surface, upper, hours = FORECAST_HOURS) {
  const start = msmRunStart(run);
  if (!Number.isFinite(start) || !surface || !upper ||
      !requiredGround.every(name => surface.variables.has(name)) ||
      !requiredAir.every(name => upper.variables.has(name))) return [];
  return hours.flatMap(hour => {
    const end = iso(start + hour * HOUR);
    return surface.times.includes(end) && msmUpperTimes(run, hour).every(time => upper.times.includes(time))
      ? [{ run, end, hour }] : [];
  });
}

let msmProgress = [];

async function currentMSMProgress(spec) {
  const root = 'data_spatial/' + spec.name + '/';
  const response = await get(SOURCE + '/' + root + 'in-progress.json', { cache: 'no-cache' });
  if (!response.ok) return null;
  const raw = await response.json();
  const reference = Date.parse(raw.reference_time);
  if (!Number.isFinite(reference)) return null;
  const run = iso(reference);
  if (!Number.isFinite(msmRunStart(run))) return null;
  return { run, meta: decodeMetadata(raw, root + runPath(run), 'data_spatial', spec, run, true) };
}

async function msmInputs(run, progress = msmProgress) {
  return Promise.all(Object.values(SPEC.msm).map((spec, i) => {
    const current = progress[i];
    return current?.run === run && current.meta
      ? current.meta
      : openMetadata('data_spatial', spec, run, true);
  }));
}

// Cap the body itself even when HTTP omits Content-Length or adds compression.
async function limitedBytes(stream, limit) {
  const reader = stream.getReader();
  const bytes = new Uint8Array(limit);
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return bytes.subarray(0, offset);
      if (offset + value.length > limit) {
        void reader.cancel().catch(() => {});
        throw new Error('MSM配信サイズが上限を超えました。');
      }
      bytes.set(value, offset);
      offset += value.length;
    }
  } finally {
    reader.releaseLock();
  }
}

async function msmFeed(path, limit, signal, cache = 'default') {
  const response = await fetch(new URL('../msm-data/' + path, import.meta.url), {
    mode: 'same-origin', credentials: 'omit', redirect: 'error', cache, signal,
  });
  if (response.status !== 200) throw new Error('MSM配信を取得できませんでした。');
  return limitedBytes(response.body, limit);
}

const isSha256 = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const validPhase = phase => isSha256(phase?.sha256) && isSha256(phase.inputs) &&
  Number.isInteger(phase.bytes) && phase.bytes > 0 && phase.bytes <= 220000;

async function indexedSlots(candidates) {
  const bytes = await msmFeed('ft3.json', 32000, AbortSignal.timeout(1500), 'no-cache');
  const list = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const grid = SPEC.msm.surface.grid;
  if (list?.version !== 1 || list.key !== 'msm' || !Array.isArray(list.grid) ||
      list.grid.length !== grid.length || !grid.every((v, i) => list.grid[i] === v) ||
      !Array.isArray(list.runs) || list.runs.length > candidates.length) {
    throw new Error('MSMの一覧または格子が一致しません。');
  }
  const slots = new Map();
  for (const { run, end, phase } of list.runs) {
    if (msmForecastHour(run, end) !== 3) throw new Error('MSMのFT3一覧が不正です。');
    if (slots.has(run)) throw new Error('MSMの初期値が重複しています。');
    if (phase !== undefined && !validPhase(phase)) {
      throw new Error('降水相の配信情報が不正です。');
    }
    slots.set(run, { run, end, hour: 3, phase });
  }
  return candidates.filter(run => slots.has(run)).map(run => slots.get(run));
}

export async function msmHourlyCatalog(now = Date.now(), onUpdate = () => {}) {
  const candidates = recentRunTimes(now);
  const progressPromise = Promise.all(Object.values(SPEC.msm).map(spec => currentMSMProgress(spec).catch(() => null)));
  const indexed = await indexedSlots(candidates).catch(() => []);
  const slots = new Map(indexed.map(slot => [slot.end, slot]));
  const bridges = new Map();
  let newest = indexed[0]?.run;
  function choices() {
    const combined = new Map(slots);
    if (newest) {
      const previous = iso(Date.parse(newest) - THREE_HOURS);
      for (const run of [newest, previous]) {
        for (const slot of bridges.get(run) ?? []) {
          if (!combined.has(slot.end)) combined.set(slot.end, slot);
        }
      }
    }
    return [...combined.values()];
  }
  if (slots.size) onUpdate([...slots.values()], 0);
  const progress = await progressPromise;
  msmProgress = progress;
  let errors = 0;
  await batch(candidates, async run => {
    try {
      const [surface, upper] = await msmInputs(run, progress);
      const regular = msmHourlySlots(run, surface, upper);
      for (const slot of regular) {
        if (!slots.has(slot.end)) slots.set(slot.end, slot);
      }
      if (regular.length && (!newest || run > newest)) newest = run;
      if (newest && Date.parse(run) >= Date.parse(newest) - THREE_HOURS) {
        bridges.set(run, msmHourlySlots(run, surface, upper, BRIDGE_HOURS));
      }
    } catch {
      errors++;
    }
  }, undefined, () => onUpdate(choices(), errors));
  return { slots: choices(), errors };
}

function requireMSMTime(run, end) {
  const hour = msmForecastHour(run, end);
  if (hour === null) throw new Error('この初期値と対象日時の組み合わせは表示できません。');
  if (!msmTimeReached(end)) throw new Error('対象日時に達してから選択できます。');
  return hour;
}

const msmFrames = new Map();
const msmUpperCache = new Map();

function recentValue(cache, key, value) {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > 2) cache.delete(cache.keys().next().value);
  return value;
}

function msmSpatial(run, spec, meta, names, end, signal) {
  return readSpatial({ run, archive: { spec, meta } }, names, end, undefined, signal);
}

async function msmUpperGrid(run, meta, time, signal) {
  const key = run + '/' + time;
  const found = msmUpperCache.get(key);
  if (found) return recentValue(msmUpperCache, key, found);
  const data = await msmSpatial(run, SPEC.msm.upper, meta, requiredAir, time, signal);
  signal.throwIfAborted();
  return recentValue(msmUpperCache, key, data);
}

export async function loadMSMHourly(run, end, signal) {
  const hour = requireMSMTime(run, end);
  signal.throwIfAborted();
  const key = run + '/' + end;
  const found = msmFrames.get(key);
  if (found) return { ...recentValue(msmFrames, key, found), run, end };
  const [surface, upper] = await msmInputs(run);
  signal.throwIfAborted();
  if (!msmHourlySlots(run, surface, upper, [hour]).length) {
    throw new Error('この時刻には、同じ初期値の地上・上層データがそろっていません。');
  }
  const { surface: surfaceSpec, upper: upperSpec } = SPEC.msm;
  const upperTimes = msmUpperTimes(run, hour);
  const [ground, { elevation }, [before, after]] = await Promise.all([
    msmSpatial(run, surfaceSpec, surface, requiredGround, end, signal),
    modelTerrain('msm', surfaceSpec),
    Promise.all(upperTimes.map(time => msmUpperGrid(run, upper, time, signal))),
  ]);
  signal.throwIfAborted();
  requireMSMTime(run, end);
  const fits = (samples, [, , , , width, height]) => samples?.length === width * height;
  if (!requiredAir.every(name => fits(before[name], upperSpec.grid) && (!after || fits(after[name], upperSpec.grid))) ||
      !requiredGround.every(name => fits(ground[name], surfaceSpec.grid))) {
    throw new Error('MSMの格子または要素が不足しています。');
  }
  const air = after ? Object.fromEntries(requiredAir.map(name => [
    name, interpolateGrid(before[name], after[name], (hour % 3) / 3),
  ])) : before;
  // Open-Meteo marks sea cells with -999 in its model elevation grids.
  if (!terrainAboveSea.has(elevation)) {
    terrainAboveSea.set(elevation, elevation.map(height => height <= -999 ? 0 : height));
  }
  const fields = { surfaceGrid: surfaceSpec.grid, upperGrid: upperSpec.grid, levels: MSM_LEVELS,
    elevation: terrainAboveSea.get(elevation), ground, air, heightFactor: UPPER.height[4],
    rainHours: 1, interpolated: Boolean(after) };
  return { ...recentValue(msmFrames, key, fields), run, end };
}

async function sha256(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

// A cached frame can be selected again. Reuse only a verified plane
// bound to that exact immutable input and the same published reference.
const verifiedPhases = new WeakMap();
async function preparedPhase(run, end, { surfaceGrid: grid, ground }, phase, selection) {
  const cached = verifiedPhases.get(ground);
  if (cached && cached.run === run && cached.end === end && cached.sha256 === phase.sha256 &&
      cached.inputs === phase.inputs && cached.bytes === phase.bytes) return cached.plane;
  const signal = AbortSignal.any([selection, AbortSignal.timeout(1500)]);
  // The publisher hashes exactly the two quantized surface inputs of the
  // local classifier, in little-endian order, including any missing cells.
  const size = grid[4] * grid[5];
  const inputs = new DataView(new ArrayBuffer(size * 4));
  const rain = quantize(ground.precipitation, SURFACE.rain);
  const temperature = quantize(ground.temperature_2m, SURFACE.temperature);
  for (let i = 0; i < size; i++) {
    inputs.setInt16(2 * i, rain[i], true);
    inputs.setInt16(2 * (size + i), temperature[i], true);
  }
  if (await sha256(inputs) !== phase.inputs) throw new Error('降水相の地上入力が一致しません。');
  signal.throwIfAborted();
  const compressed = await msmFeed('data/phase-' + phase.sha256 + '.bin', phase.bytes, signal);
  if (compressed.length !== phase.bytes) throw new Error('降水相のサイズが一致しません。');
  if (await sha256(compressed) !== phase.sha256) {
    throw new Error('降水相の内容が一致しません。');
  }
  signal.throwIfAborted();
  const header = new TextEncoder().encode('msm-ft3-v1 ' + run + ' ' + end + '\n');
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate'), { signal });
  const bytes = await limitedBytes(stream, header.length + size);
  signal.throwIfAborted();
  if (bytes.length !== header.length + size || !header.every((v, i) => bytes[i] === v)) {
    throw new Error('降水相の格子または予報時刻が一致しません。');
  }
  const values = new Int16Array(size);
  for (let i = 0; i < size; i++) {
    const value = bytes[header.length + i];
    if (value > 6 && value !== 255) throw new Error('降水相の値が不正です。');
    values[i] = value === 255 ? MISSING : value;
  }
  const plane = { precipitation_phase: values };
  verifiedPhases.set(ground, { run, end, sha256: phase.sha256, inputs: phase.inputs, bytes: phase.bytes, plane });
  return plane;
}

export async function msmHourlyPhase(run, end, fields, signal, phase) {
  const hour = requireMSMTime(run, end);
  signal.throwIfAborted();
  if (fields.run !== run || fields.end !== end) throw new Error('降水相の初期値・予報時刻が一致しません。');
  const { surfaceGrid, upperGrid, ground } = fields;
  if (hour === 3 && validPhase(phase) && typeof DecompressionStream === 'function' && globalThis.crypto?.subtle) {
    try {
      return await preparedPhase(run, end, fields, phase, signal);
    } catch {
      // A missing or stale asset must not disable rain, or revive an old view.
      signal.throwIfAborted();
    }
  }
  // Snow classification uses actual terrain, not the model surface.
  const elevation = await terrainElevation('msm', surfaceGrid);
  signal.throwIfAborted();
  const air = Object.fromEntries(MSM_LEVELS.flatMap(snowInputNames).map(name => [name, fields.air[name]]));
  return classifySnow(surfaceGrid, upperGrid, MSM_LEVELS, ground, air, elevation, signal);
}

export function msmHourlyClouds(run, end, fields, signal) {
  requireMSMTime(run, end);
  signal.throwIfAborted();
  if (fields.run !== run || fields.end !== end) {
    throw new Error('この時刻の雲量を取得できません。');
  }
  const layers = Object.fromEntries(WEATHER_CLOUD_FIELDS.map(field => [
    field, quantize(fields.ground[SURFACE[field][0]], SURFACE[field]),
  ]));
  return { layers, total: layers.cloud_total, totalGrid: fields.surfaceGrid };
}
