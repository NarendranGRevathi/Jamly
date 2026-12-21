/*
 * Jamly configuration.
 *
 * Live traffic, hotspots, place search and route traffic come from TomTom.
 * Get a free key at https://developer.tomtom.com (no card needed), then either:
 *   - paste it below, or
 *   - add it as the repository secret TOMTOM_KEY: the GitHub Pages workflow
 *     fills it in at deploy time, so it never sits in your git history.
 *
 * In the TomTom dashboard, restrict the key to your site's domain.
 * Browser apps always expose their key to the browser; the domain restriction
 * is what stops other sites from using it.
 *
 * googleEmbedKey is optional. With a Google Maps "Embed API" key, Street View
 * opens inside Jamly. Without one, Jamly opens Street View in Google Maps or
 * Mapillary in a new tab.
 */
export default {
  tomtomKey: '',
  googleEmbedKey: '',
};
