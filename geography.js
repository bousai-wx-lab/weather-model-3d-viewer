const MUNICIPALITY_URL = 'https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress';
const MUNICIPALITY_NAMES_URL = 'https://maps.gsi.go.jp/js/muni.js';
let municipalityNames;
async function locationResponse(url, signal) {
  const timeout = AbortSignal.timeout(7000);
  const response = await fetch(url, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok) throw new Error('Location data unavailable');
  return response;
}

async function readMunicipalityNames() {
  const source = await (await locationResponse(MUNICIPALITY_NAMES_URL)).text();
  const names = new Map();
  // Read the published names as text without executing the source as JavaScript.
  const entry = /^GSI\.MUNI_ARRAY\["(\d{4,5})"\]\s*=\s*'\d{1,2},([^,']+),\1,([^']+)';/gm;
  for (const [, code, prefecture, municipality] of source.matchAll(entry)) {
    names.set(code.padStart(5, '0'), { prefecture, municipality: municipality.replace(/\s+/g, '') });
  }
  if (!names.size) throw new Error('Municipality names unavailable');
  return names;
}

export async function municipalityAt([lon, lat], signal) {
  const query = new URLSearchParams({ lon, lat });
  const response = await locationResponse(MUNICIPALITY_URL + '?' + query, signal);
  const { results } = await response.json();
  const code = results?.muniCd;
  if (typeof code !== 'string' || !/^\d{4,5}$/.test(code)) return null;
  signal.throwIfAborted();
  municipalityNames ??= readMunicipalityNames().catch((error) => {
    municipalityNames = undefined;
    throw error;
  });
  return (await municipalityNames).get(code.padStart(5, '0')) ?? null;
}


const amedasTable = 'https://www.jma.go.jp/bosai/amedas/const/amedastable.json';
let amedasRequest;
function stationCoordinate(value, limit) {
  if (!Array.isArray(value)) return NaN;
  const [degrees, minutes] = value;
  if (!Number.isInteger(degrees) || !Number.isFinite(minutes) || minutes < 0 || minutes >= 60) return NaN;
  const coordinate = degrees + Math.sign(degrees || 1) * minutes / 60;
  return Math.abs(coordinate) <= limit ? coordinate : NaN;
}

export function loadAmedasStations() {
  return amedasRequest ??= (async () => {
    const response = await fetch(amedasTable, {
      credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error('アメダス地点情報を取得できません');
    const table = await response.json();
    const stations = [];
    for (const row of Object.values(table)) {
      const lon = stationCoordinate(row?.lon, 180);
      const lat = stationCoordinate(row?.lat, 90);
      if (Number.isFinite(lon + lat) && typeof row.kjName === 'string' && row.kjName.trim()) {
        const english = typeof row.enName === 'string' ? row.enName.trim() : '';
        stations.push({ point: [lon, lat], name: row.kjName.trim(), english });
      }
    }
    if (!stations.length) throw new Error('アメダス地点情報がありません');
    return stations;
  })().catch((error) => {
    amedasRequest = undefined;
    throw error;
  });
}

