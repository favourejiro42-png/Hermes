// Calls use ONLY Google's public STUN server by default. This is the setup that connected on the real phones.
// Set USE_RELAY to true ONLY when you have a TURN relay that really works (see api/turn-config.js);
// a relay that cannot be reached just adds errors and delays. You can also test it per-visit with /?relay=1
export const USE_RELAY = false;
