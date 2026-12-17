import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { configuration, createApp } from '../server/app.js';
import { previewDatabase, call, admin, employee as pilot } from '../server/demo.js';
import { offset, today } from '../server/database.js';
import { extract, origin } from '../server/company.js';

let db;
before(async () => {
  db = await previewDatabase(false);
});
after(async () => {
  await db?.close();
});
beforeEach(async () => {
  await db.exec(
    'truncate kad.attendance,kad.accounts,kad.people,kad.events,kad.items restart identity; update public.kad_changes set revision=0',
  );
  await db.query(
    "insert into kad.accounts(uid,access,display_name) values($1,'admin','Administrator')",
    [admin],
  );
});
const employee = {
  name: 'Pilot One',
  role: 'Pilot',
  joined: today(),
  action: 'add',
  email: 'pilot@demo.invalid',
};
const item = {
  name: 'New nozzle',
  category: 'Parts',
  sku: 'PART-1',
  quantity: 3,
  minimum: 2,
  action: 'add',
};
function client() {
  let revision = 0;
  return async function send(command, body) {
    const result = await call(db, admin, command, body ? { revision, ...body } : undefined);
    revision = result.revision;
    return result;
  };
}
test('Attendance is atomic, date-validated, editable and unique per employee and day', async () => {
  const send = client();
  await send('team', employee);
  const record = { person: 1, status: 'Present', arrival: '08:30', departure: '17:15' };
  const attendance = { day: today(), records: [record] };
  await assert.rejects(send('attendance', { ...attendance, day: offset(today(), 1) }), /date/);
  await assert.rejects(send('attendance', { ...attendance, day: offset(today(), -1) }), /employee/);
  await assert.rejects(
    send('attendance', { ...attendance, records: [{ ...record, departure: '08:11' }] }),
    /times/,
  );
  await assert.rejects(
    send('attendance', { ...attendance, records: [record, { person: 5, status: 'Absent' }] }),
    /employee/,
  );
  assert.equal((await send()).attendance.length, 0);
  assert.equal((await send('attendance', attendance)).attendance[0].arrival, '08:30');
  const changed = await send('attendance', {
    day: today(),
    records: [{ person: 1, status: 'On leave' }],
  });
  assert.equal(changed.attendance.length, 1);
  assert.equal(changed.attendance[0].arrival, null);
  assert.equal(changed.attendance[0].status, 'On leave');
  assert.equal(
    (await send('attendance', { day: today(), records: [{ person: 1, status: 'Unmarked' }] })).attendance
      .length,
    0,
  );
  await send('team', { id: 1, action: 'archive' });
  await assert.rejects(send('attendance', attendance), /employee/);
});

test('Stock movement, threshold changes, duplicate SKUs and stale write protection', async () => {
  const send = client();
  await send('inventory', item);
  await assert.rejects(send('inventory', { ...item, sku: 'part-1' }), /SKU/);
  const issue = { action: 'issue', id: 1, count: 1 };
  await assert.rejects(send('inventory', { ...issue, count: 4 }), /Insufficient/);
  await assert.rejects(send('inventory', { ...issue, count: -4 }), /positive/);
  await assert.rejects(send('inventory', { ...issue, revision: 0 }), /Reload/);
  const changed = await send('inventory', issue);
  assert.equal(changed.items[0].quantity, 2);
  assert.equal(changed.events[0].lowDelta, 1);
  const receipt = await send('inventory', { ...issue, action: 'receive', count: 5 });
  assert.equal(receipt.items[0].quantity, 7);
  assert.equal(receipt.events[0].lowDelta, -1);
  await assert.rejects(send('inventory', { id: 1, action: 'archive' }), /remaining/);
  await send('inventory', { ...item, id: 1, action: 'edit', minimum: 10 });
  await send('inventory', { ...issue, count: 7 });
  assert.deepEqual((await send('inventory', { id: 1, action: 'archive' })).items, []);
});

test('Only linked employees can check in, only against their own identity and server time', async () => {
  const send = client();
  await assert.rejects(call(db, pilot), { code: '42501' });
  await send('team', employee);
  await send('team', { ...employee, email: '', name: 'Another person' });
  await send('attendance', { day: today(), records: [{ person: 2, status: 'Absent' }] });
  await send('inventory', item);
  const own = await call(db, pilot);
  assert.equal(own.access, 'employee');
  assert.equal(own.people.length, 1);
  assert.equal(own.people[0].email, undefined);
  assert.equal(own.items[0].sku, item.sku);
  for (const field of ['events', 'attendance']) assert.deepEqual(own[field], []);
  for (const command of ['attendance', 'profile', 'team', 'inventory', 'clear']) {
    await assert.rejects(call(db, pilot, command, { revision: own.revision }), { code: '42501' });
  }
  const punch = (action) =>
    call(db, pilot, 'punch', { action, person: 2, day: '2000-01-01', arrival: '00:00' });
  await assert.rejects(punch('out'), /unavailable/);
  const entered = await punch('in');
  assert.equal(entered.attendance[0].day, today());
  assert.equal(entered.attendance[0].person, 1);
  assert.match(entered.attendance[0].arrival, /^\d\d:\d\d$/);
  await assert.rejects(punch('in'), /unavailable/);
  const left = await punch('out');
  assert.ok(left.attendance[0].departure);
  await assert.rejects(punch('out'), /unavailable/);
  const result = await send();
  assert.equal(result.attendance[1].status, 'Absent');
  assert.equal(result.events[0].description, 'Pilot One checked out');
  assert.equal(result.revision, own.revision + 2);
  await send('team', { id: 1, action: 'archive' });
  await assert.rejects(call(db, pilot), { code: '42501' });
  await assert.rejects(punch('in'), { code: '42501' });
  assert.equal((await send()).attendance.length, 2);
});

test('Employee registration requires email verification and administrator approval', async () => {
  const send = client();
  await db.query('update auth.users set email_confirmed_at=null where id=$1', [pilot]);
  try {
    await assert.rejects(send('team', employee), /confirm/);
    assert.equal((await send()).people.length, 0);
  } finally {
    await db.query('update auth.users set email_confirmed_at=now() where id=$1', [pilot]);
  }
  await assert.rejects(call(db, pilot), { code: '42501' });
  await send('team', employee);
  assert.equal((await call(db, pilot)).access, 'employee');
});

test('Linking a login is atomic and a job title cannot grant admin rights', async () => {
  const send = client();
  const state = await send('team', { ...employee, role: 'Administrator' });
  assert.equal(state.people[0].email, employee.email);
  assert.equal((await call(db, pilot)).access, 'employee');
  await assert.rejects(send('team', { ...employee, name: 'Duplicate' }), /already assigned/);
  await assert.rejects(
    send('team', { ...employee, action: 'edit', id: 1, email: 'unlinked@example.org' }),
    /confirm/,
  );
  assert.equal((await call(db, pilot)).people.length, 1);
  const updated = await send('team', { ...employee, action: 'edit', id: 1, name: 'Pilot Two' });
  assert.equal(updated.people.length, 1);
  assert.equal((await call(db, pilot)).name, 'Pilot Two');
  await send('team', { ...employee, action: 'edit', id: 1, email: '' });
  await assert.rejects(call(db, pilot), { code: '42501' });
});

test('One identity can use both portals without mixing attendance, profiles or permission checks', async () => {
  const manage = (command, body) => call(db, admin, command, body, 'admin');
  const self = (command, body) => call(db, admin, command, body, 'employee');
  await assert.rejects(self(), { code: '42501' });
  await manage('team', { ...employee, revision: 0 });
  await manage('team', { ...employee, email: 'admin@demo.invalid', name: 'Staff name', revision: 1 });
  await manage('inventory', { ...item, revision: 2 });
  await assert.rejects(call(db, admin), { code: '42501' });
  await assert.rejects(call(db, pilot, undefined, undefined, 'admin'), { code: '42501' });
  await assert.rejects(call(db, pilot, 'profile', { name: 'Other', revision: 3 }, 'admin'), {
    code: '42501',
  });
  await assert.rejects(self('inventory', { ...item, revision: 3 }), { code: '42501' });
  const profile = await manage('profile', { name: 'Admin name', revision: 3 });
  assert.equal(profile.name, 'Admin name');
  assert.equal(profile.people.length, 2);
  assert.equal(profile.items.length, 1);
  const punched = await self('punch', { action: 'in', person: 1 });
  assert.equal(punched.access, 'employee');
  assert.equal(punched.name, 'Staff name');
  assert.deepEqual(
    punched.people.map((p) => p.id),
    [2],
  );
  assert.equal(punched.attendance[0].person, 2);
  assert.deepEqual(punched.items, profile.items);
  assert.deepEqual(punched.events, []);
  assert.deepEqual((await call(db, pilot)).attendance, []);
  assert.equal((await manage()).attendance[0].person, 2);
  const left = await self('punch', { action: 'out' });
  await manage('team', { action: 'archive', id: 2, revision: left.revision });
  await assert.rejects(self(), { code: '42501' });
  assert.equal((await manage()).access, 'admin');
  assert.equal((await manage()).attendance[0].person, 2);
});

test('Realtime exposes only a revision to members and disallows anonymous workspace reads', async () => {
  const publication = await db.query(
    "select schemaname,tablename from pg_publication_tables where pubname='supabase_realtime'",
  );
  assert.deepEqual(publication.rows, [{ schemaname: 'public', tablename: 'kad_changes' }]);
  const asRole = (role, sql, uid = admin) =>
    db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
      await tx.exec('set local role ' + role);
      return (await tx.query(sql)).rows;
    });
  await assert.rejects(asRole('anon', 'select public.kad_state()'), { code: '42501' });
  await assert.rejects(asRole('anon', "select public.kad_state('admin')"), { code: '42501' });
  await assert.rejects(asRole('anon', "select public.kad_apply('profile','{}','admin')"), {
    code: '42501',
  });
  assert.equal(
    (await asRole('authenticated', "select public.kad_state()->>'access' as role"))[0].role,
    'admin',
  );
  await assert.rejects(asRole('authenticated', 'select * from kad.people'), { code: '42501' });
  await assert.rejects(asRole('authenticated', 'update public.kad_changes set revision=1'), {
    code: '42501',
  });
  assert.deepEqual(await asRole('authenticated', 'select * from public.kad_changes', pilot), []);
  assert.deepEqual(await asRole('authenticated', 'select * from public.kad_changes'), [
    { id: 1, revision: 0 },
  ]);
  await client()('profile', { name: 'Test Admin' });
  assert.deepEqual(await asRole('authenticated', 'select * from public.kad_changes'), [
    { id: 1, revision: 1 },
  ]);
});

test('Production requires a project and a publishable key and never serves demo or legacy records', async (t) => {
  const env = {
    SUPABASE_URL: 'https://test.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
  };
  assert.deepEqual(
    configuration({
      NEXT_PUBLIC_SUPABASE_URL: env.SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: env.SUPABASE_PUBLISHABLE_KEY,
    }),
    configuration(env),
  );
  assert.throws(() => configuration({ NODE_ENV: 'production' }), /SUPABASE_URL/);
  assert.throws(() => configuration({ SUPABASE_URL: env.SUPABASE_URL }), /SUPABASE_PUBLISHABLE_KEY/);
  assert.throws(
    () => configuration({ ...env, SUPABASE_PUBLISHABLE_KEY: 'sb_secret_example' }),
    /publishable/,
  );
  const server = (await createApp(env)).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port + '/api/';
  assert.equal((await (await fetch(base + 'config')).json()).demo, false);
  for (const path of ['state', 'demo/state', 'demo/login'])
    assert.equal((await fetch(base + path)).status, 404);
  assert.equal((await fetch(base + 'demo/login', { method: 'POST' })).status, 404);
});
test('Company importer extracts visible content and links on official HTTPS hosts only', () => {
  const page = extract(
    '<title>Sample</title><h1>Drone operations</h1><p>Agricultural services.</p><script>ignored()</script><a href="/about">About us</a><a href="https://example.org">Other</a>',
    origin,
  );
  assert.equal(page.title, 'Sample');
  assert.deepEqual(page.sections, ['Drone operations', 'Agricultural services.']);
  assert.deepEqual(page.links, [{ name: 'About us', href: origin + 'about' }]);
});

test('Employees can issue and receive stock with revision checks but cannot edit the catalog', async () => {
  const send = client();
  await send('team', employee);
  const initial = await send('inventory', item);
  const move = (action, changes = {}) =>
    call(
      db,
      pilot,
      'inventory',
      { id: 1, action, count: 2, revision: initial.revision, ...changes },
      'employee',
    );
  for (const action of ['add', 'edit', 'archive', null, 'unknown'])
    await assert.rejects(move(action), { code: '42501' });
  await assert.rejects(move('issue', { count: 4 }), /Insufficient/);
  await assert.rejects(move('receive', { count: -1 }), /positive/);
  const issued = await move('issue', { note: 'Field use' });
  assert.equal(issued.items[0].quantity, 1);
  assert.deepEqual(issued.events, []);
  assert.equal(issued.sheet, null);
  assert.equal(
    (await db.query('select actor from kad.events order by id desc limit 1')).rows[0].actor,
    pilot,
  );
  await assert.rejects(move('issue'), /Reload/);
  const added = await move('receive', { revision: issued.revision });
  assert.equal(added.items[0].quantity, 3);
  const adminState = await send();
  assert.deepEqual(adminState.items, added.items);
  assert.match(adminState.events[1].detail, /Field use/);
  await send('team', { id: 1, action: 'archive' });
  await assert.rejects(move('receive', { revision: added.revision + 1 }), { code: '42501' });
});
