import type { GameItem, LibraryState } from '../shared/types.js';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildPosterDataUri(opts: {
  titleLines: string[];
  subtitle: string;
  bgTop: string;
  bgBottom: string;
  accent: string;
  motif: 'flame' | 'crown' | 'wolf' | 'triforce' | 'orbit';
}): string {
  const { titleLines, subtitle, bgTop, bgBottom, accent, motif } = opts;

  let motifSvg = '';
  if (motif === 'flame') {
    motifSvg = `
      <circle cx="150" cy="145" r="56" fill="${accent}" opacity="0.14"/>
      <path d="M150 92c16 26 32 42 32 66a32 32 0 1 1-64 0c0-18 11-34 21-46 2 10 8 15 13 15 6 0 4-16-2-35z" fill="none" stroke="${accent}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M150 132c9 12 15 22 15 32a15 15 0 1 1-30 0c0-11 7-21 15-32z" fill="${accent}" opacity="0.45"/>
    `;
  } else if (motif === 'crown') {
    motifSvg = `
      <circle cx="150" cy="145" r="58" fill="${accent}" opacity="0.14"/>
      <path d="M102 170l12-46 36 24 36-24 12 46H102z" fill="none" stroke="${accent}" stroke-width="3.5" stroke-linejoin="round"/>
      <circle cx="114" cy="116" r="4" fill="${accent}"/>
      <circle cx="150" cy="108" r="5" fill="${accent}"/>
      <circle cx="186" cy="116" r="4" fill="${accent}"/>
      <line x1="106" y1="184" x2="194" y2="184" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>
    `;
  } else if (motif === 'wolf') {
    motifSvg = `
      <circle cx="150" cy="145" r="58" fill="${accent}" opacity="0.14"/>
      <polygon points="150,96 190,145 150,194 110,145" fill="none" stroke="${accent}" stroke-width="3"/>
      <polygon points="150,112 174,145 150,178 126,145" fill="${accent}" opacity="0.24"/>
      <circle cx="139" cy="142" r="3" fill="${accent}"/>
      <circle cx="161" cy="142" r="3" fill="${accent}"/>
    `;
  } else if (motif === 'triforce') {
    motifSvg = `
      <circle cx="150" cy="145" r="58" fill="${accent}" opacity="0.14"/>
      <polygon points="150,100 172,138 128,138" fill="${accent}" opacity="0.85"/>
      <polygon points="128,138 150,176 106,176" fill="${accent}" opacity="0.65"/>
      <polygon points="172,138 194,176 150,176" fill="${accent}" opacity="0.65"/>
    `;
  } else {
    motifSvg = `
      <circle cx="150" cy="145" r="58" fill="${accent}" opacity="0.14"/>
      <circle cx="150" cy="145" r="22" fill="none" stroke="${accent}" stroke-width="3"/>
      <ellipse cx="150" cy="145" rx="56" ry="20" transform="rotate(-24 150 145)" fill="none" stroke="${accent}" stroke-width="2.5" opacity="0.8"/>
      <circle cx="196" cy="126" r="4.5" fill="${accent}"/>
    `;
  }

  const titleSvg = titleLines
    .map(
      (line, idx) =>
        `<text x="24" y="${290 + idx * 28}" fill="#F8FAFC" font-family="Inter,system-ui,sans-serif" font-size="22" font-weight="700" letter-spacing="-0.4">${escapeXml(line)}</text>`
    )
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400" width="300" height="400">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0.8" y2="1">
      <stop offset="0%" stop-color="${bgTop}"/>
      <stop offset="100%" stop-color="${bgBottom}"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="35%" r="55%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="${bgBottom}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="300" height="400" fill="url(#bg)"/>
  <rect width="300" height="400" fill="url(#glow)"/>
  <rect x="12" y="12" width="276" height="376" rx="12" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="1"/>
  ${motifSvg}
  <text x="24" y="256" fill="${accent}" font-family="Inter,system-ui,sans-serif" font-size="11" font-weight="600" letter-spacing="2.2">${escapeXml(subtitle.toUpperCase())}</text>
  ${titleSvg}
  <rect x="24" y="360" width="44" height="3" rx="1.5" fill="${accent}"/>
</svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function createSeedGames(nowIso = new Date().toISOString()): GameItem[] {
  return [
    {
      id: 'seed-hades-ii',
      title: 'Hades II',
      status: 'now_playing',
      order: 0,
      platforms: ['pc', 'steam_deck'],
      supportedPlatforms: ['pc', 'steam_deck', 'switch', 'playstation'],
      coverUrl: buildPosterDataUri({
        titleLines: ['Hades II'],
        subtitle: 'Roguelike Action',
        bgTop: '#0E2433',
        bgBottom: '#090612',
        accent: '#00F0FF',
        motif: 'flame',
      }),
      customCoverUrl: null,
      firstReleaseTimestamp: Date.UTC(2025, 8, 25),
      releaseDateHuman: 'Sep 2025',
      sentiment: 'love',
      summary:
        'Battle beyond the Underworld using dark sorcery to take on the Titan of Time in Supergiant Games’ bewitching sequel to its award-winning rogue-like dungeon crawler. As Melinoë, Princess of the Underworld, wield the Nocturnal Arms and harness boons from more than a dozen Olympian gods across ever-shifting realms, forging bonds with unforgettable characters as every run draws you closer to confronting Chronos himself.',
      videoUrl: 'https://www.youtube.com/watch?v=l-iHDj3EwdI',
      notes: 'High-Fear Underworld runs with the Sister Blades and Moonstone Axe.',
      isSample: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'seed-metaphor-refantazio',
      title: 'Metaphor: ReFantazio',
      status: 'in_queue',
      order: 0,
      platforms: ['playstation', 'pc'],
      supportedPlatforms: ['playstation', 'xbox', 'pc'],
      coverUrl: buildPosterDataUri({
        titleLines: ['Metaphor:', 'ReFantazio'],
        subtitle: 'Turn-Based RPG',
        bgTop: '#2E112D',
        bgBottom: '#090612',
        accent: '#FF2E97',
        motif: 'crown',
      }),
      customCoverUrl: null,
      firstReleaseTimestamp: Date.UTC(2024, 9, 11),
      releaseDateHuman: 'Oct 2024',
      sentiment: 'like',
      summary:
        'From the creative minds behind Persona comes a sweeping fantasy RPG set across the United Kingdom of Euchronia. After the king’s assassination, enter a royal tournament to decide the next ruler, traveling by gauntlet runner across vibrant cities and treacherous dungeons. Awaken powerful Archetype classes, balance real-time action with deep turn-based Press Turn combat, and unite warring tribes before time runs out.',
      videoUrl: 'https://www.youtube.com/watch?v=xY7M8b3rY0A',
      notes: 'Queued up next — Archetype job system and calendar pacing look phenomenal.',
      isSample: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'seed-witcher-iv',
      title: 'The Witcher IV',
      status: 'upcoming',
      order: 0,
      platforms: ['pc', 'playstation', 'xbox'],
      supportedPlatforms: ['pc', 'playstation', 'xbox'],
      coverUrl: buildPosterDataUri({
        titleLines: ['The Witcher IV'],
        subtitle: 'Open World RPG',
        bgTop: '#2F1C12',
        bgBottom: '#090612',
        accent: '#FF9F43',
        motif: 'wolf',
      }),
      customCoverUrl: null,
      firstReleaseTimestamp: Date.UTC(2027, 10, 15),
      releaseDateHuman: 'Nov 2027',
      sentiment: null,
      summary:
        'The Witcher IV begins a brand-new single-player open-world RPG saga from CD Projekt Red starring Ciri as she embarks on her own path as a professional monster slayer. Powered by custom Unreal Engine 5 technology, the game invites players into a dark, atmospheric fantasy world shaped by meaningful choices, fierce tactical combat, and unforgettable characters across uncharted northern lands.',
      videoUrl: 'https://www.youtube.com/watch?v=54dabgZJ5YA',
      notes: 'New saga starring Ciri built on Unreal Engine 5.',
      isSample: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'seed-zelda-totk',
      title: 'The Legend of Zelda: Tears of the Kingdom',
      status: 'completed',
      order: 0,
      platforms: ['switch'],
      supportedPlatforms: ['switch'],
      coverUrl: buildPosterDataUri({
        titleLines: ['Tears of the', 'Kingdom'],
        subtitle: 'Adventure',
        bgTop: '#241338',
        bgBottom: '#090612',
        accent: '#B967FF',
        motif: 'triforce',
      }),
      customCoverUrl: null,
      firstReleaseTimestamp: Date.UTC(2023, 4, 12),
      releaseDateHuman: 'May 2023',
      sentiment: 'love',
      platinumed: true,
      summary:
        'An epic adventure awaits across the land and skies of Hyrule, expanding the sprawling open world of Breath of the Wild with floating Sky Islands and the mysterious subterranean Depths. Harness Link’s new Ultrahand, Fuse, Ascend, and Recall abilities to invent contraptions, craft imaginative weapons, solve intricate shrine puzzles, and uncover the truth behind the Upheaval threatening the kingdom.',
      videoUrl: 'https://www.youtube.com/watch?v=uHGShqcAHlQ',
      notes: 'Completed all shrines, Depths lightroots, and main story.',
      isSample: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'seed-starfield',
      title: 'Starfield',
      status: 'paused_dropped',
      order: 0,
      platforms: ['xbox', 'pc'],
      supportedPlatforms: ['xbox', 'pc'],
      coverUrl: buildPosterDataUri({
        titleLines: ['Starfield'],
        subtitle: 'Sci-Fi RPG',
        bgTop: '#1A132B',
        bgBottom: '#090612',
        accent: '#8A7CA8',
        motif: 'orbit',
      }),
      customCoverUrl: null,
      firstReleaseTimestamp: Date.UTC(2023, 8, 6),
      releaseDateHuman: 'Sep 2023',
      sentiment: 'dislike',
      summary:
        'Step into the Settled Systems in Bethesda Game Studios’ expansive sci-fi role-playing universe set among more than a thousand explorable planets. Create your custom captain, join Constellation to chase ancient artifacts across the galaxy, design and pilot your own modular starship, build planetary outposts, and choose how to navigate competing factions across humanity’s final frontier.',
      videoUrl: 'https://www.youtube.com/watch?v=kfYEiTdsyas',
      notes: 'Paused after 18 hours — might revisit after expansion updates.',
      isSample: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}

export function createInitialLibraryState(): LibraryState {
  const nowIso = new Date().toISOString();
  return {
    version: 1,
    seeded: true,
    games: createSeedGames(nowIso),
    preferences: {
      pausedColumnCollapsed: false,
    },
    updatedAt: nowIso,
  };
}
