const { rpc, cors, getOwnerKey, readJson, UUID_RE, SUPABASE_URL, SUPABASE_ANON_KEY } = require('../lib/sb');

// GET  /api/account?action=config            public: what this server supports (no auth)
// GET  /api/account?action=settings          your privacy settings
// POST /api/account?action=settings          { retention_days, collect_location }
// GET  /api/account?action=export            all your data as JSON (GDPR art. 15 / 20)
// POST /api/account?action=delete_email      { id }
// POST /api/account?action=delete_all        erase everything (GDPR art. 17)
module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  res.setHeader('Cache-Control', 'no-store');
  const action = String(req.query.action || '');
  if (action === 'config') {
    return res.status(200).json({
      name: 'Mail Tracker',
      version: '2.0.0',
      push: !!process.env.VAPID_PUBLIC,
      google: SUPABASE_ANON_KEY ? { supabaseUrl: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY } : null,
    });
  }
  const key = await getOwnerKey(req);
  if (!key) return res.status(401).json({ error: 'not signed in' });
  try {
    if (action === 'settings' && req.method === 'GET') return res.status(200).json(await rpc('mt_settings', { p_key: key }));
    if (action === 'export') {
      res.setHeader('Content-Disposition', 'attachment; filename="mail-tracker-export.json"');
      return res.status(200).json(await rpc('mt_export', { p_key: key }));
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
    const b = await readJson(req);
    if (action === 'settings') {
      const days = b.retention_days == null ? null : parseInt(b.retention_days, 10);
      const loc = typeof b.collect_location === 'boolean' ? b.collect_location : null;
      return res.status(200).json(await rpc('mt_settings', { p_key: key, p_retention_days: Number.isFinite(days) ? days : null, p_collect_location: loc }));
    }
    if (action === 'delete_email') {
      if (!UUID_RE.test(b.id || '')) return res.status(400).json({ error: 'bad id' });
      return res.status(200).json({ ok: await rpc('mt_delete_email', { p_key: key, p_id: b.id }) });
    }
    if (action === 'delete_all') return res.status(200).json(await rpc('mt_delete_all', { p_key: key }));
    res.status(400).json({ error: 'unknown action' });
  } catch (e) {
    console.error(e.message);
    res.status(500).json({ error: 'account request failed' });
  }
};
