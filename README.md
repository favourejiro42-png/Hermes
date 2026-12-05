# Hermes

Hermes is a mobile-first messaging prototype built with Firebase Authentication, Cloud Firestore, Firebase Storage, Vercel and browser WebRTC.

## Included in this build
- Email/password registration and sign-in
- Phone-number registration/sign-in with SMS one-time verification codes (Firebase Phone Auth)
- International calling-code picker with common country options and automatic country preselection from the device locale
- Language selector with automatic browser-language preselection and initial localized authentication UI (English, French, Spanish, Portuguese, Arabic, Hausa, Yoruba, Igbo, Hindi and Chinese)
- Find registered users by email address or verified international phone number
- Editable display name and About text
- One-to-one conversations and group chat creation by registered email addresses
- Realtime text messages
- Message replies and simple heart reactions
- Image, video, audio, PDF, common Office documents, ZIP and text-file attachments (15 MB limit), with inline media previews where supported
- In-browser voice-message recording (up to 2 minutes), upload, playback and push alert
- One-to-one voice/video call interface with Firestore offer/answer and ICE-candidate signaling, remote audio playback, connection status and call timeout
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
1. In Firebase Authentication, enable **Email/Password** and **Phone** sign-in providers.
2. Add the deployed Hermes domain under Authentication > Settings > Authorized domains (including preview domains used for testing).
3. Configure the SMS regions you want to allow in Firebase Authentication settings, and check the current Firebase SMS pricing/quotas for your project. Phone OTP delivery can require a billing-enabled project depending on usage and region.
4. For testing, use Firebase Authentication test phone numbers so you do not repeatedly send real SMS messages.
5. Create a Cloud Firestore database.
6. Enable Firebase Storage.
7. Publish `firestore.rules` in Firestore Rules.
8. Publish `storage.rules` in Storage Rules.
9. Ensure your Vercel domain is authorized for Firebase Authentication.
10. Deploy the contents of this folder to the connected Vercel GitHub repository.
11. Open the deployed site over HTTPS and grant microphone/camera permissions when prompted.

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

The `/api/push-alerts` serverless function verifies the Firebase ID token, confirms the sender belongs to the conversation, checks that the message/call belongs to that sender, and then calls OneSignal. The REST API key and Firebase service account are read only from Vercel environment variables. Never put either secret in browser JavaScript, `.env` committed to GitHub, or a chat message. `.env.example` contains placeholders only.

## Important limitations
This is an expanded prototype, not a production-ready WhatsApp replacement. Calling currently uses public Google STUN servers only; calls can fail behind some carrier NATs and restrictive networks, including some mobile networks. A properly configured TURN relay from a reputable provider is still required for dependable calls. The app code alone cannot guarantee calls across every network, and real two-device testing is still required. Do not assume calls are production-reliable until a TURN provider has been configured and tested on both Wi-Fi and mobile data. Incoming-call alerts while the app is closed, automated push delivery to registered recipients is now wired through the Vercel function; group voice/video calls, background calling, end-to-end encryption, media status uploads, community moderation/admin tools, contact syncing, disappearing messages, message forwarding, and full privacy controls are not implemented yet.

Phone sign-in uses Firebase SMS verification and reCAPTCHA. SMS delivery depends on Firebase provider configuration, authorized domains, region policy, quotas and billing. The country selector includes commonly used countries; the current language selector localizes the authentication experience, not every screen in the app yet. User lookup by phone requires the number to be stored in international E.164 format. The status feed filters expired posts when it loads; automatic deletion requires a scheduled backend/Cloud Function or Firestore TTL policy. Firestore may request a composite index for some queries; create the index using the Firebase console link in the error message if prompted.

## Security notes
The included rules are a starting point and should be tested in the Firebase Emulator before public launch. The incoming-call collection-group query has a dedicated read rule limited to the signed-in caller/callee IDs; test it in the Firebase Emulator before launch. Do not loosen rules to `allow read, write: if true`. Web Firebase config is public by design; access control comes from Authentication and Security Rules.

## Mobile interface and media improvements
- The signed-in profile avatar is visible in the mobile top bar and opens Profile.
- Bottom navigation keeps Chats, Updates, Communities and Calls icons and labels visible.
- The chat composer plus button opens a dedicated attachment panel for photos/videos, camera capture and documents/files.
- Voice-note recording now uses one recording toggle, avoiding the previous click-handler conflict that could start a second recorder while stopping the first.
- Image/video/audio attachments render inline when supported; other files appear as download/open links.

## Calling reliability note
Hermes uses browser WebRTC with STUN for initial connectivity. Voice/video calling requires HTTPS, microphone/camera permissions and Firestore signalling rules. STUN alone cannot connect every carrier, router or NAT configuration. For reliable calls across mobile networks, configure a TURN relay and add its credentials to the `rtcConfig.iceServers` array in `public/app.js`. Calls must be tested between two real devices; this source update does not constitute a live-device call test.


## Link a phone number to an existing email account

Signed-in users can open Profile, choose a country calling code, request an SMS verification code, and verify it to link that phone number to their existing Firebase account. This uses Firebase Phone Authentication and `linkWithCredential`, so it links the phone provider to the same UID rather than creating a separate account. Enable Phone as a Firebase Authentication sign-in provider, authorize the deployed domain, and configure SMS regions/quotas. The user's phone number is saved to their private `users/{uid}` profile and searchable `publicProfiles/{uid}` document after successful verification.


## Metered TURN relay setup
1. In Vercel Project Settings > Environment Variables, add `TURN_USERNAME` and `TURN_CREDENTIAL` using the username and password generated by Metered. Do not put these values in `public/app.js` or share them publicly.
2. Keep `FIREBASE_SERVICE_ACCOUNT_JSON` configured because the `/api/turn-config` function verifies the signed-in Firebase user before returning the ICE server configuration.
3. Redeploy Hermes after saving the variables. Both caller and receiver load the authenticated TURN configuration before creating a WebRTC peer connection.
4. Test a voice call and a video call between two real accounts, first on Wi-Fi and then across different mobile networks. TURN increases connection reliability but does not guarantee every call; check Metered usage and credentials if relay connections fail.


## Calls & voice notes repair (latest)
**What was wrong and is now fixed**
- Bottom navigation icons were pushed below the screen: the hidden "WORKSPACE" heading kept a 46px margin inside the fixed bar. It is now removed on phones and icons (26px) and labels (11px) are fully visible, with safe-area spacing. The chat screen hides the bar so the composer gets the full height.
- Incoming calls: stale `ringing` documents from abandoned calls popped up as fake calls — calls older than 2 minutes are now ignored. If the caller hangs up before you answer, the incoming screen now closes ("Missed call"). A second call while busy is auto-declined.
- Calls: a failed TURN request was cached forever (STUN-only for the whole session). Failures now retry on the next call, with a 5 s timeout so the API can never block a call. Camera failure falls back to audio-only instead of aborting. "Connected" is now shown when the connection is really up (not when the first track arrives). The answer can no longer be applied twice. Remote audio uses a single shared stream and a tap-to-enable fallback for iOS autoplay rules. Added ringtone/ringback, vibration, screen wake-lock, camera flip, proper mute/camera/sound icons and states, and a full-screen video layout with picture-in-picture.
- Call history now records Completed / Missed / Declined / No answer / Failed with the contact name and duration.
- Voice notes: the old recorder bound to a button that was destroyed whenever the chat re-rendered, and every new message re-rendered the whole thread (restarting audio). Messages now update incrementally. New recording bar (timer, discard, send), 1-second minimum, 2-minute limit, correct MIME handling (WebM on Android/desktop, MP4/AAC on iOS), stored duration, and a custom player (play/pause, seek, duration) that also handles WebM files reporting an infinite length.
- Reactions: Firestore rules only let the *sender* update a message, so reacting to someone else's message always failed, and reactions were never displayed. Rules now let any member add/remove only their own heart, and a heart counter is shown.
- Download arrows are real SVG icons at a consistent size; file attachments appear as tappable file cards.

**You must redeploy `firestore.rules` and `firestore.indexes.json`** (Firebase console or `firebase deploy --only firestore`) for reactions and incoming-call detection. Keep `storage.rules` published too, otherwise voice notes fail with an "unauthorized" message.

**Update:** incoming calls no longer use a collection-group query, so the custom Firestore index (`firestore.indexes.json`) is NOT required any more. The app now listens on `conversations/{id}/calls` for each of your chats, which uses only automatic indexes. You still need the updated `firestore.rules`.
