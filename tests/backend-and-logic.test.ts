import fs from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiApp } from '../server/app.js';
import { TtlCache } from '../server/cache.js';
import { ConfigStore, maskClientId } from '../server/configStore.js';
import { normalizePlatforms } from '../server/platformNormalizer.js';
import { CheapSharkProvider } from '../server/providers/cheapSharkProvider.js';
import { IgdbProvider } from '../server/providers/igdbProvider.js';
import {
  DEFAULT_RECOMMENDATIONS_TTL_MS,
  RecommendationsService,
} from '../server/providers/recommendationsService.js';
import { CatalogSearchService } from '../server/providers/searchService.js';
import {
  cleanAbsoluteDir,
  resolveDataDir,
  resolveEnvFilePath,
  resolveRuntimeBaseDir,
} from '../server/runtimePaths.js';
import { LIBRARY_FILENAME, LibraryStorage } from '../server/storage.js';
import { TwitchTokenManager, type FetchLike } from '../server/twitchAuth.js';
import {
  buildIgdbGamesByIdsQuery,
  buildIgdbRecommendationsQuery,
  getRecommendationMinReleaseMs,
  getRecommendationMinReleaseUnixSec,
  isWithinRecommendationReleaseWindow,
} from '../shared/igdbMapping.js';
import { normalizeLayoutMode, sanitizeLibraryPayload } from '../shared/librarySanitizer.js';
import { LAYOUT_MODES, type GameItem, type LibraryState, type RecommendedGame } from '../shared/types.js';
import {
  API_BASE_URL_CHANGED_EVENT,
  API_BASE_URL_STORAGE_KEY,
  LOCAL_BACKEND_OVERRIDE_KEY,
  getStoredApiBaseUrl,
  resolveApiUrl,
  setStoredApiBaseUrl,
  shouldUseCloudIgdbProxy,
  validateApiBaseUrl,
} from '../src/api/client.js';
import {
  SIMILAR_CACHE_STORAGE_KEY,
  SIMILAR_CACHE_TTL_MS,
  cloudCheckIgdbStatus,
  cloudGetPersonalizedSignals,
  cloudGetPreviewMedia,
  cloudGetRecommendations,
  cloudSearchCatalog,
  cloudTestIgdbConnection,
  resetIgdbCloudClientState,
  selectTopAnchorLibraryGames,
} from '../src/api/igdbCloudClient.js';
import { formatFirebaseAuthError } from '../src/hooks/useAuth.js';
import {
  moveOrReorderGames,
  sortGamesForCategory,
} from '../src/hooks/useLibrary.js';
import {
  IGDB_FUNCTIONS_REGION,
  IGDB_PROXY_FUNCTION_NAME,
  signInWithGoogleFirebase,
  signOutFirebase,
  type GoogleSignInDeps,
} from '../src/lib/firebase.js';
import {
  computeFirestoreSyncBatch,
  deserializeGameFromFirestore,
  serializeComparableUserDoc,
  serializeGameForFirestore,
} from '../src/lib/firestoreLibrary.js';
import { resolveBackNavigationAction } from '../src/utils/backNavigation.js';
import {
  DESKTOP_GAME_ROW_LAYOUT,
  getDesktopGameRowGridClass,
  getDesktopPlatformClusterClass,
  resolveColumnVisibleGames,
  shouldInsertAfterOnSameColumnDrop,
  shouldShowDesktopPlatinumToggle,
} from '../src/utils/gameRowLayout.js';
import {
  MOBILE_TOUCH_DRAG_ACTIVATION,
  POST_GESTURE_CLICK_SUPPRESS_MS,
  ROW_LONG_PRESS_MS,
  TOUCH_CONTEXT_MENU_GUARD_MS,
  hasExceededLongPressMoveTolerance,
} from '../src/utils/longPress.js';
import {
  DEFAULT_DEVICE_PREFERENCES,
  DEFAULT_UI_ZOOM,
  DEVICE_PREFS_STORAGE_KEY_PREFIX,
  UNRATED_SCORE_PILL_CLASS,
  clampUiZoomPercent,
  getScoreRatingBadgeClass,
  getTenPointPillClass,
  getVisibleCategoryStatuses,
  matchesNumericRatingFilter,
  normalizeDevicePreferences,
  patchDevicePreferences,
  readDevicePreferences,
  resolveDeviceProfile,
  seedDevicePreferencesIfUnset,
  stepUiZoomPercent,
  writeDevicePreferences,
} from '../src/utils/preferences.js';
import {
  FRESHNESS_PRUNE_AGE_MS,
  FRESHNESS_RECENT_WINDOW_MS,
  buildForYouSpotlightDeck,
  buildShuffledSpotlightDeck,
  buildSmartSpotlightDeck,
  buildTasteProfile,
  computeFreshnessMultiplier,
  computeSmartCategoryCadence,
  computeSpotlightDragOffset,
  detectSwipeAxis,
  filterEligibleRecommendations,
  fisherYatesShuffle,
  formatGenreLabel,
  pruneRecentlyShownMap,
  reconcileSpotlightDeck,
  resolveSpotlightSwipeAction,
} from '../src/utils/recommendations.js';
import { formatReleaseDatePill, isFutureRelease } from '../src/utils/releaseDate.js';
import {
  GITHUB_LATEST_RELEASE_FALLBACK_URL,
  UPDATE_CHECK_STORAGE_KEY,
  UPDATE_CHECK_TTL_MS,
  checkForAppUpdate,
  compareSemver,
  getCurrentAppVersion,
  isNewerSemver,
  parseSemver,
  sanitizeGitHubReleaseUrl,
} from '../src/utils/updateChecker.js';
import { parseVideoSource } from '../src/utils/video.js';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'game-tracker-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('1. Persistence & Atomic Writes (LibraryStorage)', () => {
  it('returns an empty default state when missing, auto-creates dataDir, seeds via restoreSampleData, and writes atomically to vaultplay-library.json', async () => {
    const parentDir = await makeTempDir();
    const dataDir = path.join(parentDir, 'nested-data');
    const storage1 = new LibraryStorage(dataDir);

    expect(storage1.getFilePath()).toBe(path.join(dataDir, LIBRARY_FILENAME));

    const empty = await storage1.getLibrary();
    expect(empty.version).toBe(1);
    expect(empty.seeded).toBe(false);
    expect(empty.games).toEqual([]);
    expect(await fs.readdir(dataDir)).toEqual([]);

    const seeded = await storage1.restoreSampleData();
    expect(seeded.games).toHaveLength(5);
    expect(new Set(seeded.games.map((g) => g.status))).toEqual(
      new Set(['now_playing', 'in_queue', 'upcoming', 'completed', 'paused_dropped'])
    );
    expect(seeded.games.find((g) => g.id === 'seed-zelda-totk')?.platinumed).toBe(true);
    expect(await fs.readdir(dataDir)).toEqual([LIBRARY_FILENAME]);

    const updatedGames = seeded.games.map((g) =>
      g.id === 'seed-hades-ii'
        ? {
            ...g,
            notes: 'Updated run note',
            sentiment: 'like' as const,
            summary: 'Custom brief overview',
            videoUrl: 'https://youtu.be/l-iHDj3EwdI',
          }
        : g
    );
    await storage1.saveLibrary({
      ...seeded,
      games: updatedGames,
      preferences: {
        pausedColumnCollapsed: true,
        categorySorts: { completed: 'year_desc', in_queue: 'name_asc' },
      },
    });

    const storage2 = new LibraryStorage(dataDir);
    const reloaded = await storage2.getLibrary();
    expect(reloaded.preferences.pausedColumnCollapsed).toBe(true);
    expect(reloaded.preferences.categorySorts).toEqual({
      completed: 'year_desc',
      in_queue: 'name_asc',
    });
    expect(reloaded.games.find((g) => g.id === 'seed-hades-ii')?.notes).toBe('Updated run note');
    expect(reloaded.games.find((g) => g.id === 'seed-hades-ii')?.summary).toBe('Custom brief overview');
    expect(reloaded.games.find((g) => g.id === 'seed-hades-ii')?.videoUrl).toBe('https://youtu.be/l-iHDj3EwdI');
    expect(reloaded.games.find((g) => g.id === 'seed-zelda-totk')?.platinumed).toBe(true);

    const cleared = await storage2.clearSampleData();
    expect(cleared.games).toHaveLength(0);

    const imported = await storage2.importLibrary([
      {
        id: 'custom-1',
        title: 'Clair Obscur: Expedition 33',
        status: 'now_playing',
        order: 9,
        platforms: ['pc'],
      },
      {
        id: 'custom-2',
        title: 'Hollow Knight: Silksong',
        status: 'now_playing',
        order: 2,
        platforms: ['switch', 'pc'],
      },
      {
        id: 'custom-3',
        title: 'Astro Bot',
        status: 'completed',
        order: 0,
        platforms: ['playstation'],
        platinumed: true,
      },
    ]);
    expect(imported.games).toHaveLength(3);
    expect(imported.games[0].id).toBe('custom-2');
    expect(imported.games[0].order).toBe(0);
    expect(imported.games[1].id).toBe('custom-1');
    expect(imported.games[1].order).toBe(1);
    expect(imported.games.find((g) => g.id === 'custom-3')?.platinumed).toBe(true);
    expect((await fs.readdir(dataDir)).filter((f) => f.endsWith('.tmp'))).toHaveLength(0);
  });
});

describe('2. Twitch OAuth Token Manager', () => {
  it('caches tokens across calls, refreshes proactively before expiry, and retries once on HTTP 401', async () => {
    let nowMs = 1_000_000;
    let tokenCounter = 0;

    const fetchMock = vi.fn<FetchLike>(async (input) => {
      const url = String(input);
      if (url.includes('id.twitch.tv/oauth2/token')) {
        tokenCounter += 1;
        return new Response(
          JSON.stringify({
            access_token: `token-${tokenCounter}`,
            expires_in: 120,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // First IGDB call fails with 401, retry succeeds
      if (url.includes('api.igdb.com/v4/games')) {
        if (tokenCounter <= 2) {
          return new Response('Unauthorized', { status: 401 });
        }
        return new Response(
          JSON.stringify([
            {
              id: 77,
              name: 'Elden Ring',
              cover: { image_id: 'co4jni' },
              platforms: [{ name: 'PC (Microsoft Windows)', abbreviation: 'PC' }],
              first_release_date: 1645747200,
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      throw new Error(`Unexpected URL: ${url}`);
    });

    const tokenManager = new TwitchTokenManager(fetchMock, () => nowMs);

    // Cached across rapid calls -> 1 token fetch
    const t1 = await tokenManager.getAccessToken('cid', 'sec');
    const t2 = await tokenManager.getAccessToken('cid', 'sec');
    expect(t1).toBe('token-1');
    expect(t2).toBe('token-1');
    expect(tokenCounter).toBe(1);

    // Advance into <60s remaining window -> proactive refresh
    nowMs += 65_000;
    const t3 = await tokenManager.getAccessToken('cid', 'sec');
    expect(t3).toBe('token-2');
    expect(tokenCounter).toBe(2);

    // 401 from IGDB triggers invalidate + single retry with token-3
    const igdb = new IgdbProvider(tokenManager, fetchMock, 0);
    const searchRes = await igdb.search('Elden Ring', 'cid', 'sec');
    expect(tokenCounter).toBe(3);
    expect(searchRes.results).toHaveLength(1);
    expect(searchRes.results[0].coverUrl).toBe(
      'https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co4jni.jpg'
    );
  });
});

describe('3. IGDB Provider, Platform Normalization & 10-Min Response Cache', () => {
  it('formats Apicalypse query, normalizes all 6 platforms, and hits 10-min TTL cache on repeat queries', async () => {
    expect(
      normalizePlatforms([
        { name: 'PlayStation 5', abbreviation: 'PS5' },
        { name: 'Xbox Series X|S', abbreviation: 'XSX' },
        { name: 'Nintendo Switch', abbreviation: 'Switch' },
        { name: 'PC (Microsoft Windows)', abbreviation: 'PC' },
        { name: 'Steam Deck', abbreviation: 'Steam Deck' },
        { name: 'iOS', abbreviation: 'iOS' },
        { name: 'Android' },
      ])
    ).toEqual(['playstation', 'xbox', 'switch', 'pc', 'steam_deck', 'mobile']);

    const dataDir = await makeTempDir();
    const prevId = process.env.IGDB_CLIENT_ID;
    const prevSecret = process.env.IGDB_CLIENT_SECRET;
    delete process.env.IGDB_CLIENT_ID;
    delete process.env.IGDB_CLIENT_SECRET;

    try {
      const configStore = new ConfigStore(dataDir);
      await configStore.saveUiCredentials('my_client_id', 'my_client_secret');

      let igdbCalls = 0;
      let lastBody = '';
      const fetchMock = vi.fn<FetchLike>(async (input, init) => {
        const url = String(input);
        if (url.includes('id.twitch.tv/oauth2/token')) {
          return new Response(JSON.stringify({ access_token: 'abc', expires_in: 3600 }), {
            status: 200,
          });
        }
        if (url.includes('api.igdb.com/v4/games')) {
          igdbCalls += 1;
          lastBody = String(init?.body ?? '');
          return new Response(
            JSON.stringify([
              {
                id: 119133,
                name: 'Hades II',
                summary: 'Battle beyond the Underworld.',
                videos: [{ video_id: 'l-iHDj3EwdI' }],
                cover: { image_id: 'co89ab' },
                platforms: [
                  { name: 'PC (Microsoft Windows)', abbreviation: 'PC' },
                  { name: 'Steam Deck', abbreviation: 'Steam Deck' },
                ],
                first_release_date: 1758758400,
                release_dates: [{ human: 'Sep 25, 2025' }],
              },
            ]),
            { status: 200 }
          );
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

      const tokenManager = new TwitchTokenManager(fetchMock);
      const igdbProvider = new IgdbProvider(tokenManager, fetchMock, 0);
      const cheapSharkProvider = new CheapSharkProvider(fetchMock);
      const cache = new TtlCache<Awaited<ReturnType<CatalogSearchService['search']>>>(10 * 60 * 1000);
      const service = new CatalogSearchService(configStore, igdbProvider, cheapSharkProvider, cache);

      const first = await service.search('Hades "II"');
      expect(first.provider).toBe('igdb');
      expect(first.cached).toBe(false);
      expect(lastBody).toBe(
        'search "Hades II"; fields name, summary, videos.video_id, cover.image_id, platforms.name, platforms.abbreviation, first_release_date, release_dates.human; limit 12;'
      );
      expect(first.results[0].summary).toBe('Battle beyond the Underworld.');
      expect(first.results[0].videoUrl).toBe('https://www.youtube.com/watch?v=l-iHDj3EwdI');
      expect(first.results[0].platforms).toEqual(['pc', 'steam_deck']);
      expect(first.results[0].coverUrl).toBe(
        'https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co89ab.jpg'
      );

      const second = await service.search('  hades "ii"  ');
      expect(second.cached).toBe(true);
      expect(igdbCalls).toBe(1);
    } finally {
      if (prevId !== undefined) process.env.IGDB_CLIENT_ID = prevId;
      if (prevSecret !== undefined) process.env.IGDB_CLIENT_SECRET = prevSecret;
    }
  });
});

describe('4. Zero-Config CheapShark Fallback & Secret Masking', () => {
  it('falls back to CheapShark, upgrades Steam portrait covers, handles offline errors, and masks secrets', async () => {
    const dataDir = await makeTempDir();
    const prevId = process.env.IGDB_CLIENT_ID;
    const prevSecret = process.env.IGDB_CLIENT_SECRET;
    delete process.env.IGDB_CLIENT_ID;
    delete process.env.IGDB_CLIENT_SECRET;

    try {
      let failNetwork = false;
      const fetchMock = vi.fn<FetchLike>(async (input) => {
        if (failNetwork) {
          throw new Error('ENOTFOUND');
        }
        const url = String(input);
        expect(url).toContain('cheapshark.com/api/1.0/games');
        return new Response(
          JSON.stringify([
            {
              gameID: '248864',
              steamAppID: '1145350',
              external: 'Hades II',
              thumb: 'https://shared.fastly.steamstatic.com/thumb.jpg',
            },
          ]),
          { status: 200 }
        );
      });

      const app = createApiApp({ dataDir, fetchFn: fetchMock });
      const server = http.createServer(app);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      const baseUrl = `http://127.0.0.1:${port}`;

      try {
        const statusRes = await fetch(`${baseUrl}/settings/status`);
        expect(statusRes.status).toBe(200);
        const statusJson = (await statusRes.json()) as Record<string, unknown>;
        expect(statusJson.activeProvider).toBe('cheapshark');
        expect(statusJson.clientSecret).toBeUndefined();

        const searchRes = await fetch(`${baseUrl}/search?q=hades`);
        expect(searchRes.status).toBe(200);
        const searchJson = (await searchRes.json()) as {
          provider: string;
          fallbackActive: boolean;
          results: Array<{ coverUrl: string; fallbackCoverUrl: string }>;
        };
        expect(searchJson.provider).toBe('cheapshark');
        expect(searchJson.fallbackActive).toBe(true);
        expect(searchJson.results[0].coverUrl).toBe(
          'https://cdn.cloudflare.steamstatic.com/steam/apps/1145350/library_600x900.jpg'
        );

        // Offline resilience returns 200 with networkUnavailable instead of 500
        failNetwork = true;
        const offlineRes = await fetch(`${baseUrl}/search?q=zelda`);
        expect(offlineRes.status).toBe(200);
        const offlineJson = (await offlineRes.json()) as { networkUnavailable?: boolean };
        expect(offlineJson.networkUnavailable).toBe(true);

        // Verify maskClientId never exposes secret or full ID
        expect(maskClientId('abcdefghijklmnop')).toBe('abcd••••mnop');
        expect(maskClientId('short')).toBe('••••');
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    } finally {
      if (prevId !== undefined) process.env.IGDB_CLIENT_ID = prevId;
      if (prevSecret !== undefined) process.env.IGDB_CLIENT_SECRET = prevSecret;
    }
  });
});

describe('5. Reordering & Release Date Logic', () => {
  it('reorders within column, moves across columns cleanly, and classifies future release dates', () => {
    const baseGames: GameItem[] = [
      {
        id: 'g1',
        title: 'Game One',
        status: 'in_queue',
        order: 0,
        platforms: ['pc'],
        coverUrl: null,
        customCoverUrl: null,
        firstReleaseTimestamp: null,
        releaseDateHuman: null,
        sentiment: null,
        notes: '',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'g2',
        title: 'Game Two (Hidden by filter)',
        status: 'in_queue',
        order: 1,
        platforms: ['switch'],
        coverUrl: null,
        customCoverUrl: null,
        firstReleaseTimestamp: null,
        releaseDateHuman: null,
        sentiment: null,
        notes: '',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'g3',
        title: 'Game Three',
        status: 'in_queue',
        order: 2,
        platforms: ['pc'],
        coverUrl: null,
        customCoverUrl: null,
        firstReleaseTimestamp: null,
        releaseDateHuman: null,
        sentiment: null,
        notes: '',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ];

    // Reorder g3 above g1 while g2 stays intact
    const reordered = moveOrReorderGames(baseGames, 'g3', 'in_queue', 'g1', false);
    const inQueue = reordered
      .filter((g) => g.status === 'in_queue')
      .sort((a, b) => a.order - b.order);
    expect(inQueue.map((g) => g.id)).toEqual(['g3', 'g1', 'g2']);
    expect(inQueue.map((g) => g.order)).toEqual([0, 1, 2]);

    // Move g1 to now_playing
    const moved = moveOrReorderGames(reordered, 'g1', 'now_playing');
    expect(moved.find((g) => g.id === 'g1')?.status).toBe('now_playing');
    expect(
      moved
        .filter((g) => g.status === 'in_queue')
        .sort((a, b) => a.order - b.order)
        .map((g) => g.id)
    ).toEqual(['g3', 'g2']);

    // Release date helpers
    const now = Date.UTC(2026, 11, 11);
    expect(isFutureRelease(Date.UTC(2027, 10, 15), 'Nov 2027', now)).toBe(true);
    expect(isFutureRelease(null, 'TBA', now)).toBe(true);
    expect(isFutureRelease(Date.UTC(2024, 9, 11), 'Oct 2024', now)).toBe(false);
    expect(formatReleaseDatePill(Date.UTC(2027, 10, 15), null)).toBe('Nov 2027');
    expect(formatReleaseDatePill(null, null)).toBe('TBA');
  });

  it('sorts games within a category by manual, name, and release year with TBA last', () => {
    const sample: GameItem[] = [
      {
        id: 's1',
        title: 'Zelda',
        status: 'in_queue',
        order: 0,
        platforms: ['switch'],
        coverUrl: null,
        customCoverUrl: null,
        firstReleaseTimestamp: Date.UTC(2023, 4, 12),
        releaseDateHuman: 'May 2023',
        sentiment: null,
        notes: '',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 's2',
        title: 'Astro Bot',
        status: 'in_queue',
        order: 1,
        platforms: ['playstation'],
        coverUrl: null,
        customCoverUrl: null,
        firstReleaseTimestamp: null,
        releaseDateHuman: 'Sep 2024',
        sentiment: null,
        notes: '',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 's3',
        title: 'Mystery TBA',
        status: 'in_queue',
        order: 2,
        platforms: ['pc'],
        coverUrl: null,
        customCoverUrl: null,
        firstReleaseTimestamp: null,
        releaseDateHuman: 'TBA',
        sentiment: null,
        notes: '',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ];

    expect(sortGamesForCategory(sample, 'manual').map((g) => g.id)).toEqual(['s1', 's2', 's3']);
    expect(sortGamesForCategory(sample, 'name_asc').map((g) => g.id)).toEqual(['s2', 's3', 's1']);
    expect(sortGamesForCategory(sample, 'name_desc').map((g) => g.id)).toEqual(['s1', 's3', 's2']);
    expect(sortGamesForCategory(sample, 'year_desc').map((g) => g.id)).toEqual(['s2', 's1', 's3']);
    expect(sortGamesForCategory(sample, 'year_asc').map((g) => g.id)).toEqual(['s1', 's2', 's3']);
  });

  it('parses YouTube and direct video trailer URLs for muted autoplay', () => {
    const ytWatch = parseVideoSource('https://www.youtube.com/watch?v=l-iHDj3EwdI');
    expect(ytWatch?.type).toBe('youtube');
    if (ytWatch?.type === 'youtube') {
      expect(ytWatch.videoId).toBe('l-iHDj3EwdI');
      expect(ytWatch.embedUrl).toContain('autoplay=1');
      expect(ytWatch.embedUrl).toContain('mute=1');
      expect(ytWatch.embedUrl).not.toContain('loop=1');
      expect(ytWatch.embedUrl).toContain('controls=0');
      expect(ytWatch.embedUrl).toContain('modestbranding=1');
      expect(ytWatch.embedUrl).toContain('rel=0');
      expect(ytWatch.embedUrl).toContain('iv_load_policy=3');
      expect(ytWatch.embedUrl).toContain('playsinline=1');
      expect(ytWatch.embedUrl).toContain('enablejsapi=1');
    }

    const ytShort = parseVideoSource('https://youtu.be/uHGShqcAHlQ');
    expect(ytShort?.type).toBe('youtube');

    const ytEmbed = parseVideoSource('https://www.youtube.com/embed/54dabgZJ5YA');
    expect(ytEmbed?.type).toBe('youtube');

    const mp4 = parseVideoSource('https://cdn.example.com/trailers/game.mp4');
    expect(mp4).toEqual({ type: 'direct', url: 'https://cdn.example.com/trailers/game.mp4' });

    const webm = parseVideoSource('https://cdn.example.com/trailers/game.webm');
    expect(webm).toEqual({ type: 'direct', url: 'https://cdn.example.com/trailers/game.webm' });

    expect(parseVideoSource('not-a-valid-url')).toBeNull();
    expect(parseVideoSource('')).toBeNull();
  });
});

describe('8. Clean-Launch Storage Selection & Setup API', () => {
  async function startTestServer(app: ReturnType<typeof createApiApp>): Promise<{
    baseUrl: string;
    close: () => Promise<void>;
  }> {
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    return {
      baseUrl: `http://127.0.0.1:${port}`,
      close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    };
  }

  it('requires storage choice on clean launch, guards library routes, persists appdata choice, and auto-detects it on relaunch', async () => {
    const portableDataDir = await makeTempDir();
    const appDataDir = await makeTempDir();

    const app1 = createApiApp({ storageChoices: { portableDataDir, appDataDir } });
    const srv1 = await startTestServer(app1);
    try {
      const statusRes = await fetch(`${srv1.baseUrl}/setup/status`);
      expect(statusRes.status).toBe(200);
      const statusJson = (await statusRes.json()) as {
        needsStorageChoice: boolean;
        portableDataDir: string;
        appDataDir: string;
        igdb: { igdbConfigured: boolean };
      };
      expect(statusJson.needsStorageChoice).toBe(true);
      expect(statusJson.portableDataDir).toBe(portableDataDir);
      expect(statusJson.appDataDir).toBe(appDataDir);

      // Guarded until user picks a storage location
      const libBefore = await fetch(`${srv1.baseUrl}/library`);
      expect(libBefore.status).toBe(409);

      // Neither folder has been written to yet
      expect(await fs.readdir(portableDataDir)).toHaveLength(0);
      expect(await fs.readdir(appDataDir)).toHaveLength(0);

      // Choose AppData
      const chooseRes = await fetch(`${srv1.baseUrl}/setup/storage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'appdata' }),
      });
      expect(chooseRes.status).toBe(200);
      const chosenJson = (await chooseRes.json()) as {
        needsStorageChoice: boolean;
        activeStorageMode: string;
        activeDataDir: string;
      };
      expect(chosenJson.needsStorageChoice).toBe(false);
      expect(chosenJson.activeStorageMode).toBe('appdata');
      expect(chosenJson.activeDataDir).toBe(appDataDir);

      expect(await fs.readdir(portableDataDir)).toHaveLength(0);
      expect(await fs.readdir(appDataDir)).toContain(LIBRARY_FILENAME);

      const libAfter = await fetch(`${srv1.baseUrl}/library`);
      expect(libAfter.status).toBe(200);
    } finally {
      await srv1.close();
    }

    // Fresh launch auto-detects appdata and skips the storage prompt
    const app2 = createApiApp({ storageChoices: { portableDataDir, appDataDir } });
    const srv2 = await startTestServer(app2);
    try {
      const statusRes = await fetch(`${srv2.baseUrl}/setup/status`);
      const statusJson = (await statusRes.json()) as {
        needsStorageChoice: boolean;
        activeStorageMode: string;
        activeDataDir: string;
      };
      expect(statusJson.needsStorageChoice).toBe(false);
      expect(statusJson.activeStorageMode).toBe('appdata');
      expect(statusJson.activeDataDir).toBe(appDataDir);
    } finally {
      await srv2.close();
    }
  });

  it('persists portable choice only to portableDataDir and auto-detects it on relaunch', async () => {
    const portableDataDir = await makeTempDir();
    const appDataDir = await makeTempDir();

    const app1 = createApiApp({ storageChoices: { portableDataDir, appDataDir } });
    const srv1 = await startTestServer(app1);
    try {
      const chooseRes = await fetch(`${srv1.baseUrl}/setup/storage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'portable' }),
      });
      expect(chooseRes.status).toBe(200);
      const chosenJson = (await chooseRes.json()) as {
        needsStorageChoice: boolean;
        activeStorageMode: string;
        activeDataDir: string;
      };
      expect(chosenJson.needsStorageChoice).toBe(false);
      expect(chosenJson.activeStorageMode).toBe('portable');
      expect(chosenJson.activeDataDir).toBe(portableDataDir);

      expect(await fs.readdir(portableDataDir)).toContain(LIBRARY_FILENAME);
      expect(await fs.readdir(appDataDir)).toHaveLength(0);
    } finally {
      await srv1.close();
    }

    const app2 = createApiApp({ storageChoices: { portableDataDir, appDataDir } });
    const srv2 = await startTestServer(app2);
    try {
      const statusRes = await fetch(`${srv2.baseUrl}/setup/status`);
      const statusJson = (await statusRes.json()) as {
        needsStorageChoice: boolean;
        activeStorageMode: string;
        activeDataDir: string;
      };
      expect(statusJson.needsStorageChoice).toBe(false);
      expect(statusJson.activeStorageMode).toBe('portable');
      expect(statusJson.activeDataDir).toBe(portableDataDir);
    } finally {
      await srv2.close();
    }
  });

  it('auto-detects existing igdb-config.json in appDataDir even without library.json', async () => {
    const portableDataDir = await makeTempDir();
    const appDataDir = await makeTempDir();
    const prevId = process.env.IGDB_CLIENT_ID;
    const prevSecret = process.env.IGDB_CLIENT_SECRET;
    delete process.env.IGDB_CLIENT_ID;
    delete process.env.IGDB_CLIENT_SECRET;

    await fs.writeFile(
      path.join(appDataDir, 'igdb-config.json'),
      JSON.stringify({
        clientId: 'test-client-1234',
        clientSecret: 'test-secret-5678',
        updatedAt: new Date().toISOString(),
      }),
      'utf8'
    );

    const app = createApiApp({ storageChoices: { portableDataDir, appDataDir } });
    const srv = await startTestServer(app);
    try {
      const statusRes = await fetch(`${srv.baseUrl}/setup/status`);
      const statusJson = (await statusRes.json()) as {
        needsStorageChoice: boolean;
        activeStorageMode: string;
        activeDataDir: string;
        igdb: { igdbConfigured: boolean };
      };
      expect(statusJson.needsStorageChoice).toBe(false);
      expect(statusJson.activeStorageMode).toBe('appdata');
      expect(statusJson.activeDataDir).toBe(appDataDir);
      expect(statusJson.igdb.igdbConfigured).toBe(true);
    } finally {
      await srv.close();
      if (prevId !== undefined) process.env.IGDB_CLIENT_ID = prevId;
      if (prevSecret !== undefined) process.env.IGDB_CLIENT_SECRET = prevSecret;
    }
  });
});

describe('9. Strict .env-Only Auth & /api/igdb/search Proxy', () => {
  it('uses server-side env vars for /igdb/search and /settings/test-igdb without exposing clientSecret', async () => {
    const dataDir = await makeTempDir();
    const prevId = process.env.IGDB_CLIENT_ID;
    const prevSecret = process.env.IGDB_CLIENT_SECRET;
    process.env.IGDB_CLIENT_ID = 'env_client_id_1234';
    process.env.IGDB_CLIENT_SECRET = 'super_secret_env_value';

    let tokenCalls = 0;
    let lastClientIdHeader = '';
    let lastAuthHeader = '';

    const fetchMock = vi.fn<FetchLike>(async (input, init) => {
      const url = String(input);
      if (url.includes('id.twitch.tv/oauth2/token')) {
        tokenCalls += 1;
        return new Response(JSON.stringify({ access_token: 'tok_env_1', expires_in: 3600 }), {
          status: 200,
        });
      }
      if (url.includes('api.igdb.com/v4/games')) {
        const headers = new Headers(init?.headers);
        lastClientIdHeader = headers.get('Client-ID') ?? '';
        lastAuthHeader = headers.get('Authorization') ?? '';
        return new Response(
          JSON.stringify([
            {
              id: 42,
              name: 'Cyberpunk 2077',
              cover: { image_id: 'co4hk8' },
              platforms: [{ name: 'PC (Microsoft Windows)', abbreviation: 'PC' }],
            },
          ]),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const app = createApiApp({ dataDir, fetchFn: fetchMock });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const statusRes = await fetch(`${baseUrl}/settings/status`);
      expect(statusRes.status).toBe(200);
      const statusJson = (await statusRes.json()) as Record<string, unknown>;
      expect(statusJson.credentialSource).toBe('env');
      expect(statusJson.maskedClientId).toBe('env_••••1234');
      expect(statusJson.clientSecret).toBeUndefined();
      expect(JSON.stringify(statusJson)).not.toContain('super_secret_env_value');

      const searchRes = await fetch(`${baseUrl}/igdb/search?q=cyberpunk`);
      expect(searchRes.status).toBe(200);
      const searchJson = (await searchRes.json()) as {
        provider: string;
        results: Array<{ title: string }>;
      };
      expect(searchJson.provider).toBe('igdb');
      expect(searchJson.results[0].title).toBe('Cyberpunk 2077');
      expect(lastClientIdHeader).toBe('env_client_id_1234');
      expect(lastAuthHeader).toBe('Bearer tok_env_1');
      expect(tokenCalls).toBe(1);

      // Test connection uses server-side env vars without any request body
      const testRes = await fetch(`${baseUrl}/settings/test-igdb`, { method: 'POST' });
      expect(testRes.status).toBe(200);
      const testJson = (await testRes.json()) as { ok: boolean; status: { connectionState: string } };
      expect(testJson.ok).toBe(true);
      expect(testJson.status.connectionState).toBe('connected');

      // Credential write/delete endpoints are removed in strict .env-only mode
      const saveRes = await fetch(`${baseUrl}/settings/igdb`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: 'a', clientSecret: 'b' }),
      });
      expect(saveRes.status).toBe(404);
      const delRes = await fetch(`${baseUrl}/settings/igdb`, { method: 'DELETE' });
      expect(delRes.status).toBe(404);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (prevId !== undefined) process.env.IGDB_CLIENT_ID = prevId;
      else delete process.env.IGDB_CLIENT_ID;
      if (prevSecret !== undefined) process.env.IGDB_CLIENT_SECRET = prevSecret;
      else delete process.env.IGDB_CLIENT_SECRET;
    }
  });
});

describe('10. Recommended Discovery Shelf API, 18h Cache & Shelf Helpers', () => {
  it('queries IGDB upcoming & trending filters, maps PS5/PC/Switch platforms, caches 18h on disk, and rejects invalid mode', async () => {
    const dataDir = await makeTempDir();
    const prevId = process.env.IGDB_CLIENT_ID;
    const prevSecret = process.env.IGDB_CLIENT_SECRET;
    process.env.IGDB_CLIENT_ID = 'rec_client_id';
    process.env.IGDB_CLIENT_SECRET = 'rec_client_secret';

    const queries: string[] = [];
    const fetchMock = vi.fn<FetchLike>(async (input, init) => {
      const url = String(input);
      if (url.includes('id.twitch.tv/oauth2/token')) {
        return new Response(JSON.stringify({ access_token: 'rec_tok', expires_in: 3600 }), {
          status: 200,
        });
      }
      if (url.includes('api.igdb.com/v4/games')) {
        const body = String(init?.body ?? '');
        queries.push(body);
        if (body.includes('sort hypes desc')) {
          return new Response(
            JSON.stringify([
              {
                id: 9001,
                name: 'Future Odyssey',
                cover: { image_id: 'co_future1' },
                genres: [
                  { name: 'Role-playing (RPG)' },
                  { name: 'Adventure' },
                ],
                platforms: [
                  { id: 167, name: 'PlayStation 5', abbreviation: 'PS5' },
                  { id: 6, name: 'PC (Microsoft Windows)', abbreviation: 'PC' },
                  { id: 48, name: 'PlayStation 4', abbreviation: 'PS4' },
                ],
                first_release_date: Math.floor(Date.now() / 1000) + 60 * 24 * 60 * 60,
                release_dates: [{ human: 'Mar 2027' }],
                hypes: 420,
                summary: 'Upcoming epic.',
                videos: [{ video_id: 'dQw4w9WgXcQ' }],
              },
              {
                id: 9002,
                name: 'No Cover Game',
                platforms: [{ id: 6, name: 'PC' }],
                hypes: 99,
              },
            ]),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify([
            {
              id: 8001,
              name: 'Recent Hit',
              cover: { image_id: 'co_recent1' },
              platforms: [{ id: 130, name: 'Nintendo Switch', abbreviation: 'Switch' }],
              first_release_date: Math.floor(Date.now() / 1000) - 20 * 24 * 60 * 60,
              total_rating: 91.6,
              total_rating_count: 85,
            },
          ]),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const app1 = createApiApp({ dataDir, fetchFn: fetchMock });
    const server1 = http.createServer(app1);
    await new Promise<void>((resolve) => server1.listen(0, '127.0.0.1', () => resolve()));
    const port1 = (server1.address() as { port: number }).port;

    try {
      const badRes = await fetch(`http://127.0.0.1:${port1}/recommendations?mode=bogus`);
      expect(badRes.status).toBe(400);

      const upRes = await fetch(`http://127.0.0.1:${port1}/recommendations?mode=upcoming`);
      expect(upRes.status).toBe(200);
      const upJson = (await upRes.json()) as {
        cached: boolean;
        igdbConfigured: boolean;
        results: RecommendedGame[];
      };
      expect(upJson.igdbConfigured).toBe(true);
      expect(upJson.cached).toBe(false);
      expect(upJson.results).toHaveLength(1);
      expect(upJson.results[0].coverUrl).toBe(
        'https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co_future1.jpg'
      );
      expect(upJson.results[0].platforms).toEqual(['playstation', 'pc']);
      expect(upJson.results[0].genres).toEqual(['Role-playing (RPG)', 'Adventure']);
      expect(queries[0]).toContain('genres.name');
      expect(queries[0]).toContain('platforms = (6, 130, 167)');
      expect(queries[0]).toContain('cover != null');
      expect(queries[0]).toContain('sort hypes desc');
      expect(queries[0]).toContain('limit 70');

      const trRes = await fetch(`http://127.0.0.1:${port1}/recommendations?mode=trending`);
      expect(trRes.status).toBe(200);
      const trJson = (await trRes.json()) as {
        cached: boolean;
        results: RecommendedGame[];
      };
      expect(trJson.cached).toBe(false);
      expect(trJson.results[0].totalRating).toBe(92);
      expect(trJson.results[0].platforms).toEqual(['switch']);
      expect(queries[1]).toContain('platforms = (6, 130, 167)');
      expect(queries[1]).toContain('total_rating_count > 10');
      expect(queries[1]).toContain('sort total_rating desc');
      expect(queries[1]).toContain('limit 70');

      // Acclaimed / Hidden Gems mode uses 60-item pool with 5-year cutoff and moderate rating count bounds
      const accRes = await fetch(`http://127.0.0.1:${port1}/recommendations?mode=acclaimed`);
      expect(accRes.status).toBe(200);
      expect(queries[2]).toContain('first_release_date >=');
      expect(queries[2]).toContain('total_rating >= 80');
      expect(queries[2]).toContain('total_rating_count >= 15');
      expect(queries[2]).toContain('total_rating_count <= 300');
      expect(queries[2]).toContain('limit 60');

      // Second call hits memory cache
      const upCached = await (await fetch(`http://127.0.0.1:${port1}/recommendations?mode=upcoming`)).json() as {
        cached: boolean;
      };
      expect(upCached.cached).toBe(true);
      expect(queries).toHaveLength(3);

      // Combined mode merges and deduplicates upcoming + trending straight from cache
      const combinedJson = (await (
        await fetch(`http://127.0.0.1:${port1}/recommendations?mode=combined`)
      ).json()) as {
        mode: string;
        cached: boolean;
        igdbConfigured: boolean;
        results: RecommendedGame[];
      };
      expect(combinedJson.mode).toBe('combined');
      expect(combinedJson.cached).toBe(true);
      expect(combinedJson.igdbConfigured).toBe(true);
      expect(combinedJson.results.map((g) => g.igdbId)).toEqual([9001, 8001]);
      expect(queries).toHaveLength(3);
    } finally {
      await new Promise<void>((resolve) => server1.close(() => resolve()));
    }

    // Fresh instance reads persisted recommendations-cache.json without hitting IGDB again
    const app2 = createApiApp({ dataDir, fetchFn: fetchMock });
    const server2 = http.createServer(app2);
    await new Promise<void>((resolve) => server2.listen(0, '127.0.0.1', () => resolve()));
    const port2 = (server2.address() as { port: number }).port;
    try {
      const reloaded = await (await fetch(`http://127.0.0.1:${port2}/recommendations?mode=upcoming`)).json() as {
        cached: boolean;
        results: RecommendedGame[];
      };
      expect(reloaded.cached).toBe(true);
      expect(reloaded.results).toHaveLength(1);
      expect(queries).toHaveLength(3);

      // Verify TTL expiry triggers a fresh fetch
      let fakeNow = Date.now();
      const configStore = new ConfigStore(dataDir);
      const tokenManager = new TwitchTokenManager(fetchMock, () => fakeNow);
      const igdbProvider = new IgdbProvider(tokenManager, fetchMock, 0);
      const svc = new RecommendationsService(configStore, igdbProvider, dataDir, {
        ttlMs: DEFAULT_RECOMMENDATIONS_TTL_MS,
        nowFn: () => fakeNow,
      });
      fakeNow += DEFAULT_RECOMMENDATIONS_TTL_MS + 1000;
      const refreshed = await svc.getRecommendations('upcoming');
      expect(refreshed.cached).toBe(false);
      expect(queries).toHaveLength(4);

      // Verify stale v1 disk cache (missing schemaVersion: 3) is ignored and refreshed
      await fs.writeFile(
        path.join(dataDir, 'recommendations-cache.json'),
        JSON.stringify({
          upcoming: {
            results: [{ igdbId: 1 }],
            fetchedAt: new Date(fakeNow).toISOString(),
            expiresAt: fakeNow + DEFAULT_RECOMMENDATIONS_TTL_MS,
          },
        }),
        'utf8'
      );
      svc.clearCache();
      const afterV1 = await svc.getRecommendations('upcoming');
      expect(afterV1.cached).toBe(false);
      expect(afterV1.results[0].genres).toEqual(['Role-playing (RPG)', 'Adventure']);
      expect(queries).toHaveLength(5);
    } finally {
      await new Promise<void>((resolve) => server2.close(() => resolve()));
      if (prevId !== undefined) process.env.IGDB_CLIENT_ID = prevId;
      else delete process.env.IGDB_CLIENT_ID;
      if (prevSecret !== undefined) process.env.IGDB_CLIENT_SECRET = prevSecret;
      else delete process.env.IGDB_CLIENT_SECRET;
    }
  });

  it('filters library/dismissed IDs, runs true Fisher-Yates shuffle, reconciles spotlight deck, formats genres, and persists dismissed IDs', async () => {
    const pool: RecommendedGame[] = Array.from({ length: 10 }, (_, idx) => ({
      igdbId: 100 + idx,
      externalId: `igdb:${100 + idx}`,
      title: `Rec Game ${idx}`,
      coverUrl: `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co${idx}.jpg`,
      platforms: ['pc'],
      genres: ['Role-playing (RPG)'],
      firstReleaseTimestamp: null,
      releaseDateHuman: 'TBA',
      releaseYear: null,
      hypes: 100 - idx,
      totalRating: null,
      totalRatingCount: null,
      summary: null,
      videoUrl: null,
    }));

    const libraryGames: GameItem[] = [
      {
        id: 'lib-1',
        igdbId: 100,
        title: 'Rec Game 0',
        status: 'in_queue',
        order: 0,
        platforms: ['pc'],
        coverUrl: null,
        customCoverUrl: null,
        firstReleaseTimestamp: null,
        releaseDateHuman: null,
        sentiment: null,
        notes: '',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'lib-2',
        externalId: 'igdb:102',
        title: 'Rec Game 2',
        status: 'upcoming',
        order: 0,
        platforms: ['pc'],
        coverUrl: null,
        customCoverUrl: null,
        firstReleaseTimestamp: null,
        releaseDateHuman: null,
        sentiment: null,
        notes: '',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ];

    const eligible = filterEligibleRecommendations(pool, libraryGames, [101]);
    expect(eligible.map((g) => g.igdbId)).toEqual([103, 104, 105, 106, 107, 108, 109]);

    // Pure Fisher-Yates shuffle produces a full permutation without mutating input
    const input = [1, 2, 3, 4, 5];
    const shuffledInput = fisherYatesShuffle(input, () => 0);
    expect(input).toEqual([1, 2, 3, 4, 5]);
    expect(shuffledInput).toEqual([2, 3, 4, 5, 1]);

    // Deck builder avoids repeating the currently displayed first game
    const deck1 = buildShuffledSpotlightDeck(eligible, null, () => 0);
    expect(deck1[0]).toBe(104);
    expect(new Set(deck1)).toEqual(new Set(eligible.map((g) => g.igdbId)));

    const deck2 = buildShuffledSpotlightDeck(eligible, 104, () => 0);
    expect(deck2[0]).not.toBe(104);
    expect(deck2).toHaveLength(eligible.length);

    // Reconcile preserves existing shuffled order on dismiss/add and appends restored items
    const afterRemove = reconcileSpotlightDeck(
      [105, 103, 109, 107],
      filterEligibleRecommendations(pool, libraryGames, [101, 103])
    );
    expect(afterRemove.slice(0, 3)).toEqual([105, 109, 107]);
    expect(afterRemove).toHaveLength(6);

    // Genre label formatting
    expect(formatGenreLabel('Role-playing (RPG)')).toBe('RPG');
    expect(formatGenreLabel('Real Time Strategy (RTS)')).toBe('RTS');
    expect(formatGenreLabel('Turn-based strategy (TBS)')).toBe('Turn-Based Strategy');
    expect(formatGenreLabel("Hack and slash/Beat 'em up")).toBe('Hack & Slash');
    expect(formatGenreLabel('Adventure')).toBe('Adventure');

    // Persistence of recommendedCollapsed and dismissedRecommendationIds
    const dataDir = await makeTempDir();
    const storage = new LibraryStorage(dataDir);
    const initial = await storage.getLibrary();
    await storage.saveLibrary({
      ...initial,
      preferences: {
        ...initial.preferences,
        recommendedCollapsed: true,
        dismissedRecommendationIds: [104, 104, 109, -1],
      },
    });
    const reloaded = await new LibraryStorage(dataDir).getLibrary();
    expect(reloaded.preferences.recommendedCollapsed).toBe(true);
    expect(reloaded.preferences.dismissedRecommendationIds).toEqual([104, 109]);
  });

  it('computes smart category cadence and interleaves Queue vs Upcoming recommendations', () => {
    const mkLib = (status: GameItem['status'], idx: number): GameItem => ({
      id: `${status}-${idx}`,
      title: `${status} ${idx}`,
      status,
      order: idx,
      platforms: ['pc'],
      coverUrl: null,
      customCoverUrl: null,
      firstReleaseTimestamp: null,
      releaseDateHuman: null,
      sentiment: null,
      notes: '',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    });

    // Backlog-light (1 playing/queued, 3 upcoming) -> 2:1 Queue bias
    const lightLib = [mkLib('now_playing', 0), mkLib('upcoming', 0), mkLib('upcoming', 1), mkLib('upcoming', 2)];
    expect(computeSmartCategoryCadence(lightLib)).toEqual({ queueStep: 2, upcomingStep: 1 });

    // Backlog-heavy (5 playing/queued, 1 upcoming) -> 2:1 Upcoming bias
    const heavyLib = [
      mkLib('now_playing', 0),
      mkLib('in_queue', 0),
      mkLib('in_queue', 1),
      mkLib('in_queue', 2),
      mkLib('in_queue', 3),
      mkLib('upcoming', 0),
    ];
    expect(computeSmartCategoryCadence(heavyLib)).toEqual({ queueStep: 1, upcomingStep: 2 });

    // Balanced -> 1:1 alternation
    const balancedLib = [mkLib('now_playing', 0), mkLib('in_queue', 0), mkLib('upcoming', 0), mkLib('upcoming', 1)];
    expect(computeSmartCategoryCadence(balancedLib)).toEqual({ queueStep: 1, upcomingStep: 1 });

    const nowMs = Date.UTC(2026, 11, 23);
    const futureTs = nowMs + 60 * 24 * 60 * 60 * 1000;
    const pastTs = nowMs - 30 * 24 * 60 * 60 * 1000;
    const mkRec = (igdbId: number, ts: number): RecommendedGame => ({
      igdbId,
      externalId: `igdb:${igdbId}`,
      title: `Game ${igdbId}`,
      coverUrl: `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co${igdbId}.jpg`,
      platforms: ['pc'],
      genres: [],
      firstReleaseTimestamp: ts,
      releaseDateHuman: null,
      releaseYear: null,
      hypes: null,
      totalRating: null,
      totalRatingCount: null,
      summary: null,
      videoUrl: null,
    });

    const mixedPool = [
      mkRec(1, pastTs),
      mkRec(2, pastTs),
      mkRec(3, pastTs),
      mkRec(4, pastTs),
      mkRec(10, futureTs),
      mkRec(11, futureTs),
      mkRec(12, futureTs),
    ];
    const smartDeckLight = buildSmartSpotlightDeck(mixedPool, lightLib, null, () => 0, nowMs);
    const isQueueId = (id: number) => id < 10;
    // With rng() = 0, Queue leads and emits 2 Queue titles before 1 Upcoming title
    expect(smartDeckLight.slice(0, 3).map(isQueueId)).toEqual([true, true, false]);
    expect(new Set(smartDeckLight)).toEqual(new Set(mixedPool.map((g) => g.igdbId)));

    // avoidFirstId prevents repeating the current card
    const avoidDeck = buildSmartSpotlightDeck(mixedPool, lightLib, smartDeckLight[0], () => 0, nowMs);
    expect(avoidDeck[0]).not.toBe(smartDeckLight[0]);
  });
});

describe('11. Shared vaultplay-library.json API (GET/POST, Atomic Write, Validation & Local CORS)', () => {
  async function startTestServer(dataDir: string): Promise<{
    baseUrl: string;
    close: () => Promise<void>;
  }> {
    const app = createApiApp({ dataDir });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    return {
      baseUrl: `http://127.0.0.1:${port}`,
      close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    };
  }

  it('auto-creates missing data dir, returns empty default on GET, validates & atomically persists POST, and serializes concurrent writes', async () => {
    const parentDir = await makeTempDir();
    const dataDir = path.join(parentDir, 'shared-data');
    const srv = await startTestServer(dataDir);

    try {
      const initialRes = await fetch(`${srv.baseUrl}/library`);
      expect(initialRes.status).toBe(200);
      const initialJson = (await initialRes.json()) as {
        version: number;
        seeded: boolean;
        games: GameItem[];
      };
      expect(initialJson.version).toBe(1);
      expect(initialJson.seeded).toBe(false);
      expect(initialJson.games).toEqual([]);
      expect(await fs.readdir(dataDir)).toEqual([]);

      // Invalid payload rejected with 400 without creating vaultplay-library.json
      const badRes = await fetch(`${srv.baseUrl}/library`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notGames: true }),
      });
      expect(badRes.status).toBe(400);
      expect(await fs.readdir(dataDir)).toEqual([]);

      // Concurrent POST requests serialize cleanly with zero leftover .tmp files
      const writes = Array.from({ length: 6 }, (_, i) =>
        fetch(`${srv.baseUrl}/library`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            version: 1,
            seeded: true,
            games: [
              {
                id: `shared-${i}`,
                title: `Shared Game ${i}`,
                status: 'in_queue',
                order: 0,
                platforms: ['pc'],
              },
            ],
            preferences: { pausedColumnCollapsed: false },
          }),
        })
      );
      const responses = await Promise.all(writes);
      expect(responses.every((r) => r.status === 200)).toBe(true);

      const files = await fs.readdir(dataDir);
      expect(files).toEqual([LIBRARY_FILENAME]);

      const onDisk = JSON.parse(
        await fs.readFile(path.join(dataDir, LIBRARY_FILENAME), 'utf8')
      ) as { games: GameItem[] };
      expect(onDisk.games).toHaveLength(1);
      expect(onDisk.games[0].title).toBe('Shared Game 5');

      // Corrupt non-empty file returns 500 instead of silently returning empty games[]
      await fs.writeFile(path.join(dataDir, LIBRARY_FILENAME), '{corrupt', 'utf8');
      const corruptRes = await fetch(`${srv.baseUrl}/library`);
      expect(corruptRes.status).toBe(500);
    } finally {
      await srv.close();
    }
  });

  it('allows local, LAN, Android emulator, and WebView CORS origins while rejecting arbitrary external origins', async () => {
    const dataDir = await makeTempDir();
    const srv = await startTestServer(dataDir);

    try {
      for (const origin of [
        'http://localhost:5173',
        'http://127.0.0.1:3001',
        'http://10.0.2.2:8080',
        'http://192.168.1.50:3000',
        'capacitor://localhost',
      ]) {
        const preflight = await fetch(`${srv.baseUrl}/library`, {
          method: 'OPTIONS',
          headers: { Origin: origin },
        });
        expect(preflight.status).toBe(204);
        expect(preflight.headers.get('access-control-allow-origin')).toBe(origin);
      }

      const evilPreflight = await fetch(`${srv.baseUrl}/library`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example.com' },
      });
      expect(evilPreflight.status).toBe(403);
      expect(evilPreflight.headers.get('access-control-allow-origin')).toBeNull();

      const evilGet = await fetch(`${srv.baseUrl}/library`, {
        headers: { Origin: 'https://evil.example.com' },
      });
      expect(evilGet.headers.get('access-control-allow-origin')).toBeNull();
    } finally {
      await srv.close();
    }
  });
});

describe('12. Packaged Portable vs Dev Runtime Path & .env Resolution', () => {
  it('resolves portable NSIS, unpacked exe, dev repo root, and rejects bogus C:\\ / rootless data paths', () => {
    const portableDir = 'D:\\Apps\\VaultPlay';
    const portableExe = 'D:\\Apps\\VaultPlay\\VaultPlay.exe';
    const tempDir = 'C:\\Users\\Tester\\AppData\\Local\\Temp';
    const extractedExe = `${tempDir}\\2xyz\\VaultPlay.exe`;

    const existingPortable = new Set([
      portableDir,
      portableExe,
      `${portableDir}\\.env`,
    ]);

    // 1. NSIS portable exe extracted to %TEMP%: resolves to outer exe dir, NOT %TEMP% or C:\
    const nsisBase = resolveRuntimeBaseDir({
      isPackaged: true,
      execPath: extractedExe,
      env: {
        PORTABLE_EXECUTABLE_DIR: portableDir,
        PORTABLE_EXECUTABLE_FILE: portableExe,
        PORTABLE_EXECUTABLE_APP_FILENAME: 'VaultPlay.exe',
      },
      tempDirs: [tempDir],
      existsSync: (p) => existingPortable.has(p),
      platform: 'win32',
    });
    expect(nsisBase).toBe(portableDir);
    expect(resolveEnvFilePath(nsisBase, { isPackaged: true, existsSync: (p) => existingPortable.has(p), platform: 'win32' })).toBe(
      `${portableDir}\\.env`
    );
    expect(resolveDataDir(nsisBase, {}, 'win32')).toBe(`${portableDir}\\data`);

    // 2. Unpacked exe without portable env vars: uses path.dirname(process.execPath)
    const unpackedBase = resolveRuntimeBaseDir({
      isPackaged: true,
      execPath: portableExe,
      env: {},
      tempDirs: [tempDir],
      existsSync: (p) => existingPortable.has(p),
      platform: 'win32',
    });
    expect(unpackedBase).toBe(portableDir);

    // 3. Bogus bare C:\ in PORTABLE_EXECUTABLE_DIR when exe is NOT in C:\ is ignored in favor of execDir
    const bogusRootBase = resolveRuntimeBaseDir({
      isPackaged: true,
      execPath: portableExe,
      env: {
        PORTABLE_EXECUTABLE_DIR: 'C:\\',
        PORTABLE_EXECUTABLE_APP_FILENAME: 'VaultPlay.exe',
      },
      tempDirs: [tempDir],
      existsSync: (p) => p === 'C:\\' || existingPortable.has(p),
      platform: 'win32',
    });
    expect(bogusRootBase).toBe(portableDir);

    // 4. Rootless "\data" / "/data" or bare relative "data" never resolves to C:\data
    expect(cleanAbsoluteDir('\\data', 'win32')).toBeNull();
    expect(cleanAbsoluteDir('/data', 'win32')).toBeNull();
    expect(cleanAbsoluteDir('C:', 'win32')).toBe('C:\\');
    expect(resolveDataDir(portableDir, { VAULTPLAY_DATA_DIR: '\\data' }, 'win32')).toBe(
      `${portableDir}\\data`
    );
    expect(resolveDataDir(portableDir, { VAULTPLAY_DATA_DIR: '/data' }, 'win32')).toBe(
      `${portableDir}\\data`
    );

    // 5. Dev mode resolves to repo root
    const repoRoot = 'D:\\Projects\\game-tracker';
    const devBase = resolveRuntimeBaseDir({
      isPackaged: false,
      appPath: `${repoRoot}\\dist-electron`,
      moduleDir: `${repoRoot}\\dist-electron`,
      env: {},
      existsSync: (p) => p === `${repoRoot}\\package.json`,
      platform: 'win32',
    });
    expect(devBase).toBe(repoRoot);
    expect(resolveEnvFilePath(devBase, { isPackaged: false, existsSync: () => true, platform: 'win32' })).toBe(
      `${repoRoot}\\.env`
    );
    expect(resolveDataDir(devBase, {}, 'win32')).toBe(`${repoRoot}\\data`);

    // 6. Packaged portable exe inside repo's release/ shares parent repo root .env and data/
    const releaseDir = `${repoRoot}\\release`;
    const releaseExe = `${releaseDir}\\VaultPlay.exe`;
    const unpackedDir = `${releaseDir}\\win-unpacked`;
    const unpackedExe = `${unpackedDir}\\VaultPlay.exe`;
    const existingRepoRelease = new Set([
      repoRoot,
      `${repoRoot}\\package.json`,
      `${repoRoot}\\.env`,
      releaseDir,
      releaseExe,
      unpackedDir,
      unpackedExe,
    ]);

    const inRepoPortableBase = resolveRuntimeBaseDir({
      isPackaged: true,
      execPath: extractedExe,
      env: {
        PORTABLE_EXECUTABLE_DIR: releaseDir,
        PORTABLE_EXECUTABLE_FILE: releaseExe,
        PORTABLE_EXECUTABLE_APP_FILENAME: 'VaultPlay.exe',
      },
      tempDirs: [tempDir],
      existsSync: (p) => existingRepoRelease.has(p),
      platform: 'win32',
    });
    expect(inRepoPortableBase).toBe(repoRoot);
    expect(
      resolveEnvFilePath(inRepoPortableBase, {
        isPackaged: true,
        existsSync: (p) => existingRepoRelease.has(p),
        platform: 'win32',
      })
    ).toBe(`${repoRoot}\\.env`);
    expect(resolveDataDir(inRepoPortableBase, {}, 'win32')).toBe(`${repoRoot}\\data`);

    // 7. Unpacked exe inside repo's release/win-unpacked/ also resolves to parent repo root
    const inRepoUnpackedBase = resolveRuntimeBaseDir({
      isPackaged: true,
      execPath: unpackedExe,
      env: {},
      tempDirs: [tempDir],
      existsSync: (p) => existingRepoRelease.has(p),
      platform: 'win32',
    });
    expect(inRepoUnpackedBase).toBe(repoRoot);
    expect(resolveDataDir(inRepoUnpackedBase, {}, 'win32')).toBe(`${repoRoot}\\data`);

    // 8. Standalone exe inside an unrelated release/ folder without parent package.json & .env stays local
    const standaloneReleaseDir = 'D:\\Standalone\\release';
    const standaloneReleaseExe = `${standaloneReleaseDir}\\VaultPlay.exe`;
    const existingStandalone = new Set([standaloneReleaseDir, standaloneReleaseExe]);
    const standaloneBase = resolveRuntimeBaseDir({
      isPackaged: true,
      execPath: extractedExe,
      env: {
        PORTABLE_EXECUTABLE_DIR: standaloneReleaseDir,
        PORTABLE_EXECUTABLE_FILE: standaloneReleaseExe,
        PORTABLE_EXECUTABLE_APP_FILENAME: 'VaultPlay.exe',
      },
      tempDirs: [tempDir],
      existsSync: (p) => existingStandalone.has(p),
      platform: 'win32',
    });
    expect(standaloneBase).toBe(standaloneReleaseDir);
    expect(resolveDataDir(standaloneBase, {}, 'win32')).toBe(`${standaloneReleaseDir}\\data`);
  });

  it('loads .env from envPath inside createApiApp before initializing IGDB credentials', async () => {
    const tempBase = await makeTempDir();
    const envPath = path.join(tempBase, '.env');
    const dataDir = path.join(tempBase, 'data');

    const prevId = process.env.IGDB_CLIENT_ID;
    const prevSecret = process.env.IGDB_CLIENT_SECRET;
    delete process.env.IGDB_CLIENT_ID;
    delete process.env.IGDB_CLIENT_SECRET;

    await fs.writeFile(
      envPath,
      'IGDB_CLIENT_ID=portable_client_9999\nIGDB_CLIENT_SECRET=portable_secret_8888\n',
      'utf8'
    );

    const app = createApiApp({ dataDir, envPath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as { port: number }).port;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/settings/status`);
      expect(res.status).toBe(200);
      const status = (await res.json()) as {
        igdbConfigured: boolean;
        credentialSource: string;
        activeProvider: string;
        maskedClientId: string;
      };
      expect(status.igdbConfigured).toBe(true);
      expect(status.credentialSource).toBe('env');
      expect(status.activeProvider).toBe('igdb');
      expect(status.maskedClientId).toBe('port••••9999');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (prevId !== undefined) process.env.IGDB_CLIENT_ID = prevId;
      else delete process.env.IGDB_CLIENT_ID;
      if (prevSecret !== undefined) process.env.IGDB_CLIENT_SECRET = prevSecret;
      else delete process.env.IGDB_CLIENT_SECRET;
    }
  });
});

describe('13. Configurable API Base URL Normalization & Resolution', () => {
  it('validates, normalizes, persists, clears, and resolves apiBaseUrl without hardcoding any IP', () => {
    expect(validateApiBaseUrl('')).toEqual({ ok: true, normalized: '' });
    expect(validateApiBaseUrl('   ')).toEqual({ ok: true, normalized: '' });
    expect(validateApiBaseUrl('192.168.10.20:3001')).toEqual({
      ok: true,
      normalized: 'http://192.168.10.20:3001',
    });
    expect(validateApiBaseUrl('http://192.168.10.20:3001/api/')).toEqual({
      ok: true,
      normalized: 'http://192.168.10.20:3001',
    });
    expect(validateApiBaseUrl('https://vaultplay.local:8443/')).toEqual({
      ok: true,
      normalized: 'https://vaultplay.local:8443',
    });
    expect(validateApiBaseUrl('ftp://192.168.10.20:3001').ok).toBe(false);
    expect(validateApiBaseUrl('javascript:alert(1)').ok).toBe(false);
    expect(validateApiBaseUrl('http://').ok).toBe(false);

    // Mock window + localStorage cleanly in Node environment
    const store = new Map<string, string>();
    const dispatched: string[] = [];
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
      dispatchEvent: (event: Event) => {
        dispatched.push(event.type);
        return true;
      },
    };

    try {
      // Unset default stays relative for web & Electron
      expect(getStoredApiBaseUrl()).toBe('');
      expect(resolveApiUrl('/api/library')).toBe('/api/library');

      // Saving normalizes and persists to localStorage and emits change event
      expect(setStoredApiBaseUrl('192.168.10.20:3001/api/')).toBe('http://192.168.10.20:3001');
      expect(store.get(API_BASE_URL_STORAGE_KEY)).toBe('http://192.168.10.20:3001');
      expect(getStoredApiBaseUrl()).toBe('http://192.168.10.20:3001');
      expect(resolveApiUrl('/api/library')).toBe('http://192.168.10.20:3001/api/library');
      expect(resolveApiUrl('api/health')).toBe('http://192.168.10.20:3001/api/health');
      expect(dispatched).toEqual([API_BASE_URL_CHANGED_EVENT]);

      // Clearing resets to relative /api path
      expect(setStoredApiBaseUrl('')).toBe('');
      expect(store.has(API_BASE_URL_STORAGE_KEY)).toBe(false);
      expect(resolveApiUrl('/api/library')).toBe('/api/library');
      expect(dispatched).toEqual([API_BASE_URL_CHANGED_EVENT, API_BASE_URL_CHANGED_EVENT]);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });
});

describe('14. Spotlight Touch Swipe Direction, Axis Lock & Threshold Logic', () => {
  it('resolves swipe left/right above 50px threshold and ignores taps, vertical scrolls, and short decks', () => {
    // Axis lock behavior
    expect(detectSwipeAxis(3, 4)).toBe('undecided');
    expect(detectSwipeAxis(-10, 4)).toBe('horizontal');
    expect(detectSwipeAxis(6, 12)).toBe('vertical');
    expect(detectSwipeAxis(10, 10)).toBe('vertical');

    // Horizontal swipes meeting the 50px threshold
    expect(resolveSpotlightSwipeAction(-60, 12, 5)).toBe('next');
    expect(resolveSpotlightSwipeAction(-50, 10, 5)).toBe('next');
    expect(resolveSpotlightSwipeAction(64, -15, 5)).toBe('prev');
    expect(resolveSpotlightSwipeAction(50, 5, 5)).toBe('prev');

    // Accidental taps or short drags below 50px
    expect(resolveSpotlightSwipeAction(-49, 0, 5)).toBeNull();
    expect(resolveSpotlightSwipeAction(49, 0, 5)).toBeNull();
    expect(resolveSpotlightSwipeAction(12, 3, 5)).toBeNull();
    expect(resolveSpotlightSwipeAction(0, 0, 5)).toBeNull();

    // Vertical or diagonal-vertical gestures
    expect(resolveSpotlightSwipeAction(-70, 80, 5)).toBeNull();
    expect(resolveSpotlightSwipeAction(55, -55, 5)).toBeNull();

    // Single-item or empty decks never swipe
    expect(resolveSpotlightSwipeAction(-100, 0, 1)).toBeNull();
    expect(resolveSpotlightSwipeAction(100, 0, 0)).toBeNull();

    // Damped & clamped drag feedback offset
    expect(computeSpotlightDragOffset(0)).toBe(0);
    expect(computeSpotlightDragOffset(100)).toBeCloseTo(42);
    expect(computeSpotlightDragOffset(300)).toBe(64);
    expect(computeSpotlightDragOffset(-300)).toBe(-64);
  });
});

describe('15. Game Row Long-Press Move Tolerance', () => {
  it('uses a 450-500ms hold duration and cancels on scroll/drag beyond 9px', () => {
    expect(ROW_LONG_PRESS_MS).toBeGreaterThanOrEqual(450);
    expect(ROW_LONG_PRESS_MS).toBeLessThanOrEqual(500);

    // Minor touch jitter stays within tolerance
    expect(hasExceededLongPressMoveTolerance(100, 100, 100, 100)).toBe(false);
    expect(hasExceededLongPressMoveTolerance(100, 100, 105, 105)).toBe(false);
    expect(hasExceededLongPressMoveTolerance(100, 100, 109, 100)).toBe(false);

    // Scroll / drag past tolerance cancels long-press
    expect(hasExceededLongPressMoveTolerance(100, 100, 100, 110)).toBe(true);
    expect(hasExceededLongPressMoveTolerance(100, 100, 110, 100)).toBe(true);
    expect(hasExceededLongPressMoveTolerance(100, 100, 107, 107)).toBe(true);
    expect(hasExceededLongPressMoveTolerance(Number.NaN, 100, 100, 100)).toBe(true);

    // Mobile cover-art touch drag engages faster than row long-press menu
    expect(MOBILE_TOUCH_DRAG_ACTIVATION).toEqual({ delay: 220, tolerance: 8 });
    expect(MOBILE_TOUCH_DRAG_ACTIVATION.delay).toBeLessThan(ROW_LONG_PRESS_MS);
    expect(POST_GESTURE_CLICK_SUPPRESS_MS).toBeGreaterThanOrEqual(150);
    expect(TOUCH_CONTEXT_MENU_GUARD_MS).toBeGreaterThanOrEqual(1000);
  });
});

describe('16. Shared Desktop Game List Row Layout Tokens', () => {
  it('defines uniform desktop grid columns and only displays Platinum toggle on completed rows', () => {
    expect(getDesktopGameRowGridClass('reactions')).toBe(
      DESKTOP_GAME_ROW_LAYOUT.gridCols.default
    );
    expect(getDesktopGameRowGridClass('ten_point')).toBe(
      DESKTOP_GAME_ROW_LAYOUT.gridCols.default
    );
    expect(getDesktopGameRowGridClass('stars')).toBe(
      DESKTOP_GAME_ROW_LAYOUT.gridCols.stars
    );

    expect(getDesktopPlatformClusterClass(2)).toContain('gap-1.5');
    expect(getDesktopPlatformClusterClass(4)).toContain('gap-1');

    expect(shouldShowDesktopPlatinumToggle('completed')).toBe(true);
    expect(shouldShowDesktopPlatinumToggle('now_playing')).toBe(false);
    expect(shouldShowDesktopPlatinumToggle('in_queue')).toBe(false);
    expect(shouldShowDesktopPlatinumToggle('upcoming')).toBe(false);
    expect(shouldShowDesktopPlatinumToggle('paused_dropped')).toBe(false);

    // Locked desktop row height & zero scale distortion during drags
    expect(DESKTOP_GAME_ROW_LAYOUT.rowBase).toContain('h-[38px]');
    expect(DESKTOP_GAME_ROW_LAYOUT.rowBase).toContain('transition-colors');
    expect(DESKTOP_GAME_ROW_LAYOUT.rowStates.dragging).not.toContain('scale-');

    // Collapsed overflow keeps active dragged card mounted without increasing list height
    const items = Array.from({ length: 8 }, (_, idx) => ({ id: `g${idx}` }));
    expect(resolveColumnVisibleGames(items, 6, false).map((g) => g.id)).toEqual([
      'g0',
      'g1',
      'g2',
      'g3',
      'g4',
      'g5',
    ]);
    expect(resolveColumnVisibleGames(items, 6, false, 'g7').map((g) => g.id)).toEqual([
      'g0',
      'g1',
      'g2',
      'g3',
      'g4',
      'g7',
    ]);
    expect(resolveColumnVisibleGames(items, 6, true, 'g7')).toHaveLength(8);

    // Same-column drop insertion parity matches @dnd-kit/sortable arrayMove semantics
    const colOrder = ['a', 'b', 'c', 'd'];
    expect(shouldInsertAfterOnSameColumnDrop(colOrder, 'a', 'c', false)).toBe(true);
    expect(shouldInsertAfterOnSameColumnDrop(colOrder, 'd', 'b', true)).toBe(false);
    expect(shouldInsertAfterOnSameColumnDrop(colOrder, 'x', 'b', true)).toBe(true);
    expect(shouldInsertAfterOnSameColumnDrop(colOrder, 'x', 'b', false)).toBe(false);
  });
});

describe('17. Android Back Button Modal Stack Priority', () => {
  const base = {
    hasOpenQuickMenu: false,
    onboardingStep: null as 'storage' | 'igdb' | null,
    settingsModalOpen: false,
    addModalOpen: false,
    mobileDrawerOpen: false,
    mobileDrawerMode: 'edit' as 'preview' | 'edit',
    mobilePreviewReturnToEdit: false,
  };

  it('closes top-most open overlay one step at a time and only exits when none are open', () => {
    expect(resolveBackNavigationAction(base)).toBe('exit_app');

    expect(
      resolveBackNavigationAction({
        ...base,
        hasOpenQuickMenu: true,
        settingsModalOpen: true,
      })
    ).toBe('close_quick_menu');

    expect(
      resolveBackNavigationAction({
        ...base,
        onboardingStep: 'storage',
        settingsModalOpen: true,
      })
    ).toBe('block_storage_onboarding');

    expect(
      resolveBackNavigationAction({
        ...base,
        onboardingStep: 'igdb',
        settingsModalOpen: true,
      })
    ).toBe('close_igdb_onboarding');

    expect(
      resolveBackNavigationAction({
        ...base,
        settingsModalOpen: true,
        addModalOpen: true,
        mobileDrawerOpen: true,
      })
    ).toBe('close_settings');

    expect(
      resolveBackNavigationAction({
        ...base,
        addModalOpen: true,
        mobileDrawerOpen: true,
      })
    ).toBe('close_add_game');

    // Preview opened from Edit Game returns back to Edit Game before closing
    expect(
      resolveBackNavigationAction({
        ...base,
        mobileDrawerOpen: true,
        mobileDrawerMode: 'preview',
        mobilePreviewReturnToEdit: true,
      })
    ).toBe('return_preview_to_edit');

    // Preview opened directly from row thumbnail or Recommended card closes immediately
    expect(
      resolveBackNavigationAction({
        ...base,
        mobileDrawerOpen: true,
        mobileDrawerMode: 'preview',
        mobilePreviewReturnToEdit: false,
      })
    ).toBe('close_mobile_drawer');

    // Edit drawer closes directly
    expect(
      resolveBackNavigationAction({
        ...base,
        mobileDrawerOpen: true,
        mobileDrawerMode: 'edit',
      })
    ).toBe('close_mobile_drawer');
  });
});

describe('18. Firebase Auth Error Formatting, Firestore Serialization & Diff Sync', () => {
  const sampleGame = (overrides: Partial<GameItem> = {}): GameItem => ({
    id: 'game-1',
    igdbId: undefined,
    externalId: undefined,
    title: 'Astro Bot',
    status: 'now_playing',
    order: 0,
    platforms: ['playstation'],
    supportedPlatforms: undefined,
    coverUrl: 'https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co1234.jpg',
    customCoverUrl: null,
    firstReleaseTimestamp: Date.UTC(2024, 8, 6),
    releaseDateHuman: 'Sep 2024',
    sentiment: null,
    platinumed: undefined,
    summary: 'Vibrant 3D platformer.',
    videoUrl: null,
    notes: '',
    isSample: undefined,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  });

  function hasUndefinedDeep(value: unknown): boolean {
    if (value === undefined) return true;
    if (Array.isArray(value)) return value.some(hasUndefinedDeep);
    if (value && typeof value === 'object') {
      return Object.values(value as Record<string, unknown>).some(hasUndefinedDeep);
    }
    return false;
  }

  it('serializes and deserializes GameItem without any undefined fields and handles optional toggles', () => {
    const bare = sampleGame();
    const serializedBare = serializeGameForFirestore(bare);
    expect(hasUndefinedDeep(serializedBare)).toBe(false);
    expect('igdbId' in serializedBare).toBe(false);
    expect('platinumed' in serializedBare).toBe(false);
    expect('isSample' in serializedBare).toBe(false);

    const withOptionals = sampleGame({
      igdbId: 305152,
      externalId: 'igdb:305152',
      supportedPlatforms: ['playstation'],
      platinumed: true,
      sentiment: 'love',
      isSample: true,
    });
    const serializedFull = serializeGameForFirestore(withOptionals);
    expect(hasUndefinedDeep(serializedFull)).toBe(false);
    expect(serializedFull.igdbId).toBe(305152);
    expect(serializedFull.platinumed).toBe(true);
    expect(serializedFull.isSample).toBe(true);

    const roundTrip = deserializeGameFromFirestore('game-1', serializedFull, 0);
    expect(roundTrip).not.toBeNull();
    expect(roundTrip?.title).toBe('Astro Bot');
    expect(roundTrip?.igdbId).toBe(305152);
    expect(roundTrip?.platinumed).toBe(true);
    expect(roundTrip?.sentiment).toBe('love');
  });

  it('computes minimal Firestore batch diffs for single edits, deletes, and preference changes', () => {
    const g1 = sampleGame({ id: 'g1', title: 'Alpha', order: 0 });
    const g2 = sampleGame({ id: 'g2', title: 'Beta', order: 1 });
    const baseState: LibraryState = {
      version: 1,
      seeded: true,
      games: [g1, g2],
      preferences: { pausedColumnCollapsed: false },
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    const remoteMap = new Map<string, string>([
      [g1.id, JSON.stringify(serializeGameForFirestore(g1))],
      [g2.id, JSON.stringify(serializeGameForFirestore(g2))],
    ]);
    const remotePrefs = serializeComparableUserDoc(baseState);

    // No changes -> 0 writes
    const noopPlan = computeFirestoreSyncBatch({
      remoteGamesSerialized: remoteMap,
      nextGames: [g1, g2],
      explicitDeletedIds: new Set(),
      remotePrefsSerialized: remotePrefs,
      nextState: baseState,
    });
    expect(noopPlan.upserts).toHaveLength(0);
    expect(noopPlan.deletes).toHaveLength(0);
    expect(noopPlan.userDoc).toBeNull();

    // Rating toggle on 1 game -> 1 upsert, 0 deletes, null userDoc
    const g1Loved = { ...g1, sentiment: 'love' as const };
    const singleEditPlan = computeFirestoreSyncBatch({
      remoteGamesSerialized: remoteMap,
      nextGames: [g1Loved, g2],
      explicitDeletedIds: new Set(),
      remotePrefsSerialized: remotePrefs,
      nextState: { ...baseState, games: [g1Loved, g2] },
    });
    expect(singleEditPlan.upserts.map((u) => u.id)).toEqual(['g1']);
    expect(singleEditPlan.deletes).toHaveLength(0);
    expect(singleEditPlan.userDoc).toBeNull();

    // Explicit delete of g2 + preference toggle -> 1 delete + userDoc update
    const prefChangedState: LibraryState = {
      ...baseState,
      games: [g1],
      preferences: { pausedColumnCollapsed: true },
    };
    const deletePlan = computeFirestoreSyncBatch({
      remoteGamesSerialized: remoteMap,
      nextGames: [g1],
      explicitDeletedIds: new Set(['g2']),
      remotePrefsSerialized: remotePrefs,
      nextState: prefChangedState,
    });
    expect(deletePlan.upserts).toHaveLength(0);
    expect(deletePlan.deletes).toEqual(['g2']);
    expect(deletePlan.userDoc).not.toBeNull();
  });

  it('maps Firebase Auth errors clearly for desktop and Android WebView', () => {
    expect(formatFirebaseAuthError({ code: 'auth/invalid-credential' })).toMatch(
      /incorrect email or password/i
    );
    expect(formatFirebaseAuthError({ code: 'auth/email-already-in-use' })).toMatch(
      /already exists/i
    );
    expect(
      formatFirebaseAuthError({ code: 'auth/unauthorized-domain' }, { hostname: '127.0.0.1' })
    ).toContain('127.0.0.1');
    expect(
      formatFirebaseAuthError(
        { code: 'auth/operation-not-supported-in-this-environment' },
        { isNativeAndroid: true }
      )
    ).toMatch(/Email & Password/i);
    expect(formatFirebaseAuthError(new Error('GetCredentialCancellationException'))).toMatch(
      /cancelled/i
    );
    expect(formatFirebaseAuthError(new Error('ApiException: 10: developer error'))).toMatch(
      /SHA-1/i
    );
  });

  it('branches Google Sign-In and Sign-Out cleanly between native Android and web/Electron', async () => {
    const fakeAuth = { name: 'fake-auth' } as unknown as NonNullable<
      GoogleSignInDeps['authInstance']
    >;
    const fakeProvider = { providerId: 'google.com' } as unknown as NonNullable<
      GoogleSignInDeps['provider']
    >;
    const fakeCred = { providerId: 'google.com' } as unknown as ReturnType<
      NonNullable<GoogleSignInDeps['createGoogleCredential']>
    >;
    const fakeUserCred = { user: { uid: 'u1' } } as unknown as Awaited<
      ReturnType<NonNullable<GoogleSignInDeps['webSignInWithPopup']>>
    >;

    // Native Android branch: exchanges idToken via signInWithCredential
    const nativeSignIn = vi.fn().mockResolvedValue({ credential: { idToken: 'tok_123' } });
    const createCred = vi.fn().mockReturnValue(fakeCred);
    const webCredSignIn = vi.fn().mockResolvedValue(fakeUserCred);
    const webPopup = vi.fn();

    const nativeRes = await signInWithGoogleFirebase({
      isNative: true,
      authInstance: fakeAuth,
      provider: fakeProvider,
      nativeSignInWithGoogle: nativeSignIn,
      createGoogleCredential: createCred,
      webSignInWithCredential: webCredSignIn,
      webSignInWithPopup: webPopup,
    });
    expect(nativeRes).toBe(fakeUserCred);
    expect(nativeSignIn).toHaveBeenCalledTimes(1);
    expect(createCred).toHaveBeenCalledWith('tok_123');
    expect(webCredSignIn).toHaveBeenCalledWith(fakeAuth, fakeCred);
    expect(webPopup).not.toHaveBeenCalled();

    // Native Android missing idToken throws actionable error
    await expect(
      signInWithGoogleFirebase({
        isNative: true,
        authInstance: fakeAuth,
        provider: fakeProvider,
        nativeSignInWithGoogle: vi.fn().mockResolvedValue({ credential: {} }),
        createGoogleCredential: createCred,
        webSignInWithCredential: webCredSignIn,
      })
    ).rejects.toThrow(/ID token/i);

    // Web/Electron branch: uses signInWithPopup, never calls native plugin
    const nativeSignInUnused = vi.fn();
    const webPopupOk = vi.fn().mockResolvedValue(fakeUserCred);
    const webRes = await signInWithGoogleFirebase({
      isNative: false,
      authInstance: fakeAuth,
      provider: fakeProvider,
      nativeSignInWithGoogle: nativeSignInUnused,
      webSignInWithPopup: webPopupOk,
    });
    expect(webRes).toBe(fakeUserCred);
    expect(webPopupOk).toHaveBeenCalledWith(fakeAuth, fakeProvider);
    expect(nativeSignInUnused).not.toHaveBeenCalled();

    // Native signOut clears both native plugin and JS SDK auth
    const nativeOut = vi.fn().mockResolvedValue(undefined);
    const webOut = vi.fn().mockResolvedValue(undefined);
    await signOutFirebase({
      isNative: true,
      authInstance: fakeAuth,
      nativeSignOut: nativeOut,
      webSignOut: webOut,
    });
    expect(nativeOut).toHaveBeenCalledTimes(1);
    expect(webOut).toHaveBeenCalledWith(fakeAuth);
  });

  it('sanitizes library payloads via shared/librarySanitizer.ts', () => {
    const sanitized = sanitizeLibraryPayload({
      games: [
        { title: 'Valid Game', status: 'in_queue', platforms: ['pc', 'invalid'] },
        { title: '   ', status: 'now_playing' },
      ],
      preferences: {
        pausedColumnCollapsed: true,
        dismissedRecommendationIds: [12, -1, 12, 'bad'],
      },
    });
    expect(sanitized.games).toHaveLength(1);
    expect(sanitized.games[0].title).toBe('Valid Game');
    expect(sanitized.games[0].platforms).toEqual(['pc']);
    expect(sanitized.preferences.pausedColumnCollapsed).toBe(true);
    expect(sanitized.preferences.dismissedRecommendationIds).toEqual([12]);
  });
});

describe('19. Firebase Cloud Function igdbProxy Client Routing & Mapping', () => {
  afterEach(() => {
    resetIgdbCloudClientState();
  });

  it('targets us-central1 / igdbProxy and routes signed-in users through the Cloud Function', () => {
    expect(IGDB_FUNCTIONS_REGION).toBe('us-central1');
    expect(IGDB_PROXY_FUNCTION_NAME).toBe('igdbProxy');

    expect(
      shouldUseCloudIgdbProxy({
        firebaseConfigured: true,
        hasSignedInUser: true,
        hasFunctions: true,
        useLocalOverride: false,
      })
    ).toBe(true);

    // Falls back to port 3001 when signed out or local testing override is enabled
    expect(
      shouldUseCloudIgdbProxy({
        firebaseConfigured: true,
        hasSignedInUser: false,
        hasFunctions: true,
        useLocalOverride: false,
      })
    ).toBe(false);

    expect(
      shouldUseCloudIgdbProxy({
        firebaseConfigured: true,
        hasSignedInUser: true,
        hasFunctions: true,
        useLocalOverride: true,
      })
    ).toBe(false);

    expect(LOCAL_BACKEND_OVERRIDE_KEY).toBe('vaultplay_use_local_igdb_backend');
  });

  it('sends { endpoint, query } payloads for search, recommendations, preview media, and status checks', async () => {
    const calls: Array<{ endpoint: string; query: string }> = [];
    const mockCallable = vi.fn(async (payload: { endpoint: string; query: string }) => {
      calls.push(payload);
      if (payload.query.startsWith('search "Elden')) {
        return {
          data: [
            {
              id: 119133,
              name: 'Elden Ring',
              cover: { image_id: 'co4jni' },
              platforms: [{ name: 'PlayStation 5', abbreviation: 'PS5' }],
              first_release_date: 1645747200,
              summary: 'Action RPG.',
              videos: [{ video_id: 'E3Huy2cdih0' }],
            },
          ],
        };
      }
      if (payload.query.includes('sort hypes desc')) {
        return {
          results: [
            {
              id: 5001,
              name: 'Upcoming Epic',
              cover: { image_id: 'co_up1' },
              platforms: [{ id: 167, name: 'PlayStation 5' }],
              hypes: 300,
              genres: [{ name: 'Adventure' }],
            },
          ],
        };
      }
      if (payload.query.includes('sort total_rating desc')) {
        return [
          {
            id: 5002,
            name: 'Trending Hit',
            cover: { image_id: 'co_tr1' },
            platforms: [{ id: 6, name: 'PC' }],
            total_rating: 90.4,
            total_rating_count: 50,
          },
          {
            // duplicate id should be deduplicated in combined mode
            id: 5001,
            name: 'Upcoming Epic',
            cover: { image_id: 'co_up1' },
            platforms: [{ id: 167, name: 'PlayStation 5' }],
          },
        ];
      }
      if (payload.query.startsWith('where id = 119133;')) {
        return [{ id: 119133, summary: 'Tarnished journey.', videos: [{ video_id: 'abc123' }] }];
      }
      return [{ id: 1, name: 'Health OK' }];
    });

    const searchRes = await cloudSearchCatalog('Elden Ring', undefined, mockCallable);
    expect(searchRes.provider).toBe('igdb');
    expect(searchRes.results).toHaveLength(1);
    expect(searchRes.results[0].coverUrl).toBe(
      'https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co4jni.jpg'
    );
    expect(searchRes.results[0].platforms).toEqual(['playstation']);
    expect(searchRes.results[0].videoUrl).toBe('https://www.youtube.com/watch?v=E3Huy2cdih0');
    expect(calls[0].endpoint).toBe('games');

    const recsRes = await cloudGetRecommendations('combined', undefined, mockCallable);
    expect(recsRes.igdbConfigured).toBe(true);
    expect(recsRes.results.map((r) => r.igdbId)).toEqual([5001, 5002]);
    expect(recsRes.results[1].totalRating).toBe(90);

    const mediaRes = await cloudGetPreviewMedia(
      { title: 'Elden Ring', igdbId: 119133 },
      undefined,
      mockCallable
    );
    expect(mediaRes.summary).toBe('Tarnished journey.');
    expect(mediaRes.videoUrl).toBe('https://www.youtube.com/watch?v=abc123');

    const statusRes = await cloudCheckIgdbStatus({ force: true }, mockCallable);
    expect(statusRes).toEqual({
      igdbConfigured: true,
      credentialSource: 'cloud_function',
      maskedClientId: null,
      connectionState: 'connected',
      activeProvider: 'igdb',
      lastError: null,
    });

    const testRes = await cloudTestIgdbConnection(mockCallable);
    expect(testRes.ok).toBe(true);
    expect(testRes.status.connectionState).toBe('connected');
    expect(calls.every((c) => c.endpoint === 'games' && c.query.length > 0)).toBe(true);
  });
});

describe('20. Settings Upgrade: Layouts, Non-Destructive Ratings, Visibility & UI Zoom', () => {
  it('preserves sentiment, starRating, and scoreRating independently across sanitizer and Firestore sync', () => {
    const rawPayload = {
      games: [
        {
          id: 'multi-rate-1',
          title: 'Clair Obscur: Expedition 33',
          status: 'completed',
          platforms: ['pc', 'playstation'],
          sentiment: 'love',
          starRating: 5,
          scoreRating: 10,
        },
        {
          id: 'multi-rate-bad',
          title: 'Invalid Bounds Game',
          status: 'in_queue',
          platforms: ['switch'],
          sentiment: 'like',
          starRating: 9, // out of range -> dropped
          scoreRating: 0, // out of range -> dropped
        },
      ],
      preferences: {
        pausedColumnCollapsed: false,
        layoutMode: 'covers',
        ratingSystem: 'ten_point',
        hiddenCategories: ['paused_dropped', 'invalid_status'],
        autoHideEmptyCategories: true,
        showRecommendations: false,
        rightPanelOpen: false,
        uiZoomPercent: 123, // snaps to 120
      },
    };

    const sanitized = sanitizeLibraryPayload(rawPayload);
    const fullGame = sanitized.games.find((g) => g.id === 'multi-rate-1')!;
    const badGame = sanitized.games.find((g) => g.id === 'multi-rate-bad')!;
    expect(fullGame.sentiment).toBe('love');
    expect(fullGame.starRating).toBe(5);
    expect(fullGame.scoreRating).toBe(10);

    expect(badGame.sentiment).toBe('like');
    expect(badGame.starRating).toBeUndefined();
    expect(badGame.scoreRating).toBeUndefined();

    expect(sanitized.preferences.layoutMode).toBe('covers');
    expect(sanitized.preferences.ratingSystem).toBe('ten_point');
    expect(sanitized.preferences.hiddenCategories).toEqual(['paused_dropped']);
    expect(sanitized.preferences.autoHideEmptyCategories).toBe(true);
    expect(sanitized.preferences.showRecommendations).toBe(false);
    expect(sanitized.preferences.rightPanelOpen).toBe(false);
    expect(sanitized.preferences.uiZoomPercent).toBe(120);

    // Firestore serialization preserves all 3 rating fields and omits invalid/unset ones
    const serialized = serializeGameForFirestore(fullGame);
    expect(serialized.sentiment).toBe('love');
    expect(serialized.starRating).toBe(5);
    expect(serialized.scoreRating).toBe(10);
    expect(Object.values(serialized).includes(undefined)).toBe(false);

    const roundTrip = deserializeGameFromFirestore('multi-rate-1', serialized, 0);
    expect(roundTrip?.sentiment).toBe('love');
    expect(roundTrip?.starRating).toBe(5);
    expect(roundTrip?.scoreRating).toBe(10);

    // Changing ratingSystem or layoutMode triggers a Firestore userDoc diff write
    const basePrefs = serializeComparableUserDoc({
      seeded: true,
      preferences: { pausedColumnCollapsed: false, layoutMode: 'hybrid', ratingSystem: 'reactions' },
    });
    const diffPlan = computeFirestoreSyncBatch({
      remoteGamesSerialized: new Map(),
      nextGames: [],
      explicitDeletedIds: new Set(),
      remotePrefsSerialized: basePrefs,
      nextState: sanitized,
    });
    expect(diffPlan.userDoc).not.toBeNull();
    expect((diffPlan.userDoc?.data.preferences as Record<string, unknown>).layoutMode).toBe('covers');
    expect((diffPlan.userDoc?.data.preferences as Record<string, unknown>).ratingSystem).toBe('ten_point');
    expect((diffPlan.userDoc?.data.preferences as Record<string, unknown>).uiZoomPercent).toBe(120);
  });

  it('filters visible categories, clamps UI zoom steps, and evaluates numeric rating filters', () => {
    const counts = {
      now_playing: 2,
      in_queue: 0,
      upcoming: 1,
      completed: 0,
      paused_dropped: 3,
    };

    expect(
      getVisibleCategoryStatuses({
        hiddenCategories: ['paused_dropped'],
        autoHideEmptyCategories: true,
        countsByStatus: counts,
      })
    ).toEqual(['now_playing', 'upcoming']);

    // During drag, non-hidden empty categories remain valid drop targets
    expect(
      getVisibleCategoryStatuses({
        hiddenCategories: ['paused_dropped'],
        autoHideEmptyCategories: true,
        countsByStatus: counts,
        isDragging: true,
      })
    ).toEqual(['now_playing', 'in_queue', 'upcoming', 'completed']);

    expect(clampUiZoomPercent(50)).toBe(70);
    expect(clampUiZoomPercent(190)).toBe(150);
    expect(clampUiZoomPercent(114)).toBe(110);
    expect(stepUiZoomPercent(DEFAULT_UI_ZOOM, 1)).toBe(110);
    expect(stepUiZoomPercent(70, -1)).toBe(70);
    expect(stepUiZoomPercent(150, 1)).toBe(150);

    const game = {
      id: 'g-filter',
      title: 'Test Game',
      status: 'completed',
      order: 0,
      platforms: ['pc'],
      coverUrl: null,
      customCoverUrl: null,
      firstReleaseTimestamp: null,
      releaseDateHuman: null,
      sentiment: 'love',
      starRating: 4,
      scoreRating: 8,
      notes: '',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    } as GameItem;

    expect(matchesNumericRatingFilter(game, 'stars', '4plus')).toBe(true);
    expect(matchesNumericRatingFilter(game, 'stars', '5')).toBe(false);
    expect(matchesNumericRatingFilter(game, 'ten_point', '8plus')).toBe(true);
    expect(matchesNumericRatingFilter(game, 'ten_point', '9plus')).toBe(false);
    expect(matchesNumericRatingFilter(game, 'ten_point', 'unrated')).toBe(false);

    // 10-point desktop dropdown pill classes mirror mobile badge tiers + muted unrated pill
    expect(getTenPointPillClass(10)).toBe(`${getScoreRatingBadgeClass(10)} hover:brightness-110`);
    expect(getTenPointPillClass(9)).toBe(`${getScoreRatingBadgeClass(9)} hover:brightness-110`);
    expect(getTenPointPillClass(7)).toBe(`${getScoreRatingBadgeClass(7)} hover:brightness-110`);
    expect(getTenPointPillClass(5)).toBe(`${getScoreRatingBadgeClass(5)} hover:brightness-110`);
    expect(getTenPointPillClass(3)).toBe(`${getScoreRatingBadgeClass(3)} hover:brightness-110`);
    expect(getTenPointPillClass(null)).toBe(UNRATED_SCORE_PILL_CLASS);
    expect(getTenPointPillClass(undefined)).toBe(UNRATED_SCORE_PILL_CLASS);
  });
});

describe('21. igdbProxy Cloud Function Rate Limiting, Firestore Caching & 429 Handling', () => {
  interface MockDocData {
    [key: string]: unknown;
  }

  function createMockFirestore() {
    const store = new Map<string, MockDocData>();

    function makeDocRef(key: string) {
      return {
        path: key,
        async get() {
          const data = store.get(key);
          return {
            exists: data !== undefined,
            data: () => (data ? { ...data } : undefined),
          };
        },
        async set(data: MockDocData) {
          store.set(key, { ...data });
        },
      };
    }

    return {
      store,
      collection(name: string) {
        return {
          doc(id: string) {
            return makeDocRef(`${name}/${id}`);
          },
        };
      },
      async runTransaction<T>(fn: (tx: {
        get: (ref: ReturnType<typeof makeDocRef>) => Promise<{ exists: boolean; data: () => MockDocData | undefined }>;
        set: (ref: ReturnType<typeof makeDocRef>, data: MockDocData) => void;
      }) => Promise<T>): Promise<T> {
        const pendingSets: Array<{ ref: ReturnType<typeof makeDocRef>; data: MockDocData }> = [];
        const tx = {
          get: (ref: ReturnType<typeof makeDocRef>) => ref.get(),
          set: (ref: ReturnType<typeof makeDocRef>, data: MockDocData) => {
            pendingSets.push({ ref, data });
          },
        };
        const result = await fn(tx);
        for (const item of pendingSets) {
          store.set(item.ref.path, { ...item.data });
        }
        return result;
      },
    };
  }

  const req = createRequire(import.meta.url);
  const fnModule = req('../functions/index.js') as {
    igdbProxy: unknown;
    _test: {
      MAX_REQUESTS_PER_MINUTE: number;
      RATE_LIMIT_WINDOW_MS: number;
      TTL_RECOMMENDATIONS_MS: number;
      TTL_ACCLAIMED_MS: number;
      TTL_SEARCH_MS: number;
      TTL_GAME_DETAILS_MS: number;
      MAX_SIMILAR_GAME_IDS: number;
      buildIgdbCacheKey: (endpoint: string, query: string) => string;
      classifyIgdbQueryTtl: (query: string) => { category: string; ttlMs: number };
      trimIgdbPayload: (raw: unknown) => Array<Record<string, unknown>>;
      handleIgdbProxyRequest: (
        request: { auth?: { uid: string }; data?: { endpoint?: string; query?: string } },
        deps: Record<string, unknown>
      ) => Promise<unknown>;
      ensureDefaultApp: () => { name: string };
      getDb: () => unknown;
      resetTokenCache: () => void;
    };
  };
  const helpers = fnModule._test;

  afterEach(() => {
    helpers.resetTokenCache();
  });

  it('keeps _test non-enumerable, initializes [DEFAULT] app safely, and classifies TTLs & deterministic cache keys', () => {
    expect(Object.keys(fnModule)).toEqual(['igdbProxy']);
    expect(helpers.ensureDefaultApp().name).toBe('[DEFAULT]');
    expect(helpers.getDb()).toBeTruthy();

    // Regression: even when a named internal Firebase Admin app exists, ensureDefaultApp() returns [DEFAULT]
    const adminApp = req('../functions/node_modules/firebase-admin/lib/app/index.js') as {
      getApps: () => Array<{ name: string }>;
      initializeApp: (opts?: Record<string, unknown>, name?: string) => { name: string };
    };
    if (!adminApp.getApps().some((a) => a.name === '__FIREBASE_INTERNAL_TEST__')) {
      adminApp.initializeApp({ projectId: 'demo-test' }, '__FIREBASE_INTERNAL_TEST__');
    }
    expect(adminApp.getApps().length).toBeGreaterThan(1);
    expect(helpers.ensureDefaultApp().name).toBe('[DEFAULT]');

    expect(helpers.MAX_REQUESTS_PER_MINUTE).toBe(30);
    expect(helpers.TTL_RECOMMENDATIONS_MS).toBe(6 * 60 * 60 * 1000);
    expect(helpers.TTL_ACCLAIMED_MS).toBe(24 * 60 * 60 * 1000);
    expect(helpers.TTL_SEARCH_MS).toBe(60 * 60 * 1000);
    expect(helpers.TTL_GAME_DETAILS_MS).toBe(24 * 60 * 60 * 1000);
    expect(helpers.MAX_SIMILAR_GAME_IDS).toBe(15);

    expect(
      helpers.classifyIgdbQueryTtl(
        'fields name; where platforms = (6, 130, 167) & first_release_date > 1798000000; sort hypes desc; limit 70;'
      )
    ).toEqual({ category: 'recommendations', ttlMs: helpers.TTL_RECOMMENDATIONS_MS });

    expect(
      helpers.classifyIgdbQueryTtl(
        'fields name; where platforms = (6, 130, 167) & cover != null & total_rating >= 80 & total_rating_count >= 15 & total_rating_count <= 300; sort total_rating desc; limit 60;'
      )
    ).toEqual({ category: 'acclaimed', ttlMs: helpers.TTL_ACCLAIMED_MS });

    expect(
      helpers.classifyIgdbQueryTtl('search "Elden Ring"; fields name; limit 12;')
    ).toEqual({ category: 'search', ttlMs: helpers.TTL_SEARCH_MS });

    expect(
      helpers.classifyIgdbQueryTtl('where id = 119133; fields summary, videos.video_id; limit 1;')
    ).toEqual({ category: 'game_details', ttlMs: helpers.TTL_GAME_DETAILS_MS });

    expect(
      helpers.classifyIgdbQueryTtl(
        'fields name, similar_games; where id = (303, 101, 202) & cover != null; limit 25;'
      )
    ).toEqual({ category: 'game_details', ttlMs: helpers.TTL_GAME_DETAILS_MS });

    // Rolling 5-year queries still classify cleanly under 24h TTL and share cache keys all UTC day
    const morningMs = Date.UTC(2026, 11, 29, 2, 10, 0);
    const afternoonMs = Date.UTC(2026, 11, 29, 15, 30, 0);
    const eveningMs = Date.UTC(2026, 11, 29, 22, 45, 0);

    const acclaimedMorning = buildIgdbRecommendationsQuery('acclaimed', morningMs);
    const acclaimedAfternoon = buildIgdbRecommendationsQuery('acclaimed', afternoonMs);
    const acclaimedEvening = buildIgdbRecommendationsQuery('acclaimed', eveningMs);
    expect(helpers.classifyIgdbQueryTtl(acclaimedAfternoon)).toEqual({
      category: 'acclaimed',
      ttlMs: helpers.TTL_ACCLAIMED_MS,
    });
    expect(helpers.buildIgdbCacheKey('games', acclaimedMorning)).toBe(
      helpers.buildIgdbCacheKey('games', acclaimedEvening)
    );

    const similarMorning = buildIgdbGamesByIdsQuery([303, 101, 202], morningMs)!;
    const similarAfternoon = buildIgdbGamesByIdsQuery([303, 101, 202], afternoonMs)!;
    const similarEvening = buildIgdbGamesByIdsQuery([101, 202, 303], eveningMs)!;
    expect(helpers.classifyIgdbQueryTtl(similarAfternoon)).toEqual({
      category: 'game_details',
      ttlMs: helpers.TTL_GAME_DETAILS_MS,
    });
    expect(helpers.buildIgdbCacheKey('games', similarMorning)).toBe(
      helpers.buildIgdbCacheKey('games', similarEvening)
    );

    // Batched ID queries with the same set of IDs in different order share one cache key
    expect(
      helpers.buildIgdbCacheKey('games', 'fields name; where id = (303, 101, 202); limit 25;')
    ).toBe(
      helpers.buildIgdbCacheKey('games', 'fields name; where id = (101, 202, 303); limit 25;')
    );

    // trimIgdbPayload caps similar_games to 15 deduplicated positive integer IDs
    const trimmed = helpers.trimIgdbPayload([
      {
        id: 1,
        name: 'Anchor',
        similar_games: [10, 20, 10, -5, { id: 30 }, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 170],
        extra: 'strip-me',
      },
    ]);
    expect(trimmed[0].extra).toBeUndefined();
    expect(trimmed[0].similar_games).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150]);

    // Case-insensitive search terms share cache key
    expect(
      helpers.buildIgdbCacheKey('games', 'search "Hades II"; fields name; limit 12;')
    ).toBe(
      helpers.buildIgdbCacheKey('games', '  search "hades ii";   fields name; limit 12; ')
    );

    // Recommendation queries differing by a few seconds within the same hour share cache key
    const k1 = helpers.buildIgdbCacheKey(
      'games',
      'fields name; where first_release_date > 1798002010; sort hypes desc; limit 30;'
    );
    const k2 = helpers.buildIgdbCacheKey(
      'games',
      'fields name; where first_release_date > 1798002599; sort hypes desc; limit 30;'
    );
    expect(k1).toBe(k2);
  });

  it('rejects unauthenticated callers, enforces 30 req/min rate limit, caches trimmed results, and maps HTTP 429', async () => {
    const mockDb = createMockFirestore();
    let clockMs = 1_798_000_000_000;
    let igdbCalls = 0;

    const mockFetch = vi.fn(async (url: string) => {
      if (url.includes('id.twitch.tv/oauth2/token')) {
        return new Response(JSON.stringify({ access_token: 'tw_tok', expires_in: 3600 }), {
          status: 200,
        });
      }
      igdbCalls += 1;
      return new Response(
        JSON.stringify([
          {
            id: 119133,
            name: 'Elden Ring',
            summary: 'Rise, Tarnished.',
            cover: { id: 99, image_id: 'co4jni', url: '//unused' },
            videos: [
              { id: 1, video_id: 'E3Huy2cdih0', name: 'Launch Trailer' },
              { id: 2, video_id: 'extra_unused' },
            ],
            genres: [{ id: 12, name: 'Role-playing (RPG)', slug: 'rpg' }],
            platforms: [{ id: 167, name: 'PlayStation 5', abbreviation: 'PS5', slug: 'ps5' }],
            first_release_date: 1645747200,
            release_dates: [{ id: 1, human: 'Feb 25, 2022', region: 8 }],
            unused_heavy_field: 'x'.repeat(500),
          },
        ]),
        { status: 200 }
      );
    });

    const deps = {
      db: mockDb,
      fetchFn: mockFetch,
      nowFn: () => clockMs,
      clientId: 'cid',
      clientSecret: 'csec',
    };

    // Unauthenticated rejected
    await expect(
      helpers.handleIgdbProxyRequest({ data: { endpoint: 'games', query: 'fields name; limit 1;' } }, deps)
    ).rejects.toMatchObject({ code: 'unauthenticated' });

    // First search misses cache, fetches IGDB, trims payload, and writes cache
    const searchQuery = 'search "Elden Ring"; fields name; limit 12;';
    const res1 = (await helpers.handleIgdbProxyRequest(
      { auth: { uid: 'user-a' }, data: { endpoint: 'games', query: searchQuery } },
      deps
    )) as Array<Record<string, unknown>>;
    expect(igdbCalls).toBe(1);
    expect(res1).toHaveLength(1);
    expect(res1[0].unused_heavy_field).toBeUndefined();
    expect(res1[0].cover).toEqual({ image_id: 'co4jni' });
    expect(res1[0].videos).toEqual([{ video_id: 'E3Huy2cdih0' }]);
    expect(res1[0].release_dates).toEqual([{ human: 'Feb 25, 2022' }]);

    // Second identical search hits Firestore cache (0 extra IGDB calls)
    clockMs += 1000;
    const res2 = await helpers.handleIgdbProxyRequest(
      { auth: { uid: 'user-a' }, data: { endpoint: 'games', query: searchQuery } },
      deps
    );
    expect(igdbCalls).toBe(1);
    expect(res2).toEqual(res1);

    // After 1h search TTL expires, re-fetches from IGDB
    clockMs += helpers.TTL_SEARCH_MS + 1000;
    await helpers.handleIgdbProxyRequest(
      { auth: { uid: 'user-a' }, data: { endpoint: 'games', query: searchQuery } },
      deps
    );
    expect(igdbCalls).toBe(2);

    // Enforce 30 req/min per-user limit (1 already used in current window -> 29 more allowed)
    for (let i = 0; i < 29; i += 1) {
      await helpers.handleIgdbProxyRequest(
        { auth: { uid: 'user-a' }, data: { endpoint: 'games', query: searchQuery } },
        deps
      );
    }
    await expect(
      helpers.handleIgdbProxyRequest(
        { auth: { uid: 'user-a' }, data: { endpoint: 'games', query: searchQuery } },
        deps
      )
    ).rejects.toMatchObject({ code: 'resource-exhausted' });

    // Other user is unaffected by user-a's limit
    await expect(
      helpers.handleIgdbProxyRequest(
        { auth: { uid: 'user-b' }, data: { endpoint: 'games', query: searchQuery } },
        deps
      )
    ).resolves.toEqual(res1);

    // After 60s window expires, user-a is allowed again
    clockMs += helpers.RATE_LIMIT_WINDOW_MS + 1000;
    await expect(
      helpers.handleIgdbProxyRequest(
        { auth: { uid: 'user-a' }, data: { endpoint: 'games', query: searchQuery } },
        deps
      )
    ).resolves.toEqual(res1);

    // Upstream IGDB HTTP 429 maps to resource-exhausted
    const mockFetch429 = vi.fn(async (url: string) => {
      if (url.includes('id.twitch.tv/oauth2/token')) {
        return new Response(JSON.stringify({ access_token: 'tw_tok', expires_in: 3600 }), {
          status: 200,
        });
      }
      return new Response('Too Many Requests', { status: 429 });
    });
    await expect(
      helpers.handleIgdbProxyRequest(
        { auth: { uid: 'user-c' }, data: { endpoint: 'games', query: 'search "Rate Limited"; fields name; limit 12;' } },
        { ...deps, fetchFn: mockFetch429 }
      )
    ).rejects.toMatchObject({ code: 'resource-exhausted' });
  });
});

describe('22. Hybrid/Covers Only, Legacy Mode Migration & Per-Device Preferences', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('exposes only hybrid and covers layout modes and migrates legacy lanes preference to hybrid', () => {
    expect(LAYOUT_MODES.map((m) => m.key)).toEqual(['hybrid', 'covers']);
    expect(normalizeLayoutMode('covers')).toBe('covers');
    expect(normalizeLayoutMode('hybrid')).toBe('hybrid');
    expect(normalizeLayoutMode('lanes')).toBe('hybrid');
    expect(normalizeLayoutMode('unknown')).toBe('hybrid');

    const migrated = sanitizeLibraryPayload({
      games: [],
      preferences: {
        pausedColumnCollapsed: false,
        layoutMode: 'lanes',
      },
    });
    expect(migrated.preferences.layoutMode).toBe('hybrid');
  });

  it('isolates layoutMode, showRecommendations, and uiZoomPercent independently per device profile', () => {
    const storageMap = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => {
          storageMap.set(k, v);
        },
        removeItem: (k: string) => {
          storageMap.delete(k);
        },
      },
    });

    expect(resolveDeviceProfile({ isNative: true, viewportWidth: 1200 })).toBe('mobile');
    expect(resolveDeviceProfile({ isNative: false, viewportWidth: 412 })).toBe('mobile');
    expect(resolveDeviceProfile({ isNative: false, viewportWidth: 1280 })).toBe('desktop');

    // Seed a legacy mode in mobile storage -> automatically migrates to 'hybrid'
    storageMap.set(
      `${DEVICE_PREFS_STORAGE_KEY_PREFIX}mobile`,
      JSON.stringify({ layoutMode: 'lanes', showRecommendations: false, uiZoomPercent: 90 })
    );
    const mobileRead = readDevicePreferences('mobile');
    expect(mobileRead).toEqual({
      layoutMode: 'hybrid',
      showRecommendations: false,
      uiZoomPercent: 90,
    });

    // Save desktop preferences independently
    writeDevicePreferences('desktop', {
      layoutMode: 'covers',
      showRecommendations: true,
      uiZoomPercent: 120,
    });

    // Verify neither device overwrites the other
    expect(readDevicePreferences('desktop')).toEqual({
      layoutMode: 'covers',
      showRecommendations: true,
      uiZoomPercent: 120,
    });
    expect(readDevicePreferences('mobile')).toEqual({
      layoutMode: 'hybrid',
      showRecommendations: false,
      uiZoomPercent: 90,
    });

    // Centralized defaults, alias normalization, patch, and one-time seeding
    expect(DEFAULT_DEVICE_PREFERENCES).toEqual({
      layoutMode: 'hybrid',
      showRecommendations: true,
      uiZoomPercent: 100,
    });
    expect(
      normalizeDevicePreferences(
        { layoutMode: 'lanes', showRecommendedSpotlight: false, uiZoomPercent: 124 },
        'desktop'
      )
    ).toEqual({
      layoutMode: 'hybrid',
      showRecommendations: false,
      uiZoomPercent: 120,
    });

    expect(patchDevicePreferences('mobile', { uiZoomPercent: 110 })).toEqual({
      layoutMode: 'hybrid',
      showRecommendations: false,
      uiZoomPercent: 110,
    });
    // Existing profile is not overwritten by seedDevicePreferencesIfUnset
    expect(seedDevicePreferencesIfUnset('desktop', { layoutMode: 'hybrid' })).toBeNull();
    storageMap.delete(`${DEVICE_PREFS_STORAGE_KEY_PREFIX}desktop`);
    expect(
      seedDevicePreferencesIfUnset('desktop', {
        layoutMode: 'lanes' as never,
        showRecommendations: false,
        uiZoomPercent: 130,
      })
    ).toEqual({
      layoutMode: 'hybrid',
      showRecommendations: false,
      uiZoomPercent: 130,
    });
  });
});

describe('23. "For You" Taste Profile, Freshness Decay, Smart Mix & 7-Day Similar Cache', () => {
  afterEach(() => {
    resetIgdbCloudClientState();
    vi.unstubAllGlobals();
  });

  function mkLibGame(overrides: Partial<GameItem> & { id: string; title: string }): GameItem {
    return {
      status: 'completed',
      order: 0,
      platforms: ['pc'],
      coverUrl: null,
      customCoverUrl: null,
      firstReleaseTimestamp: null,
      releaseDateHuman: null,
      sentiment: null,
      notes: '',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      ...overrides,
    };
  }

  function mkRec(overrides: Partial<RecommendedGame> & { igdbId: number; title: string }): RecommendedGame {
    return {
      externalId: `igdb:${overrides.igdbId}`,
      coverUrl: `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co${overrides.igdbId}.jpg`,
      platforms: ['pc'],
      genres: [],
      firstReleaseTimestamp: Date.UTC(2025, 5, 15),
      releaseDateHuman: null,
      releaseYear: null,
      hypes: null,
      totalRating: null,
      totalRatingCount: null,
      summary: null,
      videoUrl: null,
      ...overrides,
    };
  }

  it('weights platform & genre affinity across Reactions, Stars, and 10-Point ratings', () => {
    const library = [
      mkLibGame({
        id: 'l1',
        igdbId: 1,
        title: 'Love RPG',
        status: 'now_playing',
        platforms: ['playstation'],
        sentiment: 'love',
      }),
      mkLibGame({
        id: 'l2',
        igdbId: 2,
        title: 'Five Star Indie',
        status: 'completed',
        platinumed: true,
        platforms: ['playstation'],
        starRating: 5,
      }),
      mkLibGame({
        id: 'l3',
        igdbId: 3,
        title: 'Nine Point Tactics',
        status: 'completed',
        platforms: ['pc'],
        scoreRating: 9,
      }),
      mkLibGame({
        id: 'l4',
        igdbId: 4,
        title: 'Disliked Shooter',
        status: 'paused_dropped',
        platforms: ['switch'],
        sentiment: 'dislike',
        starRating: 1,
        scoreRating: 3,
      }),
    ];

    const genreLookup: Record<number, string[]> = {
      1: ['Role-playing (RPG)', 'Adventure'],
      2: ['Indie'],
      3: ['Turn-based strategy (TBS)'],
      4: ['Shooter'],
    };

    const profile = buildTasteProfile(library, genreLookup);
    expect(profile.hasPersonalSignals).toBe(true);
    expect(profile.topPlatforms[0]).toBe('playstation');
    expect(profile.genreWeights['rpg']).toBeGreaterThan(0);
    expect(profile.genreWeights['indie']).toBeGreaterThan(0);
    expect(profile.genreWeights['turn-based strategy']).toBeGreaterThan(0);
    expect(profile.genreWeights['shooter']).toBeLessThan(0);
  });

  it('prunes freshness entries older than 14 days and deprioritizes games shown within 5 days', () => {
    const nowMs = Date.UTC(2026, 11, 29);
    const pruned = pruneRecentlyShownMap(
      {
        fresh: nowMs - 2 * 24 * 60 * 60 * 1000,
        old_but_valid: nowMs - 10 * 24 * 60 * 60 * 1000,
        expired: nowMs - FRESHNESS_PRUNE_AGE_MS - 1000,
        bogus: 'not-a-number',
      },
      nowMs
    );
    expect(Object.keys(pruned).sort()).toEqual(['fresh', 'old_but_valid']);

    expect(computeFreshnessMultiplier(undefined, nowMs)).toBe(1.0);
    expect(computeFreshnessMultiplier(nowMs - FRESHNESS_RECENT_WINDOW_MS - 1000, nowMs)).toBe(1.0);
    expect(computeFreshnessMultiplier(nowMs - 60_000, nowMs)).toBeLessThan(0.1);

    // Unseen game always surfaces ahead of recently-shown games
    const recFresh = mkRec({ igdbId: 500, title: 'Unseen Title', genres: ['Adventure'] });
    const recSeen = mkRec({ igdbId: 501, title: 'Seen Yesterday', genres: ['Adventure'] });
    const deck = buildForYouSpotlightDeck({
      upcoming: [],
      trending: [recSeen, recFresh],
      acclaimed: [],
      libraryGames: [],
      dismissedIds: [],
      recentlyShownMap: { '501': nowMs - 24 * 60 * 60 * 1000 },
      rng: () => 0,
      nowMs,
    });
    expect(deck.map((d) => d.igdbId)).toEqual([500, 501]);

    // Graceful fallback when ALL candidates were recently shown
    const allSeenDeck = buildForYouSpotlightDeck({
      upcoming: [],
      trending: [recSeen, recFresh],
      acclaimed: [],
      libraryGames: [],
      dismissedIds: [],
      recentlyShownMap: {
        '500': nowMs - 2 * 24 * 60 * 60 * 1000,
        '501': nowMs - 1 * 24 * 60 * 60 * 1000,
      },
      rng: () => 0.5,
      nowMs,
    });
    expect(allSeenDeck).toHaveLength(2);
  });

  it('blends Smart Mix pools, excludes library IDs/titles & dismissed IDs, and emits concise reason tags', () => {
    const library = [
      mkLibGame({
        id: 'fav',
        igdbId: 10,
        title: 'Metaphor: ReFantazio',
        status: 'completed',
        platforms: ['playstation'],
        sentiment: 'love',
        scoreRating: 10,
      }),
    ];

    const upcoming = [
      mkRec({ igdbId: 201, title: 'Next Big Release', platforms: ['pc'], genres: ['Racing'], hypes: 500 }),
      mkRec({ igdbId: 999, title: 'Metaphor: ReFantazio', platforms: ['playstation'], genres: ['RPG'] }), // duplicate normalized title -> excluded
    ];
    const trending = [
      mkRec({ igdbId: 202, title: 'Trending Action', platforms: ['pc'], genres: ['Fighting'], totalRating: 85 }),
      mkRec({ igdbId: 203, title: 'Dismissed Hit', platforms: ['pc'], genres: ['RPG'], totalRating: 92 }),
    ];
    const acclaimed = [
      mkRec({ igdbId: 301, title: 'Quiet Masterpiece', platforms: ['switch'], genres: ['Puzzle'], totalRating: 90, totalRatingCount: 80 }),
      mkRec({ igdbId: 302, title: 'PlayStation RPG Match', platforms: ['playstation'], genres: ['Role-playing (RPG)'], totalRating: 88, totalRatingCount: 120 }),
    ];
    const similar = [
      mkRec({ igdbId: 401, title: 'Persona Echoes', platforms: ['playstation'], genres: ['Role-playing (RPG)'], totalRating: 91 }),
    ];

    const deck = buildForYouSpotlightDeck({
      upcoming,
      trending,
      acclaimed,
      similar,
      anchorBySimilarId: { 401: { title: 'Metaphor: ReFantazio', loved: true } },
      libraryGames: library,
      dismissedIds: [203],
      libraryGenresByIgdbId: { 10: ['Role-playing (RPG)'] },
      rng: () => 0.25,
    });

    const ids = deck.map((d) => d.igdbId);
    expect(ids).not.toContain(999); // normalized title match excluded
    expect(ids).not.toContain(203); // dismissed excluded
    expect(new Set(ids)).toEqual(new Set([201, 202, 301, 302, 401]));

    const byId = new Map(deck.map((d) => [d.igdbId, d]));
    expect(byId.get(401)?.reason).toBe('Because you loved Metaphor: ReFantazio');
    expect(byId.get(302)?.reason).toBe('Matches your PlayStation & RPG taste');
    expect(byId.get(301)?.reason).toBe('Hidden Gem');
    expect(byId.get(201)?.reason).toBe('Hot Upcoming');
    expect(byId.get(202)?.reason).toBe('Trending Recent');

    // Weighted randomness varies order across different RNG outputs
    let s1 = 0.05;
    let s2 = 0.92;
    const deckA = buildForYouSpotlightDeck({
      upcoming,
      trending,
      acclaimed,
      similar,
      anchorBySimilarId: { 401: { title: 'Metaphor: ReFantazio', loved: true } },
      libraryGames: library,
      dismissedIds: [203],
      libraryGenresByIgdbId: { 10: ['Role-playing (RPG)'] },
      rng: () => {
        s1 = (s1 + 0.37) % 1;
        return s1;
      },
    });
    const deckB = buildForYouSpotlightDeck({
      upcoming,
      trending,
      acclaimed,
      similar,
      anchorBySimilarId: { 401: { title: 'Metaphor: ReFantazio', loved: true } },
      libraryGames: library,
      dismissedIds: [203],
      libraryGenresByIgdbId: { 10: ['Role-playing (RPG)'] },
      rng: () => {
        s2 = (s2 + 0.61) % 1;
        return s2;
      },
    });
    expect(deckA.map((d) => d.igdbId)).not.toEqual(deckB.map((d) => d.igdbId));
  });

  it('batches similar_games into one lookup and caches results in localStorage for 7 days', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    });

    const queries: string[] = [];
    const mockCallable = vi.fn(async (payload: { endpoint: string; query: string }) => {
      queries.push(payload.query);
      if (payload.query.startsWith('fields id, name, genres.name, similar_games;')) {
        return [
          { id: 10, name: 'Loved Game', genres: [{ name: 'Role-playing (RPG)' }], similar_games: [77, 88, 10] },
        ];
      }
      if (payload.query.includes('where id = (77)')) {
        return [
          {
            id: 77,
            name: 'Similar One',
            cover: { image_id: 'co77' },
            platforms: [{ id: 167, name: 'PlayStation 5' }],
            genres: [{ name: 'Role-playing (RPG)' }],
            first_release_date: Math.floor(Date.UTC(2024, 5, 1) / 1000),
          },
          {
            id: 88,
            name: 'Similar Two',
            cover: { image_id: 'co88' },
            platforms: [{ id: 6, name: 'PC' }],
            genres: [{ name: 'Adventure' }],
          },
        ];
      }
      return [];
    });

    const lib = [
      mkLibGame({
        id: 'lib-10',
        igdbId: 10,
        title: 'Loved Game',
        status: 'completed',
        sentiment: 'love',
      }),
    ];

    const nowMs = Date.UTC(2026, 11, 29);
    expect(SIMILAR_CACHE_STORAGE_KEY).toBe('vaultplay:recommended:similarCache:v2');
    const first = await cloudGetPersonalizedSignals(
      { libraryGames: lib, dismissedIds: [88] },
      undefined,
      mockCallable,
      nowMs
    );
    expect(first.cached).toBe(false);
    expect(queries).toHaveLength(2); // 1 seed metadata + 1 batched similar lookup
    expect(queries[1]).toContain('where id = (77)');
    expect(queries[1]).toContain(`first_release_date >= ${getRecommendationMinReleaseUnixSec(nowMs)}`);
    expect(first.similarGames.map((g) => g.igdbId)).toEqual([77]);
    expect(store.has(SIMILAR_CACHE_STORAGE_KEY)).toBe(true);

    // Within 7 days, serves straight from localStorage with 0 extra IGDB calls
    const second = await cloudGetPersonalizedSignals(
      { libraryGames: lib, dismissedIds: [88] },
      undefined,
      mockCallable,
      nowMs + SIMILAR_CACHE_TTL_MS - 60_000
    );
    expect(second.cached).toBe(true);
    expect(queries).toHaveLength(2);
  });

  it('enforces rolling 5-year release cutoff (allowing upcoming, excluding undated gems/similar, keeping old library games in taste profile)', () => {
    const nowMs = Date.UTC(2026, 11, 29, 19, 45, 0);
    const expectedCutoffMs = Date.UTC(2021, 11, 29, 0, 0, 0, 0);
    expect(getRecommendationMinReleaseMs(nowMs)).toBe(expectedCutoffMs);
    expect(getRecommendationMinReleaseUnixSec(nowMs)).toBe(Math.floor(expectedCutoffMs / 1000));

    // Direct helper checks
    expect(
      isWithinRecommendationReleaseWindow(
        { firstReleaseTimestamp: expectedCutoffMs, releaseYear: 2021, releaseDateHuman: 'Dec 2021' },
        { nowMs, requireReleaseDate: true }
      )
    ).toBe(true);
    expect(
      isWithinRecommendationReleaseWindow(
        { firstReleaseTimestamp: expectedCutoffMs - 1000, releaseYear: 2021, releaseDateHuman: 'Dec 2021' },
        { nowMs, requireReleaseDate: true }
      )
    ).toBe(false);
    expect(
      isWithinRecommendationReleaseWindow(
        { firstReleaseTimestamp: Date.UTC(2027, 4, 1), releaseYear: 2027, releaseDateHuman: 'May 2027' },
        { nowMs, requireReleaseDate: true }
      )
    ).toBe(true);
    expect(
      isWithinRecommendationReleaseWindow(
        { firstReleaseTimestamp: null, releaseYear: null, releaseDateHuman: 'TBA' },
        { nowMs, requireReleaseDate: true }
      )
    ).toBe(false);
    expect(
      isWithinRecommendationReleaseWindow(
        { firstReleaseTimestamp: null, releaseYear: null, releaseDateHuman: 'TBA' },
        { nowMs, requireReleaseDate: false }
      )
    ).toBe(true);

    // Older library games (1998, 2015) remain fully eligible for Taste Profile & anchor selection
    const oldLibrary = [
      mkLibGame({
        id: 'old-1',
        igdbId: 1001,
        title: 'Classic JRPG 1998',
        status: 'completed',
        platinumed: true,
        platforms: ['playstation'],
        sentiment: 'love',
        firstReleaseTimestamp: Date.UTC(1998, 10, 21),
      }),
      mkLibGame({
        id: 'old-2',
        igdbId: 1002,
        title: 'Acclaimed RPG 2015',
        status: 'completed',
        platforms: ['pc'],
        starRating: 5,
        scoreRating: 10,
        firstReleaseTimestamp: Date.UTC(2015, 4, 19),
      }),
    ];
    const taste = buildTasteProfile(oldLibrary, {
      1001: ['Role-playing (RPG)'],
      1002: ['Role-playing (RPG)', 'Adventure'],
    });
    expect(taste.hasPersonalSignals).toBe(true);
    expect(taste.genreWeights['rpg']).toBeGreaterThan(0);
    expect(taste.topPlatforms).toContain('playstation');
    expect(taste.topPlatforms).toContain('pc');
    expect(selectTopAnchorLibraryGames(oldLibrary, 4).map((a) => a.igdbId)).toEqual([1001, 1002]);

    // Smart Mix + filterEligibleRecommendations exclude >5yo & undated gems/similar while keeping recent + upcoming
    const poolUpcoming = [
      mkRec({ igdbId: 601, title: 'Future Hit 2027', firstReleaseTimestamp: Date.UTC(2027, 2, 10), releaseYear: 2027, releaseDateHuman: 'Mar 2027' }),
      mkRec({ igdbId: 602, title: 'Undated TBA Upcoming', firstReleaseTimestamp: null, releaseYear: null, releaseDateHuman: 'TBA' }),
      mkRec({ igdbId: 603, title: 'Ancient Year Only', firstReleaseTimestamp: null, releaseYear: 2015, releaseDateHuman: '2015' }),
    ];
    const poolTrending = [
      mkRec({ igdbId: 604, title: 'Exact Boundary Release', firstReleaseTimestamp: expectedCutoffMs, releaseYear: 2021 }),
      mkRec({ igdbId: 605, title: 'Old 2019 Release', firstReleaseTimestamp: Date.UTC(2019, 8, 1), releaseYear: 2019 }),
    ];
    const poolAcclaimed = [
      mkRec({ igdbId: 606, title: 'Recent Gem 2024', firstReleaseTimestamp: Date.UTC(2024, 3, 15), totalRating: 89, totalRatingCount: 120 }),
      mkRec({ igdbId: 607, title: 'Legacy Gem 2016', firstReleaseTimestamp: Date.UTC(2016, 1, 1), totalRating: 92, totalRatingCount: 150 }),
      mkRec({ igdbId: 608, title: 'Undated Legacy Gem', firstReleaseTimestamp: null, releaseYear: null, releaseDateHuman: null, totalRating: 90, totalRatingCount: 90 }),
    ];
    const poolSimilar = [
      mkRec({ igdbId: 609, title: 'Modern Sequel 2025', firstReleaseTimestamp: Date.UTC(2025, 1, 20), genres: ['Role-playing (RPG)'] }),
      mkRec({ igdbId: 610, title: 'Old Prequel 2012', firstReleaseTimestamp: Date.UTC(2012, 9, 10), genres: ['Role-playing (RPG)'] }),
      mkRec({ igdbId: 611, title: 'Undated Similar', firstReleaseTimestamp: null, releaseYear: null, releaseDateHuman: 'TBA' }),
    ];

    const filteredDirect = filterEligibleRecommendations(
      [...poolUpcoming, ...poolTrending],
      oldLibrary,
      [],
      { nowMs }
    );
    expect(new Set(filteredDirect.map((g) => g.igdbId))).toEqual(new Set([601, 602, 604]));

    const smartDeck = buildForYouSpotlightDeck({
      upcoming: poolUpcoming,
      trending: poolTrending,
      acclaimed: poolAcclaimed,
      similar: poolSimilar,
      anchorBySimilarId: {
        609: { title: 'Classic JRPG 1998', loved: true },
        610: { title: 'Classic JRPG 1998', loved: true },
        611: { title: 'Classic JRPG 1998', loved: true },
      },
      libraryGames: oldLibrary,
      dismissedIds: [],
      libraryGenresByIgdbId: { 1001: ['Role-playing (RPG)'] },
      nowMs,
      rng: () => 0.3,
    });
    expect(new Set(smartDeck.map((e) => e.igdbId))).toEqual(new Set([601, 602, 604, 606, 609]));
  });
});

describe('24. GitHub Release Update Checker (Semver, 6h Cache & Silent Errors)', () => {
  function createMemoryStorage() {
    const map = new Map<string, string>();
    return {
      map,
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };
  }

  it('exposes package.json version via __APP_VERSION__ and compares semantic versions properly', () => {
    expect(getCurrentAppVersion()).toBe('1.0.3');

    expect(parseSemver('v1.0.4')).toEqual({
      major: 1,
      minor: 0,
      patch: 4,
      normalized: '1.0.4',
    });
    expect(parseSemver('V2.3.10+build.5')).toEqual({
      major: 2,
      minor: 3,
      patch: 10,
      normalized: '2.3.10',
    });

    // Reject malformed and prerelease tags
    for (const bad of ['', 'latest', '1.0', 'vv1.0.4', '1.0.x', 'v1.0.4-beta.1']) {
      expect(parseSemver(bad)).toBeNull();
      expect(isNewerSemver(bad, '1.0.3')).toBe(false);
    }

    // Newer patch, double-digit patch, minor, major
    expect(compareSemver('v1.0.4', '1.0.3')).toBe(1);
    expect(compareSemver('1.0.10', '1.0.3')).toBe(1);
    expect(compareSemver('v1.1.0', '1.0.9')).toBe(1);
    expect(compareSemver('V2.0.0', '1.9.9')).toBe(1);

    // Equal and older
    expect(compareSemver('v1.0.3', '1.0.3')).toBe(0);
    expect(compareSemver('1.0.2', '1.0.3')).toBe(-1);
    expect(compareSemver('0.9.99', '1.0.3')).toBe(-1);
    expect(isNewerSemver('1.0.10', '1.0.3')).toBe(true);
    expect(isNewerSemver('v1.0.3', '1.0.3')).toBe(false);
    expect(isNewerSemver('1.0.2', '1.0.3')).toBe(false);

    // URL sanitization allows only https://github.com URLs
    expect(sanitizeGitHubReleaseUrl('https://github.com/Victorious416/VaultPlay/releases/tag/v1.0.4')).toBe(
      'https://github.com/Victorious416/VaultPlay/releases/tag/v1.0.4'
    );
    expect(sanitizeGitHubReleaseUrl('https://evil.example.com/release')).toBe(
      GITHUB_LATEST_RELEASE_FALLBACK_URL
    );
    expect(sanitizeGitHubReleaseUrl('javascript:alert(1)')).toBe(
      GITHUB_LATEST_RELEASE_FALLBACK_URL
    );
  });

  it('caches GitHub release checks for 6 hours, clears indicator on upgrade, and ignores drafts/prereleases', async () => {
    const storage = createMemoryStorage();
    const baseMs = Date.UTC(2026, 11, 30, 1, 0, 0);

    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          tag_name: 'v1.0.10',
          html_url: 'https://github.com/Victorious416/VaultPlay/releases/tag/v1.0.10',
          draft: false,
          prerelease: false,
        }),
        { status: 200 }
      )
    );

    const first = await checkForAppUpdate({
      currentVersion: '1.0.3',
      fetchFn: fetchMock,
      storage,
      nowMs: baseMs,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first).toEqual({
      updateAvailable: true,
      latestVersion: '1.0.10',
      currentVersion: '1.0.3',
      releaseUrl: 'https://github.com/Victorious416/VaultPlay/releases/tag/v1.0.10',
      cached: false,
    });
    expect(storage.map.has(UPDATE_CHECK_STORAGE_KEY)).toBe(true);

    // Within 6h window, uses cache with 0 extra fetch calls
    const cachedHit = await checkForAppUpdate({
      currentVersion: '1.0.3',
      fetchFn: fetchMock,
      storage,
      nowMs: baseMs + UPDATE_CHECK_TTL_MS - 1000,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cachedHit?.cached).toBe(true);
    expect(cachedHit?.updateAvailable).toBe(true);

    // Upgrading app immediately clears updateAvailable even before cache expires
    const afterUpgrade = await checkForAppUpdate({
      currentVersion: '1.0.10',
      fetchFn: fetchMock,
      storage,
      nowMs: baseMs + 10_000,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(afterUpgrade?.updateAvailable).toBe(false);

    // After 6h TTL expires, re-fetches and ignores prerelease/draft payloads
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          tag_name: 'v1.1.0',
          html_url: 'https://github.com/Victorious416/VaultPlay/releases/tag/v1.1.0',
          draft: false,
          prerelease: true,
        }),
        { status: 200 }
      )
    );
    const afterTtl = await checkForAppUpdate({
      currentVersion: '1.0.3',
      fetchFn: fetchMock,
      storage,
      nowMs: baseMs + UPDATE_CHECK_TTL_MS + 1000,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(afterTtl?.updateAvailable).toBe(false);
    expect(afterTtl?.latestVersion).toBeNull();

    // Draft release ignored as well
    const draftStorage = createMemoryStorage();
    const draftFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          tag_name: 'v2.0.0',
          html_url: 'https://github.com/Victorious416/VaultPlay/releases/tag/v2.0.0',
          draft: true,
          prerelease: false,
        }),
        { status: 200 }
      )
    );
    const draftResult = await checkForAppUpdate({
      currentVersion: '1.0.3',
      fetchFn: draftFetch,
      storage: draftStorage,
      nowMs: baseMs,
    });
    expect(draftResult?.updateAvailable).toBe(false);
    expect(draftResult?.latestVersion).toBeNull();
  });

  it('fails silently on offline errors, rate limits (403/429), and 404 without throwing', async () => {
    const baseMs = Date.UTC(2026, 11, 30, 2, 0, 0);

    // Offline / network error
    const offlineStorage = createMemoryStorage();
    const offlineRes = await checkForAppUpdate({
      currentVersion: '1.0.3',
      fetchFn: vi.fn(async () => {
        throw new Error('Network offline');
      }),
      storage: offlineStorage,
      nowMs: baseMs,
    });
    expect(offlineRes).toBeNull();
    expect(offlineStorage.map.size).toBe(0);

    // Rate limit (403) backs off for 6h and returns null
    const rateLimitStorage = createMemoryStorage();
    const rateLimitFetch = vi.fn(async () => new Response('Forbidden', { status: 403 }));
    expect(
      await checkForAppUpdate({
        currentVersion: '1.0.3',
        fetchFn: rateLimitFetch,
        storage: rateLimitStorage,
        nowMs: baseMs,
      })
    ).toBeNull();
    expect(rateLimitFetch).toHaveBeenCalledTimes(1);
    expect(
      await checkForAppUpdate({
        currentVersion: '1.0.3',
        fetchFn: rateLimitFetch,
        storage: rateLimitStorage,
        nowMs: baseMs + 60_000,
      })
    ).toMatchObject({ updateAvailable: false, cached: true });
    expect(rateLimitFetch).toHaveBeenCalledTimes(1);

    // 429 rate limit also returns null and backs off
    const rl429Storage = createMemoryStorage();
    expect(
      await checkForAppUpdate({
        currentVersion: '1.0.3',
        fetchFn: vi.fn(async () => new Response('Too Many Requests', { status: 429 })),
        storage: rl429Storage,
        nowMs: baseMs,
      })
    ).toBeNull();
    expect(rl429Storage.map.has(UPDATE_CHECK_STORAGE_KEY)).toBe(true);

    // 404 caches empty result silently
    const notFoundStorage = createMemoryStorage();
    expect(
      await checkForAppUpdate({
        currentVersion: '1.0.3',
        fetchFn: vi.fn(async () => new Response('Not Found', { status: 404 })),
        storage: notFoundStorage,
        nowMs: baseMs,
      })
    ).toMatchObject({ updateAvailable: false, latestVersion: null, cached: false });
  });
});
