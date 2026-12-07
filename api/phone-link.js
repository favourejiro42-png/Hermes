// Hermes phone linking: one-time codes, bound to ONE phone number and ONE account.
//
// Why a server endpoint? Firestore security rules cannot generate random numbers or compare hashes,
// so the code is created and checked here (firebase-admin), and the rules then make sure clients can
// never write phone fields themselves. Layers, in order:
//   1. Same-origin + signed-in (Firebase ID token) requests only
//   2. Country allow-list and per-country number format (re-validated here, not just in the app)
//   3. Rate limits per account, per number and per network address
//   4. 6-digit random code, stored only as an HMAC hash bound to uid + number, 10 minute expiry, 5 tries, single use
//   5. First-claim-wins: a number can belong to one account only (phoneNumbers/{digits})
//   6. firestore.rules: clients cannot create or edit phone fields, claims or challenges
//
// IMPORTANT: there is no SMS in this flow, so a linked number is "linked", not "verified by SMS".
const admin = require('firebase-admin');
const crypto = require('crypto');

const COUNTRIES = {
  '+234': { name: 'Nigeria', re: /^[789][01]\d{8}$/, strip0: true },
  '+1': { name: 'United States', re: /^[2-9]\d{2}[2-9]\d{6}$/, strip0: false },
  '+34': { name: 'Spain', re: /^[6-9]\d{8}$/, strip0: false },
  '+213': { name: 'Algeria', re: /^[567]\d{8}$/, strip0: true },
  '+63': { name: 'Philippines', re: /^9\d{9}$/, strip0: true }
};
const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const HOUR = 3600 * 1000, DAY = 24 * HOUR;

function getAdminApp() {
  if (admin.apps.length) return admin.app();
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error('Missing FIREBASE_SERVICE_ACCOUNT_JSON environment variable.');
  const serviceAccount = JSON.parse(raw);
  if (serviceAccount.private_key) serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
  return admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
}
function reply(res, status, body) { res.setHeader('Cache-Control', 'no-store'); res.status(status).json(body); }

function secretKey() {
  if (process.env.PHONE_LINK_SECRET) return Buffer.from(process.env.PHONE_LINK_SECRET);
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '';
  return crypto.createHash('sha256').update('hermes-phone-link|' + raw).digest(); // server-only secret
}
const codeHash = (uid, phone, code) => crypto.createHmac('sha256', secretKey()).update(`${uid}|${phone}|${code}`).digest('hex');
const sha = value => crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 40);

function parsePhone(country, number) {
  const rule = COUNTRIES[country];
  if (!rule || typeof number !== 'string' || number.length > 24) return null;
  let national = number.replace(/[\s().-]/g, '');
  if (!/^\d+$/.test(national)) return null;
  if (rule.strip0) national = national.replace(/^0/, '');
  if (!rule.re.test(national)) return null;
  const e164 = country + national;
  return { e164, digits: e164.slice(1), country, name: rule.name };
}

// Rate limit specs: [docId, window, max]. All checked first, then all recorded, inside one transaction.
async function checkLimits(tx, db, specs, now) {
  const loaded = [];
  for (const [id, windowMs, max] of specs) {
    const ref = db.collection('phoneLinkLimits').doc(id);
    const snap = await tx.get(ref);
    const hits = (snap.exists ? snap.data().hits || [] : []).filter(t => now - t < DAY);
    loaded.push({ ref, hits, windowMs, max });
  }
  for (const item of loaded) {
    const recent = item.hits.filter(t => now - t < item.windowMs);
    if (recent.length >= item.max) return { ok: false, retryAfter: Math.max(1, Math.ceil((recent[0] + item.windowMs - now) / 1000)) };
  }
  return { ok: true, loaded };
}

async function requestCode(db, uid, ip, body) {
  const phone = parsePhone(body.country, body.number);
  if (!phone) return [400, { error: 'Enter a valid number for Nigeria, United States, Spain, Algeria or the Philippines.' }];
  const now = Date.now();
  let result;
  await db.runTransaction(async tx => {
    const claimRef = db.collection('phoneNumbers').doc(phone.digits);
    const claim = await tx.get(claimRef);
    const limits = await checkLimits(tx, db, [
      [`u_${uid}`, HOUR, 5], [`u_${uid}`, DAY, 10], [`n_${phone.digits}`, DAY, 5], [`ip_${sha(ip)}`, HOUR, 20]
    ], now);
    if (claim.exists && claim.data().uid !== uid) { result = [409, { error: 'That number is already linked to another Hermes account.' }]; return; }
    if (claim.exists && claim.data().uid === uid) { result = [200, { ok: true, alreadyLinked: true, phone: phone.e164 }]; return; }
    if (!limits.ok) { result = [429, { error: 'Too many attempts. Please wait and try again.', retryAfter: limits.retryAfter }]; return; }
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    for (const item of limits.loaded) tx.set(item.ref, { hits: item.hits.concat([now]) });
    tx.set(db.collection('phoneChallenges').doc(uid), { phone: phone.e164, hash: codeHash(uid, phone.e164, code), attempts: 0, createdAt: now, expiresAt: now + CODE_TTL_MS });
    result = [200, { ok: true, code, phone: phone.e164, expiresInSeconds: CODE_TTL_MS / 1000 }];
  });
  return result;
}

async function confirmCode(db, uid, body) {
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (!/^\d{6}$/.test(code)) return [400, { error: 'Enter the 6-digit code.' }];
  let result;
  await db.runTransaction(async tx => {
    const challengeRef = db.collection('phoneChallenges').doc(uid);
    const challenge = await tx.get(challengeRef);
    if (!challenge.exists) { result = [400, { error: 'No active code. Request a new one.' }]; return; }
    const data = challenge.data();
    if (Date.now() > data.expiresAt) { tx.delete(challengeRef); result = [400, { error: 'That code expired. Request a new one.' }]; return; }
    if (data.attempts >= MAX_ATTEMPTS) { tx.delete(challengeRef); result = [429, { error: 'Too many wrong tries. Request a new code.' }]; return; }
    const expected = Buffer.from(codeHash(uid, data.phone, code), 'hex'), actual = Buffer.from(data.hash, 'hex');
    const match = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    const digits = data.phone.slice(1);
    const claimRef = db.collection('phoneNumbers').doc(digits), userRef = db.collection('users').doc(uid);
    const [claim, user] = [await tx.get(claimRef), await tx.get(userRef)];
    const oldPhone = user.exists ? user.data().phoneNumber : '';
    const oldRef = oldPhone && oldPhone !== data.phone ? db.collection('phoneNumbers').doc(String(oldPhone).slice(1)) : null;
    const oldClaim = oldRef ? await tx.get(oldRef) : null;
    if (!match) {
      const left = MAX_ATTEMPTS - data.attempts - 1;
      tx.update(challengeRef, { attempts: data.attempts + 1 });
      result = [400, { error: left > 0 ? `Incorrect code. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Incorrect code. Request a new one.', attemptsLeft: left }];
      return;
    }
    if (claim.exists && claim.data().uid !== uid) { tx.delete(challengeRef); result = [409, { error: 'That number is already linked to another Hermes account.' }]; return; }
    const ts = admin.firestore.FieldValue.serverTimestamp();
    if (oldClaim && oldClaim.exists && oldClaim.data().uid === uid) tx.delete(oldRef);
    tx.set(claimRef, { uid, phone: data.phone, linkedAt: ts });
    tx.set(userRef, { phoneNumber: data.phone, phoneLinked: true, phoneStatus: 'linked', phoneLinkedAt: ts }, { merge: true });
    tx.delete(challengeRef);
    result = [200, { ok: true, phone: data.phone }];
  });
  return result;
}

async function unlink(db, uid) {
  await db.runTransaction(async tx => {
    const userRef = db.collection('users').doc(uid);
    const user = await tx.get(userRef);
    const phone = user.exists ? user.data().phoneNumber : '';
    const claimRef = phone ? db.collection('phoneNumbers').doc(String(phone).slice(1)) : null;
    const claim = claimRef ? await tx.get(claimRef) : null;
    if (claim && claim.exists && claim.data().uid === uid) tx.delete(claimRef);
    tx.set(userRef, { phoneNumber: '', phoneLinked: false, phoneStatus: 'none' }, { merge: true });
    tx.delete(db.collection('phoneChallenges').doc(uid));
  });
  return [200, { ok: true }];
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return reply(res, 405, { error: 'Method not allowed.' });
  try {
    // Layer 1: same-origin only, signed-in only
    const origin = req.headers.origin;
    if (origin) { let host = ''; try { host = new URL(origin).host; } catch {} if (host !== req.headers.host) return reply(res, 403, { error: 'Request not allowed.' }); }
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) return reply(res, 401, { error: 'Sign in is required.' });
    const app = getAdminApp();
    const decoded = await admin.auth(app).verifyIdToken(token);
    const db = admin.firestore(app);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
    let out;
    if (body.action === 'request') out = await requestCode(db, decoded.uid, ip, body);
    else if (body.action === 'confirm') out = await confirmCode(db, decoded.uid, body);
    else if (body.action === 'unlink') out = await unlink(db, decoded.uid);
    else out = [400, { error: 'Unknown action.' }];
    return reply(res, out[0], out[1]);
  } catch (error) {
    console.error('phone-link failed:', error);
    return reply(res, 500, { error: 'Phone linking is unavailable right now.' });
  }
};
