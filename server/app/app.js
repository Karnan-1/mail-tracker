(() => {
  const KEY_STORE = 'mt-key';
  const GOOGLE_STORE = 'mt-google';
  const COFFEE = 'https://buymeacoffee.com/madebygoutham';
  const NAME_STORE = 'mt-device';
  const root = document.getElementById('root');
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  const state = { key: null, google: null, config: null, emails: [], filter: 'all', q: '', sel: null, view: 'main', loading: false, lastSync: null, error: null };
  try { state.google = JSON.parse(localStorage.getItem(GOOGLE_STORE) || 'null'); } catch { state.google = null; }
  const signedIn = () => !!(state.key || (state.google && state.google.refresh_token));

  // ---------- tiny helpers (all data goes through textContent) ----------
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'html') e.innerHTML = v; // only used for static icons below
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : String(c));
    return e;
  }
  const ICON = {
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8.1 8.1 0 0 0-15.5-2m-.5-4v4h4"/><path d="M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 4.3c.4-1.8 3-1.8 3.4 0a1.7 1.7 0 0 0 2.6 1.1c1.5-.9 3.3.8 2.4 2.4a1.7 1.7 0 0 0 1 2.5c1.8.4 1.8 3 0 3.4a1.7 1.7 0 0 0-1 2.6c.9 1.5-.9 3.3-2.4 2.4a1.7 1.7 0 0 0-2.6 1c-.4 1.8-3 1.8-3.4 0a1.7 1.7 0 0 0-2.6-1c-1.5.9-3.3-.9-2.4-2.4a1.7 1.7 0 0 0-1-2.6c-1.8-.4-1.8-3 0-3.4a1.7 1.7 0 0 0 1-2.5c-.9-1.6.9-3.3 2.4-2.4a1.7 1.7 0 0 0 2.6-1.1z"/><circle cx="12" cy="12" r="3"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  };
  const iconBtn = (name, label, onclick, extra) => h('button', { class: 'icon-btn ' + (extra || ''), 'aria-label': label, title: label, onclick, html: ICON[name] });

  function when(iso) {
    if (!iso) return '';
    const d = new Date(iso), now = new Date(), mins = Math.round((now - d) / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return mins + 'm ago';
    const t = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return t;
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return 'Yesterday ' + t;
    return d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ', ' + t;
  }
  const who = (e) => {
    const r = (e.recipients || [])[0];
    if (!r) return '(no recipient)';
    return (r.name && r.name !== r.email ? r.name : r.email) + (e.recipients.length > 1 ? ` +${e.recipients.length - 1}` : '');
  };
  const status = (e) => e.clicks ? { t: 'Clicked', c: 'click' } : e.opens ? { t: e.opens > 1 ? `Opened ${e.opens}×` : 'Opened', c: 'open' } : { t: 'Not opened', c: '' };
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'a link'; } };
  const where = (ev) => [ev.device, [ev.city, ev.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ');

  // ---------- API ----------
  async function loadConfig() {
    if (state.config) return state.config;
    try { state.config = await (await fetch('/api/account?action=config', { cache: 'no-store' })).json(); } catch { state.config = {}; }
    return state.config;
  }
  async function googleToken() {
    const g = state.google;
    if (!g) return null;
    if (g.expires_at && Date.now() < g.expires_at - 60000) return g.access_token;
    const cfg = await loadConfig();
    if (!cfg.google) return null;
    const r = await fetch(`${cfg.google.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST', headers: { apikey: cfg.google.anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: g.refresh_token }),
    });
    if (!r.ok) { state.google = null; localStorage.removeItem(GOOGLE_STORE); throw new Error('key'); }
    const d = await r.json();
    state.google = { ...g, access_token: d.access_token, refresh_token: d.refresh_token || g.refresh_token, expires_at: Date.now() + (d.expires_in || 3600) * 1000 };
    localStorage.setItem(GOOGLE_STORE, JSON.stringify(state.google));
    return state.google.access_token;
  }
  async function authHeader() {
    if (state.key) return { 'x-mt-key': state.key };
    const t = await googleToken();
    return t ? { Authorization: 'Bearer ' + t } : {};
  }
  async function googleSignIn() {
    const cfg = await loadConfig();
    if (!cfg.google) return;
    location.href = `${cfg.google.supabaseUrl}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(location.origin + '/app/')}`;
  }

  async function api(path, opts = {}) {
    const r = await fetch(path, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store',
    });
    if (r.status === 401) throw new Error('key');
    if (!r.ok) throw new Error('Server error ' + r.status);
    return r.json();
  }

  async function load() {
    if (!signedIn() || state.loading) return;
    state.loading = true; paintTopbar();
    try {
      const { emails } = await api('/api/list');
      state.emails = emails || [];
      state.lastSync = new Date().toISOString();
      state.error = null;
    } catch (e) {
      state.error = navigator.onLine ? e.message : "You're offline";
    }
    state.loading = false;
    if (state.view !== 'settings' || state.error === 'key') render();
  }

  // ---------- routing ----------
  function readHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    if (p.get('access_token') && p.get('refresh_token')) {
      let email = null;
      try { email = JSON.parse(atob(p.get('access_token').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email; } catch {}
      state.google = { access_token: p.get('access_token'), refresh_token: p.get('refresh_token'), expires_at: Date.now() + (parseInt(p.get('expires_in'), 10) || 3600) * 1000, email };
      localStorage.setItem(GOOGLE_STORE, JSON.stringify(state.google));
      localStorage.removeItem(KEY_STORE); state.key = null;
      history.replaceState(null, '', location.pathname);
      state.sel = null; state.view = 'main';
      return;
    }
    const k = p.get('k');
    if (k && /^[0-9a-f]{64}$/i.test(k)) { localStorage.setItem(KEY_STORE, k.toLowerCase()); state.key = k.toLowerCase(); state.google = null; localStorage.removeItem(GOOGLE_STORE); }
    state.sel = p.get('e') || null;
    state.view = p.get('v') === 'settings' ? 'settings' : 'main';
    if (k) history.replaceState(null, '', location.pathname + (state.sel ? '#e=' + state.sel : ''));
  }
  function go(hash) { location.hash = hash; }
  addEventListener('hashchange', () => { readHash(); render(); });

  // ---------- views ----------
  function paintTopbar() {
    const b = document.querySelector('[data-refresh]');
    if (b) b.classList.toggle('spin', state.loading);
  }

  function loginView() {
    const input = h('textarea', { class: 'field', rows: 3, placeholder: 'Paste your 64-character key', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false' });
    const err = h('div', { class: 'err', role: 'alert' });
    input.addEventListener('input', () => { err.textContent = ''; });
    const submit = async () => {
      const k = input.value.trim().toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(k)) { err.textContent = 'That key should be 64 letters and numbers. Copy it again from the extension.'; return; }
      state.key = k; localStorage.setItem(KEY_STORE, k);
      await load();
      if (state.error === 'key') { state.key = null; localStorage.removeItem(KEY_STORE); err.textContent = "That key didn't work."; return; }
      state.google = null; localStorage.removeItem(GOOGLE_STORE);
      render();
    };
    const googleBox = h('div');
    loadConfig().then((cfg) => {
      if (cfg && cfg.google) googleBox.replaceChildren(h('div', { class: 'section' },
        h('h2', null, 'Sign in with Google'),
        h('p', null, 'Use the same Google account you signed in with on your computer. Mail Tracker only sees your name and email address.'),
        h('button', { class: 'btn primary', onclick: googleSignIn }, 'Sign in with Google')));
    });
    return h('div', { class: 'center' },
      h('img', { class: 'logo', src: '/api/icon?s=192', alt: '' }),
      h('h1', null, 'Mail Tracker'),
      h('p', { class: 'muted', style: 'margin-top:-4px' }, 'by MADE by Goutham'),
      h('p', { class: 'muted' }, 'See who opened the emails you sent from Gmail on your computer.'),
      googleBox,
      h('div', { class: 'section' },
        h('h2', null, 'Or connect with your key'),
        h('p', null, 'On your computer, open the Mail Tracker extension, then Open panel → Settings → Copy key. Or scan the QR code shown there.'),
        input, err,
        h('button', { class: 'btn primary', onclick: submit }, 'Continue')),
      isIOS && !standalone ? h('p', { class: 'muted', style: 'font-size:14px' }, 'Tip: tap Share, then Add to Home Screen first, and connect inside the installed app. iPad and iPhone keep the two separate.') : null);
  }

  function filtered() {
    const q = state.q.trim().toLowerCase();
    return state.emails.filter((e) => {
      if (state.filter === 'opened' && !e.opens) return false;
      if (state.filter === 'unopened' && e.opens) return false;
      if (state.filter === 'clicked' && !e.clicks) return false;
      if (!q) return true;
      return [e.subject, ...(e.recipients || []).flatMap((r) => [r.name, r.email])].join(' ').toLowerCase().includes(q);
    });
  }

  function listItems() {
    const rows = filtered();
    if (!rows.length) {
      return h('div', { class: 'items' }, h('div', { class: 'empty' },
        state.emails.length ? 'Nothing matches.' : 'No tracked emails yet. Send one from Gmail on your computer with Track on.'));
    }
    return h('div', { class: 'items' }, rows.map((e) => {
      const s = e.tracking_blocked ? { t: 'Opted out', c: '' } : status(e);
      return h('button', { class: 'item' + (state.sel === e.id ? ' sel' : ''), onclick: () => go('e=' + e.id) },
        h('div', { class: 'r1' }, h('span', { class: 'who' }, who(e)), h('span', { class: 'status ' + s.c }, s.t)),
        h('div', { class: 'r2' }, h('span', { class: 'subj' }, e.subject || '(no subject)'), h('span', { class: 'time' }, when(e.sent_at))));
    }));
  }

  function listPane() {
    const all = state.emails;
    const opened = all.filter((e) => e.opens).length;
    const search = h('input', { class: 'search', type: 'search', placeholder: 'Search recipient or subject', value: state.q, 'aria-label': 'Search' });
    const holder = h('div', null, listItems());
    search.addEventListener('input', () => { state.q = search.value; holder.replaceChildren(listItems()); });
    const filters = [['all', 'All'], ['opened', 'Opened'], ['unopened', 'Not opened'], ['clicked', 'Clicked']];
    return h('section', { class: 'pane list-pane', 'aria-label': 'Tracked emails' },
      h('div', { class: 'metrics' },
        h('div', { class: 'metric' }, h('span', null, 'Tracked'), h('b', null, all.length)),
        h('div', { class: 'metric' }, h('span', null, 'Open rate'), h('b', null, all.length ? Math.round((opened / all.length) * 100) + '%' : '–')),
        h('div', { class: 'metric' }, h('span', null, 'Clicks'), h('b', null, all.reduce((a, e) => a + Number(e.clicks || 0), 0)))),
      search,
      h('div', { class: 'filters', role: 'tablist' }, filters.map(([k, l]) =>
        h('button', { class: 'chip' + (state.filter === k ? ' on' : ''), role: 'tab', 'aria-selected': String(state.filter === k), onclick: () => { state.filter = k; render(); } }, l))),
      holder,
      h('div', { class: 'sync' }, state.error && state.error !== 'key' ? state.error : state.lastSync ? 'Updated ' + when(state.lastSync) : 'Loading…'),
      h('div', { class: 'sync' }, 'Mail Tracker · MADE by Goutham · ', h('a', { href: COFFEE, target: '_blank', rel: 'noopener' }, 'Buy me a coffee')));
  }

  function detailPane() {
    const e = state.emails.find((x) => x.id === state.sel);
    if (!e) {
      return h('section', { class: 'pane detail-pane' },
        h('div', { class: 'placeholder' }, state.sel && state.loading ? 'Loading…' : 'Select an email to see who opened it.'));
    }
    const r0 = (e.recipients || [])[0] || {};
    const events = (e.events || []).map((ev) => h('li', null,
      h('span', { class: 'ic ' + (ev.kind === 'click' ? 'c' : 'o'), 'aria-hidden': 'true' }, ev.kind === 'click' ? '↗' : '●'),
      h('div', null,
        h('div', { class: 't1' }, ev.kind === 'click' ? `Clicked ${host(ev.url)}` : 'Opened', h('span', { class: 'muted', style: 'font-weight:400' }, ' · ' + when(ev.at))),
        where(ev) ? h('div', { class: 't2' }, where(ev)) : null)));
    events.push(h('li', null, h('span', { class: 'ic s', 'aria-hidden': 'true' }, '✓'),
      h('div', null, h('div', { class: 't1' }, 'Sent', h('span', { class: 'muted', style: 'font-weight:400' }, ' · ' + when(e.sent_at))),
        e.sender ? h('div', { class: 't2' }, 'from ' + e.sender) : null)));
    const others = (e.recipients || []).slice(1).map((r) => (r.name ? `${r.name} <${r.email}>` : r.email) + (r.type && r.type !== 'to' ? ` (${r.type})` : ''));
    const hidden = (e.events || []).some((ev) => /device hidden|privacy proxy/.test(ev.device || ''));
    return h('section', { class: 'pane detail-pane', 'aria-label': 'Email detail' },
      h('div', { class: 'detail-inner' },
        h('button', { class: 'icon-btn back-btn', 'aria-label': 'Back', onclick: () => go(''), html: ICON.back }),
        h('div', { class: 'd-who' }, r0.name || r0.email || '(no recipient)'),
        r0.name ? h('div', { class: 'd-email' }, r0.email) : null,
        others.length ? h('div', { class: 'recips' }, 'Also to: ' + others.join(', ')) : null,
        h('div', { class: 'd-subj' }, e.subject || '(no subject)'),
        h('div', { class: 'd-metrics' },
          h('div', { class: 'metric' }, h('span', null, 'Opens'), h('b', null, e.opens)),
          h('div', { class: 'metric' }, h('span', null, 'Clicks'), h('b', null, e.clicks)),
          h('div', { class: 'metric' }, h('span', null, 'First open'), h('b', { style: 'font-size:14px;padding-top:4px' }, e.first_open ? when(e.first_open) : '–'))),
        h('ul', { class: 'timeline' }, events),
        hidden ? h('div', { class: 'note' }, 'Gmail and Apple Mail load images through their own servers, so device and location are hidden for those opens.') : null,
        e.tracking_blocked ? h('div', { class: 'note' }, 'A recipient opted out of tracking, so opens and clicks for this email are not recorded.') : null,
        deleteButton(e)));
  }

  function deleteButton(e) {
    const b = h('button', { class: 'btn danger', style: 'margin-top:18px' }, 'Delete this email');
    b.addEventListener('click', async () => {
      if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Tap again to delete'; return; }
      b.disabled = true;
      try { await api('/api/account?action=delete_email', { method: 'POST', body: { id: e.id } }); state.emails = state.emails.filter((x) => x.id !== e.id); go(''); }
      catch { b.disabled = false; b.textContent = "Couldn't delete. Try again"; }
    });
    return b;
  }

  function mainView() {
    const layout = h('div', { class: 'layout' + (state.sel ? ' show-detail' : '') }, listPane(), detailPane());
    return h('div', { class: 'app' },
      h('header', { class: 'topbar' },
        h('h1', null, 'Mail Tracker'),
        iconBtn('refresh', 'Refresh', () => load(), state.loading ? 'spin' : ''),
        iconBtn('settings', 'Settings', () => go('v=settings'))),
      layout);
  }

  // ---------- settings / push ----------
  async function swReg() { return navigator.serviceWorker.ready; }
  async function currentSub() {
    if (!pushSupported) return null;
    try { return await (await swReg()).pushManager.getSubscription(); } catch { return null; }
  }
  function b64ToUint8(b64) {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  }
  async function enablePush(label) {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error(perm === 'denied' ? 'Notifications are blocked for this app. Turn them on in your device settings.' : 'Notifications were not allowed.');
    const { publicKey } = await (await fetch('/api/push')).json();
    const reg = await swReg();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(publicKey) });
    await api('/api/push?action=subscribe', { method: 'POST', body: { subscription: sub.toJSON(), label } });
  }
  async function disablePush() {
    const sub = await currentSub();
    if (!sub) return;
    await api('/api/push?action=unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => {});
    await sub.unsubscribe();
  }

  function settingsView() {
    const wrap = h('div', { class: 'settings-wrap' });
    const pushBox = h('div', { class: 'section' }, h('h2', null, 'Alerts on this device'), h('p', null, 'Checking…'));
    const devBox = h('div', { class: 'section' }, h('h2', null, 'Devices with alerts'), h('p', null, 'Loading…'));
    const defaultName = localStorage.getItem(NAME_STORE) || (isIOS ? (/iPad|Macintosh/.test(navigator.userAgent) ? 'iPad' : 'iPhone') : /Android/.test(navigator.userAgent) ? 'Android phone' : 'Browser');

    async function paintPush() {
      const err = h('div', { class: 'err', role: 'alert' });
      if (!pushSupported) {
        const steps = isIOS && !standalone
          ? h('ol', { class: 'steps' }, h('li', null, 'Tap the Share button in Safari.'), h('li', null, 'Choose Add to Home Screen.'), h('li', null, 'Open Mail Tracker from your Home Screen and come back here.'))
          : h('p', null, "This browser can't show alerts. Use Chrome on Android, or Safari on iPad/iPhone with the app added to your Home Screen.");
        pushBox.replaceChildren(h('h2', null, 'Alerts on this device'), h('p', null, 'To get alerts here, install the app first:'), steps);
        return;
      }
      const sub = await currentSub();
      const on = !!sub && Notification.permission === 'granted';
      const nameInput = h('input', { class: 'field', style: 'font-family:inherit;min-height:44px;margin-bottom:10px', value: defaultName, 'aria-label': 'Device name', maxlength: 40 });
      const btn = h('button', { class: 'btn ' + (on ? 'danger' : 'primary') }, on ? 'Turn off alerts' : 'Turn on alerts');
      btn.addEventListener('click', async () => {
        btn.disabled = true; err.textContent = '';
        try {
          if (on) await disablePush();
          else { localStorage.setItem(NAME_STORE, nameInput.value.trim() || defaultName); await enablePush(nameInput.value.trim() || defaultName); }
        } catch (e) { err.textContent = e.message || 'Something went wrong. Try again.'; }
        btn.disabled = false;
        paintPush(); paintDevices();
      });
      pushBox.replaceChildren(h('h2', null, 'Alerts on this device'),
        h('p', null, on ? 'This device gets a notification when someone opens your email or clicks a link.' : 'Get a notification here when someone opens your email or clicks a link.'),
        on ? null : nameInput, btn, err);
    }

    async function paintDevices() {
      try {
        const { devices } = await api('/api/push?action=devices');
        devBox.replaceChildren(h('h2', null, 'Devices with alerts'),
          devices.length ? h('ul', { class: 'steps', style: 'padding-left:18px' }, devices.map((d) => h('li', null, `${d.label || 'Device'} · added ${when(d.created_at)}`)))
            : h('p', null, 'None yet. Your computer gets alerts from the Chrome extension separately.'));
      } catch { devBox.replaceChildren(h('h2', null, 'Devices with alerts'), h('p', null, "Couldn't load devices.")); }
    }

    const privBox = h('div', { class: 'section' }, h('h2', null, 'Privacy'), h('p', null, 'Loading…'));
    async function paintPrivacy() {
      const msg = h('div', { class: 'err', style: 'color:var(--muted)' });
      try {
        const st = await api('/api/account?action=settings');
        const loc = h('input', { type: 'checkbox', 'aria-label': 'Record city and country' });
        loc.checked = !!st.collect_location;
        const sel = h('select', { class: 'field', style: 'font-family:inherit;min-height:44px', 'aria-label': 'Auto-delete after' },
          [[30, '30 days'], [90, '90 days'], [180, '6 months'], [365, '1 year']].map(([v, l]) => h('option', { value: v }, l)));
        if (![30, 90, 180, 365].includes(st.retention_days)) sel.append(h('option', { value: st.retention_days }, st.retention_days + ' days'));
        sel.value = String(st.retention_days);
        const save = async (body, ok) => {
          msg.textContent = 'Saving…';
          try { await api('/api/account?action=settings', { method: 'POST', body }); msg.textContent = ok; load(); } catch { msg.textContent = "Couldn't save. Try again."; }
        };
        loc.addEventListener('change', () => save({ collect_location: loc.checked }, loc.checked ? 'City and country will be recorded for new opens.' : 'Location is off, and stored locations were erased.'));
        sel.addEventListener('change', () => save({ retention_days: parseInt(sel.value, 10) }, 'Saved. Older data was removed.'));
        const exp = h('button', { class: 'btn' }, 'Export my data');
        exp.addEventListener('click', async () => {
          msg.textContent = 'Preparing…';
          try {
            const data = await api('/api/account?action=export');
            const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
            const a = h('a', { href: url, download: 'mail-tracker-export.json' }); document.body.append(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 5000); msg.textContent = 'Downloaded.';
          } catch { msg.textContent = "Couldn't export. Try again."; }
        });
        const del = h('button', { class: 'btn danger' }, 'Delete all my data');
        del.addEventListener('click', async () => {
          if (del.dataset.armed !== '1') { del.dataset.armed = '1'; del.textContent = 'Tap again to erase everything'; msg.textContent = 'This permanently deletes all your tracked emails, opens, clicks and alert devices.'; return; }
          del.disabled = true;
          try { await api('/api/account?action=delete_all', { method: 'POST', body: {} }); state.emails = []; msg.textContent = 'All your data was deleted.'; paintDevices(); }
          catch { msg.textContent = "Couldn't delete. Try again."; }
          del.disabled = false; del.dataset.armed = ''; del.textContent = 'Delete all my data';
        });
        privBox.replaceChildren(h('h2', null, 'Privacy'),
          h('label', { class: 'row', style: 'justify-content:space-between;padding:6px 0' }, h('span', null, 'Record city and country of opens'), loc),
          h('div', { style: 'padding:6px 0' }, h('div', { class: 'muted', style: 'font-size:14px;margin-bottom:6px' }, 'Delete data automatically after'), sel),
          h('div', { class: 'row', style: 'margin-top:10px' }, exp, del), msg);
      } catch { privBox.replaceChildren(h('h2', null, 'Privacy'), h('p', null, "Couldn't load privacy settings.")); }
    }

    const signOut = h('button', { class: 'btn danger' }, 'Sign out on this device');
    signOut.addEventListener('click', async () => {
      await disablePush().catch(() => {});
      localStorage.removeItem(KEY_STORE); localStorage.removeItem(GOOGLE_STORE);
      state.key = null; state.google = null; state.emails = [];
      go('');
      render();
    });

    const who = state.key ? 'Signed in with key ending ' + state.key.slice(-6) + '.' : 'Signed in with Google' + (state.google && state.google.email ? ' as ' + state.google.email : '') + '.';
    wrap.append(pushBox, devBox, privBox,
      h('div', { class: 'section' }, h('h2', null, 'Account'), h('p', null, who), signOut),
      h('p', { class: 'muted', style: 'text-align:center;font-size:13px' }, 'Mail Tracker · MADE by Goutham · open source. ',
        h('a', { href: COFFEE, target: '_blank', rel: 'noopener' }, 'Buy me a coffee')));
    paintPush(); paintDevices(); paintPrivacy();
    return h('div', { class: 'app' },
      h('header', { class: 'topbar' }, iconBtn('back', 'Back', () => go('')), h('h1', null, 'Settings')),
      h('div', { class: 'pane', style: 'padding:16px' }, wrap));
  }

  // ---------- render ----------
  function render() {
    const scroll = Array.from(document.querySelectorAll('.pane')).map((p) => p.scrollTop);
    const typing = document.activeElement && document.activeElement.classList.contains('search');
    let view;
    if (!signedIn()) view = loginView();
    else if (state.error === 'key') { localStorage.removeItem(KEY_STORE); localStorage.removeItem(GOOGLE_STORE); state.key = null; state.google = null; state.error = null; view = loginView(); }
    else view = state.view === 'settings' ? settingsView() : mainView();
    root.replaceChildren(view);
    document.querySelectorAll('.pane').forEach((p, i) => { if (scroll[i]) p.scrollTop = scroll[i]; });
    if (typing) {
      const s = document.querySelector('.search');
      if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
    }
  }

  // ---------- start ----------
  state.key = localStorage.getItem(KEY_STORE);
  readHash();
  render();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' }).catch(() => {});
    navigator.serviceWorker.addEventListener('message', (m) => {
      if (m.data && m.data.type === 'refresh') load();
      if (m.data && m.data.type === 'open') { location.href = m.data.url; load(); }
    });
  }
  load();
  setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load(); });
  addEventListener('online', load);
})();
