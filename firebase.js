// Hermes Firebase setup. Firebase web API keys identify the project; protect data with Security Rules.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";

const firebaseConfig = {
  apiKey: "AIzaSyDd99C12oqhfbD6jn387H2MQHAsFAA0f6M",
  authDomain: "hermes-ebdae.firebaseapp.com",
  projectId: "hermes-ebdae",
  storageBucket: "hermes-ebdae.firebasestorage.app",
  messagingSenderId: "378230384935",
  appId: "1:378230384935:web:6217cb02fbf2824dc4a102"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
// keeps chats on the phone so they open without internet
export const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
export const storage = getStorage(app);
