const indianDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
export const today = () => indianDate.format(new Date());
export const offset = (date, n) => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);

// Fictional, disposable data for the local PostgreSQL preview only.
export function sampleData() {
  const people = [],
    items = [],
    attendance = [],
    events = [];
  function log(kind, description, detail, { team = 0, stock = 0, low = 0, at = Date.now() } = {}) {
    events.push({
      id: events.length + 1,
      kind,
      description,
      detail,
      teamDelta: team,
      stockDelta: stock,
      lowDelta: low,
      at,
      day: indianDate.format(new Date(at)),
    });
  }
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
  employees.forEach((name, i) => {
    const ago = i < 20 ? 60 : [12, 9, 5, 2][i - 20];
    people.push({ id: i + 1, name, role: roles[i % roles.length], joined: offset(day, -ago) });
    log('Team', name + ' joined the team', roles[i % roles.length], { team: 1, at: earlier(ago) });
  });
  for (let i = 29; i >= 0; i--) {
    const date = offset(day, -i);
    const count = people.filter((p) => p.joined <= date).length;
    const present = [21, 18, 22, 20, 17, 21, 19, 17, 20, 16, 18, 20, 17, 18][i % 14];
    const leave = i % 3 === 1 ? 2 : 1;
    for (let j = 0; j < count; j++) {
      const id = ((j + 3 * i) % count) + 1;
      if (i === 0 && id === 1) continue; // Leave the demo employee free to check in.
      attendance.push({
        person: id,
        day: date,
        status: j < present ? 'Present' : j < present + leave ? 'On leave' : 'Absent',
        arrival: j < present ? '09:00' : null,
        departure: j < present && i ? '17:30' : null,
      });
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
  products.forEach(([name, sku, category, quantity, minimum, image], i) =>
    items.push({ id: i + 1, name, sku, category, quantity, minimum, image, archived: false }),
  );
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
      'Inventory',
      products[index][0] + (stock > 0 ? ' restocked' : ' issued'),
      Math.abs(stock) + ' units ' + (stock > 0 ? 'received' : 'issued'),
      { stock, low, at: earlier(ago, minutes) },
    );
  }
  log('Attendance', 'Attendance marked for 23 employees', day + ' · 20 present, 2 absent, 1 on leave', {
    at: earlier(0, 15),
  });
  return { people, items, attendance, events };
}
