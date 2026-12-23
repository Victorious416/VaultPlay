import {
  Heart,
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
  type Sentiment,
} from '../../shared/types';
import { PlatformIcon } from './PlatformIcon';

interface HeaderBarProps {
  searchQuery: string;
  onSearchChange: (val: string) => void;
  searchInputRef: RefObject<HTMLInputElement>;
  selectedPlatforms: PlatformKey[];
  onTogglePlatformFilter: (platform: PlatformKey) => void;
  selectedSentiments: Array<Exclude<Sentiment, null>>;
  onToggleSentimentFilter: (sentiment: Exclude<Sentiment, null>) => void;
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
  selectedSentiments,
  onToggleSentimentFilter,
  igdbStatus,
  hasSampleGames,
  totalGamesCount,
  filteredGamesCount,
  onClearSamples,
  onOpenAddModal,
  onOpenSettingsModal,
  onResetFilters,
}: HeaderBarProps) {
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
    return {
      dotClass: 'bg-[#00F0FF] shadow-[0_0_8px_rgba(0,240,255,0.8)]',
      label: igdbStatus.connectionState === 'connected' ? 'IGDB Live' : 'IGDB Ready',
      title: 'IGDB v4 catalog active — click to open Settings',
    };
  })();

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    selectedPlatforms.length > 0 ||
    selectedSentiments.length > 0;

  const isElectron =
    typeof navigator !== 'undefined' && navigator.userAgent.includes('Electron');

  return (
    <header className="sticky top-0 z-30 shrink-0 border-b border-[#FF2E97]/30 bg-gradient-to-r from-[#190B2E]/95 via-[#130A24]/95 to-[#0D162B]/95 shadow-[0_4px_24px_rgba(255,46,151,0.12)] backdrop-blur-xl">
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
      <div className="mx-auto max-w-[1800px] px-3 sm:px-4 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Left: Brand + Count */}
          <div className="flex items-center gap-2 shrink-0">
            <VaultPlayLogo className="h-8 w-8 shrink-0 drop-shadow-[0_0_10px_rgba(255,46,151,0.35)]" />
            <div className="flex items-center gap-2">
              <h1 className="text-sm sm:text-base font-extrabold tracking-tight uppercase bg-gradient-to-r from-[#FF4D9E] via-[#FF9F43] to-[#00F0FF] bg-clip-text text-transparent">
                VaultPlay
              </h1>
              <span className="rounded-md border border-white/[0.08] bg-[#130D22] px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                {hasActiveFilters
                  ? `${filteredGamesCount}/${totalGamesCount}`
                  : `${totalGamesCount}`}
              </span>
            </div>
          </div>

          {/* Center: Search + Compact Platform & Vibe Filters */}
          <div className="order-3 lg:order-2 flex w-full lg:w-auto flex-wrap items-center gap-1.5">
            {/* Slim Live Library Search */}
            <div className="relative flex-1 min-w-[150px] sm:flex-none sm:w-44 xl:w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Filter library..."
                aria-label="Filter library"
                className="h-8 w-full rounded-lg border border-white/[0.09] bg-[#130D22] pl-8 pr-8 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#00F0FF]/60 focus:outline-none focus:ring-1 focus:ring-[#00F0FF]/35"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear library search"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-white/[0.08] hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-white/10 bg-white/[0.04] px-1 py-0.5 text-[9px] font-medium text-slate-500">
                  /
                </kbd>
              )}
            </div>

            {/* Platform Filter Cluster */}
            <div className="flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#130D22]/90 p-0.5 h-8">
              {PLATFORMS.map((p) => {
                const active = selectedPlatforms.includes(p.key);
                return (
                  <button
                    key={p.key}
                    type="button"
                    aria-label={`Filter by ${p.label}`}
                    aria-pressed={active}
                    onClick={() => onTogglePlatformFilter(p.key)}
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-md border transition-colors ${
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

            {/* Vibe Filter Cluster */}
            <div className="flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#130D22]/90 p-0.5 h-8">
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
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-md border transition-colors ${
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

            {hasActiveFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                title="Reset filters"
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#FF2E97]/30 bg-[#FF2E97]/10 px-2 text-[11px] font-medium text-[#FF7EC0] hover:bg-[#FF2E97]/20 transition-colors"
              >
                <X className="w-3 h-3" />
                <span>Reset</span>
              </button>
            )}
          </div>

          {/* Right Controls: Clear Sample, View Toggle, Status Dot, Settings, + Add */}
          <div className="order-2 lg:order-3 flex items-center gap-1.5 shrink-0">
            {hasSampleGames && (
              <button
                type="button"
                onClick={onClearSamples}
                title="Remove sample starter games"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#FF2E97]/30 bg-[#FF2E97]/10 px-2 text-[11px] font-semibold text-[#FF7EC0] hover:bg-[#FF2E97]/20 transition-colors"
              >
                <Sparkles className="w-3 h-3 text-[#FF9F43]" />
                <span className="hidden sm:inline">Clear sample</span>
              </button>
            )}

            {/* IGDB Connection Status Dot */}
            <button
              type="button"
              onClick={onOpenSettingsModal}
              title={statusDot.title}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#130D22] px-2 text-[11px] font-medium text-slate-300 hover:border-[#00F0FF]/40 hover:text-white transition-colors"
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
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-[#130D22] text-slate-300 hover:border-[#00F0FF]/40 hover:text-white transition-colors"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>

            {/* + Add Game Sunset Gradient CTA */}
            <button
              type="button"
              onClick={onOpenAddModal}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-gradient-to-r from-[#FF2E97] via-[#FF5E7E] to-[#FF9F43] px-3 text-xs font-semibold text-white shadow-[0_0_18px_rgba(255,46,151,0.32)] hover:brightness-110 active:scale-[0.98] transition-all"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Game</span>
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
