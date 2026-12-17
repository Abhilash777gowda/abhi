import { useState, useEffect } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Globe,
  PenLine,
  Plus,
  RefreshCw,
  Settings2,
  Users,
} from 'lucide-react';
import {
  type ViewProps,
  type Entry,
  type Data,
  Empty,
  PageHeading,
  SearchBox,
  Select,
  Export,
  Thumb,
  EventRows,
  formatDate,
  initials,
  statuses,
  inclusive,
  low,
  matches,
  timeStamp,
  dateShift,
} from './shared';

const employeeCode = (id: number) => 'EMP-' + String(id).padStart(3, '0');

export function Attendance({ data, save, busy, go }: ViewProps) {
  const [day, setDay] = useState(data.today);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('All statuses');
  const [edits, setEdits] = useState<Record<number, Entry>>({});
  const rows = data.people
    .filter(
      (p) =>
        inclusive(p, day) &&
        (p.archived !== day || data.attendance.some((a) => a.day === day && a.person === p.id)),
    )
    .map((p) => {
      const saved = data.attendance.find((e) => e.person === p.id && e.day === day);
      const record: Entry = edits[p.id] || saved || { person: p.id, day, status: 'Unmarked' };
      return { p, record };
    });
  const filtered = rows.filter(
    ({ p, record }) =>
      matches(query, p.name, p.role, employeeCode(p.id), p.email || '') &&
      (status === 'All statuses' || record.status === status),
  );
  const changes = Object.values(edits);
  useEffect(() => {
    if (!changes.length) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changes.length]);
  function update(entry: Entry, patch: Partial<Entry>) {
    const record = { ...entry, ...patch };
    if (record.status !== 'Present') {
      delete record.arrival;
      delete record.departure;
    }
    setEdits((prev) => ({ ...prev, [entry.person]: record }));
  }
  function changeDay(value: string) {
    if (
      value &&
      value <= data.today &&
      value >= '1900-01-01' &&
      (!changes.length || window.confirm('Discard unsaved attendance changes?'))
    ) {
      setDay(value);
      setEdits({});
      setStatus('All statuses');
    }
  }
  async function submit() {
    if (await save('attendance', { day, records: changes }, 'Attendance saved')) setEdits({});
  }
  return (
    <>
      <PageHeading
        title="Daily attendance"
        subtitle="Select a date to mark attendance or correct a past record. Times are in IST."
      >
        <div className="day-picker">
          <button
            className="icon-btn"
            disabled={busy || day === '1900-01-01'}
            onClick={() => changeDay(dateShift(day, -1))}
            aria-label="Previous day"
          >
            <ChevronLeft size={18} />
          </button>
          <input
            type="date"
            aria-label="Attendance date"
            value={day}
            min="1900-01-01"
            disabled={busy}
            max={data.today}
            onChange={(e) => changeDay(e.target.value)}
          />
          <button
            className="icon-btn"
            disabled={busy || day === data.today}
            onClick={() => changeDay(dateShift(day, 1))}
            aria-label="Next day"
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </PageHeading>
      <section className="panel records attendance-records">
        <div className="counts">
          {[...statuses, 'Unmarked'].map((s, i) => (
            <button
              key={s}
              className={status === s ? 'selected' : ''}
              onClick={() => setStatus((prev) => (prev === s ? 'All statuses' : s))}
            >
              <i className={'bar' + i} />
              {s} <b>{rows.filter((r) => r.record.status === s).length}</b>
            </button>
          ))}
        </div>
        <div className="toolbar">
          <SearchBox value={query} onChange={setQuery} placeholder="Search employees" />
          <Select
            value={status}
            onChange={setStatus}
            choices={['All statuses', ...statuses, 'Unmarked']}
            label="Attendance status"
          />
          <button
            className="btn end"
            disabled={busy || !filtered.some((r) => r.record.status === 'Unmarked')}
            onClick={() =>
              filtered
                .filter((r) => r.record.status === 'Unmarked')
                .forEach((r) => update(r.record, { status: 'Present' }))
            }
          >
            <Check size={16} />
            Mark unmarked present
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                <th>Status</th>
                <th>Check-in</th>
                <th>Check-out</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(({ p, record: r }) => (
                <tr key={p.id} className={edits[p.id] ? 'edited' : ''}>
                  <td>
                    <strong>{p.name}</strong>
                    <small>
                      {employeeCode(p.id)}
                      {p.archived ? ' · Archived' : ''}
                    </small>
                  </td>
                  <td>
                    <select
                      aria-label={p.name + ' status'}
                      className={'attendance-select s' + statuses.indexOf(r.status)}
                      value={r.status}
                      disabled={busy}
                      onChange={(e) => update(r, { status: e.target.value })}
                    >
                      {['Unmarked', ...statuses].map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </td>
                  {(['arrival', 'departure'] as const).map((key) => (
                    <td key={key}>
                      <input
                        aria-label={p.name + (key === 'arrival' ? ' check-in' : ' check-out')}
                        type="time"
                        disabled={busy || r.status !== 'Present'}
                        value={r[key] || ''}
                        onChange={(e) => update(r, { [key]: e.target.value })}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!filtered.length && (
          <Empty>
            {rows.length ? (
              'No matching employees.'
            ) : (
              <>
                No employees for this date.{' '}
                <button className="link" onClick={() => go('team')}>
                  Manage team
                </button>
              </>
            )}
          </Empty>
        )}
        <div className="save-bar">
          <span>{changes.length ? changes.length + ' unsaved' : 'No unsaved changes'}</span>
          <button className="btn" onClick={() => setEdits({})} disabled={busy || !changes.length}>
            Discard
          </button>
          <button className="btn primary" onClick={submit} disabled={busy || !changes.length}>
            Save attendance
          </button>
        </div>
      </section>
    </>
  );
}

export function Inventory({ data, open, go }: ViewProps) {
  const manager = data.access === 'admin';
  const sheet = data.sheet;
  const master = data.items.some((i) => i.master);
  const [room, setRoom] = useState('All rooms');
  const rooms = ['All rooms', ...new Set(data.items.map((i) => i.master?.room || '').filter(Boolean))];
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All categories');
  const [filter, setFilter] = useState(location.hash.endsWith('/low') ? 'Low stock' : 'All stock');
  useEffect(() => {
    if (category !== 'All categories' && !data.items.some((i) => i.category === category))
      setCategory('All categories');
  }, [data.items, category]);
  const categories = ['All categories', ...new Set(data.items.map((i) => i.category))];
  const rows = data.items.filter(
    (i) =>
      matches(query, i.name, i.category, i.sku, i.master?.room || '', i.master?.model || '') &&
      (room === 'All rooms' || room === i.master?.room) &&
      (category === 'All categories' || category === i.category) &&
      (filter === 'All stock' ||
        (filter === 'Low stock' ? low(i) : filter === 'Out of stock' ? !i.quantity : !low(i))),
  );
  return (
    <>
      <PageHeading
        title="Stock inventory"
        subtitle={
          rows.length +
          ' items · ' +
          rows.reduce((total, i) => total + i.quantity, 0) +
          ' units · ' +
          rows.filter(low).length +
          ' at or below minimum stock'
        }
      >
        <button className="btn" disabled={!data.items.length} onClick={() => open({ kind: 'stock' })}>
          <ArrowLeftRight size={17} />
          Update stock
        </button>
        {manager && (
          <button className="btn primary" onClick={() => open({ kind: 'item' })}>
            <Plus size={18} />
            {master ? 'Add website-only item' : 'Add item'}
          </button>
        )}
      </PageHeading>
      {manager && !data.sample && (
        <div className="sheet-status" role="status">
          <RefreshCw size={15} />
          <span>
            <strong>Google Sheets</strong>
            {!data.employeeInventory
              ? 'Apply Supabase update 003 to enable employee access.'
              : !sheet
                ? 'Not connected'
                : sheet.error
                  ? sheet.error
                  : !sheet.connected
                    ? 'Waiting for initial import'
                    : sheet.pending
                      ? 'Stock saved · Waiting for the next sync'
                      : sheet.lastSync
                        ? 'Updated ' + timeStamp(Date.parse(sheet.lastSync))
                        : 'Connected'}
          </span>
        </div>
      )}
      {master && (
        <p className="master-note">
          Master Inventory sync updates quantities only. Stock levels here are calculated from
          availability. Daily alerts use the sheet’s Condition and Expiry Date.
        </p>
      )}
      <section className="panel records inventory-records">
        <div className="toolbar">
          <SearchBox value={query} onChange={setQuery} placeholder="Search items or SKU" />
          <Select value={category} onChange={setCategory} choices={categories} label="Category" />
          {master && <Select value={room} onChange={setRoom} choices={rooms} label="Location / Room" />}
          <Select
            value={filter}
            onChange={setFilter}
            choices={['All stock', 'In stock', 'Low stock', 'Out of stock']}
            label="Stock level"
          />
          {manager && (
            <div className="end">
              <Export
                name={'inventory-' + data.today}
                rows={[
                  [
                    'SKU',
                    'Item',
                    'Category',
                    'Quantity',
                    'Minimum',
                    ...(master ? ['Room', 'Unit', 'Model'] : []),
                  ],
                  ...rows.map((i) => [
                    i.sku,
                    i.name,
                    i.category,
                    i.quantity,
                    i.minimum,
                    ...(master
                      ? [i.master?.room || '', i.master?.unit || '', i.master?.model || '']
                      : []),
                  ]),
                ]}
              />
            </div>
          )}
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Item</th>
                <th>Category</th>
                <th>Available</th>
                <th>Minimum</th>
                <th>Stock level</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((i) => (
                <tr key={i.id}>
                  <td>
                    <div className="identity">
                      <Thumb item={i} />
                      <div>
                        <strong>{i.name}</strong>
                        <small>
                          {i.sku}
                          {i.master && i.master.model !== 'Standard' && i.master.model
                            ? ' · ' + i.master.model
                            : ''}
                        </small>
                      </div>
                    </div>
                  </td>
                  <td>
                    {i.category}
                    {i.master?.room && <small>{i.master.room}</small>}
                  </td>
                  <td>
                    <b>{i.quantity}</b>
                    {i.master?.unit && <span className="stock-unit"> {i.master.unit}</span>}
                  </td>
                  <td>{i.minimum}</td>
                  <td>
                    <span className={'pill ' + (!i.quantity ? 'red' : low(i) ? 'orange' : 'green')}>
                      {!i.quantity ? 'Out of stock' : low(i) ? 'Low stock' : 'In stock'}
                    </span>
                  </td>
                  <td>
                    <div className="buttons">
                      <button className="btn compact" onClick={() => open({ kind: 'stock', item: i })}>
                        Update
                      </button>
                      {manager && !i.master && (
                        <button
                          className="icon-btn"
                          aria-label={'Edit ' + i.name}
                          onClick={() => open({ kind: 'item', item: i })}
                        >
                          <PenLine size={17} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <Empty>
            {data.items.length
              ? 'No matching items.'
              : manager
                ? 'Add an item to start tracking stock.'
                : 'No items yet. Your administrator can add or import stock.'}
          </Empty>
        )}
      </section>
      {manager && (
        <button className="link below" onClick={() => go('reports/inventory')}>
          View stock movement history <ChevronRight size={16} />
        </button>
      )}
    </>
  );
}

export function Team({ data, open }: ViewProps) {
  const [query, setQuery] = useState('');
  const active = data.people.filter((p) => !p.archived);
  const people = active.filter((p) => matches(query, p.name, p.role, employeeCode(p.id), p.email || ''));
  return (
    <>
      <PageHeading title="Team members" subtitle={active.length + ' active employees'}>
        <button className="btn primary" onClick={() => open({ kind: 'person' })}>
          <Plus size={18} />
          Add employee
        </button>
      </PageHeading>
      <section className="panel records team-records">
        <div className="toolbar">
          <SearchBox value={query} onChange={setQuery} placeholder="Search employees" />
          <div className="end">
            <Export
              name="team"
              rows={[
                ['Employee ID', 'Name', 'Role', 'Date joined'],
                ...people.map((p) => [employeeCode(p.id), p.name, p.role, p.joined]),
              ]}
            />
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                <th>Role</th>
                <th>Joined</th>
                <th>Attendance today</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {people.map((p) => {
                const status =
                  data.attendance.find((e) => e.person === p.id && e.day === data.today)?.status ||
                  'Unmarked';
                return (
                  <tr key={p.id}>
                    <td>
                      <div className="identity">
                        <span className="avatar">{initials(p.name)}</span>
                        <div>
                          <strong>{p.name}</strong>
                          <small>
                            {employeeCode(p.id)}
                            {!data.sample && (p.email ? ' · ' + p.email : ' · No login')}
                          </small>
                        </div>
                      </div>
                    </td>
                    <td>{p.role}</td>
                    <td>{formatDate(p.joined)}</td>
                    <td>
                      <span className={'pill s' + statuses.indexOf(status)}>{status}</span>
                    </td>
                    <td>
                      <button
                        className="btn compact"
                        onClick={() => open({ kind: 'person', person: p })}
                      >
                        <PenLine size={15} />
                        Edit
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!people.length && (
          <Empty>
            {active.length ? 'No matching employees.' : 'Add your first employee to mark attendance.'}
          </Empty>
        )}
      </section>
    </>
  );
}

function attendanceReport(data: Data, start: string, end: string) {
  const names = new Map(data.people.map((p) => [p.id, p.name]));
  return data.attendance
    .filter((a) => a.day >= start && a.day <= end)
    .map((a) => [
      a.day,
      employeeCode(a.person),
      names.get(a.person) || '',
      a.status,
      a.arrival || '',
      a.departure || '',
    ]);
}
export function Reports({ data }: ViewProps) {
  const [filter, setFilter] = useState(
    location.hash.endsWith('/inventory') ? 'Inventory' : 'All activity',
  );
  const [start, setStart] = useState(dateShift(data.today, -29));
  const [end, setEnd] = useState(data.today);
  const events = data.events.filter(
    (e) => (filter === 'All activity' || e.kind === filter) && e.day >= start && e.day <= end,
  );
  const attendance = start && end && start <= end ? attendanceReport(data, start, end) : [];
  const records = filter === 'Attendance';
  return (
    <>
      <PageHeading
        title="Reports & activity"
        subtitle="Review operational changes and export records by date."
      >
        <Export
          name={filter + '-' + start + '-' + end}
          rows={
            records
              ? [
                  ['Date', 'Employee ID', 'Name', 'Status', 'Check-in (IST)', 'Check-out (IST)'],
                  ...attendance,
                ]
              : [
                  ['Time (IST)', 'Type', 'Activity', 'Detail', 'Stock change'],
                  ...events.map((e) => [timeStamp(e.at), e.kind, e.description, e.detail, e.stockDelta]),
                ]
          }
        />
      </PageHeading>
      <section className="panel records report-records">
        <div className="toolbar">
          <Select
            choices={['All activity', 'Attendance', 'Inventory', 'Team']}
            value={filter}
            label="Report type"
            onChange={setFilter}
          />
          <label>
            From{' '}
            <input
              value={start}
              min="1900-01-01"
              max={end}
              type="date"
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label>
            To{' '}
            <input
              value={end}
              min={start}
              max={data.today}
              type="date"
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
        </div>
        {start > end || !start || !end ? (
          <Empty>Choose a valid date range.</Empty>
        ) : records ? (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    {['Date', 'Employee ID', 'Name', 'Status', 'Check-in', 'Check-out'].map((col) => (
                      <th key={col}>{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {attendance.map((row) => (
                    <tr key={row[0] + row[1]}>
                      {row.map((v, i) => (
                        <td key={i}>{v || '—'}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!attendance.length && <Empty>No attendance recorded for this period.</Empty>}
          </>
        ) : (
          <div className="events">
            <EventRows events={events} />
          </div>
        )}
      </section>
    </>
  );
}

type Site = {
  title?: string;
  sections?: string[];
  links?: { name: string; href: string }[];
  updated?: number;
  unavailable?: boolean;
};
export const officialSite = 'https://krishiabhidrones.in/';
export function Company() {
  const [site, setSite] = useState<Site>({});
  const [loading, setLoading] = useState(true);
  const [embedded, setEmbedded] = useState(false);
  async function load(refresh = false) {
    setLoading(true);
    try {
      const res = await fetch('/api/company' + (refresh ? '?refresh=1' : ''));
      if (!res.ok) throw Error();
      setSite(await res.json());
    } catch {
      setSite((s) => ({ ...s, unavailable: true }));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
  }, []);
  return (
    <>
      <PageHeading
        title="Krishi Abhi Drones"
        subtitle="Company website and latest published information"
      >
        <a className="btn primary" href={officialSite} target="_blank" rel="noreferrer">
          Visit website <ExternalLink size={16} />
        </a>
      </PageHeading>
      <section className="panel company-info">
        <div className="row section-head">
          <h2>
            <Globe size={21} /> krishiabhidrones.in
          </h2>
          <button className="btn compact" disabled={loading} onClick={() => load(true)}>
            <RefreshCw size={14} />
            {loading ? 'Loading…' : 'Refresh'}
          </button>
        </div>
        {site.unavailable && (
          <p>
            Live text is temporarily unavailable. Open the official website below or visit it in a new
            tab.
          </p>
        )}
        {site.updated && <small>Last retrieved {timeStamp(site.updated)} IST</small>}
        {site.title && <h2>{site.title}</h2>}
        {site.sections?.map((p) => (
          <p key={p}>{p}</p>
        ))}
        <div className="buttons">
          {site.links?.map((l) => (
            <a key={l.href} className="link" href={l.href} target="_blank" rel="noreferrer">
              {l.name}
              <ExternalLink size={14} />
            </a>
          ))}
        </div>
        <button className="btn" onClick={() => setEmbedded(!embedded)}>
          {embedded ? 'Close website' : 'Open website here'}
        </button>
        {embedded && (
          <iframe
            title="Krishi Abhi Drones website"
            src={officialSite}
            sandbox="allow-scripts allow-same-origin allow-popups"
            referrerPolicy="no-referrer"
          />
        )}
      </section>
    </>
  );
}

export function Settings({ data, open }: ViewProps) {
  return (
    <>
      <PageHeading
        title="Workspace settings"
        subtitle="This workspace uses Indian Standard Time (Asia/Kolkata)."
      />
      <section className="panel settings">
        <div className="row">
          <div>
            <h2>
              <Users size={19} /> Administrator
            </h2>
            <p>{data.name}</p>
          </div>
          <button className="btn" onClick={() => open({ kind: 'profile' })}>
            Edit profile
          </button>
        </div>
        <div className="row">
          <div>
            <h2>
              <Settings2 size={19} /> Workspace data
            </h2>
            <p>
              {data.sample
                ? 'This disposable demo resets when the server restarts. Connect Supabase before adding real records.'
                : 'Employees can register on the sign-in page. Link their verified email under Team to give them access.'}
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
