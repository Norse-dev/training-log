// Sign-in (Microsoft account) and reading/writing the Training Log files in the user's own OneDrive.
(function (root) {
  'use strict';
  const C = root.TL.core;
  const CLIENT_ID = '97b74b65-3f29-4fc1-833f-348428dc7ca9';
  const REDIRECT = 'https://norse-dev.github.io/training-log/';
  const SCOPES = ['Files.ReadWrite', 'User.Read'];
  const GRAPH = 'https://graph.microsoft.com/v1.0';
  // Where the Windows app looks in OneDrive, in its order (DataStore.CandidateFolders).
  const FOLDERS = ['Documents/Training Log', 'Training Log'];
  const FILES = { entries: 'training-log.json', days: 'days-off.json', settings: 'settings.json' };

  class HttpError extends Error { constructor(status, msg) { super(msg || ('HTTP ' + status)); this.status = status; } }

  // ---------- Microsoft sign-in (MSAL, redirect flow: works in Safari and Home Screen apps) ----------
  function Auth() {
    const redirectUri = location.hostname === 'norse-dev.github.io' ? REDIRECT : location.origin + location.pathname;
    const pca = new root.msal.PublicClientApplication({
      auth: { clientId: CLIENT_ID, authority: 'https://login.microsoftonline.com/common', redirectUri, navigateToLoginRequestUrl: false },
      cache: { cacheLocation: 'localStorage', storeAuthStateInCookie: true }
    });
    let account = null;
    return {
      async init() {
        await pca.initialize();
        const r = await pca.handleRedirectPromise();
        account = (r && r.account) || pca.getAllAccounts()[0] || null;
        if (account) pca.setActiveAccount(account);
        return account;
      },
      get account() { return account; },
      signIn() { return pca.loginRedirect({ scopes: SCOPES, prompt: 'select_account' }); },
      signOut() { return pca.logoutRedirect({ account, postLogoutRedirectUri: redirectUri }); },
      /** A Graph token without leaving the page; null when the user has to sign in again. */
      async token() {
        if (!account) return null;
        try { return (await pca.acquireTokenSilent({ scopes: SCOPES, account })).accessToken; }
        catch (e) {
          if (e instanceof root.msal.InteractionRequiredAuthError || /interaction_required|login_required|consent_required|no_tokens/i.test(e.errorCode || e.message)) return null;
          throw e;
        }
      },
      renew() { return pca.acquireTokenRedirect({ scopes: SCOPES, account, loginHint: account && account.username }); }
    };
  }

  // ---------- OneDrive through Microsoft Graph ----------
  function GraphDrive(auth) {
    const enc = p => p.split('/').map(encodeURIComponent).join('/');
    async function call(method, url, opts = {}) {
      const tok = await auth.token();
      if (!tok) throw new HttpError(401, 'signin');
      const r = await fetch(url.startsWith('http') ? url : GRAPH + url, {
        method, body: opts.body, cache: 'no-store',
        headers: Object.assign({ Authorization: 'Bearer ' + tok }, opts.headers || {})
      });
      if (!r.ok) { let m = ''; try { m = (await r.json()).error.message; } catch (_) { } throw new HttpError(r.status, m); }
      return r;
    }
    return {
      async me() { return (await call('GET', '/me?$select=displayName,userPrincipalName')).json(); },
      /** The first folder that already has the log (or rest days), as the Windows app picks it. */
      async findFolder() {
        for (const f of FOLDERS) {
          try {
            const r = await call('GET', `/me/drive/root:/${enc(f)}:/children?$select=name&$top=200`);
            const names = (await r.json()).value.map(x => x.name.toLowerCase());
            if (names.includes(FILES.entries) || names.includes(FILES.days)) return f;
          } catch (e) { if (e.status !== 404) throw e; }
        }
        return null;
      },
      /** {eTag, url} or null when the file doesn't exist. */
      async stat(folder, name) {
        try {
          const j = await (await call('GET', `/me/drive/root:/${enc(folder + '/' + name)}?$select=eTag,size,lastModifiedDateTime,@microsoft.graph.downloadUrl`)).json();
          return { eTag: j.eTag, url: j['@microsoft.graph.downloadUrl'] };
        } catch (e) { if (e.status === 404) return null; throw e; }
      },
      async read(folder, name, st) {
        if (st && st.url) { try { const r = await fetch(st.url, { cache: 'no-store' }); if (r.ok) return await r.text(); } catch (_) { } }
        return (await call('GET', `/me/drive/root:/${enc(folder + '/' + name)}:/content`)).text();
      },
      /** GPX files in the Routes folder: [{name, eTag, url}]. */
      async listRoutes(folder) {
        const out = [];
        let url = `/me/drive/root:/${enc(folder + '/Routes')}:/children?$select=name,eTag,size,@microsoft.graph.downloadUrl&$top=500`;
        try {
          while (url) {
            const j = await (await call('GET', url)).json();
            for (const x of j.value) if (/\.gpx$/i.test(x.name)) out.push({ name: x.name, eTag: x.eTag, url: x['@microsoft.graph.downloadUrl'] });
            url = j['@odata.nextLink'] || null;
          }
        } catch (e) { if (e.status !== 404) throw e; }
        return out;
      },
      /** Writes only if the file is still the version we read (eTag); otherwise throws status 412. */
      async write(folder, name, text, eTag) {
        const q = eTag ? '' : '?@microsoft.graph.conflictBehavior=fail';
        const h = { 'Content-Type': 'application/json' };
        if (eTag) h['If-Match'] = eTag;
        try {
          const j = await (await call('PUT', `/me/drive/root:/${enc(folder + '/' + name)}:/content${q}`, { body: text, headers: h })).json();
          return { eTag: j.eTag };
        } catch (e) { if (e.status === 409) e.status = 412; throw e; }
      }
    };
  }

  // ---------- an in-memory OneDrive for the demo (?demo) ----------
  function DemoDrive() {
    const files = {}; let n = 1;
    const t = C.today(), id = () => C.uuid();
    const E = (d, a, min, km, rpe, extra) => Object.assign({ Id: id(), Date: C.dayKey(C.addDays(t, -d)) + 'T00:00:00', Activity: a, DurationMin: min, DistanceKm: km, Rpe: rpe, Notes: '' }, extra || {});
    const list = [];
    const acts = [['Run', 45, 9, 5], ['Ride', 90, 40, 6], ['Swim', 40, 2, 5], ['Strength', 35, null, 6], ['Run', 70, 14, 4], ['Classic Ski', 100, 22, 5]];
    for (let d = 1; d < 300; d++) if ((d * 7) % 10 < 6) { const a = acts[d % acts.length]; list.push(E(d, a[0], a[1] + (d % 5) * 5, a[2], a[3] + (d % 3) - 1, d % 9 === 0 ? { Tags: ['Interval'], AvgHr: 152, MaxHr: 178, Zones: [10, 15, 10, 8, 2] } : null)); }
    list.push(E(3, 'Run', 48, 10.2, 5, { RouteFile: 'sample-route.gpx' }));
    list.push(E(5, 'Ride', 120, 52, 6, { Place: 'London, GB', Lat: 51.5074, Lon: -0.1278 }), E(9, 'Swim', 45, 2.2, 5, { Place: 'Bergen, NO', Lat: 60.3913, Lon: 5.3221 }),
      E(12, 'Run', 50, 10, 5, { Place: 'Oslo, NO', Lat: 59.9139, Lon: 10.7522 }), E(19, 'Hike', 200, 14, 4, { Place: 'Trondheim, NO', Lat: 63.4305, Lon: 10.3951 }));
    const b = id(); list.push(E(0, 'Ride', 60, 30, 6, { BrickId: b, Leg: 1, Tags: ['Brick'] }), E(0, 'Run', 20.5, 4.2, 7, { BrickId: b, Leg: 2, Tags: ['Brick'] }));
    files['Documents/Training Log/training-log.json'] = C.serialize(list);
    files['Documents/Training Log/days-off.json'] = C.serialize([{ Id: id(), Date: C.dayKey(C.addDays(t, -2)) + 'T00:00:00', Kind: 'Off', Tags: ['Sick'], Notes: 'Cold' }]);
    files['Documents/Training Log/settings.json'] = JSON.stringify({ Activities: ['Run', 'Ride', 'Swim', 'Strength', 'Classic Ski', 'Yoga'], LevelSeconds: true, Fields: [{ Id: id(), Activity: 'Run', Question: 'Shoes', Kind: 3, Options: ['Trail', 'Road'] }] });
    const etags = {}; for (const k in files) etags[k] = 'e' + n++;
    const wait = () => new Promise(r => setTimeout(r, 150));
    return {
      demo: true, files,
      async me() { return { displayName: 'Demo', userPrincipalName: 'demo@example.com' }; },
      async findFolder() { await wait(); return 'Documents/Training Log'; },
      async stat(f, name) { await wait(); const k = f + '/' + name; return k in files ? { eTag: etags[k] } : null; },
      async read(f, name, st) { if (st && st.url) return (await fetch(st.url)).text(); return files[f + '/' + name]; },
      async listRoutes() { return [{ name: 'sample-route.gpx', eTag: 'r1', url: 'demo/sample-route.gpx' }]; },
      async write(f, name, text, eTag) {
        await wait(); const k = f + '/' + name;
        if ((k in files) ? etags[k] !== eTag : !!eTag) throw new HttpError(412);
        files[k] = text; etags[k] = 'e' + n++; return { eTag: etags[k] };
      },
      /** For testing: change the file as another computer would. */
      touch(name, fn) { const k = 'Documents/Training Log/' + name; files[k] = C.serialize(fn(C.parse(files[k]))); etags[k] = 'e' + n++; }
    };
  }

  // ---------- the local copy and syncing ----------
  /**
   * Keeps the log on the phone (so it opens instantly and works offline) and syncs it with OneDrive:
   * read the file if it changed, merge by id exactly like the Windows app, then write only if this
   * phone has changes, guarded by the file's eTag so a newer version is never overwritten.
   */
  function Store(drive, accountKey) {
    const KEY = 'tl.data.' + accountKey;
    let st = load();
    function load() {
      try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && v.v === 1) return v; } catch (_) { }
      return { v: 1, folder: null, entries: [], days: [], base: { entries: {}, days: {} }, etag: { entries: null, days: null, settings: null }, settings: C.normalizeSettings(null), lastSync: null };
    }
    function persist() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (_) { } }
    let running = null;

    async function syncList(kind) {
      for (let attempt = 0; attempt < 4; attempt++) {
        const name = FILES[kind];
        const s = await drive.stat(st.folder, name);
        let disk = null;
        if (s && s.eTag !== st.etag[kind]) {
          const text = await drive.read(st.folder, name, s);
          try { disk = C.parse(text); }
          catch (e) { throw new Error(`${name} in OneDrive could not be read, so nothing was changed. Open Training Log on your PC to repair it.`); }
          st[kind] = C.merge(st[kind], disk, st.base[kind]);
        }
        const diskSnap = disk ? C.snapshot(disk) : st.base[kind];
        const dirty = (!s && st[kind].length > 0) || C.differs(st[kind], diskSnap);
        if (!dirty) { st.etag[kind] = s ? s.eTag : null; st.base[kind] = diskSnap; persist(); return false; }
        try {
          const w = await drive.write(st.folder, name, C.serialize(st[kind]), s ? s.eTag : null);
          st.etag[kind] = w.eTag; st.base[kind] = C.snapshot(st[kind]); persist();
          return true;
        } catch (e) {
          if (e.status !== 412) throw e;
          // someone saved in between: take their version into the merge and try again
          if (disk) { st.base[kind] = diskSnap; st.etag[kind] = s.eTag; }
        }
      }
      throw new Error('OneDrive kept changing while saving. Try again in a moment.');
    }

    async function doSync() {
      if (!st.folder) {
        st.folder = await drive.findFolder();
        if (!st.folder) { const e = new Error('nofolder'); e.noFolder = true; throw e; }
        persist();
      }
      const s = await drive.stat(st.folder, FILES.settings);
      if (s && s.eTag !== st.etag.settings) {
        try { st.settings = C.normalizeSettings(JSON.parse((await drive.read(st.folder, FILES.settings, s)).replace(/^﻿/, ''))); st.etag.settings = s.eTag; } catch (_) { }
      }
      const a = await syncList('entries');
      const b = await syncList('days');
      st.lastSync = new Date().toISOString(); persist();
      return a || b;
    }

    return {
      get state() { return st; },
      get pending() { return C.differs(st.entries, st.base.entries) || C.differs(st.days, st.base.days); },
      /** Runs one sync at a time; a call while one is running waits for it and then runs again. */
      sync() {
        const go = () => (running = doSync().finally(() => { running = null; }));
        return running ? running.catch(() => { }).then(go) : go();
      },
      useFolder(f) { st.folder = f; persist(); },
      putWorkout(oldIds, legs) {
        const drop = new Set(oldIds.map(x => x.toLowerCase()));
        st.entries = st.entries.filter(e => !drop.has(C.keyOf(e))).concat(legs); persist();
      },
      deleteWorkout(ids) { const drop = new Set(ids.map(x => x.toLowerCase())); st.entries = st.entries.filter(e => !drop.has(C.keyOf(e))); persist(); },
      putDay(d) { st.days = st.days.filter(x => C.keyOf(x) !== C.keyOf(d)).concat([d]); persist(); },
      deleteDay(id) { st.days = st.days.filter(x => C.keyOf(x) !== id.toLowerCase()); persist(); },
      forget() { localStorage.removeItem(KEY); }
    };
  }

  root.TL.sync = { Auth, GraphDrive, DemoDrive, Store, FOLDERS, HttpError };
})(typeof window !== 'undefined' ? window : globalThis);
