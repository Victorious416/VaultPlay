import type {
  CatalogSearchResponse,
  IgdbStatusResponse,
  LibraryState,
  PreviewMediaResponse,
  RecommendationMode,
  RecommendationsResponse,
  SetupStatusResponse,
} from '../../shared/types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const data = (await response.json()) as { error?: string; message?: string };
      if (data.error) message = data.error;
      else if (data.message) message = data.message;
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
  }

  return (await response.json()) as T;
}

export const apiClient = {
  getLibrary(): Promise<LibraryState> {
    return requestJson<LibraryState>('/api/library');
  },

  saveLibrary(state: LibraryState): Promise<LibraryState> {
    return requestJson<LibraryState>('/api/library', {
      method: 'PUT',
      body: JSON.stringify(state),
    });
  },

  clearSampleData(): Promise<LibraryState> {
    return requestJson<LibraryState>('/api/library/clear-samples', {
      method: 'POST',
    });
  },

  restoreSampleData(): Promise<LibraryState> {
    return requestJson<LibraryState>('/api/library/restore-samples', {
      method: 'POST',
    });
  },

  importLibrary(payload: unknown): Promise<LibraryState> {
    return requestJson<LibraryState>('/api/library/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  searchCatalog(query: string, signal?: AbortSignal): Promise<CatalogSearchResponse> {
    return requestJson<CatalogSearchResponse>(
      `/api/igdb/search?q=${encodeURIComponent(query)}`,
      { signal }
    );
  },

  getRecommendations(
    mode: RecommendationMode,
    signal?: AbortSignal
  ): Promise<RecommendationsResponse> {
    return requestJson<RecommendationsResponse>(
      `/api/recommendations?mode=${encodeURIComponent(mode)}`,
      { signal }
    );
  },

  getPreviewMedia(
    params: { title: string; igdbId?: number; externalId?: string },
    signal?: AbortSignal
  ): Promise<PreviewMediaResponse> {
    const qs = new URLSearchParams();
    qs.set('title', params.title);
    if (typeof params.igdbId === 'number') qs.set('igdbId', String(params.igdbId));
    if (params.externalId) qs.set('externalId', params.externalId);
    return requestJson<PreviewMediaResponse>(`/api/preview-media?${qs.toString()}`, { signal });
  },

  getSetupStatus(): Promise<SetupStatusResponse> {
    return requestJson<SetupStatusResponse>('/api/setup/status');
  },

  chooseStorageLocation(mode: 'portable' | 'appdata'): Promise<SetupStatusResponse> {
    return requestJson<SetupStatusResponse>('/api/setup/storage', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    });
  },

  getSettingsStatus(): Promise<IgdbStatusResponse> {
    return requestJson<IgdbStatusResponse>('/api/settings/status');
  },

  testIgdbConnection(): Promise<{ ok: boolean; message: string; status: IgdbStatusResponse }> {
    return requestJson<{ ok: boolean; message: string; status: IgdbStatusResponse }>(
      '/api/settings/test-igdb',
      {
        method: 'POST',
      }
    );
  },
};
