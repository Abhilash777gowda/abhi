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
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      if (document.querySelector('dialog[open],.save-bar .primary:enabled')) return;
      try {
        const response = await fetch('/api/state');
        if (!response.ok) throw Error();
        const latest: Data = await response.json();
        if (active && !document.querySelector('dialog[open],.save-bar .primary:enabled')) {
          setData((old) => (old && old.revision > latest.revision ? old : latest));
        }
      } catch {
        if (active) setError('Could not load the workspace.');
      }
    };
    refresh();
    window.addEventListener('focus', refresh);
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
      active = false;
      window.removeEventListener('focus', refresh);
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
    try {
      const res = await fetch('/api/' + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, revision: data?.revision }),
      });
      const result = await res.json();
      if (!res.ok) {
        setError(result.error);
        return false;
      }
      setData(result);
      setToast(message);
      return true;
    } catch {
      setError('The server could not be reached. Reload to verify your changes.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (!data)
    return (
      <div className="loading">
        <img src="/logo.svg" width={64} alt="" />
        {error || 'Loading workspace…'}
        {error && (
          <button className="btn" onClick={() => location.reload()}>
            Retry
          </button>
        )}
      </div>
    );
  const props = { data, go, open, save, busy };
  return (
    <div className={'shell' + (mobile ? ' mobile-open' : '') + (collapsed ? ' collapsed' : '')}>
      {mobile && (
        <button className="scrim" aria-label="Close navigation" onClick={() => setMobile(false)} />
      )}
      <aside>
        <a className="brand" href="#dashboard" onClick={() => setMobile(false)}>
          <img src="/logo.svg" alt="" />
          <span>
            Krishi Abhi<small>DRONES</small>
          </span>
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
                <button onClick={() => go('settings')}>Workspace settings</button>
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
      {dialog && (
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
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
