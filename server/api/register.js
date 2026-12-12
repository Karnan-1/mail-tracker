const { rpc, cors, getOwnerKey, readJson, UUID_RE } = require('../lib/sb');

// Called by the extension right after you press Send on a tracked email.
module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const key = await getOwnerKey(req);
  if (!key) return res.status(401).json({ error: 'not signed in' });
  const b = await readJson(req);
  if (!UUID_RE.test(b.id || '')) return res.status(400).json({ error: 'bad id' });
  const recipients = Array.isArray(b.recipients) ? b.recipients.slice(0, 100).map((r) => ({
    name: String(r.name || '').slice(0, 200), email: String(r.email || '').slice(0, 320), type: String(r.type || 'to').slice(0, 3),
  })) : [];
  const links = Array.isArray(b.links) ? b.links.slice(0, 500).map((l) => String(l).slice(0, 4000)) : [];
  try {
    const out = await rpc('mt_register', {
      p_key: key, p_id: b.id, p_sender: b.sender || null, p_recipients: recipients,
      p_subject: b.subject || '', p_links: links, p_sent_at: b.sentAt || new Date().toISOString(),
    });
    res.status(200).json(out && typeof out === 'object' ? out : { ok: true });
  } catch (e) {
    console.error(e.message);
    res.status(500).json({ error: 'register failed' });
  }
};
