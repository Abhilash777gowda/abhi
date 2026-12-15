import express from 'express';
import { timingSafeEqual, createHash } from 'node:crypto';
import { log, transaction, today } from './database.js';
import { companyHandler } from './company.js';

function check(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status });
}
function label(input, field, max = 80) {
  check(
    typeof input === 'string' && input.trim() && input.trim().length <= max,
    'Enter a valid ' + field + '.',
  );
  return input.trim();
}
function amount(value) {
  check(
    Number.isSafeInteger(value) && value >= 0 && value <= 9999999,
    'Use a whole number between 0 and 9,999,999.',
  );
  return value;
}
const validDate = (day) =>
  typeof day === 'string' &&
  /^\d{4}-\d\d-\d\d$/.test(day) &&
  Number.isFinite(Date.parse(day)) &&
  new Date(day).toISOString().slice(0, 10) === day &&
  day >= '1900-01-01' &&
  day <= today();
const low = (item) => Number(item.quantity <= item.minimum);
const hash = (str) => createHash('sha256').update(str).digest();

function readState(db) {
  return {
    today: today(),
    ...db.prepare('SELECT name,sample,revision FROM settings').get(),
    people: db.prepare('SELECT * FROM people ORDER BY id').all(),
    items: db.prepare('SELECT * FROM items WHERE archived=0 ORDER BY id').all(),
    attendance: db.prepare('SELECT * FROM attendance ORDER BY day DESC,person').all(),
    events: db.prepare('SELECT * FROM events ORDER BY at DESC,id DESC').all(),
  };
}

function updatePeople(db, body) {
  const { id, action } = body;
  if (action === 'add') {
    const name = label(body.name, 'name', 60),
      role = label(body.role, 'role', 50);
    const joined = body.joined;
    check(validDate(joined), 'Select a joining date up to today.');
    db.prepare('INSERT INTO people(name,role,joined) VALUES (?,?,?)').run(name, role, joined);
    log(db, 'Team', name + ' joined the team', role, { team: 1 });
    return;
  }
  const person = db.prepare('SELECT * FROM people WHERE id=? AND archived IS NULL').get(amount(id));
  check(person, 'Employee not found.', 404);
  if (action === 'archive') {
    db.prepare('UPDATE people SET archived=? WHERE id=?').run(today(), id);
    log(db, 'Team', person.name + ' archived', person.role, { team: -1 });
  } else {
    check(action === 'edit', 'Unknown team action.');
    const name = label(body.name, 'name', 60),
      role = label(body.role, 'role', 50);
    db.prepare('UPDATE people SET name=?, role=? WHERE id=?').run(name, role, id);
    log(db, 'Team', 'Updated ' + name, role);
  }
}

function updateAttendance(db, { day, records }) {
  check(validDate(day), 'Choose a date up to today.');
  check(Array.isArray(records) && records.length > 0, 'Select at least one attendance entry.');
  const find = db.prepare(
    'SELECT * FROM people WHERE id=? AND joined<=? AND (archived IS NULL OR archived>=?)',
  );
  const upsert = db.prepare(
    'INSERT OR REPLACE INTO attendance(person,day,status,arrival,departure) VALUES(?,?,?,?,?)',
  );
  const clear = db.prepare('DELETE FROM attendance WHERE person=? AND day=?');
  const seen = new Set();
  let name;
  for (const record of records) {
    check(record && typeof record === 'object', 'Invalid attendance record.');
    const { person, status, arrival, departure } = record;
    const employee = find.get(amount(person), day, day);
    if (employee?.archived === day) {
      check(
        db.prepare('SELECT 1 FROM attendance WHERE person=? AND day=?').get(person, day),
        'This employee is archived.',
      );
    }
    check(employee && !seen.has(person), 'Invalid or repeated employee for this date.');
    name = employee.name;
    seen.add(person);
    if (status === 'Unmarked') {
      clear.run(person, day);
      continue;
    }
    check(['Present', 'Absent', 'On leave'].includes(status), 'Select an attendance status.');
    const validTime = (t) => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
    if (arrival || departure) {
      check(
        status === 'Present' && validTime(arrival),
        'Enter a valid check-in for a present employee.',
      );
      check(
        !departure || (validTime(departure) && departure > arrival),
        'Check-out must be later than check-in.',
      );
    }
    upsert.run(person, day, status, arrival || null, departure || null);
  }
  const detail = records.length === 1 ? name + ' · ' + records[0].status : records.length + ' employees';
  log(db, 'Attendance', 'Attendance updated for ' + detail, day);
}

function updateInventory(db, body) {
  const { id, action } = body;
  const item =
    action === 'add'
      ? null
      : db.prepare('SELECT * FROM items WHERE id=? AND archived=0').get(amount(id));
  check(item || action === 'add', 'Item not found.', 404);
  if (action === 'archive') {
    check(!item.quantity, 'Issue the remaining units before archiving.');
    db.prepare('UPDATE items SET archived=1 WHERE id=?').run(id);
    log(db, 'Inventory', item.name + ' archived', item.sku, { low: -low(item) });
  } else if (action === 'receive' || action === 'issue') {
    const count = amount(body.count);
    check(count > 0, 'Quantity must be at least one.');
    const delta = (action === 'receive' ? 1 : -1) * count;
    const quantity = item.quantity + delta;
    check(quantity >= 0, 'Insufficient stock. Only ' + item.quantity + ' available.');
    amount(quantity);
    const note = body.note ? label(body.note, 'note', 150) : '';
    db.prepare('UPDATE items SET quantity=? WHERE id=?').run(quantity, id);
    log(
      db,
      'Inventory',
      item.name + (delta > 0 ? ' restocked' : ' issued'),
      [
        item.sku,
        count + ' unit' + (count === 1 ? '' : 's') + (delta > 0 ? ' received' : ' issued'),
        note,
      ]
        .filter(Boolean)
        .join(' · '),
      { stock: delta, low: low({ ...item, quantity }) - low(item) },
    );
  } else {
    check(action === 'add' || action === 'edit', 'Unknown inventory action.');
    const name = label(body.name, 'item name'),
      category = label(body.category, 'category', 40),
      sku = label(body.sku, 'SKU', 32).toUpperCase();
    const minimum = amount(body.minimum);
    check(
      !db.prepare('SELECT id FROM items WHERE sku=? AND id!=?').get(sku, item?.id || 0),
      'This SKU is already in use.',
    );
    if (!item) {
      const quantity = amount(body.quantity);
      db.prepare('INSERT INTO items(name,sku,category,quantity,minimum) VALUES(?,?,?,?,?)').run(
        name,
        sku,
        category,
        quantity,
        minimum,
      );
      log(db, 'Inventory', name + ' added', sku + ' · ' + quantity + ' opening units', {
        stock: quantity,
        low: low({ quantity, minimum }),
      });
    } else {
      db.prepare('UPDATE items SET name=?,category=?,sku=?,minimum=? WHERE id=?').run(
        name,
        category,
        sku,
        minimum,
        id,
      );
      log(db, 'Inventory', name + ' updated', sku, { low: low({ ...item, minimum }) - low(item) });
    }
  }
}

export function createApp(db, password) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'SAMEORIGIN');
    if (password) {
      const expected = 'Basic ' + Buffer.from('admin:' + password).toString('base64');
      if (!timingSafeEqual(hash(expected), hash(req.get('authorization') || '')))
        return res
          .set('WWW-Authenticate', 'Basic realm="Krishi Abhi Drones"')
          .status(401)
          .send('Administrator access required.');
    }
    next();
  });
  app.use('/api', express.json({ limit: '1mb' }), (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.get('/api/state', (req, res) => res.json(readState(db)));
  app.get('/api/company', companyHandler(db));
  const commands = {
    team: updatePeople,
    attendance: updateAttendance,
    inventory: updateInventory,
    profile: (db, body) =>
      db.prepare('UPDATE settings SET name=?').run(label(body.name, 'profile name', 50)),
    clear: (db, body) => {
      check(
        db.prepare('SELECT sample FROM settings').get().sample && body.confirm === 'CLEAR',
        'Confirm clearing the sample workspace.',
      );
      db.exec(
        'DELETE FROM attendance; DELETE FROM people; DELETE FROM items; DELETE FROM events; UPDATE settings SET sample=0',
      );
    },
  };
  app.post('/api/:action', (req, res) => {
    check(
      req.is('application/json') && req.body && typeof req.body === 'object',
      'A JSON request is required.',
    );
    check(Object.hasOwn(commands, req.params.action), 'Unknown action.', 404);
    transaction(db, () => {
      check(
        req.body.revision === db.prepare('SELECT revision FROM settings').get().revision,
        'Records changed in another window. Reload and try again.',
        409,
      );
      commands[req.params.action](db, req.body);
      db.exec('UPDATE settings SET revision=revision+1');
    });
    res.json(readState(db));
  });
  app.use('/api', (_, res) => res.status(404).json({ error: 'Not found.' }));
  app.use((error, req, res, next) => {
    if (!error.status) console.error(error);
    res
      .status(error.status || 500)
      .json({
        error:
          error.status === 400 && error.type
            ? 'Invalid request.'
            : error.status
              ? error.message
              : 'Could not save your changes.',
      });
  });
  return app;
}
