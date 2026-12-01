// Training Log for phones: data rules shared with the Windows app (file format, merge, stats).
(function (root) {
  'use strict';

  // ---------- dates (local calendar days as "YYYY-MM-DD") ----------
  const pad = n => String(n).padStart(2, '0');
  const dayKey = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parseDay = s => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const today = () => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); };
  const dayOf = x => (x.Date || '').slice(0, 10);

  function uuid() {
    if (root.crypto && root.crypto.randomUUID) return root.crypto.randomUUID();
    const b = new Uint8Array(16); root.crypto.getRandomValues(b);
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }

  // ---------- file format ----------
  // The Windows app writes with .NET's DataContractJsonSerializer: members in ordinal (alphabetical) order,
  // dates as yyyy-MM-ddTHH:mm:ss, GUIDs as strings, 2-space indent. Unknown members are kept as they are.
  function sortKeys(o) {
    if (Array.isArray(o)) return o.map(sortKeys);
    if (o && typeof o === 'object') {
      const r = {};
      for (const k of Object.keys(o).sort()) if (o[k] !== undefined) r[k] = sortKeys(o[k]);
      return r;
    }
    return o;
  }
  /** One item as a comparable string (nulls dropped so "missing" and "null" count as the same). */
  function canon(o) {
    const strip = v => Array.isArray(v) ? v.map(strip) : v && typeof v === 'object'
      ? Object.fromEntries(Object.keys(v).sort().filter(k => v[k] !== null && v[k] !== undefined).map(k => [k, strip(v[k])])) : v;
    return JSON.stringify(strip(o));
  }
  const keyOf = x => String(x.Id || '').toLowerCase();
  function snapshot(list) { const m = {}; for (const x of list) m[keyOf(x)] = canon(x); return m; }

  function serialize(list) {
    const sorted = list.map((x, i) => [x, i]).sort((a, b) => (a[0].Date || '').localeCompare(b[0].Date || '') || a[1] - b[1]).map(p => p[0]);
    return JSON.stringify(sortKeys(sorted), null, 2);
  }
  function parse(text) {
    if (!text || !text.trim()) return [];
    const v = JSON.parse(text.replace(/^﻿/, ''));
    if (!Array.isArray(v)) throw new Error('not a list');
    return v.filter(x => x && typeof x === 'object');
  }

  /**
   * Same rule as the Windows app (DataStore.Merge): items changed or added here win, items changed or added
   * elsewhere are kept, and an item deleted on one side stays deleted unless the other side changed it.
   */
  function merge(mine, disk, baseline) {
    const mineIds = new Set(mine.map(keyOf)), diskBy = new Map(disk.map(d => [keyOf(d), d]));
    const out = [];
    for (const x of mine) {
      const k = keyOf(x), b = baseline[k];
      if (b === undefined || b !== canon(x)) out.push(x);
      else if (diskBy.has(k)) out.push(diskBy.get(k));
    }
    for (const d of disk) {
      const k = keyOf(d);
      if (mineIds.has(k)) continue;
      const b = baseline[k];
      if (b === undefined || b !== canon(d)) out.push(d);
    }
    return out;
  }
  function differs(list, baseline) {
    if (list.length !== Object.keys(baseline).length) return true;
    return list.some(x => baseline[keyOf(x)] !== canon(x));
  }

  // ---------- settings (read from settings.json, same defaults as the Windows app) ----------
  const DEFAULT_ACTIVITIES = ['Run', 'Ride', 'Swim', 'Walk', 'Hike', 'Strength', 'Yoga', 'Rowing', 'HIIT', 'Other'];
  const DEFAULT_TAGS = ['Brick', 'Interval', 'Tempo', 'Long', 'Recovery', 'Race'];
  function normalizeSettings(s) {
    s = Object.assign({}, s || {});
    if (!Array.isArray(s.Activities) || !s.Activities.length) s.Activities = DEFAULT_ACTIVITIES.slice();
    if (!Array.isArray(s.Tags)) s.Tags = DEFAULT_TAGS.slice();
    if (!Array.isArray(s.SimpleActivities)) s.SimpleActivities = ['Strength', 'Yoga'];
    if (!Array.isArray(s.Fields)) s.Fields = [];
    if ((s.FormatVersion || 0) < 2 && !s.Activities.some(a => a.toLowerCase() === 'strength')) s.Activities = s.Activities.concat('Strength');
    return s;
  }
  const appName = s => (s.AppName || '').trim() || 'Training Log';
  const isSimple = (s, a) => (s.SimpleActivities || []).some(x => x.trim().toLowerCase() === (a || '').trim().toLowerCase());
  const fieldsFor = (s, a) => (s.Fields || []).filter(f => !f.Activity || f.Activity.toLowerCase() === (a || '').toLowerCase());

  const PALETTE = ['#988aef', '#f06090', '#6ebecd', '#a9d37e', '#c869d1', '#f26566', '#c4bdf4', '#e6c86e', '#7896f0', '#a0a0a0'];
  function activityColor(s, name) {
    const list = s.Activities || [];
    let i = list.findIndex(a => a.toLowerCase() === (name || '').toLowerCase());
    if (i < 0) {
      // C#: h = h * 31 + c (32-bit int overflow), then Math.Abs(h % 10)
      let h = 0; for (const c of (name || '').toLowerCase()) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
      i = list.length + Math.abs(h % PALETTE.length);
    }
    return PALETTE[i % PALETTE.length];
  }

  // ---------- formatting ----------
  const RPE_NAMES = ['', 'Very easy', 'Easy', 'Moderate', 'Somewhat hard', 'Hard', 'Hard', 'Very hard', 'Very hard', 'Extremely hard', 'Maximal'];
  function short(min) {
    const secs = Math.round(min * 60);
    if (secs % 60) { const m = Math.floor(secs / 60), s = secs % 60; return m >= 60 ? `${Math.floor(m / 60)}h${pad(m % 60)}m${pad(s)}s` : m > 0 ? `${m}m${pad(s)}s` : `${s}s`; }
    const t = secs / 60;
    return t >= 60 ? `${Math.floor(t / 60)}h${t % 60 ? pad(t % 60) + 'm' : ''}` : `${t}m`;
  }
  const KM_PER_MILE = 1.609344;
  const unit = s => s.Miles ? 'mi' : 'km';
  const toDisplay = (s, km) => s.Miles ? km / KM_PER_MILE : km;
  const fromDisplay = (s, v) => s.Miles ? v * KM_PER_MILE : v;
  const fmtDist = (s, km) => { const v = toDisplay(s, km); return (v >= 100 ? v.toFixed(0) : v.toFixed(1)).replace(/\.0$/, '') + ' ' + unit(s); };

  // ---------- stats (as in the Windows app's Dashboard) ----------
  const workoutId = e => (e.BrickId || e.Id || '').toLowerCase();
  const load = e => (e.DurationMin || 0) * (e.Rpe || 0);
  function weekStart(s, d) {
    const dow = d.getDay(); // 0 = Sunday
    const back = s.WeekStartsSunday ? dow : (dow + 6) % 7;
    return addDays(d, -back);
  }
  function workouts(entries) {
    const g = new Map();
    for (const e of entries) { const k = workoutId(e); if (!g.has(k)) g.set(k, []); g.get(k).push(e); }
    return [...g.values()].map(l => l.sort((a, b) => (a.Leg || 0) - (b.Leg || 0)))
      .sort((a, b) => (b[0].Date || '').localeCompare(a[0].Date || '') || keyOf(b[0]).localeCompare(keyOf(a[0])));
  }
  function trainingLoad(entries, t) {
    if (!entries.length) return { fitness: 0, fatigue: 0 };
    const daily = new Map();
    for (const e of entries) { const k = dayOf(e); daily.set(k, (daily.get(k) || 0) + load(e) / 10); }
    let first = [...daily.keys()].sort()[0];
    let d = parseDay(first); if (d > t) return { fitness: 0, fatigue: 0 };
    let ctl = 0, atl = 0;
    for (; d <= t; d = addDays(d, 1)) { const l = daily.get(dayKey(d)) || 0; ctl += (l - ctl) / 42; atl += (l - atl) / 7; }
    return { fitness: ctl, fatigue: atl };
  }
  function loadStatus(f, a) {
    if (f < 1 && a < 1) return 'Getting started';
    const r = a / Math.max(f, 0.01);
    return r < 0.8 ? 'Fresh' : r <= 1.1 ? 'Balanced' : r <= 1.4 ? 'Building' : 'Overreaching';
  }
  function weekStreak(s, entries, t) {
    const weeks = new Set(entries.filter(e => dayOf(e) <= dayKey(t)).map(e => dayKey(weekStart(s, parseDay(e.Date)))));
    let w = weekStart(s, t); if (!weeks.has(dayKey(w))) w = addDays(w, -7);
    let n = 0; while (weeks.has(dayKey(w))) { n++; w = addDays(w, -7); }
    return n;
  }
  const between = (entries, from, to) => { const a = dayKey(from), b = dayKey(to); return entries.filter(e => { const k = dayOf(e); return k >= a && k < b; }); };
  function effortMix(entries) {
    const m = [0, 0, 0, 0];
    for (const e of entries) { const r = e.Rpe || 0; m[r <= 3 ? 0 : r <= 6 ? 1 : r <= 8 ? 2 : 3] += e.DurationMin || 0; }
    return m;
  }
  function percent(before, now) {
    if (before <= 0) return now > 0 ? 'New' : '–';
    const p = (now - before) / before * 100; return (p >= 0 ? '+' : '') + p.toFixed(0) + '%';
  }

  /** Periods for the bar charts, oldest first: [{start, end, label}]. */
  function ranges(s, period, t) {
    const out = [];
    const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (period === 'day') for (let i = 13; i >= 0; i--) { const d = addDays(t, -i); out.push({ start: d, end: addDays(d, 1), label: 'SMTWTFS'[d.getDay()], sub: d.getDate() }); }
    else if (period === 'week') { const w = weekStart(s, t); for (let i = 11; i >= 0; i--) { const d = addDays(w, -7 * i); out.push({ start: d, end: addDays(d, 7), label: String(d.getDate()), sub: M[d.getMonth()] }); } }
    else if (period === 'month') for (let i = 11; i >= 0; i--) { const d = new Date(t.getFullYear(), t.getMonth() - i, 1); out.push({ start: d, end: new Date(d.getFullYear(), d.getMonth() + 1, 1), label: M[d.getMonth()][0], sub: M[d.getMonth()] }); }
    else { // year to date, month by month (cumulative is drawn by the UI)
      for (let m = 0; m <= t.getMonth(); m++) { const d = new Date(t.getFullYear(), m, 1); out.push({ start: d, end: new Date(t.getFullYear(), m + 1, 1), label: M[m][0], sub: M[m] }); }
    }
    return out;
  }
  function metricValue(e, metric) {
    return metric === 'time' ? (e.DurationMin || 0) : metric === 'distance' ? (e.DistanceKm || 0) : metric === 'load' ? load(e) / 10 : 1;
  }
  /** Value per workout type in a list (sessions count a brick once, as "Brick"). */
  function split(entries, metric) {
    const m = new Map();
    if (metric === 'sessions') {
      for (const w of workouts(entries)) { const k = w.length > 1 ? 'Brick' : w[0].Activity; m.set(k, (m.get(k) || 0) + 1); }
    } else for (const e of entries) m.set(e.Activity, (m.get(e.Activity) || 0) + metricValue(e, metric));
    return m;
  }

  root.TL = root.TL || {};
  root.TL.core = {
    pad, dayKey, parseDay, addDays, today, dayOf, uuid, sortKeys, canon, snapshot, serialize, parse, merge, differs, keyOf,
    normalizeSettings, appName, isSimple, fieldsFor, activityColor, PALETTE, RPE_NAMES, short, unit, toDisplay, fromDisplay, fmtDist,
    workoutId, load, weekStart, workouts, trainingLoad, loadStatus, weekStreak, between, effortMix, percent, ranges, split, metricValue
  };
})(typeof window !== 'undefined' ? window : globalThis);
