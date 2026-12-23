import fs from 'node:fs/promises';
import path from 'node:path';

export interface IgdbStoredConfig {
  clientId: string;
  clientSecret: string;
  updatedAt: string;
}

export interface EffectiveCredentials {
  clientId: string;
  clientSecret: string;
  source: 'ui_config' | 'env' | 'none';
}

/**
 * Masks an IGDB Client ID for safe display in API status responses without exposing secrets.
 */
export function maskClientId(id: string | null | undefined): string | null {
  const trimmed = (id ?? '').trim();
  if (!trimmed) return null;
  if (trimmed.length <= 6) return '••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

/**
 * Reads and persists server-side IGDB credentials in data/igdb-config.json, falling back to env vars.
 */
export class ConfigStore {
  private filePath: string;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'igdb-config.json');
  }

  setDataDir(dataDir: string): void {
    this.filePath = path.join(dataDir, 'igdb-config.json');
  }

  getDataDir(): string {
    return path.dirname(this.filePath);
  }

  async readUiConfig(): Promise<IgdbStoredConfig | null> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<IgdbStoredConfig>;
      const clientId = typeof parsed.clientId === 'string' ? parsed.clientId.trim() : '';
      const clientSecret = typeof parsed.clientSecret === 'string' ? parsed.clientSecret.trim() : '';
      if (!clientId || !clientSecret) return null;
      return {
        clientId,
        clientSecret,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      };
    } catch {
      return null;
    }
  }

  async getEffectiveCredentials(): Promise<EffectiveCredentials> {
    const envId = (process.env.IGDB_CLIENT_ID ?? '').trim();
    const envSecret = (process.env.IGDB_CLIENT_SECRET ?? '').trim();
    if (envId && envSecret) {
      return {
        clientId: envId,
        clientSecret: envSecret,
        source: 'env',
      };
    }

    const uiConfig = await this.readUiConfig();
    if (uiConfig) {
      return {
        clientId: uiConfig.clientId,
        clientSecret: uiConfig.clientSecret,
        source: 'ui_config',
      };
    }

    return {
      clientId: '',
      clientSecret: '',
      source: 'none',
    };
  }

  async saveUiCredentials(clientId: string, clientSecret: string): Promise<void> {
    const trimmedId = clientId.trim();
    const trimmedSecret = clientSecret.trim();
    if (!trimmedId || !trimmedSecret) {
      throw new Error('Both IGDB Client ID and Client Secret are required.');
    }
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const payload: IgdbStoredConfig = {
      clientId: trimmedId,
      clientSecret: trimmedSecret,
      updatedAt: new Date().toISOString(),
    };
    await fs.writeFile(this.filePath, JSON.stringify(payload, null, 2), 'utf8');
  }

  async clearUiCredentials(): Promise<void> {
    try {
      await fs.unlink(this.filePath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') throw err;
    }
  }
}
