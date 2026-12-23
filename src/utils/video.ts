export type ParsedVideoSource =
  | { type: 'youtube'; embedUrl: string; videoId: string }
  | { type: 'direct'; url: string }
  | null;

const BARE_YT_ID = /^[A-Za-z0-9_-]{11}$/;

function extractYouTubeId(raw: string): string | null {
  if (BARE_YT_ID.test(raw)) return raw;

  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();

    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1).split('/')[0];
      return BARE_YT_ID.test(id) ? id : null;
    }

    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      const vParam = parsed.searchParams.get('v');
      if (vParam && BARE_YT_ID.test(vParam)) return vParam;

      const parts = parsed.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') && parts[1]) {
        return BARE_YT_ID.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Parses a YouTube URL/ID or direct MP4/WebM trailer URL into a muted autoplay-ready video source.
 */
export function parseVideoSource(raw?: string | null): ParsedVideoSource {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;

  const ytId = extractYouTubeId(trimmed);
  if (ytId) {
    return {
      type: 'youtube',
      videoId: ytId,
      embedUrl: `https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&mute=1&controls=0&modestbranding=1&rel=0&iv_load_policy=3&playsinline=1&enablejsapi=1`,
    };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      const lower = parsed.pathname.toLowerCase();
      if (
        lower.endsWith('.mp4') ||
        lower.endsWith('.webm') ||
        lower.endsWith('.ogg') ||
        parsed.hostname.includes('steamstatic.com') ||
        parsed.hostname.includes('akamaihd.net')
      ) {
        return {
          type: 'direct',
          url: trimmed,
        };
      }
    }
  } catch {
    return null;
  }

  return null;
}
