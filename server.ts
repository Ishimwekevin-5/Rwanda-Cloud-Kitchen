import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { publicRouter } from './src/server/routes-public.ts';
import { opsRouter } from './src/server/routes-ops.ts';
import { adminRouter } from './src/server/routes-admin.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { seedDemoDataIfNeeded } from './src/server/seed.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env['PORT'] || 3000);

app.set('trust proxy', true);
app.use(express.json({ limit: '2mb' }));

// Security headers suitable for embedded preview iframe
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Lazy one-time demo seed on first API call (no eager pool probe at startup!)
let seedPromise: Promise<unknown> | null = null;
app.use('/api', (_req, _res, next) => {
  if (!seedPromise) {
    seedPromise = seedDemoDataIfNeeded().catch((err) => {
      console.error('Initial demo seed check failed:', err);
      seedPromise = null;
    });
  }
  seedPromise.then(() => next()).catch(() => next());
});

// Authenticated session info
app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.appUser });
});

// Mount routers
app.use('/api/public', publicRouter);
app.use('/api', opsRouter);
app.use('/api', adminRouter);

// API 404 handler
app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

async function startServer() {
  if (process.env['NODE_ENV'] === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Rwanda Cloud Kitchens server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
