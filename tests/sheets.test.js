import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { previewDatabase, call, admin, employee } from '../server/demo.js';
import { today } from '../server/database.js';

// Run the actual Apps Script against a small in-memory spreadsheet.
const source = await readFile(new URL('../integrations/Inventory.gs', import.meta.url), 'utf8');
function workbook(values, formulas = []) {
  const cells = new Map();
  const props = new Map();
  const sheet = {
    getSheetId: () => 0,
    getName: () => 'Inventory',
    getMaxColumns: () => 100,
    getDataRange: () => ({
      getValues: () => values,
      getDisplayValues: () => values.map((row) => row.map(String)),
      getFormulas: () => values.map((row, i) => formulas[i] ?? row.map(() => '')),
    }),
    appendRow: (row) => values.push(Array.from(row)),
    getRange(r, c) {
      const row = values[r - 1];
      return {
        getFormula: () => formulas[r - 1]?.[c - 1] ?? '',
        getDisplayValue: () => String(row[c - 1] ?? ''),
        isBlank: () => !row[c - 1],
        isPartOfMerge: () => false,
        setValue(value) {
          cells.set([r, c].join(','), value);
          row[c - 1] = value;
        },
      };
    },
  };
  const app = vm.createContext({
    SpreadsheetApp: { openById: () => ({ getSheets: () => [sheet] }), flush() {} },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => props.get(k),
        setProperty: (k, v) => props.set(k, v),
      }),
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      computeDigest: (algorithm, data) => [...createHash(algorithm).update(data).digest()],
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  });
  vm.runInContext(source, app);
  props.set('KAD_MAPPING', app.mapping_(app.readInventory_()));
  return { app, cells };
}

test('Initial sheet import, employee issue, retry and concurrent edit reach the right tab in order', async (t) => {
  const db = await previewDatabase(false);
  t.after(() => db.close());
  const query = async (text, params = []) => (await db.query(text, params)).rows[0];
  const pair = async () => (await query('select kad.new_sheet_key() as token')).token;
  const key = await pair();
  const rpc = (operation, payload = {}, token = key) =>
    db.transaction(async (tx) => {
      await tx.exec('set local role anon');
      return (
        await tx.query('select public.kad_sheet_sync($1,$2,$3) as data', [
          token,
          operation,
          JSON.stringify(payload),
        ])
      ).rows[0].data;
    });
  for (const role of ['anon', 'authenticated']) {
    for (const sql of ['select kad.new_sheet_key()', 'select * from kad.inventory_sync'])
      await assert.rejects(
        db.transaction(async (tx) => {
          await tx.exec('set local role ' + role);
          await tx.query(sql);
        }),
        { code: '42501' },
      );
  }
  await assert.rejects(rpc('pull', {}, null), { code: '42501' });
  await assert.rejects(rpc('start', {}, 'invalid'), { code: '42501' });
  const values = [
    ['Store report'],
    ['Part No', 'Product name', 'Available qty', 'Bin'],
    ['A-11', 'Battery', 5, 'East'],
    ['B-22', 'Tank', 12, 'West'],
  ];
  const { app, cells } = workbook(values);
  const rows = app.readInventory_().rows.map((r) => r.item);
  await assert.rejects(rpc('start', { rows: [rows[0], rows[0]] }), /Duplicate/);
  assert.equal((await call(db, admin)).items.length, 0);
  await rpc('start', { rows });
  await rpc('start', { rows: [{ ...rows[0], sku: 'NEW' }] });
  const initial = await rpc('pull');
  assert.equal(initial.items.length, 2);
  assert.equal(initial.items[0].quantity, 5);
  assert.deepEqual(Object.keys(initial).sort(), ['items', 'previous', 'version']);
  assert.deepEqual(Object.keys(initial.items[0]).sort(), [
    'archived',
    'category',
    'id',
    'minimum',
    'name',
    'quantity',
    'sku',
  ]);
  await rpc('ack', { version: initial.version });
  assert.equal((await rpc('pull')).idle, true);
  const before = await call(db, admin);
  const team = await call(db, admin, 'team', {
    action: 'add',
    email: 'pilot@demo.invalid',
    role: 'Pilot',
    joined: today(),
    name: 'Test Member',
    revision: before.revision,
  });
  const id = initial.items[0].id;
  const first = await call(
    db,
    employee,
    'inventory',
    {
      action: 'issue',
      count: 3,
      id,
      revision: team.revision,
    },
    'employee',
  );
  assert.equal(first.sheet, null);
  assert.equal((await call(db, admin)).sheet.pending, true);
  const packet = await rpc('pull');
  values.push(values.splice(2, 1)[0]); // A supervisor sorted the sheet.
  let ack;
  app.rpc_ = (op, payload) => {
    if (op === 'pull') return packet;
    if (op === 'ack') ack = payload;
  };
  app.syncInventory();
  assert.equal(values[3][2], 2);
  assert.deepEqual([...cells], [['4,3', 2]]);
  assert.equal(ack.version, packet.version);
  await call(db, admin, 'inventory', { action: 'receive', count: 6, id, revision: first.revision });
  await rpc('error');
  assert.ok((await call(db, admin)).sheet.error);
  assert.deepEqual(await rpc('pull'), packet);
  cells.clear();
  app.syncInventory();
  assert.equal(cells.size, 0);
  await assert.rejects(rpc('ack', { version: packet.version + 1 }), /Unexpected/);
  await rpc('ack', ack);
  const next = await rpc('pull');
  assert.equal(next.items[0].quantity, 8);
  app.rpc_ = (op, payload) => (op === 'pull' ? next : (ack = payload));
  app.syncInventory();
  await rpc('ack', ack);
  assert.equal(values[3][2], 8);
  assert.equal((await call(db, admin)).sheet.pending, false);
  const rotated = await pair();
  await assert.rejects(rpc('pull'), { code: '42501' });
  assert.equal((await rpc('pull', {}, rotated)).idle, true);
});

test('Formulas are preserved, new items append once and conflicting manual edits stop delivery', () => {
  const values = [
    ['Item Name', 'Stock', 'Location'],
    ['Drone', 8, 'North'],
  ];
  const { app } = workbook(values, [[], ['', '=10-2', '']]);
  const old = { ...app.readInventory_().rows[0].item, id: 1 };
  const packet = {
    previous: [old],
    items: [
      { ...old, quantity: 6 },
      { ...old, id: 2, name: 'Cable', sku: 'CBL', quantity: 10 },
    ],
    version: 1,
  };
  app.rpc_ = (op) => (op === 'pull' ? packet : {});
  app.syncInventory();
  app.syncInventory();
  assert.deepEqual(values, [
    ['Item Name', 'Stock', 'Location', 'Website stock'],
    ['Drone', 8, 'North', 6],
    ['Cable', '', '', 10],
  ]);
  values[1][3] = 100;
  assert.throws(() => app.syncInventory(), /Conflicting quantity/);
  assert.equal(values[1][3], 100);
});

test('Invalid headings, duplicate keys, fractional stock and stale previews cannot seed inventory', () => {
  const values = [
    ['Product', 'Qty'],
    ['Tank', 5],
  ];
  const { app } = workbook(values);
  assert.throws(() => app.startInventory(), /previewInventory/);
  app.previewInventory();
  values[1][1] = 6;
  assert.throws(() => app.startInventory(), /previewInventory/);
  values[1][1] = 1.5;
  assert.throws(() => app.readInventory_(), /whole/);
  values[1][1] = 8;
  values.push(['TANK', 1]);
  assert.throws(() => app.readInventory_(), /Duplicate/);
  values[0].push('Balance');
  assert.throws(() => app.readInventory_(), /Ambiguous/);
  values[0] = ['unrelated', 'headings'];
  assert.throws(() => app.readInventory_(), /detect/);
});

test('Preview has no remote writes and starting twice schedules one trigger for the correct tab', () => {
  const { app } = workbook([
    ['SKU', 'Name', 'Stock'],
    ['K-1', 'Rotor', 3],
  ]);
  const requests = [];
  const triggers = [];
  app.ScriptApp = {
    getProjectTriggers: () => triggers,
    newTrigger: (name) => ({
      timeBased() {
        return this;
      },
      everyMinutes(n) {
        assert.equal(n, 1);
        return this;
      },
      create() {
        triggers.push({ getHandlerFunction: () => name });
      },
    }),
  };
  app.rpc_ = (op, payload) => {
    requests.push([op, payload]);
    return op === 'pull' ? { idle: true } : { ready: true };
  };
  app.previewInventory();
  assert.equal(requests.length, 0);
  app.startInventory();
  app.startInventory();
  assert.equal(requests[0][1].rows[0].sku, 'K-1');
  assert.equal(requests[0][1].hasSku, true);
  assert.equal(triggers.length, 1);
  assert.equal(triggers[0].getHandlerFunction(), 'syncInventory');
  vm.runInContext('KAD.gid=55', app);
  assert.throws(() => app.previewInventory(), /tab not found/);
});
