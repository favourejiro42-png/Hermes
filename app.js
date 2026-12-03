import { auth, db, storage } from "/firebase.js";
import {
  createUserWithEmailAndPassword, signInWithEmailAndPassword, signInWithPhoneNumber, RecaptchaVerifier,
  onAuthStateChanged, updateProfile, signOut, PhoneAuthProvider, linkWithCredential
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  doc, setDoc, getDoc, collection, query, where, onSnapshot,
  addDoc, serverTimestamp, orderBy, getDocs, collectionGroup, updateDoc, arrayUnion, arrayRemove, limit
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { ref as storageRef, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";

const $ = (id) => document.getElementById(id);
let registerMode = false, activeChat = null, stopChats = null, stopMessages = null;
let authMethod = "email", phoneConfirmation = null, recaptchaVerifier = null, pendingPhoneNumber = "";
let currentUser = null, conversations = [], currentProfile = {};
let profilePhoneVerifier = null, profilePhoneVerificationId = null, profilePendingPhone = "";
let peer = null, localStream = null, activeCallRef = null, callUnsubscribers = [];
let callRole = null, callMode = "audio", callSeconds = 0, callClock = null, incomingCallSnapshot = null, incomingCallUnsubscribe = null, callConnected = false;
let rtcConfig = { iceServers: [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }
] };
let turnConfigLoaded = false;
async function loadTurnConfiguration() {
  if (turnConfigLoaded) return;
  if (!auth.currentUser) throw new Error("Sign in before starting a call.");
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/turn-config", {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!response.ok) throw new Error("Could not load secure calling configuration. Check TURN settings.");
  const data = await response.json();
  if (Array.isArray(data.iceServers) && data.iceServers.length) {
    rtcConfig = { iceServers: data.iceServers, iceCandidatePoolSize: 10 };
  }
  turnConfigLoaded = true;
}

function toast(message) {
  $("toast").textContent = message;
  $("toast").classList.add("show");
  setTimeout(() => $("toast").classList.remove("show"), 2800);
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
    if(!recaptchaVerifier) recaptchaVerifier=new RecaptchaVerifier(auth,"recaptcha-container",{size:"invisible",callback:()=>{}});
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

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  $("auth-screen").classList.toggle("hidden", !!user);
  $("app-screen").classList.toggle("hidden", !user);
  if (!user) { if (stopChats) stopChats(); if (stopMessages) stopMessages(); if (incomingCallUnsubscribe) incomingCallUnsubscribe(); incomingCallUnsubscribe = null; if (activeCallRef) finishCall(false); return; }
  setupOneSignal(user).catch(error => console.warn("OneSignal will initialize when notifications are enabled:", error));
  const name = user.displayName || user.email?.split("@")[0] || user.phoneNumber || "Hermes member";
  $("side-name").textContent = name;
  $("side-avatar").textContent = initials(name);
  $("mobile-profile").textContent = initials(name);
  const userRef = doc(db, "users", user.uid);
  const userSnap = await getDoc(userRef);
  if (!userSnap.exists()) await setDoc(userRef, { uid:user.uid, displayName:name, email:user.email, photoURL:"", createdAt:serverTimestamp(), lastSeen:serverTimestamp() });
  currentProfile = userSnap.data() || {};
  loadConversations();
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
  const linkedPhone = currentUser.phoneNumber || currentProfile.phoneNumber || "";
  $("profile-phone-status").textContent = linkedPhone ? "✓ Verified" : "Not linked";
  $("profile-phone-description").textContent = linkedPhone ? `Linked number: ${linkedPhone}` : "Add and verify a phone number so friends can find you on Hermes.";
  $("profile-phone-input").value = ""; $("profile-phone-otp").value = "";
  $("profile-phone-verify").classList.add("hidden"); profilePhoneVerificationId = null; profilePendingPhone = "";
  $("profile-dialog").showModal();
}
// Link a phone number to an existing email account without creating a second account.
function fillProfileCountryCodes() {
  const select = $("profile-country-code"); if (!select || select.options.length) return;
  countries.forEach(([name, code, dial]) => { const option = document.createElement("option"); option.value = dial; option.textContent = `${name} (${dial})`; if (code === "NG") option.selected = true; select.appendChild(option); });
}
fillProfileCountryCodes();
function profilePhoneE164() {
  let raw = $("profile-phone-input").value.trim().replace(/[\s().-]/g, "");
  if (raw.startsWith("+")) return raw;
  raw = raw.replace(/^0+/, "");
  return `${$("profile-country-code").value}${raw}`;
}
$("profile-send-otp").addEventListener("click", async () => {
  if (!currentUser) return;
  if (currentUser.phoneNumber) return toast("A phone number is already linked to this account.");
  const phone = profilePhoneE164();
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) return toast("Enter a valid international phone number.");
  try {
    if (profilePhoneVerifier) { try { profilePhoneVerifier.clear(); } catch {} profilePhoneVerifier = null; }
    profilePhoneVerifier = new RecaptchaVerifier(auth, "profile-phone-recaptcha", { size: "invisible" });
    const provider = new PhoneAuthProvider(auth);
    profilePendingPhone = phone;
    profilePhoneVerificationId = await provider.verifyPhoneNumber(phone, profilePhoneVerifier);
    $("profile-phone-verify").classList.remove("hidden");
    $("profile-phone-help").textContent = `Verification code sent to ${phone}.`;
    toast("SMS verification code sent.");
  } catch (error) {
    console.error("Phone linking OTP failed:", error);
    toast(error.code === "auth/credential-already-in-use" ? "That number is already linked to another account." : `Could not send code: ${error.message}`);
    if (profilePhoneVerifier) { try { profilePhoneVerifier.clear(); } catch {} profilePhoneVerifier = null; }
  }
});
$("profile-link-phone").addEventListener("click", async () => {
  const code = $("profile-phone-otp").value.trim();
  if (!profilePhoneVerificationId) return toast("Request a verification code first.");
  if (!/^\d{6}$/.test(code)) return toast("Enter the 6-digit SMS code.");
  try {
    const credential = PhoneAuthProvider.credential(profilePhoneVerificationId, code);
    const result = await linkWithCredential(currentUser, credential);
    currentUser = result.user;
    await setDoc(doc(db, "users", currentUser.uid), { phoneNumber: currentUser.phoneNumber, updatedAt: serverTimestamp() }, { merge: true });
    await setDoc(doc(db, "publicProfiles", currentUser.uid), { uid: currentUser.uid, displayName: currentProfile.displayName || currentUser.displayName || "Hermes member", phoneNumber: currentUser.phoneNumber, updatedAt: serverTimestamp() }, { merge: true });
    currentProfile = { ...currentProfile, phoneNumber: currentUser.phoneNumber };
    $("profile-phone-status").textContent = "✓ Verified";
    $("profile-phone-description").textContent = `Linked number: ${currentUser.phoneNumber}`;
    $("profile-phone-input").value = ""; $("profile-phone-verify").classList.add("hidden");
    profilePhoneVerificationId = null; profilePendingPhone = "";
    toast("Phone number verified and linked to your account.");
  } catch (error) {
    console.error("Phone linking failed:", error);
    toast(error.code === "auth/credential-already-in-use" ? "This number belongs to another Hermes account." : error.code === "auth/invalid-verification-code" ? "That verification code is incorrect." : `Could not link number: ${error.message}`);
  }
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
    $("side-name").textContent = name; $("side-avatar").textContent = initials(name); $("mobile-profile").textContent = initials(name);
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
    row.querySelector("small").textContent = c.lastMessage || "Start the conversation";
    row.addEventListener("click", () => openChat(c));
    list.appendChild(row);
  });
}
$("chat-search").addEventListener("input", renderConversations);

function openChat(chat) {
  activeChat = chat;
  $("chats-view").classList.add("chat-open");
  const other = chat.members.find(id => id !== currentUser.uid);
  const name = chat.isGroup ? (chat.name || "Group chat") : (chat.memberNames?.[other] || "Hermes contact");
  $("chat-panel").innerHTML = `<header class="chat-header"><button id="back-chats" class="icon-btn mobile-back">‹</button><div class="avatar">${initials(name)}</div><div class="profile-copy"><strong id="chat-contact"></strong><small>Hermes member</small></div><div class="call-actions"><button id="voice-call-btn" type="button" title="Voice call" aria-label="Voice call">☎</button><button id="video-call-btn" type="button" title="Video call" aria-label="Video call">▣</button></div></header><div id="messages" class="messages-area"></div><div id="reply-banner" class="reply-banner hidden"></div><div id="attachment-sheet" class="attachment-sheet hidden"><button type="button" data-pick="photos"><span>▧</span><b>Photos & videos</b><small>Choose from your gallery</small></button><button type="button" data-pick="files"><span>📎</span><b>Documents & files</b><small>PDF, documents and other files</small></button><button type="button" data-pick="camera"><span>◎</span><b>Take a photo</b><small>Open your camera</small></button></div><input id="photo-attach" type="file" accept="image/*,video/*" multiple hidden><input id="file-attach" type="file" accept="*/*" hidden><form id="message-form" class="message-composer"><button type="button" id="attachment-open" class="attach-btn" aria-label="Add attachment" title="Photos and files">＋</button><input id="message-input" placeholder="Write a message..." autocomplete="off" maxlength="4000"><button type="button" id="voice-message-btn" title="Record voice message">🎙</button><button type="submit" aria-label="Send message">➤</button></form>`;
  $("chat-contact").textContent = name;
  $("back-chats").addEventListener("click", () => $("chats-view").classList.remove("chat-open"));
  $("voice-call-btn").addEventListener("click", () => startCall(chat, "audio"));
  $("video-call-btn").addEventListener("click", () => startCall(chat, "video"));
  $("message-form").addEventListener("submit", sendMessage);
  $("file-attach").addEventListener("change", uploadAttachment);
  $("photo-attach").addEventListener("change", uploadAttachment);
  $("attachment-open").addEventListener("click", () => $("attachment-sheet").classList.toggle("hidden"));
  document.querySelectorAll("#attachment-sheet [data-pick]").forEach(button => button.addEventListener("click", () => {
    const kind = button.dataset.pick; $("attachment-sheet").classList.add("hidden");
    if (kind === "photos") $("photo-attach").click();
    if (kind === "files") $("file-attach").click();
    if (kind === "camera") { const input = $("photo-attach"); input.setAttribute("capture", "environment"); input.click(); setTimeout(() => input.removeAttribute("capture"), 1000); }
  }));
  $("voice-message-btn").addEventListener("click", toggleVoiceRecording);
  $("reply-banner").onclick=()=>{window.hermesReply=null;$("reply-banner").classList.add("hidden")};
  if (stopMessages) stopMessages();
  const q = query(collection(db, "conversations", chat.id, "messages"), orderBy("createdAt", "asc"));
  stopMessages = onSnapshot(q, snap => {
    const area = $("messages");
    area.innerHTML = "";
    snap.forEach(d => {
      const m = d.data(), mine = m.senderId === currentUser.uid;
      const bubble = document.createElement("div"); bubble.className = "message " + (mine ? "mine" : "theirs");
      if (m.replyText) { const reply=document.createElement("small"); reply.className="reply-quote"; reply.textContent="↪ "+m.replyText; bubble.append(reply); }
      const body = document.createElement("div"); body.className = "message-bubble"; body.textContent = m.text || "";
      if (m.fileUrl) {
        const type = m.fileType || "";
        if (type.startsWith("image/")) { const img=document.createElement("img"); img.src=m.fileUrl; img.alt=m.fileName||"Shared image"; img.loading="lazy"; img.className="message-media"; body.append(img); }
        else if (type.startsWith("video/")) { const video=document.createElement("video"); video.src=m.fileUrl; video.controls=true; video.playsInline=true; video.className="message-media"; body.append(video); }
        else if (type.startsWith("audio/")) { const audio=document.createElement("audio"); audio.src=m.fileUrl; audio.controls=true; body.append(audio); }
        const a=document.createElement("a"); a.href=m.fileUrl; a.target="_blank"; a.rel="noopener"; a.textContent="↓ "+(m.fileName || "Open attachment"); a.className="file-link"; body.append(document.createElement("br"),a);
      }
      if (m.voiceUrl) { const audio=document.createElement("audio"); audio.controls=true; audio.src=m.voiceUrl; body.append(document.createElement("br"),audio); }
      const time = document.createElement("small"); time.textContent = m.createdAt?.toDate ? m.createdAt.toDate().toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}) : "Sending";
      const actions=document.createElement("div"); actions.className="message-actions";
      const replyBtn=document.createElement("button"); replyBtn.textContent="Reply"; replyBtn.onclick=()=>{ window.hermesReply={id:d.id,text:(m.text||m.fileName||"Attachment").slice(0,90)}; $("reply-banner").textContent="Replying to: "+window.hermesReply.text+"  ×"; $("reply-banner").classList.remove("hidden"); };
      const reactBtn=document.createElement("button"); reactBtn.textContent="♡"; reactBtn.title="React"; reactBtn.onclick=async()=>{try{await updateDoc(doc(db,"conversations",activeChat.id,"messages",d.id),{reactions:{...(m.reactions||{}),[currentUser.uid]:"❤️"}})}catch(e){toast(e.message)}};
      actions.append(replyBtn,reactBtn); bubble.append(body,time,actions); area.appendChild(bubble);
    });
    area.scrollTop = area.scrollHeight;
  }, error => toast("Messages unavailable: " + error.message));
}
async function sendMessage(event) {
  event.preventDefault();
  const input = $("message-input"), text = input.value.trim();
  if (!text || !activeChat) return;
  input.value = "";
  try {
    const messageRef = await addDoc(collection(db, "conversations", activeChat.id, "messages"), {
      text, senderId:currentUser.uid, createdAt:serverTimestamp(), ...(window.hermesReply ? {replyTo:window.hermesReply.id, replyText:window.hermesReply.text} : {})
    });
    window.hermesReply=null; $("reply-banner")?.classList.add("hidden");
    const ref = doc(db, "conversations", activeChat.id);
    await setDoc(ref, { lastMessage:text, updatedAt:serverTimestamp() }, { merge:true });
    requestServerNotification("message", { conversationId: activeChat.id, messageId: messageRef.id });
  } catch (error) { toast("Message not sent: " + error.message); input.value = text; }
}


function stopCallListeners() {
  callUnsubscribers.forEach(unsub => { try { unsub(); } catch {} });
  callUnsubscribers = [];
}
function showCall(name, mode, status) {
  $("call-overlay").classList.remove("hidden");
  $("call-name").textContent = name;
  $("call-avatar").textContent = initials(name);
  $("call-kind").textContent = mode === "video" ? "Video call" : "Voice call";
  $("call-status").textContent = status;
  $("remote-video-wrap").classList.toggle("hidden", mode !== "video");
  $("camera-call").classList.toggle("hidden", mode !== "video");
  $("accept-call").classList.add("hidden");
}
async function getMedia(mode) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Calling requires HTTPS and a browser with microphone/camera support.");
  return navigator.mediaDevices.getUserMedia({ audio:true, video: mode === "video" });
}
function createPeerConnection(callRef, role) {
  const pc = new RTCPeerConnection(rtcConfig);
  peer = pc;
  pc.onicecandidate = async event => {
    if (!event.candidate || !callRef) return;
    const path = role === "caller" ? "callerCandidates" : "calleeCandidates";
    await addDoc(collection(callRef, path), event.candidate.toJSON());
  };
  pc.ontrack = event => {
    const stream = event.streams[0];
    const audio = $("remote-audio"), video = $("remote-video");
    audio.srcObject = stream;
    video.srcObject = stream; video.muted = true;
    audio.play().catch(() => toast("Tap the screen once to enable call audio."));
    if (callMode === "video") video.play().catch(() => {});
    markCallConnected();
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "connected") markCallConnected();
    if (pc.connectionState === "disconnected") {
      $("call-status").textContent = "Connection interrupted… reconnecting";
      setTimeout(() => { if (peer === pc && pc.connectionState === "disconnected") $("call-status").textContent = "Still trying to reconnect…"; }, 5000);
    }
    if (pc.connectionState === "failed") { $("call-status").textContent = "Call connection failed. A TURN relay may be required."; }
  };
  if (localStream) localStream.getTracks().forEach(track => pc.addTrack(track, localStream));
  return pc;
}
function markCallConnected() {
  if (callConnected) return;
  callConnected = true;
  clearInterval(callClock); clearTimeout(callClock); callSeconds = 0;
  callClock = setInterval(() => {
    callSeconds++;
    const m = String(Math.floor(callSeconds/60)).padStart(2,"0");
    const sec = String(callSeconds%60).padStart(2,"0");
    if (!$("call-overlay").classList.contains("hidden")) $("call-status").textContent = `Connected · ${m}:${sec}`;
  }, 1000);
  $("call-status").textContent = "Connected · 00:00";
}
function listenForCandidates(callRef, subcollection, pc) {
  const unsub = onSnapshot(collection(callRef, subcollection), snap => {
    snap.docChanges().forEach(async change => {
      if (change.type !== "added") return;
      try { await pc.addIceCandidate(new RTCIceCandidate(change.doc.data())); } catch (e) { console.warn("ICE candidate", e); }
    });
  });
  callUnsubscribers.push(unsub);
}
async function startCall(chat, mode) {
  if (activeCallRef) return toast("A call is already active.");
  if (chat.isGroup || chat.members.length !== 2) return toast("Voice and video calls are currently one-to-one only.");
  const other = chat.members.find(id => id !== currentUser.uid);
  const name = chat.memberNames?.[other] || "Hermes contact";
  try {
    callMode = mode; callRole = "caller"; callConnected = false;
    await loadTurnConfiguration();
    localStream = await getMedia(mode);
    $("local-video").srcObject = localStream;
    showCall(name, mode, "Calling…");
    const callRef = doc(collection(db, "conversations", chat.id, "calls"));
    activeCallRef = callRef;
    const pc = createPeerConnection(callRef, "caller");
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await setDoc(callRef, {
      conversationId: chat.id, callerId: currentUser.uid, calleeId: other,
      callerName: currentUser.displayName || currentUser.email,
      mode, offer: { type: offer.type, sdp: offer.sdp }, status: "ringing",
      createdAt: serverTimestamp()
    });
    requestServerNotification("call", { conversationId: chat.id, callId: callRef.id });
    callUnsubscribers.push(onSnapshot(callRef, async snap => {
      const data = snap.data();
      if (!data) return;
      if (data.answer && !pc.currentRemoteDescription) {
        await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
        $("call-status").textContent = "Connecting…";
      }
      if (data.status === "ended") finishCall(false);
      if (data.status === "declined") { toast("Call declined."); finishCall(false); }
    }));
    listenForCandidates(callRef, "calleeCandidates", pc);
    // Ringing timeout prevents an abandoned call overlay from staying open forever.
    callClock = setTimeout(() => { if (activeCallRef && !callConnected) { toast("No answer."); finishCall(true); } }, 45000);
  } catch (error) { toast(error.message || "Could not start call."); await finishCall(true); }
}
async function acceptIncomingCall(callRef, data) {
  try {
    activeCallRef = callRef; callRole = "callee"; callMode = data.mode || "audio"; callConnected = false; incomingCallSnapshot = null;
    await loadTurnConfiguration();
    localStream = await getMedia(callMode);
    $("local-video").srcObject = localStream;
    showCall(data.callerName || "Hermes contact", callMode, "Connecting…");
    const pc = createPeerConnection(callRef, "callee");
    await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await updateDoc(callRef, { answer:{type:answer.type,sdp:answer.sdp}, status:"accepted" });
    listenForCandidates(callRef, "callerCandidates", pc);
    callUnsubscribers.push(onSnapshot(callRef, snap => { if (snap.data()?.status === "ended") finishCall(false); }));
    callClock = setTimeout(() => { if (activeCallRef && !callConnected) { toast("Call connection timed out."); finishCall(true); } }, 45000);
  } catch (error) { toast(error.message || "Could not accept call."); await finishCall(true); }
}
async function finishCall(updateRemote = true) {
  clearInterval(callClock); clearTimeout(callClock); callConnected = false; stopCallListeners();
  if (updateRemote && activeCallRef) {
    try { await updateDoc(activeCallRef, { status:"ended", endedAt:serverTimestamp() }); } catch {}
  }
  if (activeCallRef && currentUser) {
    try { await addDoc(collection(db,"users",currentUser.uid,"callHistory"), {callId:activeCallRef.id, mode:callMode, role:callRole, status:"ended", createdAt:serverTimestamp(), durationSeconds:callSeconds}); } catch(e) { console.warn("Call history",e); }
  }
  if (peer) { peer.ontrack = null; peer.close(); peer = null; }
  if (localStream) { localStream.getTracks().forEach(t => t.stop()); localStream = null; }
  $("remote-video").srcObject = null; $("remote-audio").srcObject = null; $("local-video").srcObject = null;
  $("call-overlay").classList.add("hidden");
  activeCallRef = null; callRole = null; incomingCallSnapshot = null;
  $("end-call").textContent = "✕";
}
$("end-call").addEventListener("click", async () => {
  if (incomingCallSnapshot && !activeCallRef) {
    try { await updateDoc(incomingCallSnapshot.ref, { status:"declined" }); } catch {}
    incomingCallSnapshot = null;
    $("call-overlay").classList.add("hidden");
    $("accept-call").classList.add("hidden");
    return;
  }
  finishCall(true);
});
$("mute-call").addEventListener("click", () => {
  if (!localStream) return;
  const track = localStream.getAudioTracks()[0]; if (!track) return;
  track.enabled = !track.enabled; $("mute-call").classList.toggle("active", !track.enabled);
});
$("camera-call").addEventListener("click", () => {
  if (!localStream) return;
  const track = localStream.getVideoTracks()[0]; if (!track) return;
  track.enabled = !track.enabled; $("camera-call").classList.toggle("active", !track.enabled);
});
$("speaker-call").addEventListener("click", () => {
  const audio = $("remote-audio"); audio.muted = !audio.muted;
  $("speaker-call").classList.toggle("active", audio.muted);
});
$("accept-call").addEventListener("click", async () => {
  if (incomingCallSnapshot) await acceptIncomingCall(incomingCallSnapshot.ref, incomingCallSnapshot.data);
});
async function watchIncomingCalls() {
  const q = query(collectionGroup(db, "calls"), where("calleeId","==",currentUser.uid), where("status","==","ringing"));
  if (incomingCallUnsubscribe) incomingCallUnsubscribe();
  incomingCallUnsubscribe = onSnapshot(q, snap => {
    snap.docChanges().forEach(change => {
      if (change.type !== "added" || activeCallRef) return;
      const data = change.doc.data();
      incomingCallSnapshot = { ref:change.doc.ref, data };
      showCall(data.callerName || "Hermes contact", data.mode || "audio", "Incoming call…");
      $("accept-call").classList.remove("hidden");
      $("end-call").textContent = "✕";
    });
  }, error => console.warn("Incoming call listener:",error));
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
      if (!phone.startsWith("+")) phone = "+" + phone;
      found = await getDocs(query(collection(db, "users"), where("phoneNumber", "==", phone)));
    } else {
      const email=identifier.toLowerCase();
      found = await getDocs(query(collection(db, "users"), where("email", "==", email)));
    }
    if (found.empty) { $("find-result").textContent = "No Hermes account found with that email."; return; }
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

async function showFeatureTab(tab) {
  $("chats-view").classList.toggle("hidden", tab !== "chats");
  $("placeholder-view").classList.toggle("hidden", tab === "chats");
  const titles = { chats:["YOUR MESSAGES","Chats","H"], updates:["YOUR MOMENTS","Updates","◉"], communities:["YOUR PEOPLE","Communities","◎"], calls:["STAY IN TOUCH","Calls","⌕"] };
  $("section-eyebrow").textContent=titles[tab][0]; $("section-title").textContent=titles[tab][1];
  $("placeholder-title").textContent=titles[tab][1]; $("placeholder-symbol").textContent=titles[tab][2];
  const card=$("placeholder-view").querySelector(".placeholder-card");
  if(tab==="updates") {
    card.innerHTML='<div class="welcome-symbol">◉</div><div class="eyebrow">24-HOUR MOMENTS</div><h2>Updates</h2><p>Share a short update with your Hermes contacts.</p><textarea id="status-text" maxlength="500" placeholder="What would you like to share?"></textarea><button id="post-status" class="primary-btn">Share update →</button><div id="status-feed" class="feature-feed"></div>';
    $("post-status").onclick=async()=>{const text=$("status-text").value.trim();if(!text)return toast("Write something first.");try{await addDoc(collection(db,"statuses"),{uid:currentUser.uid,name:currentUser.displayName||"Hermes member",text,createdAt:serverTimestamp(),expiresAt:new Date(Date.now()+86400000)});$("status-text").value="";toast("Update shared for 24 hours.");loadStatuses()}catch(e){toast("Could not share update: "+e.message)}};
    await loadStatuses();
  } else if(tab==="communities") {
    card.innerHTML='<div class="welcome-symbol">◎</div><div class="eyebrow">YOUR CIRCLES</div><h2>Communities</h2><p>Create a community space and invite people by their Hermes email.</p><input id="community-name" placeholder="Community name"><textarea id="community-about" placeholder="What is this community about?"></textarea><button id="create-community" class="primary-btn">Create community →</button><div id="community-feed" class="feature-feed"></div>';
    $("create-community").onclick=async()=>{const name=$("community-name").value.trim(),about=$("community-about").value.trim();if(!name)return toast("Enter a community name.");try{await addDoc(collection(db,"communities"),{name,about,ownerId:currentUser.uid,members:[currentUser.uid],createdAt:serverTimestamp()});toast("Community created.");loadCommunities()}catch(e){toast("Could not create: "+e.message)}};
    await loadCommunities();
  } else if(tab==="calls") {
    card.innerHTML='<div class="welcome-symbol">⌕</div><div class="eyebrow">RECENT CONNECTIONS</div><h2>Call history</h2><p>Your recent voice and video calls on this account.</p><div id="call-history-feed" class="feature-feed"></div>';
    try{const snap=await getDocs(query(collection(db,"users",currentUser.uid,"callHistory"),orderBy("createdAt","desc"),limit(30)));const feed=$("call-history-feed");feed.innerHTML="";snap.forEach(d=>{const v=d.data(),row=document.createElement("div");row.className="feature-row";row.textContent=(v.mode==="video"?"▣ Video":"☎ Voice")+" · "+(v.role==="caller"?"Outgoing":"Incoming")+" · "+(v.durationSeconds||0)+" sec";feed.append(row)});if(!snap.size)feed.textContent="No calls yet."}catch(e){toast("Call history unavailable: "+e.message)}
  }
}
async function loadStatuses(){try{const snap=await getDocs(query(collection(db,"statuses"),orderBy("createdAt","desc"),limit(40)));const feed=$("status-feed");if(!feed)return;feed.innerHTML="";snap.forEach(d=>{const v=d.data();if(v.expiresAt?.toDate && v.expiresAt.toDate()<new Date())return;const row=document.createElement("div");row.className="feature-row";row.innerHTML="<strong></strong><p></p>";row.querySelector("strong").textContent=v.name||"Hermes member";row.querySelector("p").textContent=v.text||"";feed.append(row)});if(!feed.children.length)feed.textContent="No recent updates yet."}catch(e){toast("Updates unavailable: "+e.message)}}
async function loadCommunities(){try{const snap=await getDocs(query(collection(db,"communities"),orderBy("createdAt","desc"),limit(40)));const feed=$("community-feed");if(!feed)return;feed.innerHTML="";snap.forEach(d=>{const v=d.data(),row=document.createElement("div");row.className="feature-row";const title=document.createElement("strong");title.textContent=v.name;const about=document.createElement("p");about.textContent=v.about||"A Hermes community";row.append(title,about);if(!(v.members||[]).includes(currentUser.uid)){const btn=document.createElement("button");btn.textContent="Join";btn.onclick=async()=>{try{await updateDoc(doc(db,"communities",d.id),{members:arrayUnion(currentUser.uid)});toast("Joined community.");loadCommunities()}catch(e){toast(e.message)}};row.append(btn)}else{const joined=document.createElement("small");joined.textContent="Member";row.append(joined)}feed.append(row)});if(!feed.children.length)feed.textContent="No communities yet. Create the first one."}catch(e){toast("Communities unavailable: "+e.message)}}
async function uploadAttachment(e){const file=e.target.files?.[0];if(!file||!activeChat)return; if(file.size>15*1024*1024){toast("Attachments must be 15 MB or smaller.");e.target.value="";return}try{toast("Uploading attachment…");const path=`chat-media/${activeChat.id}/${currentUser.uid}/${Date.now()}-${file.name.replace(/[^a-z0-9._-]/gi,"_")}`;const target=storageRef(storage,path);await uploadBytes(target,file);const url=await getDownloadURL(target);const messageRef=await addDoc(collection(db,"conversations",activeChat.id,"messages"),{text:"",fileUrl:url,fileName:file.name,fileType:file.type,senderId:currentUser.uid,createdAt:serverTimestamp()});requestServerNotification("message",{conversationId:activeChat.id,messageId:messageRef.id});await setDoc(doc(db,"conversations",activeChat.id),{lastMessage:"📎 "+file.name,updatedAt:serverTimestamp()},{merge:true});toast("Attachment sent.")}catch(err){toast("Upload failed: "+err.message)}finally{e.target.value=""}}
let activeRecorder = null;
async function toggleVoiceRecording(){
  if (activeRecorder && activeRecorder.state === "recording") { activeRecorder.stop(); return; }
  await recordVoiceMessage();
}
async function recordVoiceMessage(){
  if(!activeChat) return;
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder) return toast("Voice messages are not supported in this browser.");
  const chatAtStart = activeChat;
  try {
    const stream=await navigator.mediaDevices.getUserMedia({audio:true});
    const mimeType = ["audio/webm;codecs=opus","audio/webm","audio/mp4"].find(t=>MediaRecorder.isTypeSupported?.(t));
    const recorder=new MediaRecorder(stream, mimeType ? {mimeType} : undefined), chunks=[];
    activeRecorder = recorder;
    const button=$("voice-message-btn"); let limitTimer;
    recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
    recorder.onstop=async()=>{
      clearTimeout(limitTimer); stream.getTracks().forEach(t=>t.stop()); button.textContent="🎙"; button.classList.remove("recording"); button.title="Record voice message"; activeRecorder = null;
      if(!chunks.length) return;
      try {
        const blob=new Blob(chunks,{type:recorder.mimeType||"audio/webm"});
        const ext=blob.type.includes("mp4")?"m4a":"webm";
        const path=`chat-media/${chatAtStart.id}/${currentUser.uid}/${Date.now()}-voice.${ext}`;
        const target=storageRef(storage,path); await uploadBytes(target,blob,{contentType:blob.type});
        const url=await getDownloadURL(target);
        const messageRef=await addDoc(collection(db,"conversations",chatAtStart.id,"messages"),{text:"",voiceUrl:url,voiceType:blob.type,senderId:currentUser.uid,createdAt:serverTimestamp()});
        await setDoc(doc(db,"conversations",chatAtStart.id),{lastMessage:"🎙 Voice message",updatedAt:serverTimestamp()},{merge:true});
        requestServerNotification("message",{conversationId:chatAtStart.id,messageId:messageRef.id}); toast("Voice message sent.");
      } catch(err){toast("Voice upload failed: "+err.message)}
    };
    recorder.start(); button.textContent="■"; button.classList.add("recording"); button.title="Stop and send voice note"; toast("Recording… tap ■ to send. Maximum 2 minutes.");
    limitTimer=setTimeout(()=>{if(recorder.state==="recording")recorder.stop()},120000);
  } catch(e){toast("Microphone permission was not granted.")}
}

document.querySelectorAll(".nav-item").forEach(button=>button.addEventListener("click",()=>{document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b===button));showFeatureTab(button.dataset.tab)}));
