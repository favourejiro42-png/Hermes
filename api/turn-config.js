const admin = require("firebase-admin");
// Values pasted into Vercel often carry stray spaces, new lines or quote marks; these break TURN logins (error 400/401).
const clean = value => String(value || '').trim().replace(/^["']+|["']+$/g, '').trim();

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

    // Option A (recommended if Metered is blocked on your network): Cloudflare Realtime TURN, free tier.
    // Needs CLOUDFLARE_TURN_KEY_ID and CLOUDFLARE_TURN_API_TOKEN. Credentials are short-lived and generated per call.
    const cfKeyId = clean(process.env.CLOUDFLARE_TURN_KEY_ID), cfToken = clean(process.env.CLOUDFLARE_TURN_API_TOKEN);
    if (cfKeyId && cfToken) {
      try {
        const response = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(cfKeyId)}/credentials/generate`, {
          method: "POST",
          headers: { Authorization: `Bearer ${cfToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({ ttl: 86400 })
        });
        if (response.ok) {
          const data = await response.json();
          let servers = data.iceServers;
          if (servers && !Array.isArray(servers)) servers = [servers];
          if (Array.isArray(servers) && servers.length) {
            // Browsers reject/ignore port 53 URLs; keep only usable ones.
            servers = servers.map(server => ({ ...server, urls: [].concat(server.urls || []).filter(u => !/:53(\?|$)/.test(u)) })).filter(server => server.urls.length);
            return res.status(200).json({ iceServers: servers });
          }
        }
        console.error("Cloudflare TURN API returned", response.status);
      } catch (error) { console.error("Cloudflare TURN API failed:", error.message); }
    }

    // Preferred: ask Metered for the exact server list for YOUR app (hostname differs per account).
    const meteredDomain = (clean(process.env.METERED_DOMAIN) || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    const meteredKey = clean(process.env.METERED_API_KEY);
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
    const host = (clean(process.env.TURN_HOST) || "global.relay.metered.ca").replace(/^(turns?|stuns?):/, "").replace(/:\d+$/, "");
    const username = clean(process.env.TURN_USERNAME);
    const credential = clean(process.env.TURN_CREDENTIAL);
    if (!username || !credential) {
      return res.status(503).json({ error: "TURN credentials are not configured." });
    }
    // Any other provider: set TURN_URLS to a comma-separated list, e.g. "turn:relay.example.com:3478,turns:relay.example.com:443?transport=tcp"
    const customUrls = (clean(process.env.TURN_URLS) || "").split(",").map(u => u.trim()).filter(Boolean);
    if (customUrls.length) return res.status(200).json({ iceServers: [{ urls: customUrls, username, credential }] });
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
