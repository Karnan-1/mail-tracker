const { rpc, cors, readJson } = require('../lib/sb');

// POST /api/optout { email }  Recipients block tracking of emails sent to their address.
// Only a SHA-256 hash of the address is stored.
module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const b = await readJson(req);
  const email = String(b.email || '').trim().slice(0, 320);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  try {
    await rpc('mt_optout', { p_email: email });
    res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e.message);
    res.status(500).json({ error: 'Something went wrong. Try again.' });
  }
};
