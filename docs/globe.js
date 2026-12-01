// Globe tab: the PC app's dotted globe with a dark street map (small streets always hidden), GPX routes and place pins.
(function (root) {
  'use strict';
  const C = root.TL.core;
  const TILES = 'https://tiles.openfreemap.org/planet';
  const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
  const rgb = (r, g, b, a) => a == null ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${a})`;
  // the street map fades in between these zooms, the dots and coastlines fade out (as on the PC)
  const IN0 = 2.6, IN1 = 5.2;
  const fadeIn = (max = 1) => ['interpolate', ['linear'], ['zoom'], IN0, 0, IN1, max];
  // numbered bubbles only below this zoom; set with the slider in Settings (1 = whole globe, 0 = never)
  let groupZoom = (() => { try { const v = parseFloat(localStorage.getItem('tl.groupZoom')); return isFinite(v) ? v : 1; } catch (_) { return 1; } })();
  const clusterMax = () => Math.max(1, Math.ceil(groupZoom));   // MapLibre treats 0 as "not set"
  const GROUPED = ['cluster-glow', 'cluster', 'cluster-n', 'pin-glow0', 'pin0'], SINGLE = ['pin-glow', 'pin'];
  const fadeOut = (max = 1) => ['interpolate', ['linear'], ['zoom'], IN0, max, IN1, 0];

  let libPromise = null;
  function loadLib() {
    if (root.maplibregl) return Promise.resolve();
    return libPromise || (libPromise = new Promise((ok, fail) => {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'vendor/maplibre-gl.css'; document.head.appendChild(l);
      const s = document.createElement('script'); s.src = 'vendor/maplibre-gl.js'; s.onload = ok; s.onerror = () => { libPromise = null; fail(new Error('Could not load the map. Check your connection.')); };
      document.head.appendChild(s);
    }));
  }
  let worldPromise = null;
  const loadWorld = () => worldPromise || (worldPromise = fetch('world.json').then(r => r.json()).then(w => {
    const dots = []; for (let i = 0; i < w.dots.length; i += 2) dots.push([w.dots[i], w.dots[i + 1]]);
    const coast = w.coast.map(a => { const l = []; for (let i = 0; i < a.length; i += 2) l.push([a[i], a[i + 1]]); return l; });
    const grat = [];
    for (let lon = -180; lon < 180; lon += 15) { const l = []; for (let lat = -80; lat <= 80; lat += 4) l.push([lon, lat]); grat.push(l); }
    for (let lat = -75; lat <= 75; lat += 15) { const l = []; for (let lon = -180; lon <= 180; lon += 4) l.push([lon, lat]); grat.push(l); }
    return {
      dots: { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'MultiPoint', coordinates: dots } }] },
      coast: { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: coast } }] },
      grat: { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: grat } }] }
    };
  }));

  // ---------- GPX ----------
  function parseGpx(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    const pts = [];
    for (const p of doc.querySelectorAll('trkpt, rtept')) {
      const la = parseFloat(p.getAttribute('lat')), lo = parseFloat(p.getAttribute('lon'));
      if (isFinite(la) && isFinite(lo)) { const e = p.querySelector('ele'); pts.push([lo, la, e ? parseFloat(e.textContent) : NaN]); }
    }
    let km = 0, climb = 0;
    for (let i = 1; i < pts.length; i++) {
      km += hav(pts[i - 1], pts[i]);
      const d = pts[i][2] - pts[i - 1][2]; if (d > 0) climb += d;
    }
    return { coords: simplify(pts.map(p => [p[0], p[1]]), 0.00004).map(p => [+p[0].toFixed(5), +p[1].toFixed(5)]), km, climb: isFinite(climb) ? Math.round(climb) : 0 };
  }
  function hav(a, b) {
    const R = 6371, r = Math.PI / 180, dLa = (b[1] - a[1]) * r, dLo = (b[0] - a[0]) * r;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  /** Douglas-Peucker (degrees), so a long track stays light on the phone. */
  function simplify(p, tol) {
    if (p.length < 3) return p;
    const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1;
    const stack = [[0, p.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop(); let best = 0, idx = -1;
      const [x1, y1] = p[a], [x2, y2] = p[b], dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy;
      for (let i = a + 1; i < b; i++) {
        let t = L ? ((p[i][0] - x1) * dx + (p[i][1] - y1) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
        const ex = p[i][0] - (x1 + t * dx), ey = p[i][1] - (y1 + t * dy), d = ex * ex + ey * ey;
        if (d > best) { best = d; idx = i; }
      }
      if (best > tol * tol) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
    }
    return p.filter((_, i) => keep[i]);
  }

  /** Parsed routes kept on the phone, keyed by file name (with the file's eTag). */
  function RouteCache(key) {
    const K = 'tl.routes.' + key;
    let m = {}; try { m = JSON.parse(localStorage.getItem(K)) || {}; } catch (_) { }
    return {
      get: n => m[n.toLowerCase()],
      set(n, v) { m[n.toLowerCase()] = v; try { localStorage.setItem(K, JSON.stringify(m)); } catch (_) { } },
      prune(names) { const keep = new Set(names.map(n => n.toLowerCase())); for (const k of Object.keys(m)) if (!keep.has(k)) delete m[k]; try { localStorage.setItem(K, JSON.stringify(m)); } catch (_) { } },
      forget() { localStorage.removeItem(K); }
    };
  }

  // ---------- the map ----------
  function style(world) {
    const name = ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']];
    const road = (id, classes, color, w, minzoom) => ({
      id, type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom,
      filter: ['all', ['match', ['get', 'class'], classes, true, false], ['!=', ['geometry-type'], 'Polygon']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': color, 'line-opacity': fadeIn(), 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 5, w * 0.35, 10, w * 0.8, 14, w * 2.2, 17, w * 6] }
    });
    return {
      version: 8, glyphs: GLYPHS, projection: { type: 'globe' },
      sky: { 'sky-color': '#131313', 'horizon-color': '#3b3366', 'fog-color': '#131313', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.9, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.45, 4, 0.2, 7, 0] },
      sources: {
        omt: { type: 'vector', url: TILES, attribution: '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>' },
        dots: { type: 'geojson', data: world.dots }, coast: { type: 'geojson', data: world.coast }, grat: { type: 'geojson', data: world.grat },
        routes: { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, lineMetrics: false },
        acts: { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, cluster: true, clusterRadius: 30, clusterMaxZoom: clusterMax() },
        // the same clusters again, only for the numbers: if the label font can't load, the bubbles still show
        actsN: { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, cluster: true, clusterRadius: 30, clusterMaxZoom: clusterMax() },
        // every workout on its own, used from zoom 1 in (bubbles only at the farthest zoom, as William asked)
        pins: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }
      },
      layers: [
        // ocean at globe scale, land colour once the street map takes over (water is drawn on it)
        { id: 'bg', type: 'background', paint: { 'background-color': ['interpolate', ['linear'], ['zoom'], IN0, rgb(23, 23, 28), IN1, rgb(32, 32, 37)] } },
        { id: 'grat', type: 'line', source: 'grat', paint: { 'line-color': rgb(200, 195, 235), 'line-width': 0.6, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.11, 3.5, 0] } },
        { id: 'wood', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: ['match', ['get', 'class'], ['wood', 'forest'], true, false], paint: { 'fill-color': rgb(31, 40, 34), 'fill-opacity': fadeIn() } },
        { id: 'grass', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: ['match', ['get', 'class'], ['wood', 'forest', 'ice', 'sand', 'rock', 'glacier'], false, true], paint: { 'fill-color': rgb(32, 38, 33), 'fill-opacity': fadeIn() } },
        { id: 'ice', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: ['match', ['get', 'class'], ['ice', 'sand', 'rock', 'glacier'], true, false], paint: { 'fill-color': rgb(42, 44, 50), 'fill-opacity': fadeIn() } },
        { id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', paint: { 'fill-color': rgb(32, 38, 33), 'fill-opacity': fadeIn() } },
        { id: 'urban', type: 'fill', source: 'omt', 'source-layer': 'landuse', minzoom: 7, filter: ['match', ['get', 'class'], ['residential', 'commercial', 'industrial', 'retail', 'suburb', 'neighbourhood', 'quarter'], true, false], paint: { 'fill-color': rgb(35, 35, 40), 'fill-opacity': fadeIn() } },
        { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': rgb(13, 16, 27), 'fill-opacity': fadeIn() } },
        { id: 'waterway', type: 'line', source: 'omt', 'source-layer': 'waterway', minzoom: 6, paint: { 'line-color': rgb(30, 38, 58), 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.5, 14, 2] } },
        { id: 'rail', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 7, filter: ['match', ['get', 'class'], ['rail', 'transit'], true, false], paint: { 'line-color': rgb(64, 64, 74), 'line-width': 1, 'line-dasharray': [3, 3] } },
        // no minor streets, service roads, paths or buildings: the "hide small roads" mode, always
        road('roads2', ['secondary', 'tertiary'], rgb(74, 74, 84), 2.0, 7),
        road('roads1', ['trunk', 'primary'], rgb(78, 78, 88), 2.6, 4),
        road('roads0', ['motorway'], rgb(82, 82, 92), 3.0, 3),
        { id: 'border', type: 'line', source: 'omt', 'source-layer': 'boundary', filter: ['all', ['<=', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': rgb(90, 86, 120), 'line-width': 1, 'line-dasharray': [2, 2], 'line-opacity': fadeIn(0.8) } },
        { id: 'coast', type: 'line', source: 'coast', paint: { 'line-color': rgb(190, 184, 230), 'line-width': 0.8, 'line-opacity': fadeOut(0.35) } },
        { id: 'dots', type: 'circle', source: 'dots', paint: { 'circle-color': rgb(205, 198, 240), 'circle-radius': ['interpolate', ['linear'], ['zoom'], 0, 1, 2, 1.4, 4, 2.2], 'circle-opacity': fadeOut(0.55), 'circle-pitch-alignment': 'map' } },
        { id: 'places', type: 'symbol', source: 'omt', 'source-layer': 'place', filter: ['match', ['get', 'class'], ['city', 'town', 'village', 'suburb'], true, false],
          layout: { 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': ['match', ['get', 'class'], 'city', 13, 'town', 12, 11], 'text-max-width': 8, 'text-padding': 4 },
          paint: { 'text-color': rgb(200, 200, 212), 'text-halo-color': rgb(19, 19, 22, 0.85), 'text-halo-width': 1.2, 'text-opacity': fadeIn() } },
        { id: 'countries', type: 'symbol', source: 'omt', 'source-layer': 'place', filter: ['==', ['get', 'class'], 'country'], maxzoom: 7,
          layout: { 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-transform': 'uppercase', 'text-letter-spacing': 0.1, 'text-max-width': 7 },
          paint: { 'text-color': rgb(150, 146, 180), 'text-halo-color': rgb(19, 19, 22, 0.8), 'text-halo-width': 1, 'text-opacity': fadeIn() } },
        // workouts
        { id: 'route-glow', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 3, 12, 9], 'line-opacity': 0.18, 'line-blur': 2 } },
        { id: 'route', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 1.4, 12, 3.2, 16, 4.5], 'line-opacity': 0.92 } },
        { id: 'cluster-glow', type: 'circle', source: 'acts', maxzoom: groupZoom, filter: ['has', 'point_count'], paint: { 'circle-color': '#7c6ce0', 'circle-opacity': 0.25, 'circle-radius': ['step', ['get', 'point_count'], 20, 10, 24, 50, 28], 'circle-blur': 0.6 } },
        { id: 'cluster', type: 'circle', source: 'acts', maxzoom: groupZoom, filter: ['has', 'point_count'], paint: { 'circle-color': rgb(36, 34, 48), 'circle-stroke-color': rgb(240, 240, 240, 0.8), 'circle-stroke-width': 1.2, 'circle-radius': ['step', ['get', 'point_count'], 13, 10, 16, 50, 19] } },
        { id: 'cluster-n', type: 'symbol', source: 'actsN', maxzoom: groupZoom, filter: ['has', 'point_count'], layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-allow-overlap': true }, paint: { 'text-color': '#f0f0f0' } },
        { id: 'pin-glow0', type: 'circle', source: 'acts', maxzoom: groupZoom, filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'kind'], 'pin']], paint: { 'circle-color': ['get', 'color'], 'circle-opacity': 0.25, 'circle-radius': 12, 'circle-blur': 0.7 } },
        { id: 'pin0', type: 'circle', source: 'acts', maxzoom: groupZoom, filter: ['!', ['has', 'point_count']], paint: { 'circle-color': ['case', ['==', ['get', 'kind'], 'pin'], ['get', 'color'], rgb(169, 211, 126)], 'circle-radius': ['case', ['==', ['get', 'kind'], 'pin'], 6, 3.5], 'circle-stroke-color': '#131313', 'circle-stroke-width': 1.5 } },
        { id: 'pin-glow', type: 'circle', source: 'pins', minzoom: groupZoom, filter: ['==', ['get', 'kind'], 'pin'], paint: { 'circle-color': ['get', 'color'], 'circle-opacity': 0.25, 'circle-radius': 12, 'circle-blur': 0.7 } },
        { id: 'pin', type: 'circle', source: 'pins', minzoom: groupZoom, paint: { 'circle-color': ['case', ['==', ['get', 'kind'], 'pin'], ['get', 'color'], rgb(169, 211, 126)], 'circle-radius': ['case', ['==', ['get', 'kind'], 'pin'], 6, 3.5], 'circle-stroke-color': '#131313', 'circle-stroke-width': 1.5 } }
      ]
    };
  }

  /** Zoom at which the whole globe fits the screen (MapLibre's globe grows with 1/cos(latitude)). */
  function wholeZoom(map, lat) {
    const c = map.getContainer(), D = Math.min(c.clientWidth, c.clientHeight - 230) * 0.92;
    return Math.log2(D * Math.PI / 512 * Math.cos(lat * Math.PI / 180));
  }

  function Globe(opts) {
    // opts: { el, getStore, getDrive, accountKey, onOpen(workoutId), card }
    let map = null, routeCache = RouteCache(opts.accountKey), loading = false, lastFit = null, sel = null;

    function features() {
      const store = opts.getStore(), s = store.state.settings, routes = [], acts = [];
      for (const w of C.workouts(store.state.entries)) {
        const e0 = w[0], wid = C.workoutId(e0), color = w.length > 1 ? '#f36e37' : C.activityColor(s, e0.Activity);
        let hasRoute = false;
        for (const e of w) {
          const r = e.RouteFile && routeCache.get(e.RouteFile);
          if (!r || !r.coords || r.coords.length < 2) continue;
          hasRoute = true;
          routes.push({ type: 'Feature', properties: { wid, color: C.activityColor(s, e.Activity) }, geometry: { type: 'LineString', coordinates: r.coords } });
          acts.push({ type: 'Feature', properties: { wid, kind: 'start', color }, geometry: { type: 'Point', coordinates: r.coords[0] } });
        }
        if (!hasRoute && e0.Lat != null && e0.Lon != null && !s.RoutesOnly)
          acts.push({ type: 'Feature', properties: { wid, kind: 'pin', color }, geometry: { type: 'Point', coordinates: [e0.Lon, e0.Lat] } });
      }
      return { routes: { type: 'FeatureCollection', features: routes }, acts: { type: 'FeatureCollection', features: acts } };
    }
    function refresh() {
      if (!map || !map.getSource('routes')) return;
      const f = features();
      map.getSource('routes').setData(f.routes); map.getSource('acts').setData(f.acts); map.getSource('actsN').setData(f.acts); map.getSource('pins').setData(f.acts);
      opts.onCount && opts.onCount(f.acts.features.length);
    }
    /** Downloads GPX files used by workouts that aren't on the phone yet (or changed). */
    async function loadRoutes() {
      const store = opts.getStore(), drive = opts.getDrive(), st = store.state;
      if (loading || !st.folder || !drive.listRoutes) return;
      const wanted = new Set(st.entries.filter(e => e.RouteFile).map(e => e.RouteFile.toLowerCase()));
      if (!wanted.size) { routeCache.prune([]); return; }
      loading = true;
      try {
        const files = await drive.listRoutes(st.folder);
        let changed = false;
        const todo = files.filter(f => wanted.has(f.name.toLowerCase()) && (!routeCache.get(f.name) || routeCache.get(f.name).eTag !== f.eTag));
        for (let i = 0; i < todo.length; i += 4) {
          await Promise.all(todo.slice(i, i + 4).map(async f => {
            try {
              const text = await drive.read(st.folder + '/Routes', f.name, f);
              routeCache.set(f.name, Object.assign(parseGpx(text), { eTag: f.eTag }));
              changed = true;
            } catch (_) { }
          }));
          if (changed) refresh();
        }
        routeCache.prune(files.filter(f => wanted.has(f.name.toLowerCase())).map(f => f.name));
        if (changed) refresh();
      } finally { loading = false; }
    }

    async function show() {
      if (!map) {
        await loadLib();
        const world = await loadWorld();
        map = new maplibregl.Map({
          container: opts.el, style: style(world), center: [10, 30], zoom: 0.5, minZoom: 0, maxZoom: 17,
          attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, touchPitch: false, renderWorldCopies: false,
          fadeDuration: 150, maxTileCacheSize: 300
        });
        map.touchZoomRotate.disableRotation();
        map.on('load', () => { setGroupZoom(groupZoom); refresh(); fitAll(false); });
        map.on('click', onTap);
        for (const l of ['cluster', 'pin0', 'pin', 'route']) {
          map.on('mouseenter', l, () => { map.getCanvas().style.cursor = 'pointer'; });
          map.on('mouseleave', l, () => { map.getCanvas().style.cursor = ''; });
        }
      } else { map.resize(); refresh(); }
      loadRoutes().catch(() => { });
    }
    function onTap(ev) {
      const pad = 10, box = [[ev.point.x - pad, ev.point.y - pad], [ev.point.x + pad, ev.point.y + pad]];
      const hits = map.queryRenderedFeatures(box, { layers: ['cluster', 'pin0', 'pin', 'route'] });
      const cl = hits.find(h => h.layer.id === 'cluster');
      if (cl) {
        map.getSource('acts').getClusterExpansionZoom(cl.properties.cluster_id).then(z => map.easeTo({ center: cl.geometry.coordinates, zoom: Math.max(groupZoom + 0.6, Math.min(z + 0.3, 14)), duration: 600 }));
        return;
      }
      const h = hits.find(h => h.layer.id === 'pin' || h.layer.id === 'pin0') || hits.find(h => h.layer.id === 'route');
      if (h) { select(h.properties.wid); return; }
      select(null);
    }
    function select(wid) {
      sel = wid; opts.card(wid);
      if (map && map.getLayer('route')) {
        const on = ['==', ['get', 'wid'], wid || ''];
        map.setPaintProperty('route', 'line-width', ['interpolate', ['linear'], ['zoom'], 2, ['case', on, 2.6, 1.4], 12, ['case', on, 5, 3.2], 16, ['case', on, 7, 4.5]]);
        map.setPaintProperty('route', 'line-opacity', wid ? ['case', ['==', ['get', 'wid'], wid], 1, 0.45] : 0.92);
      }
    }
    /** Shows every workout, or the whole globe when there are none. */
    function fitAll(animate = true) {
      if (!map) return;
      const f = features(), pts = [];
      f.routes.features.forEach(x => x.geometry.coordinates.forEach(c => pts.push(c)));
      f.acts.features.forEach(x => pts.push(x.geometry.coordinates));
      if (!pts.length) { map.easeTo({ center: [10, 30], zoom: wholeZoom(map, 30), duration: animate ? 800 : 0 }); return; }
      let w = 180, e = -180, s = 90, n = -90;
      for (const [x, y] of pts) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
      if (e - w > 100 || n - s > 60) { const la = Math.max(-50, Math.min(50, (s + n) / 2)); map.easeTo({ center: [(w + e) / 2, la], zoom: wholeZoom(map, la), duration: animate ? 800 : 0 }); return; }
      map.fitBounds([[w, s], [e, n]], { padding: { top: 110, bottom: 130, left: 40, right: 40 }, maxZoom: 12, duration: animate ? 900 : 0 });
    }
    function whole() {
      select(null); if (!map) return;
      const la = Math.max(-50, Math.min(50, map.getCenter().lat));
      map.easeTo({ center: [map.getCenter().lng, la], zoom: wholeZoom(map, la), duration: 900 });
    }
    function flyTo(wid) {
      if (!map) return;
      const f = features(), pts = [];
      f.routes.features.filter(x => x.properties.wid === wid).forEach(x => x.geometry.coordinates.forEach(c => pts.push(c)));
      if (!pts.length) f.acts.features.filter(x => x.properties.wid === wid).forEach(x => pts.push(x.geometry.coordinates));
      if (!pts.length) return;
      let w = 180, e = -180, s = 90, n = -90;
      for (const [x, y] of pts) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
      map.fitBounds([[w, s], [e, n]], { padding: { top: 120, bottom: 260, left: 50, right: 50 }, maxZoom: 13, duration: 1200 });
      select(wid);
    }
    function setGroupZoom(v) {
      groupZoom = v;
      try { localStorage.setItem('tl.groupZoom', String(v)); } catch (_) { }
      if (!map || !map.getLayer('pin')) return;
      // "Never": hide the bubble layers (a zoom range of 0 to 0 isn't honoured)
      for (const id of GROUPED) { map.setLayerZoomRange(id, 0, Math.max(v, 0.01)); map.setLayoutProperty(id, 'visibility', v > 0 ? 'visible' : 'none'); }
      for (const id of SINGLE) map.setLayerZoomRange(id, v, 24);
      for (const id of ['acts', 'actsN']) map.getSource(id).setClusterOptions({ cluster: true, clusterRadius: 30, clusterMaxZoom: clusterMax() });
    }
    return { show, refresh, setGroupZoom, get groupZoom() { return groupZoom; }, loadRoutes, fitAll, whole, flyTo, select, routeInfo: n => routeCache.get(n), forget: () => routeCache.forget(), get map() { return map; } };
  }

  root.TL.globe = { Globe, parseGpx };
})(typeof window !== 'undefined' ? window : globalThis);
