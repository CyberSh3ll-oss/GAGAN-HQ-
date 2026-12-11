import {
  transposeKey,
  transposeText,
  shouldUseFlatsForKey,
  renderHighlightedText,
  extractSongSections
} from './transpose.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

const LANDSCAPE_ROLES = new Set(['guitarist', 'keyboardist', 'drummer', 'bassist']);

export function classifyRole(roleName) {
  const r = String(roleName || '').toLowerCase();
  if (!r) return 'general';
  if (r.includes('guitar') && !r.includes('tech')) return 'guitarist';
  if (r.includes('keyboard') || r.includes('piano') || r.includes('pianist') || r.includes('synth')) return 'keyboardist';
  if (r.includes('vocal') || r.includes('singer')) return 'vocalist';
  if (r.includes('bass')) return 'bassist';
  if ((r.includes('drum') || r.includes('percuss')) && !r.includes('tech')) return 'drummer';
  return 'general';
}

let activeCleanup = null;

export function destroyPerformance() {
  document.body.classList.remove('strict-fs');
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
}

export function renderPerformance({ app, me, userRoles, songs, initialSongId, onExitPerformance, onSwitchProfile }) {
  destroyPerformance();

  const roleKey = `gh_role_${me.id}`;
  const songKey = `gh_song_${me.id}`;
  const fontKey = `gh_font_${me.id}`;

  const savedRole = localStorage.getItem(roleKey);
  const savedSong = localStorage.getItem(songKey);
  const savedFont = parseFloat(localStorage.getItem(fontKey));

  const state = {
    activeRole: userRoles.includes(savedRole) ? savedRole : (userRoles[0] || 'Stage View'),
    songId: (initialSongId && songs.some(s => s.id === initialSongId))
      ? initialSongId
      : (songs.some(s => s.id === savedSong) ? savedSong : (songs[0]?.id || null)),
    semitones: 0,
    accPref: 'auto',
    fontScale: Number.isFinite(savedFont) ? Math.min(1.5, Math.max(0.85, savedFont)) : 1,
    rotateDismissed: false,
    strictFullscreen: false,
    pulseOn: false
  };

  let pulseTimer = null;
  let nativeFsEntered = false;

  const stopPulse = () => {
    if (pulseTimer) {
      clearInterval(pulseTimer);
      pulseTimer = null;
    }
    state.pulseOn = false;
  };

  const startPulse = (bpm) => {
    stopPulse();
    const tempo = Number(bpm);
    if (!tempo || tempo < 20 || tempo > 400) return;
    state.pulseOn = true;
    const dot = app.querySelector('#beat-dot');
    const trigger = () => {
      if (!dot) return;
      dot.classList.remove('beat-hit');
      void dot.offsetWidth;
      dot.classList.add('beat-hit');
    };
    trigger();
    pulseTimer = setInterval(trigger, Math.round(60000 / tempo));
  };

  const enterStrictFullscreen = () => {
    state.strictFullscreen = true;
    document.body.classList.add('strict-fs');
    const el = document.documentElement;
    try {
      let req = null;
      if (el.requestFullscreen) {
        req = el.requestFullscreen({ navigationUI: 'hide' });
      } else if (el.webkitRequestFullscreen) {
        req = el.webkitRequestFullscreen();
      }
      if (req && typeof req.then === 'function') {
        req.then(() => { nativeFsEntered = true; }).catch(() => {});
      }
    } catch (_) {}
    render();
  };

  const exitStrictFullscreen = () => {
    state.strictFullscreen = false;
    nativeFsEntered = false;
    document.body.classList.remove('strict-fs');
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch?.(() => {});
      } else if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
      }
    } catch (_) {}
    render();
  };

  const isPortraitNarrow = () =>
    window.matchMedia('(orientation: portrait) and (max-width: 900px)').matches;

  const getSong = () => songs.find(s => s.id === state.songId) || null;

  function render() {
    stopPulse();
    const roleType = classifyRole(state.activeRole);
    const song = getSong();
    const songIdx = song ? songs.findIndex(s => s.id === song.id) : -1;

    const baseKey = song ? (song.performanceKey || song.originalKey || '') : '';
    const originalKey = song ? (song.originalKey || song.performanceKey || '') : '';
    const useFlats = shouldUseFlatsForKey(baseKey || originalKey, state.semitones, state.accPref);
    const currentKey = baseKey ? transposeKey(baseKey, state.semitones, state.accPref) : '—';

    const displayChords = song ? transposeText(song.chords || '', state.semitones, { mode: 'chords', useFlats }) : '';
    const displayLyrics = song ? transposeText(song.lyrics || '', state.semitones, { mode: 'lyrics', useFlats }) : '';

    const chordsHtml = renderHighlightedText(displayChords, { mode: 'chords', esc });
    const lyricsHtml = renderHighlightedText(displayLyrics, { mode: 'lyrics', esc });

    const strict = state.strictFullscreen;
    const showRotateHint = !strict && !state.rotateDismissed && LANDSCAPE_ROLES.has(roleType) && isPortraitNarrow();

    const roleSwitcher = userRoles.length > 1
      ? `<div class="perf-roles" role="tablist" aria-label="Switch instrument view">
          ${userRoles.map(r => `<button type="button" class="role-pill ${r === state.activeRole ? 'on' : ''}" data-role="${esc(r)}">${esc(r)}</button>`).join('')}
        </div>`
      : `<span class="badge ctrl perf-role-badge">${esc(state.activeRole)}</span>`;

    const songNav = songs.length
      ? `<div class="perf-song-nav">
          <button type="button" class="btn ghost icon-btn" id="prev-song" ${songIdx <= 0 ? 'disabled' : ''} aria-label="Previous song">‹</button>
          <select id="song-pick" aria-label="Select song">
            ${songs.map(s => `<option value="${esc(s.id)}" ${s.id === state.songId ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}
          </select>
          <button type="button" class="btn ghost icon-btn" id="next-song" ${songIdx < 0 || songIdx >= songs.length - 1 ? 'disabled' : ''} aria-label="Next song">›</button>
        </div>`
      : '';

    let stageHtml = '';
    if (!song) {
      stageHtml = `<div class="card perf-empty">
        <h2>No songs in your library yet</h2>
        <p class="muted">Switch to Management Mode to add songs, chords, lyrics, keys, and BPM.</p>
        <button type="button" class="btn" id="empty-to-mgmt">Go to Management Mode</button>
      </div>`;
    } else if (roleType === 'guitarist') {
      stageHtml = renderGuitarist(song, currentKey, chordsHtml, lyricsHtml);
    } else if (roleType === 'keyboardist') {
      stageHtml = renderKeyboardist(song, originalKey, currentKey, chordsHtml, lyricsHtml, state);
    } else if (roleType === 'vocalist') {
      stageHtml = renderVocalist(song, currentKey, lyricsHtml, chordsHtml);
    } else if (roleType === 'bassist') {
      stageHtml = renderBassist(song, currentKey, chordsHtml, lyricsHtml);
    } else if (roleType === 'drummer') {
      stageHtml = renderDrummer(song, currentKey, chordsHtml, lyricsHtml);
    } else {
      stageHtml = renderGeneral(song, currentKey, chordsHtml, lyricsHtml);
    }

    app.innerHTML = `
      <div class="perf-shell perf-${roleType} ${strict ? 'is-strict-fs' : ''}" style="--perf-scale:${state.fontScale}">
        ${strict ? `
          <button type="button" class="btn strict-exit-btn" id="fs-exit" aria-label="Exit full screen">✕ Exit Full</button>
        ` : `
          <header class="perf-bar">
            <div class="perf-bar-top">
              <div class="brand perf-brand">GAGAN<span>HQ</span></div>
              <div class="perf-top-actions">
                <button type="button" class="btn ghost small-btn" id="fs-toggle" aria-pressed="false" title="Enter strict full screen">
                  ⛶ Full Screen
                </button>
                <div class="mode-toggle" role="group" aria-label="App mode">
                  <button type="button" class="mode-btn" id="to-mgmt">Manage</button>
                  <button type="button" class="mode-btn on" aria-current="true">Perform</button>
                </div>
                <button type="button" class="btn ghost small-btn" id="perf-switch-user">Switch</button>
              </div>
            </div>

            <div class="perf-bar-controls">
              ${songNav}
              <div class="perf-right-group">
                ${roleSwitcher}
                <div class="font-controls" role="group" aria-label="Text size">
                  <button type="button" class="btn ghost icon-btn" id="font-down" title="Decrease text size" aria-label="Decrease text size">A-</button>
                  <button type="button" class="btn ghost icon-btn" id="font-up" title="Increase text size" aria-label="Increase text size">A+</button>
                </div>
              </div>
            </div>
          </header>
        `}

        ${showRotateHint ? `
          <div class="rotate-banner" role="status">
            <span><b>Stage Tip:</b> Rotate your device to landscape for the best ${esc(state.activeRole)} view.</span>
            <button type="button" class="x" id="dismiss-rotate" aria-label="Dismiss rotate tip">×</button>
          </div>` : ''}

        <main class="perf-stage">
          ${stageHtml}
        </main>
      </div>`;

    bindEvents(song);
  }

  function bindEvents(song) {
    app.querySelector('#to-mgmt')?.addEventListener('click', () => {
      destroyPerformance();
      onExitPerformance();
    });
    app.querySelector('#empty-to-mgmt')?.addEventListener('click', () => {
      destroyPerformance();
      onExitPerformance();
    });
    app.querySelector('#perf-switch-user')?.addEventListener('click', () => {
      destroyPerformance();
      onSwitchProfile();
    });

    app.querySelector('#fs-toggle')?.addEventListener('click', enterStrictFullscreen);
    app.querySelector('#fs-exit')?.addEventListener('click', exitStrictFullscreen);

    app.querySelector('#song-pick')?.addEventListener('change', e => {
      state.songId = e.target.value;
      state.semitones = 0;
      localStorage.setItem(songKey, state.songId);
      render();
    });

    const stepSong = delta => {
      const idx = songs.findIndex(s => s.id === state.songId);
      const next = songs[idx + delta];
      if (!next) return;
      state.songId = next.id;
      state.semitones = 0;
      localStorage.setItem(songKey, state.songId);
      render();
    };
    app.querySelector('#prev-song')?.addEventListener('click', () => stepSong(-1));
    app.querySelector('#next-song')?.addEventListener('click', () => stepSong(1));

    app.querySelectorAll('[data-role]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeRole = btn.dataset.role;
        localStorage.setItem(roleKey, state.activeRole);
        render();
      });
    });

    const setFont = delta => {
      state.fontScale = Math.round(Math.min(1.5, Math.max(0.85, state.fontScale + delta)) * 100) / 100;
      localStorage.setItem(fontKey, String(state.fontScale));
      const shell = app.querySelector('.perf-shell');
      if (shell) shell.style.setProperty('--perf-scale', String(state.fontScale));
    };
    app.querySelector('#font-down')?.addEventListener('click', () => setFont(-0.1));
    app.querySelector('#font-up')?.addEventListener('click', () => setFont(0.1));

    app.querySelector('#dismiss-rotate')?.addEventListener('click', () => {
      state.rotateDismissed = true;
      app.querySelector('.rotate-banner')?.remove();
    });

    app.querySelector('#tr-down')?.addEventListener('click', () => {
      state.semitones = state.semitones <= -11 ? 0 : state.semitones - 1;
      render();
    });
    app.querySelector('#tr-up')?.addEventListener('click', () => {
      state.semitones = state.semitones >= 11 ? 0 : state.semitones + 1;
      render();
    });
    app.querySelector('#tr-reset')?.addEventListener('click', () => {
      state.semitones = 0;
      state.accPref = 'auto';
      render();
    });
    app.querySelectorAll('[data-acc]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.accPref = btn.dataset.acc;
        render();
      });
    });

    const pulseBtn = app.querySelector('#beat-toggle');
    if (pulseBtn && song?.bpm) {
      pulseBtn.addEventListener('click', () => {
        if (state.pulseOn) {
          stopPulse();
          pulseBtn.textContent = 'Start Visual Pulse';
          pulseBtn.classList.remove('active-pulse');
        } else {
          startPulse(song.bpm);
          pulseBtn.textContent = 'Stop Visual Pulse';
          pulseBtn.classList.add('active-pulse');
        }
      });
    }
  }

  const onOrientationChange = () => render();
  const onFsChange = () => {
    const active = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    if (active) {
      nativeFsEntered = true;
      if (!state.strictFullscreen) {
        state.strictFullscreen = true;
        document.body.classList.add('strict-fs');
        render();
      }
    } else if (nativeFsEntered) {
      nativeFsEntered = false;
      if (state.strictFullscreen) {
        state.strictFullscreen = false;
        document.body.classList.remove('strict-fs');
        render();
      }
    }
  };

  window.addEventListener('orientationchange', onOrientationChange);
  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('webkitfullscreenchange', onFsChange);
  const mq = window.matchMedia('(orientation: portrait) and (max-width: 900px)');
  mq.addEventListener?.('change', onOrientationChange);

  activeCleanup = () => {
    stopPulse();
    document.body.classList.remove('strict-fs');
    try {
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch?.(() => {});
      else if (document.webkitFullscreenElement && document.webkitExitFullscreen) document.webkitExitFullscreen();
    } catch (_) {}
    window.removeEventListener('orientationchange', onOrientationChange);
    document.removeEventListener('fullscreenchange', onFsChange);
    document.removeEventListener('webkitfullscreenchange', onFsChange);
    mq.removeEventListener?.('change', onOrientationChange);
  };

  render();
}

// ---- Role-specific stage renderers ----

function metaStrip(song, currentKey) {
  return `
    <div class="perf-meta">
      <h1 class="perf-title">${esc(song.title)}</h1>
      <div class="perf-pills">
        <span class="meta-pill"><b>Key</b> ${esc(currentKey || '—')}</span>
        <span class="meta-pill"><b>BPM</b> ${esc(song.bpm || '—')}</span>
      </div>
    </div>`;
}

function renderGuitarist(song, currentKey, chordsHtml, lyricsHtml) {
  const hasChords = Boolean(song.chords && song.chords.trim());
  return `
    ${metaStrip(song, currentKey)}
    <div class="stage-grid guitar-grid ${hasChords ? '' : 'single-col'}">
      ${hasChords ? `
        <section class="card stage-pane chords-pane">
          <h3>Chords</h3>
          <div class="stage-text stage-chords">${chordsHtml}</div>
          ${song.notes?.trim() ? `<div class="stage-subnote"><h3>Notes</h3><div class="stage-note-text">${esc(song.notes)}</div></div>` : ''}
        </section>` : ''}
      <section class="card stage-pane lyrics-pane">
        <h3>Lyrics &amp; Chords</h3>
        <div class="stage-text stage-lyrics">${lyricsHtml}</div>
        ${!hasChords && song.notes?.trim() ? `<div class="stage-subnote"><h3>Notes</h3><div class="stage-note-text">${esc(song.notes)}</div></div>` : ''}
      </section>
    </div>`;
}

function renderKeyboardist(song, originalKey, currentKey, chordsHtml, lyricsHtml, state) {
  const shiftLabel = state.semitones > 0 ? `+${state.semitones}` : String(state.semitones);
  const hasChords = Boolean(song.chords && song.chords.trim());
  return `
    <div class="stage-grid keys-studio-grid">
      <div class="keys-main">
        ${metaStrip(song, currentKey)}
        <div class="keys-content">
          ${hasChords ? `
            <section class="card stage-pane chords-pane">
              <h3>Chords ${state.semitones ? `<span class="shift-tag">Transposed ${esc(shiftLabel)} st</span>` : ''}</h3>
              <div class="stage-text stage-chords">${chordsHtml}</div>
            </section>` : ''}
          <section class="card stage-pane lyrics-pane">
            <h3>Lyrics &amp; Chords</h3>
            <div class="stage-text stage-lyrics">${lyricsHtml}</div>
          </section>
        </div>
      </div>

      <aside class="card transpose-panel" aria-label="Transpose controls">
        <h3>Transpose Studio</h3>
        <div class="key-readout-grid">
          <div class="key-box">
            <span>Original Key</span>
            <b>${esc(originalKey || '—')}</b>
          </div>
          <div class="key-box current-key">
            <span>Current Key</span>
            <b>${esc(currentKey || '—')}</b>
          </div>
        </div>

        <div class="semi-display">
          <span>Semitone Shift</span>
          <strong>${esc(shiftLabel)}</strong>
        </div>

        <div class="transpose-btns">
          <button type="button" class="btn tr-btn" id="tr-down">-1 Semitone</button>
          <button type="button" class="btn tr-btn" id="tr-up">+1 Semitone</button>
        </div>

        <button type="button" class="btn ghost tr-reset" id="tr-reset" ${state.semitones === 0 && state.accPref === 'auto' ? 'disabled' : ''}>Reset to Original</button>

        <div class="acc-toggle" role="group" aria-label="Accidental spelling">
          <button type="button" class="acc-btn ${state.accPref === 'auto' ? 'on' : ''}" data-acc="auto">Auto</button>
          <button type="button" class="acc-btn ${state.accPref === 'sharp' ? 'on' : ''}" data-acc="sharp"># Sharps</button>
          <button type="button" class="acc-btn ${state.accPref === 'flat' ? 'on' : ''}" data-acc="flat">♭ Flats</button>
        </div>

        <p class="muted small tr-note">Display only. Saved song chords are never overwritten.</p>

        ${song.notes?.trim() ? `
          <div class="stage-subnote">
            <h3>Arrangement Notes</h3>
            <div class="stage-note-text">${esc(song.notes)}</div>
          </div>` : ''}
      </aside>
    </div>`;
}

function renderVocalist(song, currentKey, lyricsHtml, chordsHtml) {
  return `
    ${metaStrip(song, currentKey)}
    <div class="stage-grid vocal-grid">
      <section class="card stage-pane vocal-lyrics-pane">
        <h3>Lyrics</h3>
        <div class="stage-text vocal-lyrics">${lyricsHtml}</div>
      </section>
      ${song.notes?.trim() || song.chords?.trim() ? `
        <aside class="vocal-side">
          ${song.notes?.trim() ? `
            <section class="card stage-pane">
              <h3>Vocal Cues &amp; Notes</h3>
              <div class="stage-note-text">${esc(song.notes)}</div>
            </section>` : ''}
          ${song.chords?.trim() ? `
            <details class="card stage-pane">
              <summary class="ref-summary">Chord Reference</summary>
              <div class="stage-text stage-chords small-ref">${chordsHtml}</div>
            </details>` : ''}
        </aside>` : ''}
    </div>`;
}

function renderBassist(song, currentKey, chordsHtml, lyricsHtml) {
  return `
    ${metaStrip(song, currentKey)}
    <div class="stage-grid bass-grid">
      <section class="card stage-pane bass-chords-pane">
        <h3>Chords &amp; Root Progression</h3>
        <div class="stage-text bass-chords">${chordsHtml}</div>
        ${song.notes?.trim() ? `<div class="stage-subnote"><h3>Groove &amp; Lock Notes</h3><div class="stage-note-text">${esc(song.notes)}</div></div>` : ''}
      </section>
      <section class="card stage-pane lyrics-pane">
        <h3>Lyrics</h3>
        <div class="stage-text stage-lyrics">${lyricsHtml}</div>
      </section>
    </div>`;
}

function renderDrummer(song, currentKey, chordsHtml, lyricsHtml) {
  const sections = extractSongSections(song);
  return `
    ${metaStrip(song, currentKey)}
    <div class="stage-grid drum-grid">
      <section class="card drum-bpm-card">
        <h3>Tempo Lock</h3>
        <div class="bpm-hero">
          <span class="bpm-num">${esc(song.bpm || '—')}</span>
          <span class="bpm-unit">BPM</span>
        </div>
        <div class="beat-row">
          <span class="beat-dot" id="beat-dot" aria-hidden="true"></span>
          <button type="button" class="btn ghost" id="beat-toggle" ${song.bpm ? '' : 'disabled'}>
            ${song.bpm ? 'Start Visual Pulse' : 'No BPM Set'}
          </button>
        </div>
      </section>

      <section class="card stage-pane drum-sections-pane">
        <h3>Song Sections</h3>
        ${sections.length
          ? `<ol class="section-roadmap">${sections.map(sec => `
              <li>
                <b>${esc(sec.label)}</b>
                ${sec.preview ? `<span>${esc(sec.preview)}</span>` : ''}
              </li>`).join('')}</ol>`
          : `<p class="muted">No section headers detected yet. Add markers like <code>[Intro]</code>, <code>[Verse 1]</code>, <code>[Chorus]</code>, or <code>[Bridge]</code> in lyrics or chords to build an automatic roadmap.</p>`}
      </section>

      <section class="card stage-pane drum-cues-pane">
        <h3>Arrangement Cues &amp; Notes</h3>
        <div class="stage-note-text drum-notes">${esc(song.notes?.trim() || 'No arrangement notes added yet.')}</div>
        ${(song.lyrics?.trim() || song.chords?.trim()) ? `
          <details class="drum-ref">
            <summary class="ref-summary">Full Lyrics &amp; Chords Reference</summary>
            ${song.chords?.trim() ? `<div class="stage-text stage-chords small-ref">${chordsHtml}</div>` : ''}
            ${song.lyrics?.trim() ? `<div class="stage-text stage-lyrics small-ref">${lyricsHtml}</div>` : ''}
          </details>` : ''}
      </section>
    </div>`;
}

function renderGeneral(song, currentKey, chordsHtml, lyricsHtml) {
  return `
    ${metaStrip(song, currentKey)}
    <div class="stage-grid general-grid">
      <section class="card stage-pane chords-pane">
        <h3>Chords</h3>
        <div class="stage-text stage-chords">${chordsHtml}</div>
      </section>
      <section class="card stage-pane lyrics-pane">
        <h3>Lyrics</h3>
        <div class="stage-text stage-lyrics">${lyricsHtml}</div>
      </section>
      <section class="card stage-pane general-notes-pane">
        <h3>Notes &amp; Cues</h3>
        <div class="stage-note-text">${esc(song.notes?.trim() || 'Not added yet.')}</div>
      </section>
    </div>`;
}
