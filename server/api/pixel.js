const { visitor, UUID_RE } = require('../lib/sb');
const { recordAndNotify } = require('../lib/push');

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

module.exports = async (req, res) => {
  const id = String(req.query.id || '').replace(/\.gif$/i, '');
  if (UUID_RE.test(id)) {
    try {
      await recordAndNotify(id, 'open', null, visitor(req));
    } catch (e) {
      console.error(e.message);
    }
  }
  res.setHeader('Content-Type', 'image/gif');
  res.setHeader('Content-Length', GIF.length);
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, private, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.status(200).end(GIF);
};
