const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

/** Distance in metres between {lat,lng} points (or [lat,lng] arrays). */
export function distance(a, b) {
  const [la1, lo1] = Array.isArray(a) ? a : [a.lat, a.lng];
  const [la2, lo2] = Array.isArray(b) ? b : [b.lat, b.lng];
  const dLat = rad(la2 - la1);
  const dLon = rad(lo2 - lo1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(la1)) * Math.cos(rad(la2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing in degrees (0 = north) from a to b. */
export function bearing(a, b) {
  const [la1, lo1] = Array.isArray(a) ? a : [a.lat, a.lng];
  const [la2, lo2] = Array.isArray(b) ? b : [b.lat, b.lng];
  const y = Math.sin(rad(lo2 - lo1)) * Math.cos(rad(la2));
  const x = Math.cos(rad(la1)) * Math.sin(rad(la2)) - Math.sin(rad(la1)) * Math.cos(rad(la2)) * Math.cos(rad(lo2 - lo1));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

export function angleDiff(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

export function compass(d) {
  return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(d / 45) % 8];
}

/** [minLon, minLat, maxLon, maxLat] around a point. */
export function boxAround(lat, lng, halfLatDeg, halfLonDeg) {
  const minLat = Math.max(-85, lat - halfLatDeg);
  const maxLat = Math.min(85, lat + halfLatDeg);
  return [Math.max(-180, lng - halfLonDeg), minLat, Math.min(180, lng + halfLonDeg), maxLat];
}

export function boxKm(lat, lng, radiusKm) {
  return boxAround(lat, lng, radiusKm / 111.32, radiusKm / (111.32 * Math.max(0.05, Math.cos(rad(lat)))));
}

/** Closest vertex of a polyline to p. */
export function nearestVertex(p, latlngs) {
  let best = { d: Infinity, pt: latlngs[0] };
  for (const pt of latlngs) {
    const d = distance(p, pt);
    if (d < best.d) best = { d, pt };
  }
  return best;
}

export function fmtDist(m, units = 'km') {
  if (m == null || Number.isNaN(m)) return '';
  if (units === 'mi') {
    const mi = m / 1609.344;
    if (mi < 0.1) return `${Math.round((m * 3.28084) / 50) * 50 || 50} ft`;
    return mi < 10 ? `${mi.toFixed(1)} mi` : `${Math.round(mi)} mi`;
  }
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  return m < 10000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 1000)} km`;
}

export function fmtDur(s) {
  s = Math.max(0, Math.round(s || 0));
  if (s < 60) return s ? `${s} s` : '0 min';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return mm ? `${h} h ${mm} min` : `${h} h`;
}

export function fmtSpeed(kmh, units = 'km') {
  if (kmh == null) return '';
  return units === 'mi' ? `${Math.round(kmh / 1.609)} mph` : `${Math.round(kmh)} km/h`;
}
