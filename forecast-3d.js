import { createVolumeViewer } from './volume-viewer.js?v=msm-bridge-1';
import { msmHourlyCatalog, loadMSMHourly, msmHourlyPhase, msmHourlyClouds, msmTimeReached, recentRunTimes } from './archive.js?v=msm-bridge-1';
import { municipalityAt, loadAmedasStations } from './geography.js?v=map-labels-1';
import { forecastZone, localizeForecastOptions, viewerLanguageChange, viewerMessage } from './viewer-language.js?v=msm-bridge-1';

const panel = document.querySelector('#volume-dialog');
const forecastAreas = panel.querySelectorAll('.volume-stage, .volume-control-content');
const time = panel.querySelector('#volume-time');
const timeLabel = panel.querySelector('#volume-time-label');
const init = panel.querySelector('#volume-init');
const initLabel = panel.querySelector('#volume-init-label');
const status = panel.querySelector('#volume-catalog');
let updating = false;
let viewer, geometry, sectionNames, selected, pending, clockTimer;
let catalogue;
let byTime = new Map();
let followNewest = true;

function updateTimeLabel() {
  timeLabel.textContent = viewerMessage('対象日時（{0}）', forecastZone(time.value || undefined));
}

function localizeTimes() {
  localizeForecastOptions(time, byTime);
  updateTimeLabel();
  if (!init.dateTime) initLabel.textContent = viewerMessage('初期値（{0}）', forecastZone());
}

document.addEventListener(viewerLanguageChange, localizeTimes);
localizeTimes();

async function json(path) {
  const response = await fetch(path, { signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error('地図データを取得できませんでした。');
  return response.json();
}

function geographicNames() {
  return sectionNames ??= json('section-geography.json?v=section-landmarks').catch(() => {
    sectionNames = undefined;
    return null;
  });
}

const sameSlot = (a, b) => a && b && a.run === b.run && a.end === b.end;

async function selectSlot() {
  updateTimeLabel();
  const candidate = byTime.get(time.value);
  const slot = candidate && msmTimeReached(candidate.end) ? candidate : null;
  if (sameSlot(slot, pending?.slot)) return;
  pending?.request.abort();
  pending = undefined;
  if (!slot) {
    if (selected) viewer.clear();
    selected = undefined;
    for (const area of forecastAreas) area.inert = true;
    return;
  }
  if (sameSlot(slot, selected)) return;
  const request = new AbortController();
  pending = {slot, request};
  status.hidden = Boolean(selected);
  status.textContent = '風・気温・湿度の鉛直分布を読み込み中…';
  try {
    // Keep the current 3D scene until the incoming run has passed its grid checks.
    const fields = await loadMSMHourly(slot.run, slot.end, request.signal);
    request.signal.throwIfAborted();
    viewer.select({ ...slot, key: 'msm', label: 'MSM', geometry,
      loadClouds: (end, data, signal) => msmHourlyClouds(slot.run, end, data, signal) }, fields);
    selected = slot;
    for (const area of forecastAreas) area.inert = false;
    status.hidden = true;
  } catch {
    if (request.signal.aborted) return;
    if (selected && byTime.has(selected.end)) {
      time.value = selected.end;
      updateTimeLabel();
    }
    status.textContent = 'この時刻の3Dデータを取得できません。';
    status.hidden = false;
  } finally {
    if (pending?.request === request) pending = undefined;
  }
}

function showSlots({ slots, errors }, complete) {
  const previous = time.value;
  const now = Date.now();
  const recent = new Set(recentRunTimes(now));
  const sorted = slots.filter(slot => recent.has(slot.run) && msmTimeReached(slot.end, now))
    .sort((a, b) => b.end.localeCompare(a.end));
  if (!complete && previous && msmTimeReached(previous, now) && !sorted.some(slot => slot.end === previous)) return;
  if (!complete && !sorted.length && (!previous || msmTimeReached(previous, now))) return;
  const changed = time.length !== sorted.length || sorted.some(({run, end}, i) =>
    time.options[i].value !== end || byTime.get(end)?.run !== run);
  byTime = new Map(sorted.map(slot => [slot.end, slot]));
  if (changed) {
    time.replaceChildren(...sorted.map(({end}) => new Option('', end)));
    localizeTimes();
  }
  // Keep an explicitly chosen hour, or the hour being viewed during flight.
  // When following the latest, a prepared slot becomes selectable at its valid hour.
  if ((!followNewest || panel.hasAttribute('data-bird')) && byTime.has(previous)) time.value = previous;
  time.disabled = !sorted.length;
  if (!sorted.length) {
    status.hidden = false;
    status.textContent = errors
      ? '配信元に接続できませんでした。時間をおいて再読み込みしてください。'
      : '直近7日間に地上と上層がそろった予報がありません。';
  }
  void selectSlot();
}

function updateClock() {
  clearTimeout(clockTimer);
  if (catalogue && !document.hidden) showSlots(catalogue, true);
  const hour = 3600000;
  clockTimer = setTimeout(updateClock, hour - Date.now() % hour);
}

async function update() {
  if (updating) return;
  updating = true;
  try {
    // Fetch the catalogue and the coast independently. Keep the newest
    // partial list if it arrives before the map can accept a selection.
    let partial;
    const init = async () => {
      geometry ??= await json('boundaries.json');
      viewer ??= createVolumeViewer(panel,
        (key, run, end, signal) => loadMSMHourly(run, end, signal),
        (key, run, end, fields, signal) => msmHourlyPhase(run, end, fields, signal,
          byTime.get(end)?.run === run ? byTime.get(end).phase : undefined),
        municipalityAt, geographicNames, loadAmedasStations);
      if (partial) showSlots(partial, false);
    };
    const [, result] = await Promise.all([init(), msmHourlyCatalog(Date.now(), (slots, errors) => {
      partial = { slots, errors };
      if (viewer) showSlots(partial, false);
    })]);
    catalogue = result;
    showSlots(catalogue, true);
  } catch {
    status.hidden = false;
    status.textContent = 'データの確認に失敗しました。時間をおいて再読み込みしてください。';
  } finally {
    updating = false;
  }
}

time.addEventListener('change', () => {
  followNewest = time.value === time.options[0]?.value;
  void selectSlot();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  updateClock();
  void update();
});
updateClock();
void update();
setInterval(() => { if (!document.hidden) void update(); }, 10 * 60000);
