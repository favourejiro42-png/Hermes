# Hermes

Hermes is a mobile-first messaging prototype built with Firebase Authentication, Cloud Firestore, Firebase Storage, Vercel and browser WebRTC.

## Included in this build
- Email/password registration and sign-in
- Editable display name and About text
- One-to-one conversations and group chat creation by registered email addresses
- Realtime text messages
- Message replies and simple heart reactions
- Image, video, PDF and text-file attachments (15 MB limit)
- In-browser voice-message recording and playback
- One-to-one voice/video call interface and Firestore signaling
- Basic call history for the signed-in account
- Text updates that are displayed for 24 hours (expired items are filtered in the UI)
- Community creation, community listing and joining
- Responsive dark interface
- OneSignal Web Push SDK connected to the supplied Hermes App ID
- User identity linked to the signed-in Firebase UID, with an in-app permission button
- Secure Vercel serverless notification endpoint for new text messages, file/voice messages and incoming one-to-one calls
- Server-side Firebase ID-token verification and conversation membership checks before sending push notifications
- OneSignal REST API key and Firebase service account kept in server environment variables, never in browser code

## Firebase setup
1. In Firebase Authentication, enable Email/Password.
2. Create a Cloud Firestore database.
3. Enable Firebase Storage.
4. Publish `firestore.rules` in Firestore Rules.
5. Publish `storage.rules` in Storage Rules.
6. Add your Vercel domain under Firebase Authentication > Settings > Authorized domains.
7. Deploy the contents of this folder to the connected Vercel GitHub repository.
8. Open the deployed site over HTTPS and grant microphone/camera permissions when prompted.

## OneSignal push notification setup
1. In OneSignal, configure Web Push using the exact public Vercel domain. The service worker is included at `/OneSignalSDKWorker.js`.
2. In OneSignal, copy the **App ID** and create/copy the **REST API Key** from the project's Keys & IDs settings. The App ID is public; the REST API Key is secret.
3. In Firebase Console > Project settings > Service accounts, generate a private key for the Hermes Firebase project. Keep this JSON private.
4. In Vercel > Project > Settings > Environment Variables, add:
   - `ONESIGNAL_APP_ID` = `0296c698-8bd7-4f38-9694-2501c9c02e7f`
   - `ONESIGNAL_REST_API_KEY` = your OneSignal REST API key
   - `FIREBASE_SERVICE_ACCOUNT_JSON` = the entire Firebase service-account JSON on one line
   - `PUBLIC_APP_URL` = your deployed HTTPS Hermes URL
5. Add the variables to Production, Preview and Development environments as needed, then redeploy the project.
6. Sign in to Hermes on each device and tap **Enable notifications**. Allow the browser permission prompt. OneSignal links each subscription to the Firebase UID using its external ID login.
7. Send a message to another signed-in account or start a call to test delivery. A recipient must have already enabled push notifications on a supported browser/device. Push notifications may be delayed or unavailable if the browser/OS restricts background delivery.

The `/api/notify` serverless function verifies the Firebase ID token, confirms the sender belongs to the conversation, checks that the message/call belongs to that sender, and then calls OneSignal. The REST API key and Firebase service account are read only from Vercel environment variables. Never put either secret in browser JavaScript, `.env` committed to GitHub, or a chat message. `.env.example` contains placeholders only.

## Important limitations
This is an expanded prototype, not a production-ready WhatsApp replacement. Calling uses a public STUN server only; calls can fail behind some carrier NATs and restrictive networks. A properly configured TURN relay is required for dependable calls. Incoming-call alerts while the app is closed, automated push delivery to registered recipients is now wired through the Vercel function; group voice/video calls, background calling, end-to-end encryption, media status uploads, community moderation/admin tools, contact syncing, disappearing messages, message forwarding, and full privacy controls are not implemented yet.

The status feed filters expired posts when it loads; automatic deletion requires a scheduled backend/Cloud Function or Firestore TTL policy. Firestore may request a composite index for some queries; create the index using the Firebase console link in the error message if prompted.

## Security notes
The included rules are a starting point and should be tested in the Firebase Emulator before public launch. The current incoming-call collection-group query may need a more specific query/rule design for your Firestore rules. Do not loosen rules to `allow read, write: if true`. Web Firebase config is public by design; access control comes from Authentication and Security Rules.
