// Daily cleanup (Vercel Cron, see vercel.json): deletes FOREVER
//   1. expired Updates (statuses older than 24 h) with their views, and their photo/video files
//   2. expired disappearing messages with their voice-note/file attachments
// Files live in Supabase Storage; deleting them needs the service role key (a SECRET: only ever put it in Vercel).
// Required Vercel variables:  CRON_SECRET  (any long random text; Vercel sends it automatically to cron jobs)
// Optional but recommended:   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_BUCKET (defaults to chat-media)
// Without the Supabase variables the database records are still deleted, but the files stay in storage.
const admin = require('firebase-admin');
const crypto = require('crypto');

const clean = value => String(value || '').trim().replace(/^["']+|["']+$/g, '').trim();
function getAdminApp() {
  if (admin.apps.length) return admin.app();
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error('Missing FIREBASE_SERVICE_ACCOUNT_JSON environment variable.');
  const serviceAccount = JSON.parse(raw);
  if (serviceAccount.private_key) serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
  return admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
}
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const bucketName = () => clean(process.env.SUPABASE_BUCKET) || 'chat-media';
function pathFromUrl(url) {
  const m = String(url || '').match(/\/object\/public\/([^/]+)\/(.+?)(?:\?.*)?$/);
  return m && m[1] === bucketName() ? decodeURIComponent(m[2]) : null;
}
async function deleteFiles(paths) {
  const base = clean(process.env.SUPABASE_URL).replace(/\/$/, ''), key = clean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const unique = [...new Set(paths.filter(Boolean))];
  if (!unique.length) return { deleted: 0, skipped: false };
  if (!base || !key) return { deleted: 0, skipped: true };
  let deleted = 0;
  for (let i = 0; i < unique.length; i += 100) {
    const batch = unique.slice(i, i + 100);
    try {
      const r = await fetch(`${base}/storage/v1/object/${bucketName()}`, { method: 'DELETE', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: batch }) });
      if (r.ok) deleted += batch.length; else console.error('Storage delete failed', r.status);
    } catch (error) { console.error('Storage delete error:', error.message); }
  }
  return { deleted, skipped: false };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
  const secret = clean(process.env.CRON_SECRET);
  if (!secret) return res.status(500).json({ error: 'Set the CRON_SECRET variable in Vercel first.' });
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ') || !same(header.slice(7), secret)) return res.status(401).json({ error: 'Not allowed.' });
  try {
    const db = admin.firestore(getAdminApp()), now = Date.now(), report = { statuses: 0, messages: 0, files: 0, filesSkipped: false };
    const files = [];
    for (let round = 0; round < 6; round++) { // drain in chunks so one run cannot time out
      const snap = await db.collection('statuses').where('expiresAtMs', '<', now).limit(200).get();
      if (snap.empty) break;
      for (const d of snap.docs) { files.push(pathFromUrl(d.data().mediaUrl)); if (typeof db.recursiveDelete === 'function') await db.recursiveDelete(d.ref); else await d.ref.delete(); report.statuses++; }
    }
    const convs = await db.collection('conversations').where('hasDisappearing', '==', true).limit(500).get();
    for (const conv of convs.docs) {
      for (let round = 0; round < 6; round++) {
        const snap = await conv.ref.collection('messages').where('expiresAtMs', '<', now).limit(200).get();
        if (snap.empty) break;
        for (const m of snap.docs) { const v = m.data(); files.push(pathFromUrl(v.voiceUrl), pathFromUrl(v.fileUrl)); await m.ref.delete(); report.messages++; }
      }
    }
    const result = await deleteFiles(files); report.files = result.deleted; report.filesSkipped = result.skipped;
    return res.status(200).json({ ok: true, ...report });
  } catch (error) { console.error('cleanup failed:', error); return res.status(500).json({ error: 'Cleanup failed.' }); }
};
