import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { createApiApp } from './app.js';
import { resolveDataDir } from './runtimePaths.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const RESOLVED_ENV_PATH = path.join(REPO_ROOT, '.env');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const DATA_DIR = resolveDataDir(REPO_ROOT, process.env);

dotenv.config({ path: RESOLVED_ENV_PATH });

const port = Number(process.env.PORT) || 3001;
const app = express();

app.use('/api', createApiApp({ dataDir: DATA_DIR, envPath: RESOLVED_ENV_PATH }));
app.use(express.static(DIST_DIR));

app.get('*', (_req, res) => {
  res.sendFile(path.join(DIST_DIR, 'index.html'));
});

app.listen(port, () => {
  console.log(`VaultPlay server running on http://localhost:${port}`);
});
