import { Heart, ThumbsDown, ThumbsUp } from 'lucide-react';
import type { Sentiment } from '../../shared/types';

interface SentimentToggleProps {
  sentiment: Sentiment;
  onToggle: (value: Exclude<Sentiment, null>) => void;
  compact?: boolean;
}

const ITEMS: Array<{
  value: Exclude<Sentiment, null>;
  label: string;
  activeClass: string;
  Icon: typeof Heart;
}> = [
  {
    value: 'love',
    label: 'Love',
    activeClass: 'bg-[#FF2E97]/20 text-[#FF5CAD] border-[#FF2E97]/45',
    Icon: Heart,
  },
  {
    value: 'like',
    label: 'Like',
    activeClass: 'bg-[#00F0FF]/15 text-[#00F0FF] border-[#00F0FF]/40',
    Icon: ThumbsUp,
  },
  {
    value: 'dislike',
    label: 'Dislike',
    activeClass: 'bg-[#FF9F43]/15 text-[#FFB366] border-[#FF9F43]/40',
    Icon: ThumbsDown,
  },
];

export function SentimentToggle({
  sentiment,
  onToggle,
  compact = false,
}: SentimentToggleProps) {
  return (
    <div
      className="inline-flex items-center gap-0.5"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {ITEMS.map(({ value, label, activeClass, Icon }) => {
        const isActive = sentiment === value;
        return (
          <button
            key={value}
            type="button"
            title={isActive ? `${label} (click to clear)` : label}
            aria-label={label}
            aria-pressed={isActive}
            onClick={(e) => {
              e.stopPropagation();
              onToggle(value);
            }}
            className={`inline-flex items-center justify-center rounded-md border transition-colors ${
              compact ? 'h-5 w-5' : 'h-7 w-7'
            } ${
              isActive
                ? activeClass
                : 'border-transparent text-slate-500 hover:text-slate-200 hover:bg-white/[0.06]'
            }`}
          >
            <Icon
              className={`${compact ? 'w-3 h-3' : 'w-4 h-4'} ${
                isActive && value === 'love' ? 'fill-current' : ''
              }`}
            />
          </button>
        );
      })}
    </div>
  );
}
