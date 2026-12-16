// Hermes groups and communities. Every change to members, admins, names and deletion happens HERE (firebase-admin),
// after checking who is asking. firestore.rules stop clients from editing these fields themselves.
//
//  Groups:      createGroup, updateGroup, addMembers, removeMember, setAdmin, leave, deleteGroup
//  Communities: createCommunity, requestJoin, cancelRequest, reviewRequest, deleteCommunity
//               (a community owns one chat room, "its group"; updateGroup/addMembers/removeMember/setAdmin/leave work on it too)
//
// Roles: owner = createdBy (the creator). Admins can edit, add/remove members and promote. Only the owner can demote an admin,
// delete the group/community, and remove an admin.
const admin = require('firebase-admin');

const GROUP_MAX = 100, COMMUNITY_MAX = 500;
function getAdminApp() {
  if (admin.apps.length) return admin.app();
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error('Missing FIREBASE_SERVICE_ACCOUNT_JSON environment variable.');
  const serviceAccount = JSON.parse(raw);
  if (serviceAccount.private_key) serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
  return admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
}
const reply = (res, status, body) => { res.setHeader('Cache-Control', 'no-store'); res.status(status).json(body); };
const fail = (status, error) => { const e = new Error(error); e.status = status; return e; };
const FV = () => admin.firestore.FieldValue;
const text = (value, max) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) : '');
const photo = value => (typeof value === 'string' && /^https:\/\/[^\s"'<>]{4,600}$/.test(value) ? value : '');

async function nameOf(db, uid) {
  const snap = await db.collection('users').doc(uid).get();
  if (snap.exists && snap.data().displayName) return snap.data().displayName;
  try { const u = await admin.auth().getUser(uid); return u.displayName || String(u.email || '').split('@')[0] || 'Hermes member'; } catch { return 'Hermes member'; }
}
// emails + uids -> real accounts (never trusts names or ids sent by the browser)
async function resolveUsers(db, body, exclude = []) {
  const found = new Map(), notFound = [];
  for (const raw of Array.isArray(body.emails) ? body.emails.slice(0, 40) : []) {
    const email = String(raw || '').trim().toLowerCase(); if (!email) continue;
    try { const u = await admin.auth().getUserByEmail(email); found.set(u.uid, u); } catch { notFound.push(email); }
  }
  for (const raw of Array.isArray(body.uids) ? body.uids.slice(0, 120) : []) {
    const uid = String(raw || ''); if (!uid || found.has(uid)) continue;
    try { found.set(uid, await admin.auth().getUser(uid)); } catch { /* unknown id: ignored */ }
  }
  const people = [];
  for (const [uid] of found) { if (!exclude.includes(uid)) people.push({ uid, name: await nameOf(db, uid) }); }
  return { people, notFound };
}
async function loadGroup(db, id) {
  if (typeof id !== 'string' || !id || id.startsWith('admin_')) throw fail(400, 'Choose a group.');
  const ref = db.collection('conversations').doc(id), snap = await ref.get();
  if (!snap.exists || !snap.data().isGroup) throw fail(404, 'Group not found.');
  return { ref, data: snap.data() };
}
const isOwner = (conv, uid) => conv.createdBy === uid;
const isGroupAdmin = (conv, uid) => isOwner(conv, uid) || (conv.admins || []).includes(uid);
function sys(batch, convRef, uid, line) {
  batch.set(convRef.collection('messages').doc(), { type: 'system', text: line, senderId: uid, createdAt: FV().serverTimestamp() });
}
async function loadCommunity(db, id) {
  if (typeof id !== 'string' || !id) throw fail(400, 'Choose a community.');
  const ref = db.collection('communities').doc(id), snap = await ref.get();
  if (!snap.exists) throw fail(404, 'Community not found.');
  return { ref, data: snap.data() };
}
const isCommunityAdmin = (c, uid) => c.ownerId === uid || (c.admins || []).includes(uid);
async function deleteTree(db, ref) { if (typeof db.recursiveDelete === 'function') await db.recursiveDelete(ref); else await ref.delete(); }

const actions = {
  async createGroup(db, uid, body) {
    const name = text(body.name, 60); if (!name) throw fail(400, 'Give the group a name.');
    const { people, notFound } = await resolveUsers(db, body, [uid]);
    if (people.length + 1 > GROUP_MAX) throw fail(400, `A group can have up to ${GROUP_MAX} people.`);
    const me = await nameOf(db, uid), ref = db.collection('conversations').doc(), ts = FV().serverTimestamp();
    const memberNames = { [uid]: me }; people.forEach(p => { memberNames[p.uid] = p.name; });
    const batch = db.batch();
    batch.set(ref, { isGroup: true, name, about: text(body.about, 200), photoURL: photo(body.photoURL), members: [uid, ...people.map(p => p.uid)], admins: [uid], createdBy: uid, memberNames, lastMessage: `${me} created the group`, updatedAt: ts, createdAt: ts });
    sys(batch, ref, uid, `${me} created the group "${name}"`);
    await batch.commit();
    return { ok: true, id: ref.id, notFound };
  },
  async updateGroup(db, uid, body) {
    const { ref, data } = await loadGroup(db, body.id);
    if (!isGroupAdmin(data, uid)) throw fail(403, 'Only admins can change group details.');
    const patch = {};
    if (typeof body.name === 'string') { const n = text(body.name, 60); if (!n) throw fail(400, 'The name cannot be empty.'); patch.name = n; }
    if (typeof body.about === 'string') patch.about = text(body.about, 200);
    if (typeof body.photoURL === 'string') patch.photoURL = photo(body.photoURL);
    if (!Object.keys(patch).length) throw fail(400, 'Nothing to change.');
    const batch = db.batch(); batch.update(ref, patch);
    if (data.communityId) { const c = {}; ['name', 'about', 'photoURL'].forEach(k => { if (k in patch) c[k] = patch[k]; }); batch.update(db.collection('communities').doc(data.communityId), c); }
    if (patch.name && patch.name !== data.name) sys(batch, ref, uid, `${await nameOf(db, uid)} renamed this to "${patch.name}"`);
    await batch.commit(); return { ok: true };
  },
  async addMembers(db, uid, body) {
    const { ref, data } = await loadGroup(db, body.id);
    if (!isGroupAdmin(data, uid)) throw fail(403, 'Only admins can add people.');
    const { people, notFound } = await resolveUsers(db, body, data.members);
    const max = data.communityId ? COMMUNITY_MAX : GROUP_MAX;
    if (data.members.length + people.length > max) throw fail(400, `This can have up to ${max} people.`);
    if (!people.length) return { ok: true, added: 0, notFound };
    const batch = db.batch(), upd = { members: FV().arrayUnion(...people.map(p => p.uid)), updatedAt: FV().serverTimestamp() };
    people.forEach(p => { upd[`memberNames.${p.uid}`] = p.name; });
    batch.update(ref, upd);
    if (data.communityId) batch.update(db.collection('communities').doc(data.communityId), { members: FV().arrayUnion(...people.map(p => p.uid)) });
    sys(batch, ref, uid, `${await nameOf(db, uid)} added ${people.map(p => p.name).join(', ')}`);
    await batch.commit(); return { ok: true, added: people.length, notFound };
  },
  async removeMember(db, uid, body) {
    const { ref, data } = await loadGroup(db, body.id); const target = String(body.uid || '');
    if (!isGroupAdmin(data, uid)) throw fail(403, 'Only admins can remove people.');
    if (!data.members.includes(target)) throw fail(404, 'That person is not in this group.');
    if (target === data.createdBy) throw fail(403, 'The owner cannot be removed.');
    if ((data.admins || []).includes(target) && !isOwner(data, uid)) throw fail(403, 'Only the owner can remove an admin.');
    const name = (data.memberNames || {})[target] || 'A member', batch = db.batch();
    batch.update(ref, { members: FV().arrayRemove(target), admins: FV().arrayRemove(target), [`memberNames.${target}`]: FV().delete(), updatedAt: FV().serverTimestamp() });
    if (data.communityId) batch.update(db.collection('communities').doc(data.communityId), { members: FV().arrayRemove(target), admins: FV().arrayRemove(target) });
    sys(batch, ref, uid, `${await nameOf(db, uid)} removed ${name}`);
    await batch.commit(); return { ok: true };
  },
  async setAdmin(db, uid, body) {
    const { ref, data } = await loadGroup(db, body.id); const target = String(body.uid || ''), make = body.admin === true;
    if (!data.members.includes(target)) throw fail(404, 'That person is not in this group.');
    if (target === data.createdBy) throw fail(400, 'The owner is always an admin.');
    if (make && !isGroupAdmin(data, uid)) throw fail(403, 'Only admins can make someone an admin.');
    if (!make && !isOwner(data, uid)) throw fail(403, 'Only the owner can remove an admin.');
    const name = (data.memberNames || {})[target] || 'A member', batch = db.batch(), op = make ? FV().arrayUnion(target) : FV().arrayRemove(target);
    batch.update(ref, { admins: op });
    if (data.communityId) batch.update(db.collection('communities').doc(data.communityId), { admins: op });
    sys(batch, ref, uid, make ? `${name} is now an admin` : `${name} is no longer an admin`);
    await batch.commit(); return { ok: true };
  },
  async leave(db, uid, body) {
    const { ref, data } = await loadGroup(db, body.id);
    if (!data.members.includes(uid)) throw fail(404, 'You are not in this group.');
    const others = data.members.filter(m => m !== uid);
    if (!others.length) { if (data.communityId) await deleteTree(db, db.collection('communities').doc(data.communityId)); await deleteTree(db, ref); return { ok: true, deleted: true }; }
    const name = (data.memberNames || {})[uid] || 'A member', batch = db.batch();
    const upd = { members: FV().arrayRemove(uid), admins: FV().arrayRemove(uid), [`memberNames.${uid}`]: FV().delete(), updatedAt: FV().serverTimestamp() };
    let newOwner = null;
    if (isOwner(data, uid)) newOwner = (data.admins || []).find(a => a !== uid && others.includes(a)) || others[0];
    batch.update(ref, upd);
    if (newOwner) batch.update(ref, { createdBy: newOwner, admins: FV().arrayUnion(newOwner) }); // separate write: one array operation per field per update
    if (data.communityId) {
      const cref = db.collection('communities').doc(data.communityId);
      batch.update(cref, { members: FV().arrayRemove(uid), admins: FV().arrayRemove(uid) });
      if (newOwner) batch.update(cref, { ownerId: newOwner, admins: FV().arrayUnion(newOwner) });
    }
    sys(batch, ref, uid, newOwner ? `${name} left. ${(data.memberNames || {})[newOwner] || 'Someone'} is now the owner` : `${name} left`);
    await batch.commit(); return { ok: true };
  },
  async setDisappearing(db, uid, body) {
    const { ref, data } = await loadGroup(db, body.id);
    if (!isGroupAdmin(data, uid)) throw fail(403, 'Only admins can change disappearing messages.');
    const ms = Number(body.ms) || 0, labels = { 3600000: '1 hour', 86400000: '24 hours', 604800000: '7 days', 2592000000: '30 days' };
    if (ms !== 0 && !labels[ms]) throw fail(400, 'Choose a valid time.');
    const batch = db.batch(), upd = { disappearAfterMs: ms }; if (ms) upd.hasDisappearing = true; batch.update(ref, upd);
    sys(batch, ref, uid, ms ? `${await nameOf(db, uid)} turned on disappearing messages (${labels[ms]})` : `${await nameOf(db, uid)} turned off disappearing messages`);
    await batch.commit(); return { ok: true };
  },
  async deleteGroup(db, uid, body) {
    const { ref, data } = await loadGroup(db, body.id);
    if (!isOwner(data, uid)) throw fail(403, 'Only the creator can delete this.');
    if (data.communityId) await deleteTree(db, db.collection('communities').doc(data.communityId));
    await deleteTree(db, ref); return { ok: true };
  },

  async createCommunity(db, uid, body) {
    const name = text(body.name, 60); if (!name) throw fail(400, 'Give the community a name.');
    const me = await nameOf(db, uid), commRef = db.collection('communities').doc(), chatRef = db.collection('conversations').doc(), ts = FV().serverTimestamp();
    const about = text(body.about, 300), photoURL = photo(body.photoURL), batch = db.batch();
    batch.set(commRef, { name, about, photoURL, ownerId: uid, admins: [uid], members: [uid], chatId: chatRef.id, createdAt: ts });
    batch.set(chatRef, { isGroup: true, communityId: commRef.id, name, about, photoURL, members: [uid], admins: [uid], createdBy: uid, memberNames: { [uid]: me }, lastMessage: 'Community created', updatedAt: ts, createdAt: ts });
    sys(batch, chatRef, uid, `${me} created the community "${name}"`);
    await batch.commit(); return { ok: true, id: commRef.id, chatId: chatRef.id };
  },
  async requestJoin(db, uid, body) {
    const { ref, data } = await loadCommunity(db, body.id);
    if ((data.members || []).includes(uid)) throw fail(400, 'You are already a member.');
    const reqRef = ref.collection('requests').doc(uid);
    if ((await reqRef.get()).exists) return { ok: true, already: true };
    await reqRef.set({ uid, name: await nameOf(db, uid), createdAt: FV().serverTimestamp() });
    return { ok: true };
  },
  async cancelRequest(db, uid, body) { const { ref } = await loadCommunity(db, body.id); await ref.collection('requests').doc(uid).delete(); return { ok: true }; },
  async reviewRequest(db, uid, body) {
    const { ref, data } = await loadCommunity(db, body.id); const target = String(body.uid || '');
    if (!isCommunityAdmin(data, uid)) throw fail(403, 'Only community admins can review requests.');
    const reqRef = ref.collection('requests').doc(target); if (!(await reqRef.get()).exists) throw fail(404, 'That request is gone.');
    if (body.accept === true) {
      if ((data.members || []).length >= COMMUNITY_MAX) throw fail(400, 'The community is full.');
      const name = await nameOf(db, target), chatRef = db.collection('conversations').doc(data.chatId), batch = db.batch();
      batch.update(ref, { members: FV().arrayUnion(target) });
      batch.update(chatRef, { members: FV().arrayUnion(target), [`memberNames.${target}`]: name, updatedAt: FV().serverTimestamp() });
      batch.delete(reqRef); sys(batch, chatRef, uid, `${name} joined the community`);
      await batch.commit();
    } else await reqRef.delete();
    return { ok: true };
  },
  async deleteCommunity(db, uid, body) {
    const { ref, data } = await loadCommunity(db, body.id);
    if (data.ownerId !== uid) throw fail(403, 'Only the creator can delete this community.');
    if (data.chatId) await deleteTree(db, db.collection('conversations').doc(data.chatId));
    await deleteTree(db, ref); return { ok: true };
  }
};

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return reply(res, 405, { error: 'Method not allowed.' });
  try {
    const origin = req.headers.origin;
    if (origin) { let host = ''; try { host = new URL(origin).host; } catch {} if (host !== req.headers.host) return reply(res, 403, { error: 'Request not allowed.' }); }
    const header = req.headers.authorization || '', token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) return reply(res, 401, { error: 'Sign in is required.' });
    const app = getAdminApp(), decoded = await admin.auth(app).verifyIdToken(token), db = admin.firestore(app);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const fn = Object.prototype.hasOwnProperty.call(actions, body.action) ? actions[body.action] : null;
    if (!fn) return reply(res, 400, { error: 'Unknown action.' });
    return reply(res, 200, await fn(db, decoded.uid, body));
  } catch (error) {
    if (error.status) return reply(res, error.status, { error: error.message });
    console.error('groups failed:', error); return reply(res, 500, { error: 'Groups are unavailable right now.' });
  }
};
