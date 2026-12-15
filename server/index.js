import { resolve } from 'node:path';
import express from 'express';
import { createServer } from 'node:http';
import { openDatabase } from './database.js';
import { createApp } from './app.js';

const db = openDatabase(
  process.env.DB_PATH || 'data/operations.sqlite',
  process.env.SEED_DEMO !== 'false',
);
const app = createApp(db, process.env.APP_PASSWORD);
const server = createServer(app);
if (process.argv.includes('--dev')) {
  const { createServer: createVite } = await import('vite');
  const vite = await createVite({
    server: {
      middlewareMode: true,
      hmr: { server },
      fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/data/**', '**/*.sqlite*'] },
    },
    appType: 'spa',
  });
  app.use(vite.middlewares);
} else {
  app.use(express.static('dist'));
  app.get('/{*path}', (_, res) => res.sendFile(resolve('dist/index.html')));
}
const port = Number(process.env.PORT || 3000);
server.listen(port, process.env.HOST || '0.0.0.0', () =>
  console.log('Krishi Abhi Drones listening on port ' + port),
);
