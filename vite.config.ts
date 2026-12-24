import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { createApiApp } from './server/app.js';
import { resolveDataDir } from './server/runtimePaths.js';

const REPO_ROOT = path.dirname(fileURLToPath(import.meta.url));
const RESOLVED_ENV_PATH = path.join(REPO_ROOT, '.env');
dotenv.config({ path: RESOLVED_ENV_PATH });

function gameTrackerApiPlugin(): Plugin {
  return {
    name: 'game-tracker-api-middleware',
    configureServer(server) {
      const apiApp = createApiApp({
        dataDir: resolveDataDir(REPO_ROOT, process.env),
        envPath: RESOLVED_ENV_PATH,
      });
      server.middlewares.use('/api', apiApp);
    },
  };
}

export default defineConfig({
  plugins: [react(), gameTrackerApiPlugin()],
  server: {
    port: 5173,
  },
});
