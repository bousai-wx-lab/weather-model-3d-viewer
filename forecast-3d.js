import { createVolumeViewer } from './volume-viewer.js?v=flight-lock-resume-1';
import { msmFT3Catalog, loadMSMFT3, msmFT3Phase, msmFT3Clouds } from './archive.js?v=msm-ft3-1';
import { municipalityAt, loadAmedasStations } from './geography.js?v=1';

const panel = document.querySelector('#volume-dialog');
const body = panel.querySelector('.volume-body');
const time = panel.querySelector('#volume-time');
const status = panel.querySelector('#volume-catalog');
let updating = false;
const jst = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const formatTime = value => jst.format(new Date(value));
const interval = 3 * 3600000;
let viewer, geometry, sectionNames, selectedRun, adjacentRun;
let byTime = new Map();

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
  body.inert = !slot;
  if (!slot) {
    if (selectedRun) viewer.clear();
    selectedRun = adjacentRun = undefined;
    return;
  }
  const nextTime = new Date(Date.parse(slot.end) + interval).toISOString().slice(0, 16) + 'Z';
  const nextWind = byTime.get(nextTime);
  if (selectedRun === slot.run && adjacentRun === nextWind?.run) return;
  selectedRun = slot.run;
  adjacentRun = nextWind?.run;
  viewer.select({ ...slot, nextWind, key: 'msm', label: 'MSM', geometry, formatTime,
    loadClouds: (end, grid) => msmFT3Clouds(slot.run, end, grid) });
}

function showSlots(slots, complete) {
  const previous = time.value;
  if (!complete && previous && !slots.some(slot => slot.end === previous)) return;
  if (!complete && !slots.length) return;
  const sorted = slots.slice().sort((a, b) => b.end.localeCompare(a.end));
  byTime = new Map(sorted.map(slot => [slot.end, slot]));
  time.replaceChildren(...sorted.map(({ end }) => new Option(formatTime(end), end)));
  if (byTime.has(previous)) time.value = previous;
  time.disabled = !sorted.length;
  if (sorted.length) status.hidden = true;
  selectSlot();
}

async function update() {
  if (updating) return;
  updating = true;
  try {
    geometry ??= await json('boundaries.json');
    viewer ??= createVolumeViewer(panel,
      (key, run, end, signal) => loadMSMFT3(run, end, signal),
      (key, run, end) => msmFT3Phase(run, end),
      municipalityAt, geographicNames, loadAmedasStations);
    const { slots, errors } = await msmFT3Catalog(Date.now(), slots => showSlots(slots, false));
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

time.addEventListener('change', () => selectSlot());
void update();
setInterval(() => { if (!document.hidden) void update(); }, 10 * 60000);
