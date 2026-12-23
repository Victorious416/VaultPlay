const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function isFutureRelease(
  firstReleaseTimestamp: number | null,
  releaseDateHuman: string | null,
  nowMs = Date.now()
): boolean {
  if (firstReleaseTimestamp !== null && Number.isFinite(firstReleaseTimestamp)) {
    return firstReleaseTimestamp > nowMs;
  }

  if (releaseDateHuman) {
    const trimmed = releaseDateHuman.trim();
    if (/\btba\b|\btbd\b|coming soon/i.test(trimmed)) {
      return true;
    }
    const yearMatch = trimmed.match(/\b(20\d{2})\b/);
    if (yearMatch) {
      const year = Number(yearMatch[1]);
      const currentYear = new Date(nowMs).getUTCFullYear();
      if (year > currentYear) return true;
    }
  }

  return false;
}

export function formatReleaseDatePill(
  firstReleaseTimestamp: number | null,
  releaseDateHuman: string | null
): string {
  if (releaseDateHuman && releaseDateHuman.trim()) {
    return releaseDateHuman.trim();
  }
  if (firstReleaseTimestamp !== null && Number.isFinite(firstReleaseTimestamp)) {
    const date = new Date(firstReleaseTimestamp);
    return `${MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
  }
  return 'TBA';
}
