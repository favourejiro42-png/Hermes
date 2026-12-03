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

    const username = process.env.TURN_USERNAME;
    const credential = process.env.TURN_CREDENTIAL;
    if (!username || !credential) {
      return res.status(503).json({ error: "TURN credentials are not configured." });
    }
    return res.status(200).json({
      iceServers: [
        { urls: ["stun:stun.relay.metered.ca:80"] },
        { urls: ["turn:global.relay.metered.ca:80", "turn:global.relay.metered.ca:80?transport=tcp", "turn:global.relay.metered.ca:443", "turns:global.relay.metered.ca:443?transport=tcp"], username, credential }
      ]
    });
  } catch (error) {
    console.error("TURN configuration error:", error.message);
    return res.status(500).json({ error: "Unable to load calling configuration." });
  }
};
