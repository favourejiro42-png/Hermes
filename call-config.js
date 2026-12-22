// Calls try the direct route first (Google STUN) and fall back to the TURN relay only when the direct route fails.
// Needs TURN settings in Vercel (see turn-config.js). Without them calls stay direct.
export const USE_RELAY = true;
