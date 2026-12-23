import { useEffect, useMemo, useRef, useState } from 'react';
import {
  GAME_STATUSES,
  type IgdbStatusResponse,
  type PlatformKey,
  type RecommendedGame,
  type Sentiment,
  type SetupStatusResponse,
} from '../shared/types';
import { apiClient } from './api/client';
import { AddGameModal } from './components/AddGameModal';
import { GameDetailDrawer } from './components/GameDetailDrawer';
import { HeaderBar } from './components/HeaderBar';
import { KanbanBoard } from './components/KanbanBoard';
import { OnboardingModal } from './components/OnboardingModal';
import { RecommendedShelf } from './components/RecommendedShelf';
import { SettingsModal } from './components/SettingsModal';
import { sortGamesForCategory, useLibrary } from './hooks/useLibrary';

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
}

export function App() {
  const [setupStatus, setSetupStatus] = useState<SetupStatusResponse | null>(null);
  const [setupReady, setSetupReady] = useState(false);
  const [onboardingStep, setOnboardingStep] = useState<'storage' | 'igdb' | null>(null);

  const {
    library,
    loading,
    syncError,
    addGame,
    updateGame,
    deleteGame,
    toggleSentiment,
    togglePlatinum,
    moveGameToStatus,
    moveGameBoundary,
    commitReorderedGames,
    togglePausedCollapsed,
    dismissRecommendation,
    resetDismissedRecommendations,
    setCategorySort,
    clearSampleData,
    restoreSampleData,
    importLibraryJson,
    exportLibraryJson,
  } = useLibrary(setupReady && onboardingStep !== 'storage');

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPlatforms, setSelectedPlatforms] = useState<PlatformKey[]>([]);
  const [selectedSentiments, setSelectedSentiments] = useState<Array<Exclude<Sentiment, null>>>([]);
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const [previewRecommendedGame, setPreviewRecommendedGame] = useState<RecommendedGame | null>(null);
  const [forceShowcaseNonce, setForceShowcaseNonce] = useState(0);
  const [inlineExpanded, setInlineExpanded] = useState(false);
  const [mobileLaneDrawerOpen, setMobileLaneDrawerOpen] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [igdbStatus, setIgdbStatus] = useState<IgdbStatusResponse | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    apiClient
      .getSetupStatus()
      .then((status) => {
        if (!active) return;
        setSetupStatus(status);
        setIgdbStatus(status.igdb);
        setSetupReady(true);
        if (status.needsStorageChoice) {
          setOnboardingStep('storage');
        } else if (!status.igdb.igdbConfigured) {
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
  }, []);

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
  }, [onboardingStep, addModalOpen, settingsModalOpen, mobileLaneDrawerOpen, inlineExpanded]);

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
      if (
        selectedSentiments.length > 0 &&
        (!game.sentiment || !selectedSentiments.includes(game.sentiment))
      ) {
        return false;
      }
      return true;
    });
  }, [library.games, searchQuery, selectedPlatforms, selectedSentiments]);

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
  };

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden vice-backdrop flex flex-col">
      <HeaderBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchInputRef={searchInputRef}
        selectedPlatforms={selectedPlatforms}
        onTogglePlatformFilter={togglePlatformFilter}
        selectedSentiments={selectedSentiments}
        onToggleSentimentFilter={toggleSentimentFilter}
        igdbStatus={igdbStatus}
        hasSampleGames={hasSampleGames}
        totalGamesCount={library.games.length}
        filteredGamesCount={filteredGames.length}
        onClearSamples={() => void clearSampleData()}
        onOpenAddModal={() => setAddModalOpen(true)}
        onOpenSettingsModal={() => setSettingsModalOpen(true)}
        onResetFilters={resetFilters}
      />

      <main className="mx-auto w-full max-w-[1800px] flex-1 min-h-0 flex flex-col px-3 sm:px-4 py-2 overflow-y-auto lg:overflow-hidden">
        {syncError && (
          <div className="mb-2 shrink-0 rounded-lg border border-[#FF9F43]/30 bg-[#FF9F43]/10 px-3 py-1.5 text-xs text-amber-200">
            {syncError}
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
                  setMobileLaneDrawerOpen(true);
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

              <KanbanBoard
                allGames={library.games}
                filteredIds={filteredIds}
                selectedGameId={previewRecommendedGame ? null : effectiveLaneGame?.id ?? null}
                categorySorts={library.preferences.categorySorts}
                pausedColumnCollapsed={library.preferences.pausedColumnCollapsed}
                onChangeCategorySort={setCategorySort}
                onTogglePausedCollapsed={togglePausedCollapsed}
                onCommitReorder={commitReorderedGames}
                onSelectGame={(game) => {
                  setPreviewRecommendedGame(null);
                  setSelectedGameId(game.id);
                  setInlineExpanded(false);
                  setMobileLaneDrawerOpen(true);
                }}
                onEditGame={(game) => {
                  setPreviewRecommendedGame(null);
                  setSelectedGameId(game.id);
                  setInlineExpanded(true);
                  setMobileLaneDrawerOpen(true);
                }}
                onToggleSentiment={toggleSentiment}
                onTogglePlatinum={togglePlatinum}
                onMoveStatus={moveGameToStatus}
                onMoveBoundary={moveGameBoundary}
                onDeleteGame={deleteGame}
              />
            </div>

            <GameDetailDrawer
              game={effectiveLaneGame}
              recommendedGame={previewRecommendedGame}
              forceShowcaseNonce={forceShowcaseNonce}
              variant="inline"
              inlineExpanded={previewRecommendedGame ? false : inlineExpanded}
              onExpandDetails={() => setInlineExpanded(true)}
              onCollapseDetails={() => setInlineExpanded(false)}
              onClose={() => {}}
              onUpdate={updateGame}
              onToggleSentiment={toggleSentiment}
              onTogglePlatinum={togglePlatinum}
              onDelete={deleteGame}
              onAddRecommended={handleAddRecommendedFromPanel}
              onOpenAddModal={() => setAddModalOpen(true)}
            />
          </div>
        )}
      </main>

      <div className="lg:hidden">
        <GameDetailDrawer
          game={mobileLaneDrawerOpen ? effectiveLaneGame : null}
          recommendedGame={mobileLaneDrawerOpen ? previewRecommendedGame : null}
          variant="drawer"
          onClose={() => setMobileLaneDrawerOpen(false)}
          onUpdate={updateGame}
          onToggleSentiment={toggleSentiment}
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
