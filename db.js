// GAGAN HQ local database (IndexedDB). The only file that touches IndexedDB.
const NAME = 'gagan-hq', VERSION = 1;
export const STORES = { profiles: 'id', roles: 'id', member_roles: 'id', songs: 'id', setlists: 'id', setlist_songs: 'id',
  events: 'id', announcements: 'id', tasks: 'id', personal_notes: 'id', activity_logs: 'id', settings: 'key' };
const INDEXES = { member_roles: ['profileId', 'roleId'], setlist_songs: ['setlistId'], personal_notes: ['profileId'] };
const REQUIRED = { profiles: ['displayName'], roles: ['name'], songs: ['title'], setlists: ['name'], events: ['title', 'startsAt'],
  announcements: ['title'], tasks: ['title'], personal_notes: ['text'], activity_logs: ['text'] };
const ROLES = {
  musical: 'Lead Singer,Vocalist,Guitarist,Bassist,Drummer,Percussionist,Keyboardist,Pianist,Violinist',
  technical: 'Sound Engineer,Audio Engineer,Drum Technician,Guitar Technician,Lighting Technician,Stage Manager,Stage Technician,Music Producer,Recording Engineer,Road Manager' };

const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const done = t => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error); });

let opened;
export const open = () => opened ||= new Promise((res, rej) => {
  const r = indexedDB.open(NAME, VERSION);
  r.onupgradeneeded = e => {
    // Version 1: create every store and seed default roles. For future versions add `if (e.oldVersion < 2) { ... }`
    // blocks here; never drop or clear stores, so existing data is kept.
    if (e.oldVersion < 1) {
      for (const [s, key] of Object.entries(STORES)) {
        const o = r.result.createObjectStore(s, { keyPath: key });
        (INDEXES[s] || []).forEach(i => o.createIndex(i, i));
      }
      const t = Date.now();
      for (const [category, list] of Object.entries(ROLES)) for (const name of list.split(','))
        r.transaction.objectStore('roles').put({ id: crypto.randomUUID(), name, category, createdAt: t, updatedAt: t });
    }
  };
  r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); res(r.result); };
  r.onerror = () => { opened = null; rej(r.error); };
  r.onblocked = () => rej(new Error('Close other GAGAN HQ tabs, then reload.'));
});

const store = async (n, mode = 'readonly') => (await open()).transaction(n, mode).objectStore(n);
export const all = async n => req((await store(n)).getAll());
export const get = async (n, id) => req((await store(n)).get(id));
export const del = async (n, id) => req((await store(n, 'readwrite')).delete(id));

// Create or update one record. Adds id and timestamps, and checks required text fields.
export async function put(name, rec) {
  for (const f of REQUIRED[name] || [])
    if (typeof rec[f] !== 'string' || !rec[f].trim()) throw new Error(`${name}: "${f}" is required.`);
  const t = Date.now(), out = { ...rec, id: rec.id || crypto.randomUUID(), createdAt: rec.createdAt || t, updatedAt: t };
  await req((await store(name, 'readwrite')).put(out));
  return out;
}

export const getSetting = async k => (await get('settings', k))?.value;
export const setSetting = async (key, value) => req((await store('settings', 'readwrite')).put({ key, value }));
export const log = (actor, text) => put('activity_logs', { actor, text });

// Replace a member's roles in one transaction.
export const setRoles = (profileId, roleIds) => open().then(d => {
  const t = d.transaction('member_roles', 'readwrite'), o = t.objectStore('member_roles');
  o.index('profileId').getAllKeys(profileId).onsuccess = e => {
    e.target.result.forEach(k => o.delete(k));
    const n = Date.now();
    roleIds.forEach(roleId => o.put({ id: crypto.randomUUID(), profileId, roleId, createdAt: n, updatedAt: n }));
  };
  return done(t);
});

// Delete a record plus the records that point at it, in one transaction.
const cascade = (name, id, links) => open().then(d => {
  const t = d.transaction([name, ...links.map(l => l[0])], 'readwrite');
  t.objectStore(name).delete(id);
  for (const [s, idx] of links) {
    const o = t.objectStore(s);
    o.index(idx).getAllKeys(id).onsuccess = e => e.target.result.forEach(k => o.delete(k));
  }
  return done(t);
});
export const removeProfile = id => cascade('profiles', id, [['member_roles', 'profileId'], ['personal_notes', 'profileId']]);
export const deleteRole = id => cascade('roles', id, [['member_roles', 'roleId']]);

// Backup helpers
export async function dump() {
  const out = {};
  for (const n of Object.keys(STORES)) out[n] = await all(n);
  return out;
}
export function validateBackup(d) {
  if (d?.app !== 'gagan-hq' || d.version !== 1 || typeof d.stores !== 'object' || !d.stores) throw new Error('This is not a GAGAN HQ backup file.');
  for (const [n, key] of Object.entries(STORES)) {
    const rows = d.stores[n] ?? [];
    if (!Array.isArray(rows) || rows.some(r => !r || typeof r[key] !== 'string')) throw new Error(`Backup is damaged: invalid "${n}" data.`);
  }
  return Object.fromEntries(Object.keys(STORES).map(n => [n, d.stores[n] ?? []]));
}
// Replaces everything in a single transaction: if anything fails, existing data is untouched.
export const replaceAll = data => open().then(d => {
  const names = Object.keys(STORES), t = d.transaction(names, 'readwrite');
  for (const n of names) { const o = t.objectStore(n); o.clear(); (data[n] || []).forEach(r => o.put(r)); }
  return done(t);
});
