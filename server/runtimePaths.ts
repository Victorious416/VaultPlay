import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function stripSurroundingQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Validates and normalizes an absolute directory path without ever calling path.resolve()
 * against process.cwd(). Returns null for relative or drive-less root paths (e.g. "\data").
 */
export function cleanAbsoluteDir(
  raw: string | undefined | null,
  platform: NodeJS.Platform = process.platform
): string | null {
  if (typeof raw !== 'string') return null;
  let cleaned = stripSurroundingQuotes(raw);
  if (!cleaned) return null;

  if (platform === 'win32') {
    if (/^[A-Za-z]:$/.test(cleaned)) {
      cleaned = `${cleaned}\\`;
    }
    const isDriveQualified = /^[A-Za-z]:[\\/]/.test(cleaned);
    const isUnc = /^\\\\[^\\]+\\[^\\]+/.test(cleaned);
    if (!isDriveQualified && !isUnc) {
      return null;
    }
    return path.win32.normalize(cleaned);
  }

  if (!path.posix.isAbsolute(cleaned)) {
    return null;
  }
  return path.posix.normalize(cleaned);
}

/**
 * Checks whether a path resides inside a temporary directory (used to identify
 * electron-builder portable's extracted runtime binary inside %TEMP%).
 */
export function isPathInsideTempDir(
  targetPath: string,
  tempDirs?: string[],
  platform: NodeJS.Platform = process.platform
): boolean {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const cleanedTarget = cleanAbsoluteDir(targetPath, platform);
  if (!cleanedTarget) return false;

  const targetCmp = platform === 'win32' ? cleanedTarget.toLowerCase() : cleanedTarget;
  const candidates =
    tempDirs ?? [os.tmpdir(), process.env.TEMP ?? '', process.env.TMP ?? ''];

  for (const candidate of candidates) {
    const cleanedTemp = cleanAbsoluteDir(candidate, platform);
    if (!cleanedTemp) continue;
    let baseCmp = platform === 'win32' ? cleanedTemp.toLowerCase() : cleanedTemp;
    if (p.dirname(baseCmp) !== baseCmp) {
      baseCmp = baseCmp.replace(/[\\/]+$/, '');
    }
    const prefix = baseCmp.endsWith(p.sep) ? baseCmp : `${baseCmp}${p.sep}`;
    if (targetCmp === baseCmp || targetCmp.startsWith(prefix)) {
      return true;
    }
  }

  return false;
}

function resolveInRepoReleaseRoot(
  dir: string,
  exists: (p: string) => boolean,
  platform: NodeJS.Platform
): string | null {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const baseName = p.basename(dir).toLowerCase();
  let candidateRepoRoot: string | null = null;

  if (baseName === 'release') {
    candidateRepoRoot = p.dirname(dir);
  } else if (
    baseName === 'win-unpacked' &&
    p.basename(p.dirname(dir)).toLowerCase() === 'release'
  ) {
    candidateRepoRoot = p.dirname(p.dirname(dir));
  }

  if (
    candidateRepoRoot &&
    candidateRepoRoot !== dir &&
    exists(p.join(candidateRepoRoot, 'package.json')) &&
    exists(p.join(candidateRepoRoot, '.env'))
  ) {
    return candidateRepoRoot;
  }

  return null;
}

export interface ResolveRuntimeBaseDirOptions {
  isPackaged: boolean;
  execPath?: string;
  appPath?: string;
  moduleDir?: string;
  env?: NodeJS.ProcessEnv;
  tempDirs?: string[];
  existsSync?: (p: string) => boolean;
  platform?: NodeJS.Platform;
}

/**
 * Resolves VaultPlay's base directory for `.env` and `data/vaultplay-library.json`
 * without ever falling back to `process.cwd()`.
 */
export function resolveRuntimeBaseDir(options: ResolveRuntimeBaseDirOptions): string {
  const platform = options.platform ?? process.platform;
  const p = platform === 'win32' ? path.win32 : path.posix;
  const exists = options.existsSync ?? fsSync.existsSync;
  const env = options.env ?? process.env;

  if (!options.isPackaged) {
    const appDir = cleanAbsoluteDir(options.appPath, platform);
    if (appDir) {
      if (
        p.basename(appDir).toLowerCase() === 'dist-electron' &&
        exists(p.join(p.dirname(appDir), 'package.json'))
      ) {
        return p.dirname(appDir);
      }
      return appDir;
    }

    const modDir = cleanAbsoluteDir(options.moduleDir, platform);
    if (modDir) {
      const base = p.basename(modDir).toLowerCase();
      if (base === 'server' || base === 'dist-electron') {
        return p.dirname(modDir);
      }
      return modDir;
    }

    return options.moduleDir ? p.normalize(options.moduleDir) : '.';
  }

  const execDir = cleanAbsoluteDir(
    options.execPath ? p.dirname(options.execPath) : null,
    platform
  );
  const execInTemp = options.execPath
    ? isPathInsideTempDir(options.execPath, options.tempDirs, platform)
    : false;
  const hasPortableEnv = Boolean(
    env.PORTABLE_EXECUTABLE_FILE?.trim() || env.PORTABLE_EXECUTABLE_DIR?.trim()
  );

  let resolvedExeDir: string | null = null;

  // Unpacked .exe launched directly from its permanent directory
  if (execDir && !execInTemp && !hasPortableEnv) {
    resolvedExeDir = execDir;
  }

  // electron-builder portable target sets PORTABLE_EXECUTABLE_FILE to the outer .exe path
  if (!resolvedExeDir) {
    const rawPortableFile = env.PORTABLE_EXECUTABLE_FILE?.trim();
    if (rawPortableFile) {
      const cleanedFile = stripSurroundingQuotes(rawPortableFile);
      const fileDir = cleanAbsoluteDir(p.dirname(cleanedFile), platform);
      if (fileDir && exists(cleanedFile)) {
        resolvedExeDir = fileDir;
      }
    }
  }

  // Check PORTABLE_EXECUTABLE_DIR, guarding against bogus bare drive roots (e.g. C:\)
  if (!resolvedExeDir) {
    const portableDir = cleanAbsoluteDir(env.PORTABLE_EXECUTABLE_DIR, platform);
    if (portableDir && exists(portableDir)) {
      const isDriveRoot = p.dirname(portableDir) === portableDir;
      if (!isDriveRoot) {
        resolvedExeDir = portableDir;
      } else {
        const exeName =
          stripSurroundingQuotes(env.PORTABLE_EXECUTABLE_APP_FILENAME ?? '') || 'VaultPlay.exe';
        if (exists(p.join(portableDir, exeName))) {
          resolvedExeDir = portableDir;
        }
      }
    }
  }

  if (!resolvedExeDir && execDir) {
    resolvedExeDir = execDir;
  }

  if (!resolvedExeDir) {
    const modDir = cleanAbsoluteDir(options.moduleDir, platform);
    if (modDir) {
      resolvedExeDir = modDir;
    }
  }

  if (resolvedExeDir) {
    return resolveInRepoReleaseRoot(resolvedExeDir, exists, platform) ?? resolvedExeDir;
  }

  return options.moduleDir ? p.normalize(options.moduleDir) : '.';
}

export interface ResolveEnvFilePathOptions {
  isPackaged?: boolean;
  existsSync?: (p: string) => boolean;
  platform?: NodeJS.Platform;
}

/**
 * Resolves the `.env` file path relative to `baseDir`, falling back to the repo root `.env`
 * only when running a packaged binary directly inside `release/` or `release/win-unpacked/`
 * and no `.env` sits beside the executable yet.
 */
export function resolveEnvFilePath(
  baseDir: string,
  options: ResolveEnvFilePathOptions = {}
): string {
  const platform = options.platform ?? process.platform;
  const p = platform === 'win32' ? path.win32 : path.posix;
  const exists = options.existsSync ?? fsSync.existsSync;

  const primaryEnv = p.join(baseDir, '.env');
  if (exists(primaryEnv)) {
    return primaryEnv;
  }

  if (options.isPackaged) {
    const repoRoot = resolveInRepoReleaseRoot(baseDir, exists, platform);
    if (repoRoot) {
      return p.join(repoRoot, '.env');
    }
  }

  return primaryEnv;
}

/**
 * Resolves the `data/` directory relative to `baseDir` without ever calling `process.cwd()`.
 */
export function resolveDataDir(
  baseDir: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): string {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const rawOverride = env.VAULTPLAY_DATA_DIR?.trim();
  if (rawOverride) {
    const abs = cleanAbsoluteDir(rawOverride, platform);
    if (abs) {
      return abs;
    }
    const relativeClean = stripSurroundingQuotes(rawOverride).replace(/^[\\/]+/, '');
    if (relativeClean) {
      return p.join(baseDir, relativeClean);
    }
  }

  return p.join(baseDir, 'data');
}
