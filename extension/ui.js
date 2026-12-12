// Shared helpers for the popup and the side panel. Everything renders with textContent (no innerHTML of data).
const MT = {
  send(msg) { return new Promise((res) => chrome.runtime.sendMessage(msg, (r) => { void chrome.runtime.lastError; res(r); })); },
  h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : String(k));
    return e;
  },
  when(iso) {
    if (!iso) return '';
    const d = new Date(iso), now = new Date();
    const mins = Math.round((now - d) / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return mins + 'm ago';
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ', ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  },
  who(e) {
    const r = (e.recipients || [])[0];
    if (!r) return '(no recipient)';
    const extra = e.recipients.length > 1 ? ` +${e.recipients.length - 1}` : '';
    return (r.name && r.name !== r.email ? r.name : r.email) + extra;
  },
  status(e) {
    if (e.clicks) return { text: `Clicked · ${e.opens} open${e.opens === 1 ? '' : 's'}`, cls: 'click' };
    if (e.opens) return { text: e.opens === 1 ? 'Opened' : `Opened ${e.opens}×`, cls: 'open' };
    return { text: 'Not opened', cls: '' };
  },
  where(ev) { return [ev.device, [ev.city, ev.country].filter(Boolean).join(', ')].filter(Boolean).join(' · '); },
  host(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url || 'a link'; } },
  detail(e) {
    const h = MT.h;
    const recips = (e.recipients || []).map((r) => `${r.name ? r.name + ' ' : ''}<${r.email}>${r.type && r.type !== 'to' ? ' (' + r.type + ')' : ''}`).join(', ');
    const items = (e.events || []).map((ev) => h('li', null,
      h('span', { class: 'ic ' + (ev.kind === 'click' ? 'c' : 'o') }, ev.kind === 'click' ? '↗' : '●'),
      h('div', null,
        h('div', null, ev.kind === 'click' ? `Clicked ${MT.host(ev.url)}` : 'Opened', h('span', { class: 'muted' }, ' · ' + MT.when(ev.at))),
        MT.where(ev) ? h('div', { class: 'muted small' }, MT.where(ev)) : null)));
    items.push(h('li', null, h('span', { class: 'ic muted' }, '✓'), h('div', null, 'Sent', h('span', { class: 'muted' }, ' · ' + MT.when(e.sent_at)))));
    return h('div', { class: 'detail' },
      h('div', { class: 'muted small' }, recips),
      h('div', { class: 'metrics', style: 'margin-top:8px' },
        h('div', { class: 'metric' }, h('span', { class: 'muted small' }, 'Opens'), h('b', null, e.opens)),
        h('div', { class: 'metric' }, h('span', { class: 'muted small' }, 'Clicks'), h('b', null, e.clicks)),
        h('div', { class: 'metric' }, h('span', { class: 'muted small' }, 'First open'), h('b', { style: 'font-size:13px;padding-top:4px' }, e.first_open ? MT.when(e.first_open) : '–'))),
      h('ul', { class: 'timeline' }, items));
  },
};
