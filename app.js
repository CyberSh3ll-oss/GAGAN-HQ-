const C = window.GAGAN_CONFIG || {}, app = document.getElementById('app');
const $ = s => document.querySelector(s), view = h => ($('#view').innerHTML = h);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const PERMS = ['submit_songs','upload_files','edit_library','manage_setlists','manage_events'];
const MIME = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const BRAND = '<div class="brand">GAGAN<span>HQ</span></div>';
let sb, me, resetting = /type=recovery/.test(location.hash);

const roleNames = p => (p.member_roles || []).map(m => m.roles?.name).filter(Boolean);
const avatar = (p, s) => p.avatar_url ? `<img class="av s${s}" src="${esc(p.avatar_url)}" alt="">`
  : `<div class="av s${s}">${esc((p.full_name || p.email || '?')[0].toUpperCase())}</div>`;
function msg(t, ok) { const m = $('#msg'); if (m) { m.textContent = t; m.className = 'msg ' + (ok ? 'ok' : 'err'); } }
function card(title, inner, onSubmit) {
  app.innerHTML = `<div class="center"><form class="card auth" id="f">${BRAND}<h2>${title}</h2>${inner}<p class="msg" id="msg"></p></form></div>`;
  $('#f').onsubmit = e => { e.preventDefault(); onSubmit(Object.fromEntries(new FormData(e.target))); };
}

if (!C.SUPABASE_URL || !C.SUPABASE_ANON_KEY) {
  app.innerHTML = `<div class="center"><div class="card auth">${BRAND}<h2>Demo mode — not connected</h2><p class="muted">Add your Supabase URL and anon key to config.js (see README.md).</p></div></div>`;
} else {
  sb = supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);
  sb.auth.onAuthStateChange(() => setTimeout(route, 0));
  addEventListener('hashchange', route);
}

async function route() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return viewAuth();
  if (resetting) return viewReset();
  const { data: p } = await sb.from('profiles').select('*, member_roles(roles(id,name))').eq('id', session.user.id).maybeSingle();
  if (!p || p.status !== 'active') {
    card(p ? 'Account suspended' : 'No access', '<p class="muted">Contact the Controller.</p><button class="btn ghost">Log out</button>', () => sb.auth.signOut());
    return;
  }
  me = p;
  const page = location.hash.slice(1);
  shell(page);
  ({ profile: viewProfile, admin: me.is_controller ? viewAdmin : viewDash }[page] || viewDash)();
}

function viewAuth(mode = 'login') {
  const t = { login: 'Sign in', signup: 'Create account', forgot: 'Reset password' }[mode];
  card(t, `${mode === 'signup' ? '<input name="name" placeholder="Full name" maxlength="80" required>' : ''}
    <input name="email" type="email" placeholder="Email" autocomplete="email" required>
    ${mode !== 'forgot' ? '<input name="pw" type="password" placeholder="Password (min 8)" minlength="8" required>' : ''}
    <button class="btn">${t}</button>
    <div class="row">${mode === 'login' ? '<a data-m="signup">Create account</a><a data-m="forgot">Forgot password?</a>' : '<a data-m="login">Back to sign in</a>'}</div>`, async f => {
    let r;
    if (mode === 'login') r = await sb.auth.signInWithPassword({ email: f.email, password: f.pw });
    else if (mode === 'signup') r = await sb.auth.signUp({ email: f.email, password: f.pw, options: { data: { full_name: f.name } } });
    else r = await sb.auth.resetPasswordForEmail(f.email, { redirectTo: location.origin + location.pathname });
    if (r.error) return msg(r.error.message);
    if (mode === 'signup' && !r.data.session) msg('Check your email to confirm your account.', true);
    if (mode === 'forgot') msg('Check your email for the reset link.', true);
  });
  app.querySelectorAll('[data-m]').forEach(a => a.onclick = () => viewAuth(a.dataset.m));
}

function viewReset() {
  card('Set new password', '<input name="pw" type="password" placeholder="New password (min 8)" minlength="8" required><button class="btn">Save</button>', async f => {
    resetting = false; history.replaceState(null, '', location.pathname);
    const { error } = await sb.auth.updateUser({ password: f.pw });
    if (error) { resetting = true; msg(error.message); }
  });
}

function shell(page) {
  const nav = [['dashboard','Dashboard'],['profile','My Profile'], ...(me.is_controller ? [['admin','Controller Hub']] : [])];
  app.innerHTML = `<div class="layout"><aside class="side">${BRAND}<nav>${nav.map(([k,l]) =>
    `<a href="#${k}" class="${k === (page || 'dashboard') ? 'on' : ''}">${l}</a>`).join('')}<button class="link" id="out">Log out</button></nav></aside><main id="view"></main></div>`;
  $('#out').onclick = () => sb.auth.signOut();
}

function viewDash() {
  const roles = roleNames(me);
  view(`<header class="card hero">${avatar(me, 64)}<div><h1>${esc(me.full_name || me.email)}</h1><div class="chips">${
    roles.map(r => `<span class="chip">${esc(r)}</span>`).join('') || '<span class="muted">No roles assigned yet</span>'}</div></div></header>
  <div class="grid">${[['Upcoming events',4],['Announcements',4],['My songs',2],['My notes',2],['My tasks',5]].map(([t,p]) =>
    `<section class="card"><h3>${t}</h3><p class="muted">Arrives in Phase ${p}.</p></section>`).join('')}</div>`);
}

function viewProfile() {
  view(`<h1>My Profile</h1><form class="card form" id="pf">${avatar(me, 80)}
  <label>Profile picture (PNG/JPG/WebP, max 2 MB)<input type="file" name="pic" accept="image/png,image/jpeg,image/webp"></label>
  <label>Full name<input name="full_name" value="${esc(me.full_name)}" maxlength="80" required></label>
  <label>Bio<textarea name="bio" rows="3" maxlength="500">${esc(me.bio)}</textarea></label>
  <p class="muted">${esc(me.email)} · ${esc(roleNames(me).join(', ') || 'No roles')}</p>
  <button class="btn">Save</button><p class="msg" id="msg"></p></form>`);
  $('#pf').onsubmit = async e => {
    e.preventDefault(); const fd = new FormData(e.target), file = fd.get('pic');
    const upd = { full_name: fd.get('full_name').trim(), bio: fd.get('bio') };
    if (file && file.size) {
      if (!MIME[file.type] || file.size > 2097152) return msg('PNG/JPG/WebP under 2 MB only.');
      const path = `${me.id}/${Date.now()}.${MIME[file.type]}`;
      const { error } = await sb.storage.from('avatars').upload(path, file, { contentType: file.type });
      if (error) return msg(error.message);
      upd.avatar_url = sb.storage.from('avatars').getPublicUrl(path).data.publicUrl;
    }
    const { error } = await sb.from('profiles').update(upd).eq('id', me.id);
    error ? msg(error.message) : route();
  };
}

async function act(q) { const { error } = await q; if (error) alert(error.message); viewAdmin(); }

async function viewAdmin() {
  const [{ data: ps = [] }, { data: rs = [] }] = await Promise.all([
    sb.from('profiles').select('*, member_roles(role_id)').order('created_at'),
    sb.from('roles').select('*').order('category').order('name')]);
  const row = p => { const has = new Set(p.member_roles.map(m => m.role_id)), self = p.id === me.id; return `
  <details class="member" data-id="${p.id}"><summary>${avatar(p, 36)}<div><b>${esc(p.full_name || p.email)}</b><small>${esc(p.email)}</small></div>
  <span class="badge ${p.status}">${p.status}</span>${p.is_controller ? '<span class="badge ctrl">controller</span>' : ''}</summary>
  <div class="edit"><label>Name<input name="full_name" value="${esc(p.full_name)}" maxlength="80"></label>
  <h4>Roles</h4><div class="checks">${rs.map(r => `<label><input type="checkbox" name="role" value="${r.id}" ${has.has(r.id) ? 'checked' : ''}>${esc(r.name)}</label>`).join('')}</div>
  ${self ? '' : `<h4>Permissions</h4><div class="checks">${PERMS.map(k => `<label><input type="checkbox" name="perm" value="${k}" ${p.permissions.includes(k) ? 'checked' : ''}>${k.replace(/_/g, ' ')}</label>`).join('')}
  <label><input type="checkbox" name="ctrl" ${p.is_controller ? 'checked' : ''}>Controller</label></div>`}
  <div class="row"><button class="btn" data-a="save">Save</button>${self ? '' : `<span>
  <button class="btn ghost" data-a="${p.status === 'active' ? 'suspended' : 'active'}">${p.status === 'active' ? 'Suspend' : 'Activate'}</button>
  <button class="btn danger" data-a="remove">Remove</button></span>`}</div></div></details>`; };
  view(`<h1>Controller Hub</h1>
  <div class="stats">${[['Members', ps.length],['Suspended', ps.filter(p => p.status === 'suspended').length],['Roles', rs.length]]
    .map(([l,n]) => `<div class="card stat"><b>${n}</b><span>${l}</span></div>`).join('')}</div>
  <section class="card"><h3>Members</h3><div class="list">${ps.map(row).join('')}</div></section>
  <section class="card"><h3>Roles</h3><form id="rf" class="inline"><input name="name" placeholder="New custom role" maxlength="40" required>
  <select name="category"><option value="custom">Custom</option><option value="musical">Musical</option><option value="technical">Technical</option></select>
  <button class="btn">Add role</button></form><div class="chips">${rs.map(r =>
    `<span class="chip">${esc(r.name)}<button class="x" data-delrole="${r.id}" title="Delete role">×</button></span>`).join('')}</div></section>`);

  $('#rf').onsubmit = e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); act(sb.from('roles').insert({ name: f.name.trim(), category: f.category })); };
  $('#view').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.delrole) return confirm('Delete this role from everyone?') && act(sb.from('roles').delete().eq('id', b.dataset.delrole));
    const d = b.closest('details.member'), a = b.dataset.a; if (!d || !a) return;
    const id = d.dataset.id;
    if (a === 'remove') return confirm('Remove this member?') && act(sb.from('profiles').delete().eq('id', id));
    if (a !== 'save') return act(sb.from('profiles').update({ status: a }).eq('id', id));
    const q = n => [...d.querySelectorAll(`[name=${n}]:checked`)].map(i => i.value), roles = q('role'), c = d.querySelector('[name=ctrl]');
    const upd = { full_name: d.querySelector('[name=full_name]').value.trim() };
    if (c) Object.assign(upd, { permissions: q('perm'), is_controller: c.checked });
    for (const r of [sb.from('profiles').update(upd).eq('id', id), sb.from('member_roles').delete().eq('member_id', id),
      roles.length && sb.from('member_roles').insert(roles.map(role_id => ({ member_id: id, role_id })))]) {
      if (!r) continue; const { error } = await r; if (error) return alert(error.message);
    }
    id === me.id ? route() : viewAdmin();
  };
}
