import { messages } from './viewer-language-data.js?v=msm-bridge-1';

const languages = new Map([
  ['ja', ['日本語', '言語']],
  ['en', ['English', 'Language']],
  ['es', ['Español', 'Idioma']],
  ['pt', ['Português', 'Idioma']],
  ['fr', ['Français', 'Langue']],
  ['de', ['Deutsch', 'Sprache']],
  ['zh-Hans', ['简体中文', '语言']],
  ['zh-Hant', ['繁體中文', '語言']],
  ['ko', ['한국어', '언어']],
  ['id', ['Bahasa Indonesia', 'Bahasa']],
  ['hi', ['हिन्दी', 'भाषा']],
  ['ar', ['العربية', 'اللغة']],
  ['ru', ['Русский', 'Язык']],
  ['tr', ['Türkçe', 'Dil']],
  ['vi', ['Tiếng Việt', 'Ngôn ngữ']],
]);
const translationOrder = [...languages.keys()].slice(1);
const requestedLocale = new URL(location.href).searchParams.get('lang');
const storageKey = 'bousai-3d-viewer-language';
const localizedAttributes = ['aria-label', 'aria-valuetext', 'placeholder', 'title', 'alt'];
const ignored = 'script, style, textarea, .viewer-language, [data-forecast-time-label], #volume-names, #volume-location, #volume-eye-altitude, #volume-flight-altitude';
const needsTranslation = /[ぁ-ヿ㐀-鿿]/u;
const escapePattern = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function supportedLocale(value) {
  const tag = value?.toLowerCase().replaceAll('_', '-') || '';
  if (tag === 'zh' || tag.startsWith('zh-')) {
    return /(?:^|-)(?:hant|hk|mo|tw)(?:-|$)/.test(tag) ? 'zh-Hant' : 'zh-Hans';
  }
  const base = tag.split('-')[0];
  return languages.has(base) ? base : undefined;
}

function initialLanguage() {
  const requested = supportedLocale(requestedLocale);
  if (requested) return requested;
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (languages.has(saved)) return saved;
  } catch {
    // A browser may disable storage while keeping the viewer usable.
  }
  return navigator.languages.map(supportedLocale).find(Boolean) ?? 'en';
}

const patterns = Object.entries(messages).filter(([source]) => /\{\d+\}/.test(source)).map(([source, translations]) => {
  const parts = source.split(/\{(\d+)\}/);
  const keys = [];
  const regexp = parts.map((part, i) => {
    if (i % 2 === 0) return escapePattern(part);
    keys.push(part);
    return '([^\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Han}]+?)';
  }).join('');
  return { match: new RegExp('^' + regexp + '$', 'u'), keys, translations };
});

let language = 'ja';
export const viewerLocale = () => language;
export const viewerLanguageChange = 'viewer-language-change';

// Prefer a regional language tag, then the browser's matching regional
// preference. A bare language falls back to its likely territory (en -> US).
function regionalLocale() {
  let locale=new Intl.Locale(language);
  for (const tag of [requestedLocale,...navigator.languages]) {
    if (supportedLocale(tag)!==language) continue;
    try {
      const candidate=new Intl.Locale(tag.replaceAll('_','-'));
      if (candidate.region) { locale=candidate;break; }
    } catch { /* Ignore malformed URL parameters. */ }
  }
  return locale;
}

export function temperatureFormatter() {
  const locale = regionalLocale();
  // Unicode CLDR unitPreferences: temperature / weather.
  const fahrenheit=['BS','BZ','KY','PR','PW','US'].includes(locale.maximize().region);
  if (language==='ja' && !fahrenheit) return c=>Math.round(c)+'℃';
  const number=new Intl.NumberFormat(locale,{style:'unit',unit:fahrenheit?'fahrenheit':'celsius',
    unitDisplay:'short',maximumFractionDigits:0});
  return c=>number.format(Math.round(fahrenheit ? c*1.8+32 : c)||0);
}



// The UI chooses a language; a matching regional tag can refine its clock.
const forecastZones = {
  ja: 'Asia/Tokyo', en: 'America/New_York', es: 'Europe/Madrid',
  pt: 'America/Sao_Paulo', fr: 'Europe/Paris', de: 'Europe/Berlin',
  'zh-Hans': 'Asia/Shanghai', 'zh-Hant': 'Asia/Taipei', ko: 'Asia/Seoul',
  id: 'Asia/Jakarta', hi: 'Asia/Kolkata', ar: 'Asia/Riyadh',
  ru: 'Europe/Moscow', tr: 'Europe/Istanbul', vi: 'Asia/Ho_Chi_Minh',
};
const regionalForecastZones = {
  en: {AU: 'Australia/Sydney', CA: 'America/Toronto', GB: 'Europe/London', IE: 'Europe/Dublin',
    IN: 'Asia/Kolkata', NZ: 'Pacific/Auckland', SG: 'Asia/Singapore', ZA: 'Africa/Johannesburg'},
  es: {AR: 'America/Argentina/Buenos_Aires', BO: 'America/La_Paz', CL: 'America/Santiago',
    CO: 'America/Bogota', CR: 'America/Costa_Rica', CU: 'America/Havana', DO: 'America/Santo_Domingo',
    EC: 'America/Guayaquil', GT: 'America/Guatemala', HN: 'America/Tegucigalpa', MX: 'America/Mexico_City',
    NI: 'America/Managua', PA: 'America/Panama', PE: 'America/Lima', PR: 'America/Puerto_Rico',
    PY: 'America/Asuncion', SV: 'America/El_Salvador', US: 'America/New_York',
    UY: 'America/Montevideo', VE: 'America/Caracas'},
  pt: {AO: 'Africa/Luanda', MZ: 'Africa/Maputo', PT: 'Europe/Lisbon'},
  fr: {BE: 'Europe/Brussels', CA: 'America/Toronto', CH: 'Europe/Zurich'},
  de: {AT: 'Europe/Vienna', CH: 'Europe/Zurich'},
  'zh-Hans': {SG: 'Asia/Singapore'}, 'zh-Hant': {HK: 'Asia/Hong_Kong', MO: 'Asia/Macau'},
  ar: {AE: 'Asia/Dubai', BH: 'Asia/Bahrain', DZ: 'Africa/Algiers', EG: 'Africa/Cairo',
    IQ: 'Asia/Baghdad', JO: 'Asia/Amman', KW: 'Asia/Kuwait', LB: 'Asia/Beirut', LY: 'Africa/Tripoli',
    MA: 'Africa/Casablanca', OM: 'Asia/Muscat', PS: 'Asia/Gaza', QA: 'Asia/Qatar', TN: 'Africa/Tunis'},
};
let forecastClock;

function createForecastClock() {
  const locale = regionalLocale();
  const timeZone = regionalForecastZones[language]?.[locale.region] ?? forecastZones[language];
  const date = new Intl.DateTimeFormat(language === 'ja' ? 'ja-JP' : locale, {
    timeZone, calendar: 'gregory', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const offset = new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'shortOffset' });
  return {
    date: value => date.format(new Date(value)),
    zone: value => language === 'ja' ? 'JST' :
      offset.formatToParts(new Date(value)).find(part => part.type === 'timeZoneName').value
        .replace('GMT', 'UTC').replace(/^UTC[+-]0$/, 'UTC'),
  };
}
const clock = () => forecastClock ??= createForecastClock();
export const forecastDate = value => clock().date(value);
export const forecastZone = (value = Date.now()) => clock().zone(value);
export const forecastDateWithZone = value => forecastDate(value) + ' ' + forecastZone(value);

export function localizeForecastOptions(select, slots) {
  const options = Array.from(select.options);
  const zones = options.map(option => forecastZone(option.value));
  // If daylight saving changes within the list, distinguish both occurrences
  // of a repeated local time directly in the native picker.
  const mixedZones = new Set(zones).size > 1;
  for (const [i, option] of options.entries()) {
    option.textContent = mixedZones ? forecastDate(option.value) + ' ' + zones[i] : forecastDate(option.value);
    option.title = viewerMessage('初期値 {0}', forecastDateWithZone(slots.get(option.value).run));
  }
}

export function viewerMessage(source, ...values) {
  const translations = messages[source];
  const localized = language === 'ja' ? source
    : translations?.[translationOrder.indexOf(language)] ?? translations?.[0] ?? source;
  return localized.replace(/\{(\d+)\}/g, (token, index) => values[index] ?? token);
}

function translate(value) {
  if (language === 'ja' || !needsTranslation.test(value)) return value;
  const source = value.trim();
  const index = translationOrder.indexOf(language);
  let localized = Object.hasOwn(messages, source) ? (messages[source][index] ?? messages[source][0]) : undefined;
  if (localized === undefined) {
    for (const { match, keys, translations } of patterns) {
      const captures = match.exec(source);
      if (!captures) continue;
      localized = (translations[index] ?? translations[0]).replace(/\{(\d+)\}/g, (token, key) => captures[keys.indexOf(key) + 1] ?? token);
      break;
    }
  }
  if (localized === undefined) return value;
  return value.slice(0, value.indexOf(source)) + localized + value.slice(value.indexOf(source) + source.length);
}

const textSources = new WeakMap();
const attributeSources = new WeakMap();

function translateText(node) {
  const parent = node.parentElement;
  if (!parent || parent.closest(ignored + ', #volume-names, .locator-labels')) return;
  const rendered = node.data;
  const previous = textSources.get(node);
  const original = previous?.rendered === rendered ? previous.original : rendered;
  if (!needsTranslation.test(original)) return;
  const result = translate(original);
  textSources.set(node, { original, rendered: result });
  if (rendered !== result) {
    // Preserve the form value when a legacy option uses its label as its value.
    if (parent.tagName === 'OPTION' && !parent.hasAttribute('value')) parent.value = parent.value;
    node.data = result;
  }
}

function translateAttribute(element, name) {
  if (element.closest(ignored)) return;
  const rendered = element.getAttribute(name);
  const remembered = attributeSources.get(element) ?? new Map();
  if (rendered === null) {
    remembered.delete(name);
    return;
  }
  const previous = remembered.get(name);
  const original = previous?.rendered === rendered ? previous.original : rendered;
  if (!needsTranslation.test(original)) {
    remembered.delete(name);
    return;
  }
  const result = translate(original);
  remembered.set(name, { original, rendered: result });
  attributeSources.set(element, remembered);
  if (rendered !== result) element.setAttribute(name, result);
}

function translateTree(root) {
  if (!root.isConnected) return;
  if (root.nodeType === Node.TEXT_NODE) {
    translateText(root);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE || root.closest(ignored)) return;
  for (const name of localizedAttributes) {
    if (root.hasAttribute(name)) translateAttribute(root, name);
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return node.nodeType === Node.ELEMENT_NODE && node.matches(ignored) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.nodeType === Node.TEXT_NODE) translateText(node);
    else for (const name of localizedAttributes) {
      if (node.hasAttribute(name)) translateAttribute(node, name);
    }
  }
}

const selector = document.querySelector('.viewer-language-select');
if (selector) {
  const section = selector.closest('.viewer-language');
  const options = [...languages].map(([locale, [name]]) => {
    const option = new Option(name, locale);
    option.lang = locale;
    option.dir = 'auto';
    return option;
  });
  selector.replaceChildren(...options);
  const observer = new MutationObserver(mutations => {
    for (const mutation of mutations) {
      if (mutation.type === 'characterData') translateText(mutation.target);
      else if (mutation.type === 'attributes') translateAttribute(mutation.target, mutation.attributeName);
      else for (const node of mutation.addedNodes) translateTree(node);
    }
    observer.takeRecords();
  });
  function applyLanguage(locale) {
    observer.disconnect();
    language = locale;
    forecastClock = undefined;
    selector.value = locale;
    const [name, labelText] = languages.get(locale);
    selector.setAttribute('aria-label', locale === 'en' ? 'Language' : `Language · ${labelText}`);
    selector.title = `Language · ${name}`;
    document.documentElement.lang = locale;
    // Keep the geographical controls and map orientation in place when labels are RTL.
    if (section) section.dir = 'ltr';
    selector.dir = locale === 'ar' ? 'rtl' : 'ltr';
    translateTree(document.body);
    if (locale !== 'ja') observer.observe(document.body, {
      subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: localizedAttributes,
    });
    document.dispatchEvent(new Event(viewerLanguageChange));
  }
  applyLanguage(initialLanguage());
  selector.addEventListener('change', () => {
    const selected = selector.value;
    if (!languages.has(selected)) return;
    try {
      window.localStorage.setItem(storageKey, selected);
    } catch {
      // The choice still applies to the current page.
    }
    const url = new URL(location.href);
    if (url.searchParams.has('lang')) {
      url.searchParams.set('lang', selected);
      history.replaceState(history.state, '', url);
    }
    applyLanguage(selected);
  });
}
