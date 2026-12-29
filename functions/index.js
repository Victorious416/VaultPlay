const crypto = require("node:crypto");
const { initializeApp, getApp, getApps } = require("firebase-admin/app");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");

const REGION = "us-central1";
const RATE_LIMIT_COLLECTION = "igdbRateLimits";
const CACHE_COLLECTION = "igdbCache";

// Per-user rate limit (configurable)
const MAX_REQUESTS_PER_MINUTE = 30;
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 60 seconds

// Firestore response cache TTLs (configurable)
const TTL_RECOMMENDATIONS_MS = 6 * 60 * 60 * 1000; // 6 hours
const TTL_ACCLAIMED_MS = 24 * 60 * 60 * 1000; // 24 hours
const TTL_SEARCH_MS = 60 * 60 * 1000; // 1 hour
const TTL_GAME_DETAILS_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_SIMILAR_GAME_IDS = 15;

// Bucket Unix-second release_date comparisons to 1-hour slices so sliding
// recommendation queries share cache hits across devices and reloads.
const TIMESTAMP_CACHE_BUCKET_SEC = 3600;
const MAX_QUERY_LENGTH = 2000;
const ALLOWED_ENDPOINTS = new Set(["games"]);

const igdbClientId = defineSecret("IGDB_CLIENT_ID");
const igdbClientSecret = defineSecret("IGDB_CLIENT_SECRET");

// Explicitly ensure the `[DEFAULT]` Firebase Admin app exists — in Cloud Functions v2
// (firebase-functions v7), a named internal app can already be registered so
// `getApps().length` may be non-zero even when `[DEFAULT]` has not been initialized.
function ensureDefaultApp() {
  const existingDefault = getApps().find((app) => app.name === "[DEFAULT]");
  if (existingDefault) {
    return existingDefault;
  }
  try {
    return getApp();
  } catch {
    return initializeApp();
  }
}

ensureDefaultApp();

let adminDb = null;
function getDb() {
  if (!adminDb) {
    adminDb = getFirestore(ensureDefaultApp());
  }
  return adminDb;
}

// In-memory cache for the Twitch app access token across warm invocations
let cachedToken = null;
let tokenExpiresAt = 0;

function resetTokenCache() {
  cachedToken = null;
  tokenExpiresAt = 0;
}

async function getTwitchToken(clientId, clientSecret, fetchFn = fetch) {
  if (cachedToken && Date.now() < tokenExpiresAt - 60000) {
    return cachedToken;
  }

  const res = await fetchFn(
    `https://id.twitch.tv/oauth2/token?client_id=${encodeURIComponent(clientId)}&client_secret=${encodeURIComponent(clientSecret)}&grant_type=client_credentials`,
    { method: "POST" }
  );

  if (!res.ok) {
    throw new HttpsError("internal", "Failed to authenticate with Twitch/IGDB.");
  }

  const data = await res.json();
  cachedToken = data.access_token;
  tokenExpiresAt = Date.now() + Number(data.expires_in || 3600) * 1000;
  return cachedToken;
}

/**
 * Normalizes an endpoint + Apicalypse query for deterministic cache keying.
 * - Collapses extra whitespace
 * - Lowercases quoted search terms
 * - Buckets `first_release_date` Unix-second comparisons into 1-hour buckets
 */
function normalizeQueryForCache(rawQuery) {
  let normalized = rawQuery.trim().replace(/\s+/g, " ");
  normalized = normalized.replace(/\bsearch\s+"([^"]*)"/gi, (_match, term) => {
    return `search "${term.trim().toLowerCase()}"`;
  });
  normalized = normalized.replace(
    /\bfirst_release_date\s*([<>]=?|=)\s*(\d{9,11})\b/gi,
    (_match, op, secStr) => {
      const sec = Number(secStr);
      if (!Number.isFinite(sec)) return `first_release_date ${op} ${secStr}`;
      const bucketed = Math.floor(sec / TIMESTAMP_CACHE_BUCKET_SEC) * TIMESTAMP_CACHE_BUCKET_SEC;
      return `first_release_date ${op} ${bucketed}`;
    }
  );
  normalized = normalized.replace(
    /\bid\s*=\s*\(([\d,\s]+)\)/gi,
    (_match, listStr) => {
      const ids = Array.from(
        new Set(
          listStr
            .split(",")
            .map((s) => Number(s.trim()))
            .filter((n) => Number.isInteger(n) && n > 0)
        )
      ).sort((a, b) => a - b);
      return ids.length > 0 ? `id = (${ids.join(", ")})` : _match;
    }
  );
  return normalized;
}

function buildIgdbCacheKey(endpoint, rawQuery) {
  const normalized = normalizeQueryForCache(rawQuery);
  return crypto
    .createHash("sha256")
    .update(`${endpoint.toLowerCase()}:${normalized}`)
    .digest("hex");
}

function classifyIgdbQueryTtl(rawQuery) {
  const normalized = normalizeQueryForCache(rawQuery);
  if (
    /\bwhere\b[^;]*\bid\s*=\s*(\([\d,\s]+\)|\d+)/i.test(normalized) ||
    /\blimit\s+1\s*;/i.test(normalized)
  ) {
    return { category: "game_details", ttlMs: TTL_GAME_DETAILS_MS };
  }
  if (
    (/\btotal_rating\s*>=\s*\d+/i.test(normalized) && !/\bfirst_release_date\b/i.test(normalized)) ||
    /\btotal_rating_count\s*<=\s*\d+/i.test(normalized)
  ) {
    return { category: "acclaimed", ttlMs: TTL_ACCLAIMED_MS };
  }
  if (
    /\bsort\s+(hypes|total_rating|rating|follows|popularity)\b/i.test(normalized) ||
    /\bfirst_release_date\s*[<>]=?\s*\d+/i.test(normalized)
  ) {
    return { category: "recommendations", ttlMs: TTL_RECOMMENDATIONS_MS };
  }
  return { category: "search", ttlMs: TTL_SEARCH_MS };
}

/**
 * Trims raw IGDB game records down to only the fields VaultPlay consumes.
 * Keeps the exact array response shape expected by `src/api/igdbCloudClient.ts`.
 */
function trimIgdbPayload(rawPayload) {
  if (!Array.isArray(rawPayload)) {
    return rawPayload;
  }

  return rawPayload
    .filter((entry) => entry && typeof entry === "object")
    .map((game) => {
      const trimmed = {};
      if (typeof game.id === "number") trimmed.id = game.id;
      if (typeof game.name === "string") trimmed.name = game.name;
      if (typeof game.summary === "string" && game.summary.trim()) {
        trimmed.summary = game.summary.trim();
      }
      if (game.cover && typeof game.cover.image_id === "string" && game.cover.image_id.trim()) {
        trimmed.cover = { image_id: game.cover.image_id.trim() };
      }
      if (Array.isArray(game.videos)) {
        const firstVideo = game.videos.find(
          (v) => v && typeof v.video_id === "string" && v.video_id.trim()
        );
        if (firstVideo) {
          trimmed.videos = [{ video_id: firstVideo.video_id.trim() }];
        }
      }
      if (Array.isArray(game.genres)) {
        const genres = game.genres
          .filter((g) => g && typeof g.name === "string" && g.name.trim())
          .map((g) => ({ name: g.name.trim() }));
        if (genres.length > 0) trimmed.genres = genres;
      }
      if (Array.isArray(game.platforms)) {
        const platforms = game.platforms
          .filter((p) => p && typeof p === "object")
          .map((p) => {
            const out = {};
            if (typeof p.id === "number") out.id = p.id;
            if (typeof p.name === "string") out.name = p.name;
            if (typeof p.abbreviation === "string") out.abbreviation = p.abbreviation;
            return out;
          })
          .filter((p) => p.id !== undefined || p.name || p.abbreviation);
        if (platforms.length > 0) trimmed.platforms = platforms;
      }
      if (typeof game.first_release_date === "number" && Number.isFinite(game.first_release_date)) {
        trimmed.first_release_date = game.first_release_date;
      }
      if (Array.isArray(game.release_dates)) {
        const firstHuman = game.release_dates.find(
          (r) => r && typeof r.human === "string" && r.human.trim()
        );
        if (firstHuman) {
          trimmed.release_dates = [{ human: firstHuman.human.trim() }];
        }
      }
      if (typeof game.hypes === "number" && Number.isFinite(game.hypes)) {
        trimmed.hypes = game.hypes;
      }
      if (typeof game.total_rating === "number" && Number.isFinite(game.total_rating)) {
        trimmed.total_rating = game.total_rating;
      }
      if (typeof game.total_rating_count === "number" && Number.isFinite(game.total_rating_count)) {
        trimmed.total_rating_count = game.total_rating_count;
      }
      if (Array.isArray(game.similar_games)) {
        const similarIds = [];
        for (const entry of game.similar_games) {
          const numId =
            typeof entry === "number"
              ? entry
              : entry && typeof entry === "object" && typeof entry.id === "number"
                ? entry.id
                : null;
          if (typeof numId === "number" && Number.isInteger(numId) && numId > 0) {
            if (!similarIds.includes(numId)) {
              similarIds.push(numId);
              if (similarIds.length >= MAX_SIMILAR_GAME_IDS) break;
            }
          }
        }
        if (similarIds.length > 0) {
          trimmed.similar_games = similarIds;
        }
      }
      return trimmed;
    });
}

function getExpiresAtMs(data) {
  if (!data || typeof data !== "object") return 0;
  if (typeof data.expiresAtMs === "number" && Number.isFinite(data.expiresAtMs)) {
    return data.expiresAtMs;
  }
  if (data.expiresAt && typeof data.expiresAt.toMillis === "function") {
    return data.expiresAt.toMillis();
  }
  if (typeof data.expiresAt === "number" && Number.isFinite(data.expiresAt)) {
    return data.expiresAt;
  }
  return 0;
}

/**
 * Atomic per-user 60-second sliding-window rate limiter stored in `igdbRateLimits/{uid}`.
 */
async function enforceUserRateLimit(firestoreDb, uid, nowMs = Date.now(), maxPerMinute = MAX_REQUESTS_PER_MINUTE) {
  const docRef = firestoreDb.collection(RATE_LIMIT_COLLECTION).doc(uid);
  const windowCutoff = nowMs - RATE_LIMIT_WINDOW_MS;

  await firestoreDb.runTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    const data = snap.exists ? snap.data() || {} : {};

    let recentTimestamps = [];
    if (Array.isArray(data.timestamps)) {
      recentTimestamps = data.timestamps
        .filter((ts) => typeof ts === "number" && Number.isFinite(ts) && ts > windowCutoff && ts <= nowMs)
        .sort((a, b) => a - b);
    } else if (
      typeof data.windowStartMs === "number" &&
      data.windowStartMs > windowCutoff &&
      typeof data.count === "number" &&
      data.count > 0
    ) {
      recentTimestamps = Array(Math.min(data.count, maxPerMinute)).fill(data.windowStartMs);
    }

    if (recentTimestamps.length >= maxPerMinute) {
      const oldestInWindow = recentTimestamps[0];
      const retryAfterSec = Math.max(
        1,
        Math.ceil((oldestInWindow + RATE_LIMIT_WINDOW_MS - nowMs) / 1000)
      );
      throw new HttpsError(
        "resource-exhausted",
        `Rate limit exceeded (max ${maxPerMinute} requests per minute). Please wait ${retryAfterSec}s and try again.`
      );
    }

    recentTimestamps.push(nowMs);
    tx.set(docRef, {
      uid,
      count: recentTimestamps.length,
      windowStartMs: recentTimestamps[0],
      timestamps: recentTimestamps,
      updatedAt: Timestamp.fromMillis(nowMs),
      expiresAt: Timestamp.fromMillis(nowMs + RATE_LIMIT_WINDOW_MS),
    });
  });
}

async function fetchFromIgdb({ endpoint, query, clientId, clientSecret, fetchFn = fetch }) {
  let token = await getTwitchToken(clientId, clientSecret, fetchFn);
  const igdbUrl = `https://api.igdb.com/v4/${endpoint}`;

  let igdbRes = await fetchFn(igdbUrl, {
    method: "POST",
    headers: {
      "Client-ID": clientId,
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "text/plain",
    },
    body: query,
  });

  // Retry once automatically on HTTP 401 by refreshing the cached Twitch token
  if (igdbRes.status === 401) {
    resetTokenCache();
    token = await getTwitchToken(clientId, clientSecret, fetchFn);
    igdbRes = await fetchFn(igdbUrl, {
      method: "POST",
      headers: {
        "Client-ID": clientId,
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "Content-Type": "text/plain",
      },
      body: query,
    });
  }

  if (igdbRes.status === 429) {
    throw new HttpsError(
      "resource-exhausted",
      "IGDB rate limit reached. Please wait a moment and try again."
    );
  }

  if (!igdbRes.ok) {
    const errorText = await igdbRes.text();
    throw new HttpsError("internal", `IGDB API error (${igdbRes.status}): ${errorText}`);
  }

  return await igdbRes.json();
}

async function handleIgdbProxyRequest(request, deps = {}) {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new HttpsError("unauthenticated", "Sign in to access IGDB.");
  }

  const rawEndpoint =
    typeof request.data?.endpoint === "string" ? request.data.endpoint.trim().toLowerCase() : "games";
  const endpoint = rawEndpoint || "games";
  if (!ALLOWED_ENDPOINTS.has(endpoint)) {
    throw new HttpsError(
      "invalid-argument",
      `Unsupported IGDB endpoint "${endpoint}". Allowed endpoints: ${Array.from(ALLOWED_ENDPOINTS).join(", ")}.`
    );
  }

  const query = typeof request.data?.query === "string" ? request.data.query.trim() : "";
  if (!query) {
    throw new HttpsError("invalid-argument", "A valid IGDB query string is required.");
  }
  if (query.length > MAX_QUERY_LENGTH) {
    throw new HttpsError(
      "invalid-argument",
      `IGDB query exceeds maximum length of ${MAX_QUERY_LENGTH} characters.`
    );
  }

  const firestoreDb = deps.db || getDb();
  const fetchFn = deps.fetchFn || fetch;
  const nowMs = typeof deps.nowFn === "function" ? deps.nowFn() : Date.now();
  const maxRequestsPerMinute = deps.maxRequestsPerMinute ?? MAX_REQUESTS_PER_MINUTE;

  // 1. Atomic per-user rate limit check (runs before cache or upstream call)
  await enforceUserRateLimit(firestoreDb, uid, nowMs, maxRequestsPerMinute);

  // 2. Deterministic Firestore response cache lookup
  const cacheKey = buildIgdbCacheKey(endpoint, query);
  const { category, ttlMs } = classifyIgdbQueryTtl(query);
  const cacheRef = firestoreDb.collection(CACHE_COLLECTION).doc(cacheKey);

  try {
    const cachedSnap = await cacheRef.get();
    if (cachedSnap.exists) {
      const cachedData = cachedSnap.data();
      const expiresAtMs = getExpiresAtMs(cachedData);
      if (expiresAtMs > nowMs && Array.isArray(cachedData?.payload)) {
        return cachedData.payload;
      }
    }
  } catch (err) {
    // Non-fatal: continue to upstream IGDB fetch if cache read fails
    console.warn("igdbCache read failed; falling back to IGDB:", err?.message || err);
  }

  // 3. Cache miss or expired -> fetch from IGDB, trim payload, cache, and return
  const clientId = deps.clientId ?? igdbClientId.value();
  const clientSecret = deps.clientSecret ?? igdbClientSecret.value();
  const rawResult = await fetchFromIgdb({ endpoint, query, clientId, clientSecret, fetchFn });
  const trimmedResult = trimIgdbPayload(rawResult);

  try {
    await cacheRef.set({
      endpoint,
      category,
      payload: trimmedResult,
      cachedAtMs: nowMs,
      expiresAtMs: nowMs + ttlMs,
      expiresAt: Timestamp.fromMillis(nowMs + ttlMs),
    });
  } catch (err) {
    // Non-fatal: still return fresh IGDB data to the user
    console.warn("igdbCache write failed:", err?.message || err);
  }

  return trimmedResult;
}

exports.igdbProxy = onCall(
  {
    region: REGION,
    secrets: [igdbClientId, igdbClientSecret],
    cors: true,
  },
  async (request) => handleIgdbProxyRequest(request)
);

// Non-enumerable test hooks so Firebase CLI trigger discovery only sees `igdbProxy`
Object.defineProperty(exports, "_test", {
  enumerable: false,
  value: {
    MAX_REQUESTS_PER_MINUTE,
    RATE_LIMIT_WINDOW_MS,
    TTL_RECOMMENDATIONS_MS,
    TTL_ACCLAIMED_MS,
    TTL_SEARCH_MS,
    TTL_GAME_DETAILS_MS,
    MAX_SIMILAR_GAME_IDS,
    normalizeQueryForCache,
    buildIgdbCacheKey,
    classifyIgdbQueryTtl,
    trimIgdbPayload,
    enforceUserRateLimit,
    handleIgdbProxyRequest,
    ensureDefaultApp,
    getDb,
    resetTokenCache,
  },
});
