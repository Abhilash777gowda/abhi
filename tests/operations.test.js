import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createApp } from '../server/app.js';
import { openDatabase, offset, today } from '../server/database.js';
import { extract, origin } from '../server/company.js';

async function client(t, { file = ':memory:', sample = false, password } = {}) {
  const db = openDatabase(file, sample);
  const server = createApp(db, password).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api/';
  t.after(() => {
    server.close();
    db.close();
  });
  let revision = 0;
  async function send(action, body, code = 200) {
    const result = await fetch(base + action, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json' },
      body: body ? JSON.stringify({ revision, ...body }) : undefined,
    });
    const data = await result.json();
    assert.equal(result.status, code, data.error);
    if (result.ok) revision = data.revision;
    return data;
  }
  return { send, base };
}
const employee = { name: 'Pilot One', joined: today(), role: 'Pilot', action: 'add' };
const item = {
  name: 'New nozzle',
  category: 'Parts',
  sku: 'PART-1',
  quantity: 3,
  minimum: 2,
  action: 'add',
};

test('Attendance is atomic, date-validated, editable and unique per employee and day', async (t) => {
  const { send } = await client(t);
  await send('team', employee);
  const record = { person: 1, status: 'Present', arrival: '08:30', departure: '17:15' };
  const attendance = { day: today(), records: [record] };
  await send('attendance', { ...attendance, day: offset(today(), 1) }, 400);
  await send('attendance', { ...attendance, day: offset(today(), -1) }, 400);
  await send('attendance', { ...attendance, records: [{ ...record, departure: '08:11' }] }, 400);
  await send('attendance', { ...attendance, records: [record, { person: 5, status: 'Absent' }] }, 400);
  assert.equal((await send('state')).attendance.length, 0);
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
  await send('attendance', attendance, 400);
});

test('Stock movement and thresholds update together, with duplicate SKU, negative stock and stale edit protection', async (t) => {
  const { send } = await client(t);
  await send('inventory', item);
  await send('inventory', { ...item, sku: 'part-1' }, 400);
  const issue = { action: 'issue', id: 1, count: 1 };
  await send('inventory', { ...issue, count: 4 }, 400);
  await send('inventory', { ...issue, count: -4 }, 400);
  await send('inventory', { ...issue, revision: 0 }, 409);
  const changed = await send('inventory', issue);
  assert.equal(changed.items[0].quantity, 2);
  assert.equal(changed.events[0].lowDelta, 1);
  const receipt = await send('inventory', { ...issue, action: 'receive', count: 5 });
  assert.equal(receipt.items[0].quantity, 7);
  assert.equal(receipt.events[0].lowDelta, -1);
  await send('inventory', { id: 1, action: 'archive' }, 400);
  await send('inventory', { ...item, id: 1, action: 'edit', minimum: 10 });
  await send('inventory', { ...issue, count: 7 });
  assert.deepEqual((await send('inventory', { id: 1, action: 'archive' })).items, []);
});

test('Crew and inventory survive DB close and reopen without reseeding', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'operations-'));
  const file = join(folder, 'records.sqlite');
  try {
    await t.test('write both records', async (sub) => {
      const { send } = await client(sub, { file });
      await send('inventory', item);
      await send('team', employee);
    });
    await t.test('read after restart', async (sub) => {
      const { send } = await client(sub, { file, sample: true });
      const state = await send('state');
      assert.equal(state.people.length, 1);
      assert.equal(state.people[0].name, employee.name);
      assert.equal(state.items[0].sku, item.sku);
      assert.equal(state.sample, 0);
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('Sample workspace clear requires confirmation and is one-time', async (t) => {
  const { send } = await client(t, { sample: true });
  const data = await send('state');
  assert.equal(data.people.length, 24);
  assert.equal(data.attendance.filter((a) => a.status === 'Present' && a.day === today()).length, 21);
  assert.equal(data.items.filter((i) => i.quantity <= i.minimum).length, 4);
  await send('clear', { confirm: '' }, 400);
  const reset = await send('clear', { confirm: 'CLEAR' });
  for (const key of ['attendance', 'people', 'events', 'items']) assert.deepEqual(reset[key], []);
  await send('team', employee);
  await send('clear', { confirm: 'CLEAR' }, 400);
});
test('Optional administrator access covers API requests', async (t) => {
  const { base } = await client(t, { password: 'test-only' });
  assert.equal((await fetch(base + 'state')).status, 401);
  const headers = { authorization: 'Basic ' + Buffer.from('admin:test-only').toString('base64') };
  assert.equal((await fetch(base + 'state', { headers })).status, 200);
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
