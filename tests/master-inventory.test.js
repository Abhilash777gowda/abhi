import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { previewDatabase, call, admin, employee } from '../server/demo.js';
import { today } from '../server/database.js';

const source = await readFile(new URL('../integrations/MasterInventory.gs', import.meta.url), 'utf8');
const headers = [
  'Item ID',
  'Category',
  'Location / Room',
  'Item Name',
  'Number of Books Completed',
  'Brand / Model',
  'Qty in Stock',
  'Unit',
  'Min Reorder Qty',
  'Condition',
  'Unit Price (₹)',
  'Total Value (₹)',
  'Expiry Date',
  'UIN / Serial / Expiry / Notes',
];

function masterWorkbook(
  { values, formulas } = {
    values: [
      [],
      [],
      [],
      [...headers],
      ['P-1', 'Spares', 'Store', 'Propeller', 1, 'Standard', 3, 'Units', 1, 'Good', 2, 6, '', 'Private'],
      ['P-2', 'Spares', 'Office', 'Propeller', 0, 'XL', 0, 'Units', 2, 'Good', 3, 0, '', ''],
      ['TOTAL', '', '', '2 Line Items', '', '', 3],
    ],
    formulas: [[], [], [], [], [], [], ['', '', '', '=COUNTA(D5:D6)', '', '', '=SUM(G5:G6)']],
  },
) {
  const properties = new Map();
  const triggers = ['sendDailyInventoryAlerts'];
  const writes = [];
  const sheet = {
    getSheetId: () => 0,
    getLastRow: () => values.length,
    getRange(r, c, n, width) {
      if (n) {
        assert.deepEqual([r, c, n, width], [4, 1, values.length - 3, 14]);
        return { getValues: () => values.slice(3), getFormulas: () => formulas.slice(3) };
      }
      return {
        getValue: () => values[r - 1][c - 1],
        getDisplayValue: () => String(values[r - 1][c - 1]),
        getFormula: () => formulas[r - 1][c - 1] || '',
        isPartOfMerge: () => false,
        setValue(v) {
          assert.equal(c, 7);
          assert.ok(r >= 5 && r < values.length);
          assert.ok(Number.isInteger(v));
          writes.push([r, c, v]);
          values[r - 1][c - 1] = v;
        },
      };
    },
  };
  const app = vm.createContext({
    SpreadsheetApp: {
      getActiveSpreadsheet: () => null,
      openById: () => ({ getSheetByName: (name) => (name === 'Master Inventory' ? sheet : null) }),
      flush() {},
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => properties.get(k),
        setProperty: (k, v) => properties.set(k, v),
        deleteProperty: (k) => properties.delete(k),
      }),
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, s) => [...createHash(alg).update(s).digest()],
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ScriptApp: {
      getProjectTriggers: () =>
        triggers.map((name) => ({ getHandlerFunction: () => name, getUniqueId: () => name + 1 })),
      newTrigger: (name) => ({
        timeBased() {
          return this;
        },
        everyMinutes(n) {
          assert.equal(n, 1);
          return this;
        },
        create() {
          triggers.push(name);
          return { getUniqueId: () => name + 1 };
        },
      }),
      deleteTrigger: (t) => triggers.splice(triggers.indexOf(t.getHandlerFunction()), 1),
    },
  });
  vm.runInContext(source, app);
  return { app, values, formulas, triggers, writes, sheet };
}

test('Protected master sync never edits alert fields, totals or other triggers', async (t) => {
  const db = await previewDatabase(false);
  t.after(() => db.close());
  const pair = async () =>
    (await db.query('select kad.connect_master_inventory() as token')).rows[0].token;
  const token = await pair();
  await assert.rejects(pair(), /already exists/);
  async function rpc(operation, payload = {}, layout = 'master-v1') {
    return db.transaction(async (tx) => {
      await tx.exec('set local role anon');
      return (
        await tx.query('select public.kad_sheet_sync($1,$2,$3) as data', [
          token,
          operation,
          JSON.stringify({ ...payload, layout }),
        ])
      ).rows[0].data;
    });
  }
  await assert.rejects(rpc('pull', {}, 'generic'), /Wrong connector/);
  const { app, values, writes, triggers } = masterWorkbook();
  const original = structuredClone(values);
  let input, packet, ack;
  app.kadMasterRpc_ = (op, payload) => {
    if (op === 'start') input = payload;
    if (op === 'pull') return packet ?? { idle: true };
    if (op === 'ack') ack = payload;
  };
  assert.throws(() => app.startMasterInventory(), /preview/);
  app.previewMasterInventory();
  app.startMasterInventory();
  app.startMasterInventory();
  assert.deepEqual(triggers, ['sendDailyInventoryAlerts', 'syncMasterInventory']);
  assert.equal(input.rows.length, 2);
  assert.deepEqual(Object.keys(input.rows[0]).sort(), [
    'category',
    'minimum',
    'model',
    'name',
    'quantity',
    'room',
    'sku',
    'unit',
  ]);
  await rpc('start', input);
  packet = await rpc('pull');
  app.syncMasterInventory();
  assert.equal(writes.length, 0);
  await rpc('ack', ack);
  const initial = await call(db, admin);
  assert.equal(initial.items[1].master.room, 'Office');
  assert.equal(initial.items[1].minimum, 2);
  await assert.rejects(
    call(db, admin, 'inventory', {
      id: initial.items[1].id,
      action: 'archive',
      revision: initial.revision,
    }),
    /Only stock movements/,
  );
  const team = await call(db, admin, 'team', {
    action: 'add',
    name: 'Pilot',
    role: 'Pilot',
    joined: today(),
    email: 'pilot@demo.invalid',
    revision: initial.revision,
  });
  const received = await call(db, employee, 'inventory', {
    id: initial.items[1].id,
    action: 'receive',
    count: 5,
    revision: team.revision,
  });
  await call(db, admin, 'inventory', {
    action: 'add',
    name: 'Website only',
    sku: 'LOCAL',
    category: 'Parts',
    quantity: 2,
    minimum: 1,
    revision: received.revision,
  });
  packet = await rpc('pull');
  assert.equal(packet.items.length, 2);
  values[5][6] = 1;
  assert.throws(() => app.syncMasterInventory(), /edited directly/);
  assert.equal(writes.length, 0);
  values[5][6] = 0;
  app.syncMasterInventory();
  app.syncMasterInventory();
  assert.deepEqual(writes, [[6, 7, 5]]);
  original[5][6] = 5;
  assert.deepEqual(values, original);
  await rpc('ack', ack);
  app.stopMasterInventory();
  assert.deepEqual(triggers, ['sendDailyInventoryAlerts']);
});

test('Master sync stops on changed columns, formula stock, duplicate IDs or wrong tab', () => {
  const { app, formulas, values, sheet, writes } = masterWorkbook();
  values[3][6] = 'Condition';
  assert.throws(() => app.previewMasterInventory(), /row 4/);
  values[3][6] = 'Qty in Stock';
  formulas[4][6] = '=1+2';
  assert.throws(() => app.previewMasterInventory(), /protected/);
  formulas[4][6] = '';
  values[5][0] = 'P-1';
  assert.throws(() => app.previewMasterInventory(), /duplicate/);
  values[5][0] = 'P-2';
  sheet.getSheetId = () => 23;
  assert.throws(() => app.previewMasterInventory(), /tab ID/);
  assert.equal(writes.length, 0);
});

test('Installing in a bound project stops before touching existing automation', () => {
  const { app, triggers, writes } = masterWorkbook();
  app.SpreadsheetApp.getActiveSpreadsheet = () => ({});
  assert.throws(() => app.previewMasterInventory(), /standalone project/);
  triggers.push('syncMasterInventory');
  assert.throws(() => app.stopMasterInventory(), /standalone project/);
  assert.throws(() => app.syncMasterInventory(), /standalone project/);
  app.SpreadsheetApp.getActiveSpreadsheet = () => null;
  app.sendDailyInventoryAlerts = () => assert.fail('Never run the daily alerts');
  assert.throws(() => app.startMasterInventory(), /standalone project/);
  assert.throws(() => app.syncMasterInventory(), /standalone project/);
  assert.deepEqual(triggers, ['sendDailyInventoryAlerts', 'syncMasterInventory']);
  assert.deepEqual(writes, []);
});
