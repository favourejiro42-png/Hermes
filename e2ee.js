// End-to-end encryption. Each phone keeps a private key that never leaves it; only public keys go to Firestore.
import { db, auth } from "/firebase.js";
import { doc, setDoc, getDoc, getDocs, getDocFromServer, collection } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const EC = { name: "ECDH", namedCurve: "P-256" }, AES = { name: "AES-GCM", length: 256 }, S = crypto.subtle;
const b64 = buf => { let s = ""; new Uint8Array(buf).forEach(c => (s += String.fromCharCode(c))); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const rand = () => crypto.getRandomValues(new Uint8Array(12));
const enc = async (key, data) => { const iv = rand(); return { iv: b64(iv), ct: await S.encrypt({ name: "AES-GCM", iv }, key, data) }; };
const dec = (key, iv, data) => S.decrypt({ name: "AES-GCM", iv: unb64(iv) }, key, data);
const shared = (priv, jwk) => S.importKey("jwk", jwk, EC, false, []).then(pub => S.deriveKey({ name: "ECDH", public: pub }, priv, AES, false, ["encrypt", "decrypt"]));

function idb(mode, run) {
  return new Promise((res, rej) => {
    const open = indexedDB.open("hermes-keys", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("k");
    open.onerror = () => rej(open.error);
    open.onsuccess = () => { const req = run(open.result.transaction("k", mode).objectStore("k")); req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); };
  });
}
let mine = null, mineUid = "";
export function ready() {
  const uid = auth.currentUser.uid;
  if (mine && mineUid === uid) return mine;
  mineUid = uid;
  mine = (async () => {
    let me = await idb("readonly", s => s.get(uid));
    if (!me) {
      const pair = await S.generateKey(EC, false, ["deriveKey"]);
      me = { id: crypto.randomUUID(), priv: pair.privateKey, pub: await S.exportKey("jwk", pair.publicKey) };
      await idb("readwrite", s => s.put(me, uid));
    }
    setDoc(doc(db, "users", uid, "devices", me.id), { pub: me.pub }).catch(e => console.warn("Key publish", e)); // queued while offline
    return me;
  })();
  mine.catch(() => (mine = null));
  return mine;
}

// Encrypt once with a fresh key, then lock that key separately for every phone of every member.
export async function seal(chat, content) {
  const me = await ready(), key = await S.generateKey(AES, true, ["encrypt"]), raw = await S.exportKey("raw", key);
  const body = await enc(key, new TextEncoder().encode(JSON.stringify(content))), keys = {};
  for (const uid of chat.members) {
    const devices = await getDocs(collection(db, "users", uid, "devices"));
    if (devices.empty) throw new Error(`${chat.memberNames?.[uid] || "Someone here"} needs to open the updated Hermes once before you can send.`);
    for (const d of devices.docs) { const w = await enc(await shared(me.priv, d.data().pub), raw); keys[d.id] = { iv: w.iv, k: b64(w.ct) }; }
  }
  return { v: 1, spk: me.pub, iv: body.iv, ct: b64(body.ct), keys };
}
export async function open(m) {
  if (!m.enc || m.deleted) return m;
  try {
    const me = await ready(), uid = auth.currentUser.uid;
    let priv = me.priv, slot = m.enc.keys[me.id], from = m.enc.spk;
    if (!slot) { // passed over from another phone, or opened with your backup key
      const backup = await idb("readonly", s => s.get(uid + ":backup"));
      const extra = m.id ? (await getDoc(doc(db, "users", uid, "shares", m.id))).data() : null;
      if (extra?.[me.id]) { slot = extra[me.id]; from = slot.spk; }
      else if (backup && (m.enc.keys.backup || extra?.backup)) { priv = backup; slot = m.enc.keys.backup || extra.backup; from = slot.spk || m.enc.spk; }
    }
    const raw = await dec(await shared(priv, from), slot.iv, unb64(slot.k));
    const key = await S.importKey("raw", raw, AES, false, ["decrypt"]);
    return { ...m, ...JSON.parse(new TextDecoder().decode(await dec(key, m.enc.iv, unb64(m.enc.ct)))), e2ee: true };
  } catch { return { ...m, text: "This message can’t be read on this phone." }; }
}
// Wraps a message listener so messages are decrypted, in order, before they are drawn.
export function decrypted(handler) {
  let queue = Promise.resolve();
  return snap => {
    queue = queue.then(async () => {
      const changes = await Promise.all(snap.docChanges().map(async c => {
        const data = await open({ ...c.doc.data({ serverTimestamps: "estimate" }), id: c.doc.id });
        return { type: c.type, doc: { id: c.doc.id, data: () => data } };
      }));
      handler({ docChanges: () => changes, size: snap.size, empty: snap.empty, metadata: snap.metadata, docs: snap.docs });
    }).catch(e => console.error("Decrypting messages:", e));
  };
}
export async function sealFile(blob) {
  const key = await S.generateKey(AES, true, ["encrypt"]), out = await enc(key, await blob.arrayBuffer());
  return { blob: new Blob([out.ct]), key: { iv: out.iv, k: b64(await S.exportKey("raw", key)) } };
}
const cache = new Map();
export function openFile(url, info, type) {
  if (!cache.has(url)) {
    const job = (async () => {
      const res = await fetch(url); if (!res.ok) throw new Error("download failed");
      const key = await S.importKey("raw", unb64(info.k), AES, false, ["decrypt"]);
      return URL.createObjectURL(new Blob([await dec(key, info.iv, await res.arrayBuffer())], { type }));
    })();
    job.catch(() => cache.delete(url)); cache.set(url, job);
  }
  return cache.get(url);
}

// Re-locks the keys of messages this phone can read, for your other phones.
export async function shareHistory(chats, progress) {
  const me = await ready(), uid = auth.currentUser.uid;
  const others = (await getDocs(collection(db, "users", uid, "devices"))).docs.filter(d => d.id !== me.id);
  if (!others.length) return 0;
  let count = 0;
  for (const chat of chats) {
    progress(`Moving… ${count} so far`);
    const messages = await getDocs(collection(db, "conversations", chat.id, "messages"));
    for (const d of messages.docs) {
      const m = d.data(), slot = m.enc?.keys?.[me.id];
      if (!slot) continue;
      const need = others.filter(o => !m.enc.keys[o.id]); if (!need.length) continue;
      let raw; try { raw = await dec(await shared(me.priv, m.enc.spk), slot.iv, unb64(slot.k)); } catch { continue; }
      const out = {};
      for (const o of need) { const w = await enc(await shared(me.priv, o.data().pub), raw); out[o.id] = { iv: w.iv, k: b64(w.ct), spk: me.pub }; }
      await setDoc(doc(db, "users", uid, "shares", d.id), out, { merge: true }); count++;
    }
  }
  return count;
}

// ---- Backup: one extra key, locked with your password, that every message is also sealed to ----
const backupRef = name => doc(db, "users", auth.currentUser.uid, "shares", name);
const stretch = async (password, salt) => S.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 310000 }, await S.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]), AES, false, ["encrypt", "decrypt"]);
export const hasBackup = async () => (await getDocFromServer(backupRef("_backup"))).exists();
export const backupOn = async () => !!(await idb("readonly", s => s.get(auth.currentUser.uid + ":backup")));
export async function unlockBackup(password) {
  const uid = auth.currentUser.uid, snap = await getDocFromServer(backupRef("_backup"));
  let pub, jwk, key, salt;
  if (snap.exists()) {
    const d = snap.data(); key = await stretch(password, unb64(d.salt)); salt = unb64(d.salt); pub = d.pub;
    jwk = JSON.parse(new TextDecoder().decode(await dec(key, d.iv, unb64(d.ct)))); // throws on a wrong password
  } else {
    const pair = await S.generateKey(EC, true, ["deriveKey"]);
    jwk = await S.exportKey("jwk", pair.privateKey); pub = await S.exportKey("jwk", pair.publicKey);
    salt = crypto.getRandomValues(new Uint8Array(16)); key = await stretch(password, salt);
    const locked = await enc(key, new TextEncoder().encode(JSON.stringify(jwk)));
    await setDoc(backupRef("_backup"), { salt: b64(salt), iv: locked.iv, ct: b64(locked.ct), pub });
  }
  await setDoc(doc(db, "users", uid, "devices", "backup"), { pub });
  const priv = await S.importKey("jwk", jwk, EC, false, ["deriveKey"]);
  await idb("readwrite", s => s.put(priv, uid + ":backup"));
  await idb("readwrite", s => s.put(key, uid + ":settings"));
}
// Wallpapers, contact names and other choices, encrypted with the same password.
const keep = k => k.startsWith("hermes") && !/lock|bio|relay|fail/.test(k);
export async function syncSettings() {
  const uid = auth.currentUser.uid, key = await idb("readonly", s => s.get(uid + ":settings"));
  if (!key) return false;
  const snap = await getDocFromServer(backupRef("_settings"));
  const old = snap.exists() ? JSON.parse(new TextDecoder().decode(await dec(key, snap.data().iv, unb64(snap.data().ct)))) : {};
  let restored = false;
  for (const [k, v] of Object.entries(old)) if (localStorage.getItem(k) === null) { try { localStorage.setItem(k, v); restored = true; } catch {} }
  const all = { ...old };
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (keep(k)) all[k] = localStorage.getItem(k); }
  if (JSON.stringify(all).length > 700000) delete all["hermes-wp-custom"]; // too big for one record
  const out = await enc(key, new TextEncoder().encode(JSON.stringify(all)));
  await setDoc(backupRef("_settings"), { iv: out.iv, ct: b64(out.ct) });
  return restored;
}
