// The server's home page: a status check for your deployment, with setup hints for anything missing.
const webpush = require('web-push');

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

module.exports = (req, res) => {
  const db = !!process.env.SUPABASE_URL && !!(process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY);
  const push = !!process.env.VAPID_PUBLIC && !!process.env.VAPID_PRIVATE;
  const google = !!process.env.SUPABASE_ANON_KEY;
  const row = (ok, label, hint) => `<li>${ok ? '✅' : '⬜️'} ${label}${!ok && hint ? `<div class="hint">${hint}</div>` : ''}</li>`;
  let vapidHint = '';
  if (!push) {
    const k = webpush.generateVAPIDKeys(); // freshly made for you; nothing is stored
    vapidHint = `Add these two values in Vercel, then redeploy:<br><code>VAPID_PUBLIC = ${esc(k.publicKey)}</code><br><code>VAPID_PRIVATE = ${esc(k.privateKey)}</code><br>(New keys appear each time you reload this page. Use one pair.)`;
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.status(200).end(`<!doctype html><meta name="viewport" content="width=device-width"><title>Mail Tracker server</title>
<style>body{font:16px/1.6 system-ui;max-width:600px;margin:3rem auto;padding:0 20px;color:#222}h1{font-weight:600}
ul{list-style:none;padding:0}li{margin:10px 0}.hint{font-size:14px;color:#555;margin:4px 0 0 28px}code{font-size:12px;word-break:break-all;background:#f3f3f3;padding:2px 4px;border-radius:4px}
.muted{color:#777;font-size:14px}a{color:inherit}</style>
<h1>Mail Tracker server</h1>
<ul>
${row(db, 'Database connected', 'Add SUPABASE_URL and SUPABASE_SERVICE_KEY in Vercel > Settings > Environment Variables, then redeploy.')}
${row(push, 'Phone and iPad alerts (optional)', vapidHint)}
${row(google, 'Sign in with Google (optional)', 'See the README section "Optional: Sign in with Google".')}
</ul>
<p>${db ? 'Ready. Paste this page\'s address into the Mail Tracker extension to connect.' : 'Finish the database step to start tracking.'}</p>
<p><a href="/app/">Mobile app</a> · <a href="/optout/">Opt out of tracking</a> · <a href="https://github.com/Karnan-1/mail-tracker">GitHub</a></p>
<p class="muted">Mail Tracker · MADE by Goutham · open source (MIT)</p>`);
};
