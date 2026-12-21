import config from './config.js';

// Everything here lives only in this browser's localStorage. Nothing is sent anywhere.
const KEY = 'jamly.settings.v1';
const ONBOARD = 'jamly.welcomed';

const lang = (navigator.language || 'en').toUpperCase();
const milesRegion = /-(US|GB|LR|MM)$/.test(lang);

const defaults = {
  tomtomKey: '',
  googleEmbedKey: '',
  units: milesRegion ? 'mi' : 'km',
  theme: 'auto',
  alerts: true,
  basemap: null,
  traffic: true,
  hotspots: true,
  radius: 10,
};

let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* private mode */ }

export const settings = { ...defaults, ...saved };

export const tomtomKey = () => (settings.tomtomKey || config.tomtomKey || '').trim();
export const embedKey = () => (settings.googleEmbedKey || config.googleEmbedKey || '').trim();

export function save(patch) {
  Object.assign(settings, patch);
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* ignore */ }
}

export function welcomed() {
  try { return localStorage.getItem(ONBOARD) === '1'; } catch { return true; }
}
export function markWelcomed() {
  try { localStorage.setItem(ONBOARD, '1'); } catch { /* ignore */ }
}

export async function wipe() {
  try { localStorage.removeItem(KEY); localStorage.removeItem(ONBOARD); } catch { /* ignore */ }
  if ('caches' in window) {
    for (const k of await caches.keys()) if (k.startsWith('jamly')) await caches.delete(k);
  }
}
