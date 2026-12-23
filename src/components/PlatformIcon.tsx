import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PlatformKey } from '../../shared/types';
import { PLATFORMS } from '../../shared/types';

const PLATFORM_META: Record<PlatformKey, { label: string; colorClass: string }> = {
  playstation: { label: 'PlayStation', colorClass: 'text-sky-300' },
  xbox: { label: 'Xbox', colorClass: 'text-emerald-300' },
  switch: { label: 'Nintendo Switch', colorClass: 'text-[#FF4D9E]' },
  pc: { label: 'PC / Steam', colorClass: 'text-[#00F0FF]' },
  steam_deck: { label: 'Steam Deck', colorClass: 'text-[#B967FF]' },
  mobile: { label: 'Mobile', colorClass: 'text-[#FF9F43]' },
};

export function getPlatformLabel(platform: PlatformKey): string {
  return PLATFORM_META[platform]?.label ?? PLATFORMS.find((p) => p.key === platform)?.label ?? platform;
}

interface PlatformSvgProps {
  platform: PlatformKey;
  className?: string;
}

export function PlatformSvg({ platform, className = 'w-4 h-4' }: PlatformSvgProps) {
  switch (platform) {
    case 'playstation':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path
            d="M10.2 4.2v15.2l3.1 1.1V8.4c0-1.1.5-1.6 1.3-1.3.9.3 1.3 1 1.3 2.1v4.4c2.4 1.2 4.3.1 4.3-2.9 0-3-1.2-4.6-4.5-5.7-1.6-.6-3.7-1-5.5-.8Z"
            fill="currentColor"
          />
          <path
            d="M10.2 14.9 4.5 17c-1.5.6-1.8 1.7-.4 2.3 1.3.6 3.5.5 5.1-.1l1-.4v-2l-1.5.6c-.9.3-1.9.3-2.4 0-.4-.2-.2-.6.6-.9l3.3-1.2v-.4Z"
            fill="currentColor"
            opacity="0.88"
          />
          <path
            d="m14.1 16.5 4.8-1.8c1.4-.5 2.7-.2 3 .6.3.9-.7 1.8-2.2 2.4l-5.6 2v-2l3.8-1.4c.7-.3 1-.6.8-.9-.2-.3-.8-.3-1.6 0l-3 1.1v-1Z"
            fill="currentColor"
            opacity="0.88"
          />
        </svg>
      );
    case 'xbox':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="9.2" stroke="currentColor" strokeWidth="1.9" />
          <path
            d="M6.7 6.8c2.1.6 4 2.2 5.3 4 1.3-1.8 3.2-3.4 5.3-4"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <path
            d="M6.4 17.4c1.3-2.5 3.3-4.6 5.6-6.2 2.3 1.6 4.3 3.7 5.6 6.2"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'switch':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path
            d="M10.8 4H8.2A4.2 4.2 0 0 0 4 8.2v7.6A4.2 4.2 0 0 0 8.2 20h2.6V4Z"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <circle cx="7.6" cy="9.2" r="1.4" fill="currentColor" />
          <path
            d="M13.2 4h2.6A4.2 4.2 0 0 1 20 8.2v7.6a4.2 4.2 0 0 1-4.2 4.2h-2.6V4Z"
            fill="currentColor"
            opacity="0.92"
          />
          <circle cx="16.4" cy="14.2" r="1.5" fill="#090612" />
        </svg>
      );
    case 'pc':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="3" y="4" width="18" height="12.5" rx="2" stroke="currentColor" strokeWidth="1.8" />
          <path d="M8.5 20h7M12 16.5V20" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M7.5 10.2h9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity="0.65" />
        </svg>
      );
    case 'steam_deck':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="2.2" y="6.2" width="19.6" height="11.6" rx="3.5" stroke="currentColor" strokeWidth="1.8" />
          <rect x="7" y="8.6" width="10" height="6.8" rx="1" fill="currentColor" opacity="0.22" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="4.8" cy="11" r="1" fill="currentColor" />
          <circle cx="19.2" cy="11" r="1" fill="currentColor" />
          <path d="M4.3 13.8h1.1M18.6 13.8h1.1" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'mobile':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="6.5" y="2.8" width="11" height="18.4" rx="2.4" stroke="currentColor" strokeWidth="1.8" />
          <path d="M10.5 5.6h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.7" />
          <circle cx="12" cy="18.1" r="0.95" fill="currentColor" />
        </svg>
      );
  }
}

interface PlatformIconProps {
  platform: PlatformKey;
  size?: 'sm' | 'md';
  showTooltip?: boolean;
  className?: string;
}

export function PlatformIcon({
  platform,
  size = 'sm',
  showTooltip = true,
  className = '',
}: PlatformIconProps) {
  const meta = PLATFORM_META[platform];
  const sizeClass = size === 'md' ? 'w-[18px] h-[18px]' : 'w-3.5 h-3.5';
  const spanRef = useRef<HTMLSpanElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  const handleMouseEnter = () => {
    if (!showTooltip || !spanRef.current) return;
    const rect = spanRef.current.getBoundingClientRect();
    setCoords({
      top: Math.max(8, rect.top - 6),
      left: Math.min(window.innerWidth - 52, Math.max(52, rect.left + rect.width / 2)),
    });
  };

  const handleMouseLeave = () => {
    setCoords(null);
  };

  return (
    <span
      ref={spanRef}
      title={meta.label}
      aria-label={meta.label}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={`relative inline-flex items-center justify-center ${meta.colorClass} ${className}`}
    >
      <PlatformSvg platform={platform} className={sizeClass} />
      {showTooltip &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <span
            role="tooltip"
            style={{
              top: coords.top,
              left: coords.left,
              transform: 'translate(-50%, -100%)',
            }}
            className="pointer-events-none fixed z-[80] whitespace-nowrap rounded-md border border-[#FF2E97]/30 bg-[#120C21] px-2 py-0.5 text-[11px] font-medium text-slate-100 shadow-xl"
          >
            {meta.label}
          </span>,
          document.body
        )}
    </span>
  );
}
