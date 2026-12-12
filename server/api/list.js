const { rpc, cors, getOwnerKey } = require('../lib/sb');

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  const key = await getOwnerKey(req);
  if (!key) return res.status(401).json({ error: 'not signed in' });
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.query.since) {
      const since = new Date(String(req.query.since));
      if (isNaN(since)) return res.status(400).json({ error: 'bad since' });
      const events = await rpc('mt_events_since', { p_key: key, p_since: since.toISOString() });
      return res.status(200).json({ events });
    }
    const emails = await rpc('mt_list', { p_key: key, p_limit: Math.min(parseInt(req.query.limit, 10) || 300, 1000) });
    res.status(200).json({ emails });
  } catch (e) {
    console.error(e.message);
    res.status(500).json({ error: 'list failed' });
  }
};
