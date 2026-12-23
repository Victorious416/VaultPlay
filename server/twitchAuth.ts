export type FetchLike = typeof fetch;

interface CachedToken {
  accessToken: string;
  expiresAtMs: number;
  credKey: string;
}

export type ConnectionHealth = 'connected' | 'untested' | 'error';

/**
 * Manages Twitch OAuth2 Client Credentials access tokens with proactive refresh and concurrency deduping.
 */
export class TwitchTokenManager {
  private readonly fetchFn: FetchLike;
  private readonly nowFn: () => number;
  private cached: CachedToken | null = null;
  private inflightPromise: Promise<string> | null = null;
  private healthState: ConnectionHealth = 'untested';
  private lastError: string | null = null;

  constructor(fetchFn: FetchLike = fetch, nowFn: () => number = () => Date.now()) {
    this.fetchFn = fetchFn;
    this.nowFn = nowFn;
  }

  async getAccessToken(clientId: string, clientSecret: string): Promise<string> {
    const credKey = `${clientId}:${clientSecret}`;
    const now = this.nowFn();

    // Refresh proactively 60 seconds before expiry, or if credentials changed
    if (
      this.cached &&
      this.cached.credKey === credKey &&
      now < this.cached.expiresAtMs - 60_000
    ) {
      return this.cached.accessToken;
    }

    if (this.inflightPromise) {
      return this.inflightPromise;
    }

    this.inflightPromise = this.requestToken(clientId, clientSecret, credKey).finally(() => {
      this.inflightPromise = null;
    });

    return this.inflightPromise;
  }

  private async requestToken(
    clientId: string,
    clientSecret: string,
    credKey: string
  ): Promise<string> {
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'client_credentials',
    });

    let res: Response;
    try {
      res = await this.fetchFn('https://id.twitch.tv/oauth2/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
        signal: AbortSignal.timeout(8000),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Network error requesting Twitch OAuth token';
      this.markError(message);
      throw new Error(`Twitch OAuth request failed: ${message}`);
    }

    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const text = await res.text();
        if (text) detail = `${detail}: ${text.slice(0, 180)}`;
      } catch {
        // ignore read error
      }
      this.markError(`Twitch OAuth failed (${detail})`);
      throw new Error(`Twitch OAuth failed (${detail})`);
    }

    const data = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) {
      this.markError('Twitch OAuth response missing access_token');
      throw new Error('Twitch OAuth response missing access_token');
    }

    const expiresInSec = typeof data.expires_in === 'number' && data.expires_in > 0 ? data.expires_in : 3600;
    this.cached = {
      accessToken: data.access_token,
      expiresAtMs: this.nowFn() + expiresInSec * 1000,
      credKey,
    };

    return data.access_token;
  }

  invalidateToken(): void {
    this.cached = null;
  }

  resetStatus(): void {
    this.cached = null;
    this.healthState = 'untested';
    this.lastError = null;
  }

  markHealthy(): void {
    this.healthState = 'connected';
    this.lastError = null;
  }

  markError(message: string): void {
    this.healthState = 'error';
    this.lastError = message;
  }

  getConnectionStatus(): { state: ConnectionHealth; lastError: string | null } {
    return {
      state: this.healthState,
      lastError: this.lastError,
    };
  }
}
