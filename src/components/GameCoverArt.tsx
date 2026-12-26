import { useEffect, useMemo, useState } from 'react';
import { generateFallbackCoverDataUri } from '../utils/coverArt';

interface GameCoverArtProps {
  title: string;
  coverUrl: string | null;
  customCoverUrl?: string | null;
  fallbackSrc?: string | null;
  className?: string;
  imgClassName?: string;
}

export function GameCoverArt({
  title,
  coverUrl,
  customCoverUrl = null,
  fallbackSrc = null,
  className = '',
  imgClassName = '',
}: GameCoverArtProps) {
  const generatedUri = useMemo(() => generateFallbackCoverDataUri(title), [title]);

  const candidates = useMemo(() => {
    const list: string[] = [];
    if (customCoverUrl && customCoverUrl.trim()) list.push(customCoverUrl.trim());
    if (coverUrl && coverUrl.trim()) list.push(coverUrl.trim());
    if (fallbackSrc && fallbackSrc.trim()) list.push(fallbackSrc.trim());
    list.push(generatedUri);
    return list;
  }, [customCoverUrl, coverUrl, fallbackSrc, generatedUri]);

  const [stageIndex, setStageIndex] = useState(0);

  useEffect(() => {
    setStageIndex(0);
  }, [customCoverUrl, coverUrl, fallbackSrc, title]);

  const activeSrc = candidates[Math.min(stageIndex, candidates.length - 1)] ?? generatedUri;

  return (
    <div
      className={`relative aspect-[3/4] overflow-hidden bg-[#0E121B] select-none [-webkit-user-select:none] [-webkit-touch-callout:none] ${className}`}
    >
      <img
        src={activeSrc}
        alt={`${title} box art`}
        loading="lazy"
        draggable={false}
        onError={() => {
          setStageIndex((prev) => (prev + 1 < candidates.length ? prev + 1 : prev));
        }}
        className={`h-full w-full object-cover select-none [-webkit-user-select:none] [-webkit-touch-callout:none] ${imgClassName}`}
      />
    </div>
  );
}
