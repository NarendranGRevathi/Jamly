import * as S from './store.js';
import * as T from './traffic.js';
import * as G from './geo.js';
import { CITIES } from './cities.js';

/* =========================================================
   Helpers
   ========================================================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (n, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const units = () => S.settings.units;
const dist = (m) => G.fmtDist(m, units());
const mqDesk = matchMedia('(min-width: 900px)');
const mqDark = matchMedia('(prefers-color-scheme: dark)');

const SEV = [
  { label: 'Unknown', color: 'var(--sev0)', hex: '#8b93a7' },
  { label: 'Light', color: 'var(--sev1)', hex: '#f2a900' },
  { label: 'Moderate', color: 'var(--sev2)', hex: '#ff6b1a' },
  { label: 'Heavy', color: 'var(--sev3)', hex: '#e5243b' },
  { label: 'Closed', color: 'var(--sev4)', hex: '#8e1b58' },
];
const sev = (mag) => SEV[mag] || SEV[0];
const GROUP = {
  jam: { label: 'Jams', icon: 'car' },
  accident: { label: 'Accidents', icon: 'alert' },
  closure: { label: 'Closures', icon: 'block' },
  works: { label: 'Works', icon: 'cone' },
  weather: { label: 'Weather', icon: 'cloud' },
  other: { label: 'Other', icon: 'alert' },
};

let toastTimer;
function toast(msg, ms = 3200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

function vibrate(p) { try { navigator.vibrate?.(p); } catch { /* not supported */ } }

/* =========================================================
   Theme
   ========================================================= */
const isDark = () => S.settings.theme === 'dark' || (S.settings.theme === 'auto' && mqDark.matches);
function applyTheme() {
  const dark = isDark();
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('meta[name="theme-color"]').content = dark ? '#0c0f17' : '#f6f7fb';
}
applyTheme();

/* =========================================================
   Map
   ========================================================= */
// Map tiles. With a TomTom key (needed for live traffic anyway), Streets and Night use TomTom's
// map tiles, which are part of the same free plan. Without one, they fall back to OpenStreetMap.
const TT_TILE = 'https://api.tomtom.com/map/1/tile';
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const ESRI_LABELS = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';
const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
const TT_ATTR = '&copy; <a href="https://www.tomtom.com" target="_blank" rel="noopener">TomTom</a>';
const ESRI_ATTR = 'Imagery &copy; Esri, Maxar, Earthstar Geographics';

/* ---------- TomTom key check ----------
   Map tiles and traffic tiles fail silently when TomTom refuses a key, so we test it once
   and show the exact reason instead of a blank map. */
let keyProblem = null; // null = fine or unknown; { status, msg } = refused
const keyBad = () => !!(keyProblem && S.tomtomKey());

async function checkKey() {
  keyProblem = null;
  const key = S.tomtomKey();
  if (!key) return;
  try {
    const r = await fetch(`https://api.tomtom.com/map/1/tile/basic/main/0/0/0.png?key=${encodeURIComponent(key)}&tileSize=256`, { credentials: 'omit', cache: 'no-store' });
    if (r.ok) return;
    let msg = '';
    try {
      const t = await r.text();
      try { const j = JSON.parse(t); msg = j.detailedError?.message || j.errorText || j.message || ''; } catch { msg = t.replace(/<[^>]*>/g, ' '); }
      msg = msg.replace(/\s+/g, ' ').trim().slice(0, 180);
    } catch { /* ignore */ }
    keyProblem = { status: r.status, msg };
  } catch {
    if (navigator.onLine !== false) keyProblem = { status: 0, msg: '' };
  }
}

function keyProblemHTML() {
  const p = keyProblem || {};
  const why = p.status === 0
    ? 'TomTom could not be reached. This usually means the key is not allowed on this website.'
    : p.status === 401
      ? `TomTom does not recognise this key (error 401${p.msg ? `: “${esc(p.msg)}”` : ''}). The saved key is wrong or incomplete.`
      : `TomTom answered <b>${p.status}</b>${p.msg ? `: “${esc(p.msg)}”` : ''}.`;
  return `<div class="empty">
    <div class="empty-art warn">${ic('key')}</div>
    <h3>TomTom refused the API key</h3>
    <p>${why} The map below uses OpenStreetMap until this is fixed. Live traffic is paused.</p>
    <ul class="tips left">
      <li>${ic('check')}<span>In the TomTom dashboard, open your key and check <b>Map Display API</b>, <b>Traffic API</b>, <b>Search API</b> and <b>Routing API</b> are all ticked.</span></li>
      <li>${ic('check')}<span>If you set allowed domains, include <b>${esc(location.hostname)}</b> (or remove the restriction).</span></li>
      <li>${ic('check')}<span>Copy the key again (the long “API key”, not its name). New keys can take a few minutes to start working.</span></li>
    </ul>
    <a class="btn btn-ghost" href="https://developer.tomtom.com/user/me/apps" target="_blank" rel="noopener">${ic('external')}Open TomTom dashboard</a>
    <button class="btn btn-primary" data-act="recheck">${ic('refresh')}Check again</button>
  </div>`;
}

function basemapLayers(id) {
  const key = keyBad() ? '' : S.tomtomKey();
  const tt = (style) => [`${TT_TILE}/basic/${style}/{z}/{x}/{y}.png?key=${encodeURIComponent(key)}&tileSize=256`, { maxNativeZoom: 20, attribution: TT_ATTR }];
  const osm = (extra = {}) => [OSM_TILES, { maxNativeZoom: 19, attribution: OSM, ...extra }];
  switch (id) {
    case 'satellite': return [[ESRI, { maxNativeZoom: 19, attribution: ESRI_ATTR }]];
    case 'hybrid': return [
      [ESRI, { maxNativeZoom: 19, attribution: ESRI_ATTR }],
      [ESRI_LABELS, { maxNativeZoom: 19, pane: 'labels' }],
    ];
    case 'terrain': return [['https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { subdomains: 'abc', maxNativeZoom: 17, attribution: `${OSM}, SRTM | &copy; <a href="https://opentopomap.org" target="_blank" rel="noopener">OpenTopoMap</a> (CC-BY-SA)` }]];
    case 'dark': return [key ? tt('night') : osm({ className: 'tiles-night' })];
    default: return [key ? tt('main') : osm()];
  }
}
const BASE_IDS = new Set(['streets', 'satellite', 'hybrid', 'terrain', 'dark']);
const DARK_BASES = new Set(['dark', 'satellite', 'hybrid']);

function parseHash() {
  const m = location.hash.match(/^#(\d{1,2}(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const [z, lat, lng] = m.slice(1).map(Number);
  if (Math.abs(lat) > 85 || Math.abs(lng) > 540) return null;
  return { z, lat, lng };
}
const start = parseHash();

const map = L.map('map', {
  zoomControl: false,
  worldCopyJump: true,
  minZoom: 2,
  maxZoom: 20,
  zoomSnap: 0.5,
  tap: true,
}).setView(start ? [start.lat, start.lng] : [24, 12], start ? start.z : 3);
map.attributionControl.setPrefix(false).setPosition('bottomleft');
map.createPane('traffic').style.zIndex = 350;
map.createPane('labels').style.zIndex = 380;
map.getPane('traffic').style.pointerEvents = 'none';
map.getPane('labels').style.pointerEvents = 'none';

async function applyKey() {
  await checkKey();
  setBasemap(baseId || defaultBase());
  scan();
  renderAhead();
}

let baseGroup = null;
let baseId = null;
const defaultBase = () => S.settings.basemap || (isDark() ? 'dark' : 'streets');

function setBasemap(id, remember = false) {
  if (!BASE_IDS.has(id)) id = 'streets';
  if (baseGroup) map.removeLayer(baseGroup);
  baseGroup = L.layerGroup(basemapLayers(id).map(([url, o]) => L.tileLayer(url, { maxZoom: 20, detectRetina: false, ...o }))).addTo(map);
  baseId = id;
  if (remember) S.save({ basemap: id });
  document.body.dataset.base = id;
  $$('#baseGrid .base-opt').forEach((b) => b.classList.toggle('active', b.dataset.id === id));
  refreshFlow();
}

/* ---------- live traffic flow tiles ---------- */
let flowLayer = null;
let flowErrShown = 0;
function refreshFlow() {
  if (flowLayer) { map.removeLayer(flowLayer); flowLayer = null; }
  const key = S.tomtomKey();
  const on = S.settings.traffic && !!key && !keyBad();
  $('#btnTraffic').setAttribute('aria-pressed', String(S.settings.traffic));
  $('#btnTraffic').classList.toggle('on', S.settings.traffic);
  $('#optTraffic').checked = S.settings.traffic;
  $('#legend').classList.toggle('show', on);
  if (!on) return;
  const style = DARK_BASES.has(baseId) ? 'relative0-dark' : 'relative0';
  flowLayer = L.tileLayer(T.flowTileUrl(key, style), {
    pane: 'traffic', maxZoom: 20, maxNativeZoom: 20, opacity: 0.95, updateWhenZooming: false,
    attribution: 'Traffic &copy; <a href="https://www.tomtom.com" target="_blank" rel="noopener">TomTom</a>',
  });
  flowLayer.on('tileerror', () => {
    if (checkKey.running || Date.now() - flowErrShown < 60000) return;
    checkKey.running = true;
    flowErrShown = Date.now();
    applyKey().then(() => {
      if (keyBad()) { setTab('hot'); toast('TomTom refused the API key. See the Hotspots panel for why.', 5000); }
      else toast('Live traffic tiles could not load. Check your connection.');
    }).finally(() => { checkKey.running = false; });
  });
  flowLayer.addTo(map);
}

/* =========================================================
   Hotspots (incidents in view)
   ========================================================= */
const hsLayer = L.layerGroup().addTo(map);
const hsCanvas = L.canvas({ padding: 0.4, tolerance: 6 });
let incidents = [];
let hsState = 'idle';
let hsError = '';
let hsFilter = 'all';
let hsCtrl = null;
let lastScan = 0;
const MIN_SCAN_ZOOM = 9;

function scanBox() {
  const c = map.getCenter().wrap();
  const b = map.getBounds();
  let halfLat = (b.getNorth() - b.getSouth()) / 2;
  let halfLon = Math.min(180, (b.getEast() - b.getWest()) / 2);
  const kmH = halfLat * 2 * 111.32;
  const kmW = halfLon * 2 * 111.32 * Math.cos((c.lat * Math.PI) / 180);
  const area = kmH * kmW;
  const MAX = 9500; // TomTom limit is 10,000 km²
  if (area > MAX) { const f = Math.sqrt(MAX / area); halfLat *= f; halfLon *= f; }
  return G.boxAround(c.lat, c.lng, halfLat, halfLon);
}

async function scan() {
  const key = S.tomtomKey();
  if (!S.settings.hotspots) { hsLayer.clearLayers(); incidents = []; return renderHot('off'); }
  if (!key) { hsLayer.clearLayers(); incidents = []; return renderHot('nokey'); }
  if (keyBad()) { hsLayer.clearLayers(); incidents = []; return renderHot('badkey'); }
  if (map.getZoom() < MIN_SCAN_ZOOM) { hsLayer.clearLayers(); incidents = []; return renderHot('zoom'); }
  hsCtrl?.abort();
  const ctrl = new AbortController();
  hsCtrl = ctrl;
  setScanning(true);
  try {
    const list = await T.incidents(key, scanBox(), ctrl.signal);
    list.sort((a, b) => T.score(b) - T.score(a));
    incidents = list;
    lastScan = Date.now();
    drawHotspots();
    renderHot('ok');
  } catch (e) {
    if (e.name === 'AbortError') return;
    hsError = e.message;
    renderHot('error');
  } finally {
    if (hsCtrl === ctrl) setScanning(false);
  }
}
const scanSoon = debounce(scan, 600);

function setScanning(on) {
  document.body.classList.toggle('scanning', on);
  $('#hotPanel .scan-btn')?.classList.toggle('spin', on);
}

const filtered = () => (hsFilter === 'all' ? incidents : incidents.filter((i) => i.group === hsFilter));
const pinAt = (i) => i.latlngs[0];

function pinIcon(i) {
  return L.divIcon({
    className: 'hs-pin-wrap',
    html: `<div class="hs-pin${i.mag >= 3 ? ' pulse' : ''}" style="--c:${sev(i.mag).hex}">${ic(GROUP[i.group].icon)}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
}

function drawHotspots() {
  hsLayer.clearLayers();
  for (const i of filtered()) {
    const color = sev(i.mag).hex;
    if (!i.isPoint) {
      L.polyline(i.latlngs, { renderer: hsCanvas, color: '#fff', weight: 9, opacity: 0.85, interactive: false, lineCap: 'round' }).addTo(hsLayer);
      L.polyline(i.latlngs, { renderer: hsCanvas, color, weight: 5, opacity: 1, lineCap: 'round' })
        .on('click', () => openIncident(i)).addTo(hsLayer);
    }
    if (i.isPoint || i.mag >= 2 || i.group !== 'jam') {
      L.marker(pinAt(i), { icon: pinIcon(i), title: `${i.label}: ${sev(i.mag).label}`, riseOnHover: true })
        .on('click', () => openIncident(i)).addTo(hsLayer);
    }
  }
}

function incidentTitle(i) {
  if (i.group === 'jam') return i.mag >= 1 && i.mag <= 3 ? `${sev(i.mag).label} traffic` : 'Traffic jam';
  return i.label;
}
function roadLine(i) {
  const roads = i.roads.length ? `<span class="road-chip">${esc(i.roads.slice(0, 2).join(' / '))}</span>` : '';
  const ft = i.from && i.to ? `${esc(i.from)} <span class="arrow">→</span> ${esc(i.to)}` : esc(i.from || i.to || i.desc || '');
  return `${roads}<span class="ft">${ft}</span>`;
}

function incidentCard(i, { near } = {}) {
  const s = sev(i.mag);
  const delay = i.delay >= 30 ? `<span class="delay" style="--c:${s.hex}">+${G.fmtDur(i.delay)}</span>` : '';
  const meta = [i.length ? `${dist(i.length)} long` : '', near != null ? `${dist(near)} away` : ''].filter(Boolean).join(' · ');
  return `
    <span class="inc-ic" style="--c:${s.hex}">${ic(GROUP[i.group].icon)}</span>
    <span class="inc-main">
      <span class="inc-top"><b>${esc(incidentTitle(i))}</b>${i.mag > 0 && (s.label !== 'Closed' || i.group !== 'closure') ? `<span class="sev-chip" style="--c:${s.hex}">${s.label}</span>` : ''}${delay}</span>
      <span class="inc-road">${roadLine(i)}</span>
      ${meta ? `<span class="inc-meta">${meta}</span>` : ''}
    </span>`;
}

function popupHTML(i) {
  const [lat, lng] = pinAt(i);
  const since = i.start ? new Date(i.start) : null;
  const sinceTxt = since && !Number.isNaN(+since) ? `Since ${since.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '';
  return `<div class="pop">
    <div class="inc static">${incidentCard(i)}</div>
    ${i.desc && i.desc !== i.label ? `<p class="pop-desc">${esc(i.desc)}</p>` : ''}
    ${sinceTxt ? `<p class="pop-since">${ic('clock')}${sinceTxt}</p>` : ''}
    <div class="pop-actions">
      <button class="chip-btn" data-act="sv" data-lat="${lat}" data-lng="${lng}">${ic('pegman')}Street view</button>
      <button class="chip-btn" data-act="dir" data-lat="${lat}" data-lng="${lng}" data-name="${esc(i.from || i.roads[0] || 'Incident')}">${ic('route')}Route</button>
    </div>
  </div>`;
}

function popupOpts() {
  const vis = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--sheet-visible'), 10) || 0;
  return {
    maxWidth: Math.min(320, window.innerWidth - 48), minWidth: Math.min(260, window.innerWidth - 64), className: 'jam-popup',
    autoPanPaddingTopLeft: mqDesk.matches ? [440, 90] : [16, 90], autoPanPaddingBottomRight: [70, vis + 20],
  };
}

function openIncident(i, fly = false) {
  map.closePopup();
  const show = () => L.popup(popupOpts()).setLatLng(pinAt(i)).setContent(popupHTML(i)).openOn(map);
  if (!fly) return show();
  const b = L.latLngBounds(i.latlngs);
  map.once('moveend', show);
  if (i.isPoint || b.getNorthEast().equals(b.getSouthWest())) map.flyTo(pinAt(i), Math.max(map.getZoom(), 15), { duration: 0.8 });
  else map.flyToBounds(b, { ...fitPad(), maxZoom: 16, duration: 0.8 });
}

function summaryHTML(list) {
  const heavy = list.filter((i) => i.mag >= 3).length;
  const jams = list.filter((i) => i.group === 'jam').length;
  const totalDelay = list.reduce((s, i) => s + i.delay, 0);
  return `<div class="stats">
    <div class="stat"><b>${list.length}</b><span>reports</span></div>
    <div class="stat sev3"><b>${heavy}</b><span>heavy</span></div>
    <div class="stat"><b>${jams}</b><span>jams</span></div>
    <div class="stat"><b>${totalDelay ? G.fmtDur(totalDelay) : '0 min'}</b><span>delay</span></div>
  </div>`;
}

function renderHot(state) {
  hsState = state;
  const el = $('#hotPanel');
  const badge = $('#hotBadge');
  const heavy = incidents.filter((i) => i.mag >= 3).length;
  badge.hidden = !(state === 'ok' && heavy);
  badge.textContent = heavy > 99 ? '99+' : heavy;

  const head = (sub) => `<div class="panel-head"><div><h2 class="panel-h">Hotspots in view</h2><p class="muted small">${sub}</p></div>
    <button class="icon-btn scan-btn${document.body.classList.contains('scanning') ? ' spin' : ''}" data-act="rescan" aria-label="Refresh hotspots">${ic('refresh')}</button></div>`;

  if (state === 'nokey') {
    el.innerHTML = `<div class="empty">
      <div class="empty-art">${ic('key')}</div>
      <h3>Connect live traffic</h3>
      <p>Jamly uses TomTom's live traffic for hotspots, routes and alerts. Add a free key to switch it on. The map, satellite, terrain and street view already work.</p>
      <a class="btn btn-ghost" href="https://developer.tomtom.com/user/register" target="_blank" rel="noopener">${ic('external')}Get a free key</a>
      <button class="btn btn-primary" data-act="settings" data-focus="key">${ic('key')}Add key</button>
    </div>`;
    return;
  }
  if (state === 'badkey') { el.innerHTML = keyProblemHTML(); return; }
  if (state === 'off') {
    el.innerHTML = `<div class="empty"><div class="empty-art">${ic('flame')}</div><h3>Hotspots are hidden</h3>
      <p>Turn them on to see jams, accidents and closures on the map.</p>
      <button class="btn btn-primary" data-act="hotspots-on">Show hotspots</button></div>`;
    return;
  }
  if (state === 'zoom' || state === 'idle') {
    el.innerHTML = `${head('Zoom in to a city or road to scan it.')}
      <div class="empty compact"><div class="empty-art globe">${ic('globe')}</div>
      <p>The coloured roads show live speed everywhere. Zoom in, or pick a place, to list every jam and incident in that area.</p>
      <div class="row-btns"><button class="btn btn-primary" data-act="locate">${ic('locate')}Near me</button>
      <button class="btn btn-ghost" data-act="tab" data-tab="explore">${ic('globe')}Busy cities</button></div></div>`;
    return;
  }
  if (state === 'error') {
    el.innerHTML = `${head('Something went wrong')}<div class="empty compact"><div class="empty-art warn">${ic('alert')}</div>
      <p>${esc(hsError)}</p><button class="btn btn-primary" data-act="rescan">${ic('refresh')}Try again</button></div>`;
    return;
  }

  const time = new Date(lastScan).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const counts = incidents.reduce((m, i) => ((m[i.group] = (m[i.group] || 0) + 1), m), {});
  const chips = ['all', 'jam', 'accident', 'closure', 'works', 'weather']
    .filter((g) => g === 'all' || counts[g])
    .map((g) => `<button class="chip${hsFilter === g ? ' active' : ''}" data-act="filter" data-g="${g}">${g === 'all' ? 'All' : GROUP[g].label}<i>${g === 'all' ? incidents.length : counts[g]}</i></button>`)
    .join('');

  if (!incidents.length) {
    el.innerHTML = `${head(`Updated ${time}`)}<div class="empty compact"><div class="empty-art ok">${ic('check')}</div>
      <h3>All clear here</h3><p>No jams or incidents are reported in this area right now.</p></div>`;
    return;
  }
  const list = filtered();
  const center = map.getCenter();
  el.innerHTML = `${head(`Updated ${time} · worst first`)}
    ${summaryHTML(incidents)}
    <div class="chips" role="toolbar" aria-label="Filter">${chips}</div>
    <div class="list">${list.slice(0, 120).map((i, n) => `<button class="inc" data-act="inc" data-i="${incidents.indexOf(i)}" style="--d:${Math.min(n, 12) * 25}ms">${incidentCard(i, { near: me ? G.distance(me, pinAt(i)) : null })}</button>`).join('')}</div>
    ${list.length > 120 ? `<p class="muted small center">Showing the worst 120 of ${list.length}. Zoom in for more.</p>` : ''}`;
  void center;
}

setInterval(() => {
  if (document.visibilityState === 'visible' && hsState === 'ok' && Date.now() - lastScan > 120000) scan();
}, 30000);

/* =========================================================
   My location
   ========================================================= */
let me = null; // { lat, lng, acc, heading, speed }
let meMarker = null;
let meAcc = null;

function setMe(pos, prev) {
  const c = pos.coords;
  let heading = Number.isFinite(c.heading) && (c.speed ?? 0) > 1 ? c.heading : null;
  if (heading == null && prev && G.distance(prev, { lat: c.latitude, lng: c.longitude }) > 20) {
    heading = G.bearing(prev, { lat: c.latitude, lng: c.longitude });
  }
  if (heading == null && me?.heading != null && (c.speed ?? 0) > 0.5) heading = me.heading;
  me = { lat: c.latitude, lng: c.longitude, acc: c.accuracy, heading, speed: c.speed };
  const ll = [me.lat, me.lng];
  if (!meMarker) {
    meAcc = L.circle(ll, { radius: me.acc, className: 'me-acc', interactive: false, weight: 1 }).addTo(map);
    meMarker = L.marker(ll, {
      icon: L.divIcon({ className: 'me-wrap', html: '<div class="me"><i class="me-cone"></i><i class="me-dot"></i></div>', iconSize: [64, 64], iconAnchor: [32, 32] }),
      interactive: false, keyboard: false, zIndexOffset: 1000,
    }).addTo(map);
  } else {
    meMarker.setLatLng(ll);
    meAcc.setLatLng(ll).setRadius(me.acc);
  }
  const el = meMarker.getElement()?.querySelector('.me');
  if (el) {
    el.classList.toggle('has-heading', heading != null);
    if (heading != null) el.style.setProperty('--h', `${heading}deg`);
  }
  return me;
}

function geoError(err) {
  if (err?.code === 1) return 'Location permission is off. Allow it in your browser to see traffic near you.';
  if (err?.code === 3) return 'Finding your location took too long. Try again outside or near a window.';
  return 'Your location is not available right now.';
}

function getPosition(opts = {}) {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject({ code: 2 });
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 20000, ...opts });
  });
}

async function locate() {
  const btn = $('#btnLocate');
  btn.classList.add('busy');
  try {
    const pos = await getPosition();
    setMe(pos);
    map.flyTo([me.lat, me.lng], Math.max(map.getZoom(), 14), { duration: 1.1 });
  } catch (e) {
    toast(geoError(e), 4500);
  } finally {
    btn.classList.remove('busy');
  }
}

/* =========================================================
   Traffic ahead (drive watch)
   ========================================================= */
let watchId = null;
let follow = true;
let lastAheadAt = 0;
let lastAheadPos = null;
let aheadList = [];
let aheadStatus = '';
let aheadCtrl = null;
const alerted = new Set();

function setRadius(r) {
  S.save({ radius: r });
  $$('.seg-opt').forEach((b) => b.classList.toggle('active', +b.dataset.r === r));
  if (watchId != null) fetchAhead(true);
}

function startDrive() {
  if (!S.tomtomKey()) { renderAhead(); return; }
  if (!('geolocation' in navigator)) { toast('Location is not available on this device.'); return; }
  let prev = me;
  follow = true;
  aheadStatus = 'Finding you…';
  alerted.clear();
  watchId = navigator.geolocation.watchPosition(
    (pos) => {
      const p = setMe(pos, prev);
      prev = { lat: p.lat, lng: p.lng };
      if (follow) map.panTo([p.lat, p.lng], { animate: true, duration: 0.6 });
      const moved = lastAheadPos ? G.distance(lastAheadPos, p) : Infinity;
      if (moved > 800 || Date.now() - lastAheadAt > 60000) fetchAhead();
      else updateAheadDistances();
    },
    (err) => { toast(geoError(err), 4500); stopDrive(); },
    { enableHighAccuracy: true, maximumAge: 4000, timeout: 30000 },
  );
  document.body.classList.add('driving');
  if (!mqDesk.matches) setSheet('peek');
  map.setZoom(Math.max(map.getZoom(), 14));
  renderAhead();
  // Keep the screen awake while driving, where supported.
  navigator.wakeLock?.request('screen').then((l) => { wakeLock = l; }).catch(() => {});
}
let wakeLock = null;

function stopDrive() {
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  aheadCtrl?.abort();
  document.body.classList.remove('driving');
  wakeLock?.release?.().catch(() => {});
  wakeLock = null;
  hideAlert();
  renderAhead();
}

async function fetchAhead(force = false) {
  if (!me) return;
  if (!force && aheadCtrl && Date.now() - lastAheadAt < 8000) return;
  aheadCtrl?.abort();
  const ctrl = new AbortController();
  aheadCtrl = ctrl;
  lastAheadAt = Date.now();
  lastAheadPos = { lat: me.lat, lng: me.lng };
  try {
    const r = S.settings.radius || 10;
    const list = await T.incidents(S.tomtomKey(), G.boxKm(me.lat, me.lng, r), ctrl.signal);
    aheadList = list;
    aheadStatus = '';
    updateAheadDistances();
  } catch (e) {
    if (e.name === 'AbortError') return;
    aheadStatus = e.message;
    renderAhead();
  }
}

function computeAhead() {
  if (!me) return [];
  const r = (S.settings.radius || 10) * 1000;
  return aheadList
    .map((i) => {
      const n = G.nearestVertex(me, i.latlngs);
      const brg = G.bearing(me, n.pt);
      const off = me.heading == null ? 0 : G.angleDiff(brg, me.heading);
      return { i, d: n.d, brg, ahead: me.heading == null || off <= 55 || n.d < 150 };
    })
    .filter((x) => x.d <= r && x.ahead)
    .sort((a, b) => a.d - b.d);
}

function updateAheadDistances() {
  renderAhead();
  if (!S.settings.alerts || watchId == null) return;
  const hit = computeAhead().find((x) => x.d < 3000 && (x.i.mag >= 2 || x.i.group === 'closure' || x.i.group === 'accident') && me.heading != null);
  if (hit && !alerted.has(hit.i.id)) {
    alerted.add(hit.i.id);
    showAlert(hit);
  }
}

function showAlert({ i, d }) {
  const b = $('#alertBanner');
  const s = sev(i.mag);
  b.style.setProperty('--c', s.hex);
  b.innerHTML = `<span class="alert-ic">${ic(GROUP[i.group].icon)}</span>
    <span class="alert-txt"><b>${esc(incidentTitle(i))} in ${dist(d)}</b><small>${esc(i.roads[0] || i.from || '')}${i.delay >= 30 ? ` · +${G.fmtDur(i.delay)}` : ''}</small></span>
    <button class="icon-btn" data-act="alertclose" aria-label="Dismiss">${ic('x')}</button>`;
  b.hidden = false;
  requestAnimationFrame(() => b.classList.add('show'));
  vibrate([180, 90, 180]);
  clearTimeout(showAlert.t);
  showAlert.t = setTimeout(hideAlert, 12000);
}
function hideAlert() {
  const b = $('#alertBanner');
  b.classList.remove('show');
  setTimeout(() => { if (!b.classList.contains('show')) b.hidden = true; }, 300);
}

function renderAhead() {
  const btn = $('#btnDrive');
  const on = watchId != null;
  btn.classList.toggle('btn-danger', on);
  btn.classList.toggle('btn-primary', !on);
  btn.querySelector('span').textContent = on ? 'Stop watching' : 'Start watching the road';
  $('.ahead-hero').classList.toggle('live', on);
  const el = $('#aheadBody');

  if (!S.tomtomKey()) {
    el.innerHTML = `<div class="note">${ic('key')}<span>Traffic-ahead alerts need live traffic. <button class="link" data-act="settings" data-focus="key">Add a TomTom key</button>.</span></div>`;
    return;
  }
  if (!on) {
    el.innerHTML = `<ul class="tips">
      <li>${ic('nav')}Jamly looks in the direction you're moving, up to ${dist((S.settings.radius || 10) * 1000)} ahead.</li>
      <li>${ic('alert')}You'll get a banner and a buzz before a heavy jam, crash or closure.</li>
      <li>${ic('shield')}Your location is only used on this device, never uploaded.</li></ul>
      <p class="muted small">Please don't use your phone while driving. Mount it, or let a passenger check.</p>`;
    return;
  }
  const items = computeAhead();
  const head = me
    ? `<div class="drive-status"><span class="live-dot"></span><span>${me.heading != null ? `Heading ${G.compass(me.heading)}` : 'Waiting for movement to know your direction'}${me.speed ? ` · ${G.fmtSpeed(me.speed * 3.6, units())}` : ''}</span>
       <button class="chip-btn${follow ? ' active' : ''}" data-act="follow">${ic('locate')}${follow ? 'Following' : 'Follow me'}</button></div>`
    : `<div class="drive-status"><span class="live-dot"></span><span>${esc(aheadStatus || 'Finding you…')}</span></div>`;
  if (aheadStatus && me) {
    el.innerHTML = `${head}<div class="note warn">${ic('alert')}<span>${esc(aheadStatus)}</span></div>`;
    return;
  }
  if (!me) { el.innerHTML = head; return; }
  if (!items.length) {
    el.innerHTML = `${head}<div class="empty compact"><div class="empty-art ok">${ic('check')}</div><h3>Road looks clear</h3><p>Nothing reported within ${dist((S.settings.radius || 10) * 1000)}${me.heading != null ? ' ahead of you' : ' around you'}.</p></div>`;
    return;
  }
  el.innerHTML = `${head}<div class="list">${items.slice(0, 40).map(({ i, d, brg }) => `
    <button class="inc" data-act="ainc" data-i="${aheadList.indexOf(i)}">
      ${incidentCard(i)}
      <span class="inc-dist"><b>${dist(d)}</b><small>${G.compass(brg)}</small></span>
    </button>`).join('')}</div>`;
}

/* =========================================================
   Search
   ========================================================= */
let searchCtrl = null;
let results = [];
let searchPin = null;

function showResults(list, box = $('#searchResults')) {
  results = list;
  if (!list.length) {
    box.innerHTML = '<li class="sr-empty">No places found. Try another name.</li>';
  } else {
    box.innerHTML = list.map((r, n) => `<li role="option"><button type="button" data-act="${box.id === 'rSuggest' ? 'rpick' : 'pick'}" data-i="${n}">
      ${ic('pin')}<span><b>${esc(r.name)}</b><small>${esc(r.detail)}</small></span></button></li>`).join('');
  }
  box.hidden = false;
}

async function runSearch(q, box, typeahead) {
  q = q.trim();
  if (q.length < 2) { box.hidden = true; return; }
  const key = keyBad() ? '' : S.tomtomKey();
  if (typeahead && !key) return; // Nominatim: only on explicit search.
  searchCtrl?.abort();
  const ctrl = new AbortController();
  searchCtrl = ctrl;
  try {
    const near = me || map.getCenter();
    showResults(await T.search(key, q, near, ctrl.signal), box);
  } catch (e) {
    if (e.name !== 'AbortError') { box.innerHTML = `<li class="sr-empty">${esc(e.message)}</li>`; box.hidden = false; }
  }
}
const typeSearch = debounce((q, box) => runSearch(q, box, true), 280);

function goToPlace(r) {
  $('#searchResults').hidden = true;
  $('#searchInput').blur();
  if (searchPin) map.removeLayer(searchPin);
  searchPin = L.marker([r.lat, r.lng], {
    icon: L.divIcon({ className: 'place-pin-wrap', html: `<div class="place-pin">${ic('pin')}</div>`, iconSize: [36, 44], iconAnchor: [18, 42] }),
  }).addTo(map).bindPopup(placePopup(r.lat, r.lng, r.name, r.detail), popupOpts());
  const tooBig = r.bounds && G.distance(r.bounds[0], r.bounds[1]) > 150000;
  if (r.bounds && !tooBig) map.flyToBounds(r.bounds, { ...fitPad(), maxZoom: 15, duration: 1 });
  else map.flyTo([r.lat, r.lng], tooBig ? 7 : 13, { duration: 1 });
  map.once('moveend', () => searchPin?.openPopup());
}

function placePopup(lat, lng, name, detail = '') {
  return `<div class="pop">
    <div class="place-head">${ic('pin')}<div><b>${esc(name || 'Dropped pin')}</b><small>${esc(detail || `${(+lat).toFixed(5)}, ${(+lng).toFixed(5)}`)}</small></div></div>
    <div class="pop-actions">
      <button class="chip-btn primary" data-act="dir" data-lat="${lat}" data-lng="${lng}" data-name="${esc(name || 'Dropped pin')}">${ic('route')}Traffic on the way</button>
      <button class="chip-btn" data-act="sv" data-lat="${lat}" data-lng="${lng}">${ic('pegman')}Street view</button>
      <button class="chip-btn" data-act="scanhere" data-lat="${lat}" data-lng="${lng}">${ic('flame')}Hotspots here</button>
    </div></div>`;
}

/* =========================================================
   Route with live traffic
   ========================================================= */
const routeLayer = L.layerGroup().addTo(map);
let rFrom = null; // null = my location
let rTo = null;
let routes = [];
let routeSel = 0;
let routeCtrl = null;
let routeTyping = 'to';

function fitPad() {
  if (mqDesk.matches) return { paddingTopLeft: [430, 90], paddingBottomRight: [90, 50] };
  const vis = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--sheet-visible'), 10) || 140;
  return { paddingTopLeft: [30, 90], paddingBottomRight: [70, vis + 24] };
}

async function computeRoute() {
  const key = S.tomtomKey();
  const body = $('#routeBody');
  if (!key) {
    body.innerHTML = `<div class="note">${ic('key')}<span>Trip traffic needs live traffic data. <button class="link" data-act="settings" data-focus="key">Add a TomTom key</button>.</span></div>`;
    return;
  }
  if (!rTo) { $('#rTo').focus(); toast('Choose where you are going first.'); return; }
  body.innerHTML = '<div class="skeleton"></div><div class="skeleton short"></div>';
  let from = rFrom;
  if (!from) {
    try { const p = await getPosition(); setMe(p); from = { lat: me.lat, lng: me.lng, name: 'Your location' }; } catch (e) {
      body.innerHTML = `<div class="note warn">${ic('alert')}<span>${esc(geoError(e))} Or type a start point.</span></div>`;
      return;
    }
  }
  routeCtrl?.abort();
  const ctrl = new AbortController();
  routeCtrl = ctrl;
  try {
    routes = await T.route(key, from, rTo, ctrl.signal);
    routeSel = 0;
    if (!routes.length) throw new Error('No drivable route found between these places.');
    drawRoutes(true);
    renderRoutes();
  } catch (e) {
    if (e.name === 'AbortError') return;
    routeLayer.clearLayers();
    body.innerHTML = `<div class="note warn">${ic('alert')}<span>${esc(e.message)}</span></div>`;
  }
}

function drawRoutes(fit = false) {
  routeLayer.clearLayers();
  routes.forEach((r, n) => {
    if (n === routeSel) return;
    L.polyline(r.points, { color: isDark() ? '#5b6480' : '#9aa3b8', weight: 7, opacity: 0.9, lineCap: 'round' })
      .on('click', () => { routeSel = n; drawRoutes(); renderRoutes(); }).addTo(routeLayer);
  });
  const r = routes[routeSel];
  if (!r) return;
  L.polyline(r.points, { color: '#fff', weight: 11, opacity: 0.95, interactive: false, lineCap: 'round' }).addTo(routeLayer);
  L.polyline(r.points, { color: '#5b5bf7', weight: 7, opacity: 1, interactive: false, lineCap: 'round' }).addTo(routeLayer);
  for (const s of r.sections) {
    L.polyline(r.points.slice(s.start, s.end + 1), { color: sev(s.mag).hex, weight: 7, opacity: 1, lineCap: 'round' })
      .on('click', (e) => L.popup(popupOpts()).setLatLng(e.latlng).setContent(sectionPopup(s)).openOn(map))
      .addTo(routeLayer);
  }
  const mk = (ll, cls) => L.marker(ll, { icon: L.divIcon({ className: '', html: `<i class="route-end ${cls}"></i>`, iconSize: [18, 18], iconAnchor: [9, 9] }), interactive: false });
  mk(r.points[0], 'a').addTo(routeLayer);
  mk(r.points[r.points.length - 1], 'b').addTo(routeLayer);
  if (fit) map.flyToBounds(L.latLngBounds(r.points), { ...fitPad(), duration: 0.9 });
}

function sectionPopup(s) {
  const c = sev(s.mag);
  return `<div class="pop"><div class="inc static"><span class="inc-ic" style="--c:${c.hex}">${ic(s.cat === 'ROAD_WORK' ? 'cone' : s.cat === 'ROAD_CLOSURE' ? 'block' : 'car')}</span>
    <span class="inc-main"><span class="inc-top"><b>${T.ROUTE_CAT[s.cat] || 'Slow traffic'}</b>${s.delay ? `<span class="delay" style="--c:${c.hex}">+${G.fmtDur(s.delay)}</span>` : ''}</span>
    <span class="inc-meta">${s.speed ? `Moving at about ${G.fmtSpeed(s.speed, units())}` : ''}</span></span></div></div>`;
}

function cumulative(points) {
  const out = [0];
  for (let k = 1; k < points.length; k++) out.push(out[k - 1] + G.distance(points[k - 1], points[k]));
  return out;
}

function renderRoutes() {
  const body = $('#routeBody');
  const cards = routes.map((r, n) => {
    const s = r.summary;
    const delay = s.trafficDelayInSeconds || 0;
    const lvl = delay > 900 ? 3 : delay > 300 ? 2 : delay > 60 ? 1 : 0;
    const arrive = new Date(Date.now() + s.travelTimeInSeconds * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return `<button class="route-card${n === routeSel ? ' active' : ''}" data-act="rsel" data-i="${n}">
      <span class="rc-time">${G.fmtDur(s.travelTimeInSeconds)}</span>
      <span class="rc-delay lvl${lvl}">${delay > 60 ? `+${G.fmtDur(delay)} from traffic` : 'Traffic is light'}</span>
      <span class="rc-meta">${dist(s.lengthInMeters)} · arrive ${arrive}${n === 0 ? ' · <b>Fastest</b>' : ''}</span>
    </button>`;
  }).join('');
  const r = routes[routeSel];
  const cum = cumulative(r.points);
  const secs = [...r.sections].sort((a, b) => a.start - b.start);
  const list = secs.length
    ? `<div class="list">${secs.map((s) => {
      const c = sev(s.mag);
      return `<button class="inc" data-act="rsec" data-s="${s.start}" data-e="${s.end}">
        <span class="inc-ic" style="--c:${c.hex}">${ic(s.cat === 'ROAD_WORK' ? 'cone' : s.cat === 'ROAD_CLOSURE' ? 'block' : 'car')}</span>
        <span class="inc-main"><span class="inc-top"><b>${T.ROUTE_CAT[s.cat] || 'Slow traffic'}</b>${s.delay ? `<span class="delay" style="--c:${c.hex}">+${G.fmtDur(s.delay)}</span>` : ''}</span>
        <span class="inc-meta">${dist(cum[s.end] - cum[s.start])} stretch${s.speed ? ` · about ${G.fmtSpeed(s.speed, units())}` : ''}</span></span>
        <span class="inc-dist"><small>in</small><b>${dist(cum[s.start])}</b></span></button>`;
    }).join('')}</div>`
    : `<div class="empty compact"><div class="empty-art ok">${ic('check')}</div><h3>Smooth all the way</h3><p>No slowdowns on this route right now.</p></div>`;
  body.innerHTML = `<div class="route-cards">${cards}</div>
    <h3 class="sub-h">Traffic along the way <span class="muted">${secs.length ? `${secs.length} slowdown${secs.length > 1 ? 's' : ''}` : ''}</span></h3>${list}
    <button class="btn btn-ghost btn-block" data-act="rclear">${ic('x')}Clear route</button>`;
}

function clearRoute() {
  routes = [];
  routeLayer.clearLayers();
  $('#routeBody').innerHTML = '';
}

/* =========================================================
   Street view
   ========================================================= */
let picking = false;
let svMarker = null;

function setPicking(on) {
  picking = on;
  document.body.classList.toggle('picking', on);
  $('#btnStreet').setAttribute('aria-pressed', String(on));
  $('#btnStreet').classList.toggle('on', on);
  if (on) toast('Tap any street on the map to look around', 3500);
}

function openStreet(lat, lng) {
  lat = +lat; lng = L.latLng(lat, +lng).wrap().lng;
  const panel = $('#street');
  map.closePopup();
  $('#toast').classList.remove('show');
  const key = S.embedKey();
  const gUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`;
  const mUrl = `https://www.mapillary.com/app/?lat=${lat}&lng=${lng}&z=17&focus=photo`;
  $('#svCoords').textContent = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  if (svMarker) map.removeLayer(svMarker);
  svMarker = L.marker([lat, lng], { icon: L.divIcon({ className: 'sv-pin-wrap', html: `<div class="sv-pin">${ic('pegman')}</div>`, iconSize: [34, 34], iconAnchor: [17, 30] }), interactive: false }).addTo(map);
  const links = `<div class="sv-links">
    <a class="btn btn-ghost" href="${gUrl}" target="_blank" rel="noopener noreferrer">${ic('external')}Google Street View</a>
    <a class="btn btn-ghost" href="${mUrl}" target="_blank" rel="noopener noreferrer">${ic('external')}Mapillary</a></div>`;
  if (key) {
    const src = `https://www.google.com/maps/embed/v1/streetview?key=${encodeURIComponent(key)}&location=${lat},${lng}&heading=0&pitch=0&fov=90`;
    $('#svBody').innerHTML = `<iframe title="Street View" src="${src}" loading="lazy" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
  } else {
    $('#svBody').innerHTML = `<div class="sv-fallback">
      <div class="sv-art">${ic('pegman')}</div>
      <h3>Look around this street</h3>
      <p>Open 360° street-level photos of this exact spot.</p>${links}
      <p class="muted small">Tip: with a Google Maps Embed key in Settings, Street View opens right here.</p></div>`;
  }
  panel.hidden = false;
  requestAnimationFrame(() => panel.classList.add('show'));
}

function closeStreet() {
  const p = $('#street');
  p.classList.remove('show', 'max');
  setTimeout(() => { if (!p.classList.contains('show')) { p.hidden = true; $('#svBody').innerHTML = ''; } }, 280);
  if (svMarker) { map.removeLayer(svMarker); svMarker = null; }
}

/* =========================================================
   Bottom sheet (mobile) / side panel (desktop)
   ========================================================= */
const sheet = $('#sheet');
let sheetState = 'peek';
const sheetH = () => {
  const vh = window.innerHeight;
  return { peek: 112, half: Math.round(vh * 0.52), full: vh - 84 };
};

function setSheet(state) {
  sheetState = state;
  sheet.dataset.state = state;
  if (mqDesk.matches) {
    sheet.style.transform = '';
    sheet.style.height = '';
    document.documentElement.style.setProperty('--sheet-visible', '0px');
    return;
  }
  const h = sheetH();
  sheet.style.height = `${h.full}px`;
  sheet.style.transform = `translateY(${h.full - h[state]}px)`;
  document.documentElement.style.setProperty('--sheet-visible', `${h[state]}px`);
}

(function sheetDrag() {
  const grab = $('#sheetGrab');
  let y0 = 0; let t0 = 0; let dragging = false; let down = false; let lastY = 0; let lastT = 0; let vel = 0;
  grab.addEventListener('pointerdown', (e) => {
    if (mqDesk.matches) return;
    down = true; dragging = false; y0 = e.clientY; lastY = e.clientY; lastT = performance.now();
    const m = /translateY\(([-\d.]+)px\)/.exec(sheet.style.transform);
    t0 = m ? +m[1] : 0;
  });
  window.addEventListener('pointermove', (e) => {
    if (!down) return;
    const dy = e.clientY - y0;
    if (!dragging && Math.abs(dy) < 6) return;
    dragging = true;
    sheet.classList.add('dragging');
    const h = sheetH();
    const t = Math.min(h.full - h.peek, Math.max(0, t0 + dy));
    sheet.style.transform = `translateY(${t}px)`;
    const now = performance.now();
    vel = (e.clientY - lastY) / Math.max(1, now - lastT);
    lastY = e.clientY; lastT = now;
  });
  window.addEventListener('pointerup', () => {
    if (!down) return;
    down = false;
    if (!dragging) return;
    sheet.classList.remove('dragging');
    const h = sheetH();
    const m = /translateY\(([-\d.]+)px\)/.exec(sheet.style.transform);
    const visible = h.full - (m ? +m[1] : 0);
    let target;
    if (vel > 0.6) target = visible > h.half ? 'half' : 'peek';
    else if (vel < -0.6) target = visible < h.half ? 'half' : 'full';
    else target = ['peek', 'half', 'full'].reduce((a, b) => (Math.abs(h[b] - visible) < Math.abs(h[a] - visible) ? b : a));
    setSheet(target);
    // Swallow the click that follows a drag.
    window.addEventListener('click', (ev) => { ev.stopPropagation(); ev.preventDefault(); }, { capture: true, once: true });
  });
  $('.sheet-handle').addEventListener('click', () => setSheet(sheetState === 'peek' ? 'half' : sheetState === 'half' ? 'full' : 'peek'));
}());

function setTab(tab) {
  $$('.tab').forEach((t) => { const on = t.dataset.tab === tab; t.classList.toggle('active', on); t.setAttribute('aria-selected', String(on)); });
  $$('.panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === tab));
  if (!mqDesk.matches && sheetState === 'peek') setSheet('half');
  if (tab === 'route' && !rTo) setTimeout(() => $('#rTo').focus({ preventScroll: true }), 250);
}

/* =========================================================
   Settings & welcome
   ========================================================= */
function openSettings(focusKey) {
  $('#setTheme').value = S.settings.theme;
  $('#setUnits').value = S.settings.units;
  $('#setAlerts').checked = S.settings.alerts;
  $('#setTomtom').value = S.settings.tomtomKey;
  $('#setGoogle').value = S.settings.googleEmbedKey;
  $('#keysBox').open = !!focusKey || !S.tomtomKey();
  $('#settingsDialog').showModal();
  if (focusKey) setTimeout(() => $('#setTomtom').focus(), 50);
}

$('#settingsDialog').addEventListener('close', () => {
  if ($('#settingsDialog').returnValue !== 'save') return;
  const keyBefore = S.tomtomKey();
  S.save({
    theme: $('#setTheme').value,
    units: $('#setUnits').value,
    alerts: $('#setAlerts').checked,
    tomtomKey: $('#setTomtom').value.trim(),
    googleEmbedKey: $('#setGoogle').value.trim(),
  });
  applyTheme();
  setBasemap(defaultBase());
  if (S.tomtomKey() !== keyBefore) applyKey().then(() => toast(!S.tomtomKey() ? 'Live traffic key removed' : keyBad() ? 'TomTom refused this key' : 'Live traffic connected'));
  else scan();
  renderAhead();
  if (routes.length) renderRoutes();
});

/* =========================================================
   Global actions (event delegation)
   ========================================================= */
const actions = {
  tab: (d) => setTab(d.tab),
  locate: () => { if (!mqDesk.matches) setSheet('peek'); locate(); },
  zoomin: () => map.zoomIn(),
  zoomout: () => map.zoomOut(),
  settings: (d) => openSettings(d.focus === 'key'),
  rescan: () => scan(),
  recheck: async () => { $('#hotPanel').innerHTML = '<div class="skeleton"></div>'; await applyKey(); toast(keyBad() ? 'TomTom still refuses the key' : 'Live traffic connected'); },
  'hotspots-on': () => { S.save({ hotspots: true }); $('#optHotspots').checked = true; scan(); },
  filter: (d) => { hsFilter = d.g; drawHotspots(); renderHot('ok'); },
  inc: (d) => { const i = incidents[+d.i]; if (i) { if (!mqDesk.matches) setSheet('peek'); openIncident(i, true); } },
  ainc: (d) => { const i = aheadList[+d.i]; if (i) { follow = false; if (!mqDesk.matches) setSheet('peek'); openIncident(i, true); renderAhead(); } },
  base: (d) => { setBasemap(d.id, true); },
  drive: () => (watchId != null ? stopDrive() : startDrive()),
  radius: (d) => setRadius(+d.r),
  follow: () => { follow = !follow; if (follow && me) map.panTo([me.lat, me.lng]); renderAhead(); },
  alertclose: () => hideAlert(),
  pick: (d) => { const r = results[+d.i]; if (r) { $('#searchInput').value = r.name; goToPlace(r); } },
  rpick: (d) => {
    const r = results[+d.i];
    if (!r) return;
    const place = { lat: r.lat, lng: r.lng, name: r.name };
    if (routeTyping === 'from') { rFrom = place; $('#rFrom').value = r.name; } else { rTo = place; $('#rTo').value = r.name; }
    $('#rSuggest').hidden = true;
    if (rTo) computeRoute();
  },
  swap: () => {
    if (!rTo) return;
    const a = rFrom; rFrom = rTo; rTo = a;
    if (!rTo) { rTo = me ? { lat: me.lat, lng: me.lng, name: 'Your location' } : null; }
    $('#rFrom').value = rFrom?.name || ''; $('#rTo').value = rTo?.name || '';
    if (rTo) computeRoute();
  },
  rsel: (d) => { routeSel = +d.i; drawRoutes(); renderRoutes(); },
  rsec: (d) => {
    const r = routes[routeSel];
    const pts = r.points.slice(+d.s, +d.e + 1);
    if (!mqDesk.matches) setSheet('peek');
    map.flyToBounds(L.latLngBounds(pts), { ...fitPad(), maxZoom: 16, duration: 0.8 });
  },
  rclear: () => { clearRoute(); rTo = null; $('#rTo').value = ''; },
  dir: (d) => {
    map.closePopup();
    rTo = { lat: +d.lat, lng: +d.lng, name: d.name || 'Dropped pin' };
    $('#rTo').value = rTo.name;
    setTab('route');
    computeRoute();
  },
  sv: (d) => { map.closePopup(); openStreet(d.lat, d.lng); },
  scanhere: (d) => { map.closePopup(); setTab('hot'); map.flyTo([+d.lat, +d.lng], Math.max(map.getZoom(), 12.5), { duration: 0.9 }); },
  svclose: () => closeStreet(),
  svmax: () => $('#street').classList.toggle('max'),
  city: (d) => {
    const c = CITIES[+d.i];
    setTab('hot');
    if (!mqDesk.matches) setSheet('peek');
    map.flyTo([c.lat, c.lng], 12, { duration: 1.6 });
  },
  wipe: async () => {
    if (!confirm('Clear Jamly settings and keys saved in this browser?')) return;
    await S.wipe();
    location.reload();
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el && actions[el.dataset.act]) {
    e.preventDefault();
    actions[el.dataset.act](el.dataset, el);
  }
  if (!e.target.closest('.topbar')) $('#searchResults').hidden = true;
  if (!e.target.closest('#layerMenu, #btnLayers')) $('#layerMenu').hidden = true;
  if (!e.target.closest('#routeForm')) $('#rSuggest').hidden = true;
});

/* ---------- controls ---------- */
$('#btnLayers').addEventListener('click', () => { const m = $('#layerMenu'); m.hidden = !m.hidden; });
$('#btnTraffic').addEventListener('click', () => {
  if (!S.tomtomKey()) { openSettings(true); return; }
  S.save({ traffic: !S.settings.traffic });
  refreshFlow();
  toast(S.settings.traffic ? 'Live traffic on' : 'Live traffic off', 1500);
});
$('#optTraffic').addEventListener('change', (e) => { S.save({ traffic: e.target.checked }); refreshFlow(); });
$('#optHotspots').addEventListener('change', (e) => { S.save({ hotspots: e.target.checked }); scan(); });
$('#btnStreet').addEventListener('click', () => setPicking(!picking));

/* ---------- search box ---------- */
const sInput = $('#searchInput');
sInput.addEventListener('input', () => {
  $('#searchClear').hidden = !sInput.value;
  typeSearch(sInput.value, $('#searchResults'));
});
sInput.addEventListener('focus', () => { if (results.length && sInput.value) $('#searchResults').hidden = false; });
$('#searchClear').addEventListener('click', () => {
  sInput.value = ''; $('#searchClear').hidden = true; $('#searchResults').hidden = true;
  if (searchPin) { map.removeLayer(searchPin); searchPin = null; }
  sInput.focus();
});
$('#searchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const box = $('#searchResults');
  if (!box.hidden && results.length && document.activeElement === sInput && S.tomtomKey()) { goToPlace(results[0]); return; }
  await runSearch(sInput.value, box, false);
});

/* ---------- route inputs ---------- */
for (const [id, which] of [['#rFrom', 'from'], ['#rTo', 'to']]) {
  const inp = $(id);
  inp.addEventListener('focus', () => { routeTyping = which; });
  inp.addEventListener('input', () => {
    routeTyping = which;
    if (which === 'from') rFrom = null; else rTo = null;
    typeSearch(inp.value, $('#rSuggest'));
  });
}
$('#routeForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const typed = routeTyping === 'from' ? $('#rFrom').value : $('#rTo').value;
  const needsPick = (routeTyping === 'to' && !rTo && typed) || (routeTyping === 'from' && !rFrom && typed);
  if (needsPick) {
    if (!$('#rSuggest').hidden && results.length) { actions.rpick({ i: 0 }); return; }
    await runSearch(typed, $('#rSuggest'), false);
    return;
  }
  computeRoute();
});

/* ---------- map events ---------- */
function writeHash() {
  const c = map.getCenter().wrap();
  history.replaceState(null, '', `#${+map.getZoom().toFixed(1)}/${c.lat.toFixed(4)}/${c.lng.toFixed(4)}`);
}
map.on('moveend', () => { writeHash(); scanSoon(); });
map.on('dragstart', () => {
  if (watchId != null && follow) { follow = false; renderAhead(); }
});
map.on('click', (e) => {
  if (picking) { setPicking(false); openStreet(e.latlng.lat, e.latlng.lng); }
});
map.on('contextmenu', (e) => {
  const { lat, lng } = e.latlng.wrap();
  L.popup(popupOpts()).setLatLng(e.latlng).setContent(placePopup(lat.toFixed(6), lng.toFixed(6))).openOn(map);
});

document.addEventListener('keydown', (e) => {
  if (e.key === '/' && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); sInput.focus(); }
  if (e.key === 'Escape') {
    $('#searchResults').hidden = true; $('#layerMenu').hidden = true;
    if (picking) setPicking(false);
    else if (!$('#street').hidden) closeStreet();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && watchId != null && !wakeLock) {
    navigator.wakeLock?.request('screen').then((l) => { wakeLock = l; }).catch(() => {});
  }
});

mqDesk.addEventListener('change', () => setSheet(sheetState));
mqDark.addEventListener('change', () => { applyTheme(); if (!S.settings.basemap) setBasemap(defaultBase()); });
window.addEventListener('resize', debounce(() => setSheet(sheetState), 120));

/* =========================================================
   Boot
   ========================================================= */
$('#cityGrid').innerHTML = CITIES.map((c, n) => `<button class="city" data-act="city" data-i="${n}">
  <span class="flag" aria-hidden="true">${c.flag}</span><span><b>${esc(c.name)}</b><small>${esc(c.country)}</small></span></button>`).join('');
$('#optHotspots').checked = S.settings.hotspots;
$$('.seg-opt').forEach((b) => b.classList.toggle('active', +b.dataset.r === (S.settings.radius || 10)));

setBasemap(defaultBase());
setSheet('peek');
renderAhead();
scan();
applyKey();

if (!S.welcomed() && !start) {
  const w = $('#welcome');
  w.showModal();
  w.addEventListener('close', () => {
    S.markWelcomed();
    if (w.returnValue === 'locate') locate();
  }, { once: true });
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
