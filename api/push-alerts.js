const admin = require('firebase-admin');
const crypto = require('crypto');

// A code only the ringing phone receives, so it can decline that one call.
const declineKey = (conversationId, callId) => crypto.createHmac('sha256', process.env.FIREBASE_SERVICE_ACCOUNT_JSON)
  .update(`${conversationId}/${callId}`).digest('hex');

function getAdminApp() {
  if (admin.apps.length) return admin.app();
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error('Missing FIREBASE_SERVICE_ACCOUNT_JSON environment variable.');
  const serviceAccount = JSON.parse(raw);
  if (serviceAccount.private_key) serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
  return admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
}

function response(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json(body);
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return response(res, 405, { error: 'Method not allowed.' });
  try {
    const app = getAdminApp();
    const db = admin.firestore(app);
    const body = req.body || {};
    if (body.kind === 'decline') {
      const expected = declineKey(body.conversationId, body.callId);
      if (body.key !== expected) return response(res, 403, { error: 'Not allowed.' });
      const ref = db.collection('conversations').doc(String(body.conversationId)).collection('calls').doc(String(body.callId));
      const snap = await ref.get();
      if (snap.exists && snap.data().status === 'ringing') await ref.update({ status: 'declined' });
      return response(res, 200, { declined: true });
    }
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    if (!token) return response(res, 401, { error: 'Sign in is required.' });
    const decoded = await admin.auth(app).verifyIdToken(token);
    const uid = decoded.uid;
    const { kind, conversationId, messageId, callId } = req.body || {};
    if (!conversationId || !['message', 'call', 'call-end'].includes(kind)) {
      return response(res, 400, { error: 'Invalid notification request.' });
    }

    const conversationRef = db.collection('conversations').doc(String(conversationId));
    const conversationSnap = await conversationRef.get();
    if (!conversationSnap.exists) return response(res, 404, { error: 'Conversation not found.' });
    const conversation = conversationSnap.data();
    const members = Array.isArray(conversation.members) ? conversation.members : [];
    if (!members.includes(uid)) return response(res, 403, { error: 'You are not a member of this conversation.' });

    let recipients = members.filter(member => member !== uid);
    let heading = 'New message';
    let content = 'You received a message on Hermes.';
    let data = { kind: 'message', conversationId };

    if (kind === 'message') {
      if (!messageId) return response(res, 400, { error: 'Missing message ID.' });
      const messageSnap = await conversationRef.collection('messages').doc(String(messageId)).get();
      if (!messageSnap.exists) return response(res, 404, { error: 'Message not found.' });
      const message = messageSnap.data();
      if (message.senderId !== uid) return response(res, 403, { error: 'You can only notify about your own message.' });
      const senderSnap = await db.collection('users').doc(uid).get();
      const senderName = senderSnap.exists ? (senderSnap.data().displayName || 'A Hermes member') : 'A Hermes member';
      heading = conversation.isGroup ? `${senderName} · ${conversation.name || 'Group chat'}` : senderName;
      const preview = message.text || (message.voiceUrl ? '🎙 Voice message' : message.fileName ? `📎 ${message.fileName}` : 'Sent a message');
      content = String(preview).slice(0, 140);
      data = { kind: 'message', conversationId, messageId };
    } else if (kind === 'call-end') {
      if (!callId) return response(res, 400, { error: 'Missing call ID.' });
      const callSnap = await conversationRef.collection('calls').doc(String(callId)).get();
      if (!callSnap.exists) return response(res, 404, { error: 'Call not found.' });
      const call = callSnap.data();
      if (call.callerId !== uid) return response(res, 403, { error: 'Only the caller can end this alert.' });
      recipients = [call.calleeId].filter(Boolean);
      heading = call.callerName || 'Hermes';
      content = `Missed call from ${call.callerName || 'a Hermes member'}`;
      data = { kind: 'call-end', conversationId, missed: call.status === 'declined' ? '0' : '1' };
    } else {
      if (!callId) return response(res, 400, { error: 'Missing call ID.' });
      const callSnap = await conversationRef.collection('calls').doc(String(callId)).get();
      if (!callSnap.exists) return response(res, 404, { error: 'Call not found.' });
      const call = callSnap.data();
      if (call.callerId !== uid || call.status !== 'ringing') {
        return response(res, 403, { error: 'Only the caller can send an incoming-call alert.' });
      }
      recipients = [call.calleeId].filter(Boolean);
      heading = call.callerName || 'Incoming Hermes call';
      content = call.mode === 'video' ? 'Incoming video call' : 'Incoming voice call';
      data = { kind: 'call', conversationId, callId, mode: call.mode || 'audio' };
    }

    if (!recipients.length) return response(res, 200, { sent: false, reason: 'No recipients.' });
    if (kind === 'call') {
      data = { ...data, conversationId, callId, key: declineKey(conversationId, callId) };
      const caller = await db.collection('users').doc(uid).get();
      const photo = String((caller.exists && caller.data().photoURL) || '');
      if (photo.startsWith('https://') && photo.length < 1500) data.photo = photo;
    }

    // Android app: a data-only, high-priority message wakes the app so it can ring.
    const tokens = [];
    for (const id of recipients) {
      const snap = await db.collection('users').doc(id).collection('shares').doc('_push').get();
      tokens.push(...Object.keys((snap.exists && snap.data().tokens) || {}));
    }
    if (tokens.length) {
      await admin.messaging(app).sendEachForMulticast({
        tokens: tokens.slice(0, 500),
        data: Object.fromEntries(Object.entries({ ...data, title: heading, body: content }).map(([k, v]) => [k, String(v)])),
        android: { priority: 'high', ttl: kind === 'call' ? 45000 : 86400000 }
      }).catch(error => console.error('Firebase push error:', error));
    }
    if (kind === 'call-end') return response(res, 200, { sent: tokens.length > 0 });

    const apiKey = process.env.ONESIGNAL_REST_API_KEY;
    const appId = process.env.ONESIGNAL_APP_ID;
    if (!apiKey || !appId) throw new Error('Missing OneSignal server environment variables.');

    const push = await fetch('https://api.onesignal.com/notifications', {
      method: 'POST',
      headers: { Authorization: `Key ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        app_id: appId,
        target_channel: 'push',
        include_aliases: { external_id: recipients },
        headings: { en: heading },
        contents: { en: content },
        data,
        url: process.env.PUBLIC_APP_URL || undefined
      })
    });
    const result = await push.json().catch(() => ({}));
    if (!push.ok) {
      console.error('OneSignal API error:', push.status, result);
      return response(res, 502, { error: 'OneSignal could not accept the notification.' });
    }
    return response(res, 200, { sent: true, id: result.id || null, recipients: recipients.length });
  } catch (error) {
    console.error('Hermes notification error:', error);
    return response(res, 500, { error: 'Notification service is not configured correctly.' });
  }
};
