import express from 'express';
import { companyHandler } from './company.js';

export function configuration(env) {
  const url = (env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL)?.trim();
  const key = (env.SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)?.trim();
  if (!url && !key && env.NODE_ENV !== 'production') return { demo: true };
  if (!url || !key)
    throw Error('Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY before starting the app.');
  const endpoint = new URL(url);
  if (
    endpoint.protocol !== 'https:' ||
    endpoint.username ||
    endpoint.password ||
    endpoint.pathname !== '/' ||
    endpoint.search ||
    endpoint.hash
  )
    throw Error('Use the HTTPS project URL from Supabase.');
  if (!/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key))
    throw Error(
      'Use the publishable key starting with sb_publishable_. Never use a secret or service role key.',
    );
  return { demo: false, url: endpoint.origin, key };
}

export async function createApp(env = process.env) {
  const config = configuration(env);
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'SAMEORIGIN');
    next();
  });
  app.use('/api', express.json({ limit: '1mb' }), (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.get('/api/config', (_, res) => res.json(config));
  app.get('/api/company', companyHandler());
  if (config.demo) {
    console.log('Sample workspace only. Set Supabase configuration to connect real accounts.');
    const { demoRoutes } = await import('./demo.js');
    await demoRoutes(app);
  }
  app.use('/api', (_, res) => res.status(404).json({ error: 'Not found.' }));
  app.use((error, req, res, next) => {
    if (error.code === '42501') return res.status(403).json({ error: error.message });
    if (error.code === 'P0001') return res.status(400).json({ error: error.message });
    if (error.status) return res.status(error.status).json({ error: 'Invalid request.' });
    console.error('Server error', error.code);
    res.status(500).json({ error: 'Could not complete the request.' });
  });
  return app;
}
