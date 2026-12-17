import { useState, useEffect, type FormEvent } from 'react';
import {
  LogIn,
  LogOut,
  CalendarDays,
  Clock3,
  CheckCircle2,
  Radio,
  KeyRound,
  Package,
  CalendarCheck,
} from 'lucide-react';
import { type ViewProps, AlertBox, formatDate, Empty, initials, Modal } from './shared';
import { Inventory } from './Pages';
import type { Connection } from './connection';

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

export function Live({ online }: { online: boolean }) {
  return (
    <span className={'live' + (online ? '' : ' offline')}>
      <Radio size={14} />
      {online ? 'Live' : 'Reconnecting'}
    </span>
  );
}

export function PasswordChange({ connection, close }: { connection: Connection; close: () => void }) {
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password'));
    if (password !== form.get('confirm')) {
      setError('The passwords do not match. Please try again.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await connection.changePassword(String(form.get('current')), password);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to change your password.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title="Change password"
      close={() => {
        if (!busy) close();
      }}
    >
      {saved ? (
        <>
          <div className="auth-info" role="status">
            <CheckCircle2 size={18} /> Password changed. Use your new password next time you sign in.
          </div>
          <button type="button" className="btn primary" onClick={close}>
            Done
          </button>
        </>
      ) : (
        <form onSubmit={submit}>
          <label>
            Current password
            <input type="password" name="current" required autoComplete="current-password" />
          </label>
          <label>
            New password
            <input
              type="password"
              name="password"
              required
              minLength={8}
              placeholder="At least 8 characters"
              autoComplete="new-password"
            />
          </label>
          <label>
            Confirm new password
            <input type="password" name="confirm" required minLength={8} autoComplete="new-password" />
          </label>
          <AlertBox message={error} />
          <div className="actions buttons">
            <button type="button" className="btn" disabled={busy} onClick={close}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save password'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export function Employee({
  data,
  save,
  busy,
  logout,
  changePassword,
  go,
  open,
  inventoryOpen,
  online,
  error,
}: ViewProps & {
  inventoryOpen: boolean;
  logout: () => void;
  changePassword: () => void;
  online: boolean;
  error: string;
}) {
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
            {!data.sample && (
              <button type="button" className="link" onClick={changePassword}>
                <KeyRound size={15} /> Change password
              </button>
            )}
          </div>
          <span className="avatar">{initials(data.name)}</span>
        </div>
        <div className="staff-tabs" role="group" aria-label="Employee workspace">
          <button aria-pressed={!inventoryOpen} onClick={() => go('attendance')}>
            <CalendarCheck size={18} /> Attendance
          </button>
          <button aria-pressed={inventoryOpen} onClick={() => go('inventory')}>
            <Package size={18} /> Inventory
          </button>
        </div>
        {inventoryOpen ? (
          <>
            <AlertBox message={error} />
            {data.employeeInventory ? (
              <Inventory data={data} open={open} save={save} go={go} busy={busy} />
            ) : (
              <section className="panel">
                Ask your administrator to apply inventory update 003 in Supabase.
              </section>
            )}
          </>
        ) : (
          <>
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
                          <td>
                            {formatDate(r.day, { day: 'numeric', month: 'short', weekday: 'short' })}
                          </td>
                          <td>
                            <span
                              className={
                                'pill ' +
                                (r.status === 'Present'
                                  ? 'green'
                                  : r.status === 'Absent'
                                    ? 'red'
                                    : 'blue')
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
          </>
        )}
      </main>
    </div>
  );
}
