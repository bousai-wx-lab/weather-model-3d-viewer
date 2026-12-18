// Search the same local geography as the map labels. Prefectures use the
// corresponding capital city as a camera target, not a bounding-box midpoint.
const capitals = {
  北海道: '札幌市', 岩手県: '盛岡市', 宮城県: '仙台市', 茨城県: '水戸市', 栃木県: '宇都宮市',
  群馬県: '前橋市', 埼玉県: 'さいたま市', 東京都: '東京都', 神奈川県: '横浜市', 石川県: '金沢市',
  山梨県: '甲府市', 愛知県: '名古屋市', 三重県: '津市', 滋賀県: '大津市', 兵庫県: '神戸市',
  島根県: '松江市', 香川県: '高松市', 愛媛県: '松山市', 沖縄県: '那覇市',
};

// Approximate city targets only where the existing city list has no record.
const missingCapitals = [
  ['さいたま市',139.65,35.86], ['千葉市',140.12,35.61], ['奈良市',135.81,34.69],
  ['山口市',131.47,34.18], ['佐賀市',130.30,33.26],
];

const readings = {
  北海道: 'ほっかいどう hokkaido', 札幌: 'さっぽろ sapporo', 青森: 'あおもり aomori',
  岩手: 'いわて iwate', 盛岡: 'もりおか morioka', 宮城: 'みやぎ miyagi', 仙台: 'せんだい sendai',
  秋田: 'あきた akita', 山形: 'やまがた yamagata', 福島: 'ふくしま fukushima',
  茨城: 'いばらき ibaraki', 水戸: 'みと mito', 栃木: 'とちぎ tochigi', 宇都宮: 'うつのみや utsunomiya',
  群馬: 'ぐんま gunma', 前橋: 'まえばし maebashi', 埼玉: 'さいたま saitama', さいたま: 'saitama',
  千葉: 'ちば chiba', 東京: 'とうきょう tokyo', 神奈川: 'かながわ kanagawa', 横浜: 'よこはま yokohama',
  新潟: 'にいがた niigata', 富山: 'とやま toyama', 石川: 'いしかわ ishikawa', 金沢: 'かなざわ kanazawa',
  福井: 'ふくい fukui', 山梨: 'やまなし yamanashi', 甲府: 'こうふ kofu', 長野: 'ながの nagano',
  岐阜: 'ぎふ gifu', 静岡: 'しずおか shizuoka', 愛知: 'あいち aichi', 名古屋: 'なごや nagoya',
  三重: 'みえ mie', 津: 'つ tsu', 滋賀: 'しが shiga', 大津: 'おおつ otsu', 京都: 'きょうと kyoto',
  大阪: 'おおさか osaka', 兵庫: 'ひょうご hyogo', 神戸: 'こうべ kobe', 奈良: 'なら nara',
  和歌山: 'わかやま wakayama', 鳥取: 'とっとり tottori', 島根: 'しまね shimane', 松江: 'まつえ matsue',
  岡山: 'おかやま okayama', 広島: 'ひろしま hiroshima', 山口: 'やまぐち yamaguchi',
  徳島: 'とくしま tokushima', 香川: 'かがわ kagawa', 高松: 'たかまつ takamatsu', 愛媛: 'えひめ ehime',
  松山: 'まつやま matsuyama', 高知: 'こうち kochi', 福岡: 'ふくおか fukuoka', 佐賀: 'さが saga',
  長崎: 'ながさき nagasaki', 熊本: 'くまもと kumamoto', 大分: 'おおいた oita', 宮崎: 'みやざき miyazaki',
  鹿児島: 'かごしま kagoshima', 沖縄: 'おきなわ okinawa', 那覇: 'なは naha',
  函館: 'はこだて hakodate', 旭川: 'あさひかわ asahikawa', 釧路: 'くしろ kushiro',
  北九州: 'きたきゅうしゅう kitakyushu', 浜松: 'はままつ hamamatsu', 川崎: 'かわさき kawasaki',
  富士山: 'ふじさん ふじやま fuji fujisan fujiyama 富士山剣ヶ峰', 高尾山: 'たかおさん takao',
  阿蘇山: 'あそさん aso', 羊蹄山: 'ようていざん yotei', 浅間山: 'あさまやま asama',
  ソウル: 'seoul', 釜山: 'ぷさん busan', 上海: 'しゃんはい shanghai', 台北: 'たいぺい taipei',
};
// English fallbacks for local city records without a Romanized search alias.
const cityNames = {
  八王子: 'Hachioji', いわき: 'Iwaki', 郡山: 'Koriyama', 川越: 'Kawagoe', 下関: 'Shimonoseki',
  八戸: 'Hachinohe', 佐世保: 'Sasebo', 松本: 'Matsumoto', 呉: 'Kure', 長岡: 'Nagaoka',
  弘前: 'Hirosaki', 苫小牧: 'Tomakomai', 帯広: 'Obihiro', 高岡: 'Takaoka', 室蘭: 'Muroran',
  小樽: 'Otaru', 北見: 'Kitami', 酒田: 'Sakata', 鶴岡: 'Tsuruoka', 舞鶴: 'Maizuru', 鹿屋: 'Kanoya',
};

export function regionalEnglishName(name) {
  const short = name === '東京都' ? '東京' : name.replace(/(?:特別|広域)?市$/, '');
  if (Object.hasOwn(cityNames, short)) return cityNames[short];
  if (!Object.hasOwn(readings, short)) return;
  const reading = readings[short].split(' ').find(word => /^[a-z]+$/.test(word));
  return reading && reading[0].toUpperCase() + reading.slice(1);
}

const kinds = {city: '都市', prefecture: '都道府県', mountain: '山岳', landmark: '地点', coordinate: '緯度・経度'};
const outside = '日本域（MSM）の表示範囲外です。';

function normalize(text) {
  return text.normalize('NFKC').toLowerCase()
    .replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 96))
    .replace(/\p{Script=Latin}/gu, c => c.normalize('NFD').replace(/\p{M}/gu, ''))
    .replace(/[\s\p{P}ー<>]+/gu, '');
}

function coordinates(text) {
  const match = text.normalize('NFKC').trim().replace(/−/g, '-')
    .match(/^([+-]?(?:\d+\.?\d*|\.\d+))°?(?:\s*[,、]\s*|\s+)([+-]?(?:\d+\.?\d*|\.\d+))°?$/);
  if (!match) return null;
  const lat = Number(match[1]), lon = Number(match[2]);
  return {name: lat + ', ' + lon, lon, lat, kind: 'coordinate'};
}

function createCatalog(data) {
  const entries = [], cities = new Map(), seen = new Set();
  function add(kind, name, lon, lat, short = name, ...aliases) {
    const id = [name, lon, lat].join('/');
    if (seen.has(id)) return;
    seen.add(id);
    const keys = [name, short, ...(readings[short]?.split(' ') ?? []), ...aliases];
    entries.push({place: {name, lon, lat, kind}, keys: [...new Set(keys.map(normalize))]});
  }
  add('landmark', '東京駅', 139.7671, 35.6812, 'とうきょうえき', 'Tokyo Station', 'Tokyo Eki');
  // Prefer the city reference points to population centres for Osaka and Sendai.
  for (const [name, lon, lat, country] of [...data.places, ...data.cities, ...missingCapitals]) {
    if (country === 'JP' || country === undefined) {
      if (cities.has(name)) continue;
      cities.set(name, [lon, lat]);
    }
    if (name === '東京都') continue;
    const kind = /市$/.test(name) || country === undefined ? 'city' : 'landmark';
    add(kind, name, lon, lat, name.replace(/(?:特別|広域)?市$/, ''));
  }
  for (const [country, name] of data.areas) {
    if (country !== 'JP') continue;
    const short = name.replace(/[都府県]$/, '');
    const point = cities.get(capitals[name] ?? short + '市');
    if (point) add('prefecture', name, ...point, short);
  }
  for (const [name, lon, lat] of data.mountains) {
    const short = name.split(/[＜（]/)[0];
    const labels = name === '御岳（北岳）' ? ['桜島', 'さくらじま', 'Sakurajima'] : [];
    add('mountain', short === '富士山' ? short : name, lon, lat, short, name, ...labels);
  }
  return entries;
}

function lookup(text, entries, inRange) {
  const point = coordinates(text);
  if (point) return inRange(point.lon, point.lat) ? [point] : outside;
  if (/^[+−\-.\d]/.test(text.normalize('NFKC').trim())) return '緯度, 経度の順で入力してください（例 35.36, 138.73）。';
  if (entries === null) return '地名を読み込めませんでした。緯度, 経度で検索できます。';
  if (!entries) return '地名を読み込んでいます。';
  const key = normalize(text);
  if (!key) return '地名または緯度, 経度を入力してください。';
  const mountainKey = key.replace(/^(?:mount|mt)(?=[a-z])/, '');
  const exact = [], prefix = [], partial = [];
  for (const {keys, place} of entries) {
    const target = place.kind === 'mountain' ? mountainKey : key;
    if (keys.includes(target)) exact.push(place);
    else if (keys.some(k => k.startsWith(target))) prefix.push(place);
    else if (keys.some(k => k.includes(target))) partial.push(place);
  }
  const matches = [...exact, ...prefix, ...partial];
  if (!matches.length) return '該当する地名がないか、表示範囲外です。緯度, 経度でも検索できます。';
  const visible = p => inRange(p.lon, p.lat);
  // Never silently substitute an in-range partial match for an out-of-range exact match.
  if (exact.length && !exact.some(visible)) return outside;
  const list = matches.filter(visible).slice(0, 6);
  return list.length ? list : outside;
}

export function bindPlaceSearch(host, onSelect, geographicNames, inRange) {
  const query = document.createElement('div'), input = document.createElement('input');
  const go = document.createElement('button'), results = document.createElement('div');
  const message = document.createElement('small');
  query.className = 'place-query';
  input.type = 'search';
  input.placeholder = '地名または緯度, 経度';
  input.setAttribute('aria-label', '地名または緯度・経度で移動');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.maxLength = 96;
  input.enterKeyHint = 'go';
  go.type = 'button';
  go.textContent = '移動';
  results.className = 'place-results';
  results.id = (host.id || 'place-search') + '-results';
  results.setAttribute('role', 'listbox');
  results.setAttribute('aria-label', '地点の候補');
  input.setAttribute('aria-controls', results.id);
  message.className = 'place-message';
  message.setAttribute('role', 'status');
  query.append(input, go);
  host.replaceChildren(query, results, message);

  let catalog, loading, matches = [], current = 0;
  function close() {
    results.hidden = message.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }
  function highlight(index) {
    current = index;
    for (const [i, button] of Array.from(results.children).entries()) {
      button.setAttribute('aria-selected', String(i === index));
      if (i === index) input.setAttribute('aria-activedescendant', button.id);
    }
  }
  function showMessage(text) {
    close();
    matches = [];
    message.textContent = text;
    message.hidden = false;
  }
  async function loadCatalog() {
    catalog = undefined;
    try {
      const data = await geographicNames();
      if (data) catalog = createCatalog(data);
    } catch {
      // Coordinates remain available if the local name file fails to load.
    }
    catalog ??= null;
    loading = null;
    if (document.activeElement === input && !message.hidden) search();
  }
  function search() {
    close();
    matches = [];
    if (!input.value.trim()) return;
    const result = lookup(input.value, catalog, inRange);
    if (typeof result === 'string') return showMessage(result);
    matches = result;
    results.replaceChildren(...matches.map((place, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.id = results.id + '-' + index;
      button.setAttribute('role', 'option');
      button.tabIndex = -1;
      const name = document.createElement('span'), detail = document.createElement('small');
      name.textContent = place.name;
      detail.textContent = kinds[place.kind] + (place.kind === 'coordinate' ? '' :
        ' · ' + place.lat.toFixed(2) + ', ' + place.lon.toFixed(2));
      button.append(name, detail);
      button.addEventListener('mousedown', event => event.preventDefault());
      button.addEventListener('click', () => select(place));
      return button;
    }));
    results.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    highlight(0);
  }
  function select(place) {
    if (!place) return;
    if (!inRange(place.lon, place.lat)) return showMessage(outside);
    input.value = place.name;
    close();
    input.blur();
    onSelect(place);
  }
  async function submit() {
    if (results.hidden) search();
    if (!matches.length && loading && input.value.trim() && !coordinates(input.value)) {
      const requested = input.value;
      await loading;
      if (document.activeElement !== input || requested !== input.value) return;
    }
    if (matches.length) select(matches[current]);
    else input.focus();
  }
  close();
  input.addEventListener('focus', () => {
    if (!catalog && !loading) loading = loadCatalog();
    search();
  });
  input.addEventListener('compositionstart', close);
  input.addEventListener('input', event => { if (!event.isComposing) search(); });
  input.addEventListener('compositionend', search);
  input.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      input.blur();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      submit();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.hidden) return search();
      highlight((current + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length);
      results.children[current].scrollIntoView({block: 'nearest'});
    }
  });
  go.addEventListener('mousedown', event => event.preventDefault());
  go.addEventListener('click', submit);
  host.addEventListener('focusout', event => {
    if (!host.contains(event.relatedTarget)) close();
  });
}
