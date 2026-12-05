const admin = require("firebase-admin");

function getAdmin() {
  if (!admin.apps.length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!raw) throw new Error("Missing Firebase service account configuration.");
    const serviceAccount = JSON.parse(raw);
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
  }
  return admin;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    const authorization = req.headers.authorization || "";
    const match = authorization.match(/^Bearer (.+)$/i);
    if (!match) return res.status(401).json({ error: "Authentication required" });
    const firebase = getAdmin();
    await firebase.auth().verifyIdToken(match[1]);

    // Preferred: ask Metered for the exact server list for YOUR app (hostname differs per account).
    const meteredDomain = (process.env.METERED_DOMAIN || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    const meteredKey = process.env.METERED_API_KEY;
    if (meteredDomain && meteredKey) {
      try {
        const response = await fetch(`https://${meteredDomain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredKey)}`);
        if (response.ok) {
          const iceServers = await response.json();
          if (Array.isArray(iceServers) && iceServers.length) return res.status(200).json({ iceServers });
        }
        console.error("Metered credentials API returned", response.status);
      } catch (error) { console.error("Metered credentials API failed:", error.message); }
    }
    // Fallback: static credentials. TURN_HOST lets you use the hostname shown in your Metered dashboard.
    const host = (process.env.TURN_HOST || "global.relay.metered.ca").replace(/^(turns?|stuns?):/, "").replace(/:\d+$/, "");
    const username = process.env.TURN_USERNAME;
    const credential = process.env.TURN_CREDENTIAL;
    if (!username || !credential) {
      return res.status(503).json({ error: "TURN credentials are not configured." });
    }
    return res.status(200).json({
      iceServers: [
        { urls: [`stun:${host}:80`] },
        { urls: [`turn:${host}:80`, `turn:${host}:80?transport=tcp`, `turn:${host}:443`, `turns:${host}:443?transport=tcp`], username, credential }
      ]
    });
  } catch (error) {
    console.error("TURN configuration error:", error.message);
    return res.status(500).json({ error: "Unable to load calling configuration." });
  }
};
