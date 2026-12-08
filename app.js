import { auth, db, storage } from "/firebase.js";
import {
  createUserWithEmailAndPassword, signInWithEmailAndPassword, signInWithPhoneNumber, RecaptchaVerifier,
  onAuthStateChanged, updateProfile, signOut, PhoneAuthProvider, linkWithCredential,
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  doc, setDoc, getDoc, collection, query, where, onSnapshot,
  addDoc, serverTimestamp, orderBy, getDocs, collectionGroup, updateDoc, arrayUnion, arrayRemove, limit, deleteField
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { ref as storageRef, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";
import { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_BUCKET } from "/supabase-config.js";
import { USE_RELAY } from "/call-config.js";

const $ = (id) => document.getElementById(id);
let registerMode = false, activeChat = null, stopChats = null, stopMessages = null;
let authMethod = "email", phoneConfirmation = null, recaptchaVerifier = null, pendingPhoneNumber = "";
let currentUser = null, conversations = [], currentProfile = {};
let profilePhoneVerifier = null, profilePhoneVerificationId = null, profilePendingPhone = "";
let peer = null, localStream = null, activeCallRef = null, callUnsubscribers = [];
let callRole = null, callMode = "audio", callSeconds = 0, callClock = null, incomingCallSnapshot = null, incomingCallUnsubscribe = null, callConnected = false;
const ICONS = {
  phone: '<path d="M7 3.8 10 7l-2 2.3a14 14 0 0 0 6.7 6.7l2.3-2 3.2 3c.5.5.5 1.3 0 1.8l-1.4 1.4c-.8.8-2 1.1-3.1.8C9.8 19.3 4.7 14.2 3 8.3c-.3-1.1 0-2.3.8-3.1l1.4-1.4c.5-.5 1.3-.5 1.8 0Z"/>',
  "phone-end": '<path d="M3 14.5c5-4.2 13-4.2 18 0 .6.5.7 1.4.2 2l-1.500 1.800c-.5.6-1.300.7-2 .4l-2.600-1.300c-.5-.3-.8-.8-.8-1.400v-1.200c-1.900-.6-3.900-.6-5.800 0v1.200c0 .6-.3 1.100-.8 1.400l-2.600 1.300c-.7.3-1.500.2-2-.4L2.800 16.500c-.5-.6-.4-1.500.2-2Z"/>',
  video: '<rect x="3" y="6.500" width="12.500" height="11" rx="2.800"/><path d="m15.500 10.800 5.200-3v8.400l-5.200-3"/>',
  "video-off": '<path d="M9.500 6.500H12a3.500 3.500 0 0 1 3.500 3.500v1m0 3.500v.8A2.700 2.700 0 0 1 12.800 17.500H6.200A3.200 3.200 0 0 1 3 14.300V9.700c0-.8.300-1.500.8-2.100"/><path d="m15.500 10.800 5.200-3v8.400l-5.200-3M3.500 3.500l17 17"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3"/>',
  "mic-off": '<path d="M15 9.500V6a3 3 0 0 0-5.700-1.300M9 9v2a3 3 0 0 0 4.500 2.600M5.500 11.500a6.500 6.500 0 0 0 10.200 5.300M18.500 11.500c0 .9-.2 1.700-.5 2.500M12 18v3M3.500 3.500l17 17"/>',
  send: '<path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  stop: '<rect x="6.500" y="6.500" width="11" height="11" rx="2.500" fill="currentColor" stroke="none"/>',
  trash: '<path d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l.9 12.500h9.200L17.500 7M10 11v5.500M14 11v5.500"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  speaker: '<path d="M4 9.500h3.500L12 6v12l-4.500-3.500H4z"/><path d="M15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>',
  "speaker-off": '<path d="M4 9.500h3.500L12 6v12l-4.500-3.500H4z"/><path d="m16 9.500 5 5M21 9.500l-5 5"/>',
  play: '<path d="M8 5.500v13l11-6.500z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6.500" y="5" width="4" height="14" rx="1.200" fill="currentColor" stroke="none"/><rect x="13.500" y="5" width="4" height="14" rx="1.200" fill="currentColor" stroke="none"/>',
  download: '<path d="M12 4v11M7.500 10.500 12 15l4.500-4.500M5 19.500h14"/>',
  file: '<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  image: '<rect x="3.500" y="4.500" width="17" height="15" rx="2.500"/><circle cx="9" cy="10" r="1.700"/><path d="m4 17.500 5-4.500 3.500 3 3-2.500 4.500 4"/>',
  camera: '<path d="M4 7.500h3L8.600 5h6.800L17 7.500h3v11.500H4z"/><circle cx="12" cy="13" r="3.500"/>',
  flip: '<path d="M20 11a8 8 0 0 0-14-4.500L4 9"/><path d="M4 4v5h5"/><path d="M4 13a8 8 0 0 0 14 4.500L20 15"/><path d="M20 20v-5h-5"/>',
  reply: '<path d="M10 7 4.500 12 10 17"/><path d="M5 12h8.500a6 6 0 0 1 6 6v1"/>',
  heart: '<path d="M12 20s-7.500-4.600-7.500-10.200A4.300 4.300 0 0 1 12 7.500a4.300 4.300 0 0 1 7.500 2.300C19.500 15.400 12 20 12 20Z"/>',
  updates: '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="5.500"/><path d="M12 3.500v3"/>',
  people: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.300"/><path d="M3.500 19c.4-3.200 2.300-5 5.500-5s5.100 1.800 5.500 5M14.500 14.500c3.400-.8 5.700.8 6 3.500"/>',
  pencil: '<path d="M4 20h4L19 9a2.800 2.800 0 0 0-4-4L4 16z"/><path d="m13.500 6.500 4 4"/>',
  copy: '<rect x="8.500" y="8.500" width="11" height="11" rx="2.500"/><path d="M15.500 8.500V6.500a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>',
  "call-in": '<path d="M16 3.500v5h5M21 3.500l-6 6"/><path d="M7 3.800 10 7l-2 2.300a14 14 0 0 0 6.700 6.700l2.300-2 3.200 3c.5.5.5 1.300 0 1.800l-1.400 1.400c-.8.800-2 1.100-3.100.8C9.800 19.300 4.700 14.200 3 8.300c-.3-1.100 0-2.300.8-3.100l1.400-1.400c.5-.5 1.300-.5 1.800 0Z"/>',
  "call-out": '<path d="M16 8.500v-5h5M21 3.500l-6 6"/><path d="M7 3.800 10 7l-2 2.300a14 14 0 0 0 6.700 6.700l2.300-2 3.200 3c.5.5.5 1.300 0 1.800l-1.400 1.400c-.8.800-2 1.100-3.100.8C9.800 19.300 4.700 14.200 3 8.300c-.3-1.100 0-2.300.8-3.100l1.400-1.400c.5-.5 1.300-.5 1.800 0Z"/>'
};
function svg(name, cls = "ico") { return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ""}</svg>`; }
function paintIcons(root = document) { root.querySelectorAll("[data-ico]").forEach(node => { node.innerHTML = svg(node.dataset.ico); }); }
function setIcon(node, name) { if (node) node.innerHTML = svg(name); }
function el(tag, className, text) { const node = document.createElement(tag); if (className) node.className = className; if (text != null) node.textContent = text; return node; }
function fmtTime(seconds) { const s = Math.max(0, Math.round(seconds || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }
function mediaErrorMessage(error) {
  const name = error?.name || "";
  if (name === "NotAllowedError" || name === "SecurityError") return "Microphone or camera access is blocked. Allow it in your browser/site settings and try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone or camera was found on this device.";
  if (name === "NotReadableError" || name === "AbortError") return "Your microphone or camera is being used by another app. Close it and try again.";
  return error?.message || "Could not access the microphone or camera.";
}
paintIcons();

// ---- Calling configuration ------------------------------------------------
const STUN_ONLY = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };
let rtcConfig = STUN_ONLY, turnConfigAt = 0, relayAvailable = false;
async function loadTurnConfiguration() {
  // Cache a good TURN response for 20 minutes. A failure is NOT cached, so the next call retries.
  if (turnConfigAt && Date.now() - turnConfigAt < 20 * 60 * 1000) return;
  rtcConfig = STUN_ONLY; relayAvailable = false;
  // Default: Google STUN only (proven on the real phones). The relay is opt-in: USE_RELAY in call-config.js, or /?relay=1 to try it.
  // This phone's own saved result from the connection check also turns the relay on (only where it was proven reachable).
  const wantRelay = USE_RELAY || new URLSearchParams(location.search).get("relay") === "1" || localStorage.getItem("hermes-relay") === "1";
  if (!wantRelay) { turnConfigAt = Date.now(); return; }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000); // never let a slow API block the call
  try {
    if (!auth.currentUser) throw new Error("Sign in before starting a call.");
    const token = await auth.currentUser.getIdToken();
    const response = await fetch("/api/turn-config", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal });
    if (!response.ok) throw new Error(`TURN service returned ${response.status}`);
    const data = await response.json();
    if (Array.isArray(data.iceServers) && data.iceServers.length) {
      rtcConfig = { iceServers: [...data.iceServers, { urls: "stun:stun.l.google.com:19302" }] };
      if (new URLSearchParams(location.search).get("relay") === "1") rtcConfig.iceTransportPolicy = "relay"; // test mode
      relayAvailable = data.iceServers.some(s => s.username);
      turnConfigAt = Date.now();
    }
  } catch (error) {
    console.warn("Hermes is using STUN-only calling; configure TURN for better connectivity:", error);
  } finally { clearTimeout(timer); }
}


// ---- Call connection check: can THIS phone reach the relay? Result decides whether relay is used on this phone ----
async function fetchRelayServers() {
  const token = await auth.currentUser.getIdToken();
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch("/api/turn-config", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal });
    if (!response.ok) throw new Error(`the server answered ${response.status} (relay settings missing in Vercel?)`);
    const data = await response.json();
    return Array.isArray(data.iceServers) ? data.iceServers : [];
  } finally { clearTimeout(timer); }
}
function gatherCandidates(config, ms) {
  return new Promise(resolve => {
    const result = { host: 0, srflx: 0, relay: 0, errors: [] };
    let pc; try { pc = new RTCPeerConnection(config); } catch (error) { result.errors.push(error.message); return resolve(result); }
    const finish = () => { clearTimeout(timer); try { pc.close(); } catch {} resolve(result); };
    const timer = setTimeout(finish, ms);
    pc.createDataChannel("probe");
    pc.onicecandidate = event => {
      if (!event.candidate) return finish();
      const kind = (event.candidate.candidate.match(/ typ (\w+)/) || [])[1];
      if (kind in result) result[kind]++;
    };
    pc.onicecandidateerror = event => { const tag = `${event.errorCode || "?"} ${String(event.url || "").replace(/^(turns?|stuns?):/, "").split("?")[0]}`; if (result.errors.length < 4 && !result.errors.includes(tag)) result.errors.push(tag); };
    pc.createOffer().then(offer => pc.setLocalDescription(offer)).catch(() => finish());
  });
}
async function runConnectionCheck() {
  const out = { direct: false, relay: false, relayCount: 0, errors: [], note: "" };
  const direct = await gatherCandidates({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] }, 5000);
  out.direct = direct.srflx > 0;
  let servers = [];
  try { servers = await fetchRelayServers(); } catch (error) { out.note = "Could not load relay settings: " + (error.message || error); }
  if (servers.some(s => s.username)) {
    const relay = await gatherCandidates({ iceServers: servers, iceTransportPolicy: "relay" }, 9000);
    out.relayCount = relay.relay; out.relay = relay.relay > 0; out.errors = relay.errors;
  } else if (!out.note) out.note = "No relay is set up on the server (add TURN_USERNAME and TURN_CREDENTIAL in Vercel).";
  try { localStorage.setItem("hermes-relay", out.relay ? "1" : "0"); localStorage.setItem("hermes-relay-checked", String(Date.now())); } catch {}
  turnConfigAt = 0; // next call re-reads the setting
  return out;
}
$("net-check-btn")?.addEventListener("click", async () => {
  const button = $("net-check-btn"), box = $("net-check-result");
  if (activeCallRef) return toast("Finish your call first.");
  button.disabled = true; box.classList.remove("hidden"); box.textContent = "Checking… this takes about 15 seconds.";
  try {
    const r = await runConnectionCheck();
    const lines = [
      r.direct ? "✓ Direct route: this phone can find its public address." : "✗ Direct route: could not find a public address. Check your internet.",
      r.relay ? `✓ Relay: reachable (${r.relayCount} relay routes). Relay is now ON for this phone.` : "✗ Relay: NOT reachable from this phone. Relay stays OFF.",
    ];
    if (r.note) lines.push("• " + r.note);
    if (r.errors.length) lines.push("• Errors: " + r.errors.join(" ; "));
    lines.push(r.relay ? "Calls from this phone can now cross different networks." : "Calls will only work when both phones can reach each other directly (for example the same Wi-Fi).");
    box.textContent = lines.join("\n");
  } catch (error) { box.textContent = "The check could not finish: " + (error.message || error); }
  finally { button.disabled = false; }
});
// Quiet re-check once every 12 hours so relay turns itself on or off for this phone.
function scheduleAutoRelayCheck() {
  setTimeout(async () => {
    try {
      if (!currentUser || activeCallRef || incomingCallSnapshot || callStarting) return;
      if (Date.now() - Number(localStorage.getItem("hermes-relay-checked") || 0) < 12 * 3600 * 1000) return;
      await runConnectionCheck();
    } catch {}
  }, 6000);
}

function toast(message) {
  $("toast").textContent = message;
  $("toast").classList.add("show");
  setTimeout(() => $("toast").classList.remove("show"), 2800);
}
// ---- Google sign-in and password reset ----
getRedirectResult(auth).catch(error => { if (error?.code && error.code !== "auth/no-auth-event") console.warn("Google redirect sign-in:", error); });
$("google-signin").addEventListener("click", async () => {
  const button = $("google-signin"); button.disabled = true;
  const provider = new GoogleAuthProvider(); provider.setCustomParameters({ prompt: "select_account" });
  try { await signInWithPopup(auth, provider); }
  catch (caught) {
    let error = caught;
    if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment", "auth/web-storage-unsupported"].includes(error.code)) {
      try { await signInWithRedirect(auth, provider); return; } catch (second) { error = second; }
    }
    if (error.code === "auth/popup-closed-by-user" || error.code === "auth/cancelled-popup-request") { /* the person closed the window */ }
    else if (error.code === "auth/unauthorized-domain") toast("This web address isn't authorized yet: Firebase > Authentication > Settings > Authorized domains.");
    else if (error.code === "auth/operation-not-allowed") toast("Google sign-in is switched off: Firebase > Authentication > Sign-in method > Google.");
    else if (error.code === "auth/network-request-failed") toast("No connection. Check your internet and try again.");
    else toast("Google sign-in didn't complete. If you are inside an app window, open Hermes in your browser. (" + (error.code || error.message) + ")");
  } finally { button.disabled = false; }
});
$("forgot-password").addEventListener("click", async () => {
  const email = $("auth-email").value.trim();
  if (!email) { toast("Type your email above first, then tap Forgot password."); $("auth-email").focus(); return; }
  try { await sendPasswordResetEmail(auth, email); toast("If an account exists for that email, a reset link is on its way. Check spam too."); }
  catch (error) { toast(error.code === "auth/invalid-email" ? "That email address doesn't look right." : error.code === "auth/too-many-requests" ? "Too many attempts. Try again in a little while." : "Could not send the reset email: " + error.message); }
});
// reCAPTCHA refuses to render twice in one element, so every attempt gets a brand-new container.
function freshRecaptchaContainer(id) {
  const old = document.getElementById(id); if (!old) return;
  const fresh = document.createElement("div"); fresh.id = id; old.replaceWith(fresh);
}
function initials(name="H") { return name.trim().split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase(); }

const ONESIGNAL_APP_ID = "0296c698-8bd7-4f38-9694-2501c9c02e7f";
let oneSignalReady = false;
let oneSignalInitPromise = null;

async function requestServerNotification(kind, payload) {
  try {
    if (!auth.currentUser) return;
    const token = await auth.currentUser.getIdToken();
    const result = await fetch("/api/push-alerts", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ kind, ...payload })
    });
    if (!result.ok) {
      const details = await result.json().catch(() => ({}));
      console.warn("Hermes push notification was not sent:", details.error || result.status);
    }
  } catch (error) {
    console.warn("Hermes push notification request failed:", error);
  }
}

async function setupOneSignal(user) {
  if (!oneSignalInitPromise) {
    oneSignalInitPromise = new Promise((resolve, reject) => {
      window.OneSignalDeferred = window.OneSignalDeferred || [];
      window.OneSignalDeferred.push(async (OneSignal) => {
        try {
          if (!oneSignalReady) {
            await OneSignal.init({
              appId: ONESIGNAL_APP_ID,
              serviceWorkerPath: "/OneSignalSDKWorker.js",
              serviceWorkerParam: { scope: "/" },
              notifyButton: { enable: false }
            });
            oneSignalReady = true;
          }
          resolve(OneSignal);
        } catch (error) { reject(error); }
      });
    });
  }
  const OneSignal = await oneSignalInitPromise;
  if (user) await OneSignal.login(user.uid);
  return OneSignal;
}

$("enable-notifications").addEventListener("click", async () => {
  try {
    const OneSignal = await setupOneSignal(currentUser);
    await OneSignal.Notifications.requestPermission();
    const permission = OneSignal.Notifications.permission;
    toast(permission ? "Notifications enabled on this device." : "Notification permission was not granted.");
  } catch (error) {
    console.error("OneSignal setup failed:", error);
    toast("Notifications could not start. Check your HTTPS domain and OneSignal site settings.");
  }
});

const countries = [
  ["Nigeria","NG","+234"],["United States","US","+1"],["United Kingdom","GB","+44"],["Canada","CA","+1"],["Ghana","GH","+233"],["South Africa","ZA","+27"],["Kenya","KE","+254"],["Uganda","UG","+256"],["Tanzania","TZ","+255"],["Egypt","EG","+20"],["India","IN","+91"],["Pakistan","PK","+92"],["Bangladesh","BD","+880"],["China","CN","+86"],["Japan","JP","+81"],["South Korea","KR","+82"],["United Arab Emirates","AE","+971"],["Saudi Arabia","SA","+966"],["France","FR","+33"],["Germany","DE","+49"],["Spain","ES","+34"],["Portugal","PT","+351"],["Italy","IT","+39"],["Netherlands","NL","+31"],["Belgium","BE","+32"],["Switzerland","CH","+41"],["Ireland","IE","+353"],["Australia","AU","+61"],["New Zealand","NZ","+64"],["Brazil","BR","+55"],["Mexico","MX","+52"],["Argentina","AR","+54"],["Turkey","TR","+90"],["Russia","RU","+7"],["Ukraine","UA","+380"],["Indonesia","ID","+62"],["Malaysia","MY","+60"],["Singapore","SG","+65"],["Philippines","PH","+63"],["Thailand","TH","+66"],["Vietnam","VN","+84"],["Ethiopia","ET","+251"],["Rwanda","RW","+250"],["Senegal","SN","+221"],["Ivory Coast","CI","+225"],["Cameroon","CM","+237"],["Morocco","MA","+212"],["Algeria","DZ","+213"],["Israel","IL","+972"],["Qatar","QA","+974"]
];
const languageNames = {en:"English",fr:"Français",es:"Español",pt:"Português",ar:"العربية",ha:"Hausa",yo:"Yorùbá",ig:"Igbo",hi:"हिन्दी",zh:"中文"};
const translations = {
  en:{welcome:"Welcome back.",create:"Create your space.",signin:"Sign in",createAccount:"Create account",newHere:"New to Hermes?",already:"Already have an account?",email:"Email",phone:"Phone number",send:"Send verification code",code:"6-digit verification code",name:"Your name"},
  fr:{welcome:"Bon retour.",create:"Créez votre espace.",signin:"Se connecter",createAccount:"Créer un compte",newHere:"Nouveau sur Hermes ?",already:"Vous avez déjà un compte ?",email:"E-mail",phone:"Numéro de téléphone",send:"Envoyer le code",code:"Code de vérification à 6 chiffres",name:"Votre nom"},
  es:{welcome:"Qué bueno verte.",create:"Crea tu espacio.",signin:"Iniciar sesión",createAccount:"Crear cuenta",newHere:"¿Nuevo en Hermes?",already:"¿Ya tienes una cuenta?",email:"Correo electrónico",phone:"Número de teléfono",send:"Enviar código",code:"Código de verificación de 6 dígitos",name:"Tu nombre"},
  pt:{welcome:"Bem-vindo de volta.",create:"Crie seu espaço.",signin:"Entrar",createAccount:"Criar conta",newHere:"Novo no Hermes?",already:"Já tem uma conta?",email:"E-mail",phone:"Número de telefone",send:"Enviar código",code:"Código de verificação de 6 dígitos",name:"Seu nome"},
  ar:{welcome:"مرحباً بعودتك.",create:"أنشئ مساحتك.",signin:"تسجيل الدخول",createAccount:"إنشاء حساب",newHere:"جديد في Hermes؟",already:"لديك حساب بالفعل؟",email:"البريد الإلكتروني",phone:"رقم الهاتف",send:"إرسال رمز التحقق",code:"رمز التحقق المكون من 6 أرقام",name:"اسمك"},
  ha:{welcome:"Barka da dawowa.",create:"Ƙirƙiri asusunka.",signin:"Shiga",createAccount:"Ƙirƙiri asusu",newHere:"Sabon mai amfani da Hermes?",already:"Kana da asusu?",email:"Imel",phone:"Lambar waya",send:"Aika lambar tabbatarwa",code:"Lambar tabbatarwa mai lambobi 6",name:"Sunanka"},
  yo:{welcome:"A kù abò sí Hermes.",create:"Ṣẹ̀dá àyè tirẹ.",signin:"Wọlé",createAccount:"Ṣẹ̀dá àkọọ́lẹ̀",newHere:"Ṣé o ṣẹ̀ṣẹ̀ dé Hermes?",already:"Ṣé o ti ní àkọọ́lẹ̀?",email:"Ímeèlì",phone:"Nọ́mbà fóònù",send:"Fi kóòdù ìjẹ́rìí ránṣẹ́",code:"Kóòdù ìjẹ́rìí oní-nọ́mbà mẹ́fà",name:"Orúkọ rẹ"},
  ig:{welcome:"Nnọọ, ị lọghachila.",create:"Mepụta oghere gị.",signin:"Banye",createAccount:"Mepụta akaụntụ",newHere:"Ị bụ onye ọhụrụ na Hermes?",already:"Ị nwere akaụntụ?",email:"Email",phone:"Nọmba ekwentị",send:"Zipu koodu nkwenye",code:"Koodu nkwenye ọnụọgụ isii",name:"Aha gị"},
  hi:{welcome:"वापसी पर स्वागत है।",create:"अपनी जगह बनाएं।",signin:"साइन इन",createAccount:"खाता बनाएं",newHere:"Hermes पर नए हैं?",already:"पहले से खाता है?",email:"ईमेल",phone:"फ़ोन नंबर",send:"सत्यापन कोड भेजें",code:"6 अंकों का सत्यापन कोड",name:"आपका नाम"},
  zh:{welcome:"欢迎回来。",create:"创建你的空间。",signin:"登录",createAccount:"创建账户",newHere:"初次使用 Hermes？",already:"已有账户？",email:"电子邮件",phone:"电话号码",send:"发送验证码",code:"6 位验证码",name:"你的名字"}
};
function applyLanguage(code) {
  const lang = translations[code] ? code : "en", t = translations[lang];
  document.documentElement.lang = lang; document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  $("auth-title").textContent = registerMode ? t.create : t.welcome;
  $("auth-submit").innerHTML = `${authMethod === "phone" && phoneConfirmation ? "Verify code" : (registerMode ? t.createAccount : t.signin)} <span>→</span>`;
  $("switch-copy").textContent = registerMode ? t.already : t.newHere;
  $("switch-mode").textContent = registerMode ? t.signin : t.createAccount;
  document.querySelector('[data-auth-method="email"]').textContent=t.email;
  document.querySelector('[data-auth-method="phone"]').textContent=t.phone;
  $("send-otp-btn").textContent=t.send; $("auth-name").previousElementSibling && ($("auth-name").parentElement.firstChild.textContent=t.name);
  $("auth-otp").placeholder=t.code;
}
function guessCountry() {
  const locale = (navigator.language || "en-NG").toUpperCase();
  const region = locale.includes("-") ? locale.split("-").pop() : "NG";
  return countries.find(c=>c[1]===region) || countries[0];
}
function initInternationalSettings() {
  const select=$("country-code");
  countries.forEach(c=>{const opt=document.createElement("option");opt.value=c[2];opt.textContent=`${c[0]} (${c[2]})`;opt.dataset.iso=c[1];select.append(opt)});
  const guessed=guessCountry(); select.value=guessed[2];
  const browserLang=(navigator.language||"en").split("-")[0];
  const saved=localStorage.getItem("hermes-language"); const lang= saved || (translations[browserLang]?browserLang:"en");
  $("language-select").value=lang; applyLanguage(lang);
}
initInternationalSettings();
$("language-select").addEventListener("change",e=>{localStorage.setItem("hermes-language",e.target.value);applyLanguage(e.target.value)});
document.querySelectorAll("[data-auth-method]").forEach(button=>button.addEventListener("click",()=>{
  authMethod=button.dataset.authMethod;
  document.querySelectorAll("[data-auth-method]").forEach(b=>b.classList.toggle("active",b===button));
  $("email-auth-fields").classList.toggle("hidden",authMethod!=="email");
  $("phone-auth-fields").classList.toggle("hidden",authMethod!=="phone");
  $("auth-email").required=authMethod==="email"; $("auth-password").required=authMethod==="email";
  applyLanguage($("language-select").value);
}));
$("switch-mode").addEventListener("click", () => {
  registerMode = !registerMode;
  $("forgot-password").classList.toggle("hidden", registerMode);
  $("auth-subtitle").textContent = registerMode ? "A few details and you're ready to connect." : "Pick up right where your conversations left off.";
  $("name-field").classList.toggle("hidden", !registerMode);
  $("auth-name").required = registerMode;
  $("auth-password").autocomplete = registerMode ? "new-password" : "current-password";
  applyLanguage($("language-select").value);
});
function normalizedPhone() {
  const raw=$("auth-phone").value.trim();
  if(raw.startsWith("+")) return "+"+raw.slice(1).replace(/\D/g,"");
  let digits=raw.replace(/\D/g,"");
  if(digits.startsWith("0")) digits=digits.slice(1);
  return $("country-code").value+digits;
}
$("send-otp-btn").addEventListener("click", async()=>{
  const phone=normalizedPhone();
  if(phone.length<8 || phone.length>16) return toast("Enter a valid international phone number.");
  const btn=$("send-otp-btn"); btn.disabled=true;
  try {
    if(!recaptchaVerifier) { freshRecaptchaContainer("recaptcha-container"); recaptchaVerifier=new RecaptchaVerifier(auth,"recaptcha-container",{size:"invisible",callback:()=>{}}); }
    pendingPhoneNumber=phone;
    phoneConfirmation=await signInWithPhoneNumber(auth,phone,recaptchaVerifier);
    $("otp-field").classList.remove("hidden"); $("auth-phone").readOnly=true;
    btn.textContent="Code sent. Resend"; $("auth-submit").disabled=false;
    applyLanguage($("language-select").value); toast("Verification code sent by SMS.");
  } catch(error) {
    console.error(error); toast(error.code==="auth/invalid-phone-number"?"That phone number is not valid.":error.message.replace("Firebase: ",""));
    if(recaptchaVerifier){try{recaptchaVerifier.clear()}catch{} recaptchaVerifier=null;}
  } finally {btn.disabled=false;}
});
$("auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = $("auth-email").value.trim().toLowerCase();
  const password = $("auth-password").value;
  const name = $("auth-name").value.trim();
  $("auth-submit").disabled = true;
  try {
    if(authMethod==="phone") {
      if(!phoneConfirmation) throw new Error("Request an SMS verification code first.");
      const code=$("auth-otp").value.trim(); if(!/^\d{6}$/.test(code)) throw new Error("Enter the 6-digit code sent to your phone.");
      const credential=await phoneConfirmation.confirm(code);
      const user=credential.user; const userRef=doc(db,"users",user.uid); const existing=await getDoc(userRef);
      const profileName=name || user.displayName || "Hermes member";
      if(!existing.exists()) await setDoc(userRef,{uid:user.uid,displayName:profileName,email:"",phoneNumber:user.phoneNumber||pendingPhoneNumber,photoURL:"",createdAt:serverTimestamp(),lastSeen:serverTimestamp()});
      else await setDoc(userRef,{phoneNumber:user.phoneNumber||pendingPhoneNumber,lastSeen:serverTimestamp()},{merge:true});
      if(name && !user.displayName) await updateProfile(user,{displayName:name});
      phoneConfirmation=null; pendingPhoneNumber="";
    } else if (registerMode) {
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(credential.user, { displayName: name });
      await setDoc(doc(db, "users", credential.user.uid), {
        uid: credential.user.uid, displayName: name, email, phoneNumber:"",
        photoURL: "", createdAt: serverTimestamp(), lastSeen: serverTimestamp()
      });
    } else {
      await signInWithEmailAndPassword(auth, email, password);
    }
  } catch (error) {
    toast((error.message||"Sign-in failed.").replace("Firebase: ",""));
  } finally { $("auth-submit").disabled = false; }
});

// ---- Profile pictures ----
const photoPromises = new Map();
function setCachedPhoto(uid, url) { if (uid) photoPromises.set(uid, Promise.resolve(url || "")); }
function getUserPhoto(uid) {
  if (!uid) return Promise.resolve("");
  if (!photoPromises.has(uid)) photoPromises.set(uid, getDoc(doc(db, "users", uid)).then(s => (s.exists() ? (s.data().photoURL || "") : "")).catch(() => ""));
  return photoPromises.get(uid);
}
function paintAvatar(node, name, uid) {
  if (!node) return;
  node.textContent = initials(name); node.classList.remove("has-photo"); node.style.backgroundImage = ""; node.dataset.uid = uid || "";
  getUserPhoto(uid).then(url => {
    if (url && node.dataset.uid === (uid || "")) { node.style.backgroundImage = `url("${url.replace(/"/g, "%22")}")`; node.classList.add("has-photo"); node.textContent = ""; }
  });
}
function paintSelfAvatars() {
  const name = currentProfile.displayName || currentUser?.displayName || "Hermes member";
  ["side-avatar", "mobile-profile", "profile-large-avatar"].forEach(id => paintAvatar($(id), name, currentUser?.uid));
  $("profile-photo-remove")?.classList.toggle("hidden", !currentProfile.photoURL);
}
async function squareJpeg(file, size) {
  let source, w, h;
  if (window.createImageBitmap) { try { source = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { source = null; } }
  if (!source) {
    source = await new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(new Error("That image could not be read.")); img.src = URL.createObjectURL(file); });
  }
  w = source.width; h = source.height;
  const side = Math.min(w, h), canvas = document.createElement("canvas"); canvas.width = canvas.height = size;
  canvas.getContext("2d").drawImage(source, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
  return new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error("Could not process the image.")), "image/jpeg", 0.86));
}
async function saveProfilePhoto(url) {
  await setDoc(doc(db, "users", currentUser.uid), { photoURL: url, updatedAt: serverTimestamp() }, { merge: true });
  try { await updateProfile(currentUser, { photoURL: url || null }); } catch {}
  currentProfile = { ...currentProfile, photoURL: url };
  setCachedPhoto(currentUser.uid, url); paintSelfAvatars();
}
$("profile-photo-btn").addEventListener("click", () => $("profile-photo-input").click());
$("profile-photo-input").addEventListener("change", async event => {
  const file = event.target.files?.[0]; event.target.value = ""; if (!file) return;
  if (!file.type.startsWith("image/")) return toast("Please choose a photo.");
  try {
    toast("Updating your photo…");
    const blob = await squareJpeg(file, 360);
    const url = await uploadMedia(`avatars/${currentUser.uid}/${Date.now()}.jpg`, blob, "image/jpeg");
    await saveProfilePhoto(url); toast("Profile photo updated.");
  } catch (error) { toast("Photo not updated: " + uploadErrorMessage(error)); }
});
$("profile-photo-remove").addEventListener("click", async () => {
  try { await saveProfilePhoto(""); toast("Profile photo removed."); } catch (error) { toast("Could not remove photo: " + error.message); }
});

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  $("auth-screen").classList.toggle("hidden", !!user);
  $("app-screen").classList.toggle("hidden", !user);
  if (!user) { cancelRecording(); document.body.classList.remove("chat-open"); activeChat = null; if (stopChats) stopChats(); if (stopMessages) stopMessages(); if (incomingCallUnsubscribe) incomingCallUnsubscribe(); incomingCallUnsubscribe = null; if (activeCallRef) finishCall(false); return; }
  setupOneSignal(user).catch(error => console.warn("OneSignal will initialize when notifications are enabled:", error));
  const name = user.displayName || user.email?.split("@")[0] || user.phoneNumber || "Hermes member";
  $("side-name").textContent = name;
  $("side-avatar").textContent = initials(name);
  $("mobile-profile").textContent = initials(name);
  const userRef = doc(db, "users", user.uid);
  const userSnap = await getDoc(userRef);
  if (!userSnap.exists()) await setDoc(userRef, { uid:user.uid, displayName:name, email:user.email, photoURL:user.photoURL||"", createdAt:serverTimestamp(), lastSeen:serverTimestamp() });
  currentProfile = userSnap.data() || {};
  setCachedPhoto(user.uid, currentProfile.photoURL); paintSelfAvatars();
  loadConversations(); scheduleAutoRelayCheck();
  watchIncomingCalls();
});

$("signout-btn").addEventListener("click", async () => {
  try {
    if (oneSignalReady) {
      const OneSignal = await oneSignalInitPromise;
      await OneSignal.logout();
    }
  } catch (error) { console.warn("OneSignal logout skipped:", error); }
  await signOut(auth);
});
$("profile-menu").addEventListener("click", editProfile);
$("top-menu-btn").addEventListener("click", editProfile);
$("top-camera-btn").addEventListener("click", () => { if (!activeChat) { toast("Open a conversation before sharing a photo."); return; } $("top-camera-input").click(); });
$("top-camera-input").addEventListener("change", uploadAttachment);
$("mobile-profile").addEventListener("click", editProfile);
async function editProfile() {
  if (!currentUser) return;
  $("profile-name-input").value = currentProfile.displayName || currentUser.displayName || "";
  $("profile-about-input").value = currentProfile.about || "";
  $("profile-email-display").textContent = currentUser.email ? `Email: ${currentUser.email}` : "No email address linked";
  refreshPhoneLinkUi();
  paintSelfAvatars();
  $("profile-dialog").showModal();
}
// ---- Phone linking (one-time in-app code; the server issues and checks it, see api/phone-link.js) ----
const LINK_COUNTRIES = [
  { name: "Nigeria", dial: "+234", re: /^[789][01]\d{8}$/, strip0: true },
  { name: "United States", dial: "+1", re: /^[2-9]\d{2}[2-9]\d{6}$/, strip0: false },
  { name: "Spain", dial: "+34", re: /^[6-9]\d{8}$/, strip0: false },
  { name: "Algeria", dial: "+213", re: /^[567]\d{8}$/, strip0: true },
  { name: "Philippines", dial: "+63", re: /^9\d{9}$/, strip0: true }
];
let linkCountdown = null, linkCooldownUntil = 0;
function fillProfileCountryCodes() {
  const select = $("profile-country-code"); if (!select || select.options.length) return;
  LINK_COUNTRIES.forEach(c => { const option = document.createElement("option"); option.value = c.dial; option.textContent = `${c.name} (${c.dial})`; select.appendChild(option); });
}
fillProfileCountryCodes();
function parseLinkPhone() {
  const country = LINK_COUNTRIES.find(c => c.dial === $("profile-country-code").value); if (!country) return null;
  let raw = $("profile-phone-input").value.trim().replace(/[\s().-]/g, "");
  if (raw.startsWith("+")) { if (!raw.startsWith(country.dial)) return null; raw = raw.slice(country.dial.length); }
  if (country.strip0) raw = raw.replace(/^0/, "");
  if (!/^\d+$/.test(raw) || !country.re.test(raw)) return null;
  return { country, number: raw, e164: country.dial + raw };
}
async function phoneLinkApi(payload) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/phone-link", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(payload), cache: "no-store" });
  let data = {}; try { data = await response.json(); } catch {}
  if (!response.ok) { const error = new Error(data.error || `Request failed (${response.status})`); error.status = response.status; error.retryAfter = data.retryAfter; throw error; }
  return data;
}
function stopLinkCountdown() { if (linkCountdown) { clearInterval(linkCountdown); linkCountdown = null; } }
function refreshPhoneLinkUi() {
  const phone = currentProfile.phoneNumber || "";
  const linked = !!phone;
  $("profile-phone-status").textContent = linked ? "✓ Linked" : "Not linked";
  $("profile-phone-status").classList.toggle("is-linked", linked);
  $("profile-phone-description").textContent = linked ? `Linked number: ${phone}` : "Link your number so friends can find you on Hermes.";
  $("profile-phone-entry-wrap").classList.toggle("hidden", linked);
  $("profile-unlink-phone").classList.toggle("hidden", !linked);
  $("profile-phone-verify").classList.add("hidden");
  $("profile-phone-input").value = ""; $("profile-phone-otp").value = ""; stopLinkCountdown();
}
function showLinkCode(code, seconds) {
  $("link-code-display").textContent = `${code.slice(0, 3)} ${code.slice(3)}`;
  $("profile-phone-verify").classList.remove("hidden"); $("profile-phone-otp").value = "";
  const until = Date.now() + seconds * 1000; stopLinkCountdown();
  const tick = () => {
    const left = Math.max(0, Math.round((until - Date.now()) / 1000));
    $("link-code-timer").textContent = left ? `Expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "Code expired. Request a new one.";
    if (!left) stopLinkCountdown();
  };
  tick(); linkCountdown = setInterval(tick, 1000); $("profile-phone-otp").focus();
}
$("profile-send-otp").addEventListener("click", async () => {
  if (!currentUser) return;
  const parsed = parseLinkPhone();
  if (!parsed) return toast("Enter a valid number for the country you selected.");
  if (Date.now() < linkCooldownUntil) return toast(`Please wait ${Math.ceil((linkCooldownUntil - Date.now()) / 1000)} seconds before asking again.`);
  const button = $("profile-send-otp"); button.disabled = true;
  try {
    const result = await phoneLinkApi({ action: "request", country: parsed.country.dial, number: parsed.number });
    if (result.alreadyLinked) { currentProfile = { ...currentProfile, phoneNumber: result.phone }; refreshPhoneLinkUi(); return toast("That number is already linked to your account."); }
    linkCooldownUntil = Date.now() + 30000;
    showLinkCode(result.code, result.expiresInSeconds || 600);
    $("profile-phone-help").textContent = `Code created for ${result.phone}. Type it below to finish. It works once, only for this number and only on your account.`;
  } catch (error) {
    toast(error.status === 429 ? `Too many attempts. Try again in ${Math.max(1, Math.ceil((error.retryAfter || 60) / 60))} min.` : error.message);
  } finally { button.disabled = false; }
});
$("profile-link-phone").addEventListener("click", async () => {
  const code = $("profile-phone-otp").value.trim();
  if (!/^\d{6}$/.test(code)) return toast("Enter the 6-digit code shown above.");
  const button = $("profile-link-phone"); button.disabled = true;
  try {
    const result = await phoneLinkApi({ action: "confirm", code });
    currentProfile = { ...currentProfile, phoneNumber: result.phone, phoneLinked: true };
    refreshPhoneLinkUi(); toast("Phone number linked to your account.");
    $("profile-phone-help").textContent = "Supported: Nigeria, United States, Spain, Algeria and the Philippines. Each number can be linked to one account. Numbers are not checked by text message.";
  } catch (error) { toast(error.message); }
  finally { button.disabled = false; }
});
$("profile-unlink-phone").addEventListener("click", async () => {
  const ok = await askConfirm("Remove this number?", "Friends will no longer be able to find you by this number. You can link it again later.", "Remove");
  if (!ok) return;
  try { await phoneLinkApi({ action: "unlink" }); currentProfile = { ...currentProfile, phoneNumber: "", phoneLinked: false }; refreshPhoneLinkUi(); toast("Number removed."); }
  catch (error) { toast(error.message); }
});

$("profile-save-btn").addEventListener("click", async (event) => {
  event.preventDefault();
  const name = $("profile-name-input").value.trim();
  const about = $("profile-about-input").value.trim();
  if (!name) return toast("Enter a display name.");
  try {
    await updateProfile(currentUser, { displayName:name });
    await setDoc(doc(db,"users",currentUser.uid), { displayName:name, about, updatedAt:serverTimestamp() }, {merge:true});
    currentProfile = {...currentProfile, displayName:name, about};
    $("side-name").textContent = name; currentProfile.displayName = name; paintSelfAvatars();
    $("profile-dialog").close(); toast("Profile updated.");
  } catch(e) { toast("Profile update failed: " + e.message); }
});
$("profile-close-btn").addEventListener("click", () => $("profile-dialog").close());
$("signout-mobile-btn").addEventListener("click", async () => { $("profile-dialog").close(); await signOut(auth); });

function loadConversations() {
  if (stopChats) stopChats();
  const q = query(collection(db, "conversations"), where("members", "array-contains", currentUser.uid));
  stopChats = onSnapshot(q, (snapshot) => {
    conversations = snapshot.docs.map(d => ({ id:d.id, ...d.data() }));
    renderConversations();
    syncIncomingCallWatchers();
  }, (error) => toast("Could not load chats: " + error.message));
}
function renderConversations() {
  const term = $("chat-search").value.toLowerCase();
  const list = $("conversation-list");
  const filtered = conversations.filter(c => (c.memberNames?.[currentUser.uid === c.members?.[0] ? c.members?.[1] : c.members?.[0]] || c.lastMessage || "").toLowerCase().includes(term));
  $("chat-count").textContent = conversations.length || "";
  if (!filtered.length) {
    list.innerHTML = `<div class="empty-state compact"><div class="empty-icon">✉</div><strong>${term ? "No matching conversations" : "Your chats will live here"}</strong><p>${term ? "Try another name or message." : "Start a conversation with someone on Hermes."}</p></div>`;
    return;
  }
  list.innerHTML = "";
  filtered.sort((a,b)=>(b.updatedAt?.seconds||0)-(a.updatedAt?.seconds||0)).forEach(c => {
    const other = c.members.find(id => id !== currentUser.uid);
    const name = c.isGroup ? (c.name || "Group chat") : (c.memberNames?.[other] || "Hermes contact");
    const row = document.createElement("div");
    row.className = "chat-row" + (activeChat?.id === c.id ? " selected" : "");
    row.innerHTML = `<div class="avatar">${initials(name)}</div><div class="row-copy"><strong></strong><small></small></div>`;
    row.querySelector("strong").textContent = name;
    paintAvatar(row.querySelector(".avatar"), name, c.isGroup ? null : other);
    row.querySelector("small").textContent = c.lastMessage || "Start the conversation";
    row.addEventListener("click", () => openChat(c));
    list.appendChild(row);
  });
}
$("chat-search").addEventListener("input", renderConversations);

function chatTitle(chat) {
  const other = chat.members.find(id => id !== currentUser.uid);
  return chat.isGroup ? (chat.name || "Group chat") : (chat.memberNames?.[other] || "Hermes contact");
}
function closeChat() {
  cancelRecording(); selectedIds.clear(); window.hermesEdit = null;
  stopAllVoice();
  if (stopMessages) { stopMessages(); stopMessages = null; }
  activeChat = null;
  window.hermesReply = null;
  $("chats-view").classList.remove("chat-open");
  document.body.classList.remove("chat-open");
  renderConversations();
}
function openChat(chat) {
  cancelRecording();
  stopAllVoice();
  selectedIds.clear(); window.hermesEdit = null;
  activeChat = chat;
  window.hermesReply = null;
  loadHidden();
  const otherId = chat.isGroup ? null : chat.members.find(id => id !== currentUser.uid);
  $("chats-view").classList.add("chat-open");
  document.body.classList.add("chat-open");
  const name = chatTitle(chat);
  $("chat-panel").innerHTML = `
    <header class="chat-header">
      <button id="back-chats" class="hdr-btn mobile-back" type="button" aria-label="Back to chats">${svg("back")}</button>
      <div class="avatar" id="chat-avatar">${initials(name)}</div>
      <div class="profile-copy"><strong id="chat-contact"></strong><small>${chat.isGroup ? "Group chat" : "Hermes member"}</small></div>
      <div class="call-actions">
        <button id="voice-call-btn" class="hdr-btn" type="button" title="Voice call" aria-label="Voice call">${svg("phone")}</button>
        <button id="video-call-btn" class="hdr-btn" type="button" title="Video call" aria-label="Video call">${svg("video")}</button>
      </div>
    </header>
    <div id="selection-bar" class="selection-bar">
      <button id="sel-close" class="hdr-btn" type="button" aria-label="Cancel selection">${svg("x")}</button>
      <strong id="sel-count">0 selected</strong><span class="sel-spacer"></span>
      <button id="sel-reply" class="hdr-btn" type="button" aria-label="Reply">${svg("reply")}</button>
      <button id="sel-edit" class="hdr-btn" type="button" aria-label="Edit message">${svg("pencil")}</button>
      <button id="sel-copy" class="hdr-btn" type="button" aria-label="Copy text">${svg("copy")}</button>
      <button id="sel-delete" class="hdr-btn danger" type="button" aria-label="Delete">${svg("trash")}</button>
    </div>
    <div id="messages" class="messages-area"></div>
    <div id="reply-banner" class="reply-banner hidden"></div>
    <div id="attachment-sheet" class="attachment-sheet hidden">
      <button type="button" data-pick="photos"><span>${svg("image")}</span><b>Photos &amp; videos</b><small>Choose from your gallery</small></button>
      <button type="button" data-pick="files"><span>${svg("file")}</span><b>Documents &amp; files</b><small>PDF, documents and other files</small></button>
      <button type="button" data-pick="camera"><span>${svg("camera")}</span><b>Take a photo</b><small>Open your camera</small></button>
    </div>
    <input id="photo-attach" type="file" accept="image/*,video/*" multiple hidden>
    <input id="file-attach" type="file" accept="*/*" multiple hidden>
    <form id="message-form" class="message-composer" autocomplete="off">
      <div class="composer-main">
        <button type="button" id="attachment-open" class="attach-btn" aria-label="Add attachment" title="Photos and files">${svg("plus")}</button>
        <input id="message-input" placeholder="Write a message…" autocomplete="off" maxlength="4000" enterkeyhint="send">
        <div id="recording-bar" class="recording-bar" aria-live="polite">
          <button type="button" id="rec-cancel" class="rec-cancel" aria-label="Discard voice note" title="Discard">${svg("trash")}</button>
          <span class="rec-dot"></span><span id="rec-timer" class="rec-timer">0:00</span><span class="rec-hint">Recording…</span>
        </div>
      </div>
      <button type="button" id="voice-message-btn" class="round-btn mic" aria-label="Record voice note" title="Record voice note">${svg("mic")}</button>
      <button type="submit" id="send-btn" class="round-btn send hidden" aria-label="Send message">${svg("send")}</button>
    </form>`;
  $("chat-contact").textContent = name;
  paintAvatar($("chat-avatar"), name, otherId);
  $("sel-close").onclick = clearSelection;
  $("sel-delete").onclick = deleteSelected;
  $("sel-edit").onclick = () => { const n = selectedNodes()[0]; if (!n) return; startEdit(n.dataset.id, n._m.text); clearSelection(); };
  $("sel-copy").onclick = async () => { const text = selectedNodes().map(n => n._m.text).join("\n"); try { await navigator.clipboard.writeText(text); toast("Copied."); } catch { toast("Could not copy."); } clearSelection(); };
  $("sel-reply").onclick = () => { const n = selectedNodes()[0]; const m = n?._m; if (!m) return; window.hermesReply = { id: n.dataset.id, text: (m.text || m.fileName || (m.voiceUrl ? "Voice note" : "Attachment")).slice(0, 90) }; window.hermesEdit = null; clearSelection(); refreshBanner(); $("message-input").focus(); };
  $("back-chats").addEventListener("click", closeChat);
  $("voice-call-btn").addEventListener("click", () => startCall(chat, "audio"));
  $("video-call-btn").addEventListener("click", () => startCall(chat, "video"));
  $("message-form").addEventListener("submit", sendMessage);
  $("message-input").addEventListener("input", syncComposerButtons);
  $("message-input").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendMessage(e); } });
  $("file-attach").addEventListener("change", uploadAttachment);
  $("photo-attach").addEventListener("change", uploadAttachment);
  $("attachment-open").addEventListener("click", () => $("attachment-sheet").classList.toggle("hidden"));
  document.querySelectorAll("#attachment-sheet [data-pick]").forEach(button => button.addEventListener("click", () => {
    const kind = button.dataset.pick; $("attachment-sheet").classList.add("hidden");
    if (kind === "photos") $("photo-attach").click();
    if (kind === "files") $("file-attach").click();
    if (kind === "camera") { const input = $("photo-attach"); input.setAttribute("capture", "environment"); input.click(); setTimeout(() => input.removeAttribute("capture"), 1500); }
  }));
  $("voice-message-btn").addEventListener("click", () => { if (rec) stopRecording(); else startRecording(); });
  $("rec-cancel").addEventListener("click", () => { cancelRecording(); toast("Voice note discarded."); });
  $("reply-banner").onclick = () => { window.hermesReply = null; if (window.hermesEdit) { window.hermesEdit = null; $("message-input").value = ""; syncComposerButtons(); } refreshBanner(); };
  renderConversations();
  if (stopMessages) stopMessages();
  const area = $("messages");
  let firstSnapshot = true;
  const q = query(collection(db, "conversations", chat.id, "messages"), orderBy("createdAt", "asc"));
  stopMessages = onSnapshot(q, snap => {
    if (activeChat?.id !== chat.id) return;
    const nearBottom = area.scrollHeight - area.scrollTop - area.clientHeight < 160;
    let ownNew = false;
    // Incremental updates: re-rendering every message on each snapshot used to restart audio playback
    // and flicker media. Only the changed messages are touched now.
    snap.docChanges().forEach(change => {
      const id = change.doc.id;
      const existing = area.querySelector(`[data-id="${CSS.escape(id)}"]`);
      if (change.type === "removed") { existing?.remove(); return; }
      const m = change.doc.data({ serverTimestamps: "estimate" });
      if (change.type === "added") {
        if (existing || hiddenIds.has(id)) return;
        const node = buildMessage(id, m);
        area.insertBefore(node, area.children[change.newIndex] || null);
        if (m.senderId === currentUser.uid) ownNew = true;
      } else if (existing) { updateMessageNode(existing, m); }
    });
    if (firstSnapshot || nearBottom || ownNew) area.scrollTop = area.scrollHeight;
    firstSnapshot = false;
  }, error => toast("Messages unavailable: " + error.message));
}
function syncComposerButtons() {
  const input = $("message-input"); if (!input) return;
  const hasText = input.value.trim().length > 0;
  $("send-btn")?.classList.toggle("hidden", !hasText);
  $("voice-message-btn")?.classList.toggle("hidden", hasText && !rec);
}
function messageTime(m) {
  return m.createdAt?.toDate ? m.createdAt.toDate().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
}
function buildFileBlock(m) {
  const frag = document.createDocumentFragment();
  const type = m.fileType || "";
  if (type.startsWith("image/")) {
    const link = el("a", "media-link"); link.href = m.fileUrl; link.target = "_blank"; link.rel = "noopener";
    const img = el("img", "message-media"); img.src = m.fileUrl; img.alt = m.fileName || "Shared image"; img.loading = "lazy"; link.append(img); frag.append(link);
  } else if (type.startsWith("video/")) {
    const video = el("video", "message-media"); video.src = m.fileUrl; video.controls = true; video.playsInline = true; video.preload = "metadata"; frag.append(video);
  } else if (type.startsWith("audio/")) {
    frag.append(buildVoicePlayer({ voiceUrl: m.fileUrl, voiceDuration: m.voiceDuration }));
  }
  if (!type.startsWith("image/") && !type.startsWith("audio/")) {
    const chip = el("a", "file-chip"); chip.href = m.fileUrl; chip.target = "_blank"; chip.rel = "noopener"; chip.download = m.fileName || "";
    chip.innerHTML = `<span class="file-chip-ico">${svg(type.startsWith("video/") ? "video" : "file")}</span><span class="file-chip-name"></span><span class="file-chip-dl">${svg("download")}</span>`;
    chip.querySelector(".file-chip-name").textContent = m.fileName || "Open attachment";
    frag.append(chip);
  } else {
    const chip = el("a", "file-link"); chip.href = m.fileUrl; chip.target = "_blank"; chip.rel = "noopener"; chip.innerHTML = `<span class="dl-ico">${svg("download")}</span>`;
    chip.append(document.createTextNode(m.fileName || "Download"));
    frag.append(chip);
  }
  return frag;
}
function reactionCount(m) { return Object.keys(m.reactions || {}).length; }
function fmtDuration(seconds) {
  const s = Math.max(0, Math.round(seconds || 0));
  if (s < 60) return `${s} sec`;
  const minutes = Math.floor(s / 60), rest = s % 60;
  return rest ? `${minutes} min ${rest} sec` : `${minutes} min`;
}
function callMessageText(m, mine) {
  const kind = m.callMode === "video" ? "Video call" : "Voice call";
  if (m.callStatus === "completed") return { title: kind, sub: m.callDuration ? fmtDuration(m.callDuration) : "Connected", bad: false };
  if (m.callStatus === "no-answer") return mine ? { title: kind, sub: "No answer", bad: false } : { title: "Missed " + kind.toLowerCase(), sub: "Tap to call back", bad: true };
  if (m.callStatus === "declined") return { title: kind, sub: mine ? "Declined" : "You declined", bad: false };
  return { title: kind, sub: "Couldn't connect", bad: !mine };
}
function buildMessage(id, m) {
  const mine = m.senderId === currentUser.uid;
  const wrap = el("div", "message " + (mine ? "mine" : "theirs")); wrap.dataset.id = id; wrap._m = m;
  const meta = el("div", "message-meta");
  const time = el("small", "message-time", messageTime(m));
  wrap._time = time;
  if (m.deleted) {
    wrap.classList.add("deleted"); wrap._isDeleted = true;
    const body = el("div", "message-bubble"); body.append(el("em", "deleted-text", "This message was deleted"));
    meta.append(time); wrap.append(body, meta);
  } else if (m.type === "call") {
    wrap.classList.add("call-msg");
    const t = callMessageText(m, mine);
    const bubble = el("div", "call-bubble");
    const ico = el("span", "call-ico" + (t.bad ? " bad" : "")); ico.innerHTML = svg(m.callMode === "video" ? "video" : (mine ? "call-out" : "call-in"));
    const copy = el("div", "call-copy"); copy.append(el("strong", "", t.title), el("span", "", t.sub));
    bubble.append(ico, copy); meta.append(time); wrap.append(bubble, meta);
    if (!mine && t.bad) { // missed call: tap to call back
      bubble.classList.add("tappable");
      bubble.addEventListener("click", () => { if (!selectedIds.size && activeChat) startCall(activeChat, m.callMode === "video" ? "video" : "audio"); });
    }
  } else {
    if (m.replyText) wrap.append(el("small", "reply-quote", "↪ " + m.replyText));
    const body = el("div", "message-bubble");
    if (m.text) { wrap._textEl = el("div", "message-text", m.text); body.append(wrap._textEl); }
    if (m.voiceUrl) body.append(buildVoicePlayer(m));
    if (m.fileUrl) body.append(buildFileBlock(m));
    const reactions = el("button", "reaction-chip"); reactions.type = "button";
    const actions = el("div", "message-actions");
    const replyBtn = el("button", "msg-act"); replyBtn.type = "button"; replyBtn.title = "Reply"; replyBtn.setAttribute("aria-label", "Reply"); replyBtn.innerHTML = svg("reply");
    replyBtn.onclick = () => { window.hermesReply = { id, text: (wrap._m.text || wrap._m.fileName || (wrap._m.voiceUrl ? "Voice note" : "Attachment")).slice(0, 90) }; window.hermesEdit = null; refreshBanner(); $("message-input")?.focus(); };
    const reactBtn = el("button", "msg-act react"); reactBtn.type = "button"; reactBtn.title = "React"; reactBtn.setAttribute("aria-label", "React with a heart"); reactBtn.innerHTML = svg("heart");
    const toggleReaction = async () => {
      try {
        const mineReacted = !!(wrap._reactions || {})[currentUser.uid];
        await updateDoc(doc(db, "conversations", activeChat.id, "messages", id), { [`reactions.${currentUser.uid}`]: mineReacted ? deleteField() : "❤️" });
      } catch (e) { toast("Reaction failed: " + (e.code === "permission-denied" ? "publish the updated firestore.rules." : e.message)); }
    };
    reactBtn.onclick = toggleReaction; reactions.onclick = toggleReaction;
    actions.append(replyBtn, reactBtn); meta.append(time, actions);
    wrap.append(body, reactions, meta);
    wrap._chip = reactions; wrap._react = reactBtn;
  }
  attachSelectionHandlers(wrap);
  updateMessageNode(wrap, m);
  return wrap;
}
function updateMessageNode(node, m) {
  node._m = m; node._reactions = m.reactions || {};
  if (m.deleted && !node._isDeleted) {
    node._isDeleted = true; node.classList.add("deleted"); node.classList.remove("call-msg");
    node.querySelectorAll(".reply-quote,.message-bubble,.call-bubble,.reaction-chip,.message-actions").forEach(n => n.remove());
    const body = el("div", "message-bubble"); body.append(el("em", "deleted-text", "This message was deleted"));
    node.insertBefore(body, node.firstChild); node._chip = null; node._react = null; node._textEl = null;
  } else if (node._textEl && typeof m.text === "string" && node._textEl.textContent !== m.text) node._textEl.textContent = m.text;
  if (node._time) node._time.textContent = (m.edited && !m.deleted ? "edited · " : "") + messageTime(m);
  const count = reactionCount(m);
  if (node._chip) { node._chip.textContent = count ? `❤️ ${count > 1 ? count : ""}`.trim() : ""; node._chip.classList.toggle("hidden", !count); }
  node._react?.classList.toggle("on", !!node._reactions[currentUser?.uid]);
}

// ---- Selecting, deleting and editing messages ----
let selectedIds = new Set(), hiddenIds = new Set();
const hiddenKey = () => `hermes:hidden:${currentUser?.uid}:${activeChat?.id}`;
function loadHidden() { try { hiddenIds = new Set(JSON.parse(localStorage.getItem(hiddenKey()) || "[]")); } catch { hiddenIds = new Set(); } }
function saveHidden() { try { localStorage.setItem(hiddenKey(), JSON.stringify([...hiddenIds].slice(-500))); } catch {} }
const messageNode = id => $("messages")?.querySelector(`[data-id="${CSS.escape(id)}"]`);
function selectedNodes() { return [...selectedIds].map(messageNode).filter(Boolean); }
function toggleSelect(node) {
  if (!node) return;
  const id = node.dataset.id;
  if (selectedIds.has(id)) { selectedIds.delete(id); node.classList.remove("selected"); } else { selectedIds.add(id); node.classList.add("selected"); }
  updateSelectionUi();
}
function clearSelection() { selectedIds.forEach(id => messageNode(id)?.classList.remove("selected")); selectedIds.clear(); updateSelectionUi(); }
function updateSelectionUi() {
  const panel = $("chat-panel"); if (!panel) return;
  const nodes = selectedNodes(), n = nodes.length;
  panel.classList.toggle("selecting", n > 0);
  if (!$("sel-count")) return;
  $("sel-count").textContent = `${n} selected`;
  const one = n === 1 ? nodes[0] : null, m = one?._m;
  $("sel-edit").classList.toggle("hidden", !(one && m.senderId === currentUser.uid && m.text && !m.deleted && !m.voiceUrl && !m.fileUrl && m.type !== "call"));
  $("sel-reply").classList.toggle("hidden", !(one && m.type !== "call" && !m.deleted));
  $("sel-copy").classList.toggle("hidden", !(n > 0 && nodes.every(x => x._m?.text && !x._m.deleted)));
}
function attachSelectionHandlers(wrap) {
  let timer = null, fired = false, x0 = 0, y0 = 0;
  const cancel = () => { clearTimeout(timer); timer = null; };
  wrap.addEventListener("pointerdown", e => { if (e.button > 0) return; fired = false; x0 = e.clientX; y0 = e.clientY; cancel(); timer = setTimeout(() => { fired = true; navigator.vibrate?.(15); toggleSelect(wrap); }, 450); });
  wrap.addEventListener("pointermove", e => { if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) cancel(); });
  ["pointerup", "pointercancel", "pointerleave"].forEach(t => wrap.addEventListener(t, cancel));
  wrap.addEventListener("click", e => {
    if (fired) { fired = false; e.preventDefault(); e.stopPropagation(); return; }
    if (selectedIds.size) { e.preventDefault(); e.stopPropagation(); toggleSelect(wrap); }
  }, true);
  wrap.addEventListener("contextmenu", e => { e.preventDefault(); if (!fired) toggleSelect(wrap); });
}
document.addEventListener("keydown", e => { if (e.key === "Escape" && selectedIds.size) clearSelection(); });
function refreshBanner() {
  const banner = $("reply-banner"); if (!banner) return;
  if (window.hermesEdit) { banner.textContent = "Editing message  ×"; banner.classList.remove("hidden"); banner.classList.add("editing"); }
  else if (window.hermesReply) { banner.textContent = "Replying to: " + window.hermesReply.text + "  ×"; banner.classList.remove("hidden", "editing"); }
  else { banner.classList.add("hidden"); banner.classList.remove("editing"); }
}
function startEdit(id, text) {
  window.hermesEdit = { id }; window.hermesReply = null;
  const input = $("message-input"); input.value = text; syncComposerButtons(); refreshBanner(); input.focus();
}
function askConfirm(title, body, okLabel = "OK") {
  return new Promise(resolve => {
    const overlay = el("div", "confirm-overlay"), card = el("div", "confirm-card");
    card.innerHTML = `<h3></h3><p></p><div class="confirm-actions"><button type="button" class="confirm-cancel">Cancel</button><button type="button" class="confirm-ok"></button></div>`;
    card.querySelector("h3").textContent = title; card.querySelector("p").textContent = body; card.querySelector(".confirm-ok").textContent = okLabel;
    const done = value => { overlay.remove(); resolve(value); };
    card.querySelector(".confirm-cancel").onclick = () => done(false); card.querySelector(".confirm-ok").onclick = () => done(true);
    overlay.addEventListener("click", e => { if (e.target === overlay) done(false); });
    overlay.append(card); (document.querySelector("dialog[open]") || document.body).append(overlay); // inside an open dialog it would otherwise be hidden behind it
  });
}
async function deleteSelected() {
  const nodes = selectedNodes(); if (!nodes.length || !activeChat) return;
  const mine = nodes.filter(n => n._m?.senderId === currentUser.uid), others = nodes.filter(n => n._m?.senderId !== currentUser.uid);
  const parts = [];
  if (mine.length) parts.push(mine.length === 1 ? "Your message will be deleted for everyone." : `${mine.length} of your messages will be deleted for everyone.`);
  if (others.length) parts.push(others.length === 1 ? "One message from someone else will be removed from this device only." : `${others.length} messages from others will be removed from this device only.`);
  const ok = await askConfirm(`Delete ${nodes.length} message${nodes.length > 1 ? "s" : ""}?`, parts.join(" "), "Delete");
  if (!ok) return;
  const chatId = activeChat.id;
  clearSelection();
  others.forEach(n => { hiddenIds.add(n.dataset.id); n.remove(); });
  if (others.length) saveHidden();
  await Promise.all(mine.map(n => updateDoc(doc(db, "conversations", chatId, "messages", n.dataset.id), {
    deleted: true, text: "", voiceUrl: deleteField(), fileUrl: deleteField(), fileName: deleteField(), fileType: deleteField(),
    replyText: deleteField(), replyTo: deleteField(), reactions: deleteField(), deletedAt: serverTimestamp()
  }).catch(e => toast("Could not delete a message: " + e.message))));
}
async function sendMessage(event) {
  event.preventDefault();
  if (rec) { stopRecording(); return; }
  const input = $("message-input"), text = input.value.trim();
  if (!text || !activeChat) return;
  if (window.hermesEdit) {
    const editId = window.hermesEdit.id;
    try {
      await updateDoc(doc(db, "conversations", activeChat.id, "messages", editId), { text, edited: true, editedAt: serverTimestamp() });
      window.hermesEdit = null; input.value = ""; syncComposerButtons(); refreshBanner();
    } catch (error) { toast("Could not edit the message: " + error.message); }
    return;
  }
  const chat = activeChat;
  input.value = ""; syncComposerButtons();
  const reply = window.hermesReply;
  try {
    const messageRef = await addDoc(collection(db, "conversations", chat.id, "messages"), {
      text, senderId: currentUser.uid, createdAt: serverTimestamp(), ...(reply ? { replyTo: reply.id, replyText: reply.text } : {})
    });
    window.hermesReply = null; refreshBanner();
    await setDoc(doc(db, "conversations", chat.id), { lastMessage: text, updatedAt: serverTimestamp() }, { merge: true });
    requestServerNotification("message", { conversationId: chat.id, messageId: messageRef.id });
  } catch (error) { toast("Message not sent: " + error.message); if (activeChat?.id === chat.id && input) { input.value = text; syncComposerButtons(); } }
}

// ---- Voice-note player ----------------------------------------------------
let currentVoice = null;
function stopAllVoice() { if (currentVoice) { try { currentVoice.pause(); } catch {} currentVoice = null; } }
function buildVoicePlayer(m) {
  const wrap = el("div", "voice-player");
  const btn = el("button", "voice-play"); btn.type = "button"; btn.setAttribute("aria-label", "Play voice note"); btn.innerHTML = svg("play");
  const seek = el("input", "voice-seek"); seek.type = "range"; seek.min = "0"; seek.max = "1000"; seek.value = "0"; seek.setAttribute("aria-label", "Seek");
  const time = el("span", "voice-time", fmtTime(m.voiceDuration || 0));
  const audio = new Audio(); audio.preload = "metadata"; audio.src = m.voiceUrl; audio.setAttribute("playsinline", "");
  let known = Number(m.voiceDuration) || 0, seeking = false;
  const total = () => (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : known);
  const paint = () => {
    const t = total();
    if (!seeking) seek.value = t ? String(Math.min(1000, Math.round((audio.currentTime / t) * 1000))) : "0";
    seek.style.setProperty("--p", (Number(seek.value) / 10) + "%");
    time.textContent = (audio.paused && audio.currentTime === 0) ? fmtTime(t) : fmtTime(audio.currentTime);
  };
  audio.addEventListener("loadedmetadata", () => {
    // MediaRecorder WebM files often report Infinity; seeking far forward makes the browser compute the length.
    if (audio.duration === Infinity) {
      audio.currentTime = 1e101;
      audio.addEventListener("timeupdate", function fix() { audio.removeEventListener("timeupdate", fix); known = Number.isFinite(audio.duration) ? audio.duration : known; audio.currentTime = 0; paint(); });
    } else { paint(); }
  });
  audio.addEventListener("timeupdate", paint);
  audio.addEventListener("play", () => { btn.innerHTML = svg("pause"); btn.setAttribute("aria-label", "Pause voice note"); wrap.classList.add("playing"); });
  const reset = () => { btn.innerHTML = svg("play"); btn.setAttribute("aria-label", "Play voice note"); wrap.classList.remove("playing"); };
  audio.addEventListener("pause", () => { reset(); paint(); });
  audio.addEventListener("ended", () => { reset(); audio.currentTime = 0; paint(); });
  audio.addEventListener("error", () => {
    wrap.classList.add("broken"); time.textContent = "Can't play";
    if (!wrap.querySelector(".voice-dl")) { const dl = el("a", "voice-dl"); dl.href = m.voiceUrl; dl.target = "_blank"; dl.rel = "noopener"; dl.setAttribute("aria-label", "Download voice note"); dl.innerHTML = svg("download"); wrap.append(dl); }
  });
  btn.addEventListener("click", async () => {
    if (wrap.classList.contains("broken")) return;
    if (!audio.paused) { audio.pause(); return; }
    if (currentVoice && currentVoice !== audio) currentVoice.pause();
    currentVoice = audio;
    try { await audio.play(); } catch (error) { if (error.name !== "AbortError") toast("This voice note can't be played on this device."); }
  });
  seek.addEventListener("input", () => { seeking = true; const t = total(); if (t) audio.currentTime = (Number(seek.value) / 1000) * t; paint(); });
  seek.addEventListener("change", () => { seeking = false; });
  wrap.append(btn, seek, time); paint();
  return wrap;
}

// ===================== Voice & video calling =====================
let callChatId = null, callOutcomeHint = null, ringTimer = null, ringTone = null, audioCtx = null, wakeLock = null;
let remoteStream = null, answerApplied = false, callEnding = false, callStarting = false, callReconnecting = false;
let cameraFacing = "user", callPeerName = "", incomingDismissTimer = null, localHasVideo = false;

function stopCallListeners() {
  callUnsubscribers.forEach(unsub => { try { unsub(); } catch {} });
  callUnsubscribers = [];
}
function setCallStatus(text) { $("call-status").textContent = text; }
function prepareAudioContext() {
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume?.(); } catch {}
}
function beep(freqs, ms, volume = 0.12) {
  if (!audioCtx) return;
  try {
    const now = audioCtx.currentTime, gain = audioCtx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.04);
    gain.gain.setValueAtTime(volume, now + ms / 1000 - 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + ms / 1000);
    gain.connect(audioCtx.destination);
    freqs.forEach(f => { const osc = audioCtx.createOscillator(); osc.type = "sine"; osc.frequency.value = f; osc.connect(gain); osc.start(now); osc.stop(now + ms / 1000 + 0.02); });
  } catch {}
}
function startRing(kind) {
  stopRing();
  const tick = () => {
    if (kind === "incoming") { beep([440, 480], 900, 0.14); navigator.vibrate?.([350, 150, 350]); }
    else beep([425], 1000, 0.08);
  };
  tick(); ringTone = setInterval(tick, kind === "incoming" ? 2600 : 3200);
}
function stopRing() { if (ringTone) { clearInterval(ringTone); ringTone = null; } navigator.vibrate?.(0); }
async function keepScreenAwake() { try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {} }
function releaseScreen() { try { wakeLock?.release(); } catch {} wakeLock = null; }

function setCallState(state) {
  const overlay = $("call-overlay");
  overlay.dataset.state = state; // incoming | outgoing | active
  const endLabel = overlay.querySelector(".end-label"); if (endLabel) endLabel.textContent = state === "incoming" ? "Decline" : "End";
  overlay.classList.toggle("ringing", state === "incoming" || state === "outgoing");
}
function showCall(name, mode, status, state, uid) {
  const overlay = $("call-overlay");
  callPeerName = name;
  overlay.classList.remove("hidden", "has-remote-video", "local-on", "connected");
  overlay.classList.toggle("mode-video", mode === "video");
  overlay.classList.toggle("mode-audio", mode !== "video");
  $("call-name").textContent = name;
  paintAvatar($("call-avatar"), name, uid);
  $("call-kind").textContent = mode === "video" ? "Hermes video call" : "Hermes voice call";
  setCallStatus(status); setCallState(state); $("call-detail").textContent = "";
  setIcon($("mute-call").querySelector(".ico-slot"), "mic");
  setIcon($("speaker-call").querySelector(".ico-slot"), "speaker");
  setIcon($("camera-call").querySelector(".ico-slot"), "video");
  $("mute-call").classList.remove("active"); $("speaker-call").classList.remove("active"); $("camera-call").classList.remove("active");
  $("mute-call").parentElement.querySelector("small").textContent = "Mute";
  $("speaker-call").parentElement.querySelector("small").textContent = "Sound";
  $("camera-call").parentElement.querySelector("small").textContent = "Camera";
}
function refreshLocalVideoUi() {
  const overlay = $("call-overlay");
  localHasVideo = !!localStream?.getVideoTracks().length;
  overlay.classList.toggle("local-on", localHasVideo && callMode === "video");
  $("camera-call").parentElement.classList.toggle("hidden", !localHasVideo);
  $("flip-call").parentElement.classList.toggle("hidden", !localHasVideo);
  $("local-video").classList.toggle("facing-user", cameraFacing === "user");
}
async function getMedia(mode) {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error("Calling needs a secure (HTTPS) connection and a browser with microphone support.");
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  if (mode !== "video") {
    try { return { stream: await navigator.mediaDevices.getUserMedia({ audio }), mode: "audio" }; }
    catch (error) { throw new Error(mediaErrorMessage(error)); }
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio, video: { facingMode: "user", width: { ideal: 960 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } } });
    return { stream, mode: "video" };
  } catch (videoError) {
    try { // camera missing or blocked: keep the call alive as audio-only instead of failing
      const stream = await navigator.mediaDevices.getUserMedia({ audio });
      toast("Camera unavailable — continuing with audio only.");
      return { stream, mode: "audio" };
    } catch (audioError) { throw new Error(mediaErrorMessage(audioError)); }
  }
}
async function addRemoteIceCandidate(pc, candidate) {
  if (!candidate || !pc) return;
  if (!pc.remoteDescription) { pc._hermesPendingCandidates.push(candidate); return; }
  try { await pc.addIceCandidate(new RTCIceCandidate(candidate)); }
  catch (error) { console.warn("Could not add remote ICE candidate:", error); }
}
async function flushRemoteIceCandidates(pc) {
  const pending = pc?._hermesPendingCandidates || [];
  pc._hermesPendingCandidates = [];
  for (const candidate of pending) await addRemoteIceCandidate(pc, candidate);
}
function playRemoteMedia() {
  const audio = $("remote-audio"), video = $("remote-video");
  const p = audio.play(); if (p?.catch) p.catch(() => setCallStatus("Tap the screen to turn on call sound"));
  video.play?.().catch(() => {});
}
function attachRemoteStream() {
  const audio = $("remote-audio"), video = $("remote-video");
  if (audio.srcObject !== remoteStream) audio.srcObject = remoteStream;
  if (video.srcObject !== remoteStream) { video.srcObject = remoteStream; video.muted = true; }
  if (remoteStream.getVideoTracks().length) $("call-overlay").classList.add("has-remote-video");
  playRemoteMedia();
}
function createPeerConnection(callRef, role) {
  const pc = new RTCPeerConnection(rtcConfig);
  pc._hermesPendingCandidates = [];
  pc._diag = { host: 0, srflx: 0, relay: 0, errors: [], sent: 0, sendFail: 0, sendErr: "" };
  pc._added = 0; pc._queue = []; pc._canSend = role === "callee"; pc._remoteList = [];
  const candidateField = role === "caller" ? "callerCandidates" : "calleeCandidates";
  // Candidates live in the SAME call document as the offer/answer (already readable/writable by both people),
  // so no extra Firestore rules are needed for them.
  pc._pushCandidate = async candidate => {
    try { await updateDoc(callRef, { [candidateField]: arrayUnion(candidate) }); pc._diag.sent++; }
    catch (error) { pc._diag.sendFail++; pc._diag.sendErr = error.code || error.message; console.warn("Could not publish ICE candidate:", error); }
  };
  peer = pc; remoteStream = new MediaStream(); answerApplied = false; callReconnecting = false;
  pc.onicecandidateerror = e => { const url = String(e.url || ""); const tag = `${e.errorCode || "?"} ${url.replace(/^(turns?|stuns?):/, "").replace(/^global\.relay\.metered\.ca/, "metered")}`.replace("?transport=tcp", " tcp"); if (pc._diag.errors.length < 8 && !pc._diag.errors.includes(tag)) pc._diag.errors.push(tag); };
  pc.onicecandidate = event => {
    if (!event.candidate || !callRef) return;
    const kind = (event.candidate.candidate.match(/ typ (\w+)/) || [])[1];
    if (kind && kind in pc._diag) pc._diag[kind]++;
    const candidate = JSON.parse(JSON.stringify(event.candidate.toJSON())); // Firestore rejects undefined fields
    if (pc._canSend) pc._pushCandidate(candidate); else pc._queue.push(candidate);
  };
  // One shared MediaStream built from the arriving tracks: works even when the browser gives no event.streams[0].
  pc.ontrack = event => {
    if (peer !== pc) return;
    if (!remoteStream.getTracks().includes(event.track)) remoteStream.addTrack(event.track);
    event.track.onunmute = () => attachRemoteStream();
    attachRemoteStream();
  };
  pc.onconnectionstatechange = () => {
    if (peer !== pc) return;
    const state = pc.connectionState;
    if (state === "connected") { callReconnecting = false; markCallConnected(); }
    else if (state === "disconnected") {
      callReconnecting = true; setCallStatus("Connection interrupted… reconnecting");
    } else if (state === "failed") {
      const d = pc._diag || {};
      $("call-overlay").classList.remove("ringing");
      setCallStatus("Couldn't connect the call");
      $("call-detail").textContent = (relayAvailable
        ? "These two networks can't reach each other directly and the relay didn't answer. Try Wi-Fi on both phones."
        : "These two phones couldn't find a direct route to each other. Open Profile > Call connection check on both phones, then try again. Or put both on Wi-Fi.")
        + ` [host ${d.host || 0}, stun ${d.srflx || 0}, relay ${d.relay || 0} | routes sent ${d.sent || 0}${d.sendFail ? " (failed " + d.sendFail + ": " + d.sendErr + ")" : ""}, received ${pc._added || 0}${d.errors?.length ? " | " + d.errors.join(" ; ") : ""}]`;
      console.warn("ICE diagnostics:", d);
      setTimeout(() => { if (peer === pc && pc.connectionState === "failed") { toast("The call could not stay connected."); finishCall(true, "failed"); } }, 4000);
    }
  };
  pc.oniceconnectionstatechange = () => { // older Safari has no connectionState
    if (peer !== pc) return;
    if (["connected", "completed"].includes(pc.iceConnectionState)) { callReconnecting = false; markCallConnected(); }
  };
  if (localStream) localStream.getTracks().forEach(track => pc.addTrack(track, localStream));
  return pc;
}
function markCallConnected() {
  if (callConnected) return;
  callConnected = true;
  clearTimeout(ringTimer); stopRing();
  setCallState("active"); $("call-overlay").classList.add("connected"); $("call-detail").textContent = "";
  clearInterval(callClock); callSeconds = 0;
  const paint = () => { if (!callReconnecting) setCallStatus(`${fmtTime(callSeconds)}`); };
  callClock = setInterval(() => { callSeconds++; paint(); }, 1000);
  setCallStatus("00:00"); keepScreenAwake();
}
async function processRemoteCandidates(pc) {
  if (!pc || !pc.remoteDescription) return; // called again as soon as the remote description is set
  while (pc._added < pc._remoteList.length) {
    const candidate = pc._remoteList[pc._added++];
    try { await pc.addIceCandidate(new RTCIceCandidate(candidate)); } catch (error) { console.warn("Could not add remote ICE candidate:", error); }
  }
}
function resetCallState() {
  clearInterval(callClock); clearTimeout(ringTimer); clearTimeout(incomingDismissTimer);
  callClock = null; ringTimer = null; callSeconds = 0; callConnected = false; callEnding = false; answerApplied = false;
  callReconnecting = false; cameraFacing = "user"; callOutcomeHint = null;
}
async function startCall(chat, mode) {
  if (activeCallRef || callStarting || incomingCallSnapshot) return toast("A call is already in progress.");
  if (chat.isGroup || chat.members.length !== 2) return toast("Voice and video calls are currently one-to-one only.");
  if (rec) return toast("Finish your voice note before calling.");
  const other = chat.members.find(id => id !== currentUser.uid);
  const name = chat.memberNames?.[other] || "Hermes contact";
  callStarting = true; prepareAudioContext(); // must happen inside the tap
  try {
    resetCallState(); callMode = mode; callRole = "caller";
    showCall(name, mode, "Starting…", "outgoing", other); callChatId = chat.id;
    const [, media] = await Promise.all([loadTurnConfiguration(), getMedia(mode)]);
    localStream = media.stream; callMode = media.mode;
    $("call-overlay").classList.toggle("mode-video", callMode === "video");
    $("call-overlay").classList.toggle("mode-audio", callMode !== "video");
    $("call-kind").textContent = callMode === "video" ? "Hermes video call" : "Hermes voice call";
    $("local-video").srcObject = localStream; $("local-video").play?.().catch(() => {});
    refreshLocalVideoUi();
    const callRef = doc(collection(db, "conversations", chat.id, "calls"));
    activeCallRef = callRef;
    const pc = createPeerConnection(callRef, "caller");
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await setDoc(callRef, {
      conversationId: chat.id, callerId: currentUser.uid, calleeId: other,
      callerName: currentUser.displayName || currentUser.email || currentUser.phoneNumber || "Hermes member",
      mode: callMode, offer: { type: offer.type, sdp: offer.sdp }, status: "ringing", createdAt: serverTimestamp(),
      callerCandidates: [], calleeCandidates: []
    });
    pc._canSend = true; pc._queue.splice(0).forEach(pc._pushCandidate); // send routes gathered while the document was being created
    setCallStatus("Ringing…"); startRing("outgoing");
    requestServerNotification("call", { conversationId: chat.id, callId: callRef.id });
    callUnsubscribers.push(onSnapshot(callRef, async snap => {
      const data = snap.data();
      if (!data || peer !== pc) return;
      pc._remoteList = data.calleeCandidates || [];
      if (data.answer && !answerApplied) {
        answerApplied = true; stopRing();
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
          if (!callConnected) setCallStatus("Connecting…");
        } catch (error) { console.error("Could not apply answer:", error); toast("Could not connect the call."); finishCall(true, "failed"); }
      }
      await processRemoteCandidates(pc);
      if (data.status === "declined") { toast(data.busy ? "They're on another call." : "Call declined."); finishCall(false, "declined"); }
      else if (data.status === "ended") finishCall(false);
    }, error => { console.error("Call listener failed:", error); toast("Call signalling failed: " + error.message); finishCall(true, "failed"); }));
    ringTimer = setTimeout(() => { if (activeCallRef && !callConnected) { toast("No answer."); finishCall(true, "no-answer"); } }, 45000);
  } catch (error) {
    console.error("Start call failed:", error);
    toast(error.message || "Could not start call."); await finishCall(true, "failed");
  } finally { callStarting = false; }
}
async function acceptIncomingCall(callRef, data) {
  clearTimeout(incomingDismissTimer); stopRing(); prepareAudioContext();
  try {
    activeCallRef = callRef; callRole = "callee"; callMode = data.mode || "audio"; callConnected = false; incomingCallSnapshot = null;
    answerApplied = false; callEnding = false; callSeconds = 0;
    showCall(data.callerName || "Hermes contact", callMode, "Connecting…", "active", data.callerId); callChatId = data.conversationId || null;
    const [, media] = await Promise.all([loadTurnConfiguration(), getMedia(callMode)]);
    localStream = media.stream;
    $("local-video").srcObject = localStream; $("local-video").play?.().catch(() => {});
    refreshLocalVideoUi();
    const pc = createPeerConnection(callRef, "callee");
    await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await updateDoc(callRef, { answer: { type: answer.type, sdp: answer.sdp }, status: "accepted" });
    callUnsubscribers.push(onSnapshot(callRef, snap => {
      const d = snap.data(); if (!d || peer !== pc) return;
      pc._remoteList = d.callerCandidates || []; processRemoteCandidates(pc);
      if (d.status === "ended") finishCall(false);
    }));
    ringTimer = setTimeout(() => { if (activeCallRef && !callConnected) { toast("Call connection timed out."); finishCall(true, "failed"); } }, 45000);
  } catch (error) {
    console.error("Accept call failed:", error);
    toast(error.message || "Could not accept call."); await finishCall(true, "failed");
  }
}
async function finishCall(updateRemote = true, outcome) {
  if (callEnding) return; callEnding = true;
  const chatId = callChatId, wasConnected = callConnected, ref = activeCallRef, role = callRole, mode = callMode, seconds = callSeconds, peerName = callPeerName;
  clearInterval(callClock); clearTimeout(ringTimer); clearTimeout(incomingDismissTimer); stopRing(); releaseScreen();
  callClock = null; ringTimer = null; callConnected = false; stopCallListeners();
  const hide = () => { $("call-overlay").classList.add("hidden"); $("call-overlay").classList.remove("has-remote-video", "local-on", "connected", "ringing"); };
  if (peer) { peer.ontrack = null; peer.onconnectionstatechange = null; peer.oniceconnectionstatechange = null; peer.onicecandidate = null; try { peer.close(); } catch {} peer = null; }
  if (localStream) { localStream.getTracks().forEach(t => t.stop()); localStream = null; }
  remoteStream = null;
  $("remote-video").srcObject = null; $("remote-audio").srcObject = null; $("local-video").srcObject = null;
  hide();
  activeCallRef = null; callRole = null; callChatId = null; incomingCallSnapshot = null; callSeconds = 0; callStarting = false;
  if (ref) {
    if (updateRemote) { try { await updateDoc(ref, { status: "ended", endedAt: serverTimestamp() }); } catch {} }
    if (currentUser) {
      const status = outcome || (wasConnected ? "completed" : (role === "caller" ? "no-answer" : "missed"));
      try { await addDoc(collection(db, "users", currentUser.uid, "callHistory"), { callId: ref.id, mode, role, status, peerName: peerName || "", createdAt: serverTimestamp(), durationSeconds: wasConnected ? seconds : 0 }); }
      catch (e) { console.warn("Call history", e); }
      // The caller writes one entry into the chat, like a normal messaging app.
      if (role === "caller" && chatId) {
        try {
          await addDoc(collection(db, "conversations", chatId, "messages"), { type: "call", callMode: mode, callStatus: status, callDuration: wasConnected ? seconds : 0, text: "", senderId: currentUser.uid, createdAt: serverTimestamp() });
          await setDoc(doc(db, "conversations", chatId), { lastMessage: (mode === "video" ? "Video call" : "Voice call") + (status === "completed" ? "" : status === "no-answer" ? " · No answer" : status === "declined" ? " · Declined" : ""), updatedAt: serverTimestamp() }, { merge: true });
        } catch (e) { console.warn("Call entry", e); }
      }
    }
  }
  callEnding = false;
}
function dismissIncoming() {
  clearTimeout(incomingDismissTimer); stopRing();
  incomingCallSnapshot = null;
  if (!activeCallRef) { $("call-overlay").classList.add("hidden"); $("call-overlay").classList.remove("ringing"); }
}
$("end-call").addEventListener("click", async () => {
  if (incomingCallSnapshot && !activeCallRef) { // declining an incoming call
    const ref = incomingCallSnapshot.ref, name = incomingCallSnapshot.data.callerName, mode = incomingCallSnapshot.data.mode;
    dismissIncoming();
    try { await updateDoc(ref, { status: "declined" }); } catch {}
    try { await addDoc(collection(db, "users", currentUser.uid, "callHistory"), { callId: ref.id, mode: mode || "audio", role: "callee", status: "declined", peerName: name || "", createdAt: serverTimestamp(), durationSeconds: 0 }); } catch {}
    return;
  }
  finishCall(true);
});
$("mute-call").addEventListener("click", () => {
  const track = localStream?.getAudioTracks()[0]; if (!track) return;
  track.enabled = !track.enabled;
  $("mute-call").classList.toggle("active", !track.enabled);
  setIcon($("mute-call").querySelector(".ico-slot"), track.enabled ? "mic" : "mic-off");
  $("mute-call").parentElement.querySelector("small").textContent = track.enabled ? "Mute" : "Unmute";
});
$("camera-call").addEventListener("click", () => {
  const track = localStream?.getVideoTracks()[0]; if (!track) return;
  track.enabled = !track.enabled;
  $("camera-call").classList.toggle("active", !track.enabled);
  setIcon($("camera-call").querySelector(".ico-slot"), track.enabled ? "video" : "video-off");
  $("local-video").style.visibility = track.enabled ? "visible" : "hidden";
});
$("flip-call").addEventListener("click", async () => {
  const old = localStream?.getVideoTracks()[0], sender = peer?.getSenders().find(s => s.track?.kind === "video");
  if (!old || !sender) return;
  const next = cameraFacing === "user" ? "environment" : "user";
  try {
    const fresh = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: next }, width: { ideal: 960 }, height: { ideal: 720 } } });
    const track = fresh.getVideoTracks()[0];
    await sender.replaceTrack(track);
    localStream.removeTrack(old); old.stop(); localStream.addTrack(track);
    cameraFacing = next; $("local-video").srcObject = localStream; refreshLocalVideoUi();
  } catch (error) { toast("Could not switch camera."); }
});
$("speaker-call").addEventListener("click", () => {
  const audio = $("remote-audio"); audio.muted = !audio.muted;
  $("speaker-call").classList.toggle("active", audio.muted);
  setIcon($("speaker-call").querySelector(".ico-slot"), audio.muted ? "speaker-off" : "speaker");
  $("speaker-call").parentElement.querySelector("small").textContent = audio.muted ? "Sound off" : "Sound";
});
$("call-overlay").addEventListener("pointerdown", () => { if (peer && remoteStream) playRemoteMedia(); }); // browsers need a tap to start sound
$("accept-call").addEventListener("click", async () => {
  if (incomingCallSnapshot && !activeCallRef) await acceptIncomingCall(incomingCallSnapshot.ref, incomingCallSnapshot.data);
});
window.addEventListener("pagehide", () => { // best effort: do not leave a ringing call behind
  if (activeCallRef && callRole === "caller" && !callConnected) { try { updateDoc(activeCallRef, { status: "ended" }); } catch {} }
});
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && wakeLock === null && callConnected) keepScreenAwake(); });
// Incoming calls: one listener per conversation on conversations/{id}/calls.
// This uses only automatic indexes, so NO custom Firestore index is needed.
const callWatchers = new Map();
function stopIncomingCallWatchers() { callWatchers.forEach(unsub => { try { unsub(); } catch {} }); callWatchers.clear(); }
function handleIncomingCallChange(change) {
  if (change.type === "removed") { // caller hung up (or someone else answered) before we picked up
    if (incomingCallSnapshot?.ref.id === change.doc.id && !activeCallRef) { toast("Missed call."); dismissIncoming(); }
    return;
  }
  if (change.type !== "added") return;
  const data = change.doc.data();
  const created = data.createdAt?.toMillis?.();
  if (created && Date.now() - created > 120000) return; // abandoned "ringing" document from an old session
  if (activeCallRef || callStarting || incomingCallSnapshot) { updateDoc(change.doc.ref, { status: "declined", busy: true }).catch(() => {}); return; }
  incomingCallSnapshot = { ref: change.doc.ref, data };
  callMode = data.mode || "audio";
  showCall(data.callerName || "Hermes contact", callMode, callMode === "video" ? "Incoming video call" : "Incoming voice call", "incoming", data.callerId);
  prepareAudioContext(); startRing("incoming");
  clearTimeout(incomingDismissTimer);
  incomingDismissTimer = setTimeout(() => { if (incomingCallSnapshot && !activeCallRef) dismissIncoming(); }, 50000);
}
function syncIncomingCallWatchers() {
  if (!currentUser) return;
  const ids = new Set(conversations.map(c => c.id));
  callWatchers.forEach((unsub, id) => { if (!ids.has(id)) { try { unsub(); } catch {} callWatchers.delete(id); } });
  ids.forEach(id => {
    if (callWatchers.has(id)) return;
    const q = query(collection(db, "conversations", id, "calls"), where("calleeId", "==", currentUser.uid), where("status", "==", "ringing"));
    callWatchers.set(id, onSnapshot(q, snap => snap.docChanges().forEach(handleIncomingCallChange),
      error => console.error("Incoming call listener:", error)));
  });
}
async function watchIncomingCalls() {
  stopIncomingCallWatchers();
  incomingCallUnsubscribe = stopIncomingCallWatchers; // sign-out calls this
  syncIncomingCallWatchers();
}
function callHistoryRow(v) {
  const row = el("div", "feature-row call-row");
  const outgoing = v.role === "caller";
  const labels = { completed: "", declined: "Declined", missed: "Missed", "no-answer": "No answer", failed: "Failed", ended: "" };
  const bad = ["missed", "failed", "declined"].includes(v.status);
  const icon = el("span", "call-row-ico" + (bad ? " bad" : "")); icon.innerHTML = svg(v.mode === "video" ? "video" : (outgoing ? "call-out" : "call-in"));
  const copy = el("div", "call-row-copy");
  copy.append(el("strong", "", v.peerName || (outgoing ? "Outgoing call" : "Incoming call")));
  const when = v.createdAt?.toDate ? v.createdAt.toDate().toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
  const bits = [v.mode === "video" ? "Video" : "Voice", outgoing ? "Outgoing" : "Incoming", labels[v.status] || (v.durationSeconds ? fmtTime(v.durationSeconds) : ""), when].filter(Boolean);
  copy.append(el("small", "", bits.join(" · ")));
  row.append(icon, copy); return row;
}

function showNewChat() { $("find-result").textContent = ""; $("contact-email").value = ""; $("new-chat-dialog").showModal(); }
$("new-chat-btn").addEventListener("click", showNewChat);
$("welcome-new-chat").addEventListener("click", showNewChat);

$("create-group-btn").addEventListener("click", async()=>{
  const title=prompt("Group name:");if(!title?.trim())return;
  const emails=prompt("Enter member email addresses, separated by commas:");if(!emails)return;
  try{const members=[currentUser.uid],memberNames={[currentUser.uid]:currentUser.displayName||currentUser.email.split("@")[0]};for(const email of emails.split(",").map(x=>x.trim().toLowerCase()).filter(Boolean)){const found=await getDocs(query(collection(db,"users"),where("email","==",email)));if(!found.empty){const person=found.docs[0].data();if(person.uid!==currentUser.uid&&!members.includes(person.uid)){members.push(person.uid);memberNames[person.uid]=person.displayName||email.split("@")[0]}}}if(members.length<2)return toast("Add at least one registered Hermes member.");const created=await addDoc(collection(db,"conversations"),{members,memberNames,isGroup:true,name:title.trim(),createdBy:currentUser.uid,lastMessage:"Group created",createdAt:serverTimestamp(),updatedAt:serverTimestamp()});$("new-chat-dialog").close();openChat({id:created.id,members,memberNames,isGroup:true,name:title.trim()});toast("Group chat created.")}catch(e){toast("Could not create group: "+e.message)}
});

$("find-contact-btn").addEventListener("click", async () => {
  const identifier = $("contact-email").value.trim();
  if (!identifier) return;
  $("find-result").textContent = "Looking for that account…";
  try {
    const isPhone = /^\+?[\d\s().-]{7,}$/.test(identifier);
    let found;
    if (isPhone) {
      let phone = identifier.replace(/[\s().-]/g, "");
      if (!phone.startsWith("+")) phone = /^0\d{10}$/.test(phone) ? "+234" + phone.slice(1) : "+" + phone;
      found = await getDocs(query(collection(db, "users"), where("phoneNumber", "==", phone)));
    } else {
      const email=identifier.toLowerCase();
      found = await getDocs(query(collection(db, "users"), where("email", "==", email)));
    }
    if (found.empty) { $("find-result").textContent = "No Hermes account found. Check the email, or the full number with its country code."; return; }
    const person = found.docs[0].data();
    if (person.uid === currentUser.uid) { $("find-result").textContent = "That's your own account."; return; }
    const members = [currentUser.uid, person.uid].sort();
    const existing = conversations.find(c => c.members?.length === 2 && [...c.members].sort().join("|") === members.join("|"));
    let chat = existing;
    if (!chat) {
      const memberNames = { [currentUser.uid]: currentUser.displayName || currentUser.email.split("@")[0], [person.uid]: person.displayName || person.email?.split("@")[0] || person.phoneNumber || "Hermes member" };
      const created = await addDoc(collection(db, "conversations"), { members, memberNames, lastMessage:"", createdAt:serverTimestamp(), updatedAt:serverTimestamp() });
      chat = { id:created.id, members, memberNames, lastMessage:"" };
    }
    $("new-chat-dialog").close();
    openChat(chat);
  } catch (error) { $("find-result").textContent = "Could not find account: " + error.message; }
});

// ---- Tabs: every tab has its own page, built once and switched instantly ----
const tabPanes = {};
function ensureTabPanes() {
  const card = $("placeholder-view").querySelector(".placeholder-card");
  if (card.dataset.ready) return;
  card.dataset.ready = "1"; card.innerHTML = ""; card.classList.add("tab-card");
  const build = (key, html) => { const pane = el("div", "tab-pane hidden"); pane.dataset.pane = key; pane.innerHTML = html; card.append(pane); tabPanes[key] = pane; };
  build("updates", `<div class="welcome-symbol">${svg("updates", "ico big")}</div><div class="eyebrow">24-HOUR MOMENTS</div><h2>Updates</h2><p>Share a short update with your Hermes contacts.</p><textarea id="status-text" maxlength="500" placeholder="What would you like to share?"></textarea><button id="post-status" class="primary-btn" type="button">Share update <span>→</span></button><div id="status-feed" class="feature-feed"></div>`);
  build("communities", `<div class="welcome-symbol">${svg("people", "ico big")}</div><div class="eyebrow">YOUR CIRCLES</div><h2>Communities</h2><p>Create a community space and invite people by their Hermes email.</p><input id="community-name" placeholder="Community name"><textarea id="community-about" placeholder="What is this community about?"></textarea><button id="create-community" class="primary-btn" type="button">Create community <span>→</span></button><div id="community-feed" class="feature-feed"></div>`);
  build("calls", `<div class="welcome-symbol">${svg("phone", "ico big")}</div><div class="eyebrow">RECENT CONNECTIONS</div><h2>Call history</h2><p>Your recent voice and video calls on this account.</p><div id="call-history-feed" class="feature-feed"></div>`);
  $("post-status").onclick = async () => {
    const text = $("status-text").value.trim(); if (!text) return toast("Write something first.");
    try { await addDoc(collection(db, "statuses"), { uid: currentUser.uid, name: currentUser.displayName || "Hermes member", text, createdAt: serverTimestamp(), expiresAt: new Date(Date.now() + 86400000) }); $("status-text").value = ""; toast("Update shared for 24 hours."); loadStatuses(); }
    catch (e) { toast("Could not share update: " + e.message); }
  };
  $("create-community").onclick = async () => {
    const name = $("community-name").value.trim(), about = $("community-about").value.trim(); if (!name) return toast("Enter a community name.");
    try { await addDoc(collection(db, "communities"), { name, about, ownerId: currentUser.uid, members: [currentUser.uid], createdAt: serverTimestamp() }); toast("Community created."); loadCommunities(); }
    catch (e) { toast("Could not create: " + e.message); }
  };
}
function showFeatureTab(tab) {
  const titles = { chats: ["YOUR MESSAGES", "Chats"], updates: ["YOUR MOMENTS", "Updates"], communities: ["YOUR PEOPLE", "Communities"], calls: ["STAY IN TOUCH", "Calls"] };
  const set = (id, text) => { const node = $(id); if (node) node.textContent = text; };
  set("section-eyebrow", (titles[tab] || titles.chats)[0]); set("section-title", (titles[tab] || titles.chats)[1]);
  $("chats-view").classList.toggle("hidden", tab !== "chats");
  $("placeholder-view").classList.toggle("hidden", tab === "chats");
  if (tab === "chats") return;
  ensureTabPanes();
  Object.entries(tabPanes).forEach(([key, pane]) => pane.classList.toggle("hidden", key !== tab));
  $("placeholder-view").scrollTop = 0;
  // Page is already visible; data refreshes in the background.
  if (tab === "updates") loadStatuses(); else if (tab === "communities") loadCommunities(); else if (tab === "calls") loadCallHistory();
}
async function loadCallHistory() {
  const feed = $("call-history-feed"); if (!feed || !currentUser) return;
  try {
    const snap = await getDocs(query(collection(db, "users", currentUser.uid, "callHistory"), orderBy("createdAt", "desc"), limit(30)));
    feed.innerHTML = ""; snap.forEach(d => feed.append(callHistoryRow(d.data())));
    if (!snap.size) feed.textContent = "No calls yet.";
  } catch (e) { toast("Call history unavailable: " + e.message); }
}
async function loadStatuses(){try{const snap=await getDocs(query(collection(db,"statuses"),orderBy("createdAt","desc"),limit(40)));const feed=$("status-feed");if(!feed)return;feed.innerHTML="";snap.forEach(d=>{const v=d.data();if(v.expiresAt?.toDate && v.expiresAt.toDate()<new Date())return;const row=document.createElement("div");row.className="feature-row";row.innerHTML="<strong></strong><p></p>";row.querySelector("strong").textContent=v.name||"Hermes member";row.querySelector("p").textContent=v.text||"";feed.append(row)});if(!feed.children.length)feed.textContent="No recent updates yet."}catch(e){toast("Updates unavailable: "+e.message)}}
async function loadCommunities(){try{const snap=await getDocs(query(collection(db,"communities"),orderBy("createdAt","desc"),limit(40)));const feed=$("community-feed");if(!feed)return;feed.innerHTML="";snap.forEach(d=>{const v=d.data(),row=document.createElement("div");row.className="feature-row";const title=document.createElement("strong");title.textContent=v.name;const about=document.createElement("p");about.textContent=v.about||"A Hermes community";row.append(title,about);if(!(v.members||[]).includes(currentUser.uid)){const btn=document.createElement("button");btn.textContent="Join";btn.onclick=async()=>{try{await updateDoc(doc(db,"communities",d.id),{members:arrayUnion(currentUser.uid)});toast("Joined community.");loadCommunities()}catch(e){toast(e.message)}};row.append(btn)}else{const joined=document.createElement("small");joined.textContent="Member";row.append(joined)}feed.append(row)});if(!feed.children.length)feed.textContent="No communities yet. Create the first one."}catch(e){toast("Communities unavailable: "+e.message)}}
// ---- Media storage: Supabase when configured, otherwise Firebase Storage ----
async function uploadMedia(path, blob, contentType) {
  const base = (SUPABASE_URL || "").replace(/\/$/, "");
  if (base && SUPABASE_ANON_KEY) {
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    const response = await fetch(`${base}/storage/v1/object/${SUPABASE_BUCKET}/${encoded}`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        // Legacy anon keys are JWTs (start with "eyJ") and go in Authorization too; new "sb_publishable_" keys must only use apikey.
        ...(SUPABASE_ANON_KEY.startsWith("eyJ") ? { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } : {}),
        "Content-Type": contentType || "application/octet-stream", "x-upsert": "false", "cache-control": "max-age=31536000"
      },
      body: blob
    });
    if (!response.ok) {
      let detail = ""; try { detail = (await response.json()).message || ""; } catch {}
      const error = new Error(detail || `Supabase upload failed (${response.status})`); error.code = "supabase/" + response.status; throw error;
    }
    return `${base}/storage/v1/object/public/${SUPABASE_BUCKET}/${encoded}`;
  }
  const target = storageRef(storage, "chat-media/" + path);
  await uploadBytes(target, blob, contentType ? { contentType } : undefined);
  return getDownloadURL(target);
}
function uploadErrorMessage(error) {
  const code = error?.code || "";
  if (code === "storage/unauthorized") return "Upload blocked by Firebase Storage rules.";
  if (code.startsWith("supabase/")) {
    const status = code.split("/")[1];
    if (status === "400" || status === "403" || status === "401") return "Upload blocked — check the Supabase bucket policy and file type limits. " + (error.message || "");
    if (status === "413") return "That file is too large for the Supabase bucket limit.";
    if (status === "404") return "Supabase bucket not found — create a public bucket named chat-media.";
  }
  return error?.message || code || "Please try again.";
}
async function uploadAttachment(e) {
  const files = Array.from(e.target.files || []);
  if (!files.length || !activeChat) return;
  const chatAtStart = activeChat;
  const tooLarge = files.find(file => file.size > 15 * 1024 * 1024);
  if (tooLarge) { toast(`${tooLarge.name} is over the 15 MB limit.`); e.target.value = ""; return; }
  try {
    for (const file of files) {
      toast(`Uploading ${file.name}…`);
      const safeName = file.name.replace(/[^a-z0-9._-]/gi, "_");
      const path = `${chatAtStart.id}/${currentUser.uid}/${Date.now()}-${safeName}`;
      const url = await uploadMedia(path, file, file.type || "application/octet-stream");
      const messageRef = await addDoc(collection(db, "conversations", chatAtStart.id, "messages"), {
        text: "", fileUrl: url, fileName: file.name, fileType: file.type || "application/octet-stream",
        senderId: currentUser.uid, createdAt: serverTimestamp()
      });
      requestServerNotification("message", { conversationId: chatAtStart.id, messageId: messageRef.id });
      await setDoc(doc(db, "conversations", chatAtStart.id), {
        lastMessage: "📎 " + file.name, updatedAt: serverTimestamp()
      }, { merge: true });
    }
    toast(files.length === 1 ? "Attachment sent." : `${files.length} attachments sent.`);
  } catch (err) {
    console.error("Hermes attachment upload failed:", err);
    toast("Upload failed: " + uploadErrorMessage(err));
  } finally { e.target.value = ""; }
}
// ===================== Voice notes (recording) =====================
const VOICE_LIMIT = 120; // seconds
let rec = null;
function pickAudioMime() {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/aac", "audio/ogg;codecs=opus"];
  return candidates.find(t => window.MediaRecorder?.isTypeSupported?.(t)) || "";
}
function setRecordingUi(on) {
  const form = $("message-form"); if (!form) return;
  form.classList.toggle("recording", on);
  const btn = $("voice-message-btn");
  if (btn) {
    btn.classList.remove("hidden");
    btn.innerHTML = svg(on ? "send" : "mic");
    btn.classList.toggle("rec-send", on);
    btn.setAttribute("aria-label", on ? "Send voice note" : "Record voice note");
    btn.title = on ? "Send voice note" : "Record voice note";
  }
  if (!on) { const t = $("rec-timer"); if (t) t.textContent = "0:00"; syncComposerButtons(); }
  else $("send-btn")?.classList.add("hidden");
}
async function startRecording() {
  if (rec || !activeChat) return;
  if (!window.MediaRecorder || !navigator.mediaDevices?.getUserMedia) return toast("Voice notes are not supported in this browser.");
  if (!window.isSecureContext) return toast("Voice notes need a secure (HTTPS) connection.");
  if (activeCallRef || incomingCallSnapshot) return toast("Finish your call before recording a voice note.");
  const chat = activeChat;
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch (error) { return toast(mediaErrorMessage(error)); }
  if (activeChat?.id !== chat.id || rec) { stream.getTracks().forEach(t => t.stop()); return; } // user left while the permission prompt was open
  const mimeType = pickAudioMime();
  let recorder;
  try { recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined); }
  catch (error) { stream.getTracks().forEach(t => t.stop()); return toast("This browser could not start recording."); }
  const state = { recorder, stream, chunks: [], startedAt: Date.now(), chatId: chat.id, cancelled: false, timer: null, done: false };
  rec = state;
  recorder.ondataavailable = e => { if (e.data && e.data.size) state.chunks.push(e.data); };
  recorder.onerror = () => { toast("Recording failed. Please try again."); state.cancelled = true; try { recorder.stop(); } catch { finishRecording(state); } };
  recorder.onstop = () => finishRecording(state);
  try { recorder.start(250); } catch (error) { state.cancelled = true; finishRecording(state); return toast("This browser could not start recording."); }
  setRecordingUi(true);
  state.timer = setInterval(() => {
    const s = (Date.now() - state.startedAt) / 1000;
    const t = $("rec-timer"); if (t) t.textContent = fmtTime(s);
    if (s >= VOICE_LIMIT) { toast("2 minute limit reached — sending."); stopRecording(); }
  }, 250);
}
function stopRecording() { if (rec && rec.recorder.state === "recording") rec.recorder.stop(); }
function cancelRecording() {
  if (!rec) return;
  rec.cancelled = true;
  if (rec.recorder.state === "recording") { try { rec.recorder.stop(); return; } catch {} }
  finishRecording(rec);
}
async function finishRecording(state) {
  if (state.done) return; state.done = true;
  clearInterval(state.timer); state.stream.getTracks().forEach(t => t.stop());
  if (rec === state) rec = null;
  setRecordingUi(false);
  if (state.cancelled) return;
  const duration = (Date.now() - state.startedAt) / 1000;
  if (!state.chunks.length || duration < 1) return toast("Voice note too short — hold on a little longer.");
  const rawType = state.recorder.mimeType || state.chunks[0].type || "audio/webm";
  const baseType = rawType.split(";")[0] || "audio/webm";
  const blob = new Blob(state.chunks, { type: baseType });
  const ext = baseType.includes("mp4") ? "m4a" : baseType.includes("aac") ? "aac" : baseType.includes("ogg") ? "ogg" : "webm";
  if (blob.size > 15 * 1024 * 1024) return toast("That voice note is too large to send.");
  try {
    toast("Sending voice note…");
    const path = `${state.chatId}/${currentUser.uid}/${Date.now()}-voice.${ext}`;
    const url = await uploadMedia(path, blob, baseType);
    const messageRef = await addDoc(collection(db, "conversations", state.chatId, "messages"), {
      text: "", voiceUrl: url, voiceType: baseType, voiceDuration: Math.round(duration), senderId: currentUser.uid, createdAt: serverTimestamp()
    });
    await setDoc(doc(db, "conversations", state.chatId), { lastMessage: "🎤 Voice note (" + fmtTime(duration) + ")", updatedAt: serverTimestamp() }, { merge: true });
    requestServerNotification("message", { conversationId: state.chatId, messageId: messageRef.id });
    toast("Voice note sent.");
  } catch (error) {
    console.error("Voice note upload failed:", error);
    toast("Voice note failed: " + uploadErrorMessage(error));
  }
}

document.querySelectorAll(".nav-item").forEach(button => button.addEventListener("click", () => {
  document.querySelectorAll(".nav-item").forEach(b => b.classList.toggle("active", b === button));
  showFeatureTab(button.dataset.tab);
  document.body.classList.toggle("chat-open", button.dataset.tab === "chats" && $("chats-view").classList.contains("chat-open"));
}));
