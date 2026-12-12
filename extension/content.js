(() => {
  let API = null; // your server, set in the extension's setup page
  const PIXEL_RE = /\/p\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
  const BODY_SEL = 'div[contenteditable="true"][g_editable="true"], div[contenteditable="true"][role="textbox"][aria-multiline="true"]';
  const SEND_SEL = 'div[role="button"].T-I.aoO, div[role="button"][data-tooltip^="Send"], div[role="button"][data-tooltip^="Invia"]';

  let settings = { trackDefault: true, trackLinks: true, alerts: true, addNotice: false };
  let emails = [];
  const composeState = new WeakMap(); // root -> { on, id, links: [], timer }
  const suppressed = new Map(); // id -> time we last told the server

  const send = (msg) => new Promise((res) => {
    try { chrome.runtime.sendMessage(msg, (r) => { void chrome.runtime.lastError; res(r); }); }
    catch { res(null); } // extension was reloaded; the page needs a refresh
  });

  // ---------- helpers ----------
  function accountEmail() {
    const m = document.title.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/);
    return m ? m[0].toLowerCase() : null;
  }
  function norm(subject) {
    return String(subject || '').replace(/^\s*((re|fwd?|r|i|inoltro|aw|wg)\s*:\s*)+/i, '').trim().toLowerCase();
  }
  function fmtTime(iso) {
    const d = new Date(iso);
    const today = new Date().toDateString() === d.toDateString();
    return today ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // ---------- compose ----------
  function composeRoot(sendBtn) {
    let n = sendBtn.parentElement;
    while (n && n !== document.body) {
      if (n.querySelector(BODY_SEL)) return n;
      n = n.parentElement;
    }
    return null;
  }

  function parseAddressList(value, type) {
    // "Name <a@b.com>, c@d.com"
    const out = [];
    const re = /(?:"?([^",<]*?)"?\s*)?<?([\w.+'-]+@[\w-]+(?:\.[\w-]+)+)>?/g;
    let m;
    while ((m = re.exec(value || ''))) out.push({ name: (m[1] || '').trim(), email: m[2].toLowerCase(), type });
    return out;
  }

  function readRecipients(root) {
    const list = [];
    for (const type of ['to', 'cc', 'bcc']) {
      root.querySelectorAll(`input[name="${type}"]`).forEach((i) => list.push(...parseAddressList(i.value, type)));
    }
    if (!list.length) {
      root.querySelectorAll('[email], [data-hovercard-id*="@"]').forEach((n) => {
        if (n.closest(BODY_SEL)) return;
        const email = (n.getAttribute('email') || n.getAttribute('data-hovercard-id') || '').toLowerCase();
        if (!email.includes('@')) return;
        const name = (n.getAttribute('name') || n.textContent || '').replace(email, '').replace(/[<>]/g, '').trim();
        list.push({ name, email, type: 'to' });
      });
    }
    const seen = new Set();
    const me = accountEmail();
    return list.filter((r) => r.email !== me && !seen.has(r.email) && seen.add(r.email));
  }

  function readSubject(root) {
    const s = root.querySelector('input[name="subjectbox"]');
    if (s && s.value) return s.value;
    const h = document.querySelector('h2.hP');
    return h ? 'Re: ' + h.textContent.trim() : '';
  }

  function getState(root) {
    let st = composeState.get(root);
    if (!st) { st = { on: settings.trackDefault, id: null, links: [] }; composeState.set(root, st); }
    return st;
  }

  function addToggle(sendBtn) {
    const root = composeRoot(sendBtn);
    if (!root || root.querySelector('.mt-toggle')) return;
    const st = getState(root);
    const btn = el('div', 'mt-toggle');
    btn.setAttribute('role', 'button');
    btn.tabIndex = 0;
    const paint = () => {
      if (!API) {
        btn.classList.remove('mt-on');
        btn.innerHTML = '';
        btn.append(el('span', 'mt-dot'), el('span', 'mt-label', 'Set up tracking'));
        btn.title = 'Mail Tracker is not connected to a server yet. Click to set it up.';
        return;
      }
      btn.classList.toggle('mt-on', st.on);
      btn.innerHTML = '';
      const dot = el('span', 'mt-dot');
      btn.append(dot, el('span', 'mt-label', st.on ? 'Track on' : 'Track off'));
      btn.title = st.on ? 'This email will be tracked. Click to turn off.' : 'Not tracking this email. Click to turn on.';
    };
    const flip = (e) => {
      e.preventDefault(); e.stopPropagation();
      if (!API) { send({ type: 'openSetup' }); return; }
      st.on = !st.on;
      if (!st.on) removeTracking(root, st);
      paint();
      send({ type: 'settings', settings: { trackDefault: st.on } }); // remember the last choice
      settings.trackDefault = st.on;
    };
    btn.addEventListener('click', flip);
    btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') flip(e); });
    paint();
    btn._paint = paint;
    const cell = sendBtn.closest('td');
    if (cell && cell.parentElement && cell.parentElement.tagName === 'TR') {
      const td = document.createElement('td');
      td.className = 'mt-cell';
      td.appendChild(btn);
      cell.after(td);
    } else {
      sendBtn.after(btn);
    }
  }

  function removeTracking(root, st) {
    const body = root.querySelector(BODY_SEL);
    if (!body || !st.id) return;
    body.querySelectorAll('img').forEach((i) => { if ((i.getAttribute('src') || '').includes(API + '/p/')) i.remove(); });
    body.querySelectorAll('a[data-mt-href]').forEach((a) => { a.href = a.getAttribute('data-mt-href'); a.removeAttribute('data-mt-href'); });
    body.querySelectorAll('[data-mt-notice]').forEach((n) => n.remove());
    st.id = null; st.links = [];
  }

  // Runs synchronously right before Gmail sends, so the pixel and links are in the body Gmail reads.
  function prepare(root) {
    const st = getState(root);
    if (!st.on || !API) return;
    const body = root.querySelector(BODY_SEL);
    if (!body) return;
    if (!st.id) st.id = crypto.randomUUID();
    const id = st.id;

    if (settings.trackLinks) {
      body.querySelectorAll('a[href]').forEach((a) => {
        if (a.closest('.gmail_quote, blockquote')) return;
        if (a.hasAttribute('data-mt-href')) return;
        const href = a.getAttribute('href') || '';
        if (!/^https?:\/\//i.test(href) || href.startsWith(API)) return;
        const idx = st.links.length;
        st.links.push(href);
        a.setAttribute('data-mt-href', href);
        a.setAttribute('href', `${API}/c/${id}/${idx}`);
      });
    }

    if (settings.addNotice && !body.querySelector('[data-mt-notice]')) {
      const note = document.createElement('div');
      note.setAttribute('data-mt-notice', '1');
      note.setAttribute('style', 'margin-top:16px;font-size:11px;color:#888');
      note.append('This email uses open tracking. ');
      const a = document.createElement('a');
      a.href = `${API}/optout/`;
      a.textContent = 'Opt out';
      a.setAttribute('style', 'color:#888');
      note.append(a);
      body.appendChild(note);
    }

    const already = Array.from(body.querySelectorAll('img')).some((i) => (i.getAttribute('src') || '').includes(`/p/${id}`));
    if (!already) {
      const img = document.createElement('img');
      img.src = `${API}/p/${id}.gif`;
      img.width = 1; img.height = 1; img.alt = '';
      img.setAttribute('style', 'width:1px!important;height:1px!important;border:0;display:inline;opacity:0');
      body.appendChild(img);
    }

    clearTimeout(st.timer);
    const item = {
      id, sender: accountEmail(), recipients: readRecipients(root), subject: readSubject(root),
      links: st.links.slice(), sentAt: new Date().toISOString(),
    };
    // a short delay lets a cancelled click be followed by the real one without double work
    st.timer = setTimeout(() => send({ type: 'register', item }), 600);
  }

  document.addEventListener('mousedown', (e) => {
    const btn = e.target.closest && e.target.closest(SEND_SEL);
    if (!btn) return;
    const root = composeRoot(btn);
    if (root) prepare(root);
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
    const body = e.target.closest && (e.target.closest(BODY_SEL) || e.target.closest('input[name="subjectbox"]'));
    if (!body) return;
    let n = body.parentElement;
    while (n && n !== document.body && !n.querySelector(SEND_SEL)) n = n.parentElement;
    if (n && n !== document.body) {
      const btn = n.querySelector(SEND_SEL);
      const root = composeRoot(btn);
      if (root) prepare(root);
    }
  }, true);

  // ---------- your own views of sent mail ----------
  function scanThreadPixels() {
    const ids = [];
    document.querySelectorAll('img').forEach((img) => {
      if (img.closest(BODY_SEL)) return;
      const src = img.getAttribute('src') || '';
      const m = API && src.includes(new URL(API).host) ? src.match(PIXEL_RE) : null;
      if (!m) return;
      const id = m[1].toLowerCase();
      const last = suppressed.get(id) || 0;
      if (Date.now() - last > 20000) { ids.push(id); suppressed.set(id, Date.now()); }
      img.style.display = 'none';
      showThreadStatus(img, id);
    });
    if (ids.length) send({ type: 'suppress', ids });
  }

  function statusText(e) {
    if (!e) return 'Tracked · waiting for sync';
    if (!e.opens) return 'Not opened yet';
    let t = `Opened ${e.opens === 1 ? 'once' : e.opens + ' times'} · last ${fmtTime(e.events.find((x) => x.kind === 'open')?.at || e.first_open)}`;
    if (e.clicks) t += ` · ${e.clicks} click${e.clicks > 1 ? 's' : ''}`;
    return t;
  }

  function showThreadStatus(img, id) {
    const host = img.closest('.a3s') || img.parentElement;
    if (!host) return;
    const e = emails.find((x) => x.id === id);
    let chip = host.querySelector(`.mt-chip[data-id="${id}"]`);
    if (!chip) {
      chip = el('div', 'mt-chip');
      chip.dataset.id = id;
      host.prepend(chip);
    }
    const text = statusText(e);
    if (chip.dataset.text === text) return;
    chip.dataset.text = text;
    chip.className = 'mt-chip' + (e && e.opens ? ' mt-chip-open' : '');
    chip.textContent = '';
    chip.append(el('span', 'mt-dot'), el('span', null, text));
  }

  // ---------- ticks in message lists ----------
  function paintRows() {
    if (!emails.length) return;
    const bySubject = new Map();
    for (const e of emails) {
      const k = norm(e.subject);
      if (!bySubject.has(k)) bySubject.set(k, []);
      bySubject.get(k).push(e);
    }
    document.querySelectorAll('tr.zA').forEach((row) => {
      const subjEl = row.querySelector('span.bog');
      if (!subjEl) return;
      const cands = bySubject.get(norm(subjEl.textContent));
      let tick = row.querySelector('.mt-tick');
      if (!cands) { if (tick) tick.remove(); return; }
      const rowEmails = Array.from(row.querySelectorAll('.yX [email], .yW [email]')).map((n) => n.getAttribute('email').toLowerCase());
      const match = cands.find((e) => !rowEmails.length || (e.recipients || []).some((r) => rowEmails.includes(r.email))) || null;
      if (!match) { if (tick) tick.remove(); return; }
      const state = match.opens > 1 ? 'many' : match.opens === 1 ? 'one' : 'none';
      const key = match.id + state + match.clicks;
      if (tick && tick.dataset.key === key) return;
      if (!tick) {
        tick = el('span', 'mt-tick');
        const who = row.querySelector('.yX') || row.querySelector('.yW');
        if (!who) return;
        who.prepend(tick);
      }
      tick.dataset.key = key;
      tick.className = 'mt-tick mt-' + state;
      tick.textContent = state === 'many' ? '✓✓' : '✓';
      tick.title = statusText(match);
    });
  }

  // ---------- wiring ----------
  let scheduled = false;
  function tick() {
    scheduled = false;
    document.querySelectorAll(SEND_SEL).forEach(addToggle);
    scanThreadPixels();
    paintRows();
  }
  const observer = new MutationObserver(() => {
    if (!scheduled) { scheduled = true; setTimeout(tick, 250); }
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.emails) {
      emails = changes.emails.newValue || [];
      document.querySelectorAll('.mt-chip').forEach((c) => { delete c.dataset.text; });
      tick();
    }
    if (changes.settings) settings = { ...settings, ...changes.settings.newValue };
    if (changes.server) { API = changes.server.newValue || null; document.querySelectorAll('.mt-toggle').forEach((b) => b._paint && b._paint()); }
  });

  (async () => {
    const s = await send({ type: 'state' });
    if (s) { settings = s.settings; emails = s.emails || []; API = s.server || null; }
    observer.observe(document.body, { childList: true, subtree: true });
    tick();
    send({ type: 'refresh' });
  })();
})();
