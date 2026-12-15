import { useId, useState } from 'react';
import { Users, UserCheck, Package, TriangleAlert, ArrowRight, CalendarCheck, Plus } from 'lucide-react';
import {
  dateShift,
  formatDate,
  statuses,
  low,
  Select,
  LowList,
  EventRows,
  type Data,
  type ViewProps,
} from './shared';

function Sparkline({ values }: { values: number[] }) {
  const id = useId();
  const min = Math.min(...values);
  const range = Math.max(...values) - min;
  const points = values.map((v, i) => [
    1 + (88 * i) / (values.length - 1),
    range ? 28 - (24 * (v - min)) / range : 18,
  ]);
  const d = points.reduce((path, [x, y], i) => {
    if (!i) return 'M' + x + ' ' + y;
    const [a, b] = points[i - 1];
    return path + ' C' + (a + 3) + ' ' + b + ' ' + (x - 3) + ' ' + y + ' ' + x + ' ' + y;
  }, '');
  return (
    <svg
      viewBox="0 0 90 38"
      className="sparkline"
      role="img"
      aria-label={'Last 14 days: ' + values.join(', ')}
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".2" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={d + ' L89 38 H1 Z'} fill={'url(#' + id + ')'} />
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function Metrics({ data, go }: { data: Data; go: ViewProps['go'] }) {
  const days = Array.from({ length: 14 }, (_, i) => dateShift(data.today, i - 13));
  const stock = data.items.reduce((s, x) => s + x.quantity, 0);
  const alerts = data.items.filter(low).length;
  const team = data.people.filter((p) => !p.archived).length;
  function trend(total: number, key: 'stockDelta' | 'teamDelta' | 'lowDelta') {
    return days.map((d) => total - data.events.reduce((n, e) => (e.day > d ? n + e[key] : n), 0));
  }
  const metrics = [
    {
      icon: Users,
      label: 'Total employees',
      values: trend(team, 'teamDelta'),
      page: 'team',
      color: 'green',
    },
    {
      icon: UserCheck,
      label: 'Present today',
      values: days.map(
        (d) => data.attendance.filter((a) => a.day === d && a.status === 'Present').length,
      ),
      page: 'attendance',
      color: 'blue',
    },
    {
      icon: Package,
      label: 'Total stock',
      values: trend(stock, 'stockDelta'),
      page: 'inventory',
      color: 'purple',
    },
    {
      icon: TriangleAlert,
      label: 'Low stock items',
      values: trend(alerts, 'lowDelta'),
      page: 'inventory/low',
      color: 'orange',
    },
  ];
  return (
    <div className="metrics">
      {metrics.map(({ icon: Icon, label, values, page, color }) => (
        <button
          className={'panel metric ' + color}
          key={page}
          onClick={() => go(page)}
          title={label + ' · Last 14 days'}
        >
          <span className="metric-label">
            <span className="tile">
              <Icon size={20} />
            </span>
            {label}
          </span>
          <span className="row">
            <b>{values.at(-1)?.toLocaleString('en-IN')}</b>
            <Sparkline values={values} />
          </span>
        </button>
      ))}
    </div>
  );
}

function AttendanceChart({ data }: { data: Data }) {
  const [period, setPeriod] = useState('Last 7 days');
  const days = Array.from({ length: 7 }, (_, i) =>
    dateShift(data.today, i - (period === 'Last 7 days' ? 6 : 13)),
  );
  const groups = days.map((day) =>
    statuses.map((s) => data.attendance.filter((r) => r.day === day && r.status === s).length),
  );
  const step = Math.max(1, Math.ceil(Math.max(...groups.flat()) / 5));
  return (
    <section className="panel chart">
      <div className="row section-head">
        <h2>Attendance overview</h2>
        <Select
          label="Chart period"
          choices={['Last 7 days', 'Previous 7 days']}
          value={period}
          onChange={setPeriod}
        />
      </div>
      <div className="legend">
        {statuses.map((s, i) => (
          <span key={s}>
            <i className={'bar' + i} />
            {s}
          </span>
        ))}
      </div>
      <div className="plot">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="line" style={{ bottom: i * 20 + '%' }}>
            <span>{i * step}</span>
          </div>
        ))}
        {days.map((d, i) => (
          <div
            key={d}
            className="bar-group"
            tabIndex={0}
            aria-label={formatDate(d) + ': ' + groups[i].map((n, j) => statuses[j] + ' ' + n).join(', ')}
          >
            {groups[i].map((count, j) => (
              <span key={j} className={'bar' + j} style={{ height: (count * 20) / step + '%' }} />
            ))}
            <div className="axis">{formatDate(d, { weekday: 'short' })}</div>
            <div className="tooltip">
              {formatDate(d, { day: 'numeric', month: 'short' })}
              {groups[i].map((v, j) => (
                <div key={j}>
                  {statuses[j]}: {v}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function Dashboard({ data, go, open }: ViewProps) {
  const hour = Number(
    new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }),
  );
  const greeting = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
  const alerts = data.items.filter(low);
  return (
    <div className="dashboard">
      <section className="hero">
        <div>
          <h1>
            Good {greeting}, {data.name.split(' ')[0]}!
          </h1>
          <p>Here’s what’s happening at Krishi Abhi Drones today.</p>
        </div>
        <div className="buttons">
          <button className="btn light" onClick={() => go('attendance')}>
            <CalendarCheck size={18} />
            Mark attendance
          </button>
          <button
            className="btn glass"
            onClick={() => open({ kind: data.items.length ? 'stock' : 'item' })}
          >
            <Plus size={19} />
            Add stock
          </button>
        </div>
      </section>
      <Metrics data={data} go={go} />
      <div className="overview">
        <AttendanceChart data={data} />
        <section className="panel low-panel">
          <div className="row section-head">
            <h2>Low stock alerts</h2>
            <button className="link" onClick={() => go('inventory/low')}>
              View all <ArrowRight size={15} />
            </button>
          </div>
          <LowList items={alerts.slice(0, 4)} open={open} />
        </section>
      </div>
      <section className="panel">
        <div className="section-head row">
          <h2>Recent activity</h2>
          <button className="link" onClick={() => go('reports')}>
            View all <ArrowRight size={15} />
          </button>
        </div>
        <EventRows events={data.events.slice(0, 5)} />
      </section>
    </div>
  );
}
