const { rpc, cors, getOwnerKey, readJson } = require('../lib/sb');

// GET  /api/push            -> { publicKey }
// POST /api/push?action=subscribe   { subscription, label }
// POST /api/push?action=unsubscribe { endpoint }
// GET  /api/push?action=devices
module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  const action = String(req.query.action || '');
  if (req.method === 'GET' && !action) return res.status(200).json({ publicKey: process.env.VAPID_PUBLIC || null });
  const key = await getOwnerKey(req);
  if (!key) return res.status(401).json({ error: 'not signed in' });
  try {
    if (action === 'devices') {
      return res.status(200).json({ devices: await rpc('mt_push_devices', { p_key: key }) });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
    const b = await readJson(req);
    if (action === 'subscribe') {
      const s = b.subscription || {};
      if (!s.endpoint || !s.keys || !s.keys.p256dh || !s.keys.auth) return res.status(400).json({ error: 'bad subscription' });
      await rpc('mt_push_subscribe', { p_key: key, p_endpoint: s.endpoint, p_p256dh: s.keys.p256dh, p_auth: s.keys.auth, p_label: String(b.label || '').slice(0, 60) });
      return res.status(200).json({ ok: true });
    }
    if (action === 'unsubscribe') {
      await rpc('mt_push_unsubscribe', { p_key: key, p_endpoint: String(b.endpoint || '') });
      return res.status(200).json({ ok: true });
    }
    res.status(400).json({ error: 'unknown action' });
  } catch (e) {
    console.error(e.message);
    res.status(500).json({ error: 'push failed' });
  }
};
