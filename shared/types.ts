export type GameStatus =
  | 'now_playing'
  | 'in_queue'
  | 'upcoming'
  | 'completed'
  | 'paused_dropped';

export const GAME_STATUSES: { key: GameStatus; label: string; accent: string }[] = [
  { key: 'now_playing', label: 'Now Playing', accent: '#00F0FF' },
  { key: 'in_queue', label: 'In Queue', accent: '#FF2E97' },
  { key: 'upcoming', label: 'Upcoming', accent: '#FF9F43' },
  { key: 'completed', label: 'Completed', accent: '#B967FF' },
  { key: 'paused_dropped', label: 'Paused / Dropped', accent: '#8A7CA8' },
];

export type PlatformKey =
  | 'playstation'
  | 'xbox'
  | 'switch'
  | 'pc'
  | 'steam_deck'
  | 'mobile';

export const PLATFORMS: { key: PlatformKey; label: string }[] = [
  { key: 'playstation', label: 'PlayStation' },
  { key: 'xbox', label: 'Xbox' },
  { key: 'switch', label: 'Nintendo Switch' },
  { key: 'pc', label: 'PC / Steam' },
  { key: 'steam_deck', label: 'Steam Deck' },
  { key: 'mobile', label: 'Mobile' },
];

export type Sentiment = 'love' | 'like' | 'dislike' | null;

export type LayoutMode = 'hybrid' | 'covers' | 'lanes';

export type RatingSystem = 'reactions' | 'stars' | 'ten_point';

export const LAYOUT_MODES: Array<{ key: LayoutMode; label: string; description: string }> = [
  { key: 'hybrid', label: 'Hybrid', description: 'Rows with thumbnails' },
  { key: 'covers', label: 'Covers', description: '3:4 poster grid' },
  { key: 'lanes', label: 'Lanes', description: 'Compact text rows' },
];

export const RATING_SYSTEMS: Array<{ key: RatingSystem; label: string; description: string }> = [
  { key: 'reactions', label: 'Reactions', description: 'Love / Like / Dislike' },
  { key: 'stars', label: 'Stars', description: '1–5 star rating' },
  { key: 'ten_point', label: '10-Point', description: '1–10 numeric score' },
];

export type CategorySortMode =
  | 'manual'
  | 'name_asc'
  | 'name_desc'
  | 'year_desc'
  | 'year_asc';

export const CATEGORY_SORT_OPTIONS: { key: CategorySortMode; label: string }[] = [
  { key: 'manual', label: 'Manual' },
  { key: 'name_asc', label: 'Name (A–Z)' },
  { key: 'name_desc', label: 'Name (Z–A)' },
  { key: 'year_desc', label: 'Year (Newest)' },
  { key: 'year_asc', label: 'Year (Oldest)' },
];

export interface GameItem {
  id: string;
  igdbId?: number;
  externalId?: string;
  title: string;
  status: GameStatus;
  order: number; // 0-based vertical order inside status column
  platforms: PlatformKey[];
  supportedPlatforms?: PlatformKey[];
  coverUrl: string | null;
  customCoverUrl: string | null;
  firstReleaseTimestamp: number | null; // Unix epoch ms
  releaseDateHuman: string | null; // e.g., "Nov 2027" or "TBA"
  sentiment: Sentiment;
  starRating?: number | null; // 1–5 (preserved independently of sentiment & scoreRating)
  scoreRating?: number | null; // 1–10 (preserved independently of sentiment & starRating)
  platinumed?: boolean;
  summary?: string | null;
  videoUrl?: string | null;
  notes: string;
  isSample?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserPreferences {
  pausedColumnCollapsed: boolean;
  categorySorts?: Partial<Record<GameStatus, CategorySortMode>>;
  recommendedCollapsed?: boolean;
  dismissedRecommendationIds?: number[];
  layoutMode?: LayoutMode;
  ratingSystem?: RatingSystem;
  hiddenCategories?: GameStatus[];
  autoHideEmptyCategories?: boolean;
  showRecommendations?: boolean;
  rightPanelOpen?: boolean;
  uiZoomPercent?: number;
}

export interface LibraryState {
  version: 1;
  seeded: boolean;
  games: GameItem[];
  preferences: UserPreferences;
  updatedAt: string;
}

export interface CatalogSearchResult {
  externalId: string;
  igdbId?: number;
  provider: 'igdb' | 'cheapshark';
  title: string;
  coverUrl: string | null;
  fallbackCoverUrl?: string | null;
  platforms: PlatformKey[];
  firstReleaseTimestamp: number | null;
  releaseDateHuman: string | null;
  releaseYear: number | null;
  summary?: string | null;
  videoUrl?: string | null;
}

export interface PreviewMediaResponse {
  summary: string | null;
  videoUrl: string | null;
}

export interface CatalogSearchResponse {
  results: CatalogSearchResult[];
  provider: 'igdb' | 'cheapshark';
  cached: boolean;
  fallbackActive: boolean;
  networkUnavailable?: boolean;
  message?: string;
}

export interface IgdbStatusResponse {
  igdbConfigured: boolean;
  credentialSource: 'ui_config' | 'env' | 'cloud_function' | 'none';
  maskedClientId: string | null;
  connectionState: 'connected' | 'untested' | 'fallback' | 'error';
  activeProvider: 'igdb' | 'cheapshark';
  lastError: string | null;
}

export type StorageLocationMode = 'portable' | 'appdata' | 'custom';

export interface SetupStatusResponse {
  needsStorageChoice: boolean;
  activeStorageMode: StorageLocationMode;
  activeDataDir: string;
  portableDataDir: string | null;
  appDataDir: string | null;
  igdb: IgdbStatusResponse;
}

export type RecommendationMode = 'upcoming' | 'trending' | 'combined';

export interface RecommendedGame {
  igdbId: number;
  externalId: string;
  title: string;
  coverUrl: string;
  platforms: PlatformKey[];
  genres: string[];
  firstReleaseTimestamp: number | null;
  releaseDateHuman: string | null;
  releaseYear: number | null;
  hypes: number | null;
  totalRating: number | null;
  totalRatingCount: number | null;
  summary: string | null;
  videoUrl: string | null;
}

export interface RecommendationsResponse {
  mode: RecommendationMode;
  results: RecommendedGame[];
  cached: boolean;
  fetchedAt: string | null;
  igdbConfigured: boolean;
  networkUnavailable?: boolean;
  message?: string;
}
