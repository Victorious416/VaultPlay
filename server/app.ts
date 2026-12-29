import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type Express } from 'express';
import type {
  IgdbStatusResponse,
  PreviewMediaResponse,
  RecommendationMode,
  SetupStatusResponse,
  StorageLocationMode,
} from '../shared/types.js';
import { TtlCache } from './cache.js';
import { ConfigStore, maskClientId } from './configStore.js';
import { CheapSharkProvider } from './providers/cheapSharkProvider.js';
import { IgdbProvider } from './providers/igdbProvider.js';
import { RecommendationsService } from './providers/recommendationsService.js';
import { CatalogSearchService } from './providers/searchService.js';
import { resolveDataDir, resolveRuntimeBaseDir } from './runtimePaths.js';
import { LIBRARY_FILENAME, LibraryStorage } from './storage.js';
import { TwitchTokenManager, type FetchLike } from './twitchAuth.js';

function resolveFallbackDataDir(): string {
  const moduleDir =
    typeof __dirname !== 'undefined'
      ? __dirname
      : path.dirname(fileURLToPath(import.meta.url));
  const isPackaged = Boolean(
    process.env.PORTABLE_EXECUTABLE_DIR?.trim() ||
      process.env.PORTABLE_EXECUTABLE_FILE?.trim() ||
      moduleDir.includes('app.asar')
  );
  const baseDir = resolveRuntimeBaseDir({
    isPackaged,
    execPath: process.execPath,
    moduleDir,
    env: process.env,
  });
  return resolveDataDir(baseDir, process.env);
}

const ALLOWED_ORIGIN_PATTERNS = [
  /^https?:\/\/localhost(?::\d+)?$/i,
  /^http:\/\/127\.0\.0\.1(?::\d+)?$/i,
  /^http:\/\/\[::1\](?::\d+)?$/i,
  /^http:\/\/10\.\d{1,3}\.\d{1,3}\.\d{1,3}(?::\d+)?$/,
  /^http:\/\/192\.168\.\d{1,3}\.\d{1,3}(?::\d+)?$/,
  /^http:\/\/172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}(?::\d+)?$/,
  /^capacitor:\/\/localhost$/i,
  /^ionic:\/\/localhost$/i,
  /^app:\/\/.+$/i,
];

function isAllowedCorsOrigin(origin: string): boolean {
  return ALLOWED_ORIGIN_PATTERNS.some((pattern) => pattern.test(origin));
}

export interface StorageChoicesOption {
  portableDataDir: string;
  appDataDir: string;
}

export interface ApiAppOptions {
  dataDir?: string;
  envPath?: string;
  storageChoices?: StorageChoicesOption;
  fetchFn?: FetchLike;
}

export function hasStoredDataInDir(dir: string): boolean {
  return (
    fsSync.existsSync(path.join(dir, LIBRARY_FILENAME)) ||
    fsSync.existsSync(path.join(dir, 'library.json')) ||
    fsSync.existsSync(path.join(dir, 'igdb-config.json'))
  );
}

export function createApiApp(options: ApiAppOptions = {}): Express {
  if (options.envPath) {
    dotenv.config({ path: options.envPath });
  }

  const storageChoices = options.storageChoices;
  let needsStorageChoice = false;
  let activeStorageMode: StorageLocationMode = 'custom';
  let activeDataDir = options.dataDir ?? resolveFallbackDataDir();

  if (storageChoices) {
    if (hasStoredDataInDir(storageChoices.portableDataDir)) {
      activeStorageMode = 'portable';
      activeDataDir = storageChoices.portableDataDir;
      needsStorageChoice = false;
    } else if (hasStoredDataInDir(storageChoices.appDataDir)) {
      activeStorageMode = 'appdata';
      activeDataDir = storageChoices.appDataDir;
      needsStorageChoice = false;
    } else {
      needsStorageChoice = true;
      activeStorageMode = 'portable';
      activeDataDir = storageChoices.portableDataDir;
    }
  }

  const fetchFn = options.fetchFn ?? fetch;

  const storage = new LibraryStorage(activeDataDir);
  const configStore = new ConfigStore(activeDataDir);
  const tokenManager = new TwitchTokenManager(fetchFn);
  const igdbProvider = new IgdbProvider(tokenManager, fetchFn);
  const cheapSharkProvider = new CheapSharkProvider(fetchFn);
  const searchService = new CatalogSearchService(configStore, igdbProvider, cheapSharkProvider);
  const recommendationsService = new RecommendationsService(
    configStore,
    igdbProvider,
    activeDataDir,
    {
      canPersistToDisk: () => !needsStorageChoice,
    }
  );
  const previewCache = new TtlCache<PreviewMediaResponse>(30 * 60 * 1000, 200);

  const app = express();
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (typeof origin === 'string' && origin.length > 0) {
      if (isAllowedCorsOrigin(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        if (req.method === 'OPTIONS') {
          res.sendStatus(204);
          return;
        }
      } else if (req.method === 'OPTIONS') {
        res.sendStatus(403);
        return;
      }
    }
    next();
  });
  app.use(express.json({ limit: '4mb' }));

  async function buildStatusResponse(): Promise<IgdbStatusResponse> {
    const creds = await configStore.getEffectiveCredentials();
    const configured = Boolean(creds.clientId && creds.clientSecret);
    const conn = tokenManager.getConnectionStatus();

    return {
      igdbConfigured: configured,
      credentialSource: creds.source,
      maskedClientId: maskClientId(creds.clientId),
      connectionState: configured ? conn.state : 'fallback',
      activeProvider: configured ? 'igdb' : 'cheapshark',
      lastError: configured ? conn.lastError : null,
    };
  }

  async function buildSetupStatusResponse(): Promise<SetupStatusResponse> {
    const igdb = await buildStatusResponse();
    return {
      needsStorageChoice,
      activeStorageMode,
      activeDataDir,
      portableDataDir: storageChoices?.portableDataDir ?? null,
      appDataDir: storageChoices?.appDataDir ?? null,
      igdb,
    };
  }

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/setup/status', async (_req, res) => {
    try {
      const setupStatus = await buildSetupStatusResponse();
      res.json(setupStatus);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to inspect setup status' });
    }
  });

  app.post('/setup/storage', async (req, res) => {
    try {
      if (!storageChoices) {
        res.status(400).json({ error: 'Storage location selection is not enabled in this mode.' });
        return;
      }

      const body = (req.body ?? {}) as { mode?: unknown };
      if (body.mode !== 'portable' && body.mode !== 'appdata') {
        res.status(400).json({ error: 'Invalid storage mode. Expected "portable" or "appdata".' });
        return;
      }

      const mode = body.mode;
      const chosenDir =
        mode === 'portable' ? storageChoices.portableDataDir : storageChoices.appDataDir;

      activeDataDir = chosenDir;
      activeStorageMode = mode;
      needsStorageChoice = false;
      storage.setDataDir(chosenDir);
      configStore.setDataDir(chosenDir);
      recommendationsService.setDataDir(chosenDir);
      tokenManager.resetStatus();
      searchService.clearCache();

      // Create the chosen folder and initialize vaultplay-library.json so future launches detect it
      await storage.ensureInitialized();

      const setupStatus = await buildSetupStatusResponse();
      res.json(setupStatus);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to initialize storage location' });
    }
  });

  app.get('/library', async (_req, res) => {
    if (needsStorageChoice) {
      res.status(409).json({ error: 'Storage location not selected yet.' });
      return;
    }
    try {
      const state = await storage.getLibrary();
      res.json(state);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load library' });
    }
  });

  const handleSaveLibrary: express.RequestHandler = async (req, res) => {
    if (needsStorageChoice) {
      res.status(409).json({ error: 'Storage location not selected yet.' });
      return;
    }
    try {
      const saved = await storage.saveLibrary(req.body);
      res.json(saved);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save library';
      const statusCode = message.startsWith('Invalid library JSON payload') ? 400 : 500;
      res.status(statusCode).json({ error: message });
    }
  };

  app.post('/library', handleSaveLibrary);
  app.put('/library', handleSaveLibrary);

  app.post('/library/clear-samples', async (_req, res) => {
    if (needsStorageChoice) {
      res.status(409).json({ error: 'Storage location not selected yet.' });
      return;
    }
    try {
      const updated = await storage.clearSampleData();
      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to clear samples' });
    }
  });

  app.post('/library/restore-samples', async (_req, res) => {
    if (needsStorageChoice) {
      res.status(409).json({ error: 'Storage location not selected yet.' });
      return;
    }
    try {
      const updated = await storage.restoreSampleData();
      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to restore samples' });
    }
  });

  app.post('/library/import', async (req, res) => {
    if (needsStorageChoice) {
      res.status(409).json({ error: 'Storage location not selected yet.' });
      return;
    }
    try {
      const imported = await storage.importLibrary(req.body);
      res.json(imported);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid import file' });
    }
  });

  const handleCatalogSearch: express.RequestHandler = async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    try {
      const result = await searchService.search(q);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Catalog search failed' });
    }
  };

  app.get('/igdb/search', handleCatalogSearch);
  app.get('/search', handleCatalogSearch);

  app.get('/recommendations', async (req, res) => {
    const rawMode = typeof req.query.mode === 'string' ? req.query.mode.trim().toLowerCase() : '';
    const mode: RecommendationMode | null =
      rawMode === '' || rawMode === 'upcoming'
        ? 'upcoming'
        : rawMode === 'trending'
          ? 'trending'
          : rawMode === 'acclaimed'
            ? 'acclaimed'
            : rawMode === 'combined'
              ? 'combined'
              : null;

    if (!mode) {
      res.status(400).json({ error: 'Invalid mode. Expected "upcoming", "trending", "acclaimed", or "combined".' });
      return;
    }

    try {
      const result = await recommendationsService.getRecommendations(mode);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to fetch recommendations',
      });
    }
  });

  app.get('/preview-media', async (req, res) => {
    const title = typeof req.query.title === 'string' ? req.query.title.trim() : '';
    const igdbIdRaw = typeof req.query.igdbId === 'string' ? Number(req.query.igdbId) : undefined;
    const igdbId = igdbIdRaw !== undefined && Number.isFinite(igdbIdRaw) ? igdbIdRaw : undefined;
    const externalId = typeof req.query.externalId === 'string' ? req.query.externalId.trim() : undefined;

    if (!title && igdbId === undefined) {
      res.json({ summary: null, videoUrl: null } satisfies PreviewMediaResponse);
      return;
    }

    const cacheKey = `${igdbId ?? ''}:${title.toLowerCase()}:${externalId ?? ''}`;
    const cached = previewCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    let result: PreviewMediaResponse = { summary: null, videoUrl: null };
    const creds = await configStore.getEffectiveCredentials();
    if (creds.clientId && creds.clientSecret) {
      result = await igdbProvider.fetchPreviewMedia({ title, igdbId }, creds.clientId, creds.clientSecret);
    }

    if (!result.summary || !result.videoUrl) {
      const fallback = await cheapSharkProvider.fetchPreviewMedia(title, externalId);
      result = {
        summary: result.summary ?? fallback.summary,
        videoUrl: result.videoUrl ?? fallback.videoUrl,
      };
    }

    if (result.summary || result.videoUrl) {
      previewCache.set(cacheKey, result);
    }

    res.json(result);
  });

  app.get('/settings/status', async (_req, res) => {
    try {
      const status = await buildStatusResponse();
      res.json(status);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to inspect settings' });
    }
  });

  app.post('/settings/test-igdb', async (_req, res) => {
    try {
      const creds = await configStore.getEffectiveCredentials();

      if (!creds.clientId || !creds.clientSecret) {
        const status = await buildStatusResponse();
        res.json({
          ok: false,
          message:
            'No IGDB credentials configured. Set IGDB_CLIENT_ID and IGDB_CLIENT_SECRET in your server-side .env file and restart.',
          status,
        });
        return;
      }

      const result = await igdbProvider.testConnection(creds.clientId, creds.clientSecret);
      const status = await buildStatusResponse();
      res.json({
        ok: result.ok,
        message: result.message,
        status,
      });
    } catch (err) {
      const status = await buildStatusResponse();
      res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Connection test failed',
        status,
      });
    }
  });

  return app;
}
