const admin = require('firebase-admin');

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

// Alerts for the Android app, sent through this project's own Firebase Cloud Messaging.
async function sendToApps(app, db, recipients, title, body) {
  let sent = 0; const errors = [];
  for (const user of recipients) {
    const ref = db.collection('users').doc(user).collection('shares').doc('_push');
    const tokens = Object.keys((await ref.get()).data()?.tokens || {}).slice(-10);
    if (!tokens.length) continue;
    const result = await admin.messaging(app).sendEachForMulticast({ tokens, notification: { title, body }, data: { title, body }, android: { priority: 'high' } });
    sent += result.successCount;
    const dead = {};
    result.responses.forEach((r, i) => {
      if (r.success) return; errors.push(r.error?.code);
      if (r.error?.code === 'messaging/registration-token-not-registered') dead[tokens[i]] = admin.firestore.FieldValue.delete();
    });
    if (Object.keys(dead).length) await ref.set({ tokens: dead }, { merge: true });
  }
  return { sent, errors };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return response(res, 405, { error: 'Method not allowed.' });
  try {
    const app = getAdminApp();
    const db = admin.firestore(app);
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    if (!token) return response(res, 401, { error: 'Sign in is required.' });
    const decoded = await admin.auth(app).verifyIdToken(token);
    const uid = decoded.uid;
    const { kind, conversationId, messageId, callId } = req.body || {};
    if (kind === 'test') return response(res, 200, await sendToApps(app, db, [uid], 'Hermes', 'Test alert'));
    if (!conversationId || !['message', 'call'].includes(kind)) {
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
    const apps = await sendToApps(app, db, recipients, heading, content).catch(e => { console.error('App alert error:', e); return { sent: 0 }; });
    const apiKey = process.env.ONESIGNAL_REST_API_KEY;
    const appId = process.env.ONESIGNAL_APP_ID;
    if ((!apiKey || !appId) && apps.sent) return response(res, 200, { sent: true, apps: apps.sent });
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
