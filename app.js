import * as db from './db.js';
import { renderPerformance, destroyPerformance } from './performance.js';

const $ = s => document.querySelector(s), app = $('#app'), view = h => ($('#view').innerHTML = h);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BRAND = '<div class="brand">GAGAN<span>HQ</span></div>';
const MIME = ['image/png', 'image/jpeg', 'image/webp'];
const NOTE = 'Profiles, PINs and the Controller flag are a local convenience, not security. Anyone who can open this browser can read or change its data.';
const S = sessionStorage;
let me, roles = [], links = [];

const getMode = id => localStorage.getItem(`gh_mode_${id}`) === 'performance' ? 'performance' : 'management';
const setMode = (id, mode) => localStorage.setItem(`gh_mode_${id}`, mode);

const msg = (t, ok) => { const m = $('#msg'); if (m) { m.textContent = t; m.className = 'msg ' + (ok ? 'ok' : 'err'); } };
const fail = e => { console.error(e); msg(e.message || String(e)); };
const avatar = (p, s) => p.avatar ? `<img class="av s${s}" src="${esc(p.avatar)}" alt="">`
  : `<div class="av s${s}">${esc((p.displayName || '?')[0].toUpperCase())}</div>`;
const roleIds = id => links.filter(l => l.profileId === id).map(l => l.roleId);
const rolesOf = id => roleIds(id).map(r => roles.find(x => x.id === r)?.name).filter(Boolean);
async function refresh() {
  [roles, links] = await Promise.all([db.all('roles'), db.all('member_roles')]);
  roles.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

async function deleteProfileById(profile, actorName = profile.displayName) {
  await db.removeProfile(profile.id);
  for (const prefix of ['gh_mode_', 'gh_role_', 'gh_song_', 'gh_font_']) {
    localStorage.removeItem(prefix + profile.id);
  }
  const remaining = (await db.all('profiles')).sort((a, b) => a.createdAt - b.createdAt);
  if (remaining.length && !remaining.some(p => p.isController)) {
    await db.put('profiles', { ...remaining[0], isController: true });
  }
  await db.log(actorName, `deleted the profile "${profile.displayName}"`);
  await refresh();
  if (me && me.id === profile.id) {
    S.removeItem('gh_me');
    me = null;
    return true;
  }
  return false;
}

// ---- PIN hashing (PBKDF2 via Web Crypto). Local convenience only. ----
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b)));
const newSalt = () => b64(crypto.getRandomValues(new Uint8Array(16)));
async function hashPin(pin, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 150000,
    salt: Uint8Array.from(atob(salt), c => c.charCodeAt(0)) }, key, 256);
  return b64(bits);
}

function card(title, inner, onSubmit) {
  destroyPerformance();
  app.innerHTML = `<div class="center"><form class="card auth" id="f">${BRAND}<h2>${title}</h2>${inner}<p class="msg" id="msg"></p></form></div>`;
  $('#f').onsubmit = e => { e.preventDefault(); onSubmit(Object.fromEntries(new FormData(e.target)), e.target); };
}

// ---- Start-up and profile selection ----
async function boot() {
  destroyPerformance();
  try {
    await refresh();
    const ps = await db.all('profiles');
    me = ps.find(p => p.id === S.getItem('gh_me'));
    if (me) return enterMode();
    ps.length ? viewPicker(ps) : viewCreate();
  } catch (e) {
    app.innerHTML = `<div class="center"><div class="card auth">${BRAND}<h2>Local storage unavailable</h2><p class="muted">${esc(e.message)}</p><p class="muted small">GAGAN HQ needs IndexedDB. Private windows and some strict browser settings block it.</p></div></div>`;
  }
}

function enterMode(initialSongId = null) {
  if (getMode(me.id) === 'performance') {
    openPerformance(initialSongId);
  } else {
    route();
  }
}

function enter(p) {
  me = p;
  S.setItem('gh_me', p.id);
  history.replaceState(null, '', location.pathname);
  enterMode();
}

async function openPerformance(initialSongId = null) {
  setMode(me.id, 'performance');
  await refresh();
  const songs = (await db.all('songs')).sort((a, b) => a.title.localeCompare(b.title));
  renderPerformance({
    app,
    me,
    userRoles: rolesOf(me.id),
    songs,
    initialSongId,
    onExitPerformance: () => {
      setMode(me.id, 'management');
      route();
    },
    onSwitchProfile: () => {
      S.removeItem('gh_me');
      me = null;
      boot();
    }
  });
}

function viewPicker(ps) {
  destroyPerformance();
  app.innerHTML = `<div class="center"><div class="card auth">${BRAND}<h2>Choose your profile</h2><div class="list">${ps.map(p =>
    `<div class="member pick-row">
      <button type="button" class="pick" data-id="${p.id}">${avatar(p, 36)}<div><b>${esc(p.displayName)}</b><small>${esc(rolesOf(p.id).join(', ') || 'No roles')}${p.pinHash ? ' · PIN locked' : ''}</small></div></button>
      <button type="button" class="pick-del" data-del-profile="${p.id}" title="Delete ${esc(p.displayName)}" aria-label="Delete ${esc(p.displayName)}">×</button>
    </div>`).join('')}</div>
    <button class="btn ghost" id="new">New profile</button><p class="muted small">${NOTE}</p></div></div>`;
  app.querySelectorAll('.pick').forEach(b => b.onclick = () => {
    const p = ps.find(x => x.id === b.dataset.id);
    p.pinHash ? viewPin(p, ps) : enter(p);
  });
  app.querySelectorAll('[data-del-profile]').forEach(b => b.onclick = async () => {
    const p = ps.find(x => x.id === b.dataset.delProfile);
    if (!p) return;
    if (!confirm(`Delete profile "${p.displayName}"?\n\nThis removes the profile, its role assignments, and its local settings from this device. Songs will NOT be deleted.`)) return;
    try {
      await deleteProfileById(p, p.displayName);
      boot();
    } catch (e) {
      alert(e.message || String(e));
    }
  });
  $('#new').onclick = viewCreate;
}

function viewPin(p, ps) {
  card('Enter PIN', `<p class="muted">${esc(p.displayName)}</p>
    <input name="pin" type="password" inputmode="numeric" pattern="\\d{4,8}" placeholder="PIN" required autofocus>
    <button class="btn">Unlock</button><div class="row"><a id="back">Back</a></div>`, async f => {
    (await hashPin(f.pin, p.pinSalt)) === p.pinHash ? enter(p) : msg('Wrong PIN.');
  });
  $('#back').onclick = () => viewPicker(ps);
}

// ---- Profile form (shared by create and edit) ----
const fields = (p = {}, ids = []) => `
  <label>Display name<input name="displayName" value="${esc(p.displayName)}" maxlength="80" required></label>
  <label>Bio<textarea name="bio" rows="2" maxlength="500">${esc(p.bio)}</textarea></label>
  <label>Picture (PNG/JPG/WebP, max 2 MB)<input type="file" name="pic" accept="${MIME}"></label>
  <h4>Band roles</h4><div class="checks">${roles.map(r =>
    `<label><input type="checkbox" name="role" value="${r.id}" ${ids.includes(r.id) ? 'checked' : ''}>${esc(r.name)}</label>`).join('')}</div>
  <label>${p.pinHash ? 'New PIN (leave blank to keep the current one)' : 'Optional PIN (4–8 digits)'}
    <input name="pin" type="password" inputmode="numeric" pattern="\\d{4,8}" autocomplete="off"></label>
  ${p.pinHash ? '<div class="checks"><label><input type="checkbox" name="nopin">Remove PIN lock</label></div>' : ''}`;

async function saveProfile(p, form) {
  const fd = new FormData(form), file = fd.get('pic'), pin = (fd.get('pin') || '').trim();
  const rec = { ...p, displayName: fd.get('displayName').trim(), bio: fd.get('bio') };
  if (file && file.size) {
    if (!MIME.includes(file.type) || file.size > 2097152) throw new Error('Picture must be PNG, JPG or WebP under 2 MB.');
    rec.avatar = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
  }
  if (pin) {
    if (!/^\d{4,8}$/.test(pin)) throw new Error('PIN must be 4–8 digits.');
    rec.pinSalt = newSalt(); rec.pinHash = await hashPin(pin, rec.pinSalt);
  } else if (fd.get('nopin')) { delete rec.pinHash; delete rec.pinSalt; }
  if (!p.id) { rec.isController = (await db.all('profiles')).length === 0; rec.status = 'active'; }
  const saved = await db.put('profiles', rec);
  await db.setRoles(saved.id, fd.getAll('role'));
  await db.log(saved.displayName, p.id ? 'updated their profile' : 'created a profile');
  await refresh();
  return saved;
}

async function viewCreate() {
  await refresh();
  const first = !(await db.all('profiles')).length;
  card(first ? 'Create the Controller profile' : 'New profile', fields() + `<button class="btn">Create profile</button>${first ? '' : '<a id="back">Back</a>'}
    <p class="muted small">${first ? 'The first profile on this device becomes the Controller. ' : ''}${NOTE}</p>`,
    async (_, form) => { try { enter(await saveProfile({}, form)); } catch (e) { fail(e); } });
  $('#back')?.addEventListener('click', boot);
}

// ---- Shell and routing ----
function route() {
  destroyPerformance();
  const page = location.hash.slice(1);
  const pages = { songs: viewSongs, profile: viewProfile, backup: viewBackup, admin: me.isController ? viewAdmin : viewDash };
  shell(page);
  Promise.resolve((pages[page] || viewDash)()).catch(e => { console.error(e); view(`<p class="msg err">${esc(e.message)}</p>`); });
}
addEventListener('hashchange', () => me && getMode(me.id) === 'management' && route());

function shell(page) {
  const nav = [['dashboard', 'Dashboard'], ['songs', 'Songs'], ['profile', 'Profile'], ['backup', 'Backup'], ...(me.isController ? [['admin', 'Hub']] : [])];
  app.innerHTML = `<div class="layout"><aside class="side">
    <div class="side-top">
      ${BRAND}
      <div class="side-top-actions">
        <button type="button" class="btn ghost small-btn mobile-fs-btn" id="mgmt-fs" title="Toggle full screen">⛶ Full</button>
        <div class="mode-toggle side-mode" role="group" aria-label="App mode">
          <button type="button" class="mode-btn on" aria-current="true">Manage</button>
          <button type="button" class="mode-btn" id="to-perf">Perform</button>
        </div>
        <button class="link mobile-out" id="out-mobile">Switch</button>
      </div>
    </div>
    <nav>${nav.map(([k, l]) =>
      `<a href="#${k}" class="${k === (page || 'dashboard') ? 'on' : ''}">${l}</a>`).join('')}
      <button class="link desktop-out" id="out">Switch</button>
    </nav></aside><main id="view"></main></div>`;

  const switchUser = () => { S.removeItem('gh_me'); me = null; boot(); };
  $('#out').onclick = switchUser;
  $('#out-mobile').onclick = switchUser;
  $('#to-perf').onclick = () => openPerformance();
  $('#mgmt-fs').onclick = async () => {
    const el = document.documentElement;
    try {
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      } else if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el.webkitRequestFullscreen) {
        el.webkitRequestFullscreen();
      }
    } catch (_) {}
  };
}

// ---- Download helper ----
function triggerJsonDownload(obj, filename) {
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' })),
    download: filename
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
}

// ---- Dashboard ----
async function viewDash() {
  const [songs, ps, logs, last] = await Promise.all([db.all('songs'), db.all('profiles'), db.all('activity_logs'), db.getSetting('lastBackup')]);
  const days = last ? Math.floor((Date.now() - last) / 864e5) : null;
  const recent = logs.sort((a, b) => b.createdAt - a.createdAt).slice(0, 8);
  view(`<header class="card hero">${avatar(me, 64)}<div class="hero-info"><h1>${esc(me.displayName)}</h1><div class="chips">${
    rolesOf(me.id).map(r => `<span class="chip">${esc(r)}</span>`).join('') || '<span class="muted">No roles assigned</span>'}${me.isController ? '<span class="badge ctrl">controller</span>' : ''}</div></div>
    <button type="button" class="btn" id="dash-perf">Performance Mode</button></header>
  ${days === null || days >= 14 ? `<div class="card warn"><b>Back up your data.</b> ${days === null ? 'You have not made a backup yet.' : `Your last backup was ${days} days ago.`} Data lives only in this browser. <a href="#backup">Back up now</a></div>` : ''}
  <div class="stats">${[['Songs', songs.length], ['Profiles on this device', ps.length]].map(([l, n]) => `<div class="card stat"><b>${n}</b><span>${l}</span></div>`).join('')}</div>
  <section class="card"><h3>Recent activity</h3>${recent.length ? `<ul class="feed">${recent.map(l =>
    `<li><b>${esc(l.actor)}</b> ${esc(l.text)} <small class="muted">${new Date(l.createdAt).toLocaleDateString()}</small></li>`).join('')}</ul>` : '<p class="muted">Nothing yet. Add a song to get started.</p>'}</section>
  <section class="card"><h3>How sharing works</h3><p class="muted">Each member keeps their own local copy on their device. Add songs once, then go to <a href="#songs">Songs</a> → <b>Share / Export Songs</b> to export only the songs and parts (Lyrics, Chords, Keys/BPM, or Notes) each bandmate needs. ${NOTE}</p></section>`);
  $('#dash-perf').onclick = () => openPerformance();
}

// ---- Profile ----
function viewProfile() {
  view(`<h1>My profile</h1><form class="card form" id="pf">${avatar(me, 80)}${fields(me, roleIds(me.id))}
  <div class="row">
    <button class="btn">Save changes</button>
    <button type="button" class="btn danger" id="del-self">Delete profile</button>
  </div>
  <p class="msg" id="msg"></p><p class="muted small">${NOTE}</p></form>`);
  $('#pf').onsubmit = async e => {
    e.preventDefault();
    try { me = await saveProfile(me, e.target); route(); } catch (x) { fail(x); }
  };
  $('#del-self').onclick = async () => {
    if (!confirm(`Delete your profile "${me.displayName}"?\n\nThis removes your profile and local preferences from this device. Songs will stay in the library.`)) return;
    try {
      await deleteProfileById(me, me.displayName);
      boot();
    } catch (x) {
      fail(x);
    }
  };
}

// ---- Songs (Add/Edit + Selective Song Export & Merge Import) ----
const songForm = (s = {}) => `
  <form class="edit" data-id="${s.id || ''}" ${s.id ? 'hidden' : ''}>
    <label>Title
      <input name="title" value="${esc(s.title)}" maxlength="120" required>
    </label>

    <div class="inline">
      <label>Original key
        <input name="originalKey" value="${esc(s.originalKey)}" maxlength="10">
      </label>
      <label>Performance key
        <input name="performanceKey" value="${esc(s.performanceKey)}" maxlength="10">
      </label>
      <label>BPM
        <input name="bpm" type="number" min="20" max="400" value="${esc(s.bpm)}">
      </label>
    </div>

    <label>Chords
      <textarea name="chords" rows="4">${esc(s.chords)}</textarea>
    </label>

    <label>Lyrics
      <textarea name="lyrics" rows="8">${esc(s.lyrics)}</textarea>
    </label>

    <label>Notes
      <textarea name="notes" rows="4">${esc(s.notes)}</textarea>
    </label>

    <div class="row">
      <button class="btn">${s.id ? 'Save changes' : 'Add song'}</button>
      ${s.id ? '<button type="button" class="btn ghost" data-cancel="1">Cancel</button><button type="button" class="btn danger" data-del="1">Delete song</button>' : ''}
    </div>
  </form>`;

const songText = (value) => `
  <div style="white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.9;margin-top:.5rem">${esc(value || 'Not added yet.')}</div>`;

async function viewSongs() {
  const songs = (await db.all('songs'))
    .sort((a, b) => a.title.localeCompare(b.title));

  const keys = [...new Set(
    songs.map(s => s.performanceKey).filter(Boolean)
  )].sort();

  const autoOpenExport = sessionStorage.getItem('gh_open_export') === '1';
  if (autoOpenExport) sessionStorage.removeItem('gh_open_export');

  view(`
    <div class="row">
      <h1>Songs</h1>
      <div class="row">
        <button type="button" class="btn ghost" id="btn-toggle-import">Import Songs</button>
        <button type="button" class="btn ghost" id="btn-toggle-export" ${songs.length ? '' : 'disabled'}>Share / Export Songs</button>
      </div>
    </div>

    <section class="card transfer-panel" id="song-import-box" hidden>
      <div class="row">
        <h3>Import Songs (Merge into Library)</h3>
        <button type="button" class="x" id="close-import" aria-label="Close">×</button>
      </div>
      <p class="muted small">Import a GAGAN HQ song pack (or extract songs from a backup file). New songs are added, and matching songs update only the included parts—your profiles, PINs, and other songs stay untouched.</p>
      <input type="file" id="song-imp-file" accept="application/json,.json">
      <p class="msg" id="imp-msg"></p>
    </section>

    <section class="card transfer-panel" id="song-export-box" ${autoOpenExport && songs.length ? '' : 'hidden'}>
      <div class="row">
        <h3>Selective Song Export</h3>
        <button type="button" class="x" id="close-export" aria-label="Close">×</button>
      </div>
      <p class="muted small">Choose <b>only</b> the songs and parts you want to share. Unchecked parts are completely excluded from the exported file (for example, export only <b>Lyrics</b> for the vocalist, or <b>Lyrics + Chords</b> for the guitarist).</p>

      <h4>1. Choose what to include</h4>
      <div class="checks export-fields">
        <label><input type="checkbox" name="exp-field" value="meta" checked> Keys &amp; BPM</label>
        <label><input type="checkbox" name="exp-field" value="chords" checked> Chords</label>
        <label><input type="checkbox" name="exp-field" value="lyrics" checked> Lyrics</label>
        <label><input type="checkbox" name="exp-field" value="notes"> Notes &amp; Cues</label>
      </div>

      <div class="row" style="margin-top:.4rem">
        <h4>2. Choose songs (<span id="exp-count">${songs.length}</span> selected)</h4>
        <div class="row">
          <button type="button" class="btn ghost small-btn" id="exp-all">Select all</button>
          <button type="button" class="btn ghost small-btn" id="exp-none">Clear</button>
        </div>
      </div>

      <div class="export-song-list">
        ${songs.map(s => `
          <label class="export-song-item">
            <input type="checkbox" name="exp-song" value="${esc(s.id)}" checked>
            <span><b>${esc(s.title)}</b> <small class="muted">${esc([s.performanceKey && 'Key ' + s.performanceKey, s.bpm && s.bpm + ' BPM'].filter(Boolean).join(' · '))}</small></span>
          </label>`).join('')}
      </div>

      <div class="row" style="margin-top:.5rem">
        <button type="button" class="btn" id="run-song-export">Download Selected Songs (.json)</button>
      </div>
      <p class="msg" id="exp-msg"></p>
    </section>

    <div class="inline">
      <input id="q" placeholder="Search songs, chords or lyrics">
      <select id="k">
        <option value="">All keys</option>
        ${keys.map(k => `<option>${esc(k)}</option>`).join('')}
      </select>
    </div>

    <details class="member">
      <summary><b>+ Add a new song</b></summary>
      ${songForm()}
    </details>

    <div class="list">
      ${songs.map(s => `
        <details class="member song"
          data-id="${esc(s.id)}"
          data-k="${esc(s.performanceKey)}"
          data-t="${esc([s.title, s.originalKey, s.performanceKey, s.chords, s.lyrics, s.notes].join(' ').toLowerCase())}">

          <summary>
            <div>
              <b>${esc(s.title)}</b>
              <small>
                ${esc([
                  s.performanceKey && 'Key ' + s.performanceKey,
                  s.bpm && s.bpm + ' BPM'
                ].filter(Boolean).join(' · ') || 'No key or tempo yet')}
              </small>
            </div>
          </summary>

          <div class="edit song-view">
            <div class="row">
              <h3>Song information</h3>
              <div class="row">
                <button type="button" class="btn" data-perform="${esc(s.id)}">Perform</button>
                <button type="button" class="btn ghost" data-export-one="${esc(s.id)}">Export</button>
                <button type="button" class="btn ghost" data-edit="1">Edit song</button>
              </div>
            </div>

            <div class="stats">
              <div class="card stat">
                <span>Original key</span>
                <b>${esc(s.originalKey || '—')}</b>
              </div>
              <div class="card stat">
                <span>Performance key</span>
                <b>${esc(s.performanceKey || '—')}</b>
              </div>
              <div class="card stat">
                <span>Tempo</span>
                <b>${esc(s.bpm || '—')} ${s.bpm ? 'BPM' : ''}</b>
              </div>
            </div>

            <section class="card">
              <h3>Chords</h3>
              ${songText(s.chords)}
            </section>

            <section class="card">
              <h3>Lyrics</h3>
              ${songText(s.lyrics)}
            </section>

            <section class="card">
              <h3>Notes</h3>
              ${songText(s.notes)}
            </section>
          </div>

          ${songForm(s)}
        </details>
      `).join('') || '<p class="muted">No songs yet. Add your first song above or click <b>Import Songs</b>.</p>'}
    </div>
  `);

  const impBox = $('#song-import-box');
  const expBox = $('#song-export-box');
  const setStatus = (el, text, ok = false) => {
    if (!el) return;
    el.textContent = text;
    el.className = 'msg ' + (ok ? 'ok' : 'err');
  };

  const updateExpCount = () => {
    const n = document.querySelectorAll('[name="exp-song"]:checked').length;
    const el = $('#exp-count');
    if (el) el.textContent = String(n);
  };

  $('#btn-toggle-import').onclick = () => {
    impBox.hidden = !impBox.hidden;
    if (!impBox.hidden) expBox.hidden = true;
  };
  $('#close-import').onclick = () => { impBox.hidden = true; };

  $('#btn-toggle-export')?.addEventListener('click', () => {
    expBox.hidden = !expBox.hidden;
    if (!expBox.hidden) impBox.hidden = true;
  });
  $('#close-export')?.addEventListener('click', () => { expBox.hidden = true; });

  $('#exp-all')?.addEventListener('click', () => {
    document.querySelectorAll('[name="exp-song"]').forEach(cb => { cb.checked = true; });
    updateExpCount();
  });
  $('#exp-none')?.addEventListener('click', () => {
    document.querySelectorAll('[name="exp-song"]').forEach(cb => { cb.checked = false; });
    updateExpCount();
  });
  expBox?.addEventListener('change', e => {
    if (e.target.matches('[name="exp-song"]')) updateExpCount();
  });

  $('#run-song-export')?.addEventListener('click', async () => {
    const expMsg = $('#exp-msg');
    try {
      const selectedIds = [...document.querySelectorAll('[name="exp-song"]:checked')].map(cb => cb.value);
      const checkedFields = new Set([...document.querySelectorAll('[name="exp-field"]:checked')].map(cb => cb.value));
      const pack = db.buildSongPack(songs, selectedIds, {
        meta: checkedFields.has('meta'),
        chords: checkedFields.has('chords'),
        lyrics: checkedFields.has('lyrics'),
        notes: checkedFields.has('notes')
      });
      const slug = pack.songs.length === 1
        ? pack.songs[0].title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'song'
        : `${pack.songs.length}-songs`;
      triggerJsonDownload(pack, `gagan-hq-${slug}-${new Date().toISOString().slice(0, 10)}.json`);
      await db.log(me.displayName, `exported ${pack.songs.length} song${pack.songs.length > 1 ? 's' : ''}`);
      setStatus(expMsg, `Exported ${pack.songs.length} song${pack.songs.length > 1 ? 's' : ''} with only your selected parts.`, true);
    } catch (err) {
      setStatus(expMsg, err.message || String(err), false);
    }
  });

  $('#song-imp-file').onchange = async e => {
    const f = e.target.files[0];
    const impMsg = $('#imp-msg');
    if (!f) return;
    try {
      const parsed = db.validateSongImport(JSON.parse(await f.text()));
      const labels = [
        parsed.includedFields.meta && 'Keys & BPM',
        parsed.includedFields.chords && 'Chords',
        parsed.includedFields.lyrics && 'Lyrics',
        parsed.includedFields.notes && 'Notes'
      ].filter(Boolean).join(', ') || 'Title only';
      const preview = parsed.songs.slice(0, 5).map(s => `• ${s.title}`).join('\n')
        + (parsed.songs.length > 5 ? `\n• ...and ${parsed.songs.length - 5} more` : '');
      if (!confirm(`Import ${parsed.songs.length} song${parsed.songs.length > 1 ? 's' : ''}?\n\nIncluded parts: ${labels}\n\n${preview}\n\nExisting profiles, PINs, and other songs will NOT be erased.`)) {
        e.target.value = '';
        return;
      }
      const res = await db.importSongsMerge(parsed.songs);
      await db.log(me.displayName, `imported ${parsed.songs.length} song${parsed.songs.length > 1 ? 's' : ''}`);
      await viewSongs();
      const box = $('#song-import-box');
      if (box) box.hidden = false;
      setStatus($('#imp-msg'), `Done! Added ${res.added} new song${res.added === 1 ? '' : 's'} and updated ${res.updated}.`, true);
    } catch (err) {
      setStatus(impMsg, err.message || String(err), false);
      e.target.value = '';
    }
  };

  const filter = () => {
    const t = $('#q').value.toLowerCase();
    const k = $('#k').value;

    document.querySelectorAll('.song').forEach(d => {
      d.hidden = !(
        d.dataset.t.includes(t) &&
        (!k || d.dataset.k === k)
      );
    });
  };

  $('#q').oninput = $('#k').onchange = filter;

  $('#view').onsubmit = async e => {
    if (!e.target.matches('form.edit')) return;

    e.preventDefault();

    const f = e.target;
    const id = f.dataset.id;
    const v = Object.fromEntries(new FormData(f));

    try {
      const s = await db.put('songs', {
        ...(songs.find(x => x.id === id) || {}),
        ...v,
        title: v.title.trim(),
        bpm: v.bpm ? +v.bpm : null
      });

      await db.log(
        me.displayName,
        `${id ? 'updated' : 'added'} the song "${s.title}"`
      );

      await viewSongs();

    } catch (x) {
      alert(x.message);
    }
  };

  $('#view').onclick = async e => {
    const perf = e.target.closest('[data-perform]');
    const expOne = e.target.closest('[data-export-one]');
    const edit = e.target.closest('[data-edit]');
    const cancel = e.target.closest('[data-cancel]');
    const del = e.target.closest('[data-del]');

    if (perf) {
      openPerformance(perf.dataset.perform);
      return;
    }

    if (expOne) {
      const targetId = expOne.dataset.exportOne;
      expBox.hidden = false;
      impBox.hidden = true;
      document.querySelectorAll('[name="exp-song"]').forEach(cb => {
        cb.checked = cb.value === targetId;
      });
      updateExpCount();
      expBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    if (edit) {
      const d = edit.closest('.song');
      d.querySelector('.song-view').hidden = true;
      d.querySelector('form.edit').hidden = false;
      return;
    }

    if (cancel) {
      viewSongs();
      return;
    }

    if (del) {
      const f = del.closest('form');
      const id = f.dataset.id;
      const s = songs.find(x => x.id === id);

      if (!s || !confirm(`Delete "${s.title}"? This cannot be undone.`)) return;

      await db.del('songs', s.id);
      await db.log(me.displayName, `deleted the song "${s.title}"`);
      viewSongs();
    }
  };
}

// ---- Controller Hub (local administration; not a security boundary) ----
async function viewAdmin() {
  await refresh();
  const [ps, songs] = await Promise.all([db.all('profiles'), db.all('songs')]);
  ps.sort((a, b) => a.createdAt - b.createdAt);
  const row = p => { const ids = roleIds(p.id), self = p.id === me.id; return `
  <details class="member" data-id="${p.id}"><summary>${avatar(p, 36)}<div><b>${esc(p.displayName)}</b><small>${esc(rolesOf(p.id).join(', ') || 'No roles')}</small></div>
  ${p.pinHash ? '<span class="badge">PIN</span>' : ''}${p.isController ? '<span class="badge ctrl">controller</span>' : ''}</summary>
  <div class="edit"><h4>Roles</h4><div class="checks">${roles.map(r => `<label><input type="checkbox" name="role" value="${r.id}" ${ids.includes(r.id) ? 'checked' : ''}>${esc(r.name)}</label>`).join('')}</div>
  ${self ? '' : `<div class="checks"><label><input type="checkbox" name="ctrl" ${p.isController ? 'checked' : ''}>Controller</label></div>`}
  <div class="row"><button class="btn" data-a="save">Save</button><button class="btn danger" data-a="remove">Delete profile</button></div></div></details>`; };
  view(`<h1>Controller Hub</h1>
  <div class="stats">${[['Profiles', ps.length], ['Roles', roles.length], ['Songs', songs.length]].map(([l, n]) => `<div class="card stat"><b>${n}</b><span>${l}</span></div>`).join('')}</div>
  <p class="muted small">${NOTE}</p>
  <section class="card">
    <h3>Song Library &amp; Selective Sharing</h3>
    <p class="muted small" style="margin-bottom:.75rem">Add all band songs once on this device, then export customized song packs with only the parts each band member needs.</p>
    <div class="row">
      <button type="button" class="btn" id="hub-manage-songs">Manage Songs</button>
      <button type="button" class="btn ghost" id="hub-share-songs">Export Role-Specific Song Pack</button>
    </div>
  </section>
  <section class="card"><h3>Profiles on this device</h3><div class="list">${ps.map(row).join('')}</div></section>
  <section class="card"><h3>Roles</h3><form id="rf" class="inline"><input name="name" placeholder="New custom role" maxlength="40" required>
  <select name="category"><option value="custom">Custom</option><option value="musical">Musical</option><option value="technical">Technical</option></select>
  <button class="btn">Add role</button></form><p class="msg" id="msg"></p><div class="chips">${roles.map(r =>
    `<span class="chip">${esc(r.name)}<button class="x" data-delrole="${r.id}" title="Delete role">×</button></span>`).join('')}</div></section>`);

  $('#hub-manage-songs').onclick = () => { location.hash = '#songs'; };
  $('#hub-share-songs').onclick = () => {
    sessionStorage.setItem('gh_open_export', '1');
    location.hash = '#songs';
  };

  $('#rf').onsubmit = async e => {
    e.preventDefault();
    const name = new FormData(e.target).get('name').trim(), category = new FormData(e.target).get('category');
    try {
      if (roles.some(r => r.name.toLowerCase() === name.toLowerCase())) throw new Error('That role already exists.');
      await db.put('roles', { name, category }); viewAdmin();
    } catch (x) { fail(x); }
  };
  $('#view').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.closest('.member'), id = d?.dataset.id;
    try {
      if (b.dataset.delrole) {
        if (!confirm('Delete this role from every profile?')) return;
        await db.deleteRole(b.dataset.delrole);
      } else if (b.dataset.a === 'remove') {
        const target = ps.find(x => x.id === id);
        if (!target) return;
        if (!confirm(`Delete profile "${target.displayName}" and its private notes? Songs will NOT be deleted. This cannot be undone.`)) return;
        const signedOut = await deleteProfileById(target, me.displayName);
        if (signedOut) return boot();
      } else if (b.dataset.a === 'save') {
        const c = d.querySelector('[name=ctrl]');
        if (c) await db.put('profiles', { ...ps.find(x => x.id === id), isController: c.checked });
        await db.setRoles(id, [...d.querySelectorAll('[name=role]:checked')].map(i => i.value));
      } else return;
    } catch (x) { return alert(x.message); }
    viewAdmin();
  };
}

// ---- Backup and restore ----
async function download(tag = 'backup') {
  const data = { app: 'gagan-hq', version: 1, exportedAt: new Date().toISOString(), stores: await db.dump() };
  triggerJsonDownload(data, `gagan-hq-${tag}-${new Date().toISOString().slice(0, 10)}.json`);
  if (tag === 'backup') await db.setSetting('lastBackup', Date.now());
}

async function viewBackup() {
  const last = await db.getSetting('lastBackup');
  view(`<h1>Backup and restore</h1>
  <section class="card form"><h3>Export</h3><p class="muted">Last backup: ${last ? new Date(last).toLocaleString() : 'never'}. The file contains every profile, song and setting on this device. PINs are stored only as salted hashes, never as plain text.</p>
  <button class="btn" id="exp">Download backup (JSON)</button></section>
  <section class="card form"><h3>Restore</h3><p class="muted">Restoring replaces everything on this device. A safety backup of your current data downloads first, and you confirm before anything changes.</p>
  <input type="file" id="imp" accept="application/json,.json"><p class="msg" id="msg"></p></section>
  <section class="card"><h3>Why backups matter</h3><p class="muted">There is no cloud copy. Clearing site data or switching browsers removes your data unless you have a backup file. Keep copies somewhere safe. ${NOTE}</p></section>`);
  $('#exp').onclick = () => download().then(viewBackup).catch(fail);
  $('#imp').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const stores = db.validateBackup(JSON.parse(await f.text()));
      const n = Object.entries(stores).filter(([, a]) => a.length).map(([k, a]) => `${a.length} ${k.replace('_', ' ')}`).join(', ') || 'no records';
      if (!confirm(`Replace ALL data on this device with this backup?\n\nIt contains: ${n}.\nA safety backup of your current data will download first.`)) { e.target.value = ''; return; }
      await download('safety-before-restore');
      await db.replaceAll(stores);
      S.removeItem('gh_me'); me = null; boot();
    } catch (x) { fail(x); e.target.value = ''; }
  };
}

navigator.storage?.persist?.();
boot();
