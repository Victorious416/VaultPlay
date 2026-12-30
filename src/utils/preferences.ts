import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_UI_ZOOM,
  MAX_UI_ZOOM,
  MIN_UI_ZOOM,
  UI_ZOOM_STEP,
  normalizeLayoutMode,
  sanitizeUiZoomPercent,
} from '../../shared/librarySanitizer';
import {
  GAME_STATUSES,
  type GameItem,
  type GameStatus,
  type LayoutMode,
  type RatingSystem,
  type UserPreferences,
} from '../../shared/types';
import { isNativeCapacitorApp } from '../api/client';

export {
  DEFAULT_UI_ZOOM,
  MAX_UI_ZOOM,
  MIN_UI_ZOOM,
  UI_ZOOM_STEP,
  normalizeLayoutMode,
  sanitizeUiZoomPercent,
};

export type DeviceProfile = 'mobile' | 'desktop';

export const DEVICE_PREFS_STORAGE_KEY_PREFIX = 'vaultplay_device_prefs_v1_';

export interface DeviceScopedPreferences {
  layoutMode: LayoutMode;
  showRecommendations: boolean;
  uiZoomPercent: number;
}

export const DEFAULT_DEVICE_PREFERENCES: Readonly<DeviceScopedPreferences> = {
  layoutMode: 'hybrid',
  showRecommendations: true,
  uiZoomPercent: DEFAULT_UI_ZOOM,
};

export type NumericRatingFilter =
  | 'all'
  | 'rated'
  | 'unrated'
  | '5'
  | '4plus'
  | '3plus'
  | '9plus'
  | '8plus'
  | '7plus';

export interface VaultPlayDesktopBridge {
  isElectron: boolean;
  setZoomFactor: (factor: number) => void;
  getZoomFactor: () => number;
  openExternal?: (url: string) => Promise<boolean>;
}

declare global {
  interface Window {
    vaultplayDesktop?: VaultPlayDesktopBridge;
  }
}

export const clampUiZoomPercent = sanitizeUiZoomPercent;

export function stepUiZoomPercent(current: number, deltaSteps: -1 | 1): number {
  return clampUiZoomPercent(current + deltaSteps * UI_ZOOM_STEP);
}

/**
 * Classifies the current runtime as `'mobile'` (native Capacitor or narrow viewport)
 * or `'desktop'` so per-device UI preferences stay isolated.
 */
export function resolveDeviceProfile(opts: {
  isNative?: boolean;
  viewportWidth?: number;
} = {}): DeviceProfile {
  const isNative = opts.isNative ?? isNativeCapacitorApp();
  if (isNative) return 'mobile';
  const width =
    opts.viewportWidth ??
    (typeof window !== 'undefined' ? window.innerWidth : 1280);
  return width < 768 ? 'mobile' : 'desktop';
}

export function getDevicePrefsStorageKey(profile: DeviceProfile): string {
  return `${DEVICE_PREFS_STORAGE_KEY_PREFIX}${profile}`;
}

export function hasStoredDevicePreferences(profile: DeviceProfile): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(getDevicePrefsStorageKey(profile)) !== null;
  } catch {
    return false;
  }
}

export function getDefaultDevicePreferences(
  profile: DeviceProfile,
  legacyFallback?: Partial<UserPreferences>
): DeviceScopedPreferences {
  return {
    layoutMode: normalizeLayoutMode(
      legacyFallback?.layoutMode ?? DEFAULT_DEVICE_PREFERENCES.layoutMode
    ),
    showRecommendations:
      typeof legacyFallback?.showRecommendations === 'boolean'
        ? legacyFallback.showRecommendations
        : DEFAULT_DEVICE_PREFERENCES.showRecommendations,
    uiZoomPercent:
      profile === 'desktop'
        ? clampUiZoomPercent(legacyFallback?.uiZoomPercent ?? DEFAULT_UI_ZOOM)
        : DEFAULT_UI_ZOOM,
  };
}

/**
 * Normalizes raw device preference data against per-device defaults and migrates
 * any legacy/removed layout modes cleanly to `'hybrid'`.
 */
export function normalizeDevicePreferences(
  raw: unknown,
  profile: DeviceProfile,
  legacyFallback?: Partial<UserPreferences>
): DeviceScopedPreferences {
  const defaults = getDefaultDevicePreferences(profile, legacyFallback);
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }

  const obj = raw as Record<string, unknown>;
  const showRecommendations =
    typeof obj.showRecommendations === 'boolean'
      ? obj.showRecommendations
      : typeof obj.showRecommendedSpotlight === 'boolean'
        ? obj.showRecommendedSpotlight
        : defaults.showRecommendations;

  return {
    layoutMode: normalizeLayoutMode(obj.layoutMode ?? defaults.layoutMode),
    showRecommendations,
    uiZoomPercent: clampUiZoomPercent(obj.uiZoomPercent ?? defaults.uiZoomPercent),
  };
}

/**
 * Reads per-device UI preferences (`layoutMode`, `showRecommendations`, `uiZoomPercent`)
 * from localStorage, migrating any legacy/removed layout values cleanly to `'hybrid'`.
 */
export function readDevicePreferences(
  profile: DeviceProfile,
  legacyFallback?: Partial<UserPreferences>
): DeviceScopedPreferences {
  const defaultPrefs = getDefaultDevicePreferences(profile, legacyFallback);

  if (typeof window === 'undefined') {
    return defaultPrefs;
  }

  try {
    const raw = window.localStorage.getItem(getDevicePrefsStorageKey(profile));
    if (!raw) return defaultPrefs;

    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object') {
      return defaultPrefs;
    }

    const normalized = normalizeDevicePreferences(parsed, profile, legacyFallback);

    // Persist migrated layoutMode automatically if a legacy value was stored
    if (
      typeof parsed.layoutMode === 'string' &&
      parsed.layoutMode !== normalized.layoutMode
    ) {
      window.localStorage.setItem(
        getDevicePrefsStorageKey(profile),
        JSON.stringify(normalized)
      );
    }

    return normalized;
  } catch {
    return defaultPrefs;
  }
}

export function writeDevicePreferences(
  profile: DeviceProfile,
  next: DeviceScopedPreferences
): DeviceScopedPreferences {
  const normalized = normalizeDevicePreferences(next, profile);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        getDevicePrefsStorageKey(profile),
        JSON.stringify(normalized)
      );
    } catch {
      // ignore storage quota errors
    }
  }

  return normalized;
}

export function patchDevicePreferences(
  profile: DeviceProfile,
  patch: Partial<DeviceScopedPreferences>,
  legacyFallback?: Partial<UserPreferences>
): DeviceScopedPreferences {
  const current = readDevicePreferences(profile, legacyFallback);
  return writeDevicePreferences(profile, {
    ...current,
    ...patch,
  });
}

export function seedDevicePreferencesIfUnset(
  profile: DeviceProfile,
  legacyFallback?: Partial<UserPreferences>
): DeviceScopedPreferences | null {
  if (hasStoredDevicePreferences(profile)) return null;
  const defaults = getDefaultDevicePreferences(profile, legacyFallback);
  return writeDevicePreferences(profile, defaults);
}

/**
 * Manages device-scoped UI preferences (`layoutMode`, `showRecommendations`, `uiZoomPercent`)
 * independently for desktop and mobile/Capacitor profiles, including one-time legacy seeding.
 */
export function useDevicePreferences(opts: {
  ready: boolean;
  legacyFallback?: Partial<UserPreferences>;
}): {
  deviceProfile: DeviceProfile;
  devicePrefs: DeviceScopedPreferences;
  setLayoutMode: (nextMode: LayoutMode) => void;
  setShowRecommendations: (nextShow: boolean) => void;
  setUiZoomPercent: (nextPercent: number) => void;
} {
  const { ready, legacyFallback } = opts;

  const [deviceProfile, setDeviceProfile] = useState<DeviceProfile>(() =>
    resolveDeviceProfile()
  );
  const [devicePrefs, setDevicePrefs] = useState<DeviceScopedPreferences>(() =>
    readDevicePreferences(resolveDeviceProfile())
  );
  const seededRef = useRef(false);

  const updateDevicePrefs = useCallback(
    (updater: (prev: DeviceScopedPreferences) => DeviceScopedPreferences) => {
      setDevicePrefs((prev) => writeDevicePreferences(deviceProfile, updater(prev)));
    },
    [deviceProfile]
  );

  const setLayoutMode = useCallback(
    (nextMode: LayoutMode) => {
      updateDevicePrefs((prev) => ({ ...prev, layoutMode: nextMode }));
    },
    [updateDevicePrefs]
  );

  const setShowRecommendations = useCallback(
    (nextShow: boolean) => {
      updateDevicePrefs((prev) => ({ ...prev, showRecommendations: nextShow }));
    },
    [updateDevicePrefs]
  );

  const setUiZoomPercent = useCallback(
    (nextPercent: number) => {
      updateDevicePrefs((prev) => ({ ...prev, uiZoomPercent: nextPercent }));
    },
    [updateDevicePrefs]
  );

  useEffect(() => {
    if (!ready || seededRef.current) return;
    seededRef.current = true;
    const seeded = seedDevicePreferencesIfUnset(deviceProfile, legacyFallback);
    if (seeded) {
      setDevicePrefs(seeded);
    }
  }, [ready, deviceProfile, legacyFallback]);

  useEffect(() => {
    if (isNativeCapacitorApp()) return;
    const handleResize = () => {
      const nextProfile = resolveDeviceProfile();
      setDeviceProfile((prev) => {
        if (prev === nextProfile) return prev;
        setDevicePrefs(readDevicePreferences(nextProfile, legacyFallback));
        return nextProfile;
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [legacyFallback]);

  return {
    deviceProfile,
    devicePrefs,
    setLayoutMode,
    setShowRecommendations,
    setUiZoomPercent,
  };
}

/**
 * Applies UI scale via Electron's `webFrame.setZoomFactor` when running in Electron,
 * or CSS `zoom` on both web browsers and mobile/Capacitor WebViews.
 */
export function applyUiScale(percent: number): { cssZoomFactor: number } {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { cssZoomFactor: 1 };
  }

  const clamped = clampUiZoomPercent(percent);
  const factor = clamped / 100;

  if (window.vaultplayDesktop?.setZoomFactor) {
    window.vaultplayDesktop.setZoomFactor(factor);
    document.documentElement.style.zoom = '';
    return { cssZoomFactor: 1 };
  }

  if (clamped !== DEFAULT_UI_ZOOM) {
    document.documentElement.style.zoom = String(factor);
    return { cssZoomFactor: factor };
  }

  document.documentElement.style.zoom = '';
  return { cssZoomFactor: 1 };
}

/**
 * Returns the ordered list of category statuses to display after applying
 * explicit Show/Hide toggles and optional auto-hiding of empty categories.
 * Keeps all non-hidden categories visible while dragging so drops remain possible.
 */
export function getVisibleCategoryStatuses(params: {
  hiddenCategories?: GameStatus[];
  autoHideEmptyCategories?: boolean;
  countsByStatus: Record<GameStatus, number>;
  isDragging?: boolean;
}): GameStatus[] {
  const hiddenSet = new Set<GameStatus>(params.hiddenCategories ?? []);
  return GAME_STATUSES.map((s) => s.key).filter((status) => {
    if (hiddenSet.has(status)) return false;
    if (params.autoHideEmptyCategories && !params.isDragging) {
      return (params.countsByStatus[status] ?? 0) > 0;
    }
    return true;
  });
}

/**
 * Checks whether a game passes the active numeric rating filter for `stars` or `ten_point` mode.
 */
export function matchesNumericRatingFilter(
  game: GameItem,
  ratingSystem: RatingSystem,
  filter: NumericRatingFilter
): boolean {
  if (filter === 'all' || ratingSystem === 'reactions') return true;

  const value = ratingSystem === 'stars' ? game.starRating : game.scoreRating;
  const hasValue = typeof value === 'number' && Number.isFinite(value);

  if (filter === 'rated') return hasValue;
  if (filter === 'unrated') return !hasValue;
  if (!hasValue) return false;

  switch (filter) {
    case '5':
      return value === 5;
    case '4plus':
      return value >= 4;
    case '3plus':
      return value >= 3;
    case '9plus':
      return value >= 9;
    case '8plus':
      return value >= 8;
    case '7plus':
      return value >= 7;
    default:
      return true;
  }
}

export function getScoreRatingBadgeClass(score: number): string {
  if (score >= 9) {
    return 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200';
  }
  if (score >= 7) {
    return 'border-[#00F0FF]/50 bg-[#00F0FF]/15 text-[#9CF7FF]';
  }
  if (score >= 5) {
    return 'border-[#FF9F43]/50 bg-[#FF9F43]/15 text-[#FFD8A8]';
  }
  return 'border-rose-400/50 bg-rose-500/20 text-rose-200';
}

export const UNRATED_SCORE_PILL_CLASS =
  'border-slate-500/35 bg-[#0B0716]/75 text-slate-400 hover:border-slate-400/55 hover:bg-white/[0.06] hover:text-slate-200';

/**
 * Returns the color-coded rounded pill classes for a 10-point score trigger,
 * matching mobile score badge tiers when rated and using a muted neutral slate pill when unrated.
 */
export function getTenPointPillClass(score: number | null | undefined): string {
  if (typeof score === 'number' && Number.isFinite(score) && score >= 1) {
    return `${getScoreRatingBadgeClass(score)} hover:brightness-110`;
  }
  return UNRATED_SCORE_PILL_CLASS;
}
