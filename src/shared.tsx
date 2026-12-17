import { useEffect, useRef, type ReactNode } from 'react';
import {
  X,
  Package,
  CalendarCheck,
  Users,
  Boxes,
  Search,
  Download,
  ChevronDown,
  TriangleAlert,
} from 'lucide-react';

export type Person = {
  email?: string | null;
  id: number;
  name: string;
  role: string;
  joined: string;
  archived: string | null;
};
export type Entry = {
  person: number;
  day: string;
  status: string;
  arrival?: string;
  departure?: string;
};
export type Item = {
  id: number;
  name: string;
  sku: string;
  category: string;
  quantity: number;
  minimum: number;
  image: string | null;
  master?: { room: string; unit: string; model: string } | null;
};
export type Activity = {
  id: number;
  at: number;
  day: string;
  kind: 'Attendance' | 'Inventory' | 'Team';
  description: string;
  detail: string;
  stockDelta: number;
  lowDelta: number;
  teamDelta: number;
};
export type Data = {
  access: 'admin' | 'employee';
  people: Person[];
  items: Item[];
  employeeInventory?: boolean;
  sheet?: {
    connected: boolean;
    pending: boolean;
    lastSync: string | null;
    error: string | null;
  } | null;
  attendance: Entry[];
  events: Activity[];
  today: string;
  name: string;
  sample: number;
  revision: number;
};
export type Save = (path: string, body: object, success: string) => Promise<boolean>;
export type DialogState =
  | { kind: 'person'; person?: Person }
  | { kind: 'item'; item?: Item }
  | { kind: 'stock'; item?: Item }
  | { kind: 'profile' | 'alerts' };
export type ViewProps = {
  data: Data;
  go: (page: string) => void;
  open: (dialog: DialogState) => void;
  save: Save;
  busy: boolean;
};
export const statuses = ['Present', 'Absent', 'On leave'];
export const inclusive = (person: Person, day: string) =>
  person.joined <= day && (!person.archived || person.archived >= day);
export const low = (item: Item) => item.quantity <= item.minimum;
export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
export const dateShift = (date: string, n: number) =>
  new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);
export const formatDate = (
  day: string,
  opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' },
) => new Date(day).toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' });
export const timeStamp = (at: number) =>
  new Date(at).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
export const matches = (query: string, ...fields: string[]) =>
  fields.some((f) => f.toLowerCase().includes(query.trim().toLowerCase()));
export function Thumb({ item }: { item: Item }) {
  return (
    <span className="thumb">
      {item.image ? <span className={'product ' + item.image} /> : <Package size={22} />}
    </span>
  );
}
export function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="modal-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="modal-content">
        <div className="row">
          <h2 id="modal-title">{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={close}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (s: string) => void;
  placeholder: string;
}) {
  return (
    <label className="search">
      <Search size={17} />
      <input
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
export function Select({
  value,
  choices,
  onChange,
  label,
}: {
  value: string;
  choices: string[];
  onChange: (s: string) => void;
  label: string;
}) {
  return (
    <label className="select">
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        {choices.map((c) => (
          <option key={c}>{c}</option>
        ))}
      </select>
      <ChevronDown size={15} />
    </label>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
export function AlertBox({ message }: { message: string }) {
  return message ? (
    <div role="alert" className="error">
      <TriangleAlert size={18} />
      {message}
    </div>
  ) : null;
}
export function PageHeading({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children?: ReactNode;
}) {
  return (
    <div className="row page-heading">
      <div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      <div className="buttons">{children}</div>
    </div>
  );
}
export function Export({ name, rows }: { name: string; rows: (string | number)[][] }) {
  function download() {
    const csv = rows
      .map((row) =>
        row
          .map((cell) => {
            const raw = String(cell);
            const safe = typeof cell === 'string' && /^\s*[=+@-]/.test(raw) ? "'" + raw : raw;
            return '"' + safe.replaceAll('"', '""') + '"';
          })
          .join(','),
      )
      .join('\r\n');
    const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <button className="btn" disabled={rows.length < 2} onClick={download}>
      <Download size={16} />
      Export CSV
    </button>
  );
}
export function EventRows({ events }: { events: Activity[] }) {
  return (
    <>
      {events.map((e) => {
        const Icon = { Attendance: CalendarCheck, Team: Users, Inventory: Boxes }[e.kind];
        return (
          <div key={e.id} className="event">
            <span className={'tile ' + e.kind}>
              <Icon size={19} />
            </span>
            <div>
              <strong>{e.description}</strong>
              <small>{e.detail}</small>
            </div>
            <time>{timeStamp(e.at)}</time>
          </div>
        );
      })}
      {!events.length && <Empty>No activity to show.</Empty>}
    </>
  );
}
export function LowList({ items, open }: { items: Item[]; open: ViewProps['open'] }) {
  return (
    <div className="low-list">
      {items.map((item) => (
        <button key={item.id} className="low-row" onClick={() => open({ kind: 'stock', item })}>
          <Thumb item={item} />
          <span className="item-name">
            <strong>{item.name}</strong>
            <small>{item.sku}</small>
          </span>
          <span className={'pill ' + (item.quantity ? 'orange' : 'red')}>
            {item.quantity ? item.quantity + ' left' : 'Out of stock'}
          </span>
        </button>
      ))}
      {!items.length && <Empty>No items below or at their minimum stock.</Empty>}
    </div>
  );
}
