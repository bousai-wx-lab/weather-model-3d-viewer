const MEASUREMENT_ID = "G-RF9J07BRFP";
const PAGE_URL = "https://bousai-wx-lab.github.io/weather-model-3d-viewer/";
const PAGE_TITLE = "Weather Model 3D Viewer | Bousai Wx Lab";
const CHOICE_KEY = "weather-model-3d-viewer.analytics";
const COOKIE_PATH = "/weather-model-3d-viewer/";
const COOKIE_DOMAIN = "bousai-wx-lab.github.io";
const COOKIE_PREFIX = "wm3d";
const DISABLE_TAG = "ga-disable-" + MEASUREMENT_ID;

const panel = document.getElementById("analytics-consent");
const settings = document.getElementById("analytics-settings");
const accept = document.getElementById("analytics-accept");
const decline = document.getElementById("analytics-decline");
let loaded = false;

function savedChoice() {
  try {
    return window.localStorage.getItem(CHOICE_KEY);
  } catch {
    return null;
  }
}

function rememberChoice(choice) {
  try {
    window.localStorage.setItem(CHOICE_KEY, choice);
    return true;
  } catch {
    return false;
  }
}

function gtag() {
  window.dataLayer.push(arguments);
}

function enableAnalytics() {
  window[DISABLE_TAG] = false;
  if (loaded) return;
  // The Google tag can inspect the live address even with page_location set.
  // This tool has no URL-based state, so drop query and fragment before it runs.
  if (window.location.search || window.location.hash) {
    window.history.replaceState(window.history.state, "", COOKIE_PATH);
  }
  loaded = true;

  window.dataLayer = window.dataLayer || [];
  gtag("consent", "default", {
    analytics_storage: "granted",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });
  gtag("js", new Date());
  const page = {page_location: PAGE_URL, page_title: PAGE_TITLE, page_referrer: "about:blank"};
  gtag("set", page);
  gtag("set", "linker", {accept_incoming: false});
  gtag("config", MEASUREMENT_ID, {
    ...page,
    send_page_view: true,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    ignore_referrer: true,
    cookie_prefix: COOKIE_PREFIX,
    cookie_path: COOKIE_PATH,
    cookie_domain: COOKIE_DOMAIN,
    cookie_expires: 60 * 24 * 60 * 60,
    cookie_update: false,
    cookie_flags: "SameSite=Lax;Secure",
  });

  const script = document.createElement("script");
  script.async = true;
  script.referrerPolicy = "no-referrer";
  script.src = "https://www.googletagmanager.com/gtag/js?id=" + MEASUREMENT_ID;
  document.head.append(script);
}

function disableAnalytics(reload) {
  window[DISABLE_TAG] = true;
  if (!loaded) return;

  const cookies = [COOKIE_PREFIX + "_ga", COOKIE_PREFIX + "_ga_" + MEASUREMENT_ID.slice(2)];
  for (const name of cookies) {
    document.cookie = `${name}=; Max-Age=0; Path=${COOKIE_PATH}; SameSite=Lax; Secure`;
    document.cookie = `${name}=; Max-Age=0; Path=${COOKIE_PATH}; Domain=${COOKIE_DOMAIN}; SameSite=Lax; Secure`;
  }
  // Reload without the Google script or its listeners after consent is withdrawn.
  if (reload) window.location.reload();
}

function showPanel(show, focus = false) {
  if (!show && panel.contains(document.activeElement)) settings.focus();
  panel.hidden = !show;
  settings.setAttribute("aria-expanded", String(show));
  if (show && focus) decline.focus();
}

function choose(choice) {
  const saved = rememberChoice(choice);
  showPanel(false);
  if (choice === "allow") enableAnalytics();
  else disableAnalytics(saved);
}

// Ignore other sites and sibling tools on the same GitHub Pages host.
const isPublishedPage = window.location.origin + window.location.pathname === PAGE_URL;
if (isPublishedPage) {
  settings.hidden = false;
  settings.addEventListener("click", () => showPanel(panel.hidden, panel.hidden));
  accept.addEventListener("click", () => choose("allow"));
  decline.addEventListener("click", () => choose("deny"));
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") showPanel(false);
  });

  const choice = savedChoice();
  if (choice === "allow") enableAnalytics();
  else window[DISABLE_TAG] = true;
  if (choice !== "allow" && choice !== "deny") showPanel(true);
  window.addEventListener("storage", (event) => {
    if (event.key !== CHOICE_KEY && event.key !== null) return;
    const choice = savedChoice();
    showPanel(choice !== "allow" && choice !== "deny");
    if (choice === "allow") enableAnalytics();
    else disableAnalytics(true);
  });
}
