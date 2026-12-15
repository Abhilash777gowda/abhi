import { useState, useEffect, type FormEvent } from 'react';
import {
  ArrowRight,
  AtSign,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
  UserRound,
  LogIn,
  LogOut,
  CalendarDays,
  Clock3,
  CheckCircle2,
  Radio,
  ArrowUpRight,
} from 'lucide-react';
import { Connection, previewUsers, type Role } from './connection';
import { type Data, type ViewProps, AlertBox, formatDate, Empty, initials } from './shared';
import { officialSite } from './Pages';

export function Brand() {
  return (
    <div className="wordmark">
      <img src="/logo.svg" alt="" />
      <span>
        KRISHI ABHI<small>DRONES LLP</small>
      </span>
    </div>
  );
}
const labels = { admin: 'Administrator', employee: 'Employee' };

export function Login({
  connection,
  onLogin,
  notice,
}: {
  connection: Connection;
  onLogin: (data: Data) => void;
  notice: string;
}) {
  const [role, setRole] = useState<Role>('admin');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(notice);
  const demo = connection.demo ? previewUsers[role] : null;
  function choose(r: Role) {
    setRole(r);
    setError('');
    setVisible(false);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const state = await connection.login(
        role,
        String(form.get('email')).trim(),
        String(form.get('password')),
      );
      onLogin(state);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login-page">
      <section className="login-photo" aria-label="Agricultural drone flying over a field">
        <div className="photo-caption">
          <div className="eyebrow">Operations portal</div>
          <h1>Krishi Abhi Drones LLP</h1>
          <p>Attendance, inventory and field teams in one place.</p>
        </div>
      </section>
      <section className="signin-side">
        <div className="signin">
          <Brand />
          <h2>Welcome back</h2>
          <p>Choose your role to sign in</p>
          <div className="role-tabs" role="group" aria-label="Sign in as">
            {(['admin', 'employee'] as const).map((r) => (
              <button
                key={r}
                type="button"
                disabled={busy}
                aria-pressed={role === r}
                onClick={() => choose(r)}
              >
                {r === 'admin' ? <ShieldCheck size={18} /> : <UserRound size={18} />}
                {labels[r]}
              </button>
            ))}
          </div>
          <form key={role} onSubmit={submit}>
            <label htmlFor="email">Email address</label>
            <div className="login-input">
              <AtSign size={18} />
              <input
                id="email"
                type="email"
                name="email"
                autoComplete="username"
                required
                placeholder="you@company.com"
                defaultValue={demo?.email}
              />
            </div>
            <label htmlFor="password">Password</label>
            <div className="login-input">
              <KeyRound size={18} />
              <input
                id="password"
                type={visible ? 'text' : 'password'}
                name="password"
                required
                autoComplete="current-password"
                defaultValue={demo?.password}
                placeholder="Enter your password"
              />
              <button
                type="button"
                className="icon-btn"
                onClick={() => setVisible((v) => !v)}
                aria-label={visible ? 'Hide password' : 'Show password'}
              >
                {visible ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <AlertBox message={error} />
            <button type="submit" className="btn primary login-button" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in as ' + labels[role].toLowerCase()}
              <ArrowRight size={18} />
            </button>
          </form>
          {demo ? (
            <div className="demo-note">
              <span />
              Demo account · Use sample data only
            </div>
          ) : (
            <small className="demo-note">Need access? Contact your workspace administrator.</small>
          )}
        </div>
        <a className="company-link" href={officialSite} target="_blank" rel="noreferrer">
          krishiabhidrones.in <ArrowUpRight size={14} />
        </a>
      </section>
    </div>
  );
}

export function Live({ online }: { online: boolean }) {
  return (
    <span className={'live' + (online ? '' : ' offline')}>
      <Radio size={14} />
      {online ? 'Live' : 'Reconnecting'}
    </span>
  );
}
export function Employee({
  data,
  save,
  busy,
  logout,
  online,
  error,
}: Pick<ViewProps, 'data' | 'save' | 'busy'> & { logout: () => void; online: boolean; error: string }) {
  const [month, setMonth] = useState(data.today.slice(0, 7));
  const state = data.attendance.find((r) => r.day === data.today);
  const finished = !!state?.departure;
  const absent = !!state && state.status !== 'Present';
  const checkedIn = !!state?.arrival;
  const rows = data.attendance.filter((r) => r.day.startsWith(month));
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(clock);
  }, []);
  const clock = new Date(now).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  return (
    <div className="staff">
      <header>
        <Brand />
        <Live online={online} />
        <button className="btn" onClick={logout}>
          <LogOut size={16} />
          Sign out
        </button>
      </header>
      <main>
        <div className="row employee-title">
          <div>
            <h1>Hello, {data.name.split(' ')[0]}!</h1>
            <p>
              {data.people[0].role} · Employee portal{data.sample ? ' · Sample data' : ''}
            </p>
          </div>
          <span className="avatar">{initials(data.name)}</span>
        </div>
        <div className="employee-main">
          <section className="panel punch">
            <div className="row">
              <h2>Today’s attendance</h2>
              <span className="pill green">
                {finished
                  ? 'Complete'
                  : absent
                    ? state.status
                    : checkedIn
                      ? 'Checked in'
                      : 'Not checked in'}
              </span>
            </div>
            <div className="punch-time">
              {clock} <small>IST</small>
            </div>
            <p>
              {formatDate(data.today, {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}
            </p>
            <div className="punch-times">
              <div>
                Check-in<strong>{state?.arrival || '—'}</strong>
              </div>
              <div>
                Check-out<strong>{state?.departure || '—'}</strong>
              </div>
            </div>
            {absent ? (
              <p>Contact your administrator if this status is incorrect.</p>
            ) : finished ? (
              <div className="complete">
                <CheckCircle2 size={18} />
                Attendance recorded
              </div>
            ) : (
              <button
                className="btn primary"
                disabled={busy}
                onClick={() =>
                  save(
                    'punch',
                    { action: checkedIn ? 'out' : 'in' },
                    checkedIn ? 'Checked out' : 'Checked in',
                  )
                }
              >
                {checkedIn ? <LogOut size={18} /> : <LogIn size={18} />}
                {busy ? 'Saving…' : checkedIn ? 'Check out' : 'Check in'}
              </button>
            )}
            <AlertBox message={error} />
          </section>
          <div className="staff-photo">
            <span>
              <CalendarDays size={19} />
              This month
            </span>
            <strong>
              {
                data.attendance.filter(
                  (a) => a.day.startsWith(data.today.slice(0, 7)) && a.status === 'Present',
                ).length
              }
            </strong>
            Days present
          </div>
        </div>
        <section className="panel records personal">
          <div className="toolbar row">
            <h2>
              <Clock3 size={18} />
              My attendance
            </h2>
            <input
              type="month"
              value={month}
              max={data.today.slice(0, 7)}
              aria-label="Attendance month"
              onChange={(e) => setMonth(e.target.value)}
            />
          </div>
          {rows.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Status</th>
                    <th>Check-in</th>
                    <th>Check-out</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.day}>
                      <td>{formatDate(r.day, { day: 'numeric', month: 'short', weekday: 'short' })}</td>
                      <td>
                        <span
                          className={
                            'pill ' +
                            (r.status === 'Present' ? 'green' : r.status === 'Absent' ? 'red' : 'blue')
                          }
                        >
                          {r.status}
                        </span>
                      </td>
                      <td>{r.arrival || '—'}</td>
                      <td>{r.departure || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>No entries for this month.</Empty>
          )}
        </section>
      </main>
    </div>
  );
}
