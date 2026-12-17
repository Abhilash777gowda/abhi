// Paste into a private standalone Google Apps Script project. Do not share this
// project or deploy as a web app. KAD_KEY belongs in Script Properties only.
const KAD = {
  spreadsheet: 'SPREADSHEET_ID',
  gid: 0, // Google tab ID from the link, not its position.
  project: 'SUPABASE_PROJECT_URL',
  publishable: 'SUPABASE_PUBLISHABLE_KEY',
  // Optional overrides: 1-based header row and exact heading text.
  header: 0,
  columns: { name: '', sku: '', category: '', quantity: '', minimum: '' },
};

function previewInventory() {
  const view = readInventory_();
  const heading = (field) => view.index[field] < 0 ? 'none' : view.labels[view.index[field]];
  console.log(JSON.stringify({
    tab: view.sheet.getName(), headerRow: view.header, items: view.rows.length,
    item: heading('name'), quantity: heading('quantity'), sku: heading('sku'),
    category: heading('category'), minimum: heading('minimum'),
    destination: view.separate ? 'Website stock (keeps original formulas)' : heading('quantity'),
  }));
  // Refuse to start if the data changes between preview and installation.
  PropertiesService.getScriptProperties().setProperty('KAD_PREVIEW', fingerprint_(view));
}

function startInventory() {
  const view = readInventory_();
  if (PropertiesService.getScriptProperties().getProperty('KAD_PREVIEW') !== fingerprint_(view))
    throw Error('Run previewInventory first and review the detected columns and row count.');
  const props = PropertiesService.getScriptProperties();
  const mapping = mapping_(view);
  const linked = props.getProperty('KAD_MAPPING');
  if (linked && linked !== mapping)
    throw Error('Sheet or column mapping changed. Review the selected tab and its headings.');
  rpc_('start', { rows: view.rows.map((row) => row.item), hasSku: view.index.sku >= 0 });
  props.setProperty('KAD_MAPPING', mapping);
  syncInventory();
  if (!ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === 'syncInventory'))
    ScriptApp.newTrigger('syncInventory').timeBased().everyMinutes(1).create();
  console.log('Inventory connected. The trigger checks for saved stock changes every minute.');
}

function stopInventory() {
  ScriptApp.getProjectTriggers().forEach((t) => {
    if (t.getHandlerFunction() === 'syncInventory') ScriptApp.deleteTrigger(t);
  });
}

function syncInventory() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const packet = rpc_('pull', {});
    if (packet.idle) return;
    const view = readInventory_();
    const linked = PropertiesService.getScriptProperties().getProperty('KAD_MAPPING');
    if (!linked || linked !== mapping_(view))
      throw Error('Sheet or headings changed. Restore the original mapping before syncing.');
    const plan = changes_(view, packet);
    if (view.separate && view.index.website < 0) {
      const col = view.output + 1;
      if (col > view.sheet.getMaxColumns()) view.sheet.insertColumnAfter(col - 1);
      const header = view.sheet.getRange(view.header, col);
      if (!header.isBlank()) throw Error('The sheet changed during sync. Retry.');
      header.setValue('Website stock');
    }
    for (const edit of plan.edits) {
      const cell = view.sheet.getRange(edit.row, edit.col);
      if (cell.getFormula() || cell.isPartOfMerge() || cell.getDisplayValue() !== edit.before)
        throw Error('Cell changed during sync at row ' + edit.row + '. Review the inventory.');
      cell.setValue(edit.value);
    }
    for (const row of plan.additions) view.sheet.appendRow(row);
    SpreadsheetApp.flush();
    rpc_('ack', { version: packet.version });
  } catch (e) {
    try { rpc_('error', {}); } catch (_) { /* keep the original failure */ }
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function rpc_(operation, payload) {
  const key = PropertiesService.getScriptProperties().getProperty('KAD_KEY');
  if (!key || !/^[a-f0-9]{64}$/.test(key)) throw Error('Set KAD_KEY in Script Properties.');
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(KAD.project))
    throw Error('Check the Supabase project URL.');
  const response = UrlFetchApp.fetch(KAD.project + '/rest/v1/rpc/kad_sheet_sync', {
    method: 'post', contentType: 'application/json', headers: { apikey: KAD.publishable },
    payload: JSON.stringify({ sync_key: key, operation, payload }),
    followRedirects: false, muteHttpExceptions: true,
  });
  const status = response.getResponseCode();
  const body = JSON.parse(response.getContentText());
  if (status !== 200) throw Error('Inventory sync ' + status + ' — ' + (body.message || 'check project settings'));
  return body;
}

function clean_(value) {
  return String(value == null ? '' : value).trim();
}
function normalize_(value) {
  return clean_(value).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
function hash_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map((v) => ('0' + (v & 255).toString(16)).slice(-2)).join('');
}
function mapping_(view) {
  const fields = ['name', 'sku', 'quantity', 'category', 'minimum'];
  return hash_(JSON.stringify([KAD.spreadsheet, KAD.gid, view.separate,
    fields.map((f) => normalize_(view.labels[view.index[f]]))]));
}
function fingerprint_(view) {
  return hash_(JSON.stringify([KAD.spreadsheet, KAD.gid, view.header, view.index, view.separate,
    view.rows.map((r) => r.item)]));
}

function header_(display) {
  const aliases = {
    name: ['item name', 'product name', 'part name', 'material name', 'component name', 'name of item',
      'name of the item', 'name of material', 'spare part name', 'spare parts name',
      'name of spare parts', 'name of product', 'spare name', 'spare parts', 'part', 'items', 'item', 'product', 'component',
      'material', 'particulars', 'item description', 'description', 'name'],
    sku: ['sku', 'item code', 'product code', 'part number', 'part no', 'part code', 'material code', 'item id', 'code'],
    category: ['category', 'item category', 'type', 'group'],
    quantity: ['available quantity', 'available qty', 'balance qty', 'closing qty', 'available stock',
      'current stock', 'stock qty', 'in hand', 'qty in hand', 'present stock', 'stock available',
      'available balance', 'available stock qty', 'stock quantity', 'total quantity', 'total qty',
      'current quantity', 'current qty', 'stock in hand', 'stock on hand', 'closing stock', 'remaining stock', 'balance stock',
      'qty in stock', 'in stock', 'quantity', 'qty', 'stock', 'balance', 'available', 'quantity nos', 'qty nos', 'nos'],
    minimum: ['minimum', 'minimum quantity', 'minimum stock', 'min stock', 'reorder level', 'min qty'],
    website: ['website stock'],
  };
  for (let n = 0; n < Math.min(display.length, KAD.header || 30); n++) {
    if (KAD.header && n !== KAD.header - 1) continue;
    const titles = display[n].map(normalize_);
    const index = {};
    for (const field of Object.keys(aliases)) {
      const forced = KAD.columns[field];
      const names = forced ? [normalize_(forced)] : aliases[field];
      const candidates = names.filter((name) => name && titles.includes(name));
      const selected = candidates[0];
      index[field] = selected ? titles.indexOf(selected) : -1;
      if (field === 'name' && !selected) break;
      if (selected && (titles.lastIndexOf(selected) !== index[field] ||
          (field === 'quantity' && candidates.length > 1)))
        throw Error('Ambiguous ' + field + ' on row ' + (n + 1) + '. Set KAD.header and KAD.columns explicitly.');
    }
    if (index.name < 0 || index.quantity < 0) continue;
    const used = Object.values(index).filter((i) => i >= 0);
    if (new Set(used).size !== used.length ||
        Object.keys(KAD.columns).some((key) => KAD.columns[key] && index[key] < 0))
      throw Error('Check the column overrides. Headings must exist and be distinct.');
    return { index, header: n + 1, labels: display[n] };
  }
  throw Error('Could not detect item and quantity headings. Set KAD.header and KAD.columns.');
}

function readInventory_() {
  const sheet = SpreadsheetApp.openById(KAD.spreadsheet).getSheets().find((s) => s.getSheetId() === KAD.gid);
  if (!sheet) throw Error('Inventory tab not found. Check gid.');
  if (sheet.getName() === 'Master Inventory')
    throw Error('Use the separate MasterInventory.gs connector for this protected register.');
  const range = sheet.getDataRange();
  const display = range.getDisplayValues();
  const values = range.getValues();
  const formulas = range.getFormulas();
  const { header, index, labels } = header_(display);
  const rows = [];
  const seen = new Set();
  const integer = (value, row) => {
    if (!/^\d+$/.test(clean_(value)) || Number(value) > 9999999)
      throw Error('Expected a whole stock quantity between 0 and 9999999 on row ' + row);
    return Number(value);
  };
  for (let n = header; n < display.length; n++) {
    const row = display[n];
    const number = n + 1;
    const name = clean_(row[index.name]);
    const code = clean_(row[index.sku]).toUpperCase();
    if (!name && !code && !clean_(row[index.quantity])) continue;
    if (/^(grand total|total|subtotal|sub total)$/i.test(normalize_(name))) continue;
    if (!name || (index.sku >= 0 && !code)) throw Error('Missing item name or SKU on row ' + number);
    const sku = code || 'KAD-' + hash_(name.toUpperCase()).slice(0, 16).toUpperCase();
    if (seen.has(sku)) throw Error('Duplicate SKU or item name on row ' + number);
    seen.add(sku);
    const category = clean_(row[index.category]) || 'General';
    if (sku.length > 32 || name.length > 80 || category.length > 40)
      throw Error('Item exceeds website length limits on row ' + number);
    const qtyCol = index.website >= 0 && clean_(row[index.website]) ? index.website : index.quantity;
    const quantity = integer(values[n][qtyCol], number);
    const minimum = clean_(row[index.minimum]) ? integer(values[n][index.minimum], number) : 0;
    rows.push({ number, item: { sku, name, category, quantity, minimum }, display: row, formulas: formulas[n] });
  }
  if (!rows.length) throw Error('No inventory rows detected. Check the selected tab.');
  const separate = index.website >= 0 || rows.some((r) => r.formulas[index.quantity]);
  const output = !separate ? index.quantity : index.website < 0 ? labels.length : index.website;
  return { sheet, header, index, labels, rows, separate, output };
}

// Resolve every row by SKU (unique name when the sheet has no SKU). Build the
// entire plan before writing. Absolute quantities make retries idempotent.
function changes_(view, packet) {
  const key = (item) => (view.index.sku < 0 ? item.name : item.sku).trim().toUpperCase();
  const existing = new Map(view.rows.map((row) => [key(row.item), row]));
  const previous = new Map(packet.previous.map((item) => [item.id, item]));
  const items = new Map(packet.items.map((item) => [item.id, item]));
  // Never delete historical rows. A zero-balance archive may arrive in the
  // same delivery as the last issue.
  for (const old of previous.values())
    if (!items.has(old.id)) items.set(old.id, { ...old, quantity: 0 });
  const columns = { ...view.index, quantity: view.output };
  delete columns.website;
  const edits = [];
  const additions = [];
  const used = new Set();
  for (const item of items.values()) {
    const old = previous.get(item.id);
    const row = (old && existing.get(key(old))) || existing.get(key(item));
    if (used.has(key(item))) throw Error('Duplicate item identity in website inventory.');
    used.add(key(item));
    if (old && !row) throw Error('Missing sheet row for ' + old.sku + '. Restore it before retrying.');
    if (row && existing.has(key(item)) && existing.get(key(item)) !== row)
      throw Error('Item rename would overwrite another sheet row.');
    const added = Array(view.labels.length).fill('');
    for (const [field, column] of Object.entries(columns)) {
      if (column < 0) continue;
      const target = item[field];
      // Plain text only, including for new rows.
      const literal = typeof target === 'string' && target.startsWith('=') ? "'" + target : target;
      if (!row) {
        added[column] = literal;
        continue;
      }
      const before = row.display[column] || '';
      const needsCopy = field === 'quantity' && view.separate && !clean_(before);
      if (row.item[field] === target && !needsCopy) continue;
      if (!old || row.item[field] !== old[field])
        throw Error('Conflicting ' + field + ' at row ' + row.number + '. Check the website and sheet.');
      if (row.formulas[column]) throw Error('Formula protected on row ' + row.number);
      edits.push({ row: row.number, col: column + 1, value: literal, before });
    }
    if (!row) additions.push(added);
  }
  return { edits, additions };
}
