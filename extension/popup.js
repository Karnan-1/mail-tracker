const { h } = MT;

document.getElementById('panel').addEventListener('click', async () => {
  const win = await chrome.windows.getCurrent();
  try { await chrome.sidePanel.open({ windowId: win.id }); window.close(); } catch (e) { console.error(e); }
});

function render(state) {
  if (!state.server) {
    document.getElementById('metrics').replaceChildren();
    const btn = h('button', { class: 'primary', style: 'margin-top:8px' }, 'Set up');
    btn.addEventListener('click', () => { MT.send({ type: 'openSetup' }); window.close(); });
    document.getElementById('activity').replaceChildren(h('div', { class: 'empty' }, 'Connect Mail Tracker to your server to start tracking.', h('br'), btn));
    document.getElementById('sync').textContent = '';
    return;
  }
  const emails = state.emails || [];
  const weekAgo = Date.now() - 7 * 864e5;
  const week = emails.filter((e) => Date.parse(e.sent_at) > weekAgo);
  const opened = week.filter((e) => e.opens > 0).length;
  const m = document.getElementById('metrics');
  m.replaceChildren(
    h('div', { class: 'metric' }, h('span', { class: 'muted small' }, 'Sent (7 days)'), h('b', null, week.length)),
    h('div', { class: 'metric' }, h('span', { class: 'muted small' }, 'Opened'), h('b', null, week.length ? Math.round((opened / week.length) * 100) + '%' : '–')),
    h('div', { class: 'metric' }, h('span', { class: 'muted small' }, 'Clicks'), h('b', null, week.reduce((a, e) => a + Number(e.clicks || 0), 0))));

  const feed = [];
  for (const e of emails) for (const ev of e.events || []) feed.push({ e, ev });
  feed.sort((a, b) => Date.parse(b.ev.at) - Date.parse(a.ev.at));
  const unopened = emails.filter((e) => !e.opens).slice(0, 3);

  const list = document.getElementById('activity');
  const rows = feed.slice(0, 12).map(({ e, ev }) => h('div', { class: 'item', title: e.subject },
    h('div', { class: 'row spread' },
      h('span', { class: 'who' }, `${MT.who(e)} ${ev.kind === 'click' ? 'clicked a link' : 'opened'}`),
      h('span', { class: 'muted small' }, MT.when(ev.at))),
    h('div', { class: 'subj' }, e.subject || '(no subject)')));
  for (const e of unopened) rows.push(h('div', { class: 'item', title: e.subject },
    h('div', { class: 'row spread' }, h('span', { class: 'who muted' }, `${MT.who(e)} · not opened`), h('span', { class: 'muted small' }, MT.when(e.sent_at))),
    h('div', { class: 'subj' }, e.subject || '(no subject)')));
  list.replaceChildren(...(rows.length ? rows : [h('div', { class: 'empty' }, 'Send a tracked email from Gmail and its opens show up here.')]));
  document.getElementById('sync').textContent = state.lastError ? (state.lastError === 'signed-out' ? 'Sign in again' : 'Offline') : state.lastSync ? 'Synced ' + MT.when(state.lastSync) : '';
}

(async () => {
  MT.send({ type: 'clearUnread' });
  render(await MT.send({ type: 'state' }));
  await MT.send({ type: 'refresh' });
  render(await MT.send({ type: 'state' }));
})();
