import { createVolumeViewer } from './volume-viewer.js?v=msm-ft3-1';
import { msmFT3Catalog, loadMSMFT3, msmFT3Phase, msmFT3Clouds } from './archive.js?v=msm-ft3-1';
import { municipalityAt, loadAmedasStations } from './geography.js?v=1';

const panel = document.querySelector('#volume-dialog');
const body = panel.querySelector('.volume-body');
const time = panel.querySelector('#volume-time');
const status = panel.querySelector('#volume-catalog');
const refresh = panel.querySelector('#volume-refresh');
const jst = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const formatTime = value => jst.format(Date.parse(value));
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

function selectSlot(force = false) {
  const slot = byTime.get(time.value);
  body.inert = !slot;
  if (!slot) {
    if (selectedRun) viewer.clear();
    selectedRun = adjacentRun = undefined;
    return;
  }
  const nextTime = new Date(Date.parse(slot.end) + interval).toISOString().slice(0, 16) + 'Z';
  const nextWind = byTime.get(nextTime);
  if (!force && selectedRun === slot.run && adjacentRun === nextWind?.run) return;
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
  selectSlot();
}

async function update(force = false) {
  if (refresh.disabled) return;
  refresh.disabled = true;
  status.textContent = 'MSMのFT3を確認中…';
  try {
    geometry ??= await json('boundaries.json');
    viewer ??= createVolumeViewer(panel,
      (key, run, end, signal) => loadMSMFT3(run, end, signal),
      (key, run, end) => msmFT3Phase(run, end),
      municipalityAt, geographicNames, loadAmedasStations);
    const { slots, errors } = await msmFT3Catalog(Date.now(), slots => showSlots(slots, false));
    showSlots(slots, true);
    if (force && slots.length && panel.querySelector('#volume-message').textContent) selectSlot(true);
    status.textContent = slots.length
      ? '直近7日間 · ' + slots.length + '回' + (errors ? ' · 一部の回を確認できません' : '')
      : errors ? '配信元に接続できませんでした。時間をおいて一覧を更新してください。'
        : '直近7日間に地上と上層がそろったFT3がありません。';
  } catch {
    status.textContent = 'データの確認に失敗しました。時間をおいて一覧を更新してください。';
  } finally {
    refresh.disabled = false;
  }
}

time.addEventListener('change', () => selectSlot());
refresh.addEventListener('click', () => update(true));
void update();
setInterval(() => { if (!document.hidden) void update(); }, 10 * 60000);
