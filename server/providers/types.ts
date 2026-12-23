import type { CatalogSearchResponse, CatalogSearchResult } from '../../shared/types.js';

export interface SearchProvider {
  readonly name: 'igdb' | 'cheapshark';
  search(query: string): Promise<CatalogSearchResponse>;
}

export type ProviderSearchResult = CatalogSearchResult;
