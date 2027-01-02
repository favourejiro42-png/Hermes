import { auth, db, storage } from "/firebase.js";
import {
  createUserWithEmailAndPassword, signInWithEmailAndPassword, signInWithPhoneNumber, RecaptchaVerifier,
  onAuthStateChanged, updateProfile, signOut, PhoneAuthProvider, linkWithCredential,
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  doc, setDoc, getDoc, collection, query, where, onSnapshot,
  addDoc, serverTimestamp, orderBy, getDocs, collectionGroup, updateDoc, arrayUnion, arrayRemove, limit, deleteField, deleteDoc
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { ref as storageRef, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";
import { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_BUCKET } from "/supabase-config.js";
import * as E2E from "/e2ee.js";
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
  if (window.FreeApp) return; // the Android app gets its own alerts; web notifications are for browsers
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
      autoBackup(password);
      await updateProfile(credential.user, { displayName: name });
      await setDoc(doc(db, "users", credential.user.uid), {
        uid: credential.user.uid, displayName: name, email, phoneNumber:"",
        photoURL: "", createdAt: serverTimestamp(), lastSeen: serverTimestamp()
      });
    } else {
      await signInWithEmailAndPassword(auth, email, password);
      autoBackup(password);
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
  $("boot-splash")?.remove();
  $("auth-screen").classList.toggle("hidden", !!user);
  $("app-screen").classList.toggle("hidden", !user);
  if (!user) { unreadSubs.forEach(v => { try { v.unsub(); } catch {} }); unreadSubs.clear(); unreadMsgs.clear(); readAt.clear(); readsLoaded = null; if (gcall) leaveGroupCall(true); gcWatchers.forEach(u => { try { u(); } catch {} }); gcWatchers.clear(); gcCalls.clear(); unlockApp(); currentProfile = {}; document.body.dataset.theme = "silver"; document.body.classList.remove("is-gold"); if (stopPlanWatch) { stopPlanWatch(); stopPlanWatch = null; } cancelRecording(); document.body.classList.remove("chat-open"); activeChat = null; if (stopChats) stopChats(); if (stopMessages) stopMessages(); if (incomingCallUnsubscribe) incomingCallUnsubscribe(); incomingCallUnsubscribe = null; if (activeCallRef) finishCall(false); return; }
  setupOneSignal(user).catch(error => console.warn("OneSignal will initialize when notifications are enabled:", error));
  const name = user.displayName || user.email?.split("@")[0] || user.phoneNumber || "Hermes member";
  $("side-name").textContent = name;
  $("side-avatar").textContent = initials(name);
  $("mobile-profile").textContent = initials(name);
  const userRef = doc(db, "users", user.uid);
  const userSnap = await getDoc(userRef).catch(() => null);
  if (userSnap && !userSnap.exists() && !userSnap.metadata.fromCache) await setDoc(userRef, { uid:user.uid, displayName:name, email:user.email, photoURL:user.photoURL||"", createdAt:serverTimestamp(), lastSeen:serverTimestamp() });
  currentProfile = userSnap?.data() || {};
  setCachedPhoto(user.uid, currentProfile.photoURL); paintSelfAvatars(); applyTheme();
  if (userSnap?.exists() && readLock() && !goldActive(currentProfile)) unlockApp(); // the lock is a Gold feature
  ensureAdminChat(); watchOwnPlan(user.uid);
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
  openPage($("profile-dialog"));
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
    closePage($("profile-dialog")); toast("Profile updated.");
  } catch(e) { toast("Profile update failed: " + e.message); }
});
$("profile-close-btn").addEventListener("click", () => closePage($("profile-dialog")));
$("signout-mobile-btn").addEventListener("click", async () => { closePage($("profile-dialog")); await signOut(auth); });

function loadConversations() {
  if (stopChats) stopChats();
  const q = query(collection(db, "conversations"), where("members", "array-contains", currentUser.uid));
  stopChats = onSnapshot(q, (snapshot) => {
    conversations = snapshot.docs.map(d => ({ id:d.id, ...d.data() }));
    renderConversations();
    syncIncomingCallWatchers();
    if (activeChat) { const fresh = conversations.find(c => c.id === activeChat.id); if (!fresh) { toast("This chat is no longer available."); closeChat(); } else { activeChat = fresh; updateChatExtras(fresh); } }
    syncUnreadWatchers();
    if ($("group-dialog")?.open) renderGroupInfo();
  }, (error) => toast("Could not load chats: " + error.message));
}
function renderConversations() {
  const term = $("chat-search").value.toLowerCase();
  const list = $("conversation-list");
  const filtered = conversations.filter(c => (chatTitle(c) + " " + previewOf(c)).toLowerCase().includes(term));
  queueMicrotask(renderUnreadBadges);
  if (!filtered.length) {
    list.innerHTML = `<div class="empty-state compact"><div class="empty-icon">✉</div><strong>${term ? "No matching conversations" : "Your chats will live here"}</strong><p>${term ? "Try another name or message." : "Start a conversation with someone on Hermes."}</p></div>`;
    return;
  }
  list.innerHTML = "";
  const pinned = c => (c.adminChat && !isAdminUser() ? 1 : 0);
  filtered.sort((a,b)=> pinned(b) - pinned(a) || (b.updatedAt?.seconds||0)-(a.updatedAt?.seconds||0)).forEach(c => {
    const other = c.members.find(id => id !== currentUser.uid);
    const name = chatTitle(c);
    const row = document.createElement("div");
    row.className = "chat-row" + (activeChat?.id === c.id ? " selected" : ""); row.dataset.id = c.id;
    row.innerHTML = `<div class="avatar">${initials(name)}</div><div class="row-copy"><strong></strong><small></small></div>`;
    const nameNode = row.querySelector("strong"); nameNode.textContent = name;
    if (c.adminChat && !isAdminUser()) { const tag = el("span", "official-tag", "OFFICIAL"); nameNode.append(tag); }
    else if (c.communityId) nameNode.append(el("span", "official-tag community-tag", "COMMUNITY"));
    else if (!c.isGroup) getUserDoc(other).then(d => { if (goldActive(d)) nameNode.append(goldMark()); });
    if (c.isGroup) paintGroupAvatar(row.querySelector(".avatar"), c); else paintAvatar(row.querySelector(".avatar"), name, other);
    const small = row.querySelector("small"); small.textContent = previewOf(c);
    if (previews.get(c.id)?.mine) small.prepend(el("span", "tick", "✓ "));
    row.append(el("time", "row-time", listTime(c)));
    row.addEventListener("click", () => openChat(c));
    list.appendChild(row);
  });
}
$("chat-search").addEventListener("input", renderConversations);

const namesKey = () => "hermes-names:" + currentUser.uid;
function savedNames() { try { return JSON.parse(localStorage.getItem(namesKey()) || "{}"); } catch { return {}; } }
function nameOf(uid, fallback) { return savedNames()[uid] || fallback; }
function renameContact(chat, uid) {
  const overlay = el("div", "confirm-overlay"), card = el("div", "confirm-card pass-card"), input = el("input", "rename-input");
  input.value = savedNames()[uid] || ""; input.placeholder = chat.memberNames?.[uid] || "Name"; input.maxLength = 40;
  const save = el("button", "mini-btn strong", "Save name"), cancel = el("button", "link-btn", "Cancel");
  save.onclick = () => {
    const all = savedNames(), v = input.value.trim(); if (v) all[uid] = v; else delete all[uid];
    try { localStorage.setItem(namesKey(), JSON.stringify(all)); } catch { return toast("Could not save the name."); }
    overlay.remove(); renderConversations(); const n = chatTitle(chat); $("contact-name").textContent = n; toast(v ? "Name saved. Only you see it." : "Using their own name.");
  };
  cancel.onclick = () => overlay.remove();
  card.append(el("h3", "", "Rename contact"), el("p", "", "Only you see this. Leave it empty to use their own name."), input, save, cancel); overlay.append(card); topHost().append(overlay); input.focus();
}
const previews = new Map();
function previewOf(c) {
  const raw = c.lastMessage || "";
  if (!raw) return "Start the conversation";
  const locked = raw === "Message" || raw === "🔒 Message";
  const shown = /^📎 .*\.(jpe?g|png|webp|heic|gif)$/i.test(raw) ? "📷 Photo" : raw;
  if (/^(Voice|Video|Group) (voice |video )?call/i.test(raw)) return shown;
  const stamp = String(c.updatedAt?.toMillis?.() || 0);
  let hit = previews.get(c.id);
  if (!hit || hit.stamp !== stamp) {
    hit = { stamp, text: hit?.text || "Message", mine: false }; previews.set(c.id, hit);
    getDocs(query(collection(db, "conversations", c.id, "messages"), orderBy("createdAt", "desc"), limit(1))).then(async s => {
      if (!s.docs.length) return;
      const m = await E2E.open({ ...s.docs[0].data(), id: s.docs[0].id });
      hit.mine = m.senderId === currentUser.uid; if (m.text) hit.text = m.text;
      renderConversations();
    }).catch(() => previews.delete(c.id));
  }
  return locked ? hit.text : shown;
}
function listTime(c) {
  const d = c.updatedAt?.toDate?.(); if (!d) return "";
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
  return days === 0 ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : days === 1 ? "Yesterday" : d.toLocaleDateString();
}
function chatTitle(chat) {
  const other = chat.members.find(id => id !== currentUser.uid);
  return chat.isGroup ? (chat.name || "Group chat") : nameOf(other, chat.memberNames?.[other] || "Hermes contact");
}
function closeChat() {
  cancelRecording(); selectedIds.clear(); window.hermesEdit = null;
  stopAllVoice();
  if (stopMessages) { stopMessages(); stopMessages = null; }
  const closedId = activeChat?.id; activeChat = null; if (closedId) subscribeUnread(closedId);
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
      <div class="profile-copy"><strong id="chat-contact"></strong><small id="chat-sub">${chat.isGroup ? `${chat.communityId ? "Community" : "Group"} · ${chat.members.length} members` : (chat.adminChat && !isAdminUser() ? "Official support" : "Hermes member")}</small></div>
      <div class="call-actions">
        <button id="voice-call-btn" class="hdr-btn" type="button" title="Voice call" aria-label="Voice call">${svg("phone")}</button>
        <button id="video-call-btn" class="hdr-btn" type="button" title="Video call" aria-label="Video call">${svg("video")}</button>
        <button id="chat-menu-btn" class="hdr-btn" type="button" title="More" aria-label="More options">${svg("dots")}</button>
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
        <textarea id="message-input" rows="1" placeholder="Write a message…" autocomplete="off" maxlength="4000" enterkeyhint="enter"></textarea>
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
  if (!chat.isGroup) {
    ["chat-avatar", "chat-contact"].forEach(id => { $(id).classList.add("clickable"); $(id).onclick = () => openContactProfile(chat); });
    getUserDoc(otherId).then(d => { if (goldActive(d) && activeChat?.id === chat.id) $("chat-contact")?.append(goldMark()); });
  } else {
    paintGroupAvatar($("chat-avatar"), chat);
    ["chat-avatar", "chat-contact"].forEach(id => { $(id).classList.add("clickable"); $(id).onclick = () => openGroupInfo(nextChat(chat.id) || chat); });
  }
  $("sel-close").onclick = clearSelection;
  $("sel-delete").onclick = deleteSelected;
  $("sel-edit").onclick = () => { const n = selectedNodes()[0]; if (!n) return; startEdit(n.dataset.id, n._m.text); clearSelection(); };
  $("sel-copy").onclick = async () => { const text = selectedNodes().map(n => n._m.text).join("\n"); try { await navigator.clipboard.writeText(text); toast("Copied."); } catch { toast("Could not copy."); } clearSelection(); };
  $("sel-reply").onclick = () => { const n = selectedNodes()[0]; const m = n?._m; if (!m) return; window.hermesReply = { id: n.dataset.id, text: (m.text || m.fileName || (m.voiceUrl ? "Voice note" : "Attachment")).slice(0, 90) }; window.hermesEdit = null; clearSelection(); refreshBanner(); $("message-input").focus(); };
  $("back-chats").addEventListener("click", closeChat);
  $("voice-call-btn").addEventListener("click", () => (chat.isGroup ? startGroupCall(nextChat(chat.id) || chat, "audio") : startCall(chat, "audio")));
  $("chat-menu-btn").addEventListener("click", e => { e.stopPropagation(); toggleChatMenu(e.currentTarget, nextChat(chat.id) || chat); });
  applyWallpaper(chat.id); markRead(chat.id); updateChatExtras(chat);
  $("video-call-btn").addEventListener("click", () => (chat.isGroup ? startGroupCall(nextChat(chat.id) || chat, "video") : startCall(chat, "video")));
  $("message-form").addEventListener("submit", sendMessage);
  $("message-input").addEventListener("input", syncComposerButtons);
  setupGrowingInput($("message-input"));
  $("message-input").addEventListener("paste", e => catchPaste(e, e.clipboardData?.getData("text")));
  $("message-input").addEventListener("beforeinput", e => catchPaste(e, e.data || e.dataTransfer?.getData("text")));
  $("message-input").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !matchMedia("(pointer: coarse)").matches) { e.preventDefault(); sendMessage(e); } });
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
  stopMessages = onSnapshot(q, E2E.decrypted(snap => {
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
        if (existing || hiddenIds.has(id) || isExpired(m)) return;
        const node = buildMessage(id, m);
        insertByTime(area, node, msgTime(m));
        if (m.senderId === currentUser.uid) ownNew = true;
      } else if (existing) { updateMessageNode(existing, m); }
    });
    refreshDateSeparators(area);
    if (firstSnapshot || nearBottom || ownNew) area.scrollTop = area.scrollHeight;
    firstSnapshot = false;
  }), error => toast("Messages unavailable: " + error.message));
}
// ---- Big pastes become a file, shown above the message box until you send it ----
let pasted = null;
function clearPasted() { pasted = null; $("paste-chip")?.remove(); syncComposerButtons(); }
function catchPaste(e, text) {
  if (!text || text.length < 1000 || !activeChat || window.hermesEdit) return;
  e.preventDefault(); clearPasted();
  pasted = { chatId: activeChat.id, file: new File([text], "Pasted text.txt", { type: "text/plain" }) };
  const chip = el("div", "send-card"); chip.id = "paste-chip";
  const x = el("button", "mini-btn", "✕"); x.type = "button"; x.onclick = clearPasted;
  chip.append(el("span", "", `📄 Pasted text · ${text.length.toLocaleString()} characters`), x);
  $("message-form").prepend(chip); syncComposerButtons();
}
function showTextFile(url, name) {
  const overlay = el("div", "confirm-overlay"), card = el("div", "confirm-card text-view"), body = el("pre", "", "Opening…");
  const copy = el("button", "mini-btn strong", "Copy all"), close = el("button", "link-btn", "Close");
  copy.onclick = () => navigator.clipboard.writeText(body.textContent).then(() => toast("Copied."), () => toast("Press and hold the text to copy."));
  close.onclick = () => overlay.remove();
  card.append(el("h3", "", name), body, copy, close); overlay.append(card); topHost().append(overlay);
  fetch(url).then(r => { if (!r.ok) throw 0; return r.text(); }).then(t => (body.textContent = t)).catch(() => (body.textContent = "Couldn’t open this file."));
}
function syncComposerButtons() {
  if (pasted && pasted.chatId !== activeChat?.id) { pasted = null; $("paste-chip")?.remove(); }
  const input = $("message-input"); if (!input) return;
  const hasText = input.value.trim().length > 0 || !!pasted;
  $("send-btn")?.classList.toggle("hidden", !hasText);
  $("voice-message-btn")?.classList.toggle("hidden", hasText && !rec);
}
function messageTime(m) {
  return (m.createdAt?.toDate ? m.createdAt.toDate().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");
}
function buildFileBlock(m) {
  if (m.fileKey) return lockedMedia(m, "fileUrl", "fileKey", m.fileType, buildFileBlock);
  if (m.fileType === "text/plain") {
    const card = el("button", "text-file", "📄 " + (m.fileName || "Text file") + " · Tap to read"); card.type = "button";
    card.onclick = e => { e.stopPropagation(); if (!selectedIds.size) showTextFile(m.fileUrl, m.fileName || "Text file"); };
    return card;
  }
  const frag = document.createDocumentFragment();
  const type = m.fileType || "";
  if (type.startsWith("image/")) {
    const link = el("a", "media-link"); link.href = m.fileUrl; link.target = "_blank"; link.rel = "noopener";
    const img = el("img", "message-media"); img.src = m.fileUrl; img.alt = m.fileName || "Shared image"; img.loading = "lazy"; link.append(img); frag.append(link);
    img.onerror = () => { img.alt = "Photo didn’t load. Tap to retry."; link.dataset.failed = "1"; };
    link.addEventListener("click", e => {
      e.preventDefault(); if (selectedIds.size) return;
      if (link.dataset.failed) { delete link.dataset.failed; img.src = m.fileUrl; return; }
      const viewer = $("photo-viewer"); viewer.querySelector("img").src = m.fileUrl; viewer.classList.remove("hidden");
    });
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
  if (m.group) return { title: `Group ${m.callMode === "video" ? "video" : "voice"} call`, sub: m.callDuration ? fmtDuration(m.callDuration) : "Ended", bad: false };
  const kind = m.callMode === "video" ? "Video call" : "Voice call";
  if (m.callStatus === "completed") return { title: kind, sub: m.callDuration ? fmtDuration(m.callDuration) : "Connected", bad: false };
  if (m.callStatus === "no-answer") return mine ? { title: kind, sub: "No answer", bad: false } : { title: "Missed " + kind.toLowerCase(), sub: "Tap to call back", bad: true };
  if (m.callStatus === "declined") return { title: kind, sub: mine ? "Declined" : "You declined", bad: false };
  return { title: kind, sub: "Couldn't connect", bad: !mine };
}
function buildMessage(id, m) {
  const mine = m.senderId === currentUser.uid;
  const wrap = el("div", "message " + (mine ? "mine" : "theirs")); wrap.dataset.id = id; wrap._m = m;
  if (m.type === "system") { wrap.classList.add("system"); wrap.append(el("div", "system-pill", m.text || "")); return wrap; }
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
    if (activeChat?.isGroup && !mine) { const label = el("small", "sender-name", nameOf(m.senderId, (activeChat.memberNames || {})[m.senderId] || "Member")); label.style.color = senderColor(m.senderId); wrap.append(label); }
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
    overlay.append(card); topHost().append(overlay); // inside an open dialog it would otherwise be hidden behind it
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
  others.forEach(n => { hiddenIds.add(n.dataset.id); n.remove(); }); refreshDateSeparators($("messages"));
  if (others.length) saveHidden();
  await Promise.all(mine.map(n => updateDoc(doc(db, "conversations", chatId, "messages", n.dataset.id), {
    deleted: true, text: "", enc: deleteField(), voiceUrl: deleteField(), fileUrl: deleteField(), fileName: deleteField(), fileType: deleteField(),
    replyText: deleteField(), replyTo: deleteField(), reactions: deleteField(), deletedAt: serverTimestamp()
  }).catch(e => toast("Could not delete a message: " + e.message))));
}
async function sendMessage(event) {
  event.preventDefault();
  if (rec) { stopRecording(); return; }
  const input = $("message-input"), text = input.value.trim();
  if (pasted && pasted.chatId === activeChat?.id && !window.hermesEdit) { const { file } = pasted, to = activeChat; clearPasted(); sendFile(to, file); }
  if (!text || !activeChat) return;
  if (window.hermesEdit) {
    const editId = window.hermesEdit.id;
    try {
      await updateDoc(doc(db, "conversations", activeChat.id, "messages", editId), { enc: await E2E.seal(activeChat, { text }), text: "", edited: true, editedAt: serverTimestamp() });
      window.hermesEdit = null; input.value = ""; syncComposerButtons(); refreshBanner();
    } catch (error) { toast("Could not edit the message: " + error.message); }
    return;
  }
  const chat = activeChat;
  input.value = ""; syncComposerButtons();
  const reply = window.hermesReply;
  try {
    const messageRef = await addDoc(collection(db, "conversations", chat.id, "messages"), {
      text: "", enc: await E2E.seal(chat, { text, ...(reply ? { replyText: reply.text } : {}) }), senderId: currentUser.uid, createdAt: serverTimestamp(), ...expiryFields(chat), ...(reply ? { replyTo: reply.id } : {})
    });
    window.hermesReply = null; refreshBanner();
    await setDoc(doc(db, "conversations", chat.id), { lastMessage: "Message", updatedAt: serverTimestamp() }, { merge: true });
    requestServerNotification("message", { conversationId: chat.id, messageId: messageRef.id });
  } catch (error) { toast("Message not sent: " + error.message); if (activeChat?.id === chat.id && input) { input.value = text; syncComposerButtons(); } }
}

// ---- Voice-note player ----------------------------------------------------
let currentVoice = null;
function stopAllVoice() { if (currentVoice) { try { currentVoice.pause(); } catch {} currentVoice = null; } }
function lockedMedia(m, urlField, keyField, type, build) {
  const box = el("div", "set-note", "Decrypting…");
  const load = () => E2E.openFile(m[urlField], m[keyField], type).then(url => { m[urlField] = url; delete m[keyField]; box.replaceWith(build(m)); })
    .catch(() => { box.textContent = "Couldn’t load. Tap to retry."; box.onclick = load; });
  load(); return box;
}
function buildVoicePlayer(m) {
  if (m.voiceKey) return lockedMedia(m, "voiceUrl", "voiceKey", m.voiceType, buildVoicePlayer);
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
  const track = el("div", "voice-track"), bars = Array.from({ length: 30 }, (_, i) => { const s = el("i"); s.style.height = 22 + Math.abs(Math.sin(i * 1.7 + known) * Math.cos(i * 0.6)) * 78 + "%"; return s; });
  track.append(...bars, seek);
  const speed = el("button", "voice-speed", "1×"); speed.type = "button"; let rate = 1;
  speed.onclick = () => { rate = rate === 2 ? 1 : rate + 0.5; audio.defaultPlaybackRate = audio.playbackRate = rate; speed.textContent = rate + "×"; };
  const fill = () => bars.forEach((b, i) => b.classList.toggle("on", i < (Number(seek.value) / 1000) * bars.length));
  ["timeupdate", "pause", "ended"].forEach(t => audio.addEventListener(t, fill)); seek.addEventListener("input", fill);
  wrap.append(btn, track, time, speed); paint();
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
function setCallStatus(text) { $("call-status").textContent = text; updateCallPill(); }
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
// ---- Your own tones, kept on this phone ----
function toneStore(mode, run) {
  return new Promise((res, rej) => {
    const open = indexedDB.open("hermes-tones", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("t");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => { const q = run(open.result.transaction("t", mode).objectStore("t")); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); };
  });
}
let toneSource = null, toneTurn = 0;
async function playOwnTone(kind, turn) {
  try {
    const saved = await toneStore("readonly", s => s.get(kind)); if (!saved || !audioCtx) return;
    const buffer = await audioCtx.decodeAudioData(await saved.file.arrayBuffer());
    await audioCtx.resume();
    if (turn !== toneTurn || audioCtx.state !== "running") return; // call moved on, or sound is blocked: keep the beeps
    clearInterval(ringTone);
    ringTone = kind === "incoming" ? setInterval(() => navigator.vibrate?.([350, 150, 350]), 2600) : setInterval(() => {}, 60000);
    toneSource = audioCtx.createBufferSource(); toneSource.buffer = buffer; toneSource.loop = true; toneSource.connect(audioCtx.destination); toneSource.start();
  } catch (e) { console.warn("Own tone", e); }
}
function addToneSettings() {
  const toggle = $("set-ringtone"); if (!toggle || $("tone-rows")) return;
  const box = el("div"); box.id = "tone-rows";
  [["incoming", "My ringtone", "Plays when someone calls you"], ["outgoing", "My calling tone", "You hear it while their phone rings"]].forEach(([kind, title, note]) => {
    const row = el("div", "set-row"), copy = el("div"), small = el("small", "", note), pair = el("div", "btn-pair");
    const pick = el("button", "mini-btn strong", "Choose"), reset = el("button", "mini-btn", "Default"), input = el("input", "hidden");
    pick.type = reset.type = "button"; input.type = "file"; input.accept = "audio/*";
    const show = saved => { small.textContent = saved ? saved.name : note; reset.classList.toggle("hidden", !saved); };
    pick.onclick = () => input.click();
    reset.onclick = async () => { await toneStore("readwrite", s => s.delete(kind)); show(); };
    input.onchange = async () => {
      const file = input.files[0]; input.value = ""; if (!file) return;
      if (file.size > 10 * 1024 * 1024) return toast("Choose a sound under 10 MB.");
      try {
        prepareAudioContext(); await audioCtx.decodeAudioData(await file.arrayBuffer()); // make sure it can play
        const saved = { name: file.name, file }; await toneStore("readwrite", s => s.put(saved, kind)); show(saved); toast("Tone saved.");
      } catch { toast("That sound can’t be played here. Try an MP3."); }
    };
    copy.append(el("strong", "", title), small); pair.append(pick, reset); row.append(copy, pair, input); box.append(row);
    show(); toneStore("readonly", s => s.get(kind)).then(show).catch(() => {});
  });
  (toggle.closest(".set-row") || toggle.parentElement).after(box);
}
function startRing(kind) {
  stopRing();
  const turn = toneTurn;
  if (localStorage.getItem("hermes-ringtone") !== "0") playOwnTone(kind, turn);
  const american = /^America\//.test(Intl.DateTimeFormat().resolvedOptions().timeZone || "");
  const tick = () => {
    if (localStorage.getItem("hermes-ringtone") === "0") { if (kind === "incoming") navigator.vibrate?.([350, 150, 350]); return; }
    if (kind === "incoming") { beep([440, 480], 900, 0.14); navigator.vibrate?.([350, 150, 350]); }
    else if (american) beep([440, 480], 2000, 0.09);
    else { beep([400, 450], 400, 0.09); setTimeout(() => { if (ringTone) beep([400, 450], 400, 0.09); }, 600); }
  };
  tick(); ringTone = setInterval(tick, kind === "incoming" ? 2600 : american ? 6000 : 3000);
}
function stopRing() { toneTurn++; try { toneSource?.stop(); } catch {} toneSource = null; if (ringTone) { clearInterval(ringTone); ringTone = null; } navigator.vibrate?.(0); }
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
  hideUnavailable(); callPeerName = name; expandCall();
  if (state !== "incoming") { try { history.pushState({ hermesCall: true }, ""); } catch {} }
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
    const stream = await navigator.mediaDevices.getUserMedia({ audio, video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } } });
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
  if (activeCallRef || callStarting || incomingCallSnapshot || gcall) return toast("A call is already in progress.");
  if (chat.isGroup || chat.members.length !== 2) return toast("Voice and video calls are currently one-to-one only.");
  if (rec) return toast("Finish your voice note before calling.");
  const other = chat.members.find(id => id !== currentUser.uid);
  const name = chatTitle(chat);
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
    setCallStatus("Calling…");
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
      if (data.ringingAt && !data.answer && data.status === "ringing" && !pc._rang) { pc._rang = true; setCallStatus("Ringing…"); startRing("outgoing"); }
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
    showCall(nameOf(data.callerId, data.callerName || "Hermes contact"), callMode, "Connecting…", "active", data.callerId); callChatId = data.conversationId || null;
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
  const hide = () => { expandCall(); $("call-overlay").classList.add("hidden"); $("call-overlay").classList.remove("has-remote-video", "local-on", "connected", "ringing"); };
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
  // Stop the other phone ringing.
  if (ref && role === "caller" && !wasConnected) requestServerNotification("call-end", { conversationId: chatId, callId: ref.id });
  // Unanswered, declined or unreachable (not when you hang up yourself): offer the next step.
  if (ref && role === "caller" && !wasConnected && ["no-answer", "declined", "failed"].includes(outcome)) showUnavailable(chatId, mode, peerName);
}
function hideUnavailable() { $("unavailable-screen")?.remove(); }
function showUnavailable(chatId, mode, name) {
  hideUnavailable();
  const chat = conversations.find(c => c.id === chatId); if (!chat) return;
  const screen = el("section"); screen.id = "unavailable-screen"; screen.setAttribute("role", "dialog");
  const top = el("div"); top.append(el("h2", "", name), el("p", "", "Unavailable"));
  const avatar = el("div", "call-avatar"); paintAvatar(avatar, name, chat.members.find(id => id !== currentUser.uid));
  const actions = el("div", "un-actions");
  const add = (label, icon, cls, run) => {
    const button = el("button", cls); button.type = "button";
    const circle = el("span"); circle.innerHTML = icon;
    button.append(circle, el("small", "", label));
    button.addEventListener("click", () => { hideUnavailable(); run(); });
    actions.append(button);
  };
  add("Cancel", "✕", "un-cancel", () => {});
  add("Record voice message", svg("mic"), "", () => { openChat(chat); startRecording(); });
  add("Call again", svg("phone"), "un-call", () => startCall(chat, mode));
  screen.append(top, avatar, actions); document.body.append(screen);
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
let flipping = false;
$("flip-call").addEventListener("click", async () => {
  const old = localStream?.getVideoTracks()[0], sender = peer?.getSenders().find(s => s.track?.kind === "video");
  if (!old || !sender || flipping) return;
  flipping = true;
  const stream = localStream, next = cameraFacing === "user" ? "environment" : "user", wasOn = old.enabled;
  const open = async facing => (await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } } })).getVideoTracks()[0];
  stream.removeTrack(old); old.stop();
  let track, facing = next;
  try {
    try { track = await open({ exact: next }); } catch { track = await open({ ideal: next }); }
  } catch {
    facing = cameraFacing;
    try { track = await open({ ideal: facing }); } catch {}
    toast("Could not switch camera.");
  }
  flipping = false;
  if (!track) return;
  if (localStream !== stream) { track.stop(); return; } // the call ended meanwhile
  track.enabled = wasOn; stream.addTrack(track); cameraFacing = facing;
  try { await sender.replaceTrack(track); } catch { toast("Could not switch camera."); }
  $("local-video").srcObject = stream; refreshLocalVideoUi();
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
    if (incomingCallSnapshot?.ref.id === change.doc.id && !activeCallRef) { toast("Missed call from " + (incomingCallSnapshot.data.callerName || "Hermes contact")); dismissIncoming(); }
    return;
  }
  if (change.type !== "added") return;
  const data = change.doc.data();
  const created = data.createdAt?.toMillis?.();
  if (created && Date.now() - created > 60000) return; // abandoned "ringing" document from an old session
  if (activeCallRef || callStarting || incomingCallSnapshot || gcall) { updateDoc(change.doc.ref, { status: "declined", busy: true }).catch(() => {}); return; }
  incomingCallSnapshot = { ref: change.doc.ref, data };
  callMode = data.mode || "audio";
  showCall(nameOf(data.callerId, data.callerName || "Hermes contact"), callMode, callMode === "video" ? "Incoming video call" : "Incoming voice call", "incoming", data.callerId);
  prepareAudioContext(); startRing("incoming");
  updateDoc(change.doc.ref, { ringingAt: serverTimestamp() }).catch(() => {}); // tells the caller this phone is ringing
  clearTimeout(incomingDismissTimer);
  incomingDismissTimer = setTimeout(() => { if (incomingCallSnapshot && !activeCallRef) dismissIncoming(); }, 50000);
}
function syncIncomingCallWatchers() {
  if (!currentUser) return;
  cleanupStaleOutgoing(); syncGroupCallWatchers(); syncStatusViewers(); E2E.ready().catch(e => console.warn("Keys", e));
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
{ const fab = el("button", "chat-fab", "＋"); fab.type = "button"; fab.setAttribute("aria-label", "New chat"); fab.onclick = showNewChat; document.querySelector(".conversation-panel").append(fab); }
$("welcome-new-chat").addEventListener("click", showNewChat);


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
  build("updates", `<div class="tab-head"><h2>Updates</h2><small>Photos, videos and posters for 24 hours</small></div><div id="status-feed" class="list-feed"></div><button id="status-fab" class="fab" type="button" aria-label="New update">${svg("cam2")}</button>`);
  build("communities", `<div class="tab-head"><h2>Communities</h2><small>Your circles, and ones you can join</small></div><div id="community-feed" class="list-feed"></div><button id="community-fab" class="fab" type="button" aria-label="New community">${svg("plus")}</button>`);
  build("calls", `<div class="tab-head"><h2>Calls</h2><small>Your recent voice and video calls</small></div><div id="call-history-feed" class="list-feed"></div>`);
  $("status-fab").onclick = openStatusAdd;
  $("community-fab").onclick = openNewCommunity;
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
  const files = Array.from(e.target.files || []), chat = activeChat; e.target.value = "";
  if (!chat) return;
  for (const file of files) await sendFile(chat, file);
}
function pendingTray() {
  let tray = $("send-tray");
  if (!tray) { tray = el("div"); tray.id = "send-tray"; document.body.append(tray); }
  return tray;
}
async function sendFile(chat, file) {
  const isPhoto = /^image\//.test(file.type) && !/gif|svg/.test(file.type);
  const card = el("div", "send-card"), label = el("span", "", "Sending…");
  if (file.type.startsWith("image/")) { const img = el("img"); img.src = URL.createObjectURL(file); img.onload = () => URL.revokeObjectURL(img.src); card.append(img); }
  card.append(label); pendingTray().append(card);
  try {
    let blob = file, name = file.name || "photo.jpg", type = file.type || "application/octet-stream";
    if (isPhoto) { try { blob = await resizeImage(file, 1600); type = "image/jpeg"; name = name.replace(/\.[^.]*$/, "") + ".jpg"; } catch {} }
    if (blob.size > 15 * 1024 * 1024) { card.remove(); return toast(`${name} is over the 15 MB limit.`); }
    const path = `${chat.id}/${currentUser.uid}/${Date.now()}-${name.replace(/[^a-z0-9._-]/gi, "_")}`;
    const locked = await E2E.sealFile(blob);
    const url = await uploadMedia(path.replace(/[^/]*$/, crypto.randomUUID()), locked.blob, "application/octet-stream");
    const ref = await addDoc(collection(db, "conversations", chat.id, "messages"), { text: "", enc: await E2E.seal(chat, { fileUrl: url, fileName: name, fileType: type, fileKey: locked.key }), senderId: currentUser.uid, createdAt: serverTimestamp(), ...expiryFields(chat) });
    card.remove();
    requestServerNotification("message", { conversationId: chat.id, messageId: ref.id });
    await setDoc(doc(db, "conversations", chat.id), { lastMessage: type.startsWith("image/") ? "📷 Photo" : "📎 Attachment", updatedAt: serverTimestamp() }, { merge: true });
  } catch (err) {
    console.error("Hermes attachment upload failed:", err);
    label.textContent = "Not sent. " + uploadErrorMessage(err);
    const retry = el("button", "mini-btn strong", "Retry"), drop = el("button", "mini-btn", "Discard");
    retry.onclick = () => { card.remove(); sendFile(chat, file); }; drop.onclick = () => card.remove();
    card.append(retry, drop);
  }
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
  if (activeCallRef || incomingCallSnapshot || gcall) return toast("Finish your call before recording a voice note.");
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
    const cap = goldActive(currentProfile) ? 600 : 120; if (s >= cap) { toast(`${cap / 60} minute limit reached — sending.`); stopRecording(); }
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
    const locked = await E2E.sealFile(blob); const url = await uploadMedia(path + ".enc", locked.blob, "application/octet-stream");
    const messageRef = await addDoc(collection(db, "conversations", state.chatId, "messages"), {
      text: "", enc: await E2E.seal(nextChat(state.chatId), { voiceUrl: url, voiceType: baseType, voiceDuration: Math.round(duration), voiceKey: locked.key }), senderId: currentUser.uid, createdAt: serverTimestamp(), ...expiryFields(nextChat(state.chatId))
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

// =====================================================================
// HERMES GOLD + SETTINGS + ADMIN + CONTACT PROFILE + APP LOCK + CALL BAR
// =====================================================================
const ADMIN_EMAIL = "favourejiro768@gmail.com";
const GOLD_PRICE_NGN = "₦6,800", GOLD_PRICE_USD = "$5";
const PAY = { bank: "OPay", account: "8073568041", name: "Hermes Limited" };
Object.assign(ICONS, {
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M18.400 5.600l-1.800 1.800M7.400 16.600l-1.800 1.800"/>',
  bell: '<path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 1.500h-15zM10 20a2 2 0 0 0 4 0"/>',
  lock: '<rect x="5" y="10.500" width="14" height="10" rx="2.500"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500"/>',
  palette: '<path d="M12 3.500a8.500 8.500 0 1 0 0 17c1.400 0 2-1 1.500-2.100-.5-1.200.2-2.400 1.600-2.400H17a3.500 3.500 0 0 0 3.500-3.500C20.500 7 16.700 3.500 12 3.500z"/><circle cx="8" cy="11" r="1"/><circle cx="11" cy="7.500" r="1"/><circle cx="15.500" cy="8.500" r="1"/>',
  user: '<circle cx="12" cy="8" r="3.500"/><path d="M5 20c.6-4 3.200-6 7-6s6.400 2 7 6"/>',
  shield: '<path d="M12 3l7 2.500V11c0 4.500-3 8-7 10-4-2-7-5.500-7-10V5.500z"/><path d="m9 12 2.200 2.200L15.500 10"/>',
  check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  logout: '<path d="M9 4.500H6.500a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H9M15 8l4 4-4 4M19 12H9.500"/>'
});
const crestSvg = () => '<svg class="gold-mark-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17.500 4.200 8l4.300 3.800L12 5l3.500 6.800L19.800 8 21 17.500z" fill="#f0c24b"/><rect x="4" y="19" width="16" height="2.200" rx="1.100" fill="#d9a21f"/></svg>';
const goldActive = p => Number(p?.goldUntil || 0) > Date.now();
const fmtDate = ms => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const daysLeft = ms => Math.max(0, Math.ceil((ms - Date.now()) / 86400000));
function isAdminUser() {
  return !!currentUser && String(currentUser.email || "").toLowerCase() === ADMIN_EMAIL && currentUser.emailVerified === true
    && (currentUser.providerData || []).some(p => p.providerId === "google.com");
}
function goldMark() { const s = el("span", "gold-mark"); s.title = "Hermes Gold member"; s.innerHTML = crestSvg(); return s; }

// ---- other people's profiles (cached) ----
const userDocs = new Map();
function getUserDoc(uid, fresh = false) {
  if (!uid) return Promise.resolve({});
  const hit = userDocs.get(uid);
  if (hit && !fresh && Date.now() - hit.at < 5 * 60000) return hit.p;
  const p = getDoc(doc(db, "users", uid)).then(s => (s.exists() ? s.data() : {})).catch(() => ({}));
  userDocs.set(uid, { p, at: Date.now() });
  return p;
}

// ---- theme: Silver for everyone, Gold for Hermes Gold members ----
function applyTheme() {
  const pref = localStorage.getItem("hermes-theme") || "gold";
  const gold = goldActive(currentProfile) && pref !== "silver";
  document.body.dataset.theme = gold ? "gold" : "silver";
  document.body.classList.toggle("is-gold", goldActive(currentProfile));
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#050908");
  refreshGoldUi();
}
function refreshGoldUi() {
  const gold = goldActive(currentProfile), name = currentProfile.displayName || currentUser?.displayName || "Your account";
  const side = $("side-name"); if (side) { side.textContent = name; if (gold) side.append(goldMark()); }
  const plan = $("profile-plan");
  if (plan) {
    plan.innerHTML = "";
    const btn = el("button", "plan-pill" + (gold ? " is-gold" : ""), gold ? `Hermes Gold · ${daysLeft(currentProfile.goldUntil)} days left` : "Upgrade to Hermes Gold");
    btn.type = "button"; btn.addEventListener("click", openGold); plan.append(btn);
  }
  const sub = $("set-gold-sub"); if (sub) sub.textContent = gold ? `Active until ${fmtDate(currentProfile.goldUntil)}` : `${GOLD_PRICE_NGN} / month · badge, app lock and more`;
  const status = $("gold-status");
  if (status) {
    status.className = "gold-status" + (gold ? " is-active" : "");
    status.innerHTML = gold ? `<span class="gs-ico">${svg("check")}</span><div><strong>Hermes Gold is active</strong><small>Until ${fmtDate(currentProfile.goldUntil)} · ${daysLeft(currentProfile.goldUntil)} days left. Activate a new code to add 30 more days.</small></div>`
      : `<span class="gs-ico">${svg("lock")}</span><div><strong>Not active yet</strong><small>Pay, send your receipt to Hermes Admin, then activate your code below.</small></div>`;
  }
  const goldSub = $("theme-gold-sub"); if (goldSub) goldSub.textContent = gold ? "Hermes Gold" : "Hermes Gold only";
  const pref = localStorage.getItem("hermes-theme") || "gold", effective = document.body.dataset.theme;
  $("theme-silver")?.classList.toggle("on", effective === "silver"); $("theme-gold")?.classList.toggle("on", effective === "gold");
  renderLockSettings();
}

// ---- full-page navigation (back arrow and phone back button) ----
const pageStack = []; let ignorePop = false;
// Where to put pop-up sheets: inside the page that is on top (a modal dialog hides anything outside it).
function topHost() { const d = pageStack[pageStack.length - 1]; return d && d.open ? d : document.body; }
function openPage(dialog) { if (!dialog) return; if (!dialog.open) dialog.showModal(); pageStack.push(dialog); try { history.pushState({ hermesPage: true }, ""); } catch {} }
function closePage(dialog) {
  if (!dialog) return;
  const i = pageStack.indexOf(dialog);
  if (i >= 0) { pageStack.splice(i, 1); ignorePop = true; try { history.back(); } catch { ignorePop = false; } }
  if (dialog.open) dialog.close();
}
window.addEventListener("popstate", () => {
  if (ignorePop) { ignorePop = false; return; }
  if (typeof sv !== "undefined" && sv) { closeStatusViewer(); return; }
  const gOverlay = $("gcall-overlay");
  if (gcall && gOverlay && !gOverlay.classList.contains("hidden") && !gOverlay.classList.contains("minimized")) { minimizeGroupCall(); return; }
  const overlay = $("call-overlay");
  if (overlay && !overlay.classList.contains("hidden") && !overlay.classList.contains("minimized") && overlay.dataset.state !== "incoming") { minimizeCall(); return; }
  const top = pageStack.pop(); if (top?.open) top.close();
});
document.addEventListener("click", event => { const b = event.target.closest("[data-close]"); if (b) closePage($(b.dataset.close)); });

// ---- injected pages ----
document.body.insertAdjacentHTML("beforeend", `
<div id="menu-pop" class="menu-pop hidden" role="menu">
  <button type="button" data-go="profile" role="menuitem"><span class="mi">${svg("user")}</span>Profile</button>
  <button type="button" data-go="settings" role="menuitem"><span class="mi">${svg("settings")}</span>Settings</button>
  <button type="button" data-go="gold" role="menuitem" class="gold-item"><span class="mi">${crestSvg()}</span>Hermes Gold</button>
  <button type="button" data-go="signout" role="menuitem"><span class="mi">${svg("logout")}</span>Sign out</button>
</div>

<dialog id="settings-dialog" class="modal full-page">
  <div class="page-top"><button class="icon-btn" data-close="settings-dialog" type="button" aria-label="Back">‹</button><span>Settings</span><span class="page-top-spacer"></span></div>
  <div class="page-body">
    <button id="set-gold-card" class="set-gold-card" type="button"><img src="/gold-badge-small.webp" alt="" width="54" height="54"><div><strong>Hermes Gold</strong><small id="set-gold-sub"></small></div><span class="chev">${svg("right")}</span></button>
    <section class="set-section"><h3>Permissions</h3>
      <div class="set-row"><div><strong>Notifications</strong><small id="perm-notif">…</small></div><button class="mini-btn" id="perm-notif-btn" type="button">Allow</button></div>
      <div class="set-row"><div><strong>Microphone</strong><small id="perm-mic">…</small></div><button class="mini-btn" id="perm-mic-btn" type="button">Allow</button></div>
      <div class="set-row"><div><strong>Camera</strong><small id="perm-cam">…</small></div><button class="mini-btn" id="perm-cam-btn" type="button">Allow</button></div>
      <p class="set-note">If something shows Blocked, change it in your browser's site settings (tap the lock icon next to the address).</p>
    </section>
    <section class="set-section"><h3>Notifications</h3>
      <div class="set-row"><div><strong>Push alerts</strong><small>Be alerted about new messages and calls</small></div><button id="set-push-btn" class="mini-btn" type="button">Enable</button></div>
      <label class="set-row"><div><strong>Call ringtone</strong><small>Sound while a call rings</small></div><input type="checkbox" id="set-ringtone" class="switch"></label>
    </section>
    <section class="set-section"><h3>Appearance</h3>
      <label class="set-row"><div><strong>White mode</strong><small>Light background across Hermes</small></div><input type="checkbox" id="set-light" class="switch"></label>
      <div class="theme-grid">
        <button id="theme-silver" class="theme-card silver" type="button"><span class="swatch"></span><strong>Silver</strong><small>Classic Hermes</small></button>
        <button id="theme-gold" class="theme-card gold" type="button"><span class="swatch"></span><strong>Gold</strong><small id="theme-gold-sub">Hermes Gold only</small></button>
      </div>
    </section>
    <section class="set-section"><h3>Chat wallpaper</h3>
      <div class="set-row"><div><strong>Wallpaper for all chats</strong><small>6 free themes. Upload your own photo with Hermes Gold.</small></div><button id="set-wallpaper" class="mini-btn" type="button">Choose</button></div>
    </section>
    <section class="set-section"><h3>Privacy</h3>
      <label class="set-row"><div><strong>Show my phone number</strong><small>On my profile, to people I chat with</small></div><input type="checkbox" id="set-showphone" class="switch"></label>
    </section>
    <section class="set-section"><h3>Security</h3><div id="lock-settings"></div></section>
    <section class="set-section hidden" id="set-admin-section"><h3>Admin</h3><button id="open-admin" class="outline-btn full-width" type="button">Open admin panel</button></section>
    <section class="set-section"><button id="set-signout" class="profile-signout" type="button">Sign out of Hermes</button></section>
  </div>
</dialog>

<dialog id="gold-dialog" class="modal full-page gold-page">
  <div class="page-top"><button class="icon-btn" data-close="gold-dialog" type="button" aria-label="Back">‹</button><span>Hermes Gold</span><span class="page-top-spacer"></span></div>
  <div class="page-body gold-body">
    <div class="gold-hero"><img src="/gold-badge.webp" alt="Hermes Gold plan badge" class="gold-hero-badge"><p class="eyebrow">THE PRIVATE TIER</p>
      <div class="gold-price"><strong>${GOLD_PRICE_NGN}</strong><span>/ month</span></div><small class="gold-usd">about ${GOLD_PRICE_USD} per month</small></div>
    <div id="gold-status" class="gold-status"></div>
    <ul class="gold-features">
      <li><span>${svg("lock")}</span><div><strong>App lock</strong><small>Your own passcode, auto-lock and a private screen when you switch apps</small></div></li>
      <li><span>${crestSvg()}</span><div><strong>Gold badge</strong><small>A crown beside your name, seen by everyone you chat with</small></div></li>
      <li><span>${svg("palette")}</span><div><strong>Gold design</strong><small>The full gold-and-green look across Hermes</small></div></li>
      <li><span>${svg("mic")}</span><div><strong>10-minute voice notes</strong><small>Standard members get 2 minutes</small></div></li>
      <li><span>${svg("shield")}</span><div><strong>Priority support</strong><small>Direct line to Hermes Admin</small></div></li>
    </ul>
    <section class="gold-steps">
      <h3>How to get Hermes Gold</h3>
      <div class="gstep"><b>1</b><div><strong>Send ${GOLD_PRICE_NGN} to</strong>
        <div class="pay-card"><div><small>Bank</small><strong>${PAY.bank}</strong></div><div><small>Account number</small><strong id="pay-account">${PAY.account}</strong></div><div><small>Account name</small><strong>${PAY.name}</strong></div>
        <button id="pay-copy" class="mini-btn" type="button">Copy account number</button></div></div></div>
      <div class="gstep"><b>2</b><div><strong>Send your receipt</strong><small>Send the payment receipt to Hermes Admin in Hermes.</small><button id="gold-open-admin-chat" class="outline-btn" type="button">Message Hermes Admin</button></div></div>
      <div class="gstep"><b>3</b><div><strong>Activate your code</strong><small>The admin sends you a one-time code in the chat. Paste it here.</small>
        <div class="inline-form"><input id="gold-code" placeholder="HG-XXXX-XXXX-XXXX" autocapitalize="characters" autocomplete="off" spellcheck="false"><button id="gold-activate" class="primary-btn" type="button">Activate</button></div></div></div>
    </section>
    <p class="set-note">Each code works once, only on the account it was made for, and adds 30 days. Hermes Admin confirms payments by hand.</p>
  </div>
</dialog>

<dialog id="admin-dialog" class="modal full-page">
  <div class="page-top"><button class="icon-btn" data-close="admin-dialog" type="button" aria-label="Back">‹</button><span>Admin</span><span class="page-top-spacer"></span></div>
  <div class="page-body">
    <section class="set-section"><h3>Add a member by email</h3><div class="inline-form"><input id="admin-email" type="email" placeholder="member@example.com" autocomplete="off"><button id="admin-add" class="mini-btn strong" type="button">Find</button></div><p class="set-note">Everyone gets a Hermes Admin chat automatically. Use this if someone is missing.</p></section>
    <section id="admin-result" class="code-result hidden"></section>
    <section class="set-section"><h3>Members</h3><div id="admin-list" class="admin-list"></div></section>
  </div>
</dialog>

<dialog id="contact-dialog" class="modal full-page">
  <div class="page-top"><button class="icon-btn" data-close="contact-dialog" type="button" aria-label="Back">‹</button><span>Contact info</span><span class="page-top-spacer"></span></div>
  <div class="page-body">
    <div class="contact-hero"><button id="contact-avatar" class="profile-large-avatar contact-avatar" type="button" aria-label="View photo">H</button><h2 id="contact-name"></h2><small id="contact-sub"></small></div>
    <div class="contact-actions"><button id="contact-msg" type="button"><span>${svg("send")}</span>Message</button><button id="contact-voice" type="button"><span>${svg("phone")}</span>Voice</button><button id="contact-video" type="button"><span>${svg("video")}</span>Video</button></div>
    <section class="set-section"><h3>About</h3><p id="contact-about" class="contact-about"></p></section>
    <section class="set-section hidden" id="contact-phone-sec"><h3>Phone</h3><p id="contact-phone" class="contact-about"></p></section>
    <section class="set-section"><h3>Shared in this chat</h3><div id="contact-media" class="media-grid"></div><div id="contact-files" class="contact-files"></div><p id="contact-empty" class="set-note hidden">Nothing shared yet.</p></section>
  </div>
</dialog>

<div id="photo-viewer" class="photo-viewer hidden"><img alt="Profile photo"></div>

<div id="lock-screen" class="lock-screen hidden" aria-live="polite">
  <img src="/gold-badge-small.webp" alt="" class="lock-badge" width="84" height="84">
  <h2>Hermes is locked</h2><p id="lock-sub">Enter your passcode</p>
  <div id="lock-dots" class="pass-dots"></div>
  <div id="lock-pad"></div>
  <button id="lock-forgot" class="link-btn" type="button">Forgot passcode? Sign out</button>
</div>

<div id="call-pill" class="call-pill hidden"><button id="call-pill-open" type="button"><span class="pill-dot"></span><strong id="call-pill-name"></strong><span id="call-pill-status"></span></button><button id="call-pill-end" type="button" aria-label="End call">${svg("phone-end")}</button></div>
`);

// ---- menu ----
function toggleMenu(anchor) {
  const pop = $("menu-pop");
  if (!pop.classList.contains("hidden")) return pop.classList.add("hidden");
  const rect = anchor.getBoundingClientRect();
  pop.style.top = Math.round(rect.bottom + 8) + "px";
  pop.style.right = Math.max(10, Math.round(window.innerWidth - rect.right)) + "px";
  pop.classList.remove("hidden");
}
$("profile-menu").addEventListener("click", e => { e.stopPropagation(); toggleMenu(e.currentTarget); });
$("top-menu-btn").addEventListener("click", e => { e.stopPropagation(); toggleMenu(e.currentTarget); });
document.addEventListener("click", e => { if (!e.target.closest("#menu-pop")) $("menu-pop").classList.add("hidden"); });
$("menu-pop").addEventListener("click", async e => {
  const go = e.target.closest("[data-go]")?.dataset.go; if (!go) return;
  $("menu-pop").classList.add("hidden");
  if (go === "profile") editProfile(); else if (go === "settings") openSettings(); else if (go === "gold") openGold();
  else if (go === "signout") await signOut(auth);
});
$("mobile-profile").addEventListener("click", () => {});

// ---- Settings ----
async function permState(name) { if (window.HermesNative?.granted) return window.HermesNative.granted(name) ? "granted" : "prompt"; try { return (await navigator.permissions.query({ name })).state; } catch { return "unknown"; } }
const permText = s => ({ granted: "Allowed", denied: "Blocked in browser settings", prompt: "Not asked yet", default: "Not asked yet", unknown: "Asked when needed" }[s] || "Asked when needed");
async function refreshPermissions() {
  const notif = typeof Notification === "undefined" ? "unknown" : Notification.permission;
  const mic = await permState("microphone"), cam = await permState("camera");
  [["perm-notif", notif], ["perm-mic", mic], ["perm-cam", cam]].forEach(([id, state]) => {
    $(id).textContent = permText(state); const btn = $(id + "-btn"); btn.classList.toggle("hidden", state === "granted"); btn.disabled = state === "denied";
  });
}
$("perm-mic-btn").addEventListener("click", async () => { window.HermesNative?.ask?.(); try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach(t => t.stop()); } catch (e) { toast(mediaErrorMessage(e)); } refreshPermissions(); });
$("perm-cam-btn").addEventListener("click", async () => { window.HermesNative?.ask?.(); try { (await navigator.mediaDevices.getUserMedia({ video: true })).getTracks().forEach(t => t.stop()); } catch (e) { toast(mediaErrorMessage(e)); } refreshPermissions(); });
$("perm-notif-btn").addEventListener("click", () => { $("enable-notifications").click(); setTimeout(refreshPermissions, 1500); });
$("set-push-btn").addEventListener("click", () => { $("enable-notifications").click(); setTimeout(refreshPermissions, 1500); });
addToneSettings();
function addPhoneRows() {
  const anchor = $("set-ringtone").closest(".set-row");
  const row = (title, note, control) => { const r = el("div", "set-row"), c = el("div"); c.append(el("strong", "", title), el("small", "", note)); r.append(c, control); anchor.before(r); return c.lastChild; };
  if (hasFinger()) {
    const box = el("input", "switch"); box.type = "checkbox"; box.checked = localStorage.getItem("hermes-bio") === "1";
    row("Fingerprint or face unlock", "Works with your passcode lock", box);
    const why = box.closest(".set-row").querySelector("small");
    box.onchange = async () => {
      if (box.checked && !readLock()) { box.checked = false; why.textContent = "Set a passcode first (Passcode lock), then turn this on."; return; }
      if (box.checked && !(await askFinger())) { box.checked = false; why.textContent = "Not turned on. " + fingerWhy; return; }
      localStorage.setItem("hermes-bio", box.checked ? "1" : "0");
      why.textContent = box.checked ? "On. Your passcode still works too." : "Works with your passcode lock";
    };
  }
  const send = el("button", "mini-btn strong", "Send"); send.type = "button";
  const note = row("Move old messages", "Use on your OLD app, after signing in on the new one", send);
  send.onclick = async () => {
    if (!(await askConfirm("Move old messages?", "Every other phone or app signed in to your account will be able to read the messages this one can read.", "Move"))) return;
    send.disabled = true;
    try { const n = await E2E.shareHistory(conversations, t => (note.textContent = t)); note.textContent = n ? `Done. ${n} messages moved. Reopen the new app.` : "Nothing to move. Open and sign in on the new app first."; }
    catch (e) { note.textContent = "Failed: " + e.message; }
    send.disabled = false;
  };
}
addPhoneRows();
$("set-ringtone").addEventListener("change", e => localStorage.setItem("hermes-ringtone", e.target.checked ? "1" : "0"));
$("set-showphone").addEventListener("change", async e => {
  try { await setDoc(doc(db, "users", currentUser.uid), { showPhone: e.target.checked }, { merge: true }); currentProfile.showPhone = e.target.checked; userDocs.delete(currentUser.uid); toast(e.target.checked ? "Your number is visible on your profile." : "Your number is hidden."); }
  catch (err) { e.target.checked = !e.target.checked; toast("Could not save: " + err.message); }
});
$("set-light").checked = document.documentElement.classList.contains("light");
$("set-light").addEventListener("change", e => { localStorage.setItem("hermes-light", e.target.checked ? "1" : ""); document.documentElement.classList.toggle("light", e.target.checked); });
$("theme-silver").addEventListener("click", () => { localStorage.setItem("hermes-theme", "silver"); applyTheme(); });
$("theme-gold").addEventListener("click", () => { if (!goldActive(currentProfile)) { toast("The Gold design is part of Hermes Gold."); return openGold(); } localStorage.setItem("hermes-theme", "gold"); applyTheme(); });
$("set-gold-card").addEventListener("click", openGold);
$("set-signout").addEventListener("click", async () => { closePage($("settings-dialog")); await signOut(auth); });
$("open-admin").addEventListener("click", openAdmin);
function openSettings() {
  $("set-ringtone").checked = localStorage.getItem("hermes-ringtone") !== "0";
  $("set-showphone").checked = !!currentProfile.showPhone;
  $("set-admin-section").classList.toggle("hidden", !isAdminUser());
  refreshGoldUi(); refreshPermissions(); openPage($("settings-dialog"));
}

// ---- Hermes Gold page ----
async function goldApi(payload) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/gold", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(payload), cache: "no-store" });
  let data = {}; try { data = await response.json(); } catch {}
  if (!response.ok) { const error = new Error(data.error || `Request failed (${response.status})`); error.status = response.status; throw error; }
  return data;
}
function openGold() { refreshGoldUi(); openPage($("gold-dialog")); }
$("pay-copy").addEventListener("click", async () => { try { await navigator.clipboard.writeText(PAY.account); toast("Account number copied."); } catch { toast("Account number: " + PAY.account); } });
$("gold-open-admin-chat").addEventListener("click", async () => {
  let chat = conversations.find(c => c.adminChat && !isAdminUser());
  if (!chat) { await ensureAdminChat(); chat = conversations.find(c => c.adminChat); }
  if (!chat) return toast("The Hermes Admin chat is not ready yet. Try again in a moment.");
  closePage($("gold-dialog")); if ($("settings-dialog").open) closePage($("settings-dialog"));
  $("chats-view").classList.remove("hidden"); $("placeholder-view").classList.add("hidden"); document.querySelectorAll(".nav-item").forEach(b => b.classList.toggle("active", b.dataset.tab === "chats"));
  setTimeout(() => openChat(chat), 60);
});
$("gold-activate").addEventListener("click", async () => {
  const code = $("gold-code").value.trim(); if (!code) return toast("Paste your activation code first.");
  const button = $("gold-activate"); button.disabled = true;
  try {
    const result = await goldApi({ action: "redeem", code });
    currentProfile = { ...currentProfile, goldUntil: result.goldUntil, plan: "gold" }; userDocs.delete(currentUser.uid);
    $("gold-code").value = ""; applyTheme(); toast(`Hermes Gold is active until ${fmtDate(result.goldUntil)}.`);
  } catch (error) { toast(error.message); } finally { button.disabled = false; }
});
async function ensureAdminChat(retry = true) {
  try {
    const result = await goldApi({ action: "ensureAdminChat" });
    if (result.pending && retry) setTimeout(() => ensureAdminChat(false), 60000);
    return result;
  } catch (error) { console.warn("Admin chat:", error.message); return {}; }
}

// ---- Admin panel (only the Google-verified admin account; the server checks this again on every action) ----
function openAdmin() { if (!isAdminUser()) return toast("Admin only."); renderAdmin(); openPage($("admin-dialog")); }
async function renderAdmin() {
  const list = $("admin-list"); if (!list) return;
  list.innerHTML = '<p class="set-note">Loading accounts…</p>';
  let users;
  try { users = (await goldApi({ action: "users" })).users; }
  catch (error) { list.innerHTML = ""; return list.append(el("p", "set-note", "Could not load accounts: " + error.message)); }
  list.innerHTML = ""; list.append(el("p", "set-note", `${users.length} account${users.length === 1 ? "" : "s"}`));
  for (const user of users) {
    const other = user.uid, name = user.name;
    const row = el("div", "admin-row"), av = el("div", "avatar"), copy = el("div", "admin-copy"), strong = el("strong", "", name), small = el("small", "", [user.email || user.phone, user.goldUntil > Date.now() ? "Gold" : ""].filter(Boolean).join(" · "));
    paintAvatar(av, name, other); copy.append(strong, small);
    const actions = el("div", "admin-actions");
    const code = el("button", "mini-btn strong", "Send code"), open = el("button", "mini-btn", "Chat"), revoke = el("button", "mini-btn danger hidden", "Remove Gold");
    [code, open, revoke].forEach(b => (b.type = "button")); actions.append(code, open, revoke); row.append(av, copy, actions); list.append(row);
    if (user.goldUntil > Date.now()) { strong.append(goldMark()); revoke.classList.remove("hidden"); }
    open.addEventListener("click", async () => {
      try {
        const { conversationId } = await goldApi({ action: "open", uid: other });
        closePage($("admin-dialog")); if ($("settings-dialog").open) closePage($("settings-dialog"));
        setTimeout(() => { const chat = nextChat(conversationId); if (chat) openChat(chat); else toast("Chat is loading. Tap again."); }, 600);
      } catch (error) { toast(error.message); }
    });
    code.addEventListener("click", async () => {
      if (!(await askConfirm(`Send a Gold code to ${name}?`, "A one-time 30-day code for this person is sent into their Hermes Admin chat. Only send it after you have confirmed their payment.", "Send code"))) return;
      code.disabled = true;
      try { const r = await goldApi({ action: "issue", uid: other }); showAdminCode(name, r.code); toast(`Code sent to ${name} in chat.`); }
      catch (error) { toast(error.message); } finally { code.disabled = false; }
    });
    revoke.addEventListener("click", async () => {
      if (!(await askConfirm(`Remove Gold from ${name}?`, "Their Gold features switch off immediately.", "Remove"))) return;
      try { await goldApi({ action: "revoke", uid: other }); toast("Gold removed."); renderAdmin(); } catch (error) { toast(error.message); }
    });
  }
}
function showAdminCode(name, code) {
  const box = $("admin-result"); box.classList.remove("hidden");
  box.innerHTML = `<small>Code sent to ${name.replace(/</g, "&lt;")}</small><strong>${code}</strong><button class="mini-btn" type="button" id="admin-copy-code">Copy</button>`;
  $("admin-copy-code").addEventListener("click", async () => { try { await navigator.clipboard.writeText(code); toast("Copied."); } catch { toast(code); } });
}
$("admin-add").addEventListener("click", async () => {
  const email = $("admin-email").value.trim(); if (!email) return toast("Enter an email address.");
  try { const r = await goldApi({ action: "lookup", email }); toast(`${r.name} added. Their chat is ready.`); $("admin-email").value = ""; setTimeout(renderAdmin, 900); }
  catch (error) { toast(error.message); }
});

// ---- Contact profile (tap a name or photo in a chat) ----
function openContactProfile(chat) {
  if (!chat || chat.isGroup) return;
  const otherId = chat.members.find(id => id !== currentUser.uid), name = chatTitle(chat);
  const nameEl = $("contact-name"); nameEl.textContent = name;
  paintAvatar($("contact-avatar"), name, otherId);
  $("contact-sub").textContent = chat.adminChat && !isAdminUser() ? "Official Hermes support" : "Hermes member";
  $("contact-about").textContent = "…"; $("contact-phone-sec").classList.add("hidden");
  getUserDoc(otherId, true).then(d => {
    if (goldActive(d)) nameEl.append(goldMark());
    $("contact-about").textContent = d.about || d.bio || "Hey there! I am using Hermes.";
    if (d.showPhone && d.phoneNumber) { $("contact-phone").textContent = d.phoneNumber; $("contact-phone-sec").classList.remove("hidden"); }
  });
  const media = $("contact-media"), files = $("contact-files"); media.innerHTML = ""; files.innerHTML = "";
  let count = 0, voice = 0;
  [...($("messages")?.querySelectorAll(".message") || [])].forEach(node => {
    const m = node._m; if (!m || m.deleted) return;
    if (m.voiceUrl) voice++;
    if (m.fileUrl) {
      count++;
      if ((m.fileType || "").startsWith("image/")) { const a = el("a", "media-thumb"); a.href = m.fileUrl; a.target = "_blank"; a.rel = "noopener"; const img = el("img"); img.src = m.fileUrl; img.loading = "lazy"; img.alt = m.fileName || "Photo"; a.append(img); media.append(a); }
      else { const a = el("a", "file-chip"); a.href = m.fileUrl; a.target = "_blank"; a.rel = "noopener"; a.innerHTML = `<span class="file-chip-ico">${svg("file")}</span><span class="file-chip-name"></span><span class="file-chip-dl">${svg("download")}</span>`; a.querySelector(".file-chip-name").textContent = m.fileName || "File"; files.append(a); }
    }
  });
  if (voice) files.append(el("p", "set-note", `${voice} voice note${voice > 1 ? "s" : ""} in this chat`));
  $("contact-empty").classList.toggle("hidden", count + voice > 0);
  $("contact-msg").onclick = () => closePage($("contact-dialog"));
  $("contact-voice").onclick = () => { closePage($("contact-dialog")); setTimeout(() => startCall(chat, "audio"), 80); };
  $("contact-video").onclick = () => { closePage($("contact-dialog")); setTimeout(() => startCall(chat, "video"), 80); };
  let rename = $("contact-rename");
  if (!rename) { rename = el("button", "link-btn", "Rename contact"); rename.id = "contact-rename"; rename.type = "button"; nameEl.after(rename); }
  rename.classList.toggle("hidden", !!chat.adminChat); rename.onclick = () => renameContact(chat, otherId);
  openPage($("contact-dialog"));
}
$("contact-avatar").addEventListener("click", () => {
  const url = $("contact-avatar").style.backgroundImage.replace(/^url\(["']?|["']?\)$/g, ""); if (!url) return;
  const viewer = $("photo-viewer"); viewer.querySelector("img").src = url; viewer.classList.remove("hidden");
});
$("photo-viewer").addEventListener("click", () => $("photo-viewer").classList.add("hidden"));

// ---- App lock (Hermes Gold) ----
const LOCK_KEY = "hermes-lock-v1", FAIL_KEY = "hermes-lock-fail";
let lockEngaged = false, hiddenAt = 0;
const readLock = () => { try { return JSON.parse(localStorage.getItem(LOCK_KEY) || "null"); } catch { return null; } };
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
async function hashPasscode(passcode, salt, iter) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(passcode), "PBKDF2", false, ["deriveBits"]);
  return b64(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, key, 256));
}
async function saveLock(passcode, auto) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iter = 150000;
  localStorage.setItem(LOCK_KEY, JSON.stringify({ salt: b64(salt), iter, hash: await hashPasscode(passcode, salt, iter), auto, len: passcode.length }));
  localStorage.removeItem(FAIL_KEY);
}
async function checkPasscode(passcode) {
  const lock = readLock(); if (!lock) return true;
  return (await hashPasscode(passcode, unb64(lock.salt), lock.iter)) === lock.hash;
}
function buildKeypad(onSubmit, auto) {
  const wrap = el("div", "keypad"), dots = el("div", "pass-dots"); let value = "";
  const paint = () => { dots.innerHTML = ""; for (let i = 0; i < 6; i++) dots.append(el("span", i < value.length ? "on" : "")); };
  let busy = false, tried = false;
  const press = async d => {
    if (busy || value.length >= 6) return; value += d; paint();
    if (!auto || value.length < 4) return;
    if (auto.len ? value.length !== auto.len : value.length < 6) {
      if (auto.len) return;
      busy = true; if (await auto.peek(value)) { value = ""; paint(); } else tried = true; busy = false; return;
    }
    busy = true; const v = value; value = ""; tried = false; await onSubmit(v, wrap); paint(); busy = false;
  };
  const grid = el("div", "keys");
  ["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "OK"].forEach(k => {
    const b = el("button", "key" + (k === "OK" ? " ok" : ""), k); b.type = "button";
    b.addEventListener("click", async () => {
      if (busy) return; if (k === "⌫") { if (tried) { tried = false; auto.miss(); } value = value.slice(0, -1); paint(); }
      else if (k === "OK") { if (value.length < 4) return toast("Use 4 to 6 digits."); const v = value; value = ""; paint(); await onSubmit(v, wrap); }
      else press(k);
    }); if (auto && k === "OK") { b.style.visibility = "hidden"; b.disabled = true; } grid.append(b);
  });
  wrap.append(dots, grid); paint();
  wrap.shake = () => { wrap.classList.remove("shake"); void wrap.offsetWidth; wrap.classList.add("shake"); };
  return wrap;
}
function rememberLength(code) { const l = readLock(); if (l) { l.len = code.length; localStorage.setItem(LOCK_KEY, JSON.stringify(l)); } }
function hasFinger() { return typeof window.FreeApp?.biometric === "function"; }
var fingerBusy;
let fingerWhy = "";
async function askFinger() {
  if (fingerBusy) return false; fingerBusy = true; fingerWhy = "";
  try {
    const r = await window.FreeApp.biometric("Unlock Hermes");
    if (r === true || r === "true" || r?.ok === true || r?.success === true) return true;
    fingerWhy = "The app answered: " + JSON.stringify(r);
  } catch (e) { fingerWhy = "The app reported: " + (e?.message || e); }
  finally { fingerBusy = false; }
  return false;
}
function addFingerButton(pad) {
  if (!hasFinger() || localStorage.getItem("hermes-bio") !== "1") return;
  const go = async () => { if (await askFinger() && lockEngaged) { localStorage.removeItem(FAIL_KEY); unlockApp(); } };
  const b = el("button", "mini-btn strong", "Use fingerprint or face"); b.type = "button"; b.onclick = go; pad.append(b); setTimeout(go, 400);
}
function engageLock() {
  if (lockEngaged || !readLock()) return;
  lockEngaged = true; const screen = $("lock-screen"), pad = $("lock-pad"); pad.innerHTML = ""; $("lock-sub").textContent = "Enter your passcode";
  const fail = () => { try { return JSON.parse(localStorage.getItem(FAIL_KEY) || "{}"); } catch { return {}; } };
  const keypad = buildKeypad(async (code, wrap) => {
    const f = fail(); if (f.until && Date.now() < f.until) { wrap.shake(); return toast(`Too many tries. Wait ${Math.ceil((f.until - Date.now()) / 1000)} seconds.`); }
    if (await checkPasscode(code)) { rememberLength(code); localStorage.removeItem(FAIL_KEY); unlockApp(); return; }
    const n = (f.n || 0) + 1, until = n % 5 === 0 ? Date.now() + Math.min(15 * 60000, 30000 * 2 ** (n / 5 - 1)) : 0;
    localStorage.setItem(FAIL_KEY, JSON.stringify({ n, until })); wrap.shake(); navigator.vibrate?.(120);
    $("lock-sub").textContent = until ? "Too many wrong tries. Please wait." : "Wrong passcode. Try again.";
  }, {
    len: readLock().len,
    // older passcodes have no saved length: check quietly at 4 and 5 digits
    peek: async code => { if (fail().until > Date.now() || !(await checkPasscode(code))) return false; rememberLength(code); localStorage.removeItem(FAIL_KEY); unlockApp(); return true; },
    miss: () => { const n = (fail().n || 0) + 1; localStorage.setItem(FAIL_KEY, JSON.stringify({ n, until: n % 5 === 0 ? Date.now() + 30000 * 2 ** (n / 5 - 1) : 0 })); }
  });
  pad.append(keypad); addFingerButton(pad); $("lock-dots").classList.add("hidden"); screen.classList.remove("hidden"); document.body.classList.add("is-locked");
}
function unlockApp() { lockEngaged = false; $("lock-screen").classList.add("hidden"); document.body.classList.remove("is-locked"); }
$("lock-forgot").addEventListener("click", async () => {
  if (!(await askConfirm("Sign out of Hermes?", "Without your passcode, the only way in is to sign out and sign back in. Your passcode lock will be removed.", "Sign out"))) return;
  localStorage.removeItem(LOCK_KEY); localStorage.removeItem(FAIL_KEY); unlockApp(); await signOut(auth);
});
if (readLock()) engageLock(); // lock immediately on load; released if signed out or not Gold
document.addEventListener("visibilitychange", () => {
  const lock = readLock(), gold = goldActive(currentProfile);
  document.body.classList.toggle("privacy-blur", document.hidden && !!lock && gold);
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (lock && gold && currentUser && !lockEngaged) {
    const away = Date.now() - hiddenAt;
    if (lock.auto === 0 || (lock.auto > 0 && away >= lock.auto)) engageLock();
  }
});
function renderLockSettings() {
  const box = $("lock-settings"); if (!box) return;
  const gold = goldActive(currentProfile), lock = readLock(); box.innerHTML = "";
  if (!gold) { box.innerHTML = `<div class="set-row"><div><strong>App lock</strong><small>Lock Hermes with your own passcode. A Hermes Gold feature.</small></div><button class="mini-btn strong" id="lock-get-gold" type="button">Get Gold</button></div>`; $("lock-get-gold").addEventListener("click", openGold); return; }
  if (!lock) { box.innerHTML = `<div class="set-row"><div><strong>App lock</strong><small>Ask for a passcode when Hermes opens</small></div><button class="mini-btn strong" id="lock-set" type="button">Set passcode</button></div>`; $("lock-set").addEventListener("click", () => setPasscodeFlow()); return; }
  box.innerHTML = `<div class="set-row"><div><strong>Auto-lock</strong><small>When you leave Hermes</small></div><select id="lock-auto" class="mini-select"><option value="0">Immediately</option><option value="60000">After 1 minute</option><option value="300000">After 5 minutes</option><option value="900000">After 15 minutes</option><option value="-1">Never (only on open)</option></select></div>
    <div class="set-row"><div><strong>Lock now</strong><small>Lock Hermes right away</small></div><button class="mini-btn" id="lock-now" type="button">Lock</button></div>
    <div class="set-row"><div><strong>Passcode</strong><small>Change or remove your passcode</small></div><div class="btn-pair"><button class="mini-btn" id="lock-change" type="button">Change</button><button class="mini-btn danger" id="lock-remove" type="button">Remove</button></div></div>`;
  $("lock-auto").value = String(lock.auto ?? 0);
  $("lock-auto").addEventListener("change", e => { const l = readLock(); l.auto = Number(e.target.value); localStorage.setItem(LOCK_KEY, JSON.stringify(l)); toast("Auto-lock updated."); });
  $("lock-now").addEventListener("click", () => { closePage($("settings-dialog")); setTimeout(engageLock, 100); });
  $("lock-change").addEventListener("click", () => setPasscodeFlow(true));
  $("lock-remove").addEventListener("click", async () => { if (await askConfirm("Remove app lock?", "Hermes will open without a passcode.", "Remove")) { localStorage.removeItem(LOCK_KEY); localStorage.removeItem(FAIL_KEY); renderLockSettings(); toast("App lock removed."); } });
}
function setPasscodeFlow(change = false) {
  const overlay = el("div", "confirm-overlay"), card = el("div", "confirm-card pass-card");
  const title = el("h3", "", change ? "New passcode" : "Create a passcode"), hint = el("p", "", "Choose 4 to 6 digits."); card.append(title, hint);
  let first = null;
  const pad = buildKeypad(async (code, wrap) => {
    if (first === null) { first = code; title.textContent = "Confirm passcode"; hint.textContent = "Enter it once more."; return; }
    if (code !== first) { first = null; title.textContent = change ? "New passcode" : "Create a passcode"; hint.textContent = "They did not match. Start again."; return wrap.shake(); }
    const old = readLock(); await saveLock(code, old ? old.auto : 0); overlay.remove(); renderLockSettings(); toast("App lock is on.");
  });
  const cancel = el("button", "link-btn", "Cancel"); cancel.type = "button"; cancel.addEventListener("click", () => overlay.remove());
  card.append(pad, cancel); overlay.append(card); topHost().append(overlay);
}

// ---- Call bar: leave the call screen and still end the call ----
function minimizeCall() {
  const overlay = $("call-overlay"); if (overlay.classList.contains("hidden") || overlay.dataset.state === "incoming") return;
  overlay.classList.add("minimized"); $("call-pill").classList.remove("hidden"); updateCallPill();
}
function expandCall() { $("call-overlay").classList.remove("minimized"); $("call-pill").classList.add("hidden"); }
function updateCallPill() { $("call-pill-name").textContent = callPeerName || "Call"; $("call-pill-status").textContent = $("call-status").textContent; $("call-pill").classList.toggle("is-ringing", $("call-overlay").classList.contains("ringing")); }
$("call-minimize").addEventListener("click", minimizeCall);
$("call-pill-open").addEventListener("click", expandCall);
$("call-pill-end").addEventListener("click", () => { expandCall(); finishCall(true); });

let stopPlanWatch = null;
function watchOwnPlan(uid) {
  if (stopPlanWatch) stopPlanWatch();
  stopPlanWatch = onSnapshot(doc(db, "users", uid), snap => {
    const d = snap.data() || {};
    if (Number(d.goldUntil || 0) !== Number(currentProfile.goldUntil || 0)) {
      currentProfile = { ...currentProfile, goldUntil: d.goldUntil, plan: d.plan }; userDocs.delete(uid); applyTheme();
      if (readLock() && !goldActive(currentProfile)) unlockApp();
    }
  }, () => {});
}
let staleCleaned = false;
async function cleanupStaleOutgoing() { // a call you walked away from (closed the app) must not keep ringing
  if (staleCleaned || !currentUser) return; staleCleaned = true;
  for (const c of conversations) {
    try {
      const snap = await getDocs(query(collection(db, "conversations", c.id, "calls"), where("callerId", "==", currentUser.uid), where("status", "==", "ringing")));
      snap.forEach(d => { if (!activeCallRef || activeCallRef.id !== d.id) updateDoc(d.ref, { status: "ended", endedAt: serverTimestamp() }).catch(() => {}); });
    } catch {}
  }
}

// =====================================================================
// GROUPS, COMMUNITIES, DATE LINES, GROUP CALLS
// =====================================================================
async function apiPost(path, payload) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(payload), cache: "no-store" });
  let data = {}; try { data = await response.json(); } catch {}
  if (!response.ok) { const error = new Error(data.error || `Request failed (${response.status})`); error.status = response.status; throw error; }
  return data;
}
const groupsApi = payload => apiPost("/api/groups", payload);
Object.assign(ICONS, { group: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.300"/><path d="M3.500 19c.4-3.200 2.300-5 5.500-5s5.100 1.800 5.500 5M14.500 14.500c3.400-.8 5.700.8 6 3.500"/>', plusUser: '<circle cx="10" cy="8" r="3.500"/><path d="M3.500 20c.5-3.800 3-6 6.500-6s6 2.200 6.500 6M19 8v6M16 11h6"/>' });

// ---- date lines in chats ----
const msgTime = m => { const t = m?.createdAt; return t?.toMillis ? t.toMillis() : (t?.toDate ? t.toDate().getTime() : Date.now()); };
function dayLabel(ms) {
  const d = new Date(ms), now = new Date(), startOf = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((startOf(now) - startOf(d)) / 86400000);
  if (diff <= 0) return "Today"; if (diff === 1) return "Yesterday";
  if (diff < 7) return d.toLocaleDateString(undefined, { weekday: "long" });
  return d.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}
function refreshDateSeparators(area) {
  if (!area) return;
  area.querySelectorAll(":scope > .date-sep").forEach(n => n.remove());
  let last = "";
  area.querySelectorAll(":scope > .message").forEach(node => {
    const ms = msgTime(node._m), key = new Date(ms).toDateString();
    if (key !== last) { last = key; const sep = el("div", "date-sep"); sep.append(el("span", "", dayLabel(ms))); area.insertBefore(sep, node); }
  });
}
function insertByTime(area, node, ms) { // by time, not by index: hidden or deleted messages can no longer shift the position
  const nodes = [...area.querySelectorAll(":scope > .message")]; let ref = null;
  for (let i = nodes.length - 1; i >= 0; i--) { if (msgTime(nodes[i]._m) <= ms) break; ref = nodes[i]; }
  area.insertBefore(node, ref);
}
const senderColor = uid => { let h = 0; for (const ch of String(uid)) h = (h * 31 + ch.charCodeAt(0)) % 360; return `hsl(${h} 62% 68%)`; };
function paintGroupAvatar(node, chat) {
  if (!node) return;
  node.textContent = initials(chat.name || "Group"); node.classList.remove("has-photo"); node.style.backgroundImage = ""; node.dataset.uid = "";
  if (chat.photoURL) { node.style.backgroundImage = `url("${chat.photoURL.replace(/"/g, "%22")}")`; node.classList.add("has-photo"); node.textContent = ""; }
}
const roleOf = (chat, uid) => (chat.createdBy === uid ? "owner" : (chat.admins || []).includes(uid) ? "admin" : "member");
const iAmAdmin = chat => roleOf(chat, currentUser.uid) !== "member";
const iAmOwner = chat => chat.createdBy === currentUser.uid;
const nextChat = id => conversations.find(c => c.id === id);
async function openChatWhenReady(id, tries = 25) {
  for (let i = 0; i < tries; i++) { const c = nextChat(id); if (c) { goToChats(); setTimeout(() => openChat(c), 60); return; } await new Promise(r => setTimeout(r, 200)); }
  toast("Created. It will appear in your chats in a moment.");
}
function goToChats() {
  $("chats-view").classList.remove("hidden"); $("placeholder-view").classList.add("hidden");
  document.querySelectorAll(".nav-item").forEach(b => b.classList.toggle("active", b.dataset.tab === "chats"));
}

// ---- injected pages ----
document.body.insertAdjacentHTML("beforeend", `
<dialog id="newgroup-dialog" class="modal full-page">
  <div class="page-top"><button class="icon-btn" data-close="newgroup-dialog" type="button" aria-label="Back">‹</button><span>New group</span><span class="page-top-spacer"></span></div>
  <div class="page-body">
    <div class="ng-photo-wrap"><div id="ng-avatar" class="profile-large-avatar">G</div><button id="ng-photo-btn" class="profile-photo-edit" type="button" aria-label="Group photo">${svg("camera")}</button><input id="ng-photo-input" type="file" accept="image/*" hidden></div>
    <section class="set-section"><h3>Group details</h3>
      <input id="ng-name" class="field" maxlength="60" placeholder="Group name" autocomplete="off">
      <textarea id="ng-about" class="field" maxlength="200" rows="2" placeholder="What is this group about? (optional)"></textarea></section>
    <section class="set-section"><h3>Add people <span id="ng-count" class="count-chip">0</span></h3>
      <div id="ng-contacts" class="pick-list"></div>
      <div class="inline-form"><input id="ng-email" class="field" type="email" placeholder="Add by email" autocomplete="off"><button id="ng-email-add" class="mini-btn strong" type="button">Add</button></div>
      <div id="ng-emails" class="chip-row"></div></section>
    <button id="ng-create" class="primary-btn full-width" type="button">Create group <span>→</span></button>
    <p class="set-note">You will be the owner. You can make other people admins afterwards.</p>
  </div>
</dialog>

<dialog id="group-dialog" class="modal full-page">
  <div class="page-top"><button class="icon-btn" data-close="group-dialog" type="button" aria-label="Back">‹</button><span id="group-top-title">Group info</span><span class="page-top-spacer"></span></div>
  <div class="page-body" id="group-body"></div>
</dialog>

<div id="gcall-banner" class="gcall-banner hidden"><div class="gb-copy"><strong id="gb-title"></strong><small id="gb-sub"></small></div><button id="gb-join" class="mini-btn strong" type="button">Join</button><button id="gb-dismiss" class="mini-btn" type="button">Dismiss</button></div>

<section id="gcall-overlay" class="gcall-overlay hidden" aria-label="Group call"><div class="e2e e2e-group"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3"/></svg>End-to-end encrypted</div>
  <div class="gcall-top"><button id="gcall-min" class="call-min static" type="button" aria-label="Minimize">${svg("down")}</button><div><strong id="gcall-title">Group call</strong><small id="gcall-status">Connecting…</small></div></div>
  <div id="gcall-grid" class="gcall-grid" data-count="1"></div>
  <div class="gcall-controls">
    <div class="cc"><button id="gcall-mute" class="call-control" type="button" aria-label="Mute"><span class="ico-slot">${svg("mic")}</span></button><small>Mute</small></div>
    <div class="cc cc-video"><button id="gcall-cam" class="call-control" type="button" aria-label="Camera"><span class="ico-slot">${svg("video")}</span></button><small>Camera</small></div>
    <div class="cc cc-video"><button id="gcall-flip" class="call-control" type="button" aria-label="Flip camera"><span class="ico-slot">${svg("flip")}</span></button><small>Flip</small></div>
    <div class="cc"><button id="gcall-speaker" class="call-control" type="button" aria-label="Sound"><span class="ico-slot">${svg("speaker")}</span></button><small>Sound</small></div>
    <div class="cc"><button id="gcall-leave" class="call-control end-call" type="button" aria-label="Leave call"><span class="ico-slot">${svg("phone-end")}</span></button><small>Leave</small></div>
  </div>
</section>
<div id="gcall-pill" class="call-pill hidden"><button id="gcall-pill-open" type="button"><span class="pill-dot"></span><strong id="gcall-pill-name"></strong><span id="gcall-pill-status"></span></button><button id="gcall-pill-end" type="button" aria-label="Leave call">${svg("phone-end")}</button></div>
`);

// ---- people picker helpers ----
function myContacts(exclude = []) {
  const out = [], seen = new Set(exclude);
  conversations.filter(c => !c.isGroup && !c.adminChat).forEach(c => {
    const other = c.members.find(id => id !== currentUser.uid);
    if (other && !seen.has(other)) { seen.add(other); out.push({ uid: other, name: chatTitle(c) }); }
  });
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
function contactChecklist(container, exclude, onChange) {
  container.innerHTML = "";
  const people = myContacts(exclude);
  if (!people.length) { container.append(el("p", "set-note", "No contacts to pick from yet. Add people by email below.")); }
  people.forEach(p => {
    const row = el("label", "pick-row"), av = el("div", "avatar"), name = el("span", "", p.name), box = el("input"); box.type = "checkbox"; box.value = p.uid; box.className = "switch";
    paintAvatar(av, p.name, p.uid); row.append(av, name, box); container.append(row); box.addEventListener("change", onChange);
  });
}
const checkedUids = container => [...container.querySelectorAll("input:checked")].map(i => i.value);
function emailChips(input, addBtn, holder, onChange) {
  const emails = [];
  const paint = () => { holder.innerHTML = ""; emails.forEach((e, i) => { const chip = el("span", "chip", e); const x = el("button", "chip-x", "×"); x.type = "button"; x.addEventListener("click", () => { emails.splice(i, 1); paint(); onChange(); }); chip.append(x); holder.append(chip); }); };
  addBtn.addEventListener("click", () => {
    const v = input.value.trim().toLowerCase(); if (!v) return;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) return toast("That email does not look right.");
    if (!emails.includes(v)) emails.push(v); input.value = ""; paint(); onChange();
  });
  return { emails, reset() { emails.length = 0; paint(); } };
}

// ---- create a group ----
let ngPhotoFile = null, ngChips = null;
function ngUpdateCount() { $("ng-count").textContent = String(checkedUids($("ng-contacts")).length + ngChips.emails.length); }
ngChips = emailChips($("ng-email"), $("ng-email-add"), $("ng-emails"), ngUpdateCount);
function openNewGroup() {
  ngPhotoFile = null; $("ng-name").value = ""; $("ng-about").value = ""; $("ng-email").value = ""; ngChips.reset();
  paintGroupAvatar($("ng-avatar"), { name: "Group" }); $("ng-avatar").textContent = "G";
  contactChecklist($("ng-contacts"), [], ngUpdateCount); ngUpdateCount(); openPage($("newgroup-dialog"));
}
$("create-group-btn").addEventListener("click", () => { $("new-chat-dialog").close(); openNewGroup(); });
$("ng-photo-btn").addEventListener("click", () => $("ng-photo-input").click());
$("ng-photo-input").addEventListener("change", e => {
  const file = e.target.files?.[0]; e.target.value = ""; if (!file || !file.type.startsWith("image/")) return;
  ngPhotoFile = file; const url = URL.createObjectURL(file); const av = $("ng-avatar"); av.style.backgroundImage = `url("${url}")`; av.classList.add("has-photo"); av.textContent = "";
});
$("ng-create").addEventListener("click", async () => {
  const name = $("ng-name").value.trim(); if (!name) { toast("Give the group a name."); return $("ng-name").focus(); }
  const button = $("ng-create"); button.disabled = true;
  try {
    let photoURL = "";
    if (ngPhotoFile) photoURL = await uploadMedia(`groups/${currentUser.uid}/${Date.now()}.jpg`, await squareJpeg(ngPhotoFile, 360), "image/jpeg");
    const result = await groupsApi({ action: "createGroup", name, about: $("ng-about").value.trim(), photoURL, uids: checkedUids($("ng-contacts")), emails: ngChips.emails });
    closePage($("newgroup-dialog"));
    toast(result.notFound?.length ? `Group created. No Hermes account for: ${result.notFound.join(", ")}` : "Group created.");
    openChatWhenReady(result.id);
  } catch (error) { toast(error.status ? error.message : "Could not create the group: " + (uploadErrorMessage ? uploadErrorMessage(error) : error.message)); }
  finally { button.disabled = false; }
});

// ---- group / community info page ----
const communityCache = new Map();
async function loadCommunityDoc(id) { const snap = await getDoc(doc(db, "communities", id)); return snap.exists() ? { id, ...snap.data() } : null; }
function openGroupInfo(chat) { if (!chat?.isGroup) return; renderGroupInfo(chat.id); openPage($("group-dialog")); }
async function renderGroupInfo(id = activeChat?.id) {
  const chat = nextChat(id); const body = $("group-body"); if (!chat || !body) return;
  const admin = iAmAdmin(chat), owner = iAmOwner(chat), isCommunity = !!chat.communityId;
  $("group-top-title").textContent = isCommunity ? "Community info" : "Group info";
  body.innerHTML = `
    <div class="contact-hero"><div class="ng-photo-wrap small"><div id="gi-avatar" class="profile-large-avatar"></div>${admin ? `<button id="gi-photo-btn" class="profile-photo-edit" type="button" aria-label="Change photo">${svg("camera")}</button><input id="gi-photo-input" type="file" accept="image/*" hidden>` : ""}</div>
      <h2 id="gi-name"></h2><small id="gi-sub"></small><p id="gi-about" class="contact-about"></p></div>
    <div class="contact-actions"><button id="gi-msg" type="button"><span>${svg("send")}</span>Message</button><button id="gi-voice" type="button"><span>${svg("phone")}</span>Voice</button><button id="gi-video" type="button"><span>${svg("video")}</span>Video</button></div>
    ${admin ? `<section class="set-section"><h3>Edit details</h3><input id="gi-edit-name" class="field" maxlength="60"><textarea id="gi-edit-about" class="field" rows="2" maxlength="${isCommunity ? 300 : 200}" placeholder="Description"></textarea><button id="gi-save" class="mini-btn strong" type="button">Save changes</button></section>` : ""}
    ${isCommunity && admin ? `<section class="set-section"><h3>Join requests <span id="gi-req-count" class="count-chip">0</span></h3><div id="gi-requests" class="admin-list"></div></section>` : ""}
    <section class="set-section"><h3>Members <span class="count-chip">${chat.members.length}</span></h3>
      ${admin ? `<button id="gi-add" class="outline-btn full-width" type="button">${svg("plusUser")} Add members</button>` : ""}
      <div id="gi-members" class="admin-list"></div></section>
    <section class="set-section"><button id="gi-leave" class="profile-signout" type="button">${isCommunity ? "Leave community" : "Leave group"}</button>
      ${owner ? `<button id="gi-delete" class="profile-signout danger-solid" type="button">${isCommunity ? "Delete community" : "Delete group"}</button>` : ""}</section>`;
  paintGroupAvatar($("gi-avatar"), chat); $("gi-name").textContent = chat.name || "Group";
  $("gi-sub").textContent = `${isCommunity ? "Community" : "Group"} · ${chat.members.length} member${chat.members.length === 1 ? "" : "s"}`;
  $("gi-about").textContent = chat.about || (isCommunity ? "No description yet." : "No description yet.");
  $("gi-msg").onclick = () => { closePage($("group-dialog")); if (activeChat?.id !== chat.id) setTimeout(() => openChat(chat), 60); };
  $("gi-voice").onclick = () => { closePage($("group-dialog")); setTimeout(() => startGroupCall(nextChat(chat.id) || chat, "audio"), 80); };
  $("gi-video").onclick = () => { closePage($("group-dialog")); setTimeout(() => startGroupCall(nextChat(chat.id) || chat, "video"), 80); };
  if (admin) {
    $("gi-edit-name").value = chat.name || ""; $("gi-edit-about").value = chat.about || "";
    $("gi-save").onclick = async () => { try { await groupsApi({ action: "updateGroup", id: chat.id, name: $("gi-edit-name").value, about: $("gi-edit-about").value }); toast("Saved."); } catch (e) { toast(e.message); } };
    $("gi-photo-btn").onclick = () => $("gi-photo-input").click();
    $("gi-photo-input").onchange = async e => {
      const file = e.target.files?.[0]; e.target.value = ""; if (!file || !file.type.startsWith("image/")) return;
      try { toast("Updating photo…"); const url = await uploadMedia(`groups/${currentUser.uid}/${Date.now()}.jpg`, await squareJpeg(file, 360), "image/jpeg"); await groupsApi({ action: "updateGroup", id: chat.id, photoURL: url }); toast("Photo updated."); }
      catch (err) { toast(err.status ? err.message : "Photo not updated: " + uploadErrorMessage(err)); }
    };
    $("gi-add").onclick = () => addMembersFlow(chat);
  }
  const list = $("gi-members");
  const ordered = [...chat.members].sort((a, b) => ({ owner: 0, admin: 1, member: 2 }[roleOf(chat, a)] - { owner: 0, admin: 1, member: 2 }[roleOf(chat, b)]));
  ordered.forEach(uid => {
    const name = chat.memberNames?.[uid] || "Member", role = roleOf(chat, uid), row = el("div", "admin-row"), av = el("div", "avatar"), copy = el("div", "admin-copy"), strong = el("strong", "", uid === currentUser.uid ? `${name} (You)` : name);
    paintAvatar(av, name, uid); copy.append(strong, el("small", "", role === "owner" ? "Owner" : role === "admin" ? "Admin" : "Member"));
    getUserDoc(uid).then(d => { if (goldActive(d)) strong.append(goldMark()); });
    row.append(av, copy);
    if (admin && uid !== currentUser.uid && role !== "owner") {
      const actions = el("div", "admin-actions");
      if (role === "member") { const b = el("button", "mini-btn", "Make admin"); b.type = "button"; b.onclick = () => memberAction({ action: "setAdmin", id: chat.id, uid, admin: true }, "They are now an admin."); actions.append(b); }
      if (role === "admin" && owner) { const b = el("button", "mini-btn", "Remove admin"); b.type = "button"; b.onclick = () => memberAction({ action: "setAdmin", id: chat.id, uid, admin: false }, "Admin role removed."); actions.append(b); }
      if (role === "member" || owner) { const b = el("button", "mini-btn danger", "Remove"); b.type = "button"; b.onclick = async () => { if (await askConfirm(`Remove ${name}?`, `${name} will no longer be able to see this ${isCommunity ? "community" : "group"}.`, "Remove")) memberAction({ action: "removeMember", id: chat.id, uid }, `${name} removed.`); }; actions.append(b); }
      row.append(actions);
    }
    list.append(row);
  });
  $("gi-leave").onclick = async () => {
    if (!(await askConfirm(isCommunity ? "Leave this community?" : "Leave this group?", owner ? "You are the owner. Ownership passes to another admin or member." : "You will stop receiving messages from it.", "Leave"))) return;
    try { await groupsApi({ action: "leave", id: chat.id }); closePage($("group-dialog")); toast("You left."); } catch (e) { toast(e.message); }
  };
  if (owner) $("gi-delete").onclick = async () => {
    if (!(await askConfirm(isCommunity ? "Delete this community?" : "Delete this group?", `This permanently deletes ${isCommunity ? "the community, its chat room and every message" : "the group and every message"} for everyone. It cannot be undone.`, "Delete for everyone"))) return;
    try { await groupsApi(isCommunity ? { action: "deleteCommunity", id: chat.communityId } : { action: "deleteGroup", id: chat.id }); closePage($("group-dialog")); toast("Deleted."); } catch (e) { toast(e.message); }
  };
  if (isCommunity && admin) renderJoinRequests(chat);
}
async function memberAction(payload, doneText) { try { await groupsApi(payload); toast(doneText); } catch (e) { toast(e.message); } }
async function renderJoinRequests(chat) {
  const box = $("gi-requests"); if (!box) return;
  try {
    const snap = await getDocs(collection(db, "communities", chat.communityId, "requests")); box.innerHTML = ""; $("gi-req-count").textContent = String(snap.size);
    if (!snap.size) return box.append(el("p", "set-note", "No requests right now."));
    snap.forEach(d => {
      const r = d.data(), row = el("div", "admin-row"), av = el("div", "avatar"), copy = el("div", "admin-copy"), actions = el("div", "admin-actions");
      paintAvatar(av, r.name || "Member", r.uid); copy.append(el("strong", "", r.name || "Member"), el("small", "", "Wants to join"));
      const yes = el("button", "mini-btn strong", "Accept"), no = el("button", "mini-btn", "Decline"); yes.type = no.type = "button";
      yes.onclick = async () => { yes.disabled = no.disabled = true; try { await groupsApi({ action: "reviewRequest", id: chat.communityId, uid: r.uid, accept: true }); toast(`${r.name || "Member"} joined.`); renderJoinRequests(chat); } catch (e) { toast(e.message); yes.disabled = no.disabled = false; } };
      no.onclick = async () => { yes.disabled = no.disabled = true; try { await groupsApi({ action: "reviewRequest", id: chat.communityId, uid: r.uid, accept: false }); renderJoinRequests(chat); } catch (e) { toast(e.message); yes.disabled = no.disabled = false; } };
      actions.append(yes, no); row.append(av, copy, actions); box.append(row);
    });
  } catch (e) { box.textContent = "Requests unavailable: " + e.message; }
}
function addMembersFlow(chat) {
  const overlay = el("div", "confirm-overlay"), card = el("div", "confirm-card pick-card");
  card.innerHTML = `<h3>Add members</h3><div id="am-list" class="pick-list"></div><div class="inline-form"><input id="am-email" class="field" type="email" placeholder="Add by email"><button id="am-email-add" class="mini-btn strong" type="button">Add</button></div><div id="am-chips" class="chip-row"></div><div class="confirm-actions"><button type="button" class="confirm-cancel">Cancel</button><button type="button" class="confirm-ok primary">Add</button></div>`;
  overlay.append(card); topHost().append(overlay);
  const chips = emailChips(card.querySelector("#am-email"), card.querySelector("#am-email-add"), card.querySelector("#am-chips"), () => {});
  contactChecklist(card.querySelector("#am-list"), chat.members, () => {});
  card.querySelector(".confirm-cancel").onclick = () => overlay.remove();
  card.querySelector(".confirm-ok").onclick = async () => {
    const uids = checkedUids(card.querySelector("#am-list")); if (!uids.length && !chips.emails.length) return toast("Choose someone to add.");
    try { const r = await groupsApi({ action: "addMembers", id: chat.id, uids, emails: chips.emails }); overlay.remove(); toast(r.notFound?.length ? `Added ${r.added}. No account for: ${r.notFound.join(", ")}` : `Added ${r.added}.`); } catch (e) { toast(e.message); }
  };
}

// ---- Communities tab ----
function communityRow(c, mine, pending) {
  const row = el("div", "community-row"), av = el("div", "avatar"), copy = el("div", "admin-copy"), actions = el("div", "row-actions");
  const count = (c.members || []).length;
  paintGroupAvatar(av, c);
  const strong = el("strong", "", c.name), small = el("small", "", `${count} member${count === 1 ? "" : "s"}${c.about ? " · " + c.about : ""}`);
  copy.append(strong, small); row.append(av, copy);
  if (mine) {
    if (c.ownerId === currentUser.uid) strong.append(el("span", "official-tag", "OWNER"));
    row.classList.add("tappable");
    row.addEventListener("click", () => { const ch = nextChat(c.chatId); if (!ch) return toast("The community chat is loading. Try again in a moment."); goToChats(); setTimeout(() => openChat(ch), 60); });
    const info = el("button", "icon-chip"); info.type = "button"; info.setAttribute("aria-label", "Community info"); info.innerHTML = svg("settings");
    info.addEventListener("click", e => { e.stopPropagation(); const ch = nextChat(c.chatId); if (!ch) return toast("Loading…"); openGroupInfo(ch); });
    actions.append(info);
  } else {
    const b = el("button", pending ? "mini-btn" : "mini-btn strong", pending ? "Requested" : "Join"); b.type = "button";
    b.addEventListener("click", async () => {
      b.disabled = true;
      try { if (pending) { await groupsApi({ action: "cancelRequest", id: c.id }); toast("Request cancelled."); } else { await groupsApi({ action: "requestJoin", id: c.id }); toast("Request sent. The owner will review it."); } loadCommunities(); }
      catch (e) { toast(e.message); b.disabled = false; }
    });
    actions.append(b);
  }
  row.append(actions); return row;
}
async function loadCommunities() {
  const feed = $("community-feed"); if (!feed || !currentUser) return;
  try {
    const snap = await getDocs(query(collection(db, "communities"), orderBy("createdAt", "desc"), limit(40)));
    const all = snap.docs.map(d => ({ id: d.id, ...d.data() })), mine = all.filter(c => (c.members || []).includes(currentUser.uid)), others = all.filter(c => !(c.members || []).includes(currentUser.uid));
    const pendingSet = new Set();
    await Promise.all(others.map(async c => { try { if ((await getDoc(doc(db, "communities", c.id, "requests", currentUser.uid))).exists()) pendingSet.add(c.id); } catch {} }));
    feed.innerHTML = "";
    if (mine.length) { feed.append(el("h3", "feed-title", "Your communities")); mine.forEach(c => feed.append(communityRow(c, true))); }
    feed.append(el("h3", "feed-title", "Discover"));
    if (!others.length) feed.append(el("p", "set-note", "Nothing to discover yet. Create the first community!"));
    others.forEach(c => feed.append(communityRow(c, false, pendingSet.has(c.id))));
  } catch (e) { toast("Communities unavailable: " + e.message); }
}
document.body.insertAdjacentHTML("beforeend", `
<dialog id="newcommunity-dialog" class="modal full-page">
  <div class="page-top"><button class="icon-btn" data-close="newcommunity-dialog" type="button" aria-label="Back">‹</button><span>New community</span><span class="page-top-spacer"></span></div>
  <div class="page-body">
    <div class="ng-photo-wrap"><div id="nc-avatar" class="profile-large-avatar">C</div><button id="nc-photo-btn" class="profile-photo-edit" type="button" aria-label="Community photo">${svg("camera")}</button><input id="nc-photo-input" type="file" accept="image/*" hidden></div>
    <section class="set-section"><h3>Community details</h3>
      <input id="community-name" class="field" maxlength="60" placeholder="Community name" autocomplete="off">
      <textarea id="community-about" class="field" maxlength="300" rows="3" placeholder="What is this community about?"></textarea></section>
    <button id="create-community" class="primary-btn full-width" type="button">Create community <span>→</span></button>
    <p class="set-note">Anyone can ask to join. You review and accept each request, and you can make other members admins.</p>
  </div>
</dialog>`);
let ncPhotoFile = null;
function openNewCommunity() {
  ncPhotoFile = null; $("community-name").value = ""; $("community-about").value = "";
  paintGroupAvatar($("nc-avatar"), { name: "Community" }); $("nc-avatar").textContent = "C"; openPage($("newcommunity-dialog"));
}
$("nc-photo-btn").addEventListener("click", () => $("nc-photo-input").click());
$("nc-photo-input").addEventListener("change", e => {
  const file = e.target.files?.[0]; e.target.value = ""; if (!file || !file.type.startsWith("image/")) return;
  ncPhotoFile = file; const av = $("nc-avatar"); av.style.backgroundImage = `url("${URL.createObjectURL(file)}")`; av.classList.add("has-photo"); av.textContent = "";
});
$("create-community").addEventListener("click", async () => {
  const name = $("community-name").value.trim(); if (!name) { toast("Enter a community name."); return $("community-name").focus(); }
  const button = $("create-community"); button.disabled = true;
  try {
    let photoURL = ""; if (ncPhotoFile) photoURL = await uploadMedia(`groups/${currentUser.uid}/${Date.now()}.jpg`, await squareJpeg(ncPhotoFile, 360), "image/jpeg");
    const result = await groupsApi({ action: "createCommunity", name, about: $("community-about").value.trim(), photoURL });
    closePage($("newcommunity-dialog")); toast("Community created."); loadCommunities();
  } catch (e) { toast(e.status ? e.message : "Could not create the community: " + uploadErrorMessage(e)); } finally { button.disabled = false; }
});


// ---- Group calls: every phone connects to every other phone (voice up to 6, video up to 4) ----
const GC_CAP = { audio: 6, video: 4 }, GC_BEAT_MS = 20000, GC_STALE_MS = 60000;
let gcall = null, gcWatchers = new Map(), gcCalls = new Map(), gcDismissed = new Set(), gcBanner = null, gcRingTimer = null;
const liveParticipants = d => (d.participants || []).filter(p => p === currentUser.uid || (d.beats?.[p] || 0) > Date.now() - GC_STALE_MS);
const linkRefOf = (callRef, from, to) => doc(collection(callRef, "links"), `${from}__${to}`);

async function findLiveGroupCall(chatId) {
  try {
    const snap = await getDocs(query(collection(db, "conversations", chatId, "groupCalls"), where("status", "==", "active")));
    return snap.docs.map(d => ({ id: d.id, ...d.data() })).find(c => liveParticipants(c).length > 0) || null;
  } catch { return null; }
}
const callBusy = () => !!(gcall || activeCallRef || incomingCallSnapshot || callStarting);
async function startGroupCall(chat, mode) {
  if (!chat?.isGroup) return;
  if (callBusy()) return toast("Finish your current call first.");
  if (rec) return toast("Finish your voice note first.");
  prepareAudioContext();
  try {
    const existing = await findLiveGroupCall(chat.id);
    if (existing) return joinGroupCall(chat, existing); // a call is already running here: join it
    const [, media] = await Promise.all([loadTurnConfiguration(), getMedia(mode)]);
    const callRef = doc(collection(db, "conversations", chat.id, "groupCalls")), now = Date.now();
    await setDoc(callRef, { mode: media.mode, startedBy: currentUser.uid, status: "active", participants: [currentUser.uid], beats: { [currentUser.uid]: now }, startedAt: now });
    beginGroupCall(chat, callRef, media, { mode: media.mode, startedAt: now }, false);
  } catch (error) { toast(error.message || "Could not start the call."); }
}
async function joinGroupCall(chat, callDoc) {
  if (callBusy()) return toast("Finish your current call first.");
  const cap = GC_CAP[callDoc.mode] || 6;
  if (liveParticipants(callDoc).length >= cap) return toast(`This call is full (${cap} people).`);
  prepareAudioContext(); stopGroupRing();
  try {
    const [, media] = await Promise.all([loadTurnConfiguration(), getMedia(callDoc.mode)]);
    await beginGroupCall(chat, doc(db, "conversations", chat.id, "groupCalls", callDoc.id), media, callDoc, true);
  } catch (error) { toast(error.message || "Could not join the call."); }
}
async function beginGroupCall(chat, callRef, media, callDoc, joining) {
  const me = currentUser.uid;
  gcall = { chat, callRef, mode: callDoc.mode || media.mode, local: media.stream, peers: new Map(), unsubs: [], startedAt: callDoc.startedAt || Date.now(), peak: 1, facing: "user", ended: false, speakerOff: false };
  showGroupCallUi();
  gcall.unsubs.push(onSnapshot(callRef, snap => onGroupCallDoc(snap.data()), () => {}));
  gcall.unsubs.push(onSnapshot(query(collection(callRef, "links"), where("to", "==", me)), snap => snap.docChanges().forEach(ch => { if (ch.type !== "removed") handleLinkDoc(ch.doc.data()); }), () => {}));
  if (joining) {
    try { await updateDoc(callRef, { participants: arrayUnion(me), [`beats.${me}`]: Date.now() }); }
    catch (error) { toast(error.code === "permission-denied" ? `This call is full (${GC_CAP[gcall.mode] || 6} people).` : "Could not join: " + error.message); return leaveGroupCall(true); }
  }
  gcall.beat = setInterval(() => updateDoc(callRef, { [`beats.${me}`]: Date.now() }).catch(() => {}), GC_BEAT_MS);
  gcall.clock = setInterval(updateGroupStatus, 1000); updateGroupStatus(); keepScreenAwake();
}
function onGroupCallDoc(data) {
  const g = gcall; if (!g || g.ended) return;
  if (!data || data.status === "ended") { toast("The call ended."); return leaveGroupCall(true); }
  const me = currentUser.uid, live = liveParticipants(data).filter(p => p !== me);
  g.peak = Math.max(g.peak, live.length + 1);
  if ((data.participants || []).includes(me)) live.forEach(uid => { if (!g.peers.has(uid) && me > uid) createOfferTo(uid); }); // the greater uid always makes the offer
  [...g.peers.keys()].forEach(uid => { if (!live.includes(uid)) dropPeer(uid); });
  g.live = live; renderGroupTiles(live); updateGroupStatus();
}
function makePeer(uid, role) {
  const g = gcall, me = currentUser.uid, pc = new RTCPeerConnection(rtcConfig);
  const p = { uid, pc, role, stream: new MediaStream(), queue: [], canSend: role === "answerer", remoteList: [], added: 0, offerSdp: "", connected: false, answered: false };
  const ref = () => role === "offerer" ? linkRefOf(g.callRef, me, uid) : linkRefOf(g.callRef, uid, me), field = role === "offerer" ? "fromCandidates" : "toCandidates";
  p.ref = ref; p.push = c => updateDoc(ref(), { [field]: arrayUnion(c) }).catch(() => {});
  g.local.getTracks().forEach(track => pc.addTrack(track, g.local));
  pc.ontrack = event => { if (!p.stream.getTracks().includes(event.track)) p.stream.addTrack(event.track); attachTile(uid); event.track.onunmute = () => attachTile(uid); };
  pc.onicecandidate = event => { if (!event.candidate) return; const c = JSON.parse(JSON.stringify(event.candidate.toJSON())); if (p.canSend) p.push(c); else p.queue.push(c); };
  pc.onconnectionstatechange = () => { p.connected = pc.connectionState === "connected"; setTileStatus(uid, pc.connectionState); updateGroupStatus(); };
  p.timer = setTimeout(() => { if (!p.connected) setTileStatus(uid, "failed"); }, 25000);
  g.peers.set(uid, p); return p;
}
async function processPeerCandidates(p) {
  if (!p.pc.remoteDescription) return;
  while (p.added < p.remoteList.length) { const c = p.remoteList[p.added++]; try { await p.pc.addIceCandidate(new RTCIceCandidate(c)); } catch {} }
}
async function createOfferTo(uid) {
  const g = gcall, p = makePeer(uid, "offerer");
  try {
    const offer = await p.pc.createOffer(); await p.pc.setLocalDescription(offer); p.offerSdp = offer.sdp;
    if (gcall !== g || g.peers.get(uid) !== p) return;
    await setDoc(p.ref(), { from: currentUser.uid, to: uid, offer: { type: offer.type, sdp: offer.sdp }, fromCandidates: [], toCandidates: [], createdAt: Date.now() });
    p.canSend = true; p.queue.splice(0).forEach(p.push);
    p.unsub = onSnapshot(p.ref(), async snap => {
      const d = snap.data(); if (!d || gcall !== g || g.peers.get(uid) !== p) return;
      p.remoteList = d.toCandidates || [];
      if (d.answer && !p.answered) { p.answered = true; try { await p.pc.setRemoteDescription(new RTCSessionDescription(d.answer)); } catch { return; } }
      await processPeerCandidates(p);
    }, () => {});
  } catch (error) { console.warn("Group call offer failed:", error); setTileStatus(uid, "failed"); }
}
async function handleLinkDoc(data) {
  const g = gcall; if (!g || g.ended || data.to !== currentUser.uid || !data.offer) return;
  const uid = data.from; let p = g.peers.get(uid);
  if (p && p.role === "answerer" && p.offerSdp === data.offer.sdp) { p.remoteList = data.fromCandidates || []; return processPeerCandidates(p); }
  if (p) dropPeer(uid, true); // they re-joined with a fresh offer
  p = makePeer(uid, "answerer"); p.offerSdp = data.offer.sdp; p.remoteList = data.fromCandidates || [];
  try {
    await p.pc.setRemoteDescription(new RTCSessionDescription(data.offer)); await processPeerCandidates(p);
    const answer = await p.pc.createAnswer(); await p.pc.setLocalDescription(answer);
    if (gcall !== g || g.peers.get(uid) !== p) return;
    await updateDoc(p.ref(), { answer: { type: answer.type, sdp: answer.sdp } });
  } catch (error) { console.warn("Group call answer failed:", error); setTileStatus(uid, "failed"); }
}
function dropPeer(uid, quiet) {
  const g = gcall, p = g?.peers.get(uid); if (!p) return;
  clearTimeout(p.timer); try { p.unsub?.(); } catch {}
  p.pc.ontrack = p.pc.onicecandidate = p.pc.onconnectionstatechange = null; try { p.pc.close(); } catch {}
  g.peers.delete(uid); if (!quiet) { $("gcall-grid")?.querySelector(`[data-uid="${CSS.escape(uid)}"]`)?.remove(); }
}

// ---- group call screen ----
function tileFor(uid, name, local) {
  const grid = $("gcall-grid"); let tile = grid.querySelector(`[data-uid="${CSS.escape(uid)}"]`);
  if (tile) return tile;
  tile = el("div", "gtile"); tile.dataset.uid = uid;
  const video = el("video"); video.autoplay = true; video.playsInline = true; video.muted = !!local; if (local) video.classList.add("mirror");
  const av = el("div", "avatar gt-avatar"), label = el("div", "gt-name", local ? "You" : name), status = el("div", "gt-status", local ? "" : "Connecting…");
  tile.append(video, av, label, status); grid.append(tile); paintAvatar(av, name, uid); return tile;
}
function renderGroupTiles(live) {
  const g = gcall; if (!g) return; const me = currentUser.uid, names = g.chat.memberNames || {};
  const mine = tileFor(me, currentProfile.displayName || "You", true); const lv = mine.querySelector("video"); if (lv.srcObject !== g.local) lv.srcObject = g.local;
  const hasVideo = g.local.getVideoTracks().length > 0; mine.classList.toggle("has-video", hasVideo && g.mode === "video");
  live.forEach(uid => { tileFor(uid, names[uid] || "Member", false); });
  const want = new Set([me, ...live]);
  $("gcall-grid").querySelectorAll(".gtile").forEach(t => { if (!want.has(t.dataset.uid)) t.remove(); });
  $("gcall-grid").dataset.count = String(want.size);
  $("gcall-overlay").classList.toggle("mode-video", g.mode === "video" && hasVideo);
}
function attachTile(uid) {
  const g = gcall, p = g?.peers.get(uid); if (!p) return; const tile = $("gcall-grid").querySelector(`[data-uid="${CSS.escape(uid)}"]`); if (!tile) return;
  const video = tile.querySelector("video"); if (video.srcObject !== p.stream) video.srcObject = p.stream; video.muted = g.speakerOff; video.play?.().catch(() => {});
  tile.classList.toggle("has-video", g.mode === "video" && p.stream.getVideoTracks().length > 0);
}
function setTileStatus(uid, state) {
  const tile = $("gcall-grid")?.querySelector(`[data-uid="${CSS.escape(uid)}"]`); if (!tile) return;
  const text = state === "connected" ? "" : state === "failed" || state === "disconnected" || state === "closed" ? "Can't connect" : "Connecting…";
  tile.querySelector(".gt-status").textContent = text;
}
function updateGroupStatus() {
  const g = gcall; if (!g) return;
  const connected = [...g.peers.values()].filter(p => p.connected).length, count = 1 + (g.live ? g.live.length : 0);
  const text = `${count} in call · ${fmtTime((Date.now() - g.startedAt) / 1000)}${connected < (count - 1) ? " · connecting…" : ""}`;
  const status = $("gcall-status"); if (status) status.textContent = text;
  $("gcall-title").textContent = g.chat.name || "Group call"; $("gcall-pill-name").textContent = g.chat.name || "Group call"; $("gcall-pill-status").textContent = `${count} · ${fmtTime((Date.now() - g.startedAt) / 1000)}`;
}
function showGroupCallUi() {
  const overlay = $("gcall-overlay"); overlay.classList.remove("hidden", "minimized"); $("gcall-pill").classList.add("hidden");
  $("gcall-grid").innerHTML = ""; $("gcall-mute").classList.remove("active"); $("gcall-cam").classList.remove("active"); $("gcall-speaker").classList.remove("active");
  setIcon($("gcall-mute").querySelector(".ico-slot"), "mic"); setIcon($("gcall-cam").querySelector(".ico-slot"), "video"); setIcon($("gcall-speaker").querySelector(".ico-slot"), "speaker");
  overlay.classList.toggle("is-video", gcall.mode === "video");
  try { history.pushState({ hermesCall: true }, ""); } catch {}
  renderGroupTiles([]);
}
function minimizeGroupCall() { $("gcall-overlay").classList.add("minimized"); $("gcall-pill").classList.remove("hidden"); updateGroupStatus(); }
function expandGroupCall() { $("gcall-overlay").classList.remove("minimized"); $("gcall-pill").classList.add("hidden"); }
async function leaveGroupCall(skipRemote) {
  const g = gcall; if (!g || g.ended) return; g.ended = true;
  clearInterval(g.beat); clearInterval(g.clock); g.unsubs.forEach(u => { try { u(); } catch {} });
  [...g.peers.keys()].forEach(uid => dropPeer(uid, true));
  g.local.getTracks().forEach(t => t.stop()); releaseScreen();
  $("gcall-overlay").classList.add("hidden"); $("gcall-overlay").classList.remove("minimized"); $("gcall-pill").classList.add("hidden"); $("gcall-grid").innerHTML = "";
  gcall = null;
  if (skipRemote === true && !g.chat) return;
  try {
    const me = currentUser.uid, snap = await getDoc(g.callRef), d = snap.data();
    const others = d ? liveParticipants({ ...d, participants: (d.participants || []).filter(p => p !== me) }).filter(p => p !== me) : [];
    const upd = { participants: arrayRemove(me), [`beats.${me}`]: deleteField() };
    const last = !others.length; if (last) { upd.status = "ended"; upd.endedAt = Date.now(); }
    if (d && d.status !== "ended") await updateDoc(g.callRef, upd);
    if (last && g.peak >= 2 && Date.now() - g.startedAt > 3000) {
      await addDoc(collection(db, "conversations", g.chat.id, "messages"), { type: "call", group: true, callMode: g.mode, callStatus: "completed", callDuration: Math.round((Date.now() - g.startedAt) / 1000), text: "", senderId: me, createdAt: serverTimestamp() });
      await setDoc(doc(db, "conversations", g.chat.id), { lastMessage: `Group ${g.mode === "video" ? "video" : "voice"} call`, updatedAt: serverTimestamp() }, { merge: true });
    }
  } catch (error) { console.warn("Leaving group call:", error); }
}
$("gcall-leave").addEventListener("click", () => leaveGroupCall());
$("gcall-min").addEventListener("click", minimizeGroupCall);
$("gcall-pill-open").addEventListener("click", expandGroupCall);
$("gcall-pill-end").addEventListener("click", () => leaveGroupCall());
$("gcall-mute").addEventListener("click", () => {
  const tracks = gcall?.local.getAudioTracks(); if (!tracks?.length) return; const on = !tracks[0].enabled; tracks.forEach(t => (t.enabled = on));
  $("gcall-mute").classList.toggle("active", !on); setIcon($("gcall-mute").querySelector(".ico-slot"), on ? "mic" : "mic-off");
});
$("gcall-cam").addEventListener("click", () => {
  const tracks = gcall?.local.getVideoTracks(); if (!tracks?.length) return; const on = !tracks[0].enabled; tracks.forEach(t => (t.enabled = on));
  $("gcall-cam").classList.toggle("active", !on); setIcon($("gcall-cam").querySelector(".ico-slot"), on ? "video" : "video-off");
});
$("gcall-speaker").addEventListener("click", () => {
  const g = gcall; if (!g) return; g.speakerOff = !g.speakerOff;
  $("gcall-grid").querySelectorAll(".gtile:not(.local) video").forEach(v => { if (v.srcObject !== g.local) v.muted = g.speakerOff; });
  $("gcall-speaker").classList.toggle("active", g.speakerOff); setIcon($("gcall-speaker").querySelector(".ico-slot"), g.speakerOff ? "speaker-off" : "speaker");
});
$("gcall-flip").addEventListener("click", async () => {
  const g = gcall, old = g?.local.getVideoTracks()[0]; if (!old) return; const next = g.facing === "user" ? "environment" : "user";
  try {
    const fresh = (await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: next }, width: { ideal: 640 }, height: { ideal: 480 } } })).getVideoTracks()[0];
    for (const p of g.peers.values()) { const sender = p.pc.getSenders().find(s => s.track?.kind === "video"); if (sender) await sender.replaceTrack(fresh); }
    g.local.removeTrack(old); old.stop(); g.local.addTrack(fresh); g.facing = next;
    const mine = $("gcall-grid").querySelector(`[data-uid="${CSS.escape(currentUser.uid)}"] video`); if (mine) { mine.srcObject = g.local; mine.classList.toggle("mirror", next === "user"); }
  } catch { toast("Could not switch camera."); }
});
window.addEventListener("pagehide", () => { const g = gcall; if (g) { try { updateDoc(g.callRef, { participants: arrayRemove(currentUser.uid) }); } catch {} } });

// ---- "Join call" banner for group calls that are running ----
function stopGroupRing() { clearTimeout(gcRingTimer); gcRingTimer = null; stopRing(); }
function refreshGcBanner() {
  const banner = $("gcall-banner"); if (!banner) return;
  let pick = null;
  if (currentUser && !callBusy()) {
    for (const [chatId, calls] of gcCalls) {
      const c = calls.find(x => !(x.participants || []).includes(currentUser.uid) && liveParticipants(x).length > 0 && !gcDismissed.has(x.id));
      if (c) { pick = { chatId, call: c }; break; }
    }
  }
  if (!pick) { banner.classList.add("hidden"); if (gcBanner) { gcBanner = null; stopGroupRing(); } return; }
  const chat = nextChat(pick.chatId); if (!chat) return;
  const isNew = !gcBanner || gcBanner.callId !== pick.call.id; gcBanner = { chatId: pick.chatId, callId: pick.call.id, call: pick.call };
  $("gb-title").textContent = `${chat.name || "Group"} · ${pick.call.mode === "video" ? "Video" : "Voice"} call`;
  $("gb-sub").textContent = `${liveParticipants(pick.call).length} in the call`;
  banner.classList.remove("hidden");
  if (isNew && localStorage.getItem("hermes-ringtone") !== "0") { prepareAudioContext(); startRing("incoming"); clearTimeout(gcRingTimer); gcRingTimer = setTimeout(stopRing, 20000); }
}
$("gb-join").addEventListener("click", () => { const b = gcBanner; if (!b) return; const chat = nextChat(b.chatId); stopGroupRing(); $("gcall-banner").classList.add("hidden"); if (chat) joinGroupCall(chat, b.call); });
$("gb-dismiss").addEventListener("click", () => { if (gcBanner) gcDismissed.add(gcBanner.callId); stopGroupRing(); refreshGcBanner(); });
setInterval(refreshGcBanner, 15000);
function syncGroupCallWatchers() {
  if (!currentUser) return;
  const ids = new Set(conversations.filter(c => c.isGroup).map(c => c.id));
  gcWatchers.forEach((unsub, id) => { if (!ids.has(id)) { try { unsub(); } catch {} gcWatchers.delete(id); gcCalls.delete(id); } });
  ids.forEach(id => {
    if (gcWatchers.has(id)) return;
    gcWatchers.set(id, onSnapshot(query(collection(db, "conversations", id, "groupCalls"), where("status", "==", "active")),
      snap => { gcCalls.set(id, snap.docs.map(d => ({ id: d.id, ...d.data() }))); refreshGcBanner(); }, () => {}));
  });
}

// =====================================================================
// UPDATES (status): photos, videos and text posters that disappear after 24 hours
// Visible only to the people you chat with (a `viewers` list stored on each update, enforced by firestore.rules).
// =====================================================================
const STATUS_BGS = [["#0f6a46", "#062a1d"], ["#7a3cff", "#2a0f6b"], ["#e5484d", "#7a1020"], ["#d99a1f", "#6b4208"], ["#1b8ea6", "#08313b"], ["#c2417b", "#4b0f2d"], ["#475569", "#0f172a"], ["#2f9e44", "#0b3d17"]];
const SEEN_KEY = "hermes-seen-status", STATUS_TTL = 24 * 3600 * 1000, STATUS_MAX_BYTES = 50 * 1024 * 1024, STATUS_MAX_VIDEO_SECONDS = 120;
const seenSet = () => { try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || "[]")); } catch { return new Set(); } };
const markSeen = id => { const s = seenSet(); s.add(id); try { localStorage.setItem(SEEN_KEY, JSON.stringify([...s].slice(-500))); } catch {} };
function timeAgo(ms) { const m = Math.round((Date.now() - ms) / 60000); if (m < 1) return "Just now"; if (m < 60) return `${m} min ago`; const h = Math.round(m / 60); return h < 24 ? `${h} h ago` : "Yesterday"; }
Object.assign(ICONS, { pencil2: '<path d="M4 20h4L19 9a2.800 2.800 0 0 0-4-4L4 16z"/>', cam2: '<path d="M4 7.500h3L8.600 5h6.800L17 7.500h3V19H4z"/><circle cx="12" cy="13" r="3.500"/>', text2: '<path d="M5 6h14M12 6v13M9 19h6"/>', eye: '<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="3"/>' });

let statusGroups = [], viewerKey = "";
async function syncStatusViewers() {
  const uids = myContacts().map(c => c.uid).slice(0, 500), key = currentUser.uid + uids.join();
  if (!uids.length || key === viewerKey) return; viewerKey = key;
  try {
    const mine = await getDocs(query(collection(db, "statuses"), where("uid", "==", currentUser.uid)));
    await Promise.all(mine.docs.filter(d => d.data().expiresAtMs > Date.now() && uids.some(u => !(d.data().viewers || []).includes(u))).map(d => updateDoc(d.ref, { viewers: uids })));
  } catch (e) { viewerKey = ""; console.warn("Update viewers", e); }
}
async function loadStatuses() {
  const list = $("status-feed"); if (!list || !currentUser) return;
  try {
    const [mine, others] = await Promise.all([
      getDocs(query(collection(db, "statuses"), where("uid", "==", currentUser.uid))),
      getDocs(query(collection(db, "statuses"), where("viewers", "array-contains", currentUser.uid)))
    ]);
    const byId = new Map(); [mine, others].forEach(snap => snap.forEach(d => { const v = d.data(); if (Number(v.expiresAtMs) > Date.now()) byId.set(d.id, { id: d.id, ...v }); }));
    const groups = new Map();
    [...byId.values()].sort((a, b) => a.createdAtMs - b.createdAtMs).forEach(it => { if (!groups.has(it.uid)) groups.set(it.uid, { uid: it.uid, name: nameOf(it.uid, it.name || "Hermes member"), items: [] }); groups.get(it.uid).items.push(it); });
    statusGroups = [...groups.values()]; renderStatusList(groups.get(currentUser.uid));
  } catch (e) { toast("Updates unavailable: " + e.message); }
}
let postingItem = null;
function statusThumb(item) {
  const av = el("div", "avatar status-thumb");
  if (item.kind === "text") { const c = STATUS_BGS[item.bg || 0]; av.style.background = `linear-gradient(160deg,${c[0]},${c[1]})`; av.append(el("span", "", (item.text || "").slice(0, 24))); }
  else if (item.kind === "video") { const v = el("video"); v.muted = true; v.playsInline = true; v.preload = "metadata"; v.src = item.mediaUrl + "#t=0.1"; av.append(v); }
  else { const img = el("img"); img.alt = ""; img.src = item.mediaUrl; av.append(img); }
  return av;
}
function statusRow(group, mine) {
  const seen = seenSet(), unseen = !mine && group.items.some(i => !seen.has(i.id));
  const row = el("div", "status-row tappable"), ring = el("div", "ring" + (mine ? " mine" : unseen ? " unseen" : " seen")), av = el("div", "avatar"), copy = el("div", "admin-copy");
  const shown = mine && (postingItem || group.items[group.items.length - 1]);
  if (shown) ring.append(statusThumb(shown)); else { ring.append(av); paintAvatar(av, group.name, group.uid); }
  const latest = group.items.length ? group.items[group.items.length - 1].createdAtMs : 0;
  copy.append(el("strong", "", mine ? "My status" : group.name), el("small", "", group.items.length ? `${group.items.length} update${group.items.length === 1 ? "" : "s"} · ${timeAgo(latest)}` : "Tap to add a status update"));
  row.append(ring, copy);
  if (mine) { const add = el("button", "icon-chip", ""); add.type = "button"; add.innerHTML = svg("plus"); add.setAttribute("aria-label", "Add status"); add.addEventListener("click", e => { e.stopPropagation(); openStatusAdd(); }); row.append(add); }
  row.addEventListener("click", () => { if (group.items.length) openStatusViewer(group, firstUnseenIndex(group, mine)); else openStatusAdd(); });
  return row;
}
const firstUnseenIndex = (group, mine) => { if (mine) return 0; const seen = seenSet(), i = group.items.findIndex(x => !seen.has(x.id)); return i < 0 ? 0 : i; };
function renderStatusList(mine) {
  const list = $("status-feed"); list.innerHTML = "";
  list.append(statusRow(mine || { uid: currentUser.uid, name: currentProfile.displayName || "Me", items: [] }, true));
  const others = statusGroups.filter(g => g.uid !== currentUser.uid), seen = seenSet();
  const rank = g => (g.items.some(i => !seen.has(i.id)) ? 0 : 1);
  others.sort((a, b) => rank(a) - rank(b) || b.items[b.items.length - 1].createdAtMs - a.items[a.items.length - 1].createdAtMs);
  list.append(el("h3", "feed-title", "Recent updates"));
  if (!others.length) list.append(el("p", "set-note", "No updates from your contacts yet. When people you chat with post, they show up here for 24 hours."));
  others.forEach(g => list.append(statusRow(g, false)));
}

// ---- add an update ----
document.body.insertAdjacentHTML("beforeend", `
<input id="status-file" type="file" accept="image/*,video/*" hidden><input id="status-camera" type="file" accept="image/*" capture="environment" hidden>
<dialog id="status-compose" class="modal full-page status-compose">
  <div class="sc-top"><button class="icon-btn" id="sc-close" type="button" aria-label="Cancel">×</button><div id="sc-colors" class="sc-colors hidden"></div></div>
  <div id="sc-stage" class="sc-stage"></div>
  <div class="sc-bottom"><input id="sc-caption" class="sc-caption" maxlength="300" placeholder="Add a caption…" autocomplete="off"><button id="sc-send" class="sc-send" type="button" aria-label="Share update">${svg("send")}</button></div>
</dialog>
<div id="status-viewer" class="status-viewer hidden">
  <div class="sv-bars" id="sv-bars"></div>
  <div class="sv-head"><button id="sv-close" class="sv-btn" type="button" aria-label="Back">←</button><div id="sv-avatar" class="avatar"></div><div class="sv-who"><strong id="sv-name"></strong><small id="sv-time"></small></div><button id="sv-more" class="sv-btn" type="button" aria-label="More">⋮</button><button id="sv-delete" class="hidden" type="button"></button></div>
  <div id="sv-stage" class="sv-stage"></div>
  <div id="sv-caption" class="sv-caption"></div>
  <div id="sv-foot" class="sv-foot hidden"><span>${svg("eye")}</span><b id="sv-views">0</b> views</div>
  <form id="sv-bar" class="sv-actions"><div class="sv-reply"><input id="sv-input" placeholder="Reply" autocomplete="off" maxlength="1000"><button type="button" data-e="👍">👍</button><button type="button" data-e="🙏">🙏</button></div><button type="button" class="sv-round" id="sv-share" aria-label="Reshare">⇄</button><button type="button" class="sv-round" id="sv-like" aria-label="Like">♡</button></form>
  <div class="sv-tap prev" id="sv-prev"></div><div class="sv-tap next" id="sv-next"></div>
</div>`);
function openStatusAdd() {
  const overlay = el("div", "confirm-overlay"), card = el("div", "confirm-card add-card");
  card.innerHTML = `<h3>New update</h3><p>Visible to the people you chat with for 24 hours.</p>
    <button type="button" class="add-opt" data-k="file"><span>${svg("image")}</span><div><strong>Photo or video</strong><small>From your gallery</small></div></button>
    <button type="button" class="add-opt" data-k="camera"><span>${svg("cam2")}</span><div><strong>Camera</strong><small>Take a photo</small></div></button>
    <button type="button" class="add-opt" data-k="text"><span>${svg("text2")}</span><div><strong>Text poster</strong><small>Words on a colour background</small></div></button>
    <div class="confirm-actions"><button type="button" class="confirm-cancel">Cancel</button></div>`;
  overlay.append(card); topHost().append(overlay);
  card.querySelector(".confirm-cancel").onclick = () => overlay.remove(); overlay.addEventListener("click", e => { if (e.target === overlay) overlay.remove(); });
  card.querySelectorAll(".add-opt").forEach(b => b.addEventListener("click", () => { overlay.remove(); const k = b.dataset.k; if (k === "file") $("status-file").click(); else if (k === "camera") $("status-camera").click(); else openStatusCompose({ text: true }); }));
}
["status-file", "status-camera"].forEach(id => $(id).addEventListener("change", async e => {
  const file = e.target.files?.[0]; e.target.value = ""; if (!file) return;
  if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) return toast("Choose a photo or a video.");
  if (file.size > STATUS_MAX_BYTES * (file.type.startsWith("image/") ? 2 : 1)) return toast(file.type.startsWith("video/") ? `That video is ${Math.ceil(file.size / 1048576)} MB. The limit is 50 MB. Trim it or record at 720p or 480p.` : "That photo is too large.");
  if (file.type.startsWith("video/")) { const secs = await videoSeconds(file); if (secs > STATUS_MAX_VIDEO_SECONDS + 1) return toast("Videos can be up to 2 minutes."); }
  openStatusCompose({ file });
}));
function videoSeconds(file) { return new Promise(resolve => { const v = document.createElement("video"); v.preload = "metadata"; v.onloadedmetadata = () => { URL.revokeObjectURL(v.src); resolve(v.duration || 0); }; v.onerror = () => resolve(0); v.src = URL.createObjectURL(file); }); }
async function resizeImage(file, max = 1440) {
  let bmp; try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("That image could not be read.")); i.src = URL.createObjectURL(file); }); }
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas"); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error("Could not process the photo."))), "image/jpeg", 0.85));
}
let composeState = null;
function openStatusCompose(opts) {
  composeState = { file: opts.file || null, text: !!opts.text, bg: 0, url: null }; const stage = $("sc-stage"); stage.innerHTML = ""; stage.style.background = "#000"; $("sc-caption").value = "";
  $("sc-colors").classList.toggle("hidden", !opts.text); $("sc-caption").classList.toggle("hidden", !!opts.text);
  if (opts.text) {
    const area = el("textarea", "sc-text"); area.maxLength = 220; area.placeholder = "Type an update"; area.id = "sc-text"; stage.append(area); applyBg(0);
    const row = $("sc-colors"); row.innerHTML = ""; STATUS_BGS.forEach((c, i) => { const b = el("button", "sc-dot"); b.type = "button"; b.style.background = `linear-gradient(135deg,${c[0]},${c[1]})`; b.setAttribute("aria-label", "Colour " + (i + 1)); b.addEventListener("click", () => applyBg(i)); row.append(b); });
    setTimeout(() => area.focus(), 250);
  } else {
    composeState.url = URL.createObjectURL(opts.file);
    if (opts.file.type.startsWith("video/")) { const v = el("video", "sc-media"); v.src = composeState.url; v.controls = true; v.playsInline = true; v.muted = true; v.autoplay = true; v.loop = true; stage.append(v); }
    else { const img = el("img", "sc-media"); img.src = composeState.url; img.alt = "Preview"; stage.append(img); }
  }
  openPage($("status-compose"));
}
function applyBg(i) { composeState.bg = i; const c = STATUS_BGS[i]; $("sc-stage").style.background = `linear-gradient(160deg,${c[0]},${c[1]})`; }
$("sc-close").addEventListener("click", () => closePage($("status-compose")));
// Post straight away: the composer closes at once and the upload carries on behind it.
$("sc-send").addEventListener("click", () => {
  if (!composeState) return;
  let job;
  if (composeState.text) {
    const text = ($("sc-text").value || "").trim(); if (!text) return toast("Type something first.");
    job = { kind: "text", text, bg: composeState.bg };
  } else {
    const file = composeState.file;
    job = { kind: file.type.startsWith("video/") ? "video" : "image", file, caption: $("sc-caption").value.trim() };
  }
  closePage($("status-compose"));
  publishStatus(job);
});
async function publishStatus(job) {
  const me = currentUser.uid, now = Date.now(), { file, ...fields } = job, isVideo = job.kind === "video";
  const local = file ? URL.createObjectURL(file) : "";
  postingItem = { ...fields, mediaUrl: local };
  document.querySelector("#status-feed .ring.mine .avatar")?.replaceWith(statusThumb(postingItem));
  const busy = el("div", "send-card"); busy.append(el("span", "", isVideo ? "Posting video… keep Hermes open." : "Posting…")); pendingTray().append(busy);
  try {
    if (file) {
      const blob = isVideo ? file : await resizeImage(file, 1280), type = isVideo ? file.type : "image/jpeg", ext = isVideo ? (file.type.includes("quicktime") ? "mov" : file.type.split("/")[1].split(";")[0] || "mp4") : "jpg";
      fields.mediaUrl = await uploadMedia(`status/${me}/${now}.${ext}`, blob, type);
    }
    const viewers = myContacts().map(c => c.uid);
    await addDoc(collection(db, "statuses"), { ...fields, uid: me, name: currentProfile.displayName || currentUser.displayName || "Hermes member", createdAt: serverTimestamp(), createdAtMs: now, expiresAtMs: now + STATUS_TTL, viewers });
    busy.remove(); toast(viewers.length ? "Update posted." : "Posted. Start a chat with someone so they can see your updates.");
  } catch (e) {
    const retry = el("button", "mini-btn strong", "Retry"), drop = el("button", "mini-btn", "Discard");
    retry.onclick = () => { busy.remove(); publishStatus(job); }; drop.onclick = () => busy.remove();
    busy.firstChild.textContent = "Not posted. " + (e.code === "permission-denied" ? "Publish the updated firestore.rules." : uploadErrorMessage(e));
    busy.append(retry, drop);
  } finally {
    postingItem = null; await loadStatuses(); if (local) URL.revokeObjectURL(local);
  }
}

// ---- viewer (tap right/left, hold to pause) ----
let sv = null;
function openStatusViewer(group, index = 0) {
  closeStatusViewer(); sv = { group, i: Math.min(index, group.items.length - 1), timer: null, t0: 0, dur: 5000, elapsed: 0, paused: false };
  $("status-viewer").classList.remove("hidden"); try { history.pushState({ hermesPage: true }, ""); } catch {} showStatusItem();
}
function closeStatusViewer() { if (!sv) return; clearInterval(sv.timer); sv = null; $("status-viewer").classList.add("hidden"); $("sv-stage").innerHTML = ""; if ($("status-feed")) loadStatuses(); }
function showStatusItem() {
  if (!sv) return; clearInterval(sv.timer); const g = sv.group, item = g.items[sv.i], mine = g.uid === currentUser.uid;
  const bars = $("sv-bars"); bars.innerHTML = ""; g.items.forEach((_, n) => { const b = el("div", "sv-bar"), f = el("i"); f.style.width = n < sv.i ? "100%" : "0"; b.append(f); bars.append(b); });
  $("sv-name").textContent = mine ? "My status" : g.name; $("sv-time").textContent = timeAgo(item.createdAtMs) + (item.reshared ? " • ⇄ Reshared" : "");
  $("sv-bar").classList.toggle("hidden", mine); $("sv-input").value = ""; $("sv-like").textContent = "♡"; paintAvatar($("sv-avatar"), g.name, g.uid);
  $("sv-caption").textContent = item.kind === "text" ? "" : (item.caption || ""); $("sv-delete").classList.toggle("hidden", !mine); $("sv-foot").classList.toggle("hidden", !mine);
  const stage = $("sv-stage"); stage.innerHTML = ""; stage.style.background = "#000"; sv.dur = 5000; sv.elapsed = 0; sv.paused = false; let video = null;
  if (item.kind === "text") { const c = STATUS_BGS[item.bg || 0]; stage.style.background = `linear-gradient(160deg,${c[0]},${c[1]})`; stage.append(el("div", "sv-text", item.text || "")); }
  else if (item.kind === "video") { video = el("video", "sv-media"); video.src = item.mediaUrl; video.playsInline = true; video.autoplay = true; video.onloadedmetadata = () => { if (sv && video.duration) sv.dur = Math.min(video.duration, STATUS_MAX_VIDEO_SECONDS) * 1000; }; stage.append(video); video.play?.().catch(() => { video.muted = true; video.play?.().catch(() => {}); }); }
  else { const img = el("img", "sv-media"); img.src = item.mediaUrl; img.alt = "Update"; stage.append(img); }
  sv.video = video; sv.t0 = Date.now();
  sv.timer = setInterval(() => {
    if (!sv || sv.paused) return; sv.elapsed += 50; const pct = Math.min(100, (sv.elapsed / sv.dur) * 100), fill = $("sv-bars").children[sv.i]?.firstChild; if (fill) fill.style.width = pct + "%";
    if (sv.elapsed >= sv.dur) nextStatusItem();
  }, 50);
  if (!seenSet().has(item.id)) { markSeen(item.id); if (!mine) setDoc(doc(db, "statuses", item.id, "views", currentUser.uid), { uid: currentUser.uid, name: currentProfile.displayName || "Member", at: serverTimestamp() }).catch(() => {}); }
  if (mine) getDocs(collection(db, "statuses", item.id, "views")).then(s => { if (sv && sv.group.items[sv.i]?.id === item.id) $("sv-views").textContent = String(s.size); }).catch(() => {});
}
function nextStatusItem() { if (!sv) return; if (sv.i < sv.group.items.length - 1) { sv.i++; showStatusItem(); } else closeStatusViewer(); }
function prevStatusItem() { if (!sv) return; if (sv.i > 0) { sv.i--; showStatusItem(); } else { sv.elapsed = 0; showStatusItem(); } }
const svPause = on => { if (!sv) return; sv.paused = on; const v = $("sv-stage").querySelector("video"); if (on) v?.pause(); else v?.play().catch(() => {}); };
async function svSend(text) {
  if (!sv) return false;
  const uid = sv.group.uid, item = sv.group.items[sv.i];
  const chat = conversations.find(c => !c.isGroup && !c.adminChat && c.members.includes(uid));
  if (!chat) { toast("Start a chat with them first."); return false; }
  try {
    const quote = "Update: " + (item.caption || item.text || (item.kind === "video" ? "Video" : "Photo")).slice(0, 80);
    const ref = await addDoc(collection(db, "conversations", chat.id, "messages"), { text: "", enc: await E2E.seal(chat, { text, replyText: quote }), senderId: currentUser.uid, createdAt: serverTimestamp(), ...expiryFields(chat) });
    requestServerNotification("message", { conversationId: chat.id, messageId: ref.id });
    await setDoc(doc(db, "conversations", chat.id), { lastMessage: "Message", updatedAt: serverTimestamp() }, { merge: true });
    toast("Sent."); return true;
  } catch (e) { toast("Not sent: " + e.message); return false; }
}
$("sv-bar").addEventListener("submit", async e => { e.preventDefault(); const t = $("sv-input").value.trim(); if (t && await svSend(t)) { $("sv-input").value = ""; $("sv-input").blur(); } });
$("sv-input").addEventListener("focus", () => svPause(true)); $("sv-input").addEventListener("blur", () => svPause(false));
$("sv-bar").querySelectorAll("[data-e]").forEach(b => b.addEventListener("click", () => svSend(b.dataset.e)));
$("sv-like").addEventListener("click", async () => { if ($("sv-like").textContent === "♡" && await svSend("❤️")) $("sv-like").textContent = "❤️"; });
$("sv-share").addEventListener("click", async () => {
  if (!sv) return; const item = sv.group.items[sv.i]; svPause(true);
  if (await askConfirm("Reshare this update?", "Your contacts will see it until the original expires.", "Reshare")) {
    try {
      const { id, ...copy } = item;
      await addDoc(collection(db, "statuses"), { ...copy, uid: currentUser.uid, name: currentProfile.displayName || "Hermes member", reshared: true, createdAt: serverTimestamp(), createdAtMs: Date.now(), viewers: myContacts().map(c => c.uid) });
      toast("Reshared.");
    } catch (e) { toast("Could not reshare: " + e.message); }
  }
  svPause(false);
});
$("sv-more").addEventListener("click", () => {
  if (!sv) return;
  if (sv.group.uid === currentUser.uid) return $("sv-delete").click();
  const chat = conversations.find(c => !c.isGroup && c.members.includes(sv.group.uid));
  if (chat) { closeStatusViewer(); openChatWhenReady(chat.id); } else toast("No chat with them yet.");
});
// Right side: one tap does nothing, two quick taps skip forward. It never closes the status.
let lastNextTap = 0;
$("sv-next").addEventListener("click", () => {
  const now = Date.now(); if (!sv || now - lastNextTap > 350) { lastNextTap = now; return; }
  lastNextTap = 0;
  if (sv.video && sv.dur - sv.elapsed > 5500) { sv.video.currentTime += 5; sv.elapsed += 5000; }
  else if (sv.i < sv.group.items.length - 1) nextStatusItem();
}); $("sv-prev").addEventListener("click", prevStatusItem); $("sv-close").addEventListener("click", closeStatusViewer);
["sv-next", "sv-prev"].forEach(id => { const n = $(id); n.addEventListener("pointerdown", () => { if (sv) { sv.paused = true; sv.video?.pause?.(); } }); ["pointerup", "pointercancel", "pointerleave"].forEach(t => n.addEventListener(t, () => { if (sv) { sv.paused = false; sv.video?.play?.().catch(() => {}); } })); });
$("sv-delete").addEventListener("click", async () => {
  if (!sv) return; const item = sv.group.items[sv.i]; sv.paused = true;
  if (!(await askConfirm("Delete this update?", "It will be removed for everyone.", "Delete"))) { if (sv) sv.paused = false; return; }
  try { await deleteDoc(doc(db, "statuses", item.id)); sv.group.items.splice(sv.i, 1); if (!sv.group.items.length) closeStatusViewer(); else { if (sv.i >= sv.group.items.length) sv.i = sv.group.items.length - 1; showStatusItem(); } toast("Deleted."); }
  catch (e) { toast("Could not delete: " + e.message); if (sv) sv.paused = false; }
});

// Some phones scroll the page when the keyboard opens, which pushed the chat header up. Pin it back.
if (window.visualViewport) { const reset = () => { if (document.body.classList.contains("chat-open") && (window.scrollY || document.documentElement.scrollTop)) window.scrollTo(0, 0); }; window.visualViewport.addEventListener("scroll", reset); window.visualViewport.addEventListener("resize", reset); }

// =====================================================================
// UNREAD COUNTS, DISAPPEARING MESSAGES, CHAT WALLPAPERS, CHAT MENU
// =====================================================================
Object.assign(ICONS, { dots: '<circle cx="12" cy="5.500" r="1.600" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.600" fill="currentColor" stroke="none"/><circle cx="12" cy="18.500" r="1.600" fill="currentColor" stroke="none"/>', timer: '<circle cx="12" cy="13" r="7.500"/><path d="M12 9v4l2.500 1.500M9.500 3h5"/>', crown: '<path d="M3 17.500 4.200 8l4.300 3.800L12 5l3.500 6.800L19.800 8 21 17.500z"/>' });

// ---- unread message counts (per chat and on the Chats tab) ----
const readAt = new Map(), unreadMsgs = new Map(), unreadSubs = new Map(), readWriteAt = new Map(); let readsLoaded = null;
function loadReads() {
  if (!readsLoaded) readsLoaded = getDocs(collection(db, "users", currentUser.uid, "reads")).then(s => s.forEach(d => readAt.set(d.id, Number(d.data().at) || 0))).catch(() => {});
  return readsLoaded;
}
function markRead(id) {
  const t = Date.now(); readAt.set(id, t); unreadMsgs.set(id, 0); renderUnreadBadges();
  if (t - (readWriteAt.get(id) || 0) > 2500) { readWriteAt.set(id, t); setDoc(doc(db, "users", currentUser.uid, "reads", id), { at: t }).catch(() => {}); }
}
function subscribeUnread(id) {
  const since = readAt.get(id); if (!since) return;
  const cur = unreadSubs.get(id); if (cur && cur.since === since) return; cur?.unsub();
  const me = currentUser.uid;
  const unsub = onSnapshot(query(collection(db, "conversations", id, "messages"), where("createdAt", ">", new Date(since))), snap => {
    let n = 0; const now = Date.now();
    snap.forEach(d => { const m = d.data(); if (m.senderId !== me && m.type !== "system" && m.type !== "call" && !m.deleted && !(m.expiresAtMs && m.expiresAtMs <= now)) n++; });
    if (activeChat?.id === id && !document.hidden) { if (n) markRead(id); n = 0; }
    unreadMsgs.set(id, n); renderUnreadBadges();
  }, () => {});
  unreadSubs.set(id, { unsub, since });
}
async function syncUnreadWatchers() {
  if (!currentUser) return; await loadReads();
  const ids = new Set(conversations.map(c => c.id));
  unreadSubs.forEach((v, id) => { if (!ids.has(id)) { v.unsub(); unreadSubs.delete(id); unreadMsgs.delete(id); } });
  ids.forEach(id => {
    if (!readAt.has(id)) { const t = Date.now() - 2 * 60000; readAt.set(id, t); setDoc(doc(db, "users", currentUser.uid, "reads", id), { at: t }).catch(() => {}); }
    subscribeUnread(id);
  });
}
function renderUnreadBadges() {
  let total = 0; unreadMsgs.forEach(n => (total += n));
  const tab = $("chat-count"); if (tab) tab.textContent = total ? (total > 99 ? "99+" : String(total)) : "";
  document.querySelectorAll(".chat-row[data-id]").forEach(row => {
    const n = unreadMsgs.get(row.dataset.id) || 0; let badge = row.querySelector(".unread-badge");
    if (n) { if (!badge) { badge = el("span", "unread-badge"); row.append(badge); } badge.textContent = n > 99 ? "99+" : String(n); } else badge?.remove();
    row.classList.toggle("has-unread", n > 0);
  });
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && activeChat) markRead(activeChat.id); });

// ---- disappearing messages ----
const DISAPPEAR_OPTIONS = [[0, "Off"], [3600000, "1 hour"], [86400000, "24 hours"], [604800000, "7 days"], [2592000000, "30 days"]];
const expiryFields = chat => (chat && chat.disappearAfterMs > 0 ? { expiresAtMs: Date.now() + chat.disappearAfterMs } : {});
const isExpired = m => !!(m && m.expiresAtMs && m.expiresAtMs <= Date.now());
const disappearLabel = ms => (DISAPPEAR_OPTIONS.find(o => o[0] === ms) || [0, ""])[1];
function updateChatExtras(chat) {
  const sub = $("chat-sub"); if (!sub || !chat) return;
  const base = chat.isGroup ? `${chat.communityId ? "Community" : "Group"} · ${chat.members.length} members` : (chat.adminChat && !isAdminUser() ? "Official support" : "Hermes member");
  sub.textContent = base + (chat.disappearAfterMs > 0 ? ` · ⏱ ${disappearLabel(chat.disappearAfterMs)}` : "");
}
function openDisappearSheet(chat) {
  const overlay = el("div", "confirm-overlay"), card = el("div", "confirm-card dis-card"); let pick = chat.disappearAfterMs || 0;
  card.innerHTML = `<h3>Disappearing messages</h3><p>New messages in this chat disappear after the time you choose. Messages already sent are not changed.${chat.isGroup && !iAmAdmin(chat) ? " Only admins can change this." : ""}</p><div class="dis-list"></div><div class="confirm-actions"><button type="button" class="confirm-cancel">Cancel</button><button type="button" class="confirm-ok primary">Save</button></div>`;
  const list = card.querySelector(".dis-list");
  DISAPPEAR_OPTIONS.forEach(([ms, label]) => { const row = el("label", "dis-row"), radio = el("input"); radio.type = "radio"; radio.name = "dis"; radio.checked = ms === pick; radio.addEventListener("change", () => (pick = ms)); row.append(el("span", "", label), radio); list.append(row); });
  overlay.append(card); topHost().append(overlay);
  card.querySelector(".confirm-cancel").onclick = () => overlay.remove(); overlay.addEventListener("click", e => { if (e.target === overlay) overlay.remove(); });
  card.querySelector(".confirm-ok").onclick = async () => {
    try {
      if (chat.isGroup) await groupsApi({ action: "setDisappearing", id: chat.id, ms: pick });
      else {
        await updateDoc(doc(db, "conversations", chat.id), { disappearAfterMs: pick, ...(pick ? { hasDisappearing: true } : {}) });
        const who = currentProfile.displayName || "Someone";
        await addDoc(collection(db, "conversations", chat.id, "messages"), { type: "system", text: pick ? `${who} turned on disappearing messages (${disappearLabel(pick)})` : `${who} turned off disappearing messages`, senderId: currentUser.uid, createdAt: serverTimestamp() });
      }
      overlay.remove(); toast(pick ? `Messages will disappear after ${disappearLabel(pick)}.` : "Disappearing messages are off.");
    } catch (error) { toast(error.status ? error.message : "Could not change it: " + error.message); }
  };
}
setInterval(() => { // hide expired messages right away; delete my own expired ones for good
  const area = $("messages"); if (!area || !activeChat) return; let changed = false;
  area.querySelectorAll(":scope > .message").forEach(node => {
    if (!isExpired(node._m)) return;
    if (node._m.senderId === currentUser.uid && node.dataset.id) deleteDoc(doc(db, "conversations", activeChat.id, "messages", node.dataset.id)).catch(() => {});
    node.remove(); changed = true;
  });
  if (changed) refreshDateSeparators(area);
}, 15000);

// ---- chat wallpapers: 5 free styles, your own photo with Hermes Gold ----
const WALLPAPERS = [
  { id: "green", name: "Hermes Green", css: "url(/bg-green.webp) left top / cover no-repeat" },
  { id: "purple", name: "Nebula", css: "url(/bg-purple.webp) left top / cover no-repeat" },
  { id: "light", name: "Marble", css: "url(/bg-light.webp) left top / cover no-repeat" },
  { id: "gold", name: "Gold Flow", css: "url(/bg-gold.webp) left top / cover no-repeat" },
  { id: "blue", name: "Neon City", css: "url(/bg-blue.webp) left top / cover no-repeat" },
  { id: "temple", name: "Olympus", css: "url(/bg-temple.webp) left top / cover no-repeat" }
];
const wpKey = id => (id ? `hermes-wp:${id}` : "hermes-wp:default");
const wallpaperPick = chatId => localStorage.getItem(wpKey(chatId)) || localStorage.getItem(wpKey(null)) || "green";
function wallpaperCss(pick) {
  if (pick === "custom") {
    const data = localStorage.getItem("hermes-wp-custom");
    if (goldActive(currentProfile) && data) return `linear-gradient(rgba(0,0,0,.3),rgba(0,0,0,.3)),url("${data}") center/cover no-repeat`;
    return WALLPAPERS[0].css;
  }
  return (WALLPAPERS.find(w => w.id === pick) || WALLPAPERS[0]).css;
}
function applyWallpaper(chatId) {
  const area = $("messages"); if (!area) return;
  const pick = wallpaperPick(chatId);
  area.style.background = wallpaperCss(pick);
  $("chat-panel").dataset.ct = WALLPAPERS.some(w => w.id === pick) ? pick : "green";
}
function openWallpaperPicker(chatId) {
  const overlay = el("div", "confirm-overlay"), card = el("div", "confirm-card wp-card");
  card.innerHTML = `<h3>Chat theme</h3><p>${chatId ? "For this chat only." : "The default for all your chats."}</p><div class="wp-grid"></div><input class="wp-file" type="file" accept="image/*" hidden><div class="confirm-actions">${chatId ? '<button type="button" class="wp-reset">Use default</button>' : ""}<button type="button" class="confirm-ok primary">Done</button></div>`;
  const grid = card.querySelector(".wp-grid"), file = card.querySelector(".wp-file");
  const paintSelected = () => { const cur = localStorage.getItem(wpKey(chatId)) || (chatId ? "" : localStorage.getItem(wpKey(null)) || "green"); grid.querySelectorAll(".wp-tile").forEach(t => t.classList.toggle("on", t.dataset.id === cur)); };
  const choose = id => { try { localStorage.setItem(wpKey(chatId), id); } catch { toast("Could not save the wallpaper on this device."); } applyWallpaper(activeChat?.id); paintSelected(); };
  WALLPAPERS.forEach(w => { const t = el("button", "wp-tile"); t.type = "button"; t.dataset.id = w.id; t.style.background = w.css; t.append(el("span", "", w.name)); t.addEventListener("click", () => choose(w.id)); grid.append(t); });
  const up = el("button", "wp-tile wp-upload"); up.type = "button"; up.dataset.id = "custom";
  up.innerHTML = `<b>${svg("crown")}</b><span>Your photo</span><small>${goldActive(currentProfile) ? "From your device" : "Hermes Gold"}</small>`;
  up.addEventListener("click", () => { if (!goldActive(currentProfile)) { overlay.remove(); toast("Uploading your own wallpaper is part of Hermes Gold."); return openGold(); } file.click(); });
  file.addEventListener("change", async e => {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f || !f.type.startsWith("image/")) return;
    try {
      const blob = await resizeImage(f, 1280), data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
      localStorage.setItem("hermes-wp-custom", data); choose("custom"); toast("Wallpaper set.");
    } catch (error) { toast("Could not use that photo: " + (error.name === "QuotaExceededError" ? "this device is out of storage." : error.message)); }
  });
  grid.append(up); paintSelected();
  card.querySelector(".confirm-ok").onclick = () => overlay.remove();
  card.querySelector(".wp-reset")?.addEventListener("click", () => { localStorage.removeItem(wpKey(chatId)); applyWallpaper(activeChat?.id); paintSelected(); toast("Using the default wallpaper."); });
  overlay.append(card); topHost().append(overlay); overlay.addEventListener("click", e => { if (e.target === overlay) overlay.remove(); });
}
$("set-wallpaper")?.addEventListener("click", () => openWallpaperPicker(null));

// ---- three-dot menu inside every chat ----
document.body.insertAdjacentHTML("beforeend", `<div id="chat-menu-pop" class="menu-pop hidden" role="menu"></div>`);
function toggleChatMenu(anchor, chat) {
  const pop = $("chat-menu-pop"); if (!pop.classList.contains("hidden")) return pop.classList.add("hidden");
  const items = [[chat.isGroup ? (chat.communityId ? "Community info" : "Group info") : "Contact info", "user", () => (chat.isGroup ? openGroupInfo(nextChat(chat.id) || chat) : openContactProfile(chat))]];
  if (!chat.adminChat || isAdminUser()) { if (!chat.adminChat) items.push(["Disappearing messages", "timer", () => openDisappearSheet(nextChat(chat.id) || chat)]); }
  items.push(["Wallpaper", "image", () => openWallpaperPicker(chat.id)]);
  pop.innerHTML = ""; items.forEach(([label, icon, run]) => { const b = el("button"); b.type = "button"; b.setAttribute("role", "menuitem"); b.innerHTML = `<span class="mi">${svg(icon)}</span>`; b.append(label); b.addEventListener("click", () => { pop.classList.add("hidden"); run(); }); pop.append(b); });
  const rect = anchor.getBoundingClientRect(); pop.style.top = Math.round(rect.bottom + 8) + "px"; pop.style.right = Math.max(10, Math.round(window.innerWidth - rect.right)) + "px"; pop.classList.remove("hidden");
}
document.addEventListener("click", e => { if (!e.target.closest("#chat-menu-pop") && !e.target.closest("#chat-menu-btn")) $("chat-menu-pop").classList.add("hidden"); });

// ---- app feel: tiny haptic tick on tab taps ----
document.querySelectorAll(".nav-item").forEach(b => b.addEventListener("click", () => navigator.vibrate?.(6)));

// ---- Open without internet: one service worker handles both notifications and saved files ----
if ("serviceWorker" in navigator) (async () => {
  if (!(await navigator.serviceWorker.getRegistration("/"))) await navigator.serviceWorker.register("/OneSignalSDKWorker.js", { scope: "/" });
  const reg = await navigator.serviceWorker.ready;
  // save what this first visit already loaded
  const save = () => reg.active?.postMessage({ hermesSave: ["/", ...performance.getEntriesByType("resource").map(r => r.name)] });
  setTimeout(save, 4000); setTimeout(save, 15000);
})().catch(e => console.warn("Offline setup", e));

// ---- Message backup ----
async function runBackup(password) {
  const existed = await E2E.hasBackup();
  await E2E.unlockBackup(password);
  const restored = await E2E.syncSettings();
  await new Promise(r => setTimeout(r, 4000)); // let the chat list load
  const moved = await E2E.shareHistory(conversations, () => {});
  return { existed, restored, moved };
}
async function autoBackup(password) {
  try { const had = await E2E.backupOn(), r = await runBackup(password); if (!had && r.existed) location.reload(); }
  catch (e) { console.warn("Backup", e); if (e.name === "OperationError") toast("Your backup uses a different password. Open Settings, Message backup."); }
}
async function askBackupPassword() {
  let existed; try { existed = await E2E.hasBackup(); } catch { return toast("Connect to the internet first."); }
  const overlay = el("div", "confirm-overlay"), card = el("div", "confirm-card pass-card"), one = el("input", "rename-input"), two = el("input", "rename-input");
  one.type = two.type = "password"; one.placeholder = "Your Hermes password"; two.placeholder = "Type it again"; if (existed) two.classList.add("hidden");
  const go = el("button", "mini-btn strong", existed ? "Restore and back up" : "Turn on backup"), cancel = el("button", "link-btn", "Cancel"), note = el("p", "", existed ? "Enter the password you used for your backup." : "Use your sign-in password. If you forget it, the backup can’t be opened.");
  cancel.onclick = () => overlay.remove();
  go.onclick = async () => {
    if (one.value.length < 6) return (note.textContent = "Use at least 6 characters.");
    if (!existed && one.value !== two.value) return (note.textContent = "The two passwords don’t match.");
    go.disabled = true; note.textContent = "Working… keep Hermes open.";
    try { const r = await runBackup(one.value); note.textContent = `Done. ${r.moved} older messages added to the backup.`; go.classList.add("hidden"); cancel.textContent = "Close"; cancel.onclick = () => location.reload(); }
    catch (e) { go.disabled = false; note.textContent = e.name === "OperationError" ? "Wrong password." : "Backup failed: " + e.message; }
  };
  card.append(el("h3", "", "Message backup"), note, one, two, go, cancel); overlay.append(card); topHost().append(overlay); one.focus();
}
{
  const open = el("button", "mini-btn strong", "Open"); open.type = "button"; open.onclick = askBackupPassword;
  const row = el("div", "set-row"), copy = el("div"); copy.append(el("strong", "", "Message backup"), el("small", "", "Read your chats on a new phone")); row.append(copy, open);
  $("set-ringtone").closest(".set-row").before(row);
}
document.addEventListener("visibilitychange", () => { if (document.hidden && auth.currentUser) E2E.syncSettings().catch(() => {}); });

if (window.FreeApp) document.documentElement.classList.add("in-app");
// ---- Alerts for the APK: link this phone to the Hermes user, then alert the other people in a chat ----
var appPushUser = "";
function appPush() { const p = window.FreeApp?.push; return p && p.available !== false ? p : null; }
async function linkAppPush() {
  const p = appPush(), uid = auth.currentUser?.uid;
  if (!p || !uid) return "App push is not available.";
  const results = [];
  for (const [name, run] of [["login", () => p.login(uid)], ["permission", () => p.request()], ["optIn", () => p.optIn()], ["id", () => p.getId()]]) {
    try { results.push(name + ": " + JSON.stringify(await run())); } catch (e) { results.push(name + " failed: " + (e?.message || JSON.stringify(e))); }
  }
  try { // the server reads this to send alerts to this phone; only you and the server can see it
    const token = await p.getId();
    if (typeof token === "string" && token.length > 20) { await setDoc(doc(db, "users", uid, "shares", "_push"), { tokens: { [token]: Date.now() } }, { merge: true }); results.push("saved: yes"); }
  } catch (e) { results.push("save failed: " + e.message); }
  appPushUser = uid; return results.join("\n");
}
{
  const timer = setInterval(() => { if (auth.currentUser && appPushUser !== auth.currentUser.uid && appPush()) linkAppPush(); if (!window.FreeApp) clearInterval(timer); }, 3000);
}

// The message box grows with the text (up to 6 lines), then scrolls.
function setupGrowingInput(box) {
  const grow = () => {
    box.style.height = "auto";
    if (box.scrollHeight) box.style.height = Math.min(box.scrollHeight + 2, 160) + "px";
  };
  // Also resize when the app fills or clears the box itself (send, edit, drafts).
  const value = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
  Object.defineProperty(box, "value", { get() { return value.get.call(box); }, set(text) { value.set.call(box, text); grow(); } });
  box.addEventListener("input", grow);
  new ResizeObserver(() => { if (box.clientWidth !== box.lastWidth) { box.lastWidth = box.clientWidth; grow(); } }).observe(box);
}

// Let video use more data when the network allows, so the picture is clearer.
$("remote-video").addEventListener("playing", async () => {
  const sender = peer?.getSenders().find(s => s.track?.kind === "video"); if (!sender) return;
  try {
    const params = sender.getParameters(); if (!params.encodings?.length) return;
    params.encodings[0].maxBitrate = 2500000; params.encodings[0].maxFramerate = 30;
    await sender.setParameters(params);
  } catch {}
});

document.documentElement.classList.toggle("light", localStorage.getItem("hermes-light") === "1");
if ($("set-light")) $("set-light").checked = document.documentElement.classList.contains("light");

// The phone's Back button: go one step back. Returns false only on the Chats home page.
window.hermesBack = () => {
  if (document.body.classList.contains("is-locked")) return false;
  const shown = node => node && !node.classList.contains("hidden");
  const call = $("call-overlay");
  if (shown(call) && !call.classList.contains("minimized")) { if (call.dataset.state !== "incoming") minimizeCall(); return true; }
  const group = $("gcall-overlay");
  if (gcall && shown(group) && !group.classList.contains("minimized")) { minimizeGroupCall(); return true; }
  if (sv) { closeStatusViewer(); return true; }
  if (shown($("photo-viewer"))) { $("photo-viewer").classList.add("hidden"); return true; }
  if ($("unavailable-screen")) { hideUnavailable(); return true; }
  const pop = [...document.querySelectorAll(".confirm-overlay")].pop();
  if (pop) { (pop.querySelector(".confirm-cancel") || pop).click(); if (pop.isConnected) pop.remove(); return true; }
  if (shown($("menu-pop"))) { $("menu-pop").classList.add("hidden"); return true; }
  if (shown($("attachment-sheet"))) { $("attachment-sheet").classList.add("hidden"); return true; }
  const page = pageStack[pageStack.length - 1] || [...document.querySelectorAll("dialog[open]")].pop();
  if (page) { if (pageStack.includes(page)) closePage(page); else page.close(); return true; }
  if (selectedIds.size) { clearSelection(); return true; }
  if (activeChat) { closeChat(); return true; }
  const home = document.querySelector('.nav-item[data-tab="chats"]');
  if (home && !home.classList.contains("active")) { home.click(); return true; }
  return false;
};

// Refresh the permission rows after returning from the phone's permission pop-up.
window.addEventListener("focus", () => { if (window.HermesNative && $("perm-mic")) refreshPermissions(); });
document.addEventListener("click", () => { if (window.HermesNative && $("perm-mic")) setTimeout(refreshPermissions, 300); });
