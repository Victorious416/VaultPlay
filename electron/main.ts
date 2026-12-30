import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import dotenv from 'dotenv';
import { app, BrowserWindow, ipcMain, Menu, nativeTheme, screen, shell } from 'electron';
import express from 'express';
import { createApiApp } from '../server/app.js';
import {
  resolveDataDir,
  resolveEnvFilePath,
  resolveRuntimeBaseDir,
} from '../server/runtimePaths.js';

// Allow muted trailer showcase to autoplay immediately in Electron
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let mainWindow: BrowserWindow | null = null;
let server: http.Server | null = null;

async function listenOnPort(httpServer: http.Server, port: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const onError = (err: NodeJS.ErrnoException) => {
      httpServer.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      httpServer.off('error', onError);
      resolve();
    };
    httpServer.once('error', onError);
    httpServer.once('listening', onListening);
    httpServer.listen(port, '127.0.0.1');
  });
}

async function startEmbeddedServer(
  dataDir: string,
  envPath: string,
  distDir: string
): Promise<number> {
  const expressApp = express();
  expressApp.use('/api', createApiApp({ dataDir, envPath }));
  expressApp.use(express.static(distDir));
  expressApp.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });

  const httpServer = http.createServer(expressApp);
  const preferredPort = Number(process.env.PORT) || 3001;
  try {
    await listenOnPort(httpServer, preferredPort);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code !== 'EADDRINUSE') {
      throw err;
    }
    await listenOnPort(httpServer, 0);
  }
  server = httpServer;

  const addr = httpServer.address() as AddressInfo;
  return addr.port;
}

function isAllowedOAuthPopupUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'accounts.google.com' ||
      host.endsWith('.google.com') ||
      host.endsWith('.firebaseapp.com') ||
      host.endsWith('.web.app')
    );
  } catch {
    return false;
  }
}

function isSafeExternalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function createMainWindow(port: number): void {
  const iconPath = path.join(app.getAppPath(), 'build', 'icon.ico');
  const localOrigin = `http://127.0.0.1:${port}`;

  const { x: waX, y: waY, width: waW, height: waH } = screen.getPrimaryDisplay().workArea;
  const width = Math.min(waW, Math.max(960, Math.round(waW * 0.8)));
  const height = Math.min(waH, Math.max(600, Math.round(waH * 0.8)));
  const x = waX + Math.round((waW - width) / 2);
  const y = waY + Math.round((waH - height) / 2);

  const win = new BrowserWindow({
    x,
    y,
    width,
    height,
    minWidth: 960,
    minHeight: 600,
    fullscreen: false,
    backgroundColor: '#090612',
    title: 'VaultPlay',
    icon: iconPath,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#160B29',
      symbolColor: '#E2E8F0',
      height: 32,
    },
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(localOrigin) || isAllowedOAuthPopupUrl(url)) {
      return { action: 'allow' };
    }
    if (isSafeExternalHttpUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(localOrigin) || isAllowedOAuthPopupUrl(url)) {
      return;
    }
    event.preventDefault();
    if (isSafeExternalHttpUrl(url)) {
      void shell.openExternal(url);
    }
  });

  win.on('closed', () => {
    mainWindow = null;
  });

  mainWindow = win;
  void win.loadURL(localOrigin);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    nativeTheme.themeSource = 'dark';
    Menu.setApplicationMenu(null);

    ipcMain.handle('vaultplay:open-external', async (_event, rawUrl: unknown) => {
      if (typeof rawUrl !== 'string' || !isSafeExternalHttpUrl(rawUrl)) {
        return false;
      }
      await shell.openExternal(rawUrl);
      return true;
    });

    const baseDir = resolveRuntimeBaseDir({
      isPackaged: app.isPackaged,
      execPath: process.execPath,
      appPath: app.getAppPath(),
      moduleDir: typeof __dirname !== 'undefined' ? __dirname : undefined,
      env: process.env,
    });
    const resolvedEnvPath = resolveEnvFilePath(baseDir, { isPackaged: app.isPackaged });
    dotenv.config({ path: resolvedEnvPath });

    const dataDir = resolveDataDir(baseDir, process.env);
    const distDir = path.join(app.getAppPath(), 'dist');

    const port = await startEmbeddedServer(dataDir, resolvedEnvPath, distDir);
    createMainWindow(port);
  }).catch((err) => {
    console.error('Failed to launch VaultPlay:', err);
    app.quit();
  });

  app.on('before-quit', () => {
    if (server) {
      server.close();
      server = null;
    }
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
