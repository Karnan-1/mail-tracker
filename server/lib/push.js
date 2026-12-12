const webpush = require('web-push');
const { rpc, SERVER_SECRET } = require('./sb');

const PUB = process.env.VAPID_PUBLIC;
const PRIV = process.env.VAPID_PRIVATE;
const SUBJECT = process.env.PUBLIC_URL
  || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'https://github.com/Karnan-1/mail-tracker');
if (PUB && PRIV) webpush.setVapidDetails(SUBJECT, PUB, PRIV);

function who(recipients) {
  const r = (recipients || [])[0];
  if (!r) return 'Someone';
  const extra = recipients.length > 1 ? ` +${recipients.length - 1}` : '';
  return (r.name && r.name !== r.email ? r.name : r.email) + extra;
}

function host(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'a link'; } }

// Records an open or click and alerts the owner's phones/tablets. Returns the click target (if any).
async function recordAndNotify(id, kind, linkIndex, info) {
  const rec = await rpc('mt_record', { p_secret: SERVER_SECRET, p_id: id, p_kind: kind, p_link_index: linkIndex, ...info });
  if (!rec || !rec.found) return null;
  if (rec.logged && rec.subs && rec.subs.length && PUB && PRIV) {
    const where = [info.p_device, info.p_city].filter(Boolean).join(' · ');
    const payload = JSON.stringify({
      title: kind === 'click' ? `${who(rec.recipients)} clicked a link` : `${who(rec.recipients)} opened your email`,
      body: kind === 'click' ? `${host(rec.url)} · ${rec.subject || '(no subject)'}` : (rec.subject || '(no subject)') + (where ? `\n${where}` : ''),
      tag: `mt-${id}-${kind}`,
      url: `/app/#e=${id}`,
    });
    await Promise.race([
      Promise.allSettled(rec.subs.map(async (s) => {
        try {
          await webpush.sendNotification(s, payload, { TTL: 3600, urgency: 'high' });
        } catch (e) {
          if (e.statusCode === 404 || e.statusCode === 410) {
            await rpc('mt_push_drop', { p_secret: SERVER_SECRET, p_endpoint: s.endpoint }).catch(() => {});
          } else console.error('push', e.statusCode);
        }
      })),
      new Promise((r) => setTimeout(r, 4000)),
    ]);
  }
  return rec.url || null;
}

module.exports = { recordAndNotify };
