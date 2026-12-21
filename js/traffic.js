// Thin wrappers around TomTom's public APIs (traffic, search, routing) and OSM Nominatim.
// Only the area or query the user asked about is sent. No identifiers, no cookies.

const TT = 'https://api.tomtom.com';

export class ApiError extends Error {
  constructor(status, msg) { super(msg || `Request failed (${status})`); this.status = status; }
}

async function getJSON(url, signal) {
  let res;
  try {
    res = await fetch(url, { signal, credentials: 'omit' });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new ApiError(0, 'You seem to be offline.');
  }
  if (!res.ok) {
    const msg = res.status === 403 || res.status === 401
      ? 'The TomTom key was refused. Check it in Settings.'
      : res.status === 429 ? 'Too many requests. Try again in a minute.' : `The traffic service answered ${res.status}.`;
    throw new ApiError(res.status, msg);
  }
  return res.json();
}

export function flowTileUrl(key, style = 'relative0') {
  return `${TT}/traffic/map/4/tile/flow/${style}/{z}/{x}/{y}.png?key=${encodeURIComponent(key)}&tileSize=256&thickness=8`;
}

/* ---------- incidents ---------- */

export const CAT_LABEL = {
  0: 'Incident', 1: 'Accident', 2: 'Fog', 3: 'Dangerous conditions', 4: 'Rain', 5: 'Ice',
  6: 'Jam', 7: 'Lane closed', 8: 'Road closed', 9: 'Road works', 10: 'Strong wind',
  11: 'Flooding', 14: 'Broken-down vehicle',
};

export function groupOf(cat) {
  if (cat === 6) return 'jam';
  if (cat === 1 || cat === 14) return 'accident';
  if (cat === 7 || cat === 8) return 'closure';
  if (cat === 9) return 'works';
  if ([2, 3, 4, 5, 10, 11].includes(cat)) return 'weather';
  return 'other';
}

const FIELDS = '{incidents{type,geometry{type,coordinates},properties{id,iconCategory,magnitudeOfDelay,events{description,code},startTime,endTime,from,to,length,delay,roadNumbers}}}';

export async function incidents(key, bbox, signal) {
  const qs = new URLSearchParams({
    key,
    bbox: bbox.map((n) => n.toFixed(5)).join(','),
    fields: FIELDS,
    language: 'en-GB',
    timeValidityFilter: 'present',
  });
  const j = await getJSON(`${TT}/traffic/services/5/incidentDetails?${qs}`, signal);
  return (j.incidents || []).map(normalizeIncident).filter((i) => i.latlngs.length);
}

function normalizeIncident(f, idx) {
  const p = f.properties || {};
  const g = f.geometry || {};
  const raw = g.type === 'Point' ? [g.coordinates] : g.coordinates || [];
  const latlngs = raw.filter(Array.isArray).map(([lon, lat]) => [lat, lon]);
  const cat = p.iconCategory ?? 0;
  return {
    id: p.id || `i${idx}`,
    cat,
    label: CAT_LABEL[cat] || 'Incident',
    group: groupOf(cat),
    mag: p.magnitudeOfDelay ?? 0,
    delay: p.delay || 0,
    length: p.length || 0,
    from: p.from || '',
    to: p.to || '',
    roads: p.roadNumbers || [],
    desc: [...new Set((p.events || []).map((e) => e.description).filter(Boolean))].join(' · '),
    start: p.startTime || null,
    end: p.endTime || null,
    latlngs,
    isPoint: g.type === 'Point' || latlngs.length < 2,
  };
}

/** Higher = worse. Used to rank hotspots. */
export function score(i) {
  const m = i.mag === 4 ? 3.5 : i.mag;
  return m * 1000 + Math.min(i.delay, 3600) / 2 + i.length / 100;
}

/* ---------- search ---------- */

export async function search(key, q, near, signal) {
  if (key) {
    const qs = new URLSearchParams({ key, limit: '6', typeahead: 'true', language: 'en-GB' });
    if (near) { qs.set('lat', near.lat.toFixed(3)); qs.set('lon', near.lng.toFixed(3)); }
    const j = await getJSON(`${TT}/search/2/search/${encodeURIComponent(q.replace(/[/?#]/g, ' '))}.json?${qs}`, signal);
    return (j.results || []).map((r) => {
      const a = r.address || {};
      const name = r.poi?.name || a.freeformAddress || q;
      const detail = r.poi ? a.freeformAddress : [a.municipality, a.countrySubdivision, a.country].filter(Boolean).join(', ');
      const v = r.viewport;
      return {
        name, detail: detail && detail !== name ? detail : a.country || '',
        lat: r.position.lat, lng: r.position.lon,
        bounds: v ? [[v.btmRightPoint.lat, v.topLeftPoint.lon], [v.topLeftPoint.lat, v.btmRightPoint.lon]] : null,
      };
    });
  }
  // Without a TomTom key: OpenStreetMap Nominatim (only on explicit search, per its usage policy).
  const qs = new URLSearchParams({ q, format: 'jsonv2', limit: '6' });
  const j = await getJSON(`https://nominatim.openstreetmap.org/search?${qs}`, signal);
  return j.map((r) => {
    const [name, ...rest] = String(r.display_name).split(', ');
    const b = r.boundingbox?.map(Number);
    return {
      name, detail: rest.slice(-3).join(', '),
      lat: +r.lat, lng: +r.lon,
      bounds: b ? [[b[0], b[2]], [b[1], b[3]]] : null,
    };
  });
}

/* ---------- routing ---------- */

export async function route(key, a, b, signal) {
  const qs = new URLSearchParams({
    key, traffic: 'true', travelMode: 'car', routeType: 'fastest', maxAlternatives: '2',
    computeTravelTimeFor: 'all', sectionType: 'traffic', routeRepresentation: 'polyline',
  });
  const path = `${a.lat.toFixed(6)},${a.lng.toFixed(6)}:${b.lat.toFixed(6)},${b.lng.toFixed(6)}`;
  const j = await getJSON(`${TT}/routing/1/calculateRoute/${path}/json?${qs}`, signal);
  return (j.routes || []).map((r) => {
    const points = r.legs.flatMap((l) => l.points.map((p) => [p.latitude, p.longitude]));
    const sections = (r.sections || [])
      .filter((s) => s.sectionType === 'TRAFFIC')
      .map((s) => ({
        start: s.startPointIndex, end: s.endPointIndex,
        cat: s.simpleCategory || 'JAM',
        delay: s.delayInSeconds || 0,
        speed: s.effectiveSpeedInKmh,
        mag: s.magnitudeOfDelay ?? (s.simpleCategory === 'ROAD_CLOSURE' ? 4 : 1),
      }));
    return { summary: r.summary, points, sections };
  });
}

export const ROUTE_CAT = { JAM: 'Slow traffic', ROAD_WORK: 'Road works', ROAD_CLOSURE: 'Road closed', OTHER: 'Incident' };
