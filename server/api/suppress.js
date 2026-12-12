const { rpc, cors, getOwnerKey, readJson, UUID_RE } = require('../lib/sb');

// Called when you view your own sent email, so your own views aren't counted as opens.
module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const key = await getOwnerKey(req);
  if (!key) return res.status(401).json({ error: 'not signed in' });
  const b = await readJson(req);
  const ids = (Array.isArray(b.ids) ? b.ids : [b.id]).filter((x) => UUID_RE.test(x || '')).slice(0, 50);
  try {
    await Promise.all(ids.map((id) => rpc('mt_suppress', { p_key: key, p_id: id, p_seconds: 30 })));
    res.status(200).json({ ok: true, count: ids.length });
  } catch (e) {
    console.error(e.message);
    res.status(500).json({ error: 'suppress failed' });
  }
};
