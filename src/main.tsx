import { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import {
  LayoutDashboard,
  CalendarCheck,
  Package,
  Users,
  ChartNoAxesCombined,
  Globe,
  Settings as Cog,
  ArrowUpRight,
  PanelLeft,
  CalendarDays,
  Bell,
  ChevronDown,
  Menu,
  X,
  CheckCircle2,
} from 'lucide-react';
import Dashboard from './Dashboard';
import { Attendance, Inventory, Team, Reports, Company, Settings, officialSite } from './Pages';
import { type Data, type Save, type DialogState, AlertBox, formatDate, initials, low } from './shared';
import Dialogs from './Dialogs';
import '@fontsource-variable/inter';
import './styles.css';
import './brand.css';
import { Brand, Employee, Live, PasswordChange } from './Access';
import Login from './Login';
import { Connection, Denied, PendingAccess } from './connection';

const pages = [
  { id: 'dashboard', title: 'Dashboard', icon: LayoutDashboard, View: Dashboard },
  { id: 'attendance', title: 'Attendance', icon: CalendarCheck, View: Attendance },
  { id: 'inventory', title: 'Inventory', icon: Package, View: Inventory },
  { id: 'team', title: 'Team', icon: Users, View: Team },
  { id: 'reports', title: 'Reports', icon: ChartNoAxesCombined, View: Reports },
  { id: 'company', title: 'Company', icon: Globe, View: Company },
  { id: 'settings', title: 'Settings', icon: Cog, View: Settings },
];
function App() {
  const [data, setData] = useState<Data>();
  const [connection, setConnection] = useState<Connection>();
  const [online, setOnline] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [changingPassword, setChangingPassword] = useState(false);
  const generation = useRef(0);
  const notice = useRef<string | PendingAccess>('');
  function endSession(message = '') {
    generation.current++;
    notice.current = message;
    setData(undefined);
    setDialog(undefined);
    setOnline(false);
    setProfile(false);
    setChangingPassword(false);
    setError('');
    setToast('');
    setMobile(false);
    history.replaceState(null, '', location.pathname);
    setRoute('');
  }
  async function logout() {
    if (
      document.querySelector('.save-bar .primary:enabled') &&
      !window.confirm('Discard unsaved attendance and sign out?')
    )
      return;
    try {
      await connection?.logout();
      endSession();
    } catch {
      setError('Unable to sign out. Please check your connection.');
    }
  }
  useEffect(() => {
    Connection.connect()
      .then(async (client) => {
        setConnection(client);
        const initial = await client.restore();
        if (initial) setData(initial);
      })
      .catch((e) => {
        notice.current =
          e instanceof PendingAccess
            ? e
            : e instanceof Error
              ? e.message
              : 'Unable to load your session. Please try signing in again.';
      })
      .finally(() => setInitializing(false));
  }, []);
  const [route, setRoute] = useState(location.hash.slice(1));
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<DialogState>();
  const [mobile, setMobile] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [profile, setProfile] = useState(false);
  const dropdown = useRef<HTMLDivElement>(null);
  const page = pages.find((p) => p.id === route.split('/')[0]) || pages[0];
  const access = data?.access;
  useEffect(() => {
    if (!connection || !access) return;
    let active = true;
    const editing = () => document.querySelector('dialog[open],.save-bar .primary:enabled');
    const refresh = async () => {
      try {
        const latest = await connection.state();
        if (!active) return;
        if (latest.access !== access) {
          endSession('Your account changed. Sign in again.');
          return;
        }
        if (!editing()) setData((old) => (old && latest.revision >= old.revision ? latest : old));
      } catch (e) {
        if (!active) return;
        if (e instanceof Denied) endSession('Please sign in again.');
        else setOnline(false);
      }
    };
    const unsubscribe = connection.subscribe(
      refresh,
      () => endSession(),
      (v) => {
        if (active) setOnline(v);
      },
    );
    const timer = setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      unsubscribe();
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [connection, access]);
  useEffect(() => {
    const onRoute = () => {
      if (
        document.querySelector('.save-bar .primary:enabled') &&
        !window.confirm('Discard unsaved attendance changes?')
      ) {
        history.replaceState(null, '', '#' + route);
        return;
      }
      setRoute(location.hash.slice(1));
      setMobile(false);
      setProfile(false);
      setDialog(undefined);
      setError('');
      window.scrollTo(0, 0);
    };
    const outside = (e: PointerEvent) => {
      if (!dropdown.current?.contains(e.target as Node)) setProfile(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobile(false);
        setProfile(false);
      }
    };
    window.addEventListener('hashchange', onRoute);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('hashchange', onRoute);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', esc);
    };
  }, [route]);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(''), 3200);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  function go(path: string) {
    setMobile(false);
    setProfile(false);
    location.hash = path;
  }
  function open(d: DialogState) {
    setDialog(d);
    setProfile(false);
    setError('');
  }
  const save: Save = async (path, body, message) => {
    setBusy(true);
    setError('');
    const session = generation.current;
    try {
      const result = await connection!.state(path, { ...body, revision: data?.revision });
      if (generation.current !== session) return false;
      setData((old) => (old && result.revision >= old.revision ? result : old));
      setToast(message);
      return true;
    } catch (e) {
      if (e instanceof Denied) endSession('Access changed. Sign in again.');
      else setError(e instanceof Error ? e.message : 'Unable to save changes.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (initializing || !connection)
    return (
      <div className="loading">
        <Brand />
        {initializing ? (
          'Loading workspace…'
        ) : (
          <button className="btn" onClick={() => location.reload()}>
            Connection failed · Retry
          </button>
        )}
      </div>
    );
  if (!data)
    return (
      <Login
        connection={connection}
        onLogin={(d) => {
          notice.current = '';
          setError('');
          setData(d);
        }}
        notice={notice.current}
      />
    );
  const passwordDialog = changingPassword && !connection.demo && (
    <PasswordChange connection={connection} close={() => setChangingPassword(false)} />
  );
  const props = { data, go, open, save, busy };
  const overlays = (
    <>
      {dialog && (data.access === 'admin' || dialog.kind === 'stock') && (
        <Dialogs
          {...props}
          key={dialog.kind}
          dialog={dialog}
          close={() => {
            if (!busy) {
              setDialog(undefined);
              setError('');
            }
          }}
          error={error}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={18} />
          {toast}
        </div>
      )}
    </>
  );
  if (data.access === 'employee')
    return (
      <>
        <Employee
          {...props}
          inventoryOpen={route === 'inventory'}
          logout={logout}
          online={online}
          error={dialog ? '' : error}
          changePassword={() => setChangingPassword(true)}
        />
        {passwordDialog}
        {overlays}
      </>
    );
  return (
    <div className={'shell' + (mobile ? ' mobile-open' : '') + (collapsed ? ' collapsed' : '')}>
      {mobile && (
        <button className="scrim" aria-label="Close navigation" onClick={() => setMobile(false)} />
      )}
      <aside>
        <a className="brand" href="#dashboard" onClick={() => setMobile(false)}>
          <Brand />
        </a>
        <nav>
          {['Main menu', 'Workspace'].map((section, i) => (
            <div key={section}>
              <h3>{section}</h3>
              {(i ? pages.slice(5) : pages.slice(0, 5)).map(({ id, title, icon: Icon }) => (
                <a
                  href={'#' + id}
                  title={title}
                  onClick={() => setMobile(false)}
                  key={id}
                  className={page.id === id ? 'active' : ''}
                  aria-current={page.id === id ? 'page' : undefined}
                >
                  <Icon size={20} />
                  <span>{title}</span>
                </a>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="landscape" />
          <a href={officialSite} target="_blank" rel="noreferrer" title="Visit website">
            <Globe size={18} />
            <span>Visit website</span>
            <ArrowUpRight size={16} />
          </a>
        </div>
      </aside>
      <div className="workspace">
        <header>
          <button
            className="icon-btn desktop"
            aria-label="Toggle sidebar"
            onClick={() => setCollapsed(!collapsed)}
          >
            <PanelLeft size={20} />
          </button>
          <button className="icon-btn hamburger" aria-label="Open menu" onClick={() => setMobile(true)}>
            <Menu size={23} />
          </button>
          <div className="page-title">{page.title}</div>
          {data.sample === 1 && (
            <button className="sample" title="Manage sample data" onClick={() => go('settings')}>
              Sample data
            </button>
          )}
          <Live online={online} />
          <div className="date">
            <CalendarDays size={17} />
            {formatDate(data.today, {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })}
          </div>
          <button
            className="icon-btn bell"
            aria-label="Stock notifications"
            onClick={() => open({ kind: 'alerts' })}
          >
            <Bell size={21} />
            {data.items.some(low) && <i />}
          </button>
          <div className="profile" ref={dropdown}>
            <button
              className="identity"
              onClick={() => setProfile(!profile)}
              aria-label="Profile menu"
              aria-expanded={profile}
            >
              <span className="avatar">{initials(data.name)}</span>
              <span className="profile-name">
                <strong>{data.name}</strong>
                <small>Administrator</small>
              </span>
              <ChevronDown size={16} />
            </button>
            {profile && (
              <div className="dropdown panel">
                <button onClick={() => open({ kind: 'profile' })}>Edit profile</button>
                {!connection.demo && (
                  <button
                    onClick={() => {
                      setProfile(false);
                      setChangingPassword(true);
                    }}
                  >
                    Change password
                  </button>
                )}
                <button onClick={() => go('settings')}>Workspace settings</button>
                <button onClick={logout}>Sign out</button>
              </div>
            )}
          </div>
        </header>
        <main>
          <page.View key={route} {...props} />
          {!dialog && error && (
            <div className="floating-error">
              <AlertBox message={error} />
              <button onClick={() => setError('')} className="icon-btn" aria-label="Dismiss">
                <X size={17} />
              </button>
            </div>
          )}
        </main>
      </div>
      {passwordDialog}
      {overlays}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
