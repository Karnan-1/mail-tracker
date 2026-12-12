// Mail Tracker · MADE by Goutham
// Background worker: talks to YOUR server, keeps a local cache, shows alerts.

const DEFAULTS = { trackDefault: true, trackLinks: true, alerts: true, addNotice: false };

// ---------- state ----------
async function getState() {
  const s = await chrome.storage.local.get(['server', 'auth', 'key', 'settings', 'lastPoll', 'pending', 'unread', 'google']);
  if (!s.key) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    s.key = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    await chrome.storage.local.set({ key: s.key });
  }
  if (!s.server) {
    // Optional pre-configuration for tailored builds: extension/config.json { "server": "https://..." }
    try {
      const cfg = await (await fetch(chrome.runtime.getURL('config.json'))).json();
      const server = cleanServer(cfg.server);
      if (server) { s.server = server; await chrome.storage.local.set({ server }); syncSelfOpenRule(server); }
    } catch { /* no config.json: the setup page asks for the address */ }
  }
  s.auth = s.auth || 'key'; // 'key' | 'google'
  s.settings = { ...DEFAULTS, ...(s.settings || {}) };
  s.pending = s.pending || [];
  return s;
}

function cleanServer(url) {
  let u = String(url || '').trim();
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try {
    const p = new URL(u);
    if (p.protocol !== 'https:' && p.hostname !== 'localhost') return null;
    return p.origin;
  } catch { return null; }
}

// ---------- auth headers (private key, or Google sign-in via Supabase) ----------
async function authHeaders() {
  const s = await getState();
  if (s.auth === 'google' && s.google) {
    let g = s.google;
    if (!g.expires_at || Date.now() > g.expires_at - 60000) g = await refreshGoogle(g);
    if (g && g.access_token) return { Authorization: `Bearer ${g.access_token}` };
    throw new Error('signed-out');
  }
  return { 'x-mt-key': s.key };
}

async function refreshGoogle(g) {
  try {
    const r = await fetch(`${g.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: g.anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: g.refresh_token }),
    });
    if (!r.ok) throw new Error('refresh failed');
    const d = await r.json();
    const next = { ...g, access_token: d.access_token, refresh_token: d.refresh_token || g.refresh_token,
      expires_at: Date.now() + (d.expires_in || 3600) * 1000, email: (d.user && d.user.email) || g.email };
    await chrome.storage.local.set({ google: next });
    return next;
  } catch {
    await chrome.storage.local.set({ google: null, auth: 'key', lastError: 'Google sign-in expired. Sign in again in Settings.' });
    return null;
  }
}

async function googleSignIn() {
  const { server } = await getState();
  const cfg = await (await fetch(server + '/api/account?action=config')).json();
  if (!cfg.google) throw new Error("This server doesn't have Google sign-in turned on.");
  const redirect = chrome.identity.getRedirectURL();
  const url = `${cfg.google.supabaseUrl}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirect)}`;
  const back = await chrome.identity.launchWebAuthFlow({ url, interactive: true });
  const p = new URLSearchParams(new URL(back).hash.slice(1));
  if (!p.get('access_token')) throw new Error(p.get('error_description') || 'Sign-in was cancelled.');
  let email = null;
  try { email = JSON.parse(atob(p.get('access_token').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email; } catch {}
  const google = {
    supabaseUrl: cfg.google.supabaseUrl, anonKey: cfg.google.anonKey,
    access_token: p.get('access_token'), refresh_token: p.get('refresh_token'),
    expires_at: Date.now() + (parseInt(p.get('expires_in'), 10) || 3600) * 1000, email,
  };
  await chrome.storage.local.set({ google, auth: 'google', emails: [], lastError: null });
  return { ok: true, email };
}

// ---------- API ----------
async function api(path, { method = 'GET', body } = {}) {
  const { server } = await getState();
  if (!server) throw new Error('not-configured');
  const r = await fetch(server + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(r.status === 401 ? 'signed-out' : `${path} ${r.status}`);
  return r.json();
}

// ---------- blocks your own browser from loading your pixel (so composing/viewing never counts as an open) ----------
async function syncSelfOpenRule(server) {
  const old = await chrome.declarativeNetRequest.getDynamicRules();
  const add = [];
  if (server) {
    const host = new URL(server).host;
    add.push({
      id: 1, priority: 1, action: { type: 'block' },
      condition: { urlFilter: `||${host}/p/`, initiatorDomains: ['mail.google.com'], resourceTypes: ['image'] },
    });
  }
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: old.map((r) => r.id), addRules: add });
}

// ---------- registration queue ----------
async function flushPending() {
  const { pending, server } = await getState();
  if (!pending.length || !server) return;
  const left = [];
  for (const item of pending) {
    try { await api('/api/register', { method: 'POST', body: item }); }
    catch { if ((item.tries = (item.tries || 0) + 1) < 50) left.push(item); }
  }
  await chrome.storage.local.set({ pending: left });
}

async function register(item) {
  const { pending } = await getState();
  const rest = pending.filter((p) => p.id !== item.id);
  rest.push(item);
  await chrome.storage.local.set({ pending: rest });
  await flushPending();
  refresh();
}

// ---------- polling, cache, alerts ----------
function personLabel(recipients) {
  const r = (recipients || [])[0];
  if (!r) return 'Someone';
  return (r.name && r.name !== r.email ? r.name : r.email) + (recipients.length > 1 ? ` +${recipients.length - 1}` : '');
}

let refreshing = null;
function refresh() {
  if (!refreshing) refreshing = doRefresh().finally(() => (refreshing = null));
  return refreshing;
}

async function doRefresh() {
  const s = await getState();
  if (!s.server) return { ok: false, error: 'not-configured' };
  await flushPending();
  const since = s.lastPoll || new Date().toISOString();
  const now = new Date().toISOString();
  try {
    const [{ emails }, { events }] = await Promise.all([
      api('/api/list'),
      api('/api/list?since=' + encodeURIComponent(since)),
    ]);
    const patch = { emails, lastPoll: now, lastSync: now, lastError: null };
    if (events && events.length) {
      patch.unread = (s.unread || 0) + events.length;
      if (s.settings.alerts) {
        for (const ev of events.slice(-5)) {
          let host = '';
          try { host = ev.url ? new URL(ev.url).hostname : ''; } catch {}
          chrome.notifications.create('mt-' + ev.email_id + '-' + Date.parse(ev.at), {
            type: 'basic', iconUrl: 'icons/128.png', priority: 1,
            title: ev.kind === 'click' ? `${personLabel(ev.recipients)} clicked a link` : `${personLabel(ev.recipients)} opened your email`,
            message: ev.subject || '(no subject)',
            contextMessage: ev.kind === 'click' && host ? host : [ev.device, ev.city].filter(Boolean).join(' · '),
          });
        }
      }
    }
    await chrome.storage.local.set(patch);
    await updateBadge(patch.unread ?? s.unread ?? 0);
    return { ok: true };
  } catch (e) {
    await chrome.storage.local.set({ lastError: String(e.message || e) });
    return { ok: false, error: String(e.message || e) };
  }
}

async function updateBadge(n) {
  await chrome.action.setBadgeBackgroundColor({ color: '#1f9d55' });
  await chrome.action.setBadgeText({ text: n > 0 ? (n > 99 ? '99+' : String(n)) : '' });
}

chrome.notifications.onClicked.addListener((id) => {
  chrome.tabs.query({ url: 'https://mail.google.com/*' }, (tabs) => {
    if (tabs[0]) {
      chrome.tabs.update(tabs[0].id, { active: true, url: 'https://mail.google.com/mail/u/0/#sent' });
      chrome.windows.update(tabs[0].windowId, { focused: true });
    } else chrome.tabs.create({ url: 'https://mail.google.com/mail/u/0/#sent' });
  });
  chrome.notifications.clear(id);
});

chrome.runtime.onInstalled.addListener(async (d) => {
  const s = await getState();
  if (!s.lastPoll) await chrome.storage.local.set({ lastPoll: new Date().toISOString() });
  chrome.alarms.create('poll', { periodInMinutes: 1 });
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  await syncSelfOpenRule(s.server);
  if (!s.server && d.reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('setup.html') });
  refresh();
});

chrome.runtime.onStartup.addListener(async () => {
  chrome.alarms.create('poll', { periodInMinutes: 1 });
  refresh();
});

chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'poll') refresh(); });

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    switch (msg.type) {
      case 'register': await register(msg.item); return { ok: true };
      case 'suppress':
        try { await api('/api/suppress', { method: 'POST', body: { ids: msg.ids } }); } catch {}
        return { ok: true };
      case 'refresh': return refresh();
      case 'state': {
        const s = await getState();
        const c = await chrome.storage.local.get(['emails', 'lastSync', 'lastError']);
        return {
          server: s.server || null, auth: s.auth, googleEmail: s.google && s.google.email,
          settings: s.settings, key: s.key, emails: c.emails || [], lastSync: c.lastSync, lastError: c.lastError,
        };
      }
      case 'settings': {
        const s = await getState();
        const settings = { ...s.settings, ...msg.settings };
        await chrome.storage.local.set({ settings });
        return { settings };
      }
      case 'setServer': {
        const server = cleanServer(msg.server);
        if (!server) return { ok: false, error: 'Enter your server address, like https://your-project.vercel.app' };
        try {
          const r = await fetch(server + '/api/account?action=config');
          const cfg = await r.json();
          if (!r.ok || cfg.name !== 'Mail Tracker') throw new Error();
          await chrome.storage.local.set({ server, emails: [], lastError: null, lastPoll: new Date().toISOString() });
          await syncSelfOpenRule(server);
          refresh();
          return { ok: true, config: cfg };
        } catch {
          return { ok: false, error: "Couldn't reach a Mail Tracker server at that address. Check it and try again." };
        }
      }
      case 'config': {
        const { server } = await getState();
        if (!server) return null;
        try { return await (await fetch(server + '/api/account?action=config')).json(); } catch { return null; }
      }
      case 'googleSignIn':
        try { const r = await googleSignIn(); refresh(); return r; } catch (e) { return { ok: false, error: e.message || 'Sign-in failed.' }; }
      case 'googleSignOut':
        await chrome.storage.local.set({ google: null, auth: 'key', emails: [] });
        refresh();
        return { ok: true };
      case 'setKey': {
        if (!/^[0-9a-f]{64}$/i.test(msg.key || '')) return { ok: false, error: 'That key should be 64 letters and numbers.' };
        await chrome.storage.local.set({ key: msg.key.toLowerCase(), auth: 'key', emails: [] });
        await refresh();
        return { ok: true };
      }
      case 'account': // privacy settings, export, delete
        try { return { ok: true, data: await api('/api/account?action=' + msg.action, msg.body ? { method: 'POST', body: msg.body } : {}) }; }
        catch (e) { return { ok: false, error: e.message }; }
      case 'openSetup': chrome.tabs.create({ url: chrome.runtime.getURL('setup.html') }); return { ok: true };
      case 'clearUnread': await chrome.storage.local.set({ unread: 0 }); await updateBadge(0); return { ok: true };
      default: return { ok: false };
    }
  })().then(reply, (e) => reply({ ok: false, error: String(e) }));
  return true;
});
