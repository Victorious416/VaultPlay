import { useEffect, useState } from 'react';

export const GITHUB_LATEST_RELEASE_API_URL =
  'https://api.github.com/repos/Victorious416/VaultPlay/releases/latest';
export const GITHUB_LATEST_RELEASE_FALLBACK_URL =
  'https://github.com/Victorious416/VaultPlay/releases/latest';
export const UPDATE_CHECK_STORAGE_KEY = 'vaultplay:updateCheck:v1';
export const UPDATE_CHECK_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  normalized: string;
}

export interface UpdateCheckResult {
  updateAvailable: boolean;
  latestVersion: string | null;
  currentVersion: string;
  releaseUrl: string;
  cached: boolean;
}

interface StoredUpdateCheckCache {
  checkedAt: number;
  latestVersion: string | null;
  releaseUrl: string;
}

interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface CheckForAppUpdateOptions {
  currentVersion?: string;
  fetchFn?: typeof fetch;
  storage?: StorageLike | null;
  nowMs?: number;
  signal?: AbortSignal;
}

export function getCurrentAppVersion(): string {
  return typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()
    ? __APP_VERSION__.trim()
    : '0.0.0';
}

/**
 * Parses a strict major.minor.patch semantic version string (with optional single
 * leading `v`/`V` and optional `+build` metadata). Rejects prerelease suffixes,
 * multiple leading `v`s, and malformed tags.
 */
export function parseSemver(raw: string | null | undefined): ParsedSemver | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Reject prerelease suffixes such as -alpha, -beta.1, -rc1
  if (trimmed.includes('-')) return null;

  // Strip optional single leading v/V and optional +build metadata
  const withoutPrefix = trimmed.replace(/^[vV](?=\d)/, '');
  const core = withoutPrefix.split('+')[0];
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(core);
  if (!match) return null;

  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch)
  ) {
    return null;
  }

  return {
    major,
    minor,
    patch,
    normalized: `${major}.${minor}.${patch}`,
  };
}

/**
 * Compares two semantic version strings numerically.
 * Returns `1` if `a > b`, `-1` if `a < b`, `0` if equal, or `null` if either is invalid.
 */
export function compareSemver(a: string, b: string): -1 | 0 | 1 | null {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;

  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  return 0;
}

export function isNewerSemver(
  candidateTag: string | null | undefined,
  currentVersion: string
): boolean {
  if (!candidateTag) return false;
  return compareSemver(candidateTag, currentVersion) === 1;
}

export function sanitizeGitHubReleaseUrl(rawUrl: unknown): string {
  if (typeof rawUrl === 'string' && rawUrl.trim()) {
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol === 'https:' && parsed.hostname.toLowerCase() === 'github.com') {
        return parsed.toString();
      }
    } catch {
      // fall through to default URL
    }
  }
  return GITHUB_LATEST_RELEASE_FALLBACK_URL;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function readUpdateCache(storage: StorageLike | null): StoredUpdateCheckCache | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(UPDATE_CHECK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredUpdateCheckCache> | null;
    if (
      !parsed ||
      typeof parsed.checkedAt !== 'number' ||
      !Number.isFinite(parsed.checkedAt) ||
      (parsed.latestVersion !== null && typeof parsed.latestVersion !== 'string')
    ) {
      return null;
    }
    return {
      checkedAt: parsed.checkedAt,
      latestVersion: parsed.latestVersion,
      releaseUrl: sanitizeGitHubReleaseUrl(parsed.releaseUrl),
    };
  } catch {
    return null;
  }
}

function writeUpdateCache(storage: StorageLike | null, entry: StoredUpdateCheckCache): void {
  if (!storage) return;
  try {
    storage.setItem(UPDATE_CHECK_STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Checks GitHub's latest non-draft, non-prerelease release for VaultPlay with a 6-hour
 * localStorage cache. Fails completely silently if offline, rate-limited, or up to date.
 */
export async function checkForAppUpdate(
  options: CheckForAppUpdateOptions = {}
): Promise<UpdateCheckResult | null> {
  const currentVersion = options.currentVersion ?? getCurrentAppVersion();
  const storage = options.storage === undefined ? getDefaultStorage() : options.storage;
  const nowMs = options.nowMs ?? Date.now();
  const fetchFn = options.fetchFn ?? (typeof fetch === 'function' ? fetch : null);

  const cached = readUpdateCache(storage);
  if (cached && nowMs >= cached.checkedAt && nowMs - cached.checkedAt < UPDATE_CHECK_TTL_MS) {
    const parsedLatest = cached.latestVersion ? parseSemver(cached.latestVersion) : null;
    const latestVersion = parsedLatest ? parsedLatest.normalized : null;
    return {
      updateAvailable: isNewerSemver(latestVersion, currentVersion),
      latestVersion,
      currentVersion,
      releaseUrl: sanitizeGitHubReleaseUrl(cached.releaseUrl),
      cached: true,
    };
  }

  if (!fetchFn) {
    return null;
  }

  try {
    const res = await fetchFn(GITHUB_LATEST_RELEASE_API_URL, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
      },
      signal: options.signal,
    });

    if (res.status === 404) {
      writeUpdateCache(storage, {
        checkedAt: nowMs,
        latestVersion: null,
        releaseUrl: GITHUB_LATEST_RELEASE_FALLBACK_URL,
      });
      return {
        updateAvailable: false,
        latestVersion: null,
        currentVersion,
        releaseUrl: GITHUB_LATEST_RELEASE_FALLBACK_URL,
        cached: false,
      };
    }

    // On GitHub rate limit (403/429), back off for 6 hours while preserving any prior release info
    if (res.status === 403 || res.status === 429) {
      writeUpdateCache(storage, {
        checkedAt: nowMs,
        latestVersion: cached?.latestVersion ?? null,
        releaseUrl: cached?.releaseUrl ?? GITHUB_LATEST_RELEASE_FALLBACK_URL,
      });
      return null;
    }

    if (!res.ok) {
      return null;
    }

    const data = (await res.json()) as {
      tag_name?: unknown;
      html_url?: unknown;
      draft?: unknown;
      prerelease?: unknown;
    } | null;

    if (!data || data.draft === true || data.prerelease === true) {
      writeUpdateCache(storage, {
        checkedAt: nowMs,
        latestVersion: null,
        releaseUrl: GITHUB_LATEST_RELEASE_FALLBACK_URL,
      });
      return {
        updateAvailable: false,
        latestVersion: null,
        currentVersion,
        releaseUrl: GITHUB_LATEST_RELEASE_FALLBACK_URL,
        cached: false,
      };
    }

    const parsedTag =
      typeof data.tag_name === 'string' ? parseSemver(data.tag_name) : null;
    const latestVersion = parsedTag ? parsedTag.normalized : null;
    const releaseUrl = sanitizeGitHubReleaseUrl(data.html_url);

    writeUpdateCache(storage, {
      checkedAt: nowMs,
      latestVersion,
      releaseUrl,
    });

    return {
      updateAvailable: isNewerSemver(latestVersion, currentVersion),
      latestVersion,
      currentVersion,
      releaseUrl,
      cached: false,
    };
  } catch {
    return null;
  }
}

/**
 * Opens the GitHub release URL in the user's native system browser.
 * In Electron, delegates through IPC `vaultplay:open-external` (`shell.openExternal`).
 * On web / Capacitor Android, relies on the anchor's external target (or `window.open`).
 */
export function openExternalReleaseUrl(
  rawUrl: string,
  clickEvent?: { preventDefault: () => void }
): void {
  const safeUrl = sanitizeGitHubReleaseUrl(rawUrl);
  if (typeof window === 'undefined') return;

  if (window.vaultplayDesktop?.openExternal) {
    clickEvent?.preventDefault();
    void window.vaultplayDesktop.openExternal(safeUrl);
    return;
  }

  if (!clickEvent) {
    window.open(safeUrl, '_blank', 'noopener,noreferrer');
  }
}

export function useReleaseUpdateCheck(): UpdateCheckResult | null {
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    void checkForAppUpdate({ signal: controller.signal }).then((result) => {
      if (cancelled || !result || !result.updateAvailable || !result.latestVersion) {
        return;
      }
      setUpdateInfo(result);
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  return updateInfo;
}
