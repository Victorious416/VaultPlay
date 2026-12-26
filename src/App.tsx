import { App as CapacitorApp } from '@capacitor/app';
import { Cloud, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GAME_STATUSES,
  type IgdbStatusResponse,
  type PlatformKey,
  type RecommendedGame,
  type Sentiment,
  type SetupStatusResponse,
} from '../shared/types';
import {
  API_BASE_URL_CHANGED_EVENT,
  apiClient,
  getUseLocalBackendOverride,
  isNativeCapacitorApp,
} from './api/client';
import { IGDB_CLOUD_STATUS_EVENT } from './api/igdbCloudClient';
import { AddGameModal } from './components/AddGameModal';
import { AuthGate } from './components/AuthGate';
import { GameDetailDrawer } from './components/GameDetailDrawer';
import { HeaderBar } from './components/HeaderBar';
import { KanbanBoard } from './components/KanbanBoard';
import { OnboardingModal } from './components/OnboardingModal';
import { RecommendedShelf } from './components/RecommendedShelf';
import { SettingsModal } from './components/SettingsModal';
import { useAuth } from './hooks/useAuth';
import { sortGamesForCategory, useLibrary } from './hooks/useLibrary';
import { resolveBackNavigationAction, type BackNavigationAction } from './utils/backNavigation';
import {
  DEFAULT_UI_ZOOM,
  applyUiScale,
  hasStoredDevicePreferences,
  matchesNumericRatingFilter,
  readDevicePreferences,
  resolveDeviceProfile,
  stepUiZoomPercent,
  writeDevicePreferences,
  type DeviceProfile,
  type DeviceScopedPreferences,
  type NumericRatingFilter,
} from './utils/preferences';

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
}

export function App() {
  const {
    user,
    authLoading,
    authBusy,
    authError,
    isFirebaseConfigured,
    clearAuthError,
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
    signOutUser,
  } = useAuth();
  const isAuthenticated = !isFirebaseConfigured || Boolean(user);

  const [setupStatus, setSetupStatus] = useState<SetupStatusResponse | null>(null);
  const [setupReady, setSetupReady] = useState(false);
  const [onboardingStep, setOnboardingStep] = useState<'storage' | 'igdb' | null>(null);
  const [importingBanner, setImportingBanner] = useState(false);
  const [bannerFeedback, setBannerFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const {
    library,
    loading,
    syncError,
    cloudSyncEnabled,
    localMigrationCandidate,
    importLocalLibraryToCloud,
    dismissLocalMigrationPrompt,
    addGame,
    updateGame,
    deleteGame,
    toggleSentiment,
    togglePlatinum,
    setStarRating,
    setScoreRating,
    moveGameToStatus,
    commitReorderedGames,
    togglePausedCollapsed,
    dismissRecommendation,
    resetDismissedRecommendations,
    setCategorySort,
    setRatingSystem,
    toggleCategoryVisibility,
    setAutoHideEmptyCategories,
    setRightPanelOpen,
    toggleRightPanelOpen,
    clearSampleData,
    restoreSampleData,
    importLibraryJson,
    exportLibraryJson,
  } = useLibrary(
    isAuthenticated && (isFirebaseConfigured || (setupReady && onboardingStep !== 'storage')),
    user?.uid ?? null
  );

  const [deviceProfile, setDeviceProfile] = useState<DeviceProfile>(() =>
    resolveDeviceProfile()
  );
  const [devicePrefs, setDevicePrefs] = useState<DeviceScopedPreferences>(() =>
    readDevicePreferences(resolveDeviceProfile())
  );
  const seededDevicePrefsRef = useRef(false);

  const updateDevicePrefs = useCallback(
    (updater: (prev: DeviceScopedPreferences) => DeviceScopedPreferences) => {
      setDevicePrefs((prev) => {
        const next = updater(prev);
        return writeDevicePreferences(deviceProfile, next);
      });
    },
    [deviceProfile]
  );

  const setLayoutMode = useCallback(
    (nextMode: DeviceScopedPreferences['layoutMode']) => {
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

  // One-time seed from legacy shared library preferences if this device has never saved its own profile
  useEffect(() => {
    if (loading || seededDevicePrefsRef.current) return;
    seededDevicePrefsRef.current = true;
    if (!hasStoredDevicePreferences(deviceProfile)) {
      const seeded = readDevicePreferences(deviceProfile, library.preferences);
      setDevicePrefs(writeDevicePreferences(deviceProfile, seeded));
    }
  }, [loading, deviceProfile, library.preferences]);

  // Reload per-device profile cleanly if the viewport crosses between mobile and desktop on web
  useEffect(() => {
    if (isNativeCapacitorApp()) return;
    const handleResize = () => {
      const nextProfile = resolveDeviceProfile();
      setDeviceProfile((prev) => {
        if (prev === nextProfile) return prev;
        setDevicePrefs(readDevicePreferences(nextProfile, library.preferences));
        return nextProfile;
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [library.preferences]);

  const layoutMode = devicePrefs.layoutMode;
  const ratingSystem = library.preferences.ratingSystem ?? 'reactions';
  const hiddenCategories = library.preferences.hiddenCategories ?? [];
  const autoHideEmptyCategories = Boolean(library.preferences.autoHideEmptyCategories);
  const showRecommendations = devicePrefs.showRecommendations;
  const rightPanelOpen = library.preferences.rightPanelOpen !== false;
  const uiZoomPercent = devicePrefs.uiZoomPercent;

  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() => {
    if (isNativeCapacitorApp()) return false;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
    return window.matchMedia('(min-width: 1024px)').matches;
  });
  const [cssZoomFactor, setCssZoomFactor] = useState(1);

  useEffect(() => {
    if (isNativeCapacitorApp()) {
      setIsDesktopViewport(false);
      return;
    }
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const handleChange = () => setIsDesktopViewport(mq.matches);
    handleChange();
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    const result = applyUiScale(uiZoomPercent);
    setCssZoomFactor(result.cssZoomFactor);
  }, [uiZoomPercent]);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPlatforms, setSelectedPlatforms] = useState<PlatformKey[]>([]);
  const [selectedSentiments, setSelectedSentiments] = useState<Array<Exclude<Sentiment, null>>>([]);
  const [numericRatingFilter, setNumericRatingFilter] = useState<NumericRatingFilter>('all');
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const [previewRecommendedGame, setPreviewRecommendedGame] = useState<RecommendedGame | null>(null);
  const [forceShowcaseNonce, setForceShowcaseNonce] = useState(0);
  const [inlineExpanded, setInlineExpanded] = useState(false);
  const [mobileLaneDrawerOpen, setMobileLaneDrawerOpen] = useState(false);
  const [mobileDrawerMode, setMobileDrawerMode] = useState<'preview' | 'edit'>('edit');
  const [mobilePreviewReturnToEdit, setMobilePreviewReturnToEdit] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [igdbStatus, setIgdbStatus] = useState<IgdbStatusResponse | null>(null);
  const [backendUrlVersion, setBackendUrlVersion] = useState(0);

  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleBackendUrlChange = () => {
      setBackendUrlVersion((v) => v + 1);
    };
    window.addEventListener(API_BASE_URL_CHANGED_EVENT, handleBackendUrlChange);
    return () => {
      window.removeEventListener(API_BASE_URL_CHANGED_EVENT, handleBackendUrlChange);
    };
  }, []);

  useEffect(() => {
    const handleCloudStatus = (event: Event) => {
      const detail = (event as CustomEvent<IgdbStatusResponse>).detail;
      if (detail && !getUseLocalBackendOverride()) {
        setIgdbStatus(detail);
      }
    };
    window.addEventListener(IGDB_CLOUD_STATUS_EVENT, handleCloudStatus);
    return () => {
      window.removeEventListener(IGDB_CLOUD_STATUS_EVENT, handleCloudStatus);
    };
  }, []);

  useEffect(() => {
    if (authLoading || !isAuthenticated) return;
    let active = true;

    // When signed in to Firebase without local override, use `igdbProxy` Cloud Function directly
    // and never require a local Express Backend Server URL on port 3001.
    if (isFirebaseConfigured && user && !getUseLocalBackendOverride()) {
      setSetupReady(true);
      setOnboardingStep(null);
      apiClient
        .getSettingsStatus()
        .then((status) => {
          if (active) setIgdbStatus(status);
        })
        .catch(() => {
          if (active) {
            setIgdbStatus({
              igdbConfigured: true,
              credentialSource: 'cloud_function',
              maskedClientId: null,
              connectionState: 'error',
              activeProvider: 'igdb',
              lastError: 'Unable to reach igdbProxy Cloud Function.',
            });
          }
        });
      return () => {
        active = false;
      };
    }

    apiClient
      .getSetupStatus()
      .then((status) => {
        if (!active) return;
        setSetupStatus(status);
        setIgdbStatus(status.igdb);
        setSetupReady(true);
        if (!isFirebaseConfigured && status.needsStorageChoice) {
          setOnboardingStep('storage');
        } else if (!isFirebaseConfigured && !status.igdb.igdbConfigured) {
          setOnboardingStep('igdb');
        } else {
          setOnboardingStep(null);
        }
      })
      .catch(() => {
        if (!active) return;
        setSetupReady(true);
        setOnboardingStep(null);
        apiClient
          .getSettingsStatus()
          .then((status) => {
            if (active) setIgdbStatus(status);
          })
          .catch(() => {
            // fallback dot if status endpoint unavailable
          });
      });

    return () => {
      active = false;
    };
  }, [authLoading, backendUrlVersion, isAuthenticated, isFirebaseConfigured, user]);

  const handleSelectStorage = async (mode: 'portable' | 'appdata') => {
    const updated = await apiClient.chooseStorageLocation(mode);
    setSetupStatus(updated);
    setIgdbStatus(updated.igdb);
    setOnboardingStep(updated.igdb.igdbConfigured ? null : 'igdb');
  };

  const handleOnboardingStatusUpdated = (updated: IgdbStatusResponse) => {
    setIgdbStatus(updated);
    setSetupStatus((prev) => (prev ? { ...prev, igdb: updated } : prev));
    if (updated.connectionState === 'connected') {
      setOnboardingStep(null);
    }
  };

  // Global keyboard shortcuts: '/' focuses search, '+' opens Add Game, 'Esc' closes overlays
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (onboardingStep === 'storage') {
        return;
      }

      // Desktop UI Zoom shortcuts: Ctrl/Cmd + (= / +), Ctrl/Cmd + -, Ctrl/Cmd + 0
      if (isDesktopViewport && (e.ctrlKey || e.metaKey) && !e.altKey) {
        if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          setUiZoomPercent(stepUiZoomPercent(uiZoomPercent, 1));
          return;
        }
        if (e.key === '-' || e.key === '_') {
          e.preventDefault();
          setUiZoomPercent(stepUiZoomPercent(uiZoomPercent, -1));
          return;
        }
        if (e.key === '0') {
          e.preventDefault();
          setUiZoomPercent(DEFAULT_UI_ZOOM);
          return;
        }
      }

      if (onboardingStep === 'igdb') {
        if (e.key === 'Escape') {
          setOnboardingStep(null);
        }
        return;
      }

      if (e.key === 'Escape') {
        if (addModalOpen) {
          setAddModalOpen(false);
          return;
        }
        if (settingsModalOpen) {
          setSettingsModalOpen(false);
          return;
        }
        if (mobileLaneDrawerOpen) {
          setMobileLaneDrawerOpen(false);
          return;
        }
        if (inlineExpanded) {
          setInlineExpanded(false);
          return;
        }
        if (document.activeElement === searchInputRef.current) {
          searchInputRef.current?.blur();
        }
        return;
      }

      if (isEditableElement(e.target)) return;

      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (
        (e.key === '+' || (e.key === '=' && e.shiftKey)) &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        e.preventDefault();
        setAddModalOpen(true);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    onboardingStep,
    addModalOpen,
    settingsModalOpen,
    mobileLaneDrawerOpen,
    inlineExpanded,
    isDesktopViewport,
    uiZoomPercent,
    setUiZoomPercent,
  ]);

  const handleBackStep = useCallback((): BackNavigationAction => {
    const hasOpenQuickMenu =
      typeof document !== 'undefined' && Boolean(document.querySelector('[role="menu"]'));
    const action = resolveBackNavigationAction({
      hasOpenQuickMenu,
      onboardingStep,
      settingsModalOpen,
      addModalOpen,
      mobileDrawerOpen: mobileLaneDrawerOpen,
      mobileDrawerMode: previewRecommendedGame ? 'preview' : mobileDrawerMode,
      mobilePreviewReturnToEdit: !previewRecommendedGame && mobilePreviewReturnToEdit,
    });

    switch (action) {
      case 'close_quick_menu':
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        break;
      case 'close_igdb_onboarding':
        setOnboardingStep(null);
        break;
      case 'close_settings':
        setSettingsModalOpen(false);
        break;
      case 'close_add_game':
        setAddModalOpen(false);
        break;
      case 'return_preview_to_edit':
        setMobileDrawerMode('edit');
        setMobilePreviewReturnToEdit(false);
        break;
      case 'close_mobile_drawer':
        setMobileLaneDrawerOpen(false);
        setMobilePreviewReturnToEdit(false);
        break;
      default:
        break;
    }

    return action;
  }, [
    onboardingStep,
    settingsModalOpen,
    addModalOpen,
    mobileLaneDrawerOpen,
    mobileDrawerMode,
    mobilePreviewReturnToEdit,
    previewRecommendedGame,
  ]);

  const handleBackStepRef = useRef(handleBackStep);
  handleBackStepRef.current = handleBackStep;

  // Android hardware/gesture back button closes the top-most modal before minimizing the app
  useEffect(() => {
    if (!isNativeCapacitorApp()) return;

    let removed = false;
    let listenerHandle: { remove: () => Promise<void> } | null = null;

    CapacitorApp.addListener('backButton', () => {
      const action = handleBackStepRef.current();
      if (action === 'exit_app') {
        CapacitorApp.minimizeApp().catch(() => {
          void CapacitorApp.exitApp();
        });
      }
    })
      .then((handle) => {
        if (removed) {
          void handle.remove();
        } else {
          listenerHandle = handle;
        }
      })
      .catch(() => {
        // Ignore if native plugin is unavailable
      });

    return () => {
      removed = true;
      if (listenerHandle) {
        void listenerHandle.remove();
      }
    };
  }, []);

  // Browser history popstate fallback for non-native mobile browsers
  const overlayDepth =
    (addModalOpen ? 1 : 0) +
    (settingsModalOpen ? 1 : 0) +
    (mobileLaneDrawerOpen ? 1 : 0) +
    (mobileLaneDrawerOpen &&
    !previewRecommendedGame &&
    mobileDrawerMode === 'preview' &&
    mobilePreviewReturnToEdit
      ? 1
      : 0);
  const prevOverlayDepthRef = useRef(0);
  const handlingPopStateRef = useRef(false);

  useEffect(() => {
    if (isNativeCapacitorApp() || typeof window === 'undefined') return;

    const prevDepth = prevOverlayDepthRef.current;
    prevOverlayDepthRef.current = overlayDepth;

    if (overlayDepth > prevDepth && !handlingPopStateRef.current) {
      for (let i = prevDepth; i < overlayDepth; i += 1) {
        window.history.pushState({ vaultplayModal: true }, '');
      }
    }
    handlingPopStateRef.current = false;
  }, [overlayDepth]);

  useEffect(() => {
    if (isNativeCapacitorApp() || typeof window === 'undefined') return;

    const onPopState = () => {
      if (prevOverlayDepthRef.current > 0) {
        handlingPopStateRef.current = true;
        handleBackStepRef.current();
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  const filteredGames = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return library.games.filter((game) => {
      if (q && !game.title.toLowerCase().includes(q) && !game.notes.toLowerCase().includes(q)) {
        return false;
      }
      if (
        selectedPlatforms.length > 0 &&
        !selectedPlatforms.some((p) => game.platforms.includes(p))
      ) {
        return false;
      }
      if (ratingSystem === 'reactions') {
        if (
          selectedSentiments.length > 0 &&
          (!game.sentiment || !selectedSentiments.includes(game.sentiment))
        ) {
          return false;
        }
      } else if (!matchesNumericRatingFilter(game, ratingSystem, numericRatingFilter)) {
        return false;
      }
      return true;
    });
  }, [library.games, searchQuery, selectedPlatforms, selectedSentiments, ratingSystem, numericRatingFilter]);

  const filteredIds = useMemo(
    () => new Set(filteredGames.map((g) => g.id)),
    [filteredGames]
  );

  // Default to the top-most Now Playing game (falling back to the next non-empty category)
  const defaultLaneGameId = useMemo(() => {
    for (const statusMeta of GAME_STATUSES) {
      const sortMode = library.preferences.categorySorts?.[statusMeta.key] ?? 'manual';
      const sorted = sortGamesForCategory(
        library.games.filter((g) => g.status === statusMeta.key),
        sortMode
      );
      if (sorted.length > 0) {
        return sorted[0].id;
      }
    }
    return null;
  }, [library.games, library.preferences.categorySorts]);

  const effectiveLaneGame = useMemo(() => {
    if (selectedGameId) {
      const found = library.games.find((g) => g.id === selectedGameId);
      if (found) return found;
    }
    return defaultLaneGameId
      ? library.games.find((g) => g.id === defaultLaneGameId) ?? null
      : null;
  }, [selectedGameId, defaultLaneGameId, library.games]);

  const hasSampleGames = useMemo(
    () => library.games.some((g) => g.isSample),
    [library.games]
  );

  const togglePlatformFilter = (platform: PlatformKey) => {
    setSelectedPlatforms((prev) =>
      prev.includes(platform) ? prev.filter((p) => p !== platform) : [...prev, platform]
    );
  };

  const toggleSentimentFilter = (sentiment: Exclude<Sentiment, null>) => {
    setSelectedSentiments((prev) =>
      prev.includes(sentiment) ? prev.filter((s) => s !== sentiment) : [...prev, sentiment]
    );
  };

  const handleAddRecommendedFromPanel = (recGame: RecommendedGame, status: 'in_queue' | 'upcoming') => {
    const created = addGame({
      igdbId: recGame.igdbId,
      externalId: recGame.externalId,
      title: recGame.title,
      status,
      platforms: recGame.platforms.length > 0 ? recGame.platforms : ['pc'],
      supportedPlatforms: recGame.platforms.length > 0 ? recGame.platforms : ['pc'],
      coverUrl: recGame.coverUrl,
      firstReleaseTimestamp: recGame.firstReleaseTimestamp,
      releaseDateHuman: recGame.releaseDateHuman,
      summary: recGame.summary,
      videoUrl: recGame.videoUrl,
    });
    setPreviewRecommendedGame(null);
    setSelectedGameId(created.id);
    setInlineExpanded(false);
    setMobileLaneDrawerOpen(false);
  };

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedPlatforms([]);
    setSelectedSentiments([]);
    setNumericRatingFilter('all');
  };

  const handleBannerImport = async () => {
    setImportingBanner(true);
    setBannerFeedback(null);
    try {
      const res = await importLocalLibraryToCloud();
      setBannerFeedback({
        ok: true,
        text: `Imported ${res.importedCount} game${res.importedCount === 1 ? '' : 's'} to Cloud Firestore!`,
      });
    } catch (err) {
      setBannerFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to import local library.',
      });
    } finally {
      setImportingBanner(false);
    }
  };

  if (isFirebaseConfigured && authLoading) {
    return (
      <div className="min-h-screen vice-backdrop vp-safe-top vp-safe-bottom flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3 text-slate-300">
          <Loader2 className="h-7 w-7 animate-spin text-[#00F0FF]" />
          <p className="text-xs tracking-widest uppercase text-slate-400">
            Loading VaultPlay…
          </p>
        </div>
      </div>
    );
  }

  if (isFirebaseConfigured && !user) {
    return (
      <AuthGate
        authBusy={authBusy}
        authError={authError}
        onClearError={clearAuthError}
        onSignInEmail={signInWithEmail}
        onSignUpEmail={signUpWithEmail}
        onSignInGoogle={signInWithGoogle}
      />
    );
  }

  return (
    <div
      style={
        cssZoomFactor !== 1
          ? isDesktopViewport
            ? { height: `${Math.round(10000 / cssZoomFactor) / 100}vh` }
            : { minHeight: `${Math.round(10000 / cssZoomFactor) / 100}vh` }
          : undefined
      }
      className="min-h-screen lg:h-screen lg:overflow-hidden vice-backdrop flex flex-col"
    >
      <HeaderBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchInputRef={searchInputRef}
        selectedPlatforms={selectedPlatforms}
        onTogglePlatformFilter={togglePlatformFilter}
        ratingSystem={ratingSystem}
        selectedSentiments={selectedSentiments}
        onToggleSentimentFilter={toggleSentimentFilter}
        numericRatingFilter={numericRatingFilter}
        onNumericRatingFilterChange={setNumericRatingFilter}
        rightPanelOpen={rightPanelOpen}
        onToggleRightPanel={toggleRightPanelOpen}
        igdbStatus={igdbStatus}
        hasSampleGames={hasSampleGames}
        totalGamesCount={library.games.length}
        filteredGamesCount={filteredGames.length}
        onClearSamples={() => void clearSampleData()}
        onOpenAddModal={() => setAddModalOpen(true)}
        onOpenSettingsModal={() => setSettingsModalOpen(true)}
        onResetFilters={resetFilters}
      />

      <main className="mx-auto w-full max-w-[1800px] flex-1 min-h-0 flex flex-col px-3 sm:px-4 py-2 vp-safe-bottom overflow-y-auto lg:overflow-hidden">
        {syncError && (
          <div className="mb-2 shrink-0 rounded-lg border border-[#FF9F43]/30 bg-[#FF9F43]/10 px-3 py-1.5 text-xs text-amber-200">
            {syncError}
          </div>
        )}

        {cloudSyncEnabled && localMigrationCandidate && (
          <div className="mb-2 shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FF2E97]/35 bg-[#190E2B]/90 px-3 py-2 text-xs text-slate-100">
            <div className="flex items-center gap-2 min-w-0">
              <Cloud className="h-4 w-4 shrink-0 text-[#FF5CAD]" />
              <span className="truncate sm:whitespace-normal">
                Found <strong>{localMigrationCandidate.count}</strong> game
                {localMigrationCandidate.count === 1 ? '' : 's'} in your local{' '}
                {localMigrationCandidate.source === 'server'
                  ? 'VaultPlay library'
                  : 'browser cache'}
                . Import to Cloud Sync?
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={importingBanner}
                onClick={() => void handleBannerImport()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#FF2E97] to-[#FF9F43] px-3 py-1 text-[11px] font-semibold text-white hover:brightness-110 disabled:opacity-50"
              >
                {importingBanner && <Loader2 className="h-3 w-3 animate-spin" />}
                <span>Import to Cloud Sync</span>
              </button>
              <button
                type="button"
                disabled={importingBanner}
                onClick={dismissLocalMigrationPrompt}
                className="rounded-lg border border-white/[0.12] bg-white/[0.04] px-2.5 py-1 text-[11px] text-slate-300 hover:bg-white/[0.09]"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {bannerFeedback && (
          <div
            className={`mb-2 shrink-0 flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-xs ${
              bannerFeedback.ok
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
            }`}
          >
            <span>{bannerFeedback.text}</span>
            <button
              type="button"
              onClick={() => setBannerFeedback(null)}
              className="text-[11px] underline opacity-80 hover:opacity-100"
            >
              Close
            </button>
          </div>
        )}

        {loading && library.games.length === 0 ? (
          <div className="flex-1 min-h-0 flex flex-col gap-2">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                className="flex-1 min-h-[84px] animate-pulse rounded-xl border border-white/[0.06] bg-[#130D22]/70"
              />
            ))}
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex gap-3 overflow-hidden">
            <div className="flex-1 min-w-0 min-h-0 flex flex-col gap-2 overflow-y-auto pr-0.5">
              {showRecommendations && (
                <RecommendedShelf
                  libraryGames={library.games}
                  libraryReady={!loading}
                  dismissedIds={library.preferences.dismissedRecommendationIds ?? []}
                  igdbStatus={igdbStatus}
                  selectedRecommendedIgdbId={previewRecommendedGame?.igdbId ?? null}
                  onSelectRecommended={(rec) => {
                    if (previewRecommendedGame?.igdbId === rec.igdbId) {
                      setForceShowcaseNonce((n) => n + 1);
                    } else {
                      setPreviewRecommendedGame(rec);
                    }
                    setInlineExpanded(false);
                    setMobileDrawerMode('preview');
                    setMobilePreviewReturnToEdit(false);
                    setMobileLaneDrawerOpen(true);
                    if (isDesktopViewport && !rightPanelOpen) {
                      setRightPanelOpen(true);
                    }
                  }}
                  onDismiss={(igdbId) => {
                    if (previewRecommendedGame?.igdbId === igdbId) {
                      setPreviewRecommendedGame(null);
                    }
                    dismissRecommendation(igdbId);
                  }}
                  onResetDismissed={resetDismissedRecommendations}
                  onAddGame={(input) => {
                    const created = addGame(input);
                    if (
                      input.igdbId !== undefined &&
                      previewRecommendedGame?.igdbId === input.igdbId
                    ) {
                      setPreviewRecommendedGame(null);
                      setSelectedGameId(created.id);
                    }
                    return created;
                  }}
                  onOpenSettings={() => setSettingsModalOpen(true)}
                />
              )}

              <KanbanBoard
                allGames={library.games}
                filteredIds={filteredIds}
                selectedGameId={previewRecommendedGame ? null : effectiveLaneGame?.id ?? null}
                layoutMode={layoutMode}
                ratingSystem={ratingSystem}
                hiddenCategories={hiddenCategories}
                autoHideEmptyCategories={autoHideEmptyCategories}
                categorySorts={library.preferences.categorySorts}
                pausedColumnCollapsed={library.preferences.pausedColumnCollapsed}
                onChangeCategorySort={setCategorySort}
                onTogglePausedCollapsed={togglePausedCollapsed}
                onCommitReorder={commitReorderedGames}
                onSelectGame={(game) => {
                  setPreviewRecommendedGame(null);
                  setSelectedGameId(game.id);
                  setInlineExpanded(false);
                  setMobileDrawerMode('edit');
                  setMobilePreviewReturnToEdit(false);
                  setMobileLaneDrawerOpen(true);
                }}
                onPreviewGame={(game) => {
                  setPreviewRecommendedGame(null);
                  setSelectedGameId(game.id);
                  setInlineExpanded(false);
                  setForceShowcaseNonce((n) => n + 1);
                  setMobileDrawerMode('preview');
                  setMobilePreviewReturnToEdit(false);
                  setMobileLaneDrawerOpen(true);
                  if (isDesktopViewport && !rightPanelOpen) {
                    setRightPanelOpen(true);
                  }
                }}
                onEditGame={(game) => {
                  setPreviewRecommendedGame(null);
                  setSelectedGameId(game.id);
                  setInlineExpanded(true);
                  setMobileDrawerMode('edit');
                  setMobilePreviewReturnToEdit(false);
                  setMobileLaneDrawerOpen(true);
                  if (isDesktopViewport && !rightPanelOpen) {
                    setRightPanelOpen(true);
                  }
                }}
                onToggleSentiment={toggleSentiment}
                onSetStarRating={setStarRating}
                onSetScoreRating={setScoreRating}
                onTogglePlatinum={togglePlatinum}
                onMoveStatus={moveGameToStatus}
                onDeleteGame={deleteGame}
                onOpenSettings={() => setSettingsModalOpen(true)}
                onOpenAddModal={() => setAddModalOpen(true)}
              />
            </div>

            {rightPanelOpen && (
              <GameDetailDrawer
                game={effectiveLaneGame}
                recommendedGame={previewRecommendedGame}
                forceShowcaseNonce={forceShowcaseNonce}
                variant="inline"
                inlineExpanded={previewRecommendedGame ? false : inlineExpanded}
                onExpandDetails={() => setInlineExpanded(true)}
                onCollapseDetails={() => setInlineExpanded(false)}
                onClose={() => setRightPanelOpen(false)}
                ratingSystem={ratingSystem}
                onUpdate={updateGame}
                onToggleSentiment={toggleSentiment}
                onSetStarRating={setStarRating}
                onSetScoreRating={setScoreRating}
                onTogglePlatinum={togglePlatinum}
                onDelete={deleteGame}
                onAddRecommended={handleAddRecommendedFromPanel}
                onOpenAddModal={() => setAddModalOpen(true)}
              />
            )}
          </div>
        )}
      </main>

      <div className="lg:hidden">
        <GameDetailDrawer
          game={mobileLaneDrawerOpen ? effectiveLaneGame : null}
          recommendedGame={mobileLaneDrawerOpen ? previewRecommendedGame : null}
          variant="drawer"
          drawerMode={previewRecommendedGame ? 'preview' : mobileDrawerMode}
          canReturnToEdit={!previewRecommendedGame && mobilePreviewReturnToEdit}
          onSwitchDrawerMode={(mode, fromEdit) => {
            setMobileDrawerMode(mode);
            setMobilePreviewReturnToEdit(Boolean(fromEdit));
          }}
          onClose={() => {
            setMobileLaneDrawerOpen(false);
            setMobilePreviewReturnToEdit(false);
          }}
          ratingSystem={ratingSystem}
          onUpdate={updateGame}
          onToggleSentiment={toggleSentiment}
          onSetStarRating={setStarRating}
          onSetScoreRating={setScoreRating}
          onTogglePlatinum={togglePlatinum}
          onDelete={deleteGame}
          onAddRecommended={handleAddRecommendedFromPanel}
        />
      </div>

      <AddGameModal
        open={addModalOpen}
        igdbStatus={igdbStatus}
        onClose={() => setAddModalOpen(false)}
        onAddGame={addGame}
        onOpenSettings={() => setSettingsModalOpen(true)}
      />

      <SettingsModal
        open={settingsModalOpen}
        igdbStatus={igdbStatus}
        activeDataDir={setupStatus?.activeDataDir}
        hasSampleGames={hasSampleGames}
        authUser={
          user
            ? {
                uid: user.uid,
                email: user.email,
                displayName: user.displayName,
              }
            : null
        }
        cloudSyncEnabled={cloudSyncEnabled}
        layoutMode={layoutMode}
        ratingSystem={ratingSystem}
        hiddenCategories={hiddenCategories}
        autoHideEmptyCategories={autoHideEmptyCategories}
        showRecommendations={showRecommendations}
        uiZoomPercent={uiZoomPercent}
        onChangeLayoutMode={setLayoutMode}
        onChangeRatingSystem={setRatingSystem}
        onToggleCategoryVisibility={toggleCategoryVisibility}
        onChangeAutoHideEmptyCategories={setAutoHideEmptyCategories}
        onChangeShowRecommendations={setShowRecommendations}
        onChangeUiZoomPercent={setUiZoomPercent}
        onSignOut={signOutUser}
        onImportLocalLibrary={importLocalLibraryToCloud}
        onClose={() => setSettingsModalOpen(false)}
        onStatusUpdated={setIgdbStatus}
        onExportLibrary={exportLibraryJson}
        onImportLibrary={async (payload) => {
          await importLibraryJson(payload);
        }}
        onClearSamples={clearSampleData}
        onRestoreSamples={restoreSampleData}
      />

      <OnboardingModal
        step={onboardingStep}
        setupStatus={setupStatus}
        onSelectStorage={handleSelectStorage}
        onStatusUpdated={handleOnboardingStatusUpdated}
        onSkipIgdb={() => setOnboardingStep(null)}
      />
    </div>
  );
}

export default App;
