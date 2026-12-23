import { PLATFORMS, type PlatformKey } from '../shared/types.js';

export interface RawPlatform {
  id?: number;
  name?: string;
  abbreviation?: string;
}

const CANONICAL_ORDER: PlatformKey[] = PLATFORMS.map((p) => p.key);

/**
 * Normalizes raw IGDB or external platform entries into the app's canonical PlatformKey list.
 */
export function normalizePlatforms(rawPlatforms?: RawPlatform[]): PlatformKey[] {
  if (!Array.isArray(rawPlatforms) || rawPlatforms.length === 0) {
    return [];
  }

  const matched = new Set<PlatformKey>();

  for (const entry of rawPlatforms) {
    const combined = `${entry.name ?? ''} ${entry.abbreviation ?? ''}`.trim();
    if (!combined) continue;

    if (/steam\s*deck|steamos/i.test(combined)) {
      matched.add('steam_deck');
    }
    if (/playstation|\bps[1-5xvp]\b|psvita|psp/i.test(combined)) {
      matched.add('playstation');
    }
    if (/xbox|\bxone\b|\bxsx\b|\bx360\b|series\s*[xs]/i.test(combined)) {
      matched.add('xbox');
    }
    if (/switch|\bnsw\b/i.test(combined)) {
      matched.add('switch');
    }
    if (/\bios\b|android|iphone|ipad|mobile|windows phone/i.test(combined)) {
      matched.add('mobile');
    }
    if (/\bpc\b|windows|linux|\bmac\b|macos|\bdos\b|steam(?!\s*deck|\s*os)/i.test(combined)) {
      matched.add('pc');
    }
  }

  return CANONICAL_ORDER.filter((key) => matched.has(key));
}
