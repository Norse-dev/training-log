// Training Log for phones: screens and forms.
(function () {
  'use strict';
  const C = TL.core, S = TL.sync;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const num = v => { if (v == null) return NaN; const s = String(v).trim().replace(',', '.'); return s === '' ? NaN : Number(s); };
  const totT = v => C.short(v >= 60 ? Math.round(v) : v);   // totals: no seconds once over an hour
  const fmtNum = (v, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toString();

  let auth = null, drive = null, store = null, me = null, globe = null;
  const ui = { tab: 'log', period: 'week', metric: 'time', open: null, gridYear: new Date().getFullYear(), sel: null };
  const cfg = () => store.state.settings;

  // ---------- background contour lines (same field as the PC app's Theme.Contours) ----------
  function drawContours() {
    const cv = $('#contours'), dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = innerWidth, h = Math.max(innerHeight, screen.height || 0);
    if (cv._w === w && Math.abs((cv._h || 0) - h) < 140) return;
    cv._w = w; cv._h = h; cv.width = w * dpr; cv.height = h * dpr;
    const g = cv.getContext('2d'); g.scale(dpr, dpr);
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const hills = Array.from({ length: 7 }, () => ({ x: rnd() * w, y: rnd() * h, r: (0.18 + rnd() * 0.35) * Math.max(w, h), a: (rnd() < 0.25 ? -1 : 1) * (0.5 + rnd()) }));
    const p1 = rnd() * 6, p2 = rnd() * 6;
    const F = (x, y) => { let v = 0.25 * Math.sin(x / 140 + p1) * Math.cos(y / 170 + p2); for (const k of hills) { const dx = x - k.x, dy = y - k.y; v += k.a * Math.exp(-(dx * dx + dy * dy) / (2 * k.r * k.r)); } return v; };
    const cell = 6, nx = Math.ceil(w / cell) + 2, ny = Math.ceil(h / cell) + 2, f = new Float64Array(nx * ny);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const v = F(i * cell, j * cell); f[i * ny + j] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
    const step = (hi - lo) / 16, paths = [new Path2D(), new Path2D()];
    for (let i = 0; i < nx - 1; i++) for (let j = 0; j < ny - 1; j++) {
      const a = f[i * ny + j], b = f[(i + 1) * ny + j], c = f[(i + 1) * ny + j + 1], d = f[i * ny + j + 1];
      const mn = Math.min(a, b, c, d), mx = Math.max(a, b, c, d);
      for (let k = Math.ceil((mn - lo) / step); k <= Math.floor((mx - lo) / step); k++) {
        const L = lo + k * step, pts = [], x0 = i * cell, y0 = j * cell;
        const E = (v1, v2, ax, ay, bx, by) => { if ((v1 < L) === (v2 < L)) return; const t = (L - v1) / (v2 - v1); pts.push(ax + (bx - ax) * t, ay + (by - ay) * t); };
        E(a, b, x0, y0, x0 + cell, y0); E(b, c, x0 + cell, y0, x0 + cell, y0 + cell); E(c, d, x0 + cell, y0 + cell, x0, y0 + cell); E(d, a, x0, y0 + cell, x0, y0);
        const p = paths[k % 4 === 0 ? 1 : 0];
        if (pts.length >= 4) { p.moveTo(pts[0], pts[1]); p.lineTo(pts[2], pts[3]); }
        if (pts.length === 8) { p.moveTo(pts[4], pts[5]); p.lineTo(pts[6], pts[7]); }
      }
    }
    g.lineWidth = 0.8; g.strokeStyle = 'rgba(70,70,70,.32)'; g.stroke(paths[0]);
    g.lineWidth = 1; g.strokeStyle = 'rgba(84,84,84,.42)'; g.stroke(paths[1]);
  }

  // ---------- screens ----------
  function show(id) { for (const s of ['boot', 'signin', 'nofolder', 'app']) $('#' + s).hidden = s !== id; }
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(t._h); t._h = setTimeout(() => { t.hidden = true; }, 2600);
  }
  function banner(html, btn, fn) {
    const b = $('#banner');
    if (!html) { b.hidden = true; return; }
    b.innerHTML = `<span>${html}</span>` + (btn ? `<button>${esc(btn)}</button>` : '');
    if (btn) b.querySelector('button').onclick = fn;
    b.hidden = false;
  }
  function setSync(kind, text) {
    const p = $('#syncPill'); p.className = 'sync ' + kind; $('#syncText').textContent = text;
  }

  async function boot() {
    drawContours();
    addEventListener('resize', () => { clearTimeout(drawContours._t); drawContours._t = setTimeout(drawContours, 200); });
    const demo = /[?&]demo\b/.test(location.search);
    if (demo) {
      drive = S.DemoDrive(); window.__demoDrive = drive;
      // the sample data is made fresh each time, so don't reuse a phone copy from an earlier visit
      try { for (const k of ['tl.data.demo', 'tl.routes.demo']) localStorage.removeItem(k); } catch (_) { }
      return start('demo', { displayName: 'Demo account', userPrincipalName: 'Sample data, nothing is saved' });
    }
    try {
      auth = S.Auth();
      const acct = await auth.init();
      if (!acct) { show('signin'); return; }
      drive = S.GraphDrive(auth);
      start(acct.homeAccountId, { displayName: acct.name, userPrincipalName: acct.username });
    } catch (e) {
      show('signin');
      $('#signinNote').textContent = 'Sign-in problem: ' + (e.errorMessage || e.message || e);
    }
  }

  function start(key, who) {
    me = who;
    store = S.Store(drive, key);
    globe = TL.globe.Globe({
      el: $('#globeMap'), accountKey: key, getStore: () => store, getDrive: () => drive, card: globeCard,
      onCount: n => { const m = $('#globeMsg'); m.hidden = n > 0; m.textContent = 'No workouts with a GPS route or a location yet. Attach GPX files or set a location in the PC app and they appear here.'; }
    });
    if (key === 'demo') window.__tlGlobe = globe;
    show('app');
    render();
    if (!store.state.lastSync) setSync('busy', 'Loading…');
    doSync(true);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) doSync(); });
    addEventListener('online', () => doSync());
  }

  let lastAuto = 0;
  async function doSync(first) {
    if (!store) return;
    if (!first && Date.now() - lastAuto < 4000 && !store.pending) return;
    lastAuto = Date.now();
    setSync('busy', store.pending ? 'Saving…' : 'Syncing…');
    try {
      await store.sync();
      banner(null);
      setSync('ok', 'Synced');
      if (ui.tab === 'globe') { globe.refresh(); globe.loadRoutes().catch(() => { }); }
      $('#nofolder').hidden = true; if ($('#app').hidden) show('app');
    } catch (e) {
      if (e.noFolder) { show('nofolder'); return; }
      if (e.status === 401) {
        setSync('error', store.pending ? 'Not saved' : 'Signed out');
        banner('Sign in again to sync with OneDrive.' + (store.pending ? ' Your changes are kept on this phone until then.' : ''), 'Sign in', () => auth.renew());
      } else if (e instanceof TypeError || !navigator.onLine) {
        setSync('pending', store.pending ? 'Offline, will save' : 'Offline');
      } else {
        setSync('error', 'Sync failed');
        banner(esc(e.message || 'Could not reach OneDrive.'), 'Retry', () => doSync());
      }
    }
    render();
  }

  // ---------- Log tab ----------
  function workoutTitle(w) {
    return w.length > 1 ? w.map(e => e.Activity).join(' + ') : w[0].Activity;
  }
  function renderLog() {
    const s = cfg(), st = store.state;
    const items = C.workouts(st.entries).map(w => ({ day: C.dayOf(w[0]), w }))
      .concat(st.days.map(d => ({ day: C.dayOf(d), d })))
      .sort((a, b) => b.day.localeCompare(a.day));
    const t = C.today(), ws = C.weekStart(s, t);
    const wk = C.between(st.entries, ws, C.addDays(ws, 7));
    const wn = C.workouts(wk).length;
    $('#weekLine').textContent = wn ? `This week: ${totT(wk.reduce((a, e) => a + (e.DurationMin || 0), 0))} over ${wn} workout${wn > 1 ? 's' : ''}` : 'Nothing logged this week yet.';
    const list = $('#logList');
    if (!items.length) { list.innerHTML = `<div class="empty">${store.state.lastSync ? 'No workouts yet. Tap + to log your first session.' : 'Loading your log…'}</div>`; return; }
    if (!ui.open) ui.open = new Set([items[0].day.slice(0, 7), C.dayKey(t).slice(0, 7)]);
    const groups = new Map();
    for (const it of items) { const k = it.day.slice(0, 7); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
    let html = '', lastYear = String(t.getFullYear());
    for (const [k, g] of groups) {
      const [y, m] = k.split('-');
      if (y !== lastYear) { html += `<div class="year-h">${y}</div>`; lastYear = y; }
      const mins = g.reduce((a, it) => a + (it.w ? it.w.reduce((b, e) => b + (e.DurationMin || 0), 0) : 0), 0);
      const nw = g.filter(it => it.w).length;
      html += `<div class="month ${ui.open.has(k) ? 'open' : ''}" data-m="${k}"><button class="month-h"><span class="name"><span class="chev"></span>${MONTHS[+m - 1]}</span><span class="tot">${nw ? totT(mins) + ' · ' + nw : ''}</span></button><div class="items">`;
      if (ui.open.has(k)) for (const it of g) html += it.w ? workoutRow(it.w) : dayRow(it.d);
      html += '</div></div>';
    }
    list.innerHTML = html;
  }
  function dateLabel(day) { const d = C.parseDay(day); return `${DOW[d.getDay()]} ${d.getDate()}`; }
  function workoutRow(w) {
    const s = cfg(), e0 = w[0];
    const mins = w.reduce((a, e) => a + (e.DurationMin || 0), 0), km = w.reduce((a, e) => a + (e.DistanceKm || 0), 0);
    const bits = [C.short(mins)];
    if (km > 0) bits.push(C.fmtDist(s, km));
    const rpe = Math.max(...w.map(e => e.Rpe || 0)); if (rpe) bits.push('effort ' + rpe);
    const hr = w.find(e => e.AvgHr); if (hr) bits.push(hr.AvgHr + ' bpm');
    const tags = (e0.Tags || []).map(t => `<span class="tag ${t.toLowerCase() === 'brick' ? 'brick' : ''}">${esc(t)}</span>`).join('');
    const notes = w.map(e => e.Notes).filter(Boolean).join(' · ');
    const col = w.length > 1 ? '#f36e37' : C.activityColor(s, e0.Activity);
    return `<button class="item" data-w="${esc(C.workoutId(e0))}"><span class="dot" style="background:${col}"></span><span class="main"><span class="t">${esc(workoutTitle(w))} ${tags}</span><span class="s">${esc(bits.join(' · '))}${e0.Place ? ' · ' + esc(e0.Place) : ''}</span>${notes ? `<div class="n">${esc(notes)}</div>` : ''}</span><span class="d">${dateLabel(C.dayOf(e0))}</span></button>`;
  }
  function dayRow(d) {
    const sick = (d.Tags || []).some(t => t.toLowerCase() === 'sick');
    return `<button class="item" data-day="${esc(C.keyOf(d))}"><span class="dot hollow"></span><span class="main"><span class="t">${d.Kind === 'Off' ? 'Off day' : 'Rest day'} ${sick ? '<span class="tag sick">Sick</span>' : ''}</span>${d.Notes ? `<div class="n">${esc(d.Notes)}</div>` : ''}</span><span class="d">${dateLabel(C.dayOf(d))}</span></button>`;
  }

  // ---------- Data tab ----------
  function renderData() {
    const s = cfg(), E = store.state.entries, t = C.today();
    const L = C.trainingLoad(E, t), ws = C.weekStart(s, t);
    const wk = C.between(E, ws, C.addDays(ws, 7));
    $('#nowCard').innerHTML = `<h3>Now</h3><div class="stats">
      <div class="stat"><div class="v">${fmtNum(L.fitness, 0)}</div><div class="l">Fitness</div></div>
      <div class="stat"><div class="v">${fmtNum(L.fatigue, 0)}</div><div class="l">Fatigue</div></div>
      <div class="stat"><div class="v">${C.weekStreak(s, E, t)}</div><div class="l">Week streak</div></div>
      <div class="stat"><div class="v">${totT(wk.reduce((a, e) => a + (e.DurationMin || 0), 0))}</div><div class="l">This week</div></div>
      <div class="stat"><div class="v">${C.workouts(wk).length}</div><div class="l">Workouts</div></div>
      <div class="stat"><div class="v">${C.fmtDist(s, wk.reduce((a, e) => a + (e.DistanceKm || 0), 0)).split(' ')[0]}</div><div class="l">${C.unit(s)} this week</div></div>
    </div><div class="status">Status: <b>${C.loadStatus(L.fitness, L.fatigue)}</b> <span class="muted">· fitness is your 6-week load, fatigue the last week</span></div>`;
    renderChart();
    renderGrid();
    renderFour();
  }

  function fmtMetric(m, v) {
    const s = cfg();
    return m === 'time' ? totT(v) : m === 'distance' ? C.fmtDist(s, v) : m === 'load' ? fmtNum(v, 0) : String(Math.round(v));
  }
  function typeOrder(keys) {
    const list = cfg().Activities.map(a => a.toLowerCase());
    return [...keys].sort((a, b) => { const i = list.indexOf(a.toLowerCase()), j = list.indexOf(b.toLowerCase()); return (i < 0 ? 99 : i) - (j < 0 ? 99 : j) || a.localeCompare(b); });
  }
  const colorFor = k => k === 'Brick' ? '#f36e37' : C.activityColor(cfg(), k);

  function renderChart() {
    const s = cfg(), E = store.state.entries, t = C.today(), m = ui.metric, P = ui.period;
    $$('#periodSeg button').forEach(b => b.classList.toggle('on', b.dataset.v === P));
    $$('#metricSeg button').forEach(b => b.classList.toggle('on', b.dataset.v === m));
    const R = C.ranges(s, P, t);
    let cum = new Map();
    const cols = R.map(r => {
      const sp = C.split(C.between(E, r.start, r.end), m);
      if (P === 'year') { for (const [k, v] of sp) cum.set(k, (cum.get(k) || 0) + v); return Object.assign({}, r, { split: new Map(cum) }); }
      return Object.assign({}, r, { split: sp });
    });
    const totalOf = c => [...c.split.values()].reduce((a, b) => a + b, 0);
    const types = typeOrder(new Set(cols.flatMap(c => [...c.split.keys()])));
    const max = Math.max(1, ...cols.map(totalOf));
    const W = 340, H = 170, top = 10, bottom = 30, left = 2, right = 34;
    const cw = (W - left - right) / cols.length, bw = Math.min(26, cw * 0.62);
    // nice gridlines
    const unitMax = m === 'time' ? max / 60 : m === 'distance' ? C.toDisplay(s, max) : max;
    const stepRaw = unitMax / 3, mag = 10 ** Math.floor(Math.log10(stepRaw || 1)), stepN = [1, 2, 2.5, 5, 10].map(x => x * mag).find(x => x >= stepRaw) || mag;
    const step = m === 'time' ? stepN * 60 : m === 'distance' ? C.fromDisplay(s, stepN) : stepN;
    const ymax = Math.max(max, step * Math.ceil(max / step));
    const y = v => top + (H - top - bottom) * (1 - v / ymax);
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img">`;
    for (let v = step; v <= ymax + 1e-9; v += step) {
      const lab = m === 'time' ? fmtNum(v / 60, 1) + 'h' : m === 'distance' ? fmtNum(C.toDisplay(s, v), 0) : fmtNum(v, 0);
      svg += `<line x1="${left}" x2="${W - right + 4}" y1="${y(v)}" y2="${y(v)}" stroke="#2a2a2a" stroke-width="0.6"/><text x="${W - right + 8}" y="${y(v) + 3}">${lab}</text>`;
    }
    svg += `<line x1="${left}" x2="${W - right + 4}" y1="${y(0)}" y2="${y(0)}" stroke="#3a3a3a" stroke-width="0.8"/>`;
    cols.forEach((c, i) => {
      const x = left + i * cw + (cw - bw) / 2; let acc = 0;
      const sel = ui.sel === i;
      svg += `<rect x="${left + i * cw}" y="${top}" width="${cw}" height="${H - top}" fill="${sel ? 'rgba(152,138,239,.08)' : 'transparent'}" data-i="${i}"/>`;
      const segs = types.filter(k => c.split.get(k) > 0);
      segs.forEach((k, j) => {
        const v = c.split.get(k), y1 = y(acc + v), h = y(acc) - y1;
        const r = j === segs.length - 1 ? Math.min(3, bw / 2, h) : 0;
        svg += r > 0 ? `<path d="M${x},${y(acc)} V${y1 + r} q0,-${r} ${r},-${r} H${x + bw - r} q${r},0 ${r},${r} V${y(acc)} Z" fill="${colorFor(k)}" pointer-events="none"/>`
          : `<rect x="${x}" y="${y1}" width="${bw}" height="${Math.max(0, h - 0.6)}" fill="${colorFor(k)}" pointer-events="none"/>`;
        acc += v;
      });
      const showLab = P !== 'day' || i % 2 === 0 || i === cols.length - 1;
      if (showLab) svg += `<text x="${left + i * cw + cw / 2}" y="${H - bottom + 14}" text-anchor="middle">${esc(c.label)}</text>`;
      if (P === 'week' && (i === 0 || c.start.getMonth() !== cols[i - 1].start.getMonth())) svg += `<text x="${left + i * cw + cw / 2}" y="${H - bottom + 26}" text-anchor="middle" style="fill:#5a5a5a">${c.sub}</text>`;
      if (P === 'day' && (i === 0 || c.start.getMonth() !== cols[i - 1].start.getMonth() || i === cols.length - 1)) svg += `<text x="${left + i * cw + cw / 2}" y="${H - bottom + 26}" text-anchor="middle" style="fill:#5a5a5a">${c.sub}</text>`;
    });
    svg += '</svg>';
    $('#chart').innerHTML = svg;
    $$('#chart rect[data-i]').forEach(r => r.addEventListener('click', () => { const i = +r.dataset.i; ui.sel = ui.sel === i ? null : i; renderChart(); }));

    const names = { day: 'Last 14 days', week: 'Last 12 weeks', month: 'Last 12 months', year: 'Year to date ' + t.getFullYear() };
    const whole = P === 'year' ? totalOf(cols[cols.length - 1]) : cols.reduce((a, c) => a + totalOf(c), 0);
    $('#chartTotal').textContent = fmtMetric(m, whole);
    $('#chartSub').textContent = names[P];
    const sc = ui.sel != null && cols[ui.sel];
    const det = sc || (P === 'year' ? cols[cols.length - 1] : null);
    if (det) {
      const lab = P === 'day' ? `${DOW[det.start.getDay()]} ${det.start.getDate()} ${det.sub}` : P === 'week' ? `Week of ${det.start.getDate()} ${det.sub}` : P === 'month' ? `${MONTHS[det.start.getMonth()]} ${det.start.getFullYear()}` : `To end of ${MONTHS[det.start.getMonth()]}`;
      const parts = typeOrder(det.split.keys()).filter(k => det.split.get(k) > 0).map(k => `${esc(k)} ${fmtMetric(m, det.split.get(k))}`);
      $('#chartDetail').innerHTML = `<b>${lab}: ${fmtMetric(m, totalOf(det))}</b>${parts.length ? ' · ' + parts.join(' · ') : ''}`;
    } else $('#chartDetail').textContent = 'Tap a bar for its breakdown.';
    const tot = new Map(); (P === 'year' ? [cols[cols.length - 1]] : cols).forEach(c => c.split.forEach((v, k) => tot.set(k, (tot.get(k) || 0) + v)));
    $('#legend').innerHTML = types.map(k => `<span><i style="background:${colorFor(k)}"></i>${esc(k)} <em>${fmtMetric(m, tot.get(k) || 0)}</em></span>`).join('');
  }

  /** The PC app's training grid (month view): a square per hour, coloured by workout type. */
  function renderGrid() {
    const s = cfg(), E = store.state.entries, Y = ui.gridYear, t = C.today();
    const cols = [];
    for (let mo = 0; mo < 12; mo++) {
      const a = new Date(Y, mo, 1), b = new Date(Y, mo + 1, 1);
      cols.push({ m: C.split(C.between(E, a, b), 'time'), future: a > t });
    }
    const maxMin = Math.max(0, ...cols.map(c => [...c.m.values()].reduce((x, y) => x + y, 0)));
    let per = 60; while (maxMin / per > 10 * 2) per *= 2;   // two squares per row, 10 rows
    const W = 340, cw = W / 12, sq = Math.min(10, (cw - 6) / 2), gap = 2, rows = 10, H = rows * (sq + gap) + 18;
    let svg = `<svg viewBox="0 0 ${W} ${H}" class="gridsvg">`;
    cols.forEach((c, i) => {
      const types = typeOrder(c.m.keys()), cells = [];
      for (const k of types) { const n = Math.round(c.m.get(k) / per); for (let j = 0; j < n; j++) cells.push(colorFor(k)); }
      const x0 = i * cw + (cw - (2 * sq + gap)) / 2;
      for (let r = 0; r < rows; r++) for (let q = 0; q < 2; q++) {
        const idx = r * 2 + q, col = cells[idx] || (c.future ? '#19191a' : '#222');
        svg += `<rect x="${x0 + q * (sq + gap)}" y="${(rows - 1 - r) * (sq + gap)}" width="${sq}" height="${sq}" rx="2" fill="${col}"/>`;
      }
      svg += `<text x="${i * cw + cw / 2}" y="${H - 3}" text-anchor="middle">${'JFMAMJJASOND'[i]}</text>`;
    });
    svg += '</svg>';
    $('#gridCard').innerHTML = `<div class="grid-head"><h3 style="margin:0">Training ${Y}</h3><div class="yr"><button data-y="-1" aria-label="Previous year">‹</button><button data-y="1" aria-label="Next year">›</button></div></div>
      <div id="grid">${svg}</div><div class="fine muted" style="margin-top:6px">Each square is ${per >= 60 ? per / 60 + ' h' : per + ' min'} of training.</div>`;
    $$('#gridCard [data-y]').forEach(b => b.onclick = () => { ui.gridYear += +b.dataset.y; renderGrid(); });
  }

  function renderFour() {
    const s = cfg(), E = store.state.entries, t = C.addDays(C.today(), 1);
    const now = C.between(E, C.addDays(t, -28), t), before = C.between(E, C.addDays(t, -56), C.addDays(t, -28));
    const sum = (l, f) => l.reduce((a, e) => a + (f(e) || 0), 0);
    const mix = C.effortMix(now), mixT = mix.reduce((a, b) => a + b, 0) || 1;
    const mixCol = ['#6ebecd', '#988aef', '#f06090', '#f36e37'];
    const hrs = now.filter(e => e.AvgHr > 0);
    const z = [0, 0, 0, 0, 0]; now.forEach(e => (e.Zones || []).forEach((v, i) => { if (i < 5) z[i] += v || 0; }));
    const zT = z.reduce((a, b) => a + b, 0);
    const zCol = ['#6ebecd', '#a9d37e', '#e6c86e', '#f06090', '#f36e37'];
    $('#fourCard').innerHTML = `<h3>Last 4 weeks</h3>
      <div class="kv"><span>Training time</span><span class="r"><b>${totT(sum(now, e => e.DurationMin))}</b> · ${C.percent(sum(before, e => e.DurationMin), sum(now, e => e.DurationMin))}</span></div>
      <div class="kv"><span>Distance</span><span class="r"><b>${C.fmtDist(s, sum(now, e => e.DistanceKm))}</b> · ${C.percent(sum(before, e => e.DistanceKm), sum(now, e => e.DistanceKm))}</span></div>
      <div class="kv"><span>Workouts</span><span class="r"><b>${C.workouts(now).length}</b> · ${C.percent(C.workouts(before).length, C.workouts(now).length)}</span></div>
      <div class="kv"><span>Average heart rate</span><span class="r"><b>${hrs.length ? Math.round(sum(hrs, e => e.AvgHr) / hrs.length) + ' bpm' : '–'}</b></span></div>
      <div style="margin-top:12px" class="lbl">Effort mix</div>
      <div class="mix">${mix.map((v, i) => `<div style="width:${v / mixT * 100}%;background:${mixCol[i]}"></div>`).join('')}</div>
      <div class="legend">${['Easy', 'Moderate', 'Hard', 'Max'].map((n, i) => `<span><i style="background:${mixCol[i]}"></i>${n} <em>${Math.round(mix[i] / mixT * 100)}%</em></span>`).join('')}</div>
      ${zT > 0 ? `<div style="margin-top:14px" class="lbl">Levels</div><div class="mix">${z.map((v, i) => `<div style="width:${v / zT * 100}%;background:${zCol[i]}"></div>`).join('')}</div>
      <div class="legend">${z.map((v, i) => `<span><i style="background:${zCol[i]}"></i>L${i + 1} <em>${C.short(v)}</em></span>`).join('')}</div>` : ''}`;
  }

  // ---------- Globe tab ----------
  function showGlobe() {
    const m = $('#globeMsg');
    globe.show().catch(e => { m.hidden = false; m.textContent = e.message || 'The map could not load.'; });
    globe.refresh();
  }
  function globeCard(wid) {
    const card = $('#globeCard');
    const w = wid && C.workouts(store.state.entries).find(x => C.workoutId(x[0]) === wid);
    if (!w) { card.hidden = true; return; }
    const s = cfg(), e0 = w[0];
    const mins = w.reduce((a, e) => a + (e.DurationMin || 0), 0), km = w.reduce((a, e) => a + (e.DistanceKm || 0), 0);
    const d = C.parseDay(C.dayOf(e0));
    const bits = [`${DOW[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`, C.short(mins)];
    if (km > 0) bits.push(C.fmtDist(s, km));
    let climb = 0; w.forEach(e => { const r = e.RouteFile && globe.routeInfo(e.RouteFile); if (r) climb += r.climb || 0; });
    if (climb > 0) bits.push((s.Miles ? Math.round(climb * 3.28084) + ' ft' : climb + ' m') + ' climb');
    if (km > 0 && mins > 0) { const sec = Math.round(mins * 60 / C.toDisplay(s, km)); bits.push(`${Math.floor(sec / 60)}:${C.pad(sec % 60)} /${C.unit(s)}`); }
    const col = w.length > 1 ? '#f36e37' : C.activityColor(s, e0.Activity);
    card.innerHTML = `<button class="x" id="gcX" aria-label="Close">×</button><div class="t"><i style="background:${col}"></i>${esc(workoutTitle(w))}</div>
      <div class="s">${esc(bits.join(' · '))}</div>${e0.Place ? `<div class="s">${esc(e0.Place)}</div>` : ''}
      <div class="row"><button class="btn primary grow" id="gcOpen">Open workout</button></div>`;
    card.hidden = false;
    $('#gcX').onclick = () => globe.select(null);
    $('#gcOpen').onclick = () => openWorkout(wid);
  }
  function openActivities() {
    const s = cfg();
    const has = new Set();
    for (const e of store.state.entries) if ((e.RouteFile && globe.routeInfo(e.RouteFile)) || (e.Lat != null && !s.RoutesOnly)) has.add(C.workoutId(e));
    const list = C.workouts(store.state.entries).filter(w => has.has(C.workoutId(w[0])));
    openSheet('Activities', list.length ? `<div class="act-list">${list.map(workoutRow).join('')}</div>` : '<div class="empty">No workouts with a GPS route or a location yet.</div>', null, '');
    $$('#sheetBody [data-w]').forEach(b => b.addEventListener('click', ev => { ev.stopPropagation(); closeSheet(); globe.flyTo(b.dataset.w); }));
  }

  // ---------- Settings tab ----------
  // slider stops: the map zoom below which pins are grouped
  const GROUP_STOPS = [0, 1, 3, 5, 7, 10], GROUP_NAMES = ['Never', 'Globe', 'Continent', 'Country', 'State', 'City'];
  const groupIndex = z => { let best = 0; GROUP_STOPS.forEach((v, i) => { if (Math.abs(v - z) < Math.abs(GROUP_STOPS[best] - z)) best = i; }); return best; };
  function renderSettings() {
    const s = cfg(), st = store.state;
    const gi = groupIndex(globe.groupZoom); $('#groupZoom').value = gi; $('#groupName').textContent = GROUP_NAMES[gi];
    $('#acctName').textContent = me.displayName || '';
    $('#acctMail').textContent = me.userPrincipalName || '';
    $('#folderLine').textContent = st.folder ? 'OneDrive › ' + st.folder.split('/').join(' › ') : 'Not found yet';
    $('#lastSyncLine').textContent = st.lastSync ? 'Last synced ' + new Date(st.lastSync).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'Not synced yet';
    $('#unitsLine').innerHTML = `Distance in <b>${s.Miles ? 'miles' : 'kilometres'}</b>, weeks start on <b>${s.WeekStartsSunday ? 'Sunday' : 'Monday'}</b>.<div class="fine muted" style="margin-top:6px">${s.Activities.map(esc).join(', ')}</div>`;
  }

  function render() {
    if (!store) return;
    $('#appTitle').textContent = C.appName(cfg());
    for (const v of ['log', 'data', 'globe', 'settings']) $('#view-' + v).hidden = ui.tab !== v;
    document.body.classList.toggle('globe-on', ui.tab === 'globe');
    $$('.tabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === ui.tab));
    if (ui.tab === 'log') renderLog();
    else if (ui.tab === 'data') renderData();
    else if (ui.tab === 'globe') showGlobe();
    else renderSettings();
  }

  // ---------- sheets ----------
  let sheet = null;
  function openSheet(title, bodyHtml, onSave, saveLabel = 'Save') {
    $('#sheetTitle').textContent = title;
    $('#sheetBody').innerHTML = bodyHtml;
    $('#sheetSave').textContent = saveLabel; $('#sheetSave').style.visibility = saveLabel ? '' : 'hidden';
    $('#sheetWrap').hidden = false;
    $('#sheetBody').scrollTop = 0;
    document.body.style.overflow = 'hidden';
    sheet = { onSave };
  }
  function closeSheet() { $('#sheetWrap').hidden = true; document.body.style.overflow = ''; sheet = null; }

  function chipsHtml(name, options, chosen, colors) {
    return `<div class="chips" data-chips="${name}">` + options.map(o => `<button type="button" class="chip ${chosen.some(c => c.toLowerCase() === o.toLowerCase()) ? 'on' : ''}" data-v="${esc(o)}">${colors ? `<i style="background:${colors(o)}"></i>` : ''}${esc(o)}</button>`).join('') + '</div>';
  }
  const dateInput = (v) => `<div class="f"><label>Date</label><input type="date" id="fDate" value="${esc(v)}" max="2100-12-31" required></div>`;

  // ----- workout -----
  function newLeg(activity) { return { Id: C.uuid(), Activity: activity, DurationMin: 0, Rpe: 5, Notes: '' }; }
  function openWorkout(wid) {
    const s = cfg(), st = store.state;
    const orig = wid ? st.entries.filter(e => C.workoutId(e) === wid).sort((a, b) => (a.Leg || 0) - (b.Leg || 0)) : [];
    const lastAct = (() => { try { return localStorage.getItem('tl.lastAct'); } catch (_) { return null; } })();
    const legs = orig.length ? orig.map(e => JSON.parse(JSON.stringify(e))) : [newLeg(lastAct && s.Activities.includes(lastAct) ? lastAct : s.Activities[0])];
    const day = orig.length ? C.dayOf(orig[0]) : C.dayKey(C.today());
    const time = orig.length ? (orig[0].Date || '').slice(10) : '';
    let tags = (orig[0] && orig[0].Tags || []).slice();
    let place = orig[0] && (orig[0].Place || (orig[0].Lat != null ? `${orig[0].Lat.toFixed(3)}, ${orig[0].Lon.toFixed(3)}` : null));

    const allTags = s.Tags.concat(tags.filter(t => !s.Tags.some(x => x.toLowerCase() === t.toLowerCase())));
    function legHtml(e, i) {
      const simple = C.isSimple(s, e.Activity);
      const secs = Math.round((e.DurationMin || 0) * 60);
      const h = Math.floor(secs / 3600), m = Math.floor(secs % 3600 / 60), sc = secs % 60;
      const acts = s.Activities.concat(s.Activities.some(a => a.toLowerCase() === (e.Activity || '').toLowerCase()) ? [] : [e.Activity]);
      const v = x => x == null || x === 0 ? '' : x;
      const dist = e.DistanceKm ? fmtNum(C.toDisplay(s, e.DistanceKm), 2) : '';
      const zones = [0, 1, 2, 3, 4].map(z => {
        const val = e.Zones && e.Zones[z] || 0;
        if (s.LevelSeconds) { const zs = Math.round(val * 60); return `<div class="z"><span>L${z + 1}</span><div class="ms"><input inputmode="numeric" placeholder="m" data-z="${z}" data-p="m" value="${zs ? Math.floor(zs / 60) : ''}"><input inputmode="numeric" placeholder="s" data-z="${z}" data-p="s" value="${zs % 60 || ''}"></div></div>`; }
        return `<div class="z"><span>L${z + 1}</span><input inputmode="decimal" data-z="${z}" value="${val ? fmtNum(val, 2) : ''}"></div>`;
      }).join('');
      const fields = C.fieldsFor(s, e.Activity).map(f => {
        const id = String(f.Id), a = (e.Answers || {})[id] || (e.Answers || {})[id.toLowerCase()] || '';
        let input;
        if (f.Kind === 1) input = `<input inputmode="decimal" data-q="${esc(id)}" value="${esc(a)}">`;
        else if (f.Kind === 2) input = `<div class="chips yesno" data-yn="${esc(id)}">${['Yes', 'No'].map(o => `<button type="button" class="chip ${a === o ? 'on' : ''}" data-v="${o}">${o}</button>`).join('')}</div>`;
        else if (f.Kind === 3) input = `<select data-q="${esc(id)}"><option value=""></option>${(f.Options || []).concat((f.Options || []).includes(a) || !a ? [] : [a]).map(o => `<option ${o === a ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
        else input = `<input data-q="${esc(id)}" value="${esc(a)}">`;
        return `<div class="f"><label>${esc(f.Question)}</label>${input}</div>`;
      }).join('');
      return `<div class="leg" data-leg="${i}">
        ${legs.length > 1 ? `<div class="leg-h"><b>Leg ${i + 1} of ${legs.length}</b><button type="button" data-rmleg="${i}">Remove leg</button></div>` : ''}
        <div class="f"><label>Workout type</label>${chipsHtml('act' + i, acts, [e.Activity], a => C.activityColor(s, a))}</div>
        <div class="f"><label>Time (hours, minutes, seconds)</label><div class="hms">
          <div class="unit-in"><input inputmode="numeric" data-k="h" value="${h || ''}" placeholder="0"><span>h</span></div>
          <div class="unit-in"><input inputmode="numeric" data-k="m" value="${m || ''}" placeholder="0"><span>m</span></div>
          <div class="unit-in"><input inputmode="numeric" data-k="s" value="${sc || ''}" placeholder="0"><span>s</span></div></div></div>
        ${simple ? `<div class="hint">${esc(e.Activity)} uses the short form: time, effort and notes.</div>` : `
        <div class="f"><label>Distance</label><div class="unit-in"><input inputmode="decimal" data-k="dist" value="${dist}"><span>${C.unit(s)}</span></div></div>
        <div class="f split"><div><label class="lbl">Avg heart rate</label><div class="unit-in"><input inputmode="numeric" data-k="avg" value="${v(e.AvgHr)}"><span>bpm</span></div></div>
          <div><label class="lbl">Max heart rate</label><div class="unit-in"><input inputmode="numeric" data-k="max" value="${v(e.MaxHr)}"><span>bpm</span></div></div></div>`}
        <div class="f"><label>Effort</label><div class="rpe">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<button type="button" data-rpe="${n}" class="${n === e.Rpe ? 'on' : ''}">${n}</button>`).join('')}</div><div class="rpe-name">${C.RPE_NAMES[e.Rpe] || ''}</div></div>
        ${simple ? '' : `<div class="f"><label>Levels ${s.LevelSeconds ? '(min, s)' : '(min)'}</label><div class="zones">${zones}</div></div>
        <div class="f"><label>Calories</label><div class="unit-in"><input inputmode="numeric" data-k="cal" value="${v(e.Calories)}"><span>kcal</span></div></div>`}
        ${fields}
        <div class="f"><label>Notes${legs.length > 1 ? ' for this leg' : ''}</label><textarea data-k="notes" rows="3">${esc(e.Notes || '')}</textarea></div>
        ${e.RouteFile ? `<div class="hint">GPS route attached on the PC: ${esc(e.RouteFile)}</div>` : ''}
      </div>`;
    }
    function paint() {
      const body = `${dateInput(day)}<div id="legs">${legs.map(legHtml).join('')}</div>
        <button type="button" class="btn wide" id="addLeg" style="margin-top:12px;max-width:none">+ Add another leg (brick)</button>
        <div class="f"><label>Tags</label>${chipsHtml('tags', allTags, tags)}</div>
        ${place ? `<div class="f"><label>Location</label><div class="place"><span>${esc(place)}</span><button type="button" id="clrPlace">Remove</button></div></div>` : ''}
        ${orig.length ? '<button type="button" class="btn danger wide" id="delW" style="margin-top:24px;max-width:none">Delete workout</button>' : ''}`;
      const keep = $('#sheetBody').scrollTop;
      if (!sheet) openSheet(orig.length ? 'Edit session' : 'Log a session', body, save);
      else $('#sheetBody').innerHTML = body;
      $('#sheetBody').scrollTop = keep;
      wire();
    }
    let curDay = day;
    function collect() {
      curDay = $('#fDate').value || curDay;
      $$('#legs .leg').forEach(el => {
        const e = legs[+el.dataset.leg], g = k => { const i = el.querySelector(`[data-k="${k}"]`); return i ? i.value : null; };
        const toInt = x => { const n = num(x); return isNaN(n) || n <= 0 ? null : Math.round(n); };
        const hh = num(g('h')) || 0, mm = num(g('m')) || 0, ss = num(g('s')) || 0;
        e.DurationMin = Math.max(0, hh * 60 + mm + ss / 60);
        e.Notes = (g('notes') || '').trim();
        if (el.querySelector('[data-k="dist"]')) {
          const d = num(g('dist')); e.DistanceKm = isNaN(d) || d <= 0 ? null : C.fromDisplay(cfg(), d);
          e.AvgHr = toInt(g('avg')); e.MaxHr = toInt(g('max')); e.Calories = toInt(g('cal'));
          const zs = [0, 0, 0, 0, 0];
          el.querySelectorAll('[data-z]').forEach(i => { const n = num(i.value); if (!isNaN(n) && n > 0) zs[+i.dataset.z] += i.dataset.p === 's' ? n / 60 : n; });
          e.Zones = zs.some(x => x > 0) ? zs : null;
        }
        el.querySelectorAll('[data-q]').forEach(i => setAnswer(e, i.dataset.q, i.value.trim()));
        el.querySelectorAll('[data-yn]').forEach(c => { const on = c.querySelector('.chip.on'); setAnswer(e, c.dataset.yn, on ? on.dataset.v : ''); });
      });
    }
    function setAnswer(e, id, v) {
      e.Answers = e.Answers || {};
      for (const k of Object.keys(e.Answers)) if (k.toLowerCase() === id.toLowerCase() && k !== id) delete e.Answers[k];
      if (v) e.Answers[id] = v; else delete e.Answers[id];
      if (!Object.keys(e.Answers).length) e.Answers = null;
    }
    function wire() {
      const body = $('#sheetBody');
      $$('[data-chips^="act"]', body).forEach(c => c.onclick = ev => {
        const b = ev.target.closest('.chip'); if (!b) return;
        collect(); legs[+c.dataset.chips.slice(3)].Activity = b.dataset.v; paint();
      });
      $$('[data-rpe]', body).forEach(b => b.onclick = () => {
        const el = b.closest('.leg'); legs[+el.dataset.leg].Rpe = +b.dataset.rpe;
        el.querySelectorAll('[data-rpe]').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.style.background = on ? rpeColor(+x.dataset.rpe) : ''; });
        el.querySelector('.rpe-name').textContent = C.RPE_NAMES[+b.dataset.rpe];
      });
      $$('.rpe button.on', body).forEach(b => b.style.background = rpeColor(+b.dataset.rpe));
      $('[data-chips="tags"]', body).onclick = ev => {
        const b = ev.target.closest('.chip'); if (!b) return;
        const v = b.dataset.v, has = tags.some(t => t.toLowerCase() === v.toLowerCase());
        tags = has ? tags.filter(t => t.toLowerCase() !== v.toLowerCase()) : tags.concat(v);
        b.classList.toggle('on', !has);
      };
      $$('[data-yn]', body).forEach(c => c.onclick = ev => {
        const b = ev.target.closest('.chip'); if (!b) return;
        const was = b.classList.contains('on'); c.querySelectorAll('.chip').forEach(x => x.classList.remove('on')); if (!was) b.classList.add('on');
      });
      $('#addLeg').onclick = () => { collect(); legs.push(newLeg(legs[legs.length - 1].Activity)); paint(); setTimeout(() => { const l = $$('#legs .leg'); l[l.length - 1].scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 30); };
      $$('[data-rmleg]', body).forEach(b => b.onclick = () => { collect(); legs.splice(+b.dataset.rmleg, 1); paint(); });
      const cp = $('#clrPlace'); if (cp) cp.onclick = () => { collect(); place = null; paint(); };
      const del = $('#delW'); if (del) del.onclick = () => {
        if (!confirm('Delete this workout?')) return;
        store.deleteWorkout(orig.map(e => e.Id)); closeSheet(); toast('Workout deleted.'); render(); if (globe) globe.refresh(); doSync(true);
      };
      $('#fDate').onchange = () => { curDay = $('#fDate').value || curDay; };
    }
    function save() {
      collect();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(curDay)) return alertMsg('Please choose a date.');
      for (let i = 0; i < legs.length; i++) {
        const e = legs[i], which = legs.length > 1 ? ` (leg ${i + 1})` : '';
        if (!e.Activity) return alertMsg('Please choose a workout type' + which + '.');
        if (!(e.DurationMin > 0)) return alertMsg('Please enter how long it lasted' + which + '.');
        if (e.AvgHr && e.MaxHr && e.AvgHr > e.MaxHr) return alertMsg('Average heart rate is higher than max heart rate' + which + '.');
      }
      const brick = legs.length > 1 ? (orig[0] && orig[0].BrickId) || C.uuid() : null;
      const brickTag = s.Tags.find(t => t.toLowerCase() === 'brick');
      if (legs.length > 1 && brickTag && !tags.some(t => t.toLowerCase() === 'brick')) tags.push(brickTag);
      const ordered = tags.slice().sort((a, b) => { const i = s.Tags.findIndex(x => x.toLowerCase() === a.toLowerCase()), j = s.Tags.findIndex(x => x.toLowerCase() === b.toLowerCase()); return (i < 0 ? 1e9 : i) - (j < 0 ? 1e9 : j); });
      const keepTime = orig.length && C.dayOf(orig[0]) === curDay && time ? time : 'T00:00:00';
      legs.forEach((e, i) => {
        if (C.isSimple(s, e.Activity)) { e.DistanceKm = null; e.AvgHr = null; e.MaxHr = null; e.Calories = null; e.Zones = null; e.RouteFile = null; }
        e.Rpe = Math.round(e.Rpe || 5);
        e.Tags = ordered.length ? ordered.slice() : null;
        e.Date = curDay + keepTime;
        e.BrickId = brick; e.Leg = brick ? i + 1 : 0;
        if (!place) { e.Lat = null; e.Lon = null; e.Place = null; }
        else if (orig[0]) { e.Lat = orig[0].Lat; e.Lon = orig[0].Lon; e.Place = orig[0].Place; }
      });
      try { localStorage.setItem('tl.lastAct', legs[legs.length - 1].Activity); } catch (_) { }
      store.putWorkout(orig.map(e => e.Id), legs);
      closeSheet();
      toast(orig.length ? 'Workout updated.' : 'Workout saved.');
      render(); if (globe) globe.refresh(); doSync(true);
    }
    paint();
  }
  function rpeColor(n) { return n <= 3 ? '#4a8f9b' : n <= 6 ? '#7c6ce0' : n <= 8 ? '#c4467a' : '#d4572a'; }
  function alertMsg(m) { alert(m); }

  // ----- rest / off day -----
  function openDay(id) {
    const st = store.state;
    const orig = id ? st.days.find(d => C.keyOf(d) === id) : null;
    let kind = orig ? (orig.Kind === 'Off' ? 'Off' : 'Rest') : 'Rest';
    let sick = !!(orig && (orig.Tags || []).some(t => t.toLowerCase() === 'sick'));
    const body = `${dateInput(orig ? C.dayOf(orig) : C.dayKey(C.today()))}
      <div class="f"><label>Kind</label><div class="seg" id="kindSeg"><button type="button" data-v="Rest">Rest day</button><button type="button" data-v="Off">Off day</button></div></div>
      <div class="f"><label>Tags</label><div class="chips"><button type="button" class="chip" id="sickChip">Sick</button></div></div>
      <div class="f"><label>Notes</label><textarea id="dNotes" rows="3">${esc(orig ? orig.Notes : '')}</textarea></div>
      <p class="hint">Rest and off days never count toward training time, load or the charts.</p>
      ${orig ? '<button type="button" class="btn danger wide" id="delD" style="margin-top:24px;max-width:none">Delete</button>' : ''}`;
    openSheet(orig ? 'Edit ' + (kind === 'Off' ? 'off day' : 'rest day') : 'Log a rest day', body, save);
    const paintK = () => { $$('#kindSeg button').forEach(b => b.classList.toggle('on', b.dataset.v === kind)); $('#sickChip').classList.toggle('on', sick); };
    $$('#kindSeg button').forEach(b => b.onclick = () => { kind = b.dataset.v; paintK(); });
    $('#sickChip').onclick = () => { sick = !sick; paintK(); };
    paintK();
    if (orig) $('#delD').onclick = () => {
      if (!confirm('Delete this ' + (kind === 'Off' ? 'off day' : 'rest day') + '?')) return;
      store.deleteDay(orig.Id); closeSheet(); toast('Deleted.'); render(); if (globe) globe.refresh(); doSync(true);
    };
    function save() {
      const day = $('#fDate').value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return alertMsg('Please choose a date.');
      const other = st.days.find(d => C.dayOf(d) === day && (!orig || C.keyOf(d) !== C.keyOf(orig)));
      const d = orig ? JSON.parse(JSON.stringify(orig)) : (other ? JSON.parse(JSON.stringify(other)) : { Id: C.uuid() });
      let tags = (d.Tags || []).filter(t => t.toLowerCase() !== 'sick'); if (sick) tags.push('Sick');
      Object.assign(d, { Date: day + 'T00:00:00', Kind: kind, Tags: tags.length ? tags : null, Notes: $('#dNotes').value.trim() });
      store.putDay(d);
      closeSheet(); toast((kind === 'Off' ? 'Off day' : 'Rest day') + ' saved.'); render(); if (globe) globe.refresh(); doSync(true);
    }
  }

  // ---------- events ----------
  document.addEventListener('click', ev => {
    const a = ev.target.closest('[data-act]');
    if (a) { if (a.dataset.act === 'new-workout') openWorkout(null); else if (a.dataset.act === 'new-day') openDay(null); return; }
    const tab = ev.target.closest('[data-tab]');
    if (tab) { ui.tab = tab.dataset.tab; ui.sel = null; render(); scrollTo(0, 0); return; }
    const mh = ev.target.closest('.month-h');
    if (mh) { const k = mh.parentElement.dataset.m; ui.open.has(k) ? ui.open.delete(k) : ui.open.add(k); renderLog(); return; }
    const w = ev.target.closest('[data-w]'); if (w) { openWorkout(w.dataset.w); return; }
    const d = ev.target.closest('[data-day]'); if (d) { openDay(d.dataset.day); return; }
    const p = ev.target.closest('#periodSeg button'); if (p) { ui.period = p.dataset.v; ui.sel = null; renderChart(); return; }
    const m = ev.target.closest('#metricSeg button'); if (m) { ui.metric = m.dataset.v; renderChart(); return; }
  });
  $('#sheetCancel').onclick = closeSheet;
  $('#sheetSave').onclick = () => sheet && sheet.onSave && sheet.onSave();
  $('#btnActs').onclick = openActivities;
  $('#groupZoom').oninput = e => { const i = +e.target.value; $('#groupName').textContent = GROUP_NAMES[i]; globe.setGroupZoom(GROUP_STOPS[i]); };
  $('#btnWhole').onclick = () => globe.whole();
  $('#syncPill').onclick = () => { lastAuto = 0; doSync(true); };
  $('#btnSyncNow').onclick = () => doSync(true);
  $('#btnSignIn').onclick = () => auth.signIn();
  $('#btnSignOut').onclick = () => {
    if (!confirm('Sign out? The copy of your log on this phone is removed. Your log in OneDrive is not touched.')) return;
    if (store && store.pending && !confirm('Some changes have not reached OneDrive yet and will be lost. Sign out anyway?')) return;
    if (store) store.forget(); if (globe) globe.forget();
    if (auth) auth.signOut(); else location.reload();
  };
  $('#btnRetryFolder').onclick = () => { show('app'); doSync(true); };
  $('#btnNewFolder').onclick = () => { store.useFolder(S.FOLDERS[0]); show('app'); render(); if (globe) globe.refresh(); doSync(true); toast('New log in OneDrive › Documents › Training Log.'); };
  $('#btnOtherAccount').onclick = () => { if (store) store.forget(); auth ? auth.signOut() : location.reload(); };

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
  boot();
})();
