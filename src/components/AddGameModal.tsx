import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Loader2,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  GAME_STATUSES,
  PLATFORMS,
  type CatalogSearchResponse,
  type CatalogSearchResult,
  type GameStatus,
  type IgdbStatusResponse,
  type PlatformKey,
} from '../../shared/types';
import { apiClient } from '../api/client';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import type { AddGameInput } from '../hooks/useLibrary';
import { formatReleaseDatePill, isFutureRelease } from '../utils/releaseDate';
import { GameCoverArt } from './GameCoverArt';
import { PlatformIcon } from './PlatformIcon';

interface AddGameModalProps {
  open: boolean;
  igdbStatus: IgdbStatusResponse | null;
  onClose: () => void;
  onAddGame: (input: AddGameInput) => void;
  onOpenSettings: () => void;
}

export function AddGameModal({
  open,
  igdbStatus,
  onClose,
  onAddGame,
  onOpenSettings,
}: AddGameModalProps) {
  const [activeTab, setActiveTab] = useState<'search' | 'manual'>('search');

  // Search tab state
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, 350);
  const [searching, setSearching] = useState(false);
  const [searchResponse, setSearchResponse] = useState<CatalogSearchResponse | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selectedResult, setSelectedResult] = useState<CatalogSearchResult | null>(null);
  const [selectedPlatforms, setSelectedPlatforms] = useState<PlatformKey[]>(['pc']);
  const [selectedStatus, setSelectedStatus] = useState<GameStatus>('in_queue');

  // Manual tab state
  const [manualTitle, setManualTitle] = useState('');
  const [manualCoverUrl, setManualCoverUrl] = useState('');
  const [manualReleaseDate, setManualReleaseDate] = useState('');
  const [manualPlatforms, setManualPlatforms] = useState<PlatformKey[]>(['pc']);
  const [manualStatus, setManualStatus] = useState<GameStatus>('in_queue');

  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => searchInputRef.current?.focus(), 40);
    } else {
      setSelectedResult(null);
      setSearchError(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open || activeTab !== 'search') return;
    const trimmed = debouncedQuery.trim();
    if (!trimmed) {
      setSearchResponse(null);
      setSearchError(null);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    setSearching(true);
    setSearchError(null);

    apiClient
      .searchCatalog(trimmed, controller.signal)
      .then((res) => {
        setSearchResponse(res);
      })
      .catch((err) => {
        if ((err as Error).name === 'AbortError') return;
        setSearchError(err instanceof Error ? err.message : 'Search failed');
      })
      .finally(() => {
        setSearching(false);
      });

    return () => controller.abort();
  }, [debouncedQuery, open, activeTab]);

  if (!open) return null;

  const handleSelectResult = (item: CatalogSearchResult) => {
    setSelectedResult(item);
    const defaultPlatforms = item.platforms.length > 0 ? [item.platforms[0]] : (['pc'] as PlatformKey[]);
    setSelectedPlatforms(defaultPlatforms);
    const autoUpcoming = isFutureRelease(item.firstReleaseTimestamp, item.releaseDateHuman);
    setSelectedStatus(autoUpcoming ? 'upcoming' : 'in_queue');
  };

  const toggleResultPlatform = (platform: PlatformKey) => {
    setSelectedPlatforms((prev) => {
      if (prev.includes(platform)) {
        return prev.length > 1 ? prev.filter((p) => p !== platform) : prev;
      }
      return [...prev, platform];
    });
  };

  const toggleManualPlatform = (platform: PlatformKey) => {
    setManualPlatforms((prev) => {
      if (prev.includes(platform)) {
        return prev.length > 1 ? prev.filter((p) => p !== platform) : prev;
      }
      return [...prev, platform];
    });
  };

  const handleConfirmSelected = () => {
    if (!selectedResult) return;
    onAddGame({
      igdbId: selectedResult.igdbId,
      externalId: selectedResult.externalId,
      title: selectedResult.title,
      status: selectedStatus,
      platforms: selectedPlatforms,
      supportedPlatforms: selectedResult.platforms,
      coverUrl: selectedResult.coverUrl ?? selectedResult.fallbackCoverUrl ?? null,
      firstReleaseTimestamp: selectedResult.firstReleaseTimestamp,
      releaseDateHuman: selectedResult.releaseDateHuman,
      summary: selectedResult.summary ?? null,
      videoUrl: selectedResult.videoUrl ?? null,
    });
    setQuery('');
    setSelectedResult(null);
    onClose();
  };

  const handleConfirmManual = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = manualTitle.trim();
    if (!trimmedTitle) return;

    onAddGame({
      title: trimmedTitle,
      status: manualStatus,
      platforms: manualPlatforms,
      coverUrl: manualCoverUrl.trim() || null,
      releaseDateHuman: manualReleaseDate.trim() || null,
      firstReleaseTimestamp: null,
    });

    setManualTitle('');
    setManualCoverUrl('');
    setManualReleaseDate('');
    setManualPlatforms(['pc']);
    setManualStatus('in_queue');
    onClose();
  };

  const isFallbackMode = igdbStatus?.activeProvider === 'cheapshark';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Add Game"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#FF2E97]/25 bg-[#120C21] shadow-2xl"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-white">Add Game to Library</h2>
            <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#171029] p-0.5">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('search');
                  setSelectedResult(null);
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  activeTab === 'search'
                    ? 'bg-[#FF2E97]/20 text-pink-100 border border-[#FF2E97]/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Search Catalog
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('manual')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  activeTab === 'manual'
                    ? 'bg-[#00F0FF]/15 text-cyan-100 border border-[#00F0FF]/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Manual Add
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Add Game modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.08] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === 'search' ? (
            selectedResult ? (
              /* Step 2: Configure Selected Game */
              <div className="space-y-5">
                <button
                  type="button"
                  onClick={() => setSelectedResult(null)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#00F0FF] hover:text-cyan-200"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to search results</span>
                </button>

                <div className="flex flex-col sm:flex-row gap-5">
                  <div className="w-32 shrink-0 self-center sm:self-start">
                    <GameCoverArt
                      title={selectedResult.title}
                      coverUrl={selectedResult.coverUrl}
                      fallbackSrc={selectedResult.fallbackCoverUrl}
                      className="rounded-xl border border-white/[0.1] shadow-xl"
                    />
                  </div>

                  <div className="flex-1 space-y-4">
                    <div>
                      <h3 className="text-lg font-bold text-white">{selectedResult.title}</h3>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        {selectedResult.releaseDateHuman && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5">
                            <Calendar className="w-3 h-3" />
                            {formatReleaseDatePill(
                              selectedResult.firstReleaseTimestamp,
                              selectedResult.releaseDateHuman
                            )}
                          </span>
                        )}
                        {isFutureRelease(
                          selectedResult.firstReleaseTimestamp,
                          selectedResult.releaseDateHuman
                        ) && (
                          <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                            Auto-defaulted to Upcoming
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Platform selection */}
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-2">
                        Which platform(s) are you playing on?
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {(selectedResult.platforms.length > 0
                          ? selectedResult.platforms
                          : PLATFORMS.map((p) => p.key)
                        ).map((platform) => {
                          const active = selectedPlatforms.includes(platform);
                          const label =
                            PLATFORMS.find((p) => p.key === platform)?.label ?? platform;
                          return (
                            <button
                              key={platform}
                              type="button"
                              onClick={() => toggleResultPlatform(platform)}
                              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                                active
                                  ? 'border-[#FF2E97]/60 bg-[#FF2E97]/20 text-white'
                                  : 'border-white/[0.08] bg-[#171029] text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              <PlatformIcon platform={platform} size="sm" showTooltip={false} />
                              <span>{label}</span>
                            </button>
                          );
                        })}
                      </div>
                      {/* Offer all platforms toggle row when catalog only listed subset */}
                      {selectedResult.platforms.length > 0 &&
                        selectedResult.platforms.length < PLATFORMS.length && (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] text-slate-500 mr-1">More:</span>
                            {PLATFORMS.filter(
                              (p) => !selectedResult.platforms.includes(p.key)
                            ).map((p) => {
                              const active = selectedPlatforms.includes(p.key);
                              return (
                                <button
                                  key={p.key}
                                  type="button"
                                  onClick={() => toggleResultPlatform(p.key)}
                                  title={p.label}
                                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] transition-colors ${
                                    active
                                      ? 'border-[#FF2E97]/60 bg-[#FF2E97]/20 text-white'
                                      : 'border-white/[0.06] bg-white/[0.02] text-slate-500 hover:text-slate-300'
                                  }`}
                                >
                                  <PlatformIcon platform={p.key} size="sm" showTooltip={false} />
                                </button>
                              );
                            })}
                          </div>
                        )}
                    </div>

                    {/* Initial Status */}
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">
                        Initial Status
                      </label>
                      <select
                        value={selectedStatus}
                        onChange={(e) => setSelectedStatus(e.target.value as GameStatus)}
                        className="w-full rounded-xl border border-white/[0.08] bg-[#171029] px-3 py-2 text-sm text-slate-100 focus:border-[#00F0FF]/60 focus:outline-none"
                      >
                        {GAME_STATUSES.map((s) => (
                          <option key={s.key} value={s.key}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="pt-2 flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedResult(null)}
                        className="rounded-xl border border-white/[0.08] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.05]"
                      >
                        Back
                      </button>
                      <button
                        type="button"
                        onClick={handleConfirmSelected}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#FF2E97] via-[#FF5E7E] to-[#FF9F43] px-4 py-2 text-xs font-semibold text-white hover:brightness-110 shadow-[0_0_18px_rgba(255,46,151,0.32)]"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Add to Library</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* Step 1: Search Catalog */
              <div className="space-y-4">
                {isFallbackMode && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-amber-500/[0.08] px-3.5 py-2.5 text-xs text-amber-200">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>
                        Using zero-config CheapShark fallback. Connect IGDB v4 in Settings for full multi-platform box art &amp; release dates.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSettings();
                      }}
                      className="rounded-lg bg-amber-500/20 px-2.5 py-1 font-semibold text-amber-200 hover:bg-amber-500/30"
                    >
                      Configure IGDB
                    </button>
                  </div>
                )}

                <div className="relative">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search games (e.g., Elden Ring, Clair Obscur, Hollow Knight)..."
                    className="w-full rounded-xl border border-white/[0.1] bg-[#171029] py-2.5 pl-10 pr-10 text-sm text-white placeholder:text-slate-500 focus:border-[#00F0FF]/60 focus:outline-none focus:ring-1 focus:ring-[#00F0FF]/40"
                  />
                  {searching && (
                    <Loader2 className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 animate-spin text-[#00F0FF]" />
                  )}
                </div>

                {searchError && (
                  <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{searchError}</span>
                  </div>
                )}

                {searchResponse?.networkUnavailable && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#171029] px-3.5 py-3 text-xs text-slate-300">
                    <span>{searchResponse.message || 'Catalog unreachable offline.'}</span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('manual')}
                      className="rounded-lg bg-gradient-to-r from-[#FF2E97] to-[#FF9F43] px-2.5 py-1 font-semibold text-white hover:brightness-110"
                    >
                      Switch to Manual Add
                    </button>
                  </div>
                )}

                {!query.trim() && (
                  <div className="rounded-xl border border-dashed border-white/[0.08] py-10 text-center text-xs text-slate-500">
                    Start typing to search {isFallbackMode ? 'CheapShark' : 'IGDB v4'} with 350ms debounced queries.
                  </div>
                )}

                {query.trim() &&
                  !searching &&
                  searchResponse &&
                  !searchResponse.networkUnavailable &&
                  searchResponse.results.length === 0 && (
                    <div className="rounded-xl border border-dashed border-white/[0.08] py-10 text-center text-xs text-slate-400">
                      No results found for &ldquo;{query.trim()}&rdquo;. Try another title or use Manual Add.
                    </div>
                  )}

                {searchResponse && searchResponse.results.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {searchResponse.results.map((item) => (
                      <button
                        key={item.externalId}
                        type="button"
                        onClick={() => handleSelectResult(item)}
                        className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#171029] p-2.5 text-left hover:border-[#FF2E97]/50 hover:bg-[#1F1638] transition-all"
                      >
                        <div className="w-14 shrink-0">
                          <GameCoverArt
                            title={item.title}
                            coverUrl={item.coverUrl}
                            fallbackSrc={item.fallbackCoverUrl}
                            className="rounded-lg border border-white/[0.08]"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h4 className="line-clamp-2 text-sm font-semibold text-slate-100">
                            {item.title}
                          </h4>
                          <div className="mt-1.5 flex flex-wrap items-center gap-2">
                            {item.releaseYear && (
                              <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[11px] font-medium text-slate-300">
                                {item.releaseYear}
                              </span>
                            )}
                            <div className="flex items-center gap-1.5">
                              {item.platforms.map((platform) => (
                                <PlatformIcon
                                  key={platform}
                                  platform={platform}
                                  size="sm"
                                />
                              ))}
                            </div>
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          ) : (
            /* Manual Add Tab */
            <form onSubmit={handleConfirmManual} className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-4">
                <div className="w-28 shrink-0 self-center sm:self-start">
                  <GameCoverArt
                    title={manualTitle || 'New Game'}
                    coverUrl={manualCoverUrl.trim() || null}
                    className="rounded-xl border border-white/[0.1]"
                  />
                </div>

                <div className="flex-1 space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Game Title <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={manualTitle}
                      onChange={(e) => setManualTitle(e.target.value)}
                      placeholder="e.g., Hollow Knight: Silksong"
                      className="w-full rounded-xl border border-white/[0.08] bg-[#171029] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#00F0FF]/60 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Vertical Box Art URL (optional)
                    </label>
                    <input
                      type="url"
                      value={manualCoverUrl}
                      onChange={(e) => setManualCoverUrl(e.target.value)}
                      placeholder="https://... (3:4 portrait artwork)"
                      className="w-full rounded-xl border border-white/[0.08] bg-[#171029] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#00F0FF]/60 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Release Date (optional)
                  </label>
                  <input
                    type="text"
                    value={manualReleaseDate}
                    onChange={(e) => setManualReleaseDate(e.target.value)}
                    placeholder="e.g., Nov 2027 or TBA"
                    className="w-full rounded-xl border border-white/[0.08] bg-[#171029] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#00F0FF]/60 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Initial Status
                  </label>
                  <select
                    value={manualStatus}
                    onChange={(e) => setManualStatus(e.target.value as GameStatus)}
                    className="w-full rounded-xl border border-white/[0.08] bg-[#171029] px-3 py-2 text-sm text-white focus:border-[#00F0FF]/60 focus:outline-none"
                  >
                    {GAME_STATUSES.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-2">
                  Platform(s)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {PLATFORMS.map((p) => {
                    const active = manualPlatforms.includes(p.key);
                    return (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => toggleManualPlatform(p.key)}
                        className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-xs font-medium transition-colors ${
                          active
                            ? 'border-[#FF2E97]/60 bg-[#FF2E97]/20 text-white'
                            : 'border-white/[0.08] bg-[#171029] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <PlatformIcon platform={p.key} size="sm" showTooltip={false} />
                        <span className="truncate">{p.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-white/[0.08] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.05]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#FF2E97] via-[#FF5E7E] to-[#FF9F43] px-4 py-2 text-xs font-semibold text-white hover:brightness-110 shadow-[0_0_18px_rgba(255,46,151,0.32)]"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Game</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
