// Pure chord transposition, chord highlighting, and song-section parsing.
// Never mutates saved song data; operates strictly on display strings.

const NOTE_TO_SEMI = {
  C: 0, 'B#': 0,
  'C#': 1, Db: 1,
  D: 2,
  'D#': 3, Eb: 3,
  E: 4, Fb: 4,
  F: 5, 'E#': 5,
  'F#': 6, Gb: 6,
  G: 7,
  'G#': 8, Ab: 8,
  A: 9,
  'A#': 10, Bb: 10,
  B: 11, Cb: 11
};

const SHARP_NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NOTES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const FLAT_MAJOR_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb']);
const FLAT_MINOR_KEYS = new Set(['D', 'G', 'C', 'F', 'Bb', 'Eb', 'Ab']);

const CHORD_TOKEN_RE = /^([A-G](?:[#b♯♭])?)([^/\s]*)(?:\/([A-G](?:[#b♯♭])?))?$/;
const CHORD_SUFFIX_RE = /^(?:(?:maj|Maj|min|dim|aug|sus|M|m|\+|-|°|ø)?(?:2|4|5|6|7|9|11|13)?(?:(?:[#b♯♭](?:5|9|11|13)|add(?:2|4|6|9|11|13)|sus(?:2|4)?|maj7|Maj7|M7|dim7|aug7|alt|no3|no5|\+|-|\((?:(?:maj|Maj|min|add|sus|no|[#b♯♭])?(?:2|3|4|5|6|7|9|11|13)|alt|\+|-)+\))*))$/;
const KEY_RE = /^\s*([A-G](?:[#b♯♭])?)\s*(m|min|minor|maj|major)?\s*$/i;
const LINE_NON_CHORD_MARKERS = /^(?:N\.?C\.?|x\d+|\d+x|\|+|\/+|-+|–+|—+|,+|:+|\.+|\(\s*(?:x\d+|\d+x|opt\.?|hold|ring|stop|mute|nc)\s*\))$/i;

const normAcc = s => s.replace(/♯/g, '#').replace(/♭/g, 'b');

function transposeNote(note, semitones, useFlats) {
  const clean = normAcc(note);
  const idx = NOTE_TO_SEMI[clean];
  if (idx === undefined) return note;
  const next = ((idx + semitones) % 12 + 12) % 12;
  return (useFlats ? FLAT_NOTES : SHARP_NOTES)[next];
}

export function isValidChord(token) {
  if (!token || token.length > 22) return false;
  const m = CHORD_TOKEN_RE.exec(token);
  if (!m) return false;
  const [, root, suffix, bass] = m;
  if (NOTE_TO_SEMI[normAcc(root)] === undefined) return false;
  if (bass && NOTE_TO_SEMI[normAcc(bass)] === undefined) return false;
  return CHORD_SUFFIX_RE.test(suffix);
}

export function transposeChordToken(token, semitones, useFlats = false) {
  if (!semitones) return token;
  const m = CHORD_TOKEN_RE.exec(token);
  if (!m) return token;
  const [, root, suffix, bass] = m;
  if (!CHORD_SUFFIX_RE.test(suffix)) return token;
  const newRoot = transposeNote(root, semitones, useFlats);
  const newBass = bass ? '/' + transposeNote(bass, semitones, useFlats) : '';
  return newRoot + suffix + newBass;
}

export function shouldUseFlatsForKey(keyStr, semitones = 0, pref = 'auto') {
  if (pref === 'flat') return true;
  if (pref === 'sharp') return false;
  const m = KEY_RE.exec(keyStr || '');
  if (!m) return false;
  const rawRoot = normAcc(m[1]);
  const isMinor = /^m(in|inor)?$/i.test(m[2] || '');
  const idx = NOTE_TO_SEMI[rawRoot];
  if (idx === undefined) return rawRoot.includes('b');
  const next = ((idx + semitones) % 12 + 12) % 12;
  const flatName = FLAT_NOTES[next];
  const sharpName = SHARP_NOTES[next];
  if (isMinor) {
    if (FLAT_MINOR_KEYS.has(flatName)) return true;
    return false;
  }
  if (FLAT_MAJOR_KEYS.has(flatName)) return true;
  if (sharpName === 'C' && rawRoot.includes('b')) return true;
  return false;
}

export function transposeKey(keyStr, semitones = 0, pref = 'auto') {
  if (!keyStr || !keyStr.trim()) return '';
  const m = KEY_RE.exec(keyStr);
  if (!m) return keyStr.trim();
  const useFlats = shouldUseFlatsForKey(keyStr, semitones, pref);
  const newRoot = transposeNote(m[1], semitones, useFlats);
  const qual = m[2] || '';
  return (newRoot + (qual ? (qual.length > 2 ? ' ' + qual : qual) : '')).trim();
}

function isChordLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (/^\[[^\]]+\]$/.test(trimmed) && !isValidChord(trimmed.slice(1, -1).trim())) return false;
  const parts = trimmed.split(/\s+/);
  let chordCount = 0;
  for (const raw of parts) {
    const stripped = raw.replace(/^[([{|]+|[)\]}|,.:;!?]+$/g, '');
    if (!stripped) continue;
    if (LINE_NON_CHORD_MARKERS.test(raw) || LINE_NON_CHORD_MARKERS.test(stripped)) continue;
    if (isValidChord(stripped)) {
      chordCount++;
    } else {
      return false;
    }
  }
  if (chordCount === 1 && parts.length === 1 && /^(?:A|Am)$/.test(parts[0])) return false;
  return chordCount > 0;
}

function transformLineTokens(line, fn) {
  return line.replace(/([A-G](?:[#b♯♭])?[^\s|[\]().,:;!?]*)/g, match => {
    return isValidChord(match) ? fn(match) : match;
  });
}

function transformBracketedChords(line, fn) {
  return line.replace(/\[([^\]]+)\]/g, (full, inner) => {
    const trimmed = inner.trim();
    if (!isValidChord(trimmed)) return full;
    return `[${fn(trimmed)}]`;
  });
}

export function transposeText(text, semitones = 0, { mode = 'chords', useFlats = false } = {}) {
  if (!text || !semitones) return text || '';
  const fn = tok => transposeChordToken(tok, semitones, useFlats);
  return String(text).split('\n').map(line => {
    if (mode === 'chords') {
      const hasBrackets = /\[[^\]]+\]/.test(line);
      const out = hasBrackets ? transformBracketedChords(line, fn) : line;
      return out.replace(/(\[[^\]]+\])|([A-G](?:[#b♯♭])?[^\s|[\]().,:;!?]*)/g, (full, bracket, tok) => {
        if (bracket) return bracket;
        return isValidChord(tok) ? fn(tok) : tok;
      });
    }
    if (/\[[^\]]+\]/.test(line)) {
      const out = transformBracketedChords(line, fn);
      const outside = out.replace(/\[[^\]]+\]/g, ' ').trim();
      if (outside && isChordLine(outside)) {
        return out.replace(/(\[[^\]]+\])|([A-G](?:[#b♯♭])?[^\s|[\]().,:;!?]*)/g, (full, bracket, tok) => {
          if (bracket) return bracket;
          return isValidChord(tok) ? fn(tok) : tok;
        });
      }
      return out;
    }
    return isChordLine(line) ? transformLineTokens(line, fn) : line;
  }).join('\n');
}

export function renderHighlightedText(text, { mode = 'chords', esc }) {
  if (!text || !text.trim()) return '<span class="muted">Not added yet.</span>';
  const wrapChord = tok => `<span class="chord-tok">${esc(tok)}</span>`;
  return String(text).split('\n').map(line => {
    const trimmed = line.trim();
    if (/^\[[^\]]+\]$/.test(trimmed) && !isValidChord(trimmed.slice(1, -1).trim())) {
      return `<span class="sec-hdr">${esc(line)}</span>`;
    }
    if (mode === 'chords') {
      const tokens = line.split(/(\[[^\]]+\]|[A-G](?:[#b♯♭])?[^\s|[\]().,:;!?]*)/g);
      return tokens.map(part => {
        if (!part) return '';
        if (part.startsWith('[') && part.endsWith(']')) {
          const inner = part.slice(1, -1).trim();
          return isValidChord(inner) ? `[${wrapChord(inner)}]` : `<span class="sec-hdr">${esc(part)}</span>`;
        }
        return isValidChord(part) ? wrapChord(part) : esc(part);
      }).join('');
    }
    if (isChordLine(line)) {
      const tokens = line.split(/([A-G](?:[#b♯♭])?[^\s|[\]().,:;!?]*)/g);
      return `<span class="chord-line">${tokens.map(p => (p && isValidChord(p) ? wrapChord(p) : esc(p))).join('')}</span>`;
    }
    if (/\[[^\]]+\]/.test(line)) {
      const tokens = line.split(/(\[[^\]]+\])/g);
      return tokens.map(part => {
        if (part.startsWith('[') && part.endsWith(']')) {
          const inner = part.slice(1, -1).trim();
          return isValidChord(inner) ? `<span class="inline-chord">${esc(inner)}</span>` : `<span class="sec-hdr">${esc(part)}</span>`;
        }
        return esc(part);
      }).join('');
    }
    return esc(line);
  }).join('\n');
}

const SECTION_KEYWORDS = /^(?:\[([^\]]+)\]|((?:intro|verse|pre-?chorus|chorus|post-?chorus|bridge|solo|guitar solo|drum solo|key(?:board)? solo|interlude|breakdown|drop|hook|outro|ending|coda|tag|refrain|instrumental|turnaround|vamp|build(?:-?up)?)(?:\s*\d*[a-z]?)?)\s*(?::|-|–|—)?\s*(.*))$/i;

export function extractSongSections(song) {
  const sections = [];
  const seen = new Set();

  const scan = (text, source) => {
    if (!text) return;
    const lines = String(text).split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const m = SECTION_KEYWORDS.exec(line);
      if (!m) continue;
      const bracketed = m[1]?.trim();
      if (bracketed && isValidChord(bracketed)) continue;
      const label = (bracketed || m[2] || '').trim();
      if (!label) continue;
      const inlineNote = (m[3] || '').trim();
      let preview = inlineNote;
      if (!preview) {
        for (let j = i + 1; j < lines.length; j++) {
          const next = lines[j].trim();
          if (!next) continue;
          if (SECTION_KEYWORDS.test(next)) break;
          preview = next.slice(0, 72);
          break;
        }
      }
      const dedupeKey = `${label.toLowerCase()}::${preview.toLowerCase()}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      sections.push({ label, preview, source });
    }
  };

  scan(song.lyrics, 'lyrics');
  if (!sections.length) scan(song.chords, 'chords');
  if (!sections.length) scan(song.notes, 'notes');
  return sections;
}
