import 'dotenv/config';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { createApiApp } from './server/app.js';

function gameTrackerApiPlugin(): Plugin {
  return {
    name: 'game-tracker-api-middleware',
    configureServer(server) {
      const apiApp = createApiApp();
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
