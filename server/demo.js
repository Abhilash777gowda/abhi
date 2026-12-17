// Disposable preview only. Supabase mode does not load this module or expose its endpoints.
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { sampleData } from './database.js';

export const admin = '00000000-0000-4000-8000-000000000001';
export const employee = '00000000-0000-4000-8000-000000000002';
const accounts = {
  admin: { id: admin, email: 'admin@demo.invalid', password: 'AdminDemo24' },
  employee: { id: employee, email: 'pilot@demo.invalid', password: 'PilotDemo24' },
};

// PGlite provides PostgreSQL locally. Only emulate the two pieces supplied by Supabase Auth.
export async function previewDatabase(sample = true) {
  const db = new PGlite();
  await db.exec(`
    create publication supabase_realtime;
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key,email text unique,email_confirmed_at timestamptz default now());
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    insert into auth.users(id,email) values ('${admin}','${accounts.admin.email}'),('${employee}','${accounts.employee.email}');
  `);
  for (const migration of [
    '001_operations.sql',
    '002_dual_roles.sql',
    '003_employee_inventory.sql',
    '004_google_sheets.sql',
  ]) {
    await db.exec(
      await readFile(new URL('../supabase/migrations/' + migration, import.meta.url), 'utf8'),
    );
  }
  await db.query("insert into kad.accounts(uid,access,display_name) values ($1,'admin','Abhi Gowda')", [
    admin,
  ]);
  if (sample) await seed(db);
  return db;
}

async function seed(db) {
  for (const [table, rows] of Object.entries(sampleData())) {
    await db.query(
      `insert into kad.${table} select * from jsonb_populate_recordset(null::kad.${table},$1)`,
      [JSON.stringify(rows)],
    );
    if (table !== 'attendance')
      await db.exec(`select setval('kad.${table}_id_seq',max(id)) from kad.${table}`);
  }
  await db.query(
    "insert into kad.accounts(uid,access,person,display_name) values($1,'employee',1,'Ravi Kumar')",
    [employee],
  );
}

export async function call(db, uid, command, payload, portal = null) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
    await tx.exec('set local role authenticated');
    const response =
      command === undefined
        ? await tx.query('select public.kad_state($1) as result', [portal])
        : await tx.query('select public.kad_apply($1,$2,$3) as result', [
            command,
            JSON.stringify(payload),
            portal,
          ]);
    return response.rows[0].result;
  });
}

export async function demoRoutes(app) {
  const db = await previewDatabase();
  const sessions = new Map();
  const clients = new Map();
  const closeSession = (token) => {
    sessions.delete(token);
    for (const [stream, key] of clients)
      if (key === token) stream.end('event: signed-out\ndata: ended\n\n');
  };
  setInterval(() => {
    for (const [key, value] of sessions) if (value.expires < Date.now()) closeSession(key);
    for (const stream of clients.keys()) stream.write(': heartbeat\n\n');
  }, 30000).unref();
  app.use('/api/demo', (req, res, next) => {
    if (req.method === 'POST' && !req.is('application/json')) return res.sendStatus(415);
    req.token = req.headers.cookie?.match(/(?:^|; *)kad_demo=([^;]+)/)?.[1];
    if (req.path === '/login') return next();
    const login = sessions.get(req.token);
    if (req.path === '/session' && (!login || login.expires < Date.now())) return res.json(null);
    if (!login || login.expires < Date.now()) return res.status(401).json({ error: 'Sign in again.' });
    req.uid = login.uid;
    next();
  });
  app.post('/api/demo/login', async (req, res) => {
    const { email, password, role } = req.body || {};
    const user = Object.hasOwn(accounts, role) && accounts[role];
    if (!user || user.email !== email || user.password !== password)
      return res.status(401).json({ error: 'Use the sample account for the selected role.' });
    const result = await call(db, user.id);
    closeSession(req.token);
    const token = randomUUID();
    if (sessions.size >= 256) closeSession(sessions.keys().next().value);
    sessions.set(token, { uid: user.id, expires: Date.now() + 3600000 });
    res.cookie('kad_demo', token, {
      httpOnly: true,
      sameSite: 'strict',
      maxAge: 3600000,
      path: '/api/demo',
    });
    res.json({ ...result, sample: 1 });
  });
  app.post('/api/demo/logout', (req, res) => {
    closeSession(req.token);
    res.clearCookie('kad_demo', { path: '/api/demo' }).json({});
  });
  app.get('/api/demo/changes', (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' });
    res.write('data: ready\n\n');
    clients.set(res, req.token);
    res.on('close', () => clients.delete(res));
  });
  app.get(['/api/demo/session', '/api/demo/state'], async (req, res) =>
    res.json({ ...(await call(db, req.uid)), sample: 1 }),
  );
  app.post('/api/demo/apply', async (req, res) => {
    const { command, payload } = req.body;
    const result = await call(db, req.uid, command, payload);
    res.json({ ...result, sample: 1 });
    for (const stream of clients.keys()) stream.write('data: changed\n\n');
  });
}
