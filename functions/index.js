const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");

const igdbClientId = defineSecret("IGDB_CLIENT_ID");
const igdbClientSecret = defineSecret("IGDB_CLIENT_SECRET");

// In-memory cache for the Twitch app access token across warm invocations
let cachedToken = null;
let tokenExpiresAt = 0;

async function getTwitchToken(clientId, clientSecret) {
  if (cachedToken && Date.now() < tokenExpiresAt - 60000) {
    return cachedToken;
  }

  const res = await fetch(
    `https://id.twitch.tv/oauth2/token?client_id=${encodeURIComponent(clientId)}&client_secret=${encodeURIComponent(clientSecret)}&grant_type=client_credentials`,
    { method: "POST" }
  );

  if (!res.ok) {
    throw new HttpsError("internal", "Failed to authenticate with Twitch/IGDB.");
  }

  const data = await res.json();
  cachedToken = data.access_token;
  tokenExpiresAt = Date.now() + data.expires_in * 1000;
  return cachedToken;
}

exports.igdbProxy = onCall(
  {
    secrets: [igdbClientId, igdbClientSecret],
    cors: true,
  },
  async (request) => {
    // Only allow signed-in VaultPlay users to query your IGDB quota
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Sign in to access IGDB.");
    }

    const endpoint = request.data?.endpoint || "games";
    const query = request.data?.query || "";

    if (!query || typeof query !== "string") {
      throw new HttpsError("invalid-argument", "A valid IGDB query string is required.");
    }

    const clientId = igdbClientId.value();
    const clientSecret = igdbClientSecret.value();
    const token = await getTwitchToken(clientId, clientSecret);

    const igdbRes = await fetch(`https://api.igdb.com/v4/${endpoint}`, {
      method: "POST",
      headers: {
        "Client-ID": clientId,
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "Content-Type": "text/plain",
      },
      body: query,
    });

    if (!igdbRes.ok) {
      const errorText = await igdbRes.text();
      throw new HttpsError("internal", `IGDB API error (${igdbRes.status}): ${errorText}`);
    }

    return await igdbRes.json();
  }
);