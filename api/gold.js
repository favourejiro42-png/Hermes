// Hermes Gold: admin chats, activation codes and plan status. All plan changes happen HERE (firebase-admin),
// never in the browser: firestore.rules block clients from writing goldUntil/goldSince/plan.
//
//   ensureAdminChat  any signed-in user  -> creates the "Hermes Admin" chat (admin_<uid>) if missing
//   lookup           admin only          -> find a user by email and make sure their admin chat exists
//   issue            admin only          -> make a one-time activation code for ONE user, sent into their admin chat
//   redeem           the user            -> turn a code into 30 days of Gold (code is bound to that user, single use)
//   revoke           admin only          -> remove Gold from a user
//
// Admin = the Google-verified account favourejiro768@gmail.com (override with ADMIN_EMAIL). A password account that merely
// uses that address does NOT count: the token must say email_verified and sign_in_provider google.com.
const admin = require('firebase-admin');
const crypto = require('crypto');

const clean = value => String(value || '').trim().replace(/^["']+|["']+$/g, '').trim();
const ADMIN_EMAIL = (clean(process.env.ADMIN_EMAIL) || 'favourejiro768@gmail.com').toLowerCase();
const DAY = 24 * 3600 * 1000, HOUR = 3600 * 1000;
const GOLD_DAYS = 30, CODE_TTL_MS = 14 * DAY;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I confusion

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
  if (process.env.GOLD_CODE_SECRET) return Buffer.from(process.env.GOLD_CODE_SECRET);
  return crypto.createHash('sha256').update('hermes-gold|' + (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '')).digest();
}
const codeId = normalized => crypto.createHmac('sha256', secretKey()).update('gold|' + normalized).digest('hex').slice(0, 40);
const normalizeCode = input => String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^HG/, '');
function makeCode() {
  let raw = ''; for (let i = 0; i < 12; i++) raw += ALPHABET[crypto.randomInt(0, ALPHABET.length)];
  return { raw, display: `HG-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}` };
}
const isAdminToken = decoded => decoded.email_verified === true && String(decoded.email || '').toLowerCase() === ADMIN_EMAIL && decoded.firebase && decoded.firebase.sign_in_provider === 'google.com';

async function adminAccount() {
  try { return await admin.auth().getUserByEmail(ADMIN_EMAIL); } catch { return null; }
}
// Creates conversations/admin_<uid> (members: admin + user) with a welcome message. Safe to call repeatedly.
async function ensureChat(db, adminUid, uid, name) {
  const convRef = db.collection('conversations').doc('admin_' + uid);
  const welcomeRef = convRef.collection('messages').doc();
  const now = Date.now();
  await db.runTransaction(async tx => {
    const snap = await tx.get(convRef);
    if (snap.exists) return;
    const ts = admin.firestore.FieldValue.serverTimestamp();
    tx.set(convRef, {
      members: [adminUid, uid], isGroup: false, adminChat: true, createdBy: adminUid,
      memberNames: { [adminUid]: 'Hermes Admin', [uid]: name || 'Hermes member' },
      lastMessage: 'Welcome to Hermes', updatedAt: ts, createdAt: ts
    });
    tx.set(welcomeRef, { text: 'Welcome to Hermes! This is the official Hermes Admin chat. Send your payment receipt for Hermes Gold here, or ask any question.', senderId: adminUid, createdAt: ts });
  });
  return convRef.id;
}
async function takeHit(db, id, windowMs, max) {
  const ref = db.collection('goldLimits').doc(id); const now = Date.now(); let out = { ok: true };
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const hits = (snap.exists ? snap.data().hits || [] : []).filter(t => now - t < windowMs);
    if (hits.length >= max) { out = { ok: false, retryAfter: Math.max(1, Math.ceil((hits[0] + windowMs - now) / 1000)) }; return; }
    tx.set(ref, { hits: hits.concat([now]) });
  });
  return out;
}

async function redeem(db, uid, body) {
  const limit = await takeHit(db, 'redeem_' + uid, HOUR, 10);
  if (!limit.ok) return [429, { error: 'Too many tries. Please wait a while and try again.', retryAfter: limit.retryAfter }];
  const normalized = normalizeCode(body.code);
  if (!/^[A-Z0-9]{12}$/.test(normalized)) return [400, { error: 'That code does not look right. It looks like HG-XXXX-XXXX-XXXX.' }];
  let result;
  await db.runTransaction(async tx => {
    const codeRef = db.collection('goldCodes').doc(codeId(normalized)), userRef = db.collection('users').doc(uid);
    const code = await tx.get(codeRef), user = await tx.get(userRef);
    const now = Date.now();
    if (!code.exists || code.data().uid !== uid) { result = [400, { error: 'That code is not valid for this account.' }]; return; }
    const data = code.data();
    if (data.redeemed) { result = [400, { error: 'That code has already been used.' }]; return; }
    if (now > data.expiresAt) { result = [400, { error: 'That code has expired. Ask the admin for a new one.' }]; return; }
    const current = user.exists && Number(user.data().goldUntil) > now ? Number(user.data().goldUntil) : now;
    const goldUntil = current + (data.days || GOLD_DAYS) * DAY;
    tx.update(codeRef, { redeemed: true, redeemedAt: now });
    tx.set(userRef, { goldUntil, goldSince: (user.exists && user.data().goldSince) || now, plan: 'gold' }, { merge: true });
    result = [200, { ok: true, goldUntil, days: data.days || GOLD_DAYS }];
  });
  return result;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return reply(res, 405, { error: 'Method not allowed.' });
  try {
    const origin = req.headers.origin;
    if (origin) { let host = ''; try { host = new URL(origin).host; } catch {} if (host !== req.headers.host) return reply(res, 403, { error: 'Request not allowed.' }); }
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) return reply(res, 401, { error: 'Sign in is required.' });
    const app = getAdminApp();
    const decoded = await admin.auth(app).verifyIdToken(token);
    const db = admin.firestore(app);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const action = body.action;

    if (action === 'ensureAdminChat') {
      const adminUser = await adminAccount();
      if (!adminUser) return reply(res, 200, { ok: false, pending: true });
      if (adminUser.uid === decoded.uid) return reply(res, 200, { ok: true, self: true });
      const userDoc = await db.collection('users').doc(decoded.uid).get();
      const name = (userDoc.exists && userDoc.data().displayName) || decoded.name || String(decoded.email || '').split('@')[0] || 'Hermes member';
      const conversationId = await ensureChat(db, adminUser.uid, decoded.uid, name);
      return reply(res, 200, { ok: true, conversationId });
    }
    if (action === 'redeem') { const out = await redeem(db, decoded.uid, body); return reply(res, out[0], out[1]); }

    // Everything below is admin-only
    if (!isAdminToken(decoded)) return reply(res, 403, { error: 'Admin only.' });
    const adminUser = await adminAccount();
    if (!adminUser || adminUser.uid !== decoded.uid) return reply(res, 403, { error: 'Admin only.' });

    if (action === 'users') {
      const users = []; let pageToken;
      do {
        const page = await admin.auth(app).listUsers(1000, pageToken); pageToken = page.pageToken;
        const docs = page.users.length ? await db.getAll(...page.users.map(u => db.collection('users').doc(u.uid))) : [];
        page.users.forEach((u, i) => {
          if (u.uid === decoded.uid) return; const d = docs[i].data() || {};
          users.push({ uid: u.uid, name: d.displayName || u.displayName || 'Hermes member', email: u.email || '', phone: d.phoneNumber || u.phoneNumber || '', goldUntil: Number(d.goldUntil) || 0, joined: Date.parse(u.metadata.creationTime) || 0 });
        });
      } while (pageToken);
      return reply(res, 200, { ok: true, users: users.sort((a, b) => b.joined - a.joined) });
    }
    if (action === 'open') {
      const target = await admin.auth(app).getUser(String(body.uid || ''));
      return reply(res, 200, { ok: true, conversationId: await ensureChat(db, decoded.uid, target.uid, target.displayName || 'Hermes member') });
    }
    if (action === 'lookup') {
      const email = String(body.email || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return reply(res, 400, { error: 'Enter a valid email address.' });
      let target; try { target = await admin.auth().getUserByEmail(email); } catch { return reply(res, 404, { error: 'No Hermes account uses that email.' }); }
      if (target.uid === decoded.uid) return reply(res, 400, { error: 'That is your own account.' });
      const conversationId = await ensureChat(db, decoded.uid, target.uid, target.displayName || email.split('@')[0]);
      const userDoc = await db.collection('users').doc(target.uid).get();
      return reply(res, 200, { ok: true, uid: target.uid, email, name: (userDoc.exists && userDoc.data().displayName) || target.displayName || email.split('@')[0], conversationId, goldUntil: userDoc.exists ? Number(userDoc.data().goldUntil) || 0 : 0 });
    }
    if (action === 'issue') {
      const uid = String(body.uid || '');
      if (!uid || uid === decoded.uid) return reply(res, 400, { error: 'Choose a user.' });
      let target; try { target = await admin.auth().getUser(uid); } catch { return reply(res, 404, { error: 'User not found.' }); }
      const userDoc = await db.collection('users').doc(uid).get();
      const conversationId = await ensureChat(db, decoded.uid, uid, (userDoc.exists && userDoc.data().displayName) || target.displayName || 'Hermes member');
      const { raw, display } = makeCode(), now = Date.now();
      const ts = admin.firestore.FieldValue.serverTimestamp();
      const convRef = db.collection('conversations').doc(conversationId);
      await db.runTransaction(async tx => {
        tx.set(db.collection('goldCodes').doc(codeId(raw)), { uid, days: GOLD_DAYS, redeemed: false, createdAt: now, expiresAt: now + CODE_TTL_MS, issuedBy: decoded.uid });
        tx.set(convRef.collection('messages').doc(), {
          text: `Hermes Gold activation code:\n${display}\n\nOpen Settings > Hermes Gold, paste this code and tap Activate. It works once, only on your account, and unlocks ${GOLD_DAYS} days of Gold.`,
          senderId: decoded.uid, createdAt: ts
        });
        tx.set(convRef, { lastMessage: 'Hermes Gold activation code', updatedAt: ts }, { merge: true });
      });
      return reply(res, 200, { ok: true, code: display, uid, days: GOLD_DAYS, expiresInDays: CODE_TTL_MS / DAY });
    }
    if (action === 'revoke') {
      const uid = String(body.uid || ''); if (!uid) return reply(res, 400, { error: 'Choose a user.' });
      await db.collection('users').doc(uid).set({ goldUntil: 0, plan: 'free' }, { merge: true });
      return reply(res, 200, { ok: true });
    }
    return reply(res, 400, { error: 'Unknown action.' });
  } catch (error) {
    console.error('gold failed:', error);
    return reply(res, 500, { error: 'Hermes Gold is unavailable right now.' });
  }
};
