const crypto = require('crypto');

// ---- configuration (set these in Vercel > Project > Settings > Environment Variables) ----
const SUPABASE_URL = process.env.SUPABASE_URL;
// Preferred: the service_role / secret key. Older installs may use the publishable key + SERVER_SECRET.
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY;
// Used only for Google sign-in (optional): the public anon / publishable key.
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || null;
const SERVER_SECRET = process.env.SERVER_SECRET || null;
// Mixed into Google-account owner keys so they can't be guessed. Any long random string.
const OWNER_PEPPER = process.env.OWNER_PEPPER || process.env.IP_SALT || '';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function rpc(fn, args) {
  const headers = { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' };
  if (/^eyJ/.test(SUPABASE_KEY || '')) headers.Authorization = `Bearer ${SUPABASE_KEY}`;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(args) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${fn} failed: ${r.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

// Turns a User-Agent into a short label. The raw string is never stored.
function describeDevice(ua) {
  ua = ua || '';
  if (/GoogleImageProxy|ggpht\.com/i.test(ua)) return { device: 'Gmail (device hidden)', proxy: true };
  if (/YahooMailProxy/i.test(ua)) return { device: 'Yahoo Mail (device hidden)', proxy: true };
  if (/Outlook-iOS|Outlook-Android/i.test(ua)) return { device: 'Outlook mobile', proxy: false };
  if (/Microsoft Outlook|ms-office|MSOffice/i.test(ua)) return { device: 'Outlook desktop', proxy: false };
  if (/^Mozilla\/5\.0$/.test(ua.trim())) return { device: 'Apple Mail (privacy proxy)', proxy: true };
  let os = '';
  if (/iPhone/.test(ua)) os = 'iPhone';
  else if (/iPad/.test(ua)) os = 'iPad';
  else if (/Android/.test(ua)) os = 'Android';
  else if (/Macintosh|Mac OS X/.test(ua)) os = 'Mac';
  else if (/Windows/.test(ua)) os = 'Windows';
  else if (/Linux/.test(ua)) os = 'Linux';
  let app = '';
  if (/Thunderbird/.test(ua)) app = 'Thunderbird';
  else if (/Edg\//.test(ua)) app = 'Edge';
  else if (/Chrome\//.test(ua)) app = 'Chrome';
  else if (/Firefox\//.test(ua)) app = 'Firefox';
  else if (/AppleWebKit/.test(ua) && /Mobile/.test(ua)) app = 'Apple Mail';
  else if (/Safari\//.test(ua)) app = 'Safari';
  else if (/AppleWebKit/.test(ua)) app = 'Apple Mail';
  return { device: [app, os].filter(Boolean).join(' on ') || 'Unknown device', proxy: false };
}

// What gets recorded about an open or click: a device label and, if the owner allows it, city and country.
// No IP address and no raw User-Agent are stored (data minimisation, GDPR art. 5(1)(c)).
function visitor(req) {
  const { device, proxy } = describeDevice(req.headers['user-agent']);
  const dec = (v) => { try { return v ? decodeURIComponent(v) : null; } catch { return null; } };
  return {
    p_device: device,
    p_city: proxy ? null : dec(req.headers['x-vercel-ip-city']),
    p_country: proxy ? null : (req.headers['x-vercel-ip-country'] || null),
  };
}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-mt-key, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
}

// Who is calling? Either a private key (x-mt-key) or a Google sign-in token (Authorization: Bearer).
// Returns the owner key used by the database, or null.
async function getOwnerKey(req) {
  const k = req.headers['x-mt-key'];
  if (typeof k === 'string' && k.length >= 32) return k;
  const auth = req.headers.authorization || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (m && SUPABASE_ANON_KEY) {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${m[1]}` } });
    if (!r.ok) return null;
    const user = await r.json();
    if (!user || !user.id) return null;
    return crypto.createHash('sha256').update(`google:${user.id}:${OWNER_PEPPER}`).digest('hex');
  }
  return null;
}

async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return {}; } }
  return {};
}

function publicUrl(req) {
  const host = process.env.PUBLIC_URL || (req && req.headers.host ? `https://${req.headers.host}` : null)
    || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : null);
  return host;
}

module.exports = {
  rpc, visitor, cors, getOwnerKey, readJson, publicUrl, describeDevice, UUID_RE,
  SERVER_SECRET, SUPABASE_URL, SUPABASE_ANON_KEY,
};
