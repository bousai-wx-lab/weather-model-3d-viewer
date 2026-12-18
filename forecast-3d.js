import { createVolumeViewer } from './volume-viewer.js?v=locator-names-1';
import { msmFT3Catalog, loadMSMFT3, msmFT3Phase, msmFT3Clouds } from './archive.js?v=reuse-1';
import { municipalityAt, loadAmedasStations } from './geography.js?v=map-labels-1';

const panel = document.querySelector('#volume-dialog');
const forecastAreas = panel.querySelectorAll('.volume-stage, .volume-control-content');
const time = panel.querySelector('#volume-time');
const status = panel.querySelector('#volume-catalog');
let updating = false;
const jst = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const formatTime = value => jst.format(new Date(value));
let viewer, geometry, sectionNames, selectedRun;
let byTime = new Map();
let followNewest = true;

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

function selectSlot() {
  const slot = byTime.get(time.value);
  for (const area of forecastAreas) area.inert = !slot;
  if (!slot) {
    if (selectedRun) viewer.clear();
    selectedRun = undefined;
    return;
  }
  if (selectedRun === slot.run) return;
  selectedRun = slot.run;
  viewer.select({ ...slot, key: 'msm', label: 'MSM', geometry, formatTime,
    loadClouds: (end, grid, signal) => msmFT3Clouds(slot.run, end, grid, signal) });
}

function showSlots(slots, complete) {
  const previous = time.value;
  if (!complete && previous && !slots.some(slot => slot.end === previous)) return;
  if (!complete && !slots.length) return;
  const sorted = slots.slice().sort((a, b) => b.end.localeCompare(a.end));
  byTime = new Map(sorted.map(slot => [slot.end, slot]));
  // The early and final snapshots often contain the same times.
  if (time.length!==sorted.length || sorted.some(({end},i)=>time.options[i].value!==end)) {
    time.replaceChildren(...sorted.map(({ end }) => new Option(formatTime(end), end)));
  }
  // The first list can lag behind the source. Follow newly confirmed slots
  // only during startup, never after an explicit selection or on a refresh.
  if (!followNewest && byTime.has(previous)) time.value = previous;
  if (complete && sorted.length) followNewest = false;
  time.disabled = !sorted.length;
  if (sorted.length) status.hidden = true;
  selectSlot();
}

async function update() {
  if (updating) return;
  updating = true;
  try {
    // Fetch the catalogue and the coast independently. Keep the newest
    // partial list if it arrives before the map can accept a selection.
    let partial;
    const init=async()=>{
      geometry ??= await json('boundaries.json');
      viewer ??= createVolumeViewer(panel,
        (key, run, end, signal) => loadMSMFT3(run, end, signal),
        (key, run, end, fields, signal) => msmFT3Phase(run, end, fields, signal, byTime.get(end)?.phase),
        municipalityAt, geographicNames, loadAmedasStations);
      if (partial) showSlots(partial,false);
    };
    const [, {slots,errors}]=await Promise.all([init(),msmFT3Catalog(Date.now(), slots=>{
      if (viewer) showSlots(slots,false);
      else partial=slots;
    })]);
    showSlots(slots, true);
    status.hidden = slots.length > 0;
    if (!slots.length) status.textContent = errors
      ? '配信元に接続できませんでした。時間をおいて再読み込みしてください。'
      : '直近7日間に地上と上層がそろったFT3がありません。';
  } catch {
    status.hidden = false;
    status.textContent = 'データの確認に失敗しました。時間をおいて再読み込みしてください。';
  } finally {
    updating = false;
  }
}

time.addEventListener('change', () => {
  followNewest = false;
  selectSlot();
});
void update();
setInterval(() => { if (!document.hidden) void update(); }, 10 * 60000);
