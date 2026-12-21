<p align="center"><img src="icons/icon.svg" width="96" alt="Jamly logo"></p>

<h1 align="center">Jamly</h1>
<p align="center"><b>See the jam before you're in it.</b><br>Live traffic hotspots anywhere in the world. No account, no tracking.</p>

---

## What it does

- **Live traffic everywhere.** Roads are coloured by real-time speed, from green to dark red, on a world map.
- **Hotspots.** Zoom into any city or road and Jamly lists every jam, crash, closure and road works in view, worst first, with the delay each one adds.
- **Traffic ahead.** Tap *Start watching the road* and Jamly looks in the direction you're moving. You get a banner and a buzz before a heavy jam, crash or closure.
- **Trip check.** Enter a destination to see travel time, the delay from traffic, up to 3 alternative routes, and each slowdown along the way.
- **Street View.** Tap the person button, then any street, to look around at street level.
- **Map types:** Streets, Satellite, Hybrid, Terrain and Night.
- **Explore.** Jump to busy cities around the world and see their traffic right now.
- Installable on phones and desktops (PWA), with light and dark themes, km or miles.

## Privacy

Jamly is a static web app. It has **no server, no database, no analytics, no cookies and no accounts**.

- Your location is read by your browser and used only on your device. It is never uploaded or stored.
- Settings (theme, units, optional keys) stay in your browser's local storage. *Settings → Clear my data* wipes them.
- To draw the map, your browser fetches map tiles and traffic data for the area on screen from the providers below, as every web map does. The places you search for go to the search provider.
- A strict Content Security Policy only allows those providers.

## Data providers

| What | Provider | Key needed |
|---|---|---|
| Live traffic flow, incidents, search, routing | [TomTom](https://developer.tomtom.com) | Yes, free tier |
| Streets and night maps | [TomTom](https://developer.tomtom.com) map tiles (same key). Without a key: [OpenStreetMap](https://www.openstreetmap.org) | Same TomTom key |
| Satellite labels | Esri World Boundaries and Places | No |
| Satellite imagery | [Esri World Imagery](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9) | No |
| Terrain | [OpenTopoMap](https://opentopomap.org) | No |
| Search without a TomTom key | [Nominatim](https://nominatim.org) | No |
| Street View | Google Street View or [Mapillary](https://www.mapillary.com) (new tab), or Google Maps Embed in the app | Optional |

The map, satellite, terrain and Street View links work without any key. Live traffic needs a TomTom key.

## Run it locally

No build step and no dependencies. Serve the folder with any static server:

```bash
python3 -m http.server 8080
# open http://localhost:8080
```

Then open **Settings → Data provider keys** and paste your TomTom key. It is kept only in that browser.

## Publish it free on GitHub Pages

1. Get a free TomTom key at <https://developer.tomtom.com>. In the TomTom dashboard, restrict it to your site's domain (for example `yourname.github.io`).
2. In this repository, go to **Settings → Secrets and variables → Actions** and add a secret named `TOMTOM_KEY`.
   Optionally add `GOOGLE_EMBED_KEY` (a Google Maps *Embed API* key) to show Street View inside the app.
3. Go to **Settings → Pages** and set **Source** to **GitHub Actions**.
4. Push to `main`. The *Deploy to GitHub Pages* workflow fills in the keys and publishes the site.

Your key never goes into git history. Like any browser map app, the key is visible in the deployed site's code, which is why the domain restriction in step 1 matters.

### Before heavy public use

The free map servers in this app are meant for light use. If Jamly gets real traffic:

- Watch your TomTom usage. The free tier has a daily request limit.
- Read the tile usage policies for [OpenStreetMap](https://operations.osmfoundation.org/policies/tiles/) (used only when no TomTom key is set), [Esri](https://www.esri.com/en-us/legal/terms/full-master-agreement) and [OpenTopoMap](https://opentopomap.org/about), and switch to a paid tile plan (TomTom, MapTiler, Stadia, Mapbox and others) if needed. The tile URLs are in `basemapLayers()` near the top of `js/app.js`.

## Project layout

```
index.html            App shell and markup
css/app.css           All styling (light and dark)
js/app.js             Map, panels, hotspots, traffic ahead, routes, street view
js/traffic.js         TomTom and Nominatim API calls
js/geo.js             Distance, bearing and formatting helpers
js/store.js           Settings kept in the browser
js/config.js          Optional built-in API keys
js/cities.js          Cities in the Explore tab
sw.js                 Offline cache for the app's own files only
vendor/leaflet/       Leaflet 1.9.4 map library (BSD-2-Clause)
```

## Safety

Don't use your phone while driving. Mount it, or let a passenger check. Traffic data can be incomplete or delayed. Coverage varies by country.

## License

MIT © NarendranGRevathi. See [LICENSE](LICENSE). Leaflet is BSD-2-Clause, see `vendor/leaflet/LICENSE`.
