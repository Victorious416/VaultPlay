import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import dotenv from 'dotenv';
import { app, BrowserWindow, Menu, nativeTheme, screen, shell } from 'electron';
import express from 'express';
import { createApiApp } from '../server/app.js';

// Allow muted trailer showcase to autoplay immediately in Electron
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let mainWindow: BrowserWindow | null = null;
let server: http.Server | null = null;

function resolvePortableRoot(): string {
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    return process.env.PORTABLE_EXECUTABLE_DIR;
  }
  if (app.isPackaged) {
    return path.dirname(process.execPath);
  }
  return app.getAppPath();
}

async function startEmbeddedServer(
  storageChoices: { portableDataDir: string; appDataDir: string },
  distDir: string
): Promise<number> {
  const expressApp = express();
  expressApp.use('/api', createApiApp({ storageChoices }));
  expressApp.use(express.static(distDir));
  expressApp.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });

  const httpServer = http.createServer(expressApp);
  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  server = httpServer;

  const addr = httpServer.address() as AddressInfo;
  return addr.port;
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
    },
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(localOrigin)) {
      void shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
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

    const portableRoot = resolvePortableRoot();
    dotenv.config({ path: path.join(portableRoot, '.env') });

    const portableDataDir = app.isPackaged
      ? path.join(portableRoot, 'VaultPlay-data')
      : path.resolve(app.getAppPath(), 'data');
    const appDataDir = path.join(app.getPath('appData'), 'VaultPlay', 'data');
    const distDir = path.join(app.getAppPath(), 'dist');

    const port = await startEmbeddedServer({ portableDataDir, appDataDir }, distDir);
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
