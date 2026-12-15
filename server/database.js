import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const indianDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
export const today = () => indianDate.format(new Date());
export const offset = (date, n) => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);

export function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function openDatabase(file, seed = true) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, name TEXT, sample INTEGER, revision INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS people (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, role TEXT NOT NULL, joined TEXT NOT NULL, archived TEXT
    );
    CREATE TABLE IF NOT EXISTS attendance (
      person INTEGER REFERENCES people(id), day TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('Present', 'Absent', 'On leave')),
      arrival TEXT, departure TEXT, PRIMARY KEY(person,day)
    );
    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT NOT NULL,
      sku TEXT NOT NULL UNIQUE COLLATE NOCASE, quantity INTEGER NOT NULL CHECK(quantity >= 0),
      minimum INTEGER NOT NULL CHECK(minimum >= 0), image TEXT, archived INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, day TEXT NOT NULL,
      kind TEXT NOT NULL, description TEXT NOT NULL, detail TEXT NOT NULL,
      teamDelta INTEGER DEFAULT 0, stockDelta INTEGER DEFAULT 0, lowDelta INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS website (id INTEGER PRIMARY KEY, content TEXT, updated INTEGER);
  `);
  if (!db.prepare('SELECT id FROM settings').get()) {
    transaction(db, () => {
      db.prepare('INSERT INTO settings(id,name,sample) VALUES (1,?,?)').run('Abhi Gowda', Number(seed));
      if (seed) sampleData(db);
    });
  }
  return db;
}

export function log(
  db,
  kind,
  description,
  detail,
  { team = 0, stock = 0, low = 0, at = Date.now() } = {},
) {
  db.prepare(
    'INSERT INTO events(at,day,kind,description,detail,teamDelta,stockDelta,lowDelta) VALUES(?,?,?,?,?,?,?,?)',
  ).run(at, indianDate.format(new Date(at)), kind, description, detail, team, stock, low);
}

function sampleData(db) {
  const day = today();
  const earlier = (days, minutes = 0) => Date.now() - days * 86400000 - minutes * 60000;
  const employees = [
    'Ravi Kumar',
    'Priya Reddy',
    'Kiran Gowda',
    'Ananya Rao',
    'Arjun Patel',
    'Deepak Singh',
    'Divya Shetty',
    'Manoj K',
    'Lakshmi Devi',
    'Aditya Nair',
    'Vijay Kumar',
    'Asha Sharma',
    'Sanjay Bhat',
    'Pooja Joshi',
    'Rohan Das',
    'Kavya S',
    'Akash R',
    'Nikhil Jain',
    'Sneha Raj',
    'Naveen Gowda',
    'Mohan Yadav',
    'Meera S',
    'Harish P',
    'Sahana B',
  ];
  const roles = [
    'Drone pilot',
    'Field coordinator',
    'Technician',
    'Operations lead',
    'Drone pilot',
    'Field assistant',
  ];
  const addPerson = db.prepare('INSERT INTO people(name,role,joined) VALUES(?,?,?)');
  employees.forEach((name, i) => {
    const ago = i < 20 ? 60 : [12, 9, 5, 2][i - 20];
    addPerson.run(name, roles[i % roles.length], offset(day, -ago));
    log(db, 'Team', name + ' joined the team', roles[i % roles.length], { team: 1, at: earlier(ago) });
  });
  const mark = db.prepare('INSERT INTO attendance VALUES (?,?,?,?,?)');
  for (let i = 29; i >= 0; i--) {
    const date = offset(day, -i);
    const count = db.prepare('SELECT count(*) AS n FROM people WHERE joined<=?').get(date).n;
    const present = [21, 18, 22, 20, 17, 21, 19, 17, 20, 16, 18, 20, 17, 18][i % 14];
    const leave = i % 3 === 1 ? 2 : 1;
    for (let j = 0; j < count; j++) {
      const id = ((j + 3 * i) % count) + 1;
      mark.run(
        id,
        date,
        j < present ? 'Present' : j < present + leave ? 'On leave' : 'Absent',
        j < present ? '09:00' : null,
        j < present && i ? '17:30' : null,
      );
    }
  }
  const products = [
    ['Drone Battery 6S', 'BAT-006', 'Batteries', 3, 5, 'battery'],
    ['Propeller Set', 'PRP-012', 'Spare parts', 2, 6, 'propeller'],
    ['Spray Nozzle', 'NOZ-008', 'Spraying', 4, 10, 'nozzle'],
    ['10L Spray Tank', 'TNK-010', 'Spraying', 1, 3, 'tank'],
    ['Agriculture Drone 10L', 'DRN-010', 'Drones', 8, 2, null],
    ['Smart Charger', 'CHG-002', 'Electronics', 14, 4, null],
    ['GPS Module', 'GPS-003', 'Electronics', 12, 4, null],
    ['Landing Gear', 'LDG-009', 'Spare parts', 24, 5, null],
    ['Brushless Motor', 'MTR-001', 'Spare parts', 32, 10, null],
    ['Safety Goggles', 'SAF-003', 'Accessories', 35, 8, null],
    ['Hose Connector', 'CON-004', 'Spraying', 86, 16, null],
    ['Filter Mesh', 'FIL-005', 'Spraying', 107, 20, null],
  ];
  const insert = db.prepare(
    'INSERT INTO items(name,sku,category,quantity,minimum,image) VALUES(?,?,?,?,?,?)',
  );
  products.forEach((row) => insert.run(...row));
  for (const [ago, minutes, index, stock, low] of [
    [14, 0, 0, -10, 1],
    [11, 0, 10, 32, 0],
    [9, 0, 2, -8, 1],
    [8, 0, 1, -15, 1],
    [7, 0, 3, 5, -1],
    [6, 0, 10, 20, 0],
    [5, 0, 11, -13, 0],
    [4, 0, 9, 24, 0],
    [3, 0, 1, 9, -1],
    [3, 0, 10, -16, 0],
    [2, 0, 3, -6, 1],
    [1, 0, 1, -8, 1],
    [0, 82, 6, 5, 0],
    [0, 42, 0, -2, 0],
  ]) {
    log(
      db,
      'Inventory',
      products[index][0] + (stock > 0 ? ' restocked' : ' issued'),
      Math.abs(stock) + ' units ' + (stock > 0 ? 'received' : 'issued'),
      { stock, low, at: earlier(ago, minutes) },
    );
  }
  log(
    db,
    'Attendance',
    'Attendance marked for 24 employees',
    day + ' · 21 present, 2 absent, 1 on leave',
    { at: earlier(0, 15) },
  );
}
