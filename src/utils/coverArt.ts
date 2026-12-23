function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const PALETTES = [
  { bgTop: '#0E1F2E', accent: '#00F0FF' },
  { bgTop: '#2B1028', accent: '#FF2E97' },
  { bgTop: '#2D1B12', accent: '#FF9F43' },
  { bgTop: '#211234', accent: '#B967FF' },
  { bgTop: '#1A132B', accent: '#8A7CA8' },
];

function hashTitle(title: string): number {
  let hash = 0;
  for (let i = 0; i < title.length; i += 1) {
    hash = (hash * 31 + title.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function wrapTitle(title: string, maxCharsPerLine = 15, maxLines = 3): string[] {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['Untitled'];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxCharsPerLine) {
      current = next;
    } else {
      if (current) lines.push(current);
      current = word.length > maxCharsPerLine ? `${word.slice(0, maxCharsPerLine - 1)}…` : word;
    }
    if (lines.length === maxLines) break;
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

/**
 * Generates a deterministic sleek dark obsidian 3:4 SVG box-art data URI fallback.
 */
export function generateFallbackCoverDataUri(title: string): string {
  const cleanTitle = title.trim() || 'Untitled Game';
  const palette = PALETTES[hashTitle(cleanTitle) % PALETTES.length];
  const lines = wrapTitle(cleanTitle);
  const startY = 278 - (lines.length - 1) * 14;

  const textElements = lines
    .map(
      (line, i) =>
        `<text x="24" y="${startY + i * 26}" fill="#F8FAFC" font-family="Inter,system-ui,sans-serif" font-size="20" font-weight="700" letter-spacing="-0.3">${escapeXml(line)}</text>`
    )
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400" width="300" height="400">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0.8" y2="1">
      <stop offset="0%" stop-color="${palette.bgTop}"/>
      <stop offset="100%" stop-color="#090612"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="32%" r="55%">
      <stop offset="0%" stop-color="${palette.accent}" stop-opacity="0.24"/>
      <stop offset="100%" stop-color="#090612" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="300" height="400" fill="url(#bg)"/>
  <rect width="300" height="400" fill="url(#glow)"/>
  <rect x="12" y="12" width="276" height="376" rx="12" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="1"/>
  <circle cx="150" cy="136" r="46" fill="${palette.accent}" opacity="0.12"/>
  <path d="M123 128h54a18 18 0 0 1 17.6 21.6l-3.2 14.4a10 10 0 0 1-17.2 4.8l-9.2-10h-30l-9.2 10a10 10 0 0 1-17.2-4.8l-3.2-14.4A18 18 0 0 1 123 128Z" fill="none" stroke="${palette.accent}" stroke-width="3"/>
  <path d="M126 142h12M132 136v12" stroke="#E2E8F0" stroke-width="2.5" stroke-linecap="round"/>
  <circle cx="166" cy="140" r="3" fill="${palette.accent}"/>
  <circle cx="174" cy="146" r="3" fill="#E2E8F0"/>
  ${textElements}
  <rect x="24" y="356" width="40" height="3" rx="1.5" fill="${palette.accent}"/>
</svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
