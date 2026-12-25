import fs from 'node:fs/promises';
import path from 'node:path';
import type { LibraryState } from '../shared/types.js';
import {
  createEmptyLibraryState,
  normalizeColumnOrders,
  sanitizeLibraryPayload,
} from '../shared/librarySanitizer.js';
import { cleanAbsoluteDir } from './runtimePaths.js';
import { createSeedGames } from './seedData.js';

export { createEmptyLibraryState, normalizeColumnOrders, sanitizeLibraryPayload };

function normalizeStorageDir(dataDir: string): string {
  return cleanAbsoluteDir(dataDir) ?? dataDir;
}

export const LIBRARY_FILENAME = 'vaultplay-library.json';

const WINDOWS_LOCK_ERRORS = new Set(['EPERM', 'EACCES', 'EBUSY']);

function getErrorCode(err: unknown): string | undefined {
  return err && typeof err === 'object' && 'code' in err
    ? String((err as { code?: unknown }).code)
    : undefined;
}

async function renameAtomic(tmpPath: string, targetPath: string): Promise<void> {
  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await fs.rename(tmpPath, targetPath);
      return;
    } catch (err) {
      const code = getErrorCode(err);
      if (attempt < maxAttempts && code && WINDOWS_LOCK_ERRORS.has(code)) {
        await new Promise((resolve) => setTimeout(resolve, 25 * attempt));
        continue;
      }
      await fs.unlink(tmpPath).catch(() => {});
      throw err;
    }
  }
}

/**
 * Local JSON persistence with serialized write queue so concurrent mutations never race.
 */
export class LibraryStorage {
  private filePath: string;
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor(dataDir: string) {
    this.filePath = path.join(normalizeStorageDir(dataDir), LIBRARY_FILENAME);
  }

  setDataDir(dataDir: string): void {
    this.filePath = path.join(normalizeStorageDir(dataDir), LIBRARY_FILENAME);
  }

  getDataDir(): string {
    return path.dirname(this.filePath);
  }

  getFilePath(): string {
    return this.filePath;
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.writeQueue.then(fn, fn);
    this.writeQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  private async readExistingOrEmpty(): Promise<LibraryState> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      if (!raw.trim()) {
        return createEmptyLibraryState();
      }
      const parsed = JSON.parse(raw) as unknown;
      return sanitizeLibraryPayload(parsed);
    } catch (err) {
      if (getErrorCode(err) === 'ENOENT') {
        return createEmptyLibraryState();
      }
      throw err;
    }
  }

  private async writeStateToDisk(state: LibraryState): Promise<LibraryState> {
    const dir = path.dirname(this.filePath);
    await fs.mkdir(dir, { recursive: true });
    const normalized: LibraryState = {
      ...state,
      version: 1,
      games: normalizeColumnOrders(state.games),
      updatedAt: new Date().toISOString(),
    };
    const json = `${JSON.stringify(normalized, null, 2)}\n`;
    const tmpPath = path.join(
      dir,
      `.${LIBRARY_FILENAME}.${process.pid}.${Date.now()}-${Math.random().toString(16).slice(2, 8)}.tmp`
    );

    const handle = await fs.open(tmpPath, 'w');
    try {
      await handle.writeFile(json, 'utf8');
      await handle.sync();
    } catch (err) {
      await handle.close().catch(() => {});
      await fs.unlink(tmpPath).catch(() => {});
      throw err;
    }
    await handle.close();

    await renameAtomic(tmpPath, this.filePath);
    return normalized;
  }

  async getLibrary(): Promise<LibraryState> {
    return this.enqueue(async () => {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      return this.readExistingOrEmpty();
    });
  }

  async ensureInitialized(): Promise<LibraryState> {
    return this.enqueue(async () => {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      try {
        const raw = await fs.readFile(this.filePath, 'utf8');
        if (!raw.trim()) {
          return this.writeStateToDisk(createEmptyLibraryState());
        }
        return sanitizeLibraryPayload(JSON.parse(raw));
      } catch (err) {
        if (getErrorCode(err) === 'ENOENT') {
          return this.writeStateToDisk(createEmptyLibraryState());
        }
        throw err;
      }
    });
  }

  async saveLibrary(rawPayload: unknown): Promise<LibraryState> {
    return this.enqueue(async () => {
      const sanitized = sanitizeLibraryPayload(rawPayload);
      return this.writeStateToDisk(sanitized);
    });
  }

  async clearSampleData(): Promise<LibraryState> {
    return this.enqueue(async () => {
      const current = await this.readExistingOrEmpty();
      const remaining = current.games.filter((g) => !g.isSample);
      return this.writeStateToDisk({
        ...current,
        seeded: true,
        games: remaining,
      });
    });
  }

  async restoreSampleData(): Promise<LibraryState> {
    return this.enqueue(async () => {
      const current = await this.readExistingOrEmpty();
      const existingIds = new Set(current.games.map((g) => g.id));
      const seedsToAdd = createSeedGames().filter((s) => !existingIds.has(s.id));
      const merged = [...current.games];
      for (const seed of seedsToAdd) {
        const maxOrder = merged
          .filter((g) => g.status === seed.status)
          .reduce((max, g) => Math.max(max, g.order), -1);
        merged.push({ ...seed, order: maxOrder + 1 });
      }
      return this.writeStateToDisk({
        ...current,
        seeded: true,
        games: merged,
      });
    });
  }

  async importLibrary(rawPayload: unknown): Promise<LibraryState> {
    return this.enqueue(async () => {
      const imported = sanitizeLibraryPayload(rawPayload);
      return this.writeStateToDisk(imported);
    });
  }
}
