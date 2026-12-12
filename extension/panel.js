const { h } = MT;
let state = { emails: [], settings: {} };
let filter = 'all';
let openId = null;
let confirmDeleteAll = false;

const FILTERS = [['all', 'All'], ['opened', 'Opened'], ['unopened', 'Not opened'], ['clicked', 'Clicked']];
const $ = (id) => document.getElementById(id);

function renderFilters() {
  $('filters').replaceChildren(...FILTERS.map(([k, label]) =>
    h('button', { class: 'chip' + (filter === k ? ' on' : ''), onclick: () => { filter = k; renderFilters(); renderList(); } }, label)));
}

function renderMetrics() {
  const e = state.emails;
  const opened = e.filter((x) => x.opens > 0).length;
  $('metrics').replaceChildren(
    h('div', { class: 'metric' }, h('span', { class: 'muted small' }, 'Tracked'), h('b', null, e.length)),
    h('div', { class: 'metric' }, h('span', { class: 'muted small' }, 'Open rate'), h('b', null, e.length ? Math.round((opened / e.length) * 100) + '%' : '–')),
    h('div', { class: 'metric' }, h('span', { class: 'muted small' }, 'Clicks'), h('b', null, e.reduce((a, x) => a + Number(x.clicks || 0), 0))));
}

async function deleteEmail(e, btn) {
  if (btn.dataset.armed !== '1') { btn.dataset.armed = '1'; btn.textContent = 'Tap again to delete'; return; }
  btn.disabled = true;
  const r = await MT.send({ type: 'account', action: 'delete_email', body: { id: e.id } });
  if (r && r.ok) { openId = null; await load(true); } else { btn.disabled = false; btn.textContent = "Couldn't delete. Try again"; }
}

function renderList() {
  const q = $('q').value.trim().toLowerCase();
  const rows = state.emails.filter((e) => {
    if (filter === 'opened' && !e.opens) return false;
    if (filter === 'unopened' && e.opens) return false;
    if (filter === 'clicked' && !e.clicks) return false;
    if (!q) return true;
    return [e.subject, ...(e.recipients || []).flatMap((r) => [r.name, r.email])].join(' ').toLowerCase().includes(q);
  });
  if (!rows.length) {
    $('list').replaceChildren(h('div', { class: 'empty' }, state.emails.length ? 'Nothing matches.' : 'No tracked emails yet. Write one in Gmail with Track on, and it appears here.'));
    return;
  }
  $('list').replaceChildren(...rows.map((e) => {
    const st = e.tracking_blocked ? { text: 'Opted out', cls: '' } : MT.status(e);
    let detail = null;
    if (openId === e.id) {
      const del = h('button', { class: 'danger', style: 'margin-top:8px' }, 'Delete this email');
      del.addEventListener('click', (ev) => { ev.stopPropagation(); deleteEmail(e, del); });
      detail = h('div', null, MT.detail(e),
        e.tracking_blocked ? h('div', { class: 'small muted', style: 'margin-top:6px' }, 'A recipient opted out of tracking, so opens and clicks for this email are not recorded.') : null,
        del);
    }
    const item = h('div', { class: 'item' },
      h('div', { class: 'row spread' }, h('span', { class: 'who' }, MT.who(e)), h('span', { class: 'status ' + st.cls }, st.text)),
      h('div', { class: 'row spread' }, h('span', { class: 'subj' }, e.subject || '(no subject)'), h('span', { class: 'muted small', style: 'flex:none' }, MT.when(e.sent_at))),
      detail);
    item.addEventListener('click', (ev) => {
      if (ev.target.closest('.detail') || ev.target.closest('button')) return;
      openId = openId === e.id ? null : e.id;
      renderList();
    });
    return item;
  }));
}

function renderSettings() {
  for (const k of ['trackDefault', 'trackLinks', 'alerts', 'addNotice']) $('s-' + k).checked = !!state.settings[k];
  $('setupNotice').style.display = state.server ? 'none' : 'block';
  $('server').textContent = state.server ? 'Server: ' + state.server : 'Not connected to a server.';
  const google = state.auth === 'google';
  $('keyBox').style.display = google ? 'none' : 'block';
  $('mobileKey').style.display = google || !state.server ? 'none' : 'block';
  $('mobileGoogle').style.display = google && state.server ? 'block' : 'none';
  $('googleRow').replaceChildren();
  if (google) {
    const out = h('button', null, 'Sign out of Google');
    out.addEventListener('click', async () => { await MT.send({ type: 'googleSignOut' }); load(true); });
    $('googleRow').append('Signed in with Google' + (state.googleEmail ? ' as ' + state.googleEmail : '') + '. ', out);
  } else if (state.server) {
    const g = h('button', null, 'Sign in with Google instead');
    g.addEventListener('click', () => MT.send({ type: 'openSetup' }));
    $('googleRow').append(g);
  }
  $('key').textContent = state.key || '';
  if (state.server) {
    const link = `${state.server}/app/` + (google ? '' : `#k=${state.key}`);
    $('appLink').href = link; $('appLink').textContent = state.server.replace(/^https:\/\//, '') + '/app';
    if (!google) {
      const img = $('qr');
      if (img.dataset.for !== link) {
        const qr = qrcode(0, 'M'); qr.addData(link); qr.make();
        img.src = qr.createDataURL(4, 2); img.dataset.for = link;
      }
    }
  }
  $('sync').textContent = state.lastError && state.lastError !== 'not-configured'
    ? `Couldn't sync: ${state.lastError === 'signed-out' ? 'please sign in again' : state.lastError}`
    : state.lastSync ? 'Synced ' + MT.when(state.lastSync) : '';
}

async function loadPrivacy() {
  if (!state.server) return;
  const r = await MT.send({ type: 'account', action: 'settings' });
  if (r && r.ok && r.data) {
    $('p-location').checked = !!r.data.collect_location;
    const sel = $('p-retention');
    const v = String(r.data.retention_days);
    if (![...sel.options].some((o) => o.value === v)) sel.append(h('option', { value: v }, v + ' days'));
    sel.value = v;
  }
}

async function savePrivacy(body, msg) {
  $('privacyMsg').textContent = 'Saving…';
  const r = await MT.send({ type: 'account', action: 'settings', body });
  $('privacyMsg').textContent = r && r.ok ? msg : "Couldn't save. Try again.";
  load(true);
}

async function load(refresh) {
  if (refresh) await MT.send({ type: 'refresh' });
  state = await MT.send({ type: 'state' });
  renderMetrics(); renderList(); renderSettings();
}

$('q').addEventListener('input', renderList);
$('refresh').addEventListener('click', () => load(true));
$('openSetup').addEventListener('click', () => MT.send({ type: 'openSetup' }));
$('changeServer').addEventListener('click', () => MT.send({ type: 'openSetup' }));
for (const k of ['trackDefault', 'trackLinks', 'alerts', 'addNotice']) {
  $('s-' + k).addEventListener('change', (e) => MT.send({ type: 'settings', settings: { [k]: e.target.checked } }));
}
$('p-location').addEventListener('change', (e) => savePrivacy({ collect_location: e.target.checked },
  e.target.checked ? 'City and country will be recorded for new opens.' : 'Location is off, and stored cities and countries were erased.'));
$('p-retention').addEventListener('change', (e) => savePrivacy({ retention_days: parseInt(e.target.value, 10) }, 'Saved. Older data was removed.'));
$('export').addEventListener('click', async () => {
  $('privacyMsg').textContent = 'Preparing…';
  const r = await MT.send({ type: 'account', action: 'export' });
  if (!r || !r.ok) { $('privacyMsg').textContent = "Couldn't export. Try again."; return; }
  const url = URL.createObjectURL(new Blob([JSON.stringify(r.data, null, 2)], { type: 'application/json' }));
  const a = h('a', { href: url, download: 'mail-tracker-export.json' });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  $('privacyMsg').textContent = 'Downloaded.';
});
$('deleteAll').addEventListener('click', async (e) => {
  if (!confirmDeleteAll) {
    confirmDeleteAll = true;
    e.target.textContent = 'Click again to erase everything';
    $('privacyMsg').textContent = 'This permanently deletes all your tracked emails, opens, clicks and phone alert devices on your server.';
    return;
  }
  e.target.disabled = true;
  const r = await MT.send({ type: 'account', action: 'delete_all', body: {} });
  confirmDeleteAll = false;
  e.target.disabled = false;
  e.target.textContent = 'Delete all my data';
  $('privacyMsg').textContent = r && r.ok ? 'All your data was deleted.' : "Couldn't delete. Try again.";
  load(true);
});
$('copy').addEventListener('click', async (e) => {
  await navigator.clipboard.writeText(state.key);
  e.target.textContent = 'Copied';
  setTimeout(() => (e.target.textContent = 'Copy key'), 1500);
});
$('copyLink').addEventListener('click', async (e) => {
  await navigator.clipboard.writeText(`${state.server}/app/#k=${state.key}`);
  e.target.textContent = 'Copied';
  setTimeout(() => (e.target.textContent = 'Copy link'), 1500);
});
$('import').addEventListener('click', () => { $('importBox').style.display = 'block'; });
$('newKey').addEventListener('input', () => { $('keyErr').textContent = ''; });
$('saveKey').addEventListener('click', async () => {
  const r = await MT.send({ type: 'setKey', key: $('newKey').value.trim() });
  if (!r || !r.ok) { $('keyErr').textContent = (r && r.error) || 'Enter a valid key.'; return; }
  $('importBox').style.display = 'none';
  load(false);
});

chrome.storage.onChanged.addListener((c) => { if (c.emails || c.settings || c.server || c.auth) load(false); });
setInterval(() => renderList(), 60000);
renderFilters();
load(false).then(() => { loadPrivacy(); load(true); });
