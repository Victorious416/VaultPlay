import { Capacitor } from '@capacitor/core';
import { isWithinRecommendationReleaseWindow } from '../../shared/igdbMapping';
import type {
  CatalogSearchResponse,
  GameItem,
  IgdbStatusResponse,
  LibraryState,
  PreviewMediaResponse,
  RecommendationMode,
  RecommendationsResponse,
  RecommendedGame,
  SetupStatusResponse,
} from '../../shared/types';
import { auth, functions, isFirebaseConfigured } from '../lib/firebase';
import {
  cloudCheckIgdbStatus,
  cloudGetPersonalizedSignals,
  cloudGetPreviewMedia,
  cloudGetRecommendations,
  cloudSearchCatalog,
  cloudTestIgdbConnection,
  type PersonalizedSignalsResult,
} from './igdbCloudClient';

export const API_BASE_URL_STORAGE_KEY = 'vaultplay_api_base_url';
export const LOCAL_BACKEND_OVERRIDE_KEY = 'vaultplay_use_local_igdb_backend';
export const API_BASE_URL_CHANGED_EVENT = 'vaultplay:api-base-url-changed';

export type ApiBaseUrlValidationResult =
  | { ok: true; normalized: string }
  | { ok: false; error: string };

/**
 * Returns true only when running inside a native Capacitor shell (Android/iOS),
 * and false in regular web browsers, Electron, and Node/Vitest.
 */
export function isNativeCapacitorApp(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Validates and normalizes a user-supplied backend server base URL.
 * Empty input resets to the default relative `/api` backend.
 */
export function validateApiBaseUrl(raw: string): ApiBaseUrlValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, normalized: '' };
  }

  // Reject explicit non-http(s) schemes such as ftp:// or javascript:
  if (/^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    return {
      ok: false,
      error: 'URL must start with http:// or https:// (e.g., http://192.168.x.x:3001).',
    };
  }
  if (/^(javascript|data|file|ftp|mailto):/i.test(trimmed)) {
    return {
      ok: false,
      error: 'URL must start with http:// or https:// (e.g., http://192.168.x.x:3001).',
    };
  }

  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return {
      ok: false,
      error: 'Enter a valid server URL (e.g., http://192.168.x.x:3001).',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      error: 'URL must start with http:// or https:// (e.g., http://192.168.x.x:3001).',
    };
  }

  if (!parsed.hostname) {
    return {
      ok: false,
      error: 'Enter a valid hostname or IP address (e.g., http://192.168.x.x:3001).',
    };
  }

  // Preserve any optional base path while stripping trailing slashes and accidental `/api`
  let pathname = parsed.pathname.replace(/\/+$/, '');
  if (pathname.toLowerCase().endsWith('/api')) {
    pathname = pathname.slice(0, -4).replace(/\/+$/, '');
  }

  return {
    ok: true,
    normalized: `${parsed.origin}${pathname}`,
  };
}

/**
 * Reads and normalizes the saved backend base URL from localStorage.
 * Returns '' when unset, unavailable, or invalid.
 */
export function getStoredApiBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const raw = window.localStorage.getItem(API_BASE_URL_STORAGE_KEY);
    if (!raw) return '';
    const result = validateApiBaseUrl(raw);
    return result.ok ? result.normalized : '';
  } catch {
    return '';
  }
}

/**
 * Returns true when the user explicitly opted in to overriding the Firebase Cloud Function
 * with the local Express Backend Server URL for testing.
 */
export function getUseLocalBackendOverride(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(LOCAL_BACKEND_OVERRIDE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setUseLocalBackendOverride(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (enabled) {
      window.localStorage.setItem(LOCAL_BACKEND_OVERRIDE_KEY, '1');
    } else {
      window.localStorage.removeItem(LOCAL_BACKEND_OVERRIDE_KEY);
    }
  } catch {
    // ignore
  }
  try {
    window.dispatchEvent(
      new CustomEvent(API_BASE_URL_CHANGED_EVENT, {
        detail: { apiBaseUrl: getStoredApiBaseUrl(), useLocalOverride: enabled },
      })
    );
  } catch {
    // ignore
  }
}

export interface ShouldUseCloudProxyDeps {
  firebaseConfigured?: boolean;
  hasSignedInUser?: boolean;
  hasFunctions?: boolean;
  useLocalOverride?: boolean;
}

/**
 * Determines whether IGDB calls should route through Firebase Cloud Function `igdbProxy`.
 * Uses `igdbProxy` whenever a Firebase user is signed in, falling back to port 3001 only
 * when signed out or explicitly overridden for local testing.
 */
export function shouldUseCloudIgdbProxy(deps: ShouldUseCloudProxyDeps = {}): boolean {
  const configured = deps.firebaseConfigured ?? isFirebaseConfigured;
  const hasUser = deps.hasSignedInUser ?? Boolean(auth?.currentUser);
  const hasFn = deps.hasFunctions ?? Boolean(functions);
  const localOverride = deps.useLocalOverride ?? getUseLocalBackendOverride();
  return Boolean(configured && hasUser && hasFn && !localOverride);
}

/**
 * Validates, persists (or clears when empty), and broadcasts a new backend base URL.
 */
export function setStoredApiBaseUrl(raw: string): string {
  const result = validateApiBaseUrl(raw);
  if (!result.ok) {
    throw new Error(result.error);
  }

  const normalized = result.normalized;
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        window.localStorage.setItem(API_BASE_URL_STORAGE_KEY, normalized);
      } else {
        window.localStorage.removeItem(API_BASE_URL_STORAGE_KEY);
      }
    } catch {
      // ignore storage quota / privacy mode errors
    }

    try {
      window.dispatchEvent(
        new CustomEvent(API_BASE_URL_CHANGED_EVENT, {
          detail: { apiBaseUrl: normalized },
        })
      );
    } catch {
      // ignore if CustomEvent dispatch fails in non-DOM test environments
    }
  }

  return normalized;
}

/**
 * Resolves a relative API path (e.g., '/api/library') against the configured base URL
 * when present, or keeps it relative on web and Electron.
 */
export function resolveApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getStoredApiBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const isAbsolute = /^https?:\/\//i.test(url);
  if (!isAbsolute && isNativeCapacitorApp() && !getStoredApiBaseUrl()) {
    throw new Error(
      'No Backend Server URL configured — open Settings to enter your PC LAN URL (e.g., http://192.168.x.x:3001).'
    );
  }

  const fullUrl = isAbsolute ? url : resolveApiUrl(url);
  const response = await fetch(fullUrl, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const data = (await response.json()) as { error?: string; message?: string };
      if (data.error) message = data.error;
      else if (data.message) message = data.message;
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new Error(
      'Server returned non-JSON response — check your Backend Server URL in Settings.'
    );
  }
}

export const apiClient = {
  checkHealth(): Promise<{ ok: boolean }> {
    return requestJson<{ ok: boolean }>('/api/health');
  },

  getLibrary(): Promise<LibraryState> {
    return requestJson<LibraryState>('/api/library');
  },

  saveLibrary(state: unknown): Promise<LibraryState> {
    return requestJson<LibraryState>('/api/library', {
      method: 'POST',
      body: JSON.stringify(state),
    });
  },

  clearSampleData(): Promise<LibraryState> {
    return requestJson<LibraryState>('/api/library/clear-samples', {
      method: 'POST',
    });
  },

  restoreSampleData(): Promise<LibraryState> {
    return requestJson<LibraryState>('/api/library/restore-samples', {
      method: 'POST',
    });
  },

  importLibrary(payload: unknown): Promise<LibraryState> {
    return requestJson<LibraryState>('/api/library/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  searchCatalog(query: string, signal?: AbortSignal): Promise<CatalogSearchResponse> {
    if (shouldUseCloudIgdbProxy()) {
      return cloudSearchCatalog(query, signal);
    }
    return requestJson<CatalogSearchResponse>(
      `/api/igdb/search?q=${encodeURIComponent(query)}`,
      { signal }
    );
  },

  getRecommendations(
    mode: RecommendationMode,
    signal?: AbortSignal
  ): Promise<RecommendationsResponse> {
    if (shouldUseCloudIgdbProxy()) {
      return cloudGetRecommendations(mode, signal);
    }
    return requestJson<RecommendationsResponse>(
      `/api/recommendations?mode=${encodeURIComponent(mode)}`,
      { signal }
    ).then((res) => ({
      ...res,
      results: res.results.filter((g) =>
        isWithinRecommendationReleaseWindow(g, {
          requireReleaseDate: mode === 'acclaimed',
        })
      ),
    }));
  },

  getPersonalizedSignals(
    params: {
      libraryGames: readonly GameItem[];
      dismissedIds: readonly number[];
      knownPoolGames?: readonly RecommendedGame[];
    },
    signal?: AbortSignal
  ): Promise<PersonalizedSignalsResult> {
    if (shouldUseCloudIgdbProxy()) {
      return cloudGetPersonalizedSignals(params, signal);
    }
    return Promise.resolve({
      similarGames: [],
      anchorBySimilarId: {},
      libraryGenresByIgdbId: {},
      cached: false,
    });
  },

  getPreviewMedia(
    params: { title: string; igdbId?: number; externalId?: string },
    signal?: AbortSignal
  ): Promise<PreviewMediaResponse> {
    if (shouldUseCloudIgdbProxy()) {
      return cloudGetPreviewMedia(params, signal);
    }
    const qs = new URLSearchParams();
    qs.set('title', params.title);
    if (typeof params.igdbId === 'number') qs.set('igdbId', String(params.igdbId));
    if (params.externalId) qs.set('externalId', params.externalId);
    return requestJson<PreviewMediaResponse>(`/api/preview-media?${qs.toString()}`, { signal });
  },

  getSetupStatus(): Promise<SetupStatusResponse> {
    return requestJson<SetupStatusResponse>('/api/setup/status');
  },

  chooseStorageLocation(mode: 'portable' | 'appdata'): Promise<SetupStatusResponse> {
    return requestJson<SetupStatusResponse>('/api/setup/storage', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    });
  },

  getSettingsStatus(): Promise<IgdbStatusResponse> {
    if (shouldUseCloudIgdbProxy()) {
      return cloudCheckIgdbStatus();
    }
    return requestJson<IgdbStatusResponse>('/api/settings/status');
  },

  testIgdbConnection(): Promise<{ ok: boolean; message: string; status: IgdbStatusResponse }> {
    if (shouldUseCloudIgdbProxy()) {
      return cloudTestIgdbConnection();
    }
    return requestJson<{ ok: boolean; message: string; status: IgdbStatusResponse }>(
      '/api/settings/test-igdb',
      {
        method: 'POST',
      }
    );
  },
};
