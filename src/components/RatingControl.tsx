import { ChevronDown, Heart, Star, ThumbsDown, ThumbsUp } from 'lucide-react';
import type { RatingSystem, Sentiment } from '../../shared/types';
import { getScoreRatingBadgeClass, getTenPointPillClass } from '../utils/preferences';
import { SentimentToggle } from './SentimentToggle';

const ACTIVE_SENTIMENT_META: Record<
  Exclude<Sentiment, null>,
  { label: string; badgeClass: string; Icon: typeof Heart; filled?: boolean }
> = {
  love: {
    label: 'Love',
    badgeClass: 'bg-[#FF2E97]/20 text-[#FF5CAD] border-[#FF2E97]/45',
    Icon: Heart,
    filled: true,
  },
  like: {
    label: 'Like',
    badgeClass: 'bg-[#00F0FF]/15 text-[#00F0FF] border-[#00F0FF]/40',
    Icon: ThumbsUp,
  },
  dislike: {
    label: 'Dislike',
    badgeClass: 'bg-[#FF9F43]/15 text-[#FFB366] border-[#FF9F43]/40',
    Icon: ThumbsDown,
  },
};

interface ActiveRatingBadgeProps {
  ratingSystem: RatingSystem;
  sentiment: Sentiment;
  starRating?: number | null;
  scoreRating?: number | null;
  onToggleSentiment?: (sentiment: Exclude<Sentiment, null>) => void;
  onSetStarRating?: (stars: number | null) => void;
  onSetScoreRating?: (score: number | null) => void;
  interactive?: boolean;
}

/**
 * Compact active-only rating indicator for list rows and 3:4 cover cards.
 * Renders nothing when unrated in the active rating system.
 */
export function ActiveRatingBadge({
  ratingSystem,
  sentiment,
  starRating,
  scoreRating,
  onToggleSentiment,
  onSetStarRating,
  onSetScoreRating,
  interactive = true,
}: ActiveRatingBadgeProps) {
  if (ratingSystem === 'reactions') {
    if (!sentiment) return null;
    const meta = ACTIVE_SENTIMENT_META[sentiment];
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (interactive) onToggleSentiment?.(sentiment);
        }}
        onPointerDown={(e) => e.stopPropagation()}
        aria-label={`${meta.label} (tap to clear)`}
        title={`${meta.label} (click to clear)`}
        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${meta.badgeClass}`}
      >
        <meta.Icon className={`w-3 h-3 ${meta.filled ? 'fill-current' : ''}`} />
      </button>
    );
  }

  if (ratingSystem === 'stars') {
    if (typeof starRating !== 'number' || starRating < 1) return null;
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (interactive) onSetStarRating?.(null);
        }}
        onPointerDown={(e) => e.stopPropagation()}
        aria-label={`Rated ${starRating} out of 5 stars (tap to clear)`}
        title={`${starRating} / 5 stars (click to clear)`}
        className="inline-flex h-5 shrink-0 items-center gap-0.5 rounded-md border border-amber-400/50 bg-amber-500/20 px-1.5 text-[10px] font-bold text-amber-200 tabular-nums transition-colors hover:bg-amber-500/30"
      >
        <Star className="w-2.5 h-2.5 fill-amber-300 text-amber-300" />
        <span>{starRating}</span>
      </button>
    );
  }

  if (typeof scoreRating !== 'number' || scoreRating < 1) return null;
  const badgeClass = getScoreRatingBadgeClass(scoreRating);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (interactive) onSetScoreRating?.(null);
      }}
      onPointerDown={(e) => e.stopPropagation()}
      aria-label={`Scored ${scoreRating} out of 10 (tap to clear)`}
      title={`${scoreRating} / 10 (click to clear)`}
      className={`inline-flex h-5 shrink-0 items-center rounded-md border px-1.5 text-[10px] font-bold tabular-nums transition-colors hover:brightness-110 ${badgeClass}`}
    >
      {scoreRating}/10
    </button>
  );
}

interface RatingSelectorProps {
  ratingSystem: RatingSystem;
  sentiment: Sentiment;
  starRating?: number | null;
  scoreRating?: number | null;
  variant: 'form' | 'inline-bar' | 'menu';
  inlineBarSize?: 'sm' | 'md';
  onToggleSentiment: (sentiment: Exclude<Sentiment, null>) => void;
  onSetStarRating: (stars: number | null) => void;
  onSetScoreRating: (score: number | null) => void;
  onSelectComplete?: () => void;
}

const MENU_REACTIONS: Array<{
  value: Exclude<Sentiment, null>;
  label: string;
  activeClass: string;
  Icon: typeof Heart;
}> = [
  {
    value: 'love',
    label: 'Love',
    activeClass: 'border-[#FF2E97]/55 bg-[#FF2E97]/20 text-[#FF5CAD]',
    Icon: Heart,
  },
  {
    value: 'like',
    label: 'Like',
    activeClass: 'border-[#00F0FF]/50 bg-[#00F0FF]/15 text-[#00F0FF]',
    Icon: ThumbsUp,
  },
  {
    value: 'dislike',
    label: 'Dislike',
    activeClass: 'border-[#FF9F43]/50 bg-[#FF9F43]/15 text-[#FFB366]',
    Icon: ThumbsDown,
  },
];

/**
 * Interactive rating editor adapting to `Reactions`, `Stars` (1–5), or `10-Point` (1–10).
 * Each rating system persists to its own field so switching modes never wipes data.
 */
export function RatingSelector({
  ratingSystem,
  sentiment,
  starRating,
  scoreRating,
  variant,
  inlineBarSize = 'sm',
  onToggleSentiment,
  onSetStarRating,
  onSetScoreRating,
  onSelectComplete,
}: RatingSelectorProps) {
  if (ratingSystem === 'reactions') {
    if (variant === 'menu') {
      return (
        <div className="grid grid-cols-3 gap-1 px-1 pb-1">
          {MENU_REACTIONS.map(({ value, label, activeClass, Icon }) => {
            const isActive = sentiment === value;
            return (
              <button
                key={value}
                type="button"
                role="menuitemradio"
                aria-checked={isActive}
                title={isActive ? `Clear ${label}` : label}
                onClick={() => {
                  onToggleSentiment(value);
                  onSelectComplete?.();
                }}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-lg border py-1.5 text-[10px] font-medium transition-colors ${
                  isActive
                    ? activeClass
                    : 'border-white/[0.06] bg-white/[0.03] text-slate-400 hover:bg-white/[0.08] hover:text-slate-100'
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 ${
                    isActive && value === 'love' ? 'fill-current' : ''
                  }`}
                />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      );
    }

    return (
      <SentimentToggle
        sentiment={sentiment}
        onToggle={onToggleSentiment}
        compact={variant === 'inline-bar'}
      />
    );
  }

  if (ratingSystem === 'stars') {
    const activeValue = typeof starRating === 'number' ? starRating : 0;
    const isCompact = variant === 'inline-bar';
    return (
      <div
        className={`inline-flex items-center ${
          variant === 'menu' ? 'w-full justify-between px-1.5 pb-1' : 'gap-0.5'
        }`}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {[1, 2, 3, 4, 5].map((star) => {
          const filled = star <= activeValue;
          const isExact = star === activeValue;
          return (
            <button
              key={star}
              type="button"
              role={variant === 'menu' ? 'menuitemradio' : undefined}
              aria-checked={variant === 'menu' ? isExact : undefined}
              aria-pressed={variant !== 'menu' ? isExact : undefined}
              aria-label={isExact ? `Clear ${star}-star rating` : `Rate ${star} out of 5 stars`}
              title={isExact ? `${star} ★ (click to clear)` : `${star} ★`}
              onClick={(e) => {
                e.stopPropagation();
                onSetStarRating(isExact ? null : star);
                onSelectComplete?.();
              }}
              className={`inline-flex items-center justify-center rounded-md border transition-colors ${
                isCompact ? 'h-5 w-5' : variant === 'menu' ? 'h-7 flex-1' : 'h-7 w-7'
              } ${
                filled
                  ? 'border-amber-400/45 bg-amber-500/15 text-amber-300'
                  : 'border-transparent text-slate-500 hover:bg-white/[0.06] hover:text-amber-200'
              }`}
            >
              <Star className={`${isCompact ? 'w-3 h-3' : 'w-3.5 h-3.5'} ${filled ? 'fill-amber-300' : ''}`} />
            </button>
          );
        })}
      </div>
    );
  }

  // 10-Point mode
  const activeScore = typeof scoreRating === 'number' ? scoreRating : null;

  if (variant === 'inline-bar') {
    const pillColorClass = getTenPointPillClass(activeScore);
    return (
      <div
        className="relative inline-flex shrink-0 items-center"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <select
          aria-label="10-point rating"
          title={activeScore !== null ? `Scored ${activeScore}/10` : 'Set 10-point score'}
          value={activeScore ?? ''}
          onChange={(e) => {
            const val = e.target.value;
            onSetScoreRating(val ? Number(val) : null);
          }}
          className={`appearance-none border text-center font-bold tabular-nums transition-all [color-scheme:dark] focus:outline-none focus:ring-1 focus:ring-[#00F0FF] cursor-pointer ${
            inlineBarSize === 'md'
              ? 'h-7 w-[66px] rounded-lg pl-2 pr-4 text-[11px]'
              : 'h-[22px] w-[58px] rounded-md pl-1.5 pr-4 text-[10.5px]'
          } ${pillColorClass}`}
        >
          <option
            value=""
            className="bg-[#120C21] text-slate-400"
            style={{ backgroundColor: '#120C21', color: '#94A3B8' }}
          >
            —/10
          </option>
          {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => (
            <option
              key={n}
              value={n}
              className="bg-[#120C21] text-slate-100"
              style={{ backgroundColor: '#120C21', color: '#F1F5F9' }}
            >
              {n}/10
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute right-1 top-1/2 h-2.5 w-2.5 -translate-y-1/2 opacity-75"
        />
      </div>
    );
  }

  return (
    <div
      className={`grid grid-cols-5 gap-1 ${variant === 'menu' ? 'px-1 pb-1' : 'max-w-[230px]'}`}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((score) => {
        const isActive = activeScore === score;
        return (
          <button
            key={score}
            type="button"
            role={variant === 'menu' ? 'menuitemradio' : undefined}
            aria-checked={variant === 'menu' ? isActive : undefined}
            aria-pressed={variant !== 'menu' ? isActive : undefined}
            aria-label={isActive ? `Clear score ${score}` : `Score ${score} out of 10`}
            title={isActive ? `${score}/10 (click to clear)` : `${score}/10`}
            onClick={(e) => {
              e.stopPropagation();
              onSetScoreRating(isActive ? null : score);
              onSelectComplete?.();
            }}
            className={`inline-flex h-6 items-center justify-center rounded-md border text-[11px] font-bold tabular-nums transition-colors ${
              isActive
                ? getScoreRatingBadgeClass(score)
                : 'border-white/[0.08] bg-white/[0.03] text-slate-400 hover:bg-white/[0.09] hover:text-slate-100'
            }`}
          >
            {score}
          </button>
        );
      })}
    </div>
  );
}
