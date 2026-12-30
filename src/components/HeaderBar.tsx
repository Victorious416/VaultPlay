import {
  Heart,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Search,
  Settings,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';
import type { RefObject } from 'react';
import {
  PLATFORMS,
  type IgdbStatusResponse,
  type PlatformKey,
  type RatingSystem,
  type Sentiment,
} from '../../shared/types';
import type { NumericRatingFilter } from '../utils/preferences';
import { openExternalReleaseUrl, useReleaseUpdateCheck } from '../utils/updateChecker';
import { PlatformIcon } from './PlatformIcon';

interface HeaderBarProps {
  searchQuery: string;
  onSearchChange: (val: string) => void;
  searchInputRef: RefObject<HTMLInputElement>;
  selectedPlatforms: PlatformKey[];
  onTogglePlatformFilter: (platform: PlatformKey) => void;
  ratingSystem: RatingSystem;
  selectedSentiments: Array<Exclude<Sentiment, null>>;
  onToggleSentimentFilter: (sentiment: Exclude<Sentiment, null>) => void;
  numericRatingFilter: NumericRatingFilter;
  onNumericRatingFilterChange: (filter: NumericRatingFilter) => void;
  rightPanelOpen: boolean;
  onToggleRightPanel: () => void;
  igdbStatus: IgdbStatusResponse | null;
  hasSampleGames: boolean;
  totalGamesCount: number;
  filteredGamesCount: number;
  onClearSamples: () => void;
  onOpenAddModal: () => void;
  onOpenSettingsModal: () => void;
  onResetFilters: () => void;
}

const SENTIMENT_FILTERS: Array<{
  key: Exclude<Sentiment, null>;
  label: string;
  activeClass: string;
  Icon: typeof Heart;
}> = [
  {
    key: 'love',
    label: 'Loved',
    activeClass: 'bg-[#FF2E97]/20 text-[#FF5CAD] border-[#FF2E97]/45',
    Icon: Heart,
  },
  {
    key: 'like',
    label: 'Liked',
    activeClass: 'bg-[#00F0FF]/15 text-[#00F0FF] border-[#00F0FF]/40',
    Icon: ThumbsUp,
  },
  {
    key: 'dislike',
    label: 'Disliked',
    activeClass: 'bg-[#FF9F43]/15 text-[#FFB366] border-[#FF9F43]/40',
    Icon: ThumbsDown,
  },
];

function VaultPlayLogo({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="vp-border" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FF2E97" />
          <stop offset="50%" stopColor="#FF9F43" />
          <stop offset="100%" stopColor="#00F0FF" />
        </linearGradient>
        <linearGradient id="vp-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#240D3A" />
          <stop offset="55%" stopColor="#120922" />
          <stop offset="100%" stopColor="#0B192E" />
        </linearGradient>
        <linearGradient id="vp-pad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FF4DA6" />
          <stop offset="52%" stopColor="#FF9F43" />
          <stop offset="100%" stopColor="#00F0FF" />
        </linearGradient>
      </defs>
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="15"
        fill="url(#vp-bg)"
        stroke="url(#vp-border)"
        strokeWidth="3.5"
      />
      <path
        d="M19.5 22.5h25a9 9 0 0 1 8.8 10.9l-1.7 7.6a5.4 5.4 0 0 1-9.2 2.6l-4.5-4.9h-11.8l-4.5 4.9a5.4 5.4 0 0 1-9.2-2.6l-1.7-7.6a9 9 0 0 1 8.8-10.9Z"
        fill="#1C1033"
        stroke="url(#vp-pad)"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      <path
        d="M19.5 31.5h7.6M23.3 27.7v7.6"
        stroke="#00F0FF"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <circle cx="39.5" cy="29.5" r="2.6" fill="#FF2E97" />
      <circle cx="44.8" cy="33.5" r="2.6" fill="#FFE600" />
    </svg>
  );
}

export function HeaderBar({
  searchQuery,
  onSearchChange,
  searchInputRef,
  selectedPlatforms,
  onTogglePlatformFilter,
  ratingSystem,
  selectedSentiments,
  onToggleSentimentFilter,
  numericRatingFilter,
  onNumericRatingFilterChange,
  rightPanelOpen,
  onToggleRightPanel,
  igdbStatus,
  hasSampleGames,
  totalGamesCount,
  filteredGamesCount,
  onClearSamples,
  onOpenAddModal,
  onOpenSettingsModal,
  onResetFilters,
}: HeaderBarProps) {
  const updateInfo = useReleaseUpdateCheck();

  const statusDot = (() => {
    if (!igdbStatus || igdbStatus.activeProvider === 'cheapshark') {
      return {
        dotClass: 'bg-[#FF9F43] shadow-[0_0_8px_rgba(255,159,67,0.75)]',
        label: 'Fallback',
        title: 'Using zero-config CheapShark fallback — click to configure IGDB',
      };
    }
    if (igdbStatus.connectionState === 'error') {
      return {
        dotClass: 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.75)]',
        label: 'IGDB Error',
        title: igdbStatus.lastError || 'IGDB connection error — click to inspect Settings',
      };
    }
    if (igdbStatus.connectionState === 'connected') {
      return {
        dotClass: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]',
        label: 'IGDB Connected',
        title:
          igdbStatus.credentialSource === 'cloud_function'
            ? 'IGDB v4 connected via Firebase Cloud Function (igdbProxy) — click to open Settings'
            : 'IGDB v4 connected — click to open Settings',
      };
    }
    return {
      dotClass: 'bg-[#00F0FF] shadow-[0_0_8px_rgba(0,240,255,0.8)]',
      label: 'IGDB Ready',
      title:
        igdbStatus.credentialSource === 'cloud_function'
          ? 'IGDB v4 via Firebase Cloud Function (igdbProxy) — click to open Settings'
          : 'IGDB v4 catalog active — click to open Settings',
    };
  })();

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    selectedPlatforms.length > 0 ||
    (ratingSystem === 'reactions'
      ? selectedSentiments.length > 0
      : numericRatingFilter !== 'all');

  const isElectron =
    typeof navigator !== 'undefined' && navigator.userAgent.includes('Electron');

  return (
    <header
      className={`sticky top-0 z-30 shrink-0 border-b border-[#FF2E97]/30 bg-gradient-to-r from-[#190B2E]/95 via-[#130A24]/95 to-[#0D162B]/95 shadow-[0_4px_24px_rgba(255,46,151,0.12)] backdrop-blur-xl${
        isElectron ? '' : ' vp-safe-top'
      }`}
    >
      {isElectron && (
        <div className="electron-drag flex h-8 w-full items-center gap-2 bg-[#160B29] pl-3 pr-[140px] select-none">
          <VaultPlayLogo className="h-[18px] w-[18px] shrink-0" />
          <span className="truncate text-[11px] font-semibold tracking-wide text-slate-200">
            VaultPlay — Personal Video Game Tracker
          </span>
        </div>
      )}
      <div
        aria-hidden="true"
        className="h-[2px] w-full bg-gradient-to-r from-[#FF2E97] via-[#FF9F43] to-[#00F0FF]"
      />
      <div className="mx-auto max-w-[1800px] px-2.5 sm:px-4 py-1.5 sm:py-2">
        <div className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-2 gap-y-1.5">
          {/* Left: Brand + Count (count hidden on mobile) */}
          <div className="flex min-w-0 flex-1 lg:flex-none items-center gap-1.5 sm:gap-2">
            <VaultPlayLogo className="h-7 w-7 sm:h-8 sm:w-8 shrink-0 drop-shadow-[0_0_10px_rgba(255,46,151,0.35)]" />
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="truncate text-sm sm:text-base font-extrabold tracking-tight uppercase bg-gradient-to-r from-[#FF4D9E] via-[#FF9F43] to-[#00F0FF] bg-clip-text text-transparent">
                VaultPlay
              </h1>
              <span className="hidden sm:inline-flex rounded-md border border-white/[0.08] bg-[#130D22] px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                {hasActiveFilters
                  ? `${filteredGamesCount}/${totalGamesCount}`
                  : `${totalGamesCount}`}
              </span>
            </div>
          </div>

          {/* Center (Desktop) / Row 2 (Mobile): Single-Row Search + Platform & Rating Filters */}
          <div className="order-3 lg:order-2 flex w-full lg:w-auto min-w-0 flex-nowrap items-center gap-1 sm:gap-1.5">
            {/* Slim Live Library Search */}
            <div className="relative flex-1 min-w-[68px] sm:flex-none sm:w-44 xl:w-56">
              <Search className="pointer-events-none absolute left-2 sm:left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search..."
                aria-label="Filter library"
                className="h-7 sm:h-8 w-full rounded-lg border border-white/[0.09] bg-[#130D22] pl-7 pr-6 sm:pl-8 sm:pr-8 text-[11px] sm:text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#00F0FF]/60 focus:outline-none focus:ring-1 focus:ring-[#00F0FF]/35"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear library search"
                  className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-white/[0.08] hover:text-slate-200"
                >
                  <X className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                </button>
              ) : (
                <kbd className="hidden sm:inline-block pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-white/10 bg-white/[0.04] px-1 py-0.5 text-[9px] font-medium text-slate-500">
                  /
                </kbd>
              )}
            </div>

            {/* Platform Filter Cluster */}
            <div className="flex shrink-0 flex-nowrap items-center gap-0 sm:gap-0.5 rounded-lg border border-white/[0.08] bg-[#130D22]/90 p-0.5 h-7 sm:h-8">
              {PLATFORMS.map((p) => {
                const active = selectedPlatforms.includes(p.key);
                return (
                  <button
                    key={p.key}
                    type="button"
                    aria-label={`Filter by ${p.label}`}
                    aria-pressed={active}
                    onClick={() => onTogglePlatformFilter(p.key)}
                    className={`inline-flex h-6 w-[22px] sm:w-6 items-center justify-center rounded-md border transition-colors ${
                      active
                        ? 'border-[#00F0FF]/50 bg-[#00F0FF]/15'
                        : 'border-transparent hover:bg-white/[0.06] opacity-70 hover:opacity-100'
                    }`}
                  >
                    <PlatformIcon platform={p.key} size="sm" />
                  </button>
                );
              })}
            </div>

            {/* Rating Filter Cluster (adapts to Reactions / Stars / 10-Point) */}
            {ratingSystem === 'reactions' ? (
              <div className="flex shrink-0 flex-nowrap items-center gap-0 sm:gap-0.5 rounded-lg border border-white/[0.08] bg-[#130D22]/90 p-0.5 h-7 sm:h-8">
                {SENTIMENT_FILTERS.map(({ key, label, activeClass, Icon }) => {
                  const active = selectedSentiments.includes(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      title={`Filter by ${label}`}
                      aria-label={`Filter by ${label}`}
                      aria-pressed={active}
                      onClick={() => onToggleSentimentFilter(key)}
                      className={`inline-flex h-6 w-[22px] sm:w-6 items-center justify-center rounded-md border transition-colors ${
                        active
                          ? activeClass
                          : 'border-transparent text-slate-400 hover:bg-white/[0.06] hover:text-slate-200'
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 ${active && key === 'love' ? 'fill-current' : ''}`} />
                    </button>
                  );
                })}
              </div>
            ) : ratingSystem === 'stars' ? (
              <select
                aria-label="Filter by star rating"
                value={numericRatingFilter}
                onChange={(e) => onNumericRatingFilterChange(e.target.value as NumericRatingFilter)}
                className={`h-7 sm:h-8 shrink-0 rounded-lg border bg-[#130D22]/90 px-1.5 sm:px-2 text-[10.5px] sm:text-xs font-medium [color-scheme:dark] focus:outline-none focus:ring-1 focus:ring-[#00F0FF]/45 cursor-pointer ${
                  numericRatingFilter !== 'all'
                    ? 'border-amber-400/50 text-amber-200'
                    : 'border-white/[0.08] text-slate-300'
                }`}
              >
                <option value="all" className="bg-[#120C21]">All ★</option>
                <option value="5" className="bg-[#120C21]">5 ★</option>
                <option value="4plus" className="bg-[#120C21]">4+ ★</option>
                <option value="3plus" className="bg-[#120C21]">3+ ★</option>
                <option value="rated" className="bg-[#120C21]">Rated</option>
                <option value="unrated" className="bg-[#120C21]">Unrated</option>
              </select>
            ) : (
              <select
                aria-label="Filter by 10-point score"
                value={numericRatingFilter}
                onChange={(e) => onNumericRatingFilterChange(e.target.value as NumericRatingFilter)}
                className={`h-7 sm:h-8 shrink-0 rounded-lg border bg-[#130D22]/90 px-1.5 sm:px-2 text-[10.5px] sm:text-xs font-medium [color-scheme:dark] focus:outline-none focus:ring-1 focus:ring-[#00F0FF]/45 cursor-pointer ${
                  numericRatingFilter !== 'all'
                    ? 'border-[#00F0FF]/50 text-[#9CF7FF]'
                    : 'border-white/[0.08] text-slate-300'
                }`}
              >
                <option value="all" className="bg-[#120C21]">All 10pt</option>
                <option value="9plus" className="bg-[#120C21]">9+/10</option>
                <option value="8plus" className="bg-[#120C21]">8+/10</option>
                <option value="7plus" className="bg-[#120C21]">7+/10</option>
                <option value="rated" className="bg-[#120C21]">Rated</option>
                <option value="unrated" className="bg-[#120C21]">Unrated</option>
              </select>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                title="Reset filters"
                aria-label="Reset filters"
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-[#FF2E97]/30 bg-[#FF2E97]/10 px-1.5 sm:px-2 text-[11px] font-medium text-[#FF7EC0] hover:bg-[#FF2E97]/20 transition-colors"
              >
                <X className="w-3 h-3" />
                <span className="hidden sm:inline">Reset</span>
              </button>
            )}
          </div>

          {/* Right Controls: Clear Sample, Status Dot, Settings, + Add Game */}
          <div className="order-2 lg:order-3 flex shrink-0 flex-nowrap items-center gap-1 sm:gap-1.5">
            {hasSampleGames && (
              <button
                type="button"
                onClick={onClearSamples}
                title="Remove sample starter games"
                className="inline-flex h-7 sm:h-8 items-center gap-1 rounded-lg border border-[#FF2E97]/30 bg-[#FF2E97]/10 px-1.5 sm:px-2 text-[11px] font-semibold text-[#FF7EC0] hover:bg-[#FF2E97]/20 transition-colors"
              >
                <Sparkles className="w-3 h-3 text-[#FF9F43]" />
                <span className="hidden sm:inline">Clear sample</span>
              </button>
            )}

            {/* Subtle GitHub Release Update Indicator (only when a newer release exists) */}
            {updateInfo?.updateAvailable && updateInfo.latestVersion && (
              <>
                <a
                  href={updateInfo.releaseUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => openExternalReleaseUrl(updateInfo.releaseUrl, e)}
                  title={`VaultPlay v${updateInfo.latestVersion} available — tap to download`}
                  aria-label={`VaultPlay v${updateInfo.latestVersion} available — tap to download`}
                  className="inline-flex sm:hidden h-7 w-6 items-center justify-center rounded-lg border border-[#FF9F43]/35 bg-[#130D22] hover:border-[#FF9F43]/60 transition-colors"
                >
                  <span className="h-2 w-2 rounded-full bg-[#FF9F43] shadow-[0_0_8px_rgba(255,159,67,0.85)] animate-pulse" />
                </a>
                <a
                  href={updateInfo.releaseUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => openExternalReleaseUrl(updateInfo.releaseUrl, e)}
                  title={`VaultPlay v${updateInfo.latestVersion} available — click to download`}
                  aria-label={`VaultPlay v${updateInfo.latestVersion} available — click to download`}
                  className="hidden sm:inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#FF9F43]/35 bg-[#FF9F43]/10 px-2.5 text-[11px] font-medium text-[#FFD8A8] hover:border-[#FF9F43]/60 hover:bg-[#FF9F43]/20 transition-colors"
                >
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#FF9F43] shadow-[0_0_8px_rgba(255,159,67,0.85)] animate-pulse" />
                  <span>Update available</span>
                </a>
              </>
            )}

            {/* IGDB Connection Status Dot */}
            <button
              type="button"
              onClick={onOpenSettingsModal}
              title={statusDot.title}
              aria-label={statusDot.title}
              className="inline-flex h-7 sm:h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#130D22] px-2 text-[11px] font-medium text-slate-300 hover:border-[#00F0FF]/40 hover:text-white transition-colors"
            >
              <span className={`h-2 w-2 rounded-full ${statusDot.dotClass}`} />
              <span className="hidden xl:inline">{statusDot.label}</span>
            </button>

            {/* Settings / Backup */}
            <button
              type="button"
              onClick={onOpenSettingsModal}
              title="Settings & Backup"
              aria-label="Settings & Backup"
              className="inline-flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-[#130D22] text-slate-300 hover:border-[#00F0FF]/40 hover:text-white transition-colors"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>

            {/* Desktop-only Right Details/Preview Panel Toggle */}
            <button
              type="button"
              onClick={onToggleRightPanel}
              title={rightPanelOpen ? 'Hide details panel' : 'Show details panel'}
              aria-label={rightPanelOpen ? 'Hide details panel' : 'Show details panel'}
              aria-pressed={rightPanelOpen}
              className={`hidden lg:inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                rightPanelOpen
                  ? 'border-[#00F0FF]/40 bg-[#00F0FF]/12 text-[#9CF7FF] hover:bg-[#00F0FF]/20'
                  : 'border-white/[0.08] bg-[#130D22] text-slate-400 hover:border-[#00F0FF]/40 hover:text-white'
              }`}
            >
              {rightPanelOpen ? (
                <PanelRightClose className="w-3.5 h-3.5" />
              ) : (
                <PanelRightOpen className="w-3.5 h-3.5" />
              )}
            </button>

            {/* + Add Game Sunset Gradient CTA */}
            <button
              type="button"
              onClick={onOpenAddModal}
              className="inline-flex h-7 sm:h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-gradient-to-r from-[#FF2E97] via-[#FF5E7E] to-[#FF9F43] px-2.5 sm:px-3 text-[11px] sm:text-xs font-semibold text-white shadow-[0_0_18px_rgba(255,46,151,0.32)] hover:brightness-110 active:scale-[0.98] transition-all"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>Add Game</span>
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
