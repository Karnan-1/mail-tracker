const { rpc, visitor, UUID_RE } = require('../lib/sb');
const { recordAndNotify } = require('../lib/push');

function safeUrl(u) {
  try {
    const url = new URL(u);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

module.exports = async (req, res) => {
  const id = String(req.query.id || '');
  const idx = parseInt(req.query.idx, 10);
  let target = null;
  if (UUID_RE.test(id) && Number.isInteger(idx) && idx >= 0 && idx < 500) {
    try {
      target = await recordAndNotify(id, 'click', idx, visitor(req));
    } catch (e) {
      console.error(e.message);
      try { target = await rpc('mt_link', { p_id: id, p_link_index: idx }); } catch {}
    }
  }
  target = target && safeUrl(target);
  res.setHeader('Cache-Control', 'no-store');
  if (target) {
    res.statusCode = 302;
    res.setHeader('Location', target);
    return res.end();
  }
  res.statusCode = 404;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end('<!doctype html><meta name="viewport" content="width=device-width"><title>Link unavailable</title><body style="font-family:system-ui;padding:3rem;color:#333"><h1 style="font-weight:500">This link isn\'t available</h1><p>Please ask the sender to share it again.</p></body>');
};
