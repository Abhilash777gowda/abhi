// Install in a NEW private, standalone Apps Script project. Never replace the
// spreadsheet's Code.gs. This project only writes numbers to individual G cells.
const KAD_MASTER = {
  spreadsheet: 'SPREADSHEET_ID',
  gid: 0,
  project: 'SUPABASE_PROJECT_URL',
  publishable: 'SUPABASE_PUBLISHABLE_KEY',
};

function previewMasterInventory() {
  const view = kadMasterRead_();
  const items = view.rows.map((row) => row.item);
  const total = items.reduce((sum, item) => sum + item.quantity, 0);
  console.log('Master Inventory — ' + items.length + ' unique items, ' + total +
    ' units. TOTAL row ' + view.totalRow + '. Only stock in column G can be updated.');
  PropertiesService.getScriptProperties().setProperty('KAD_MASTER_PREVIEW', kadMasterHash_(items));
}

function startMasterInventory() {
  const props = PropertiesService.getScriptProperties();
  const view = kadMasterRead_();
  const items = view.rows.map((row) => row.item);
  if (props.getProperty('KAD_MASTER_PREVIEW') !== kadMasterHash_(items))
    throw Error('Run previewMasterInventory and review the item count before starting.');
  const binding = kadMasterBinding_(view);
  const old = props.getProperty('KAD_MASTER_BINDING');
  if (old && old !== binding) throw Error('Inventory IDs or target changed. Review before continuing.');
  kadMasterRpc_('start', { rows: items, hasSku: true });
  props.setProperty('KAD_MASTER_BINDING', binding);
  syncMasterInventory();
  if (!ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === 'syncMasterInventory')) {
    const timer = ScriptApp.newTrigger('syncMasterInventory').timeBased().everyMinutes(1).create();
    props.setProperty('KAD_MASTER_TIMER', timer.getUniqueId());
  }
  console.log('Master Inventory sync is enabled. The existing daily alert runs separately.');
}

function stopMasterInventory() {
  kadMasterStandalone_();
  const props = PropertiesService.getScriptProperties();
  const timer = props.getProperty('KAD_MASTER_TIMER');
  if (!timer) return;
  for (const t of ScriptApp.getProjectTriggers()) {
    if (t.getHandlerFunction() === 'syncMasterInventory' && t.getUniqueId() === timer)
      ScriptApp.deleteTrigger(t);
  }
  props.deleteProperty('KAD_MASTER_TIMER');
}

function syncMasterInventory() {
  kadMasterStandalone_();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const packet = kadMasterRpc_('pull', {});
    if (packet.idle) return;
    const view = kadMasterRead_();
    if (PropertiesService.getScriptProperties().getProperty('KAD_MASTER_BINDING') !== kadMasterBinding_(view))
      throw Error('Target, catalog or IDs changed. No stock was written.');
    const plan = kadMasterPlan_(view, packet);
    for (const edit of plan) {
      // A filter, sort or manual change could have moved the item since the read.
      const cell = view.sheet.getRange(edit.row, 7);
      if (cell.getFormula() || cell.isPartOfMerge() || cell.getValue() !== edit.before ||
          kadMasterCode_(view.sheet.getRange(edit.row, 1).getDisplayValue()) !== edit.sku)
        throw Error('Row ' + edit.row + ' changed during sync. Review it before retrying.');
      cell.setValue(edit.quantity);
    }
    if (plan.length) SpreadsheetApp.flush();
    kadMasterRpc_('ack', { version: packet.version });
  } catch (error) {
    try { kadMasterRpc_('error', {}); } catch (_) { /* preserve the original error */ }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

function kadMasterCode_(value) {
  return String(value == null ? '' : value).trim().toUpperCase();
}
function kadMasterNumber_(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 9999999;
}
function kadMasterHash_(value) {
  const text = JSON.stringify([KAD_MASTER.spreadsheet, KAD_MASTER.gid, KAD_MASTER.project, value]);
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map((v) => ('0' + (v & 255).toString(16)).slice(-2)).join('');
}
function kadMasterBinding_(view) {
  return kadMasterHash_(view.rows.map((row) => row.item.sku).sort());
}

function kadMasterStandalone_() {
  if (typeof sendDailyInventoryAlerts === 'function' || SpreadsheetApp.getActiveSpreadsheet())
    throw Error('Use a separate private standalone project. Leave the original alert project untouched.');
}

function kadMasterRead_() {
  kadMasterStandalone_();
  const sheet = SpreadsheetApp.openById(KAD_MASTER.spreadsheet).getSheetByName('Master Inventory');
  if (!sheet || sheet.getSheetId() !== KAD_MASTER.gid)
    throw Error('Master Inventory name or tab ID does not match. No sheet was updated.');
  const last = sheet.getLastRow();
  if (last < 6) throw Error('Expected inventory and a TOTAL row below the row 4 headers.');
  const range = sheet.getRange(4, 1, last - 3, 14);
  const values = range.getValues();
  const headings = ['Item ID', 'Category', 'Location / Room', 'Item Name', 'Number of Books Completed',
    'Brand / Model', 'Qty in Stock', 'Unit', 'Min Reorder Qty', 'Condition', 'Unit Price (₹)',
    'Total Value (₹)', 'Expiry Date', 'UIN / Serial / Expiry / Notes'];
  const normalize = (x) => kadMasterCode_(x).replace(/\s+/g, ' ');
  for (let i = 0; i < headings.length; i++) {
    if (normalize(values[0][i]) !== normalize(headings[i]))
      throw Error('Check row 4, column ' + (i + 1) + '. Expected ' + headings[i] + '.');
  }
  const formulas = range.getFormulas();
  const rows = [];
  const seen = new Set();
  let totalRow;
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const number = i + 4;
    const sku = kadMasterCode_(row[0]);
    const text = (n) => String(row[n] == null ? '' : row[n]).trim();
    if (sku === 'TOTAL') {
      if (totalRow) throw Error('Multiple TOTAL rows. Review the register.');
      totalRow = number;
      continue;
    }
    if (!sku && !text(3) && !text(6)) continue;
    if (totalRow || !sku || !text(3) || !text(1) || seen.has(sku))
      throw Error('Missing, misplaced or duplicate inventory record at row ' + number);
    if (formulas[i][6] || !kadMasterNumber_(row[6]) || !kadMasterNumber_(row[8]))
      throw Error('Check quantity and reorder level at row ' + number + '. Formulas in G are protected.');
    seen.add(sku);
    rows.push({ number, item: {
      sku, name: text(3), category: text(1), room: text(2), model: text(5),
      quantity: row[6], unit: text(7), minimum: row[8],
    } });
  }
  if (!totalRow || !rows.length) throw Error('Expected item rows followed by TOTAL in column A.');
  return { sheet, rows, totalRow };
}

function kadMasterPlan_(view, packet) {
  const old = new Map(packet.previous.map((item) => [item.id, item]));
  const current = new Map(packet.items.map((item) => [item.sku, item]));
  if (old.size !== view.rows.length || current.size !== view.rows.length ||
      packet.items.length !== current.size || packet.previous.length !== old.size)
    throw Error('The linked item list changed. No rows will be added or removed.');
  const edits = [];
  for (const row of view.rows) {
    const item = current.get(row.item.sku);
    const prior = item && old.get(item.id);
    if (!prior || prior.sku !== item.sku || item.name !== row.item.name ||
        !kadMasterNumber_(item.quantity) || row.number < 5 || row.number >= view.totalRow)
      throw Error('Check the item ID and name on row ' + row.number);
    if (item.quantity === prior.quantity) continue; // no website movement for this item
    if (item.quantity === row.item.quantity) continue; // a prior attempt already wrote this quantity
    if (row.item.quantity !== prior.quantity)
      throw Error('Stock was edited directly for ' + item.sku + '. Reconcile it before retrying.');
    edits.push({ row: row.number, sku: item.sku, before: prior.quantity, quantity: item.quantity });
  }
  return edits;
}

function kadMasterRpc_(operation, payload) {
  const key = PropertiesService.getScriptProperties().getProperty('KAD_KEY');
  if (!key || !/^[a-f0-9]{64}$/.test(key)) throw Error('Set KAD_KEY in the private Script Properties.');
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(KAD_MASTER.project))
    throw Error('Check the Supabase project URL.');
  const response = UrlFetchApp.fetch(KAD_MASTER.project + '/rest/v1/rpc/kad_sheet_sync', {
    method: 'post', contentType: 'application/json', headers: { apikey: KAD_MASTER.publishable },
    payload: JSON.stringify({ sync_key: key, operation, payload: { ...payload, layout: 'master-v1' } }),
    followRedirects: false, muteHttpExceptions: true,
  });
  const data = JSON.parse(response.getContentText());
  if (response.getResponseCode() !== 200) throw Error(data.message || 'Check the inventory connection.');
  return data;
}
