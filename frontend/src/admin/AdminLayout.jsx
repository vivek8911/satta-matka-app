import {
  createContext, useCallback, useContext, useEffect, useRef, useState,
} from 'react';
import {
  Link, NavLink, Outlet, useLocation, useNavigate,
} from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import Icon, { Crown } from '../components/icons';
import { initials } from '../player/PlayerLayout';
import './admin.css';

const NAV = [
  { to: '/admin', label: 'Dashboard', icon: 'home', end: true },
  { to: '/admin/users', label: 'Users', icon: 'users' },
  { to: '/admin/games', label: 'Games', icon: 'dice' },
  { to: '/admin/results', label: 'Results', icon: 'target', badge: 'results' },
  { to: '/admin/bets', label: 'Bets', icon: 'ticket' },
  { to: '/admin/points', label: 'Wallet & Points', icon: 'coins', badge: 'alerts' },
  { to: '/admin/wallet-requests', label: 'Wallet Requests', icon: 'wallet', badge: 'walletRequests' },
  { to: '/admin/adjustments', label: 'Points Adjustments', icon: 'plus' },
  { to: '/admin/wallet-settings', label: 'Wallet Settings', icon: 'wallet' },
  { to: '/admin/promotions', label: 'Promotions', icon: 'gift' },
  { to: '/admin/analytics', label: 'Analytics', icon: 'chart' },
  { to: '/admin/notifications', label: 'Notifications', icon: 'bell' },
  { to: '/admin/banners', label: 'Wallet Banners', icon: 'sparkles' },
  { to: '/admin/audit', label: 'Audit Logs', icon: 'history' },
  { to: '/admin/settings', label: 'Settings', icon: 'gear' },
];

const AdminContext = createContext(null);
export const useAdmin = () => useContext(AdminContext);

function GlobalSearch() {
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => { setOpen(false); setQ(''); }, [location.pathname]);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setRes(null); return undefined; }
    const t = setTimeout(() => {
      api('/admin/search', { query: { q: term } }).then(setRes).catch(() => setRes({ users: [], games: [], bets: [] }));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const total = res ? res.users.length + res.games.length + res.bets.length : 0;
  const first = res?.users[0] ? `/admin/users/${res.users[0]._id}` : res?.games[0] ? `/admin/games/${res.games[0]._id}` : null;

  return (
    <div className="admin-search" ref={ref}>
      <Icon name="search" size={17} />
      <input
        type="search"
        placeholder="Search users, games, bet IDs…"
        aria-label="Search"
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => { if (e.key === 'Enter' && first) navigate(first); if (e.key === 'Escape') setOpen(false); }}
      />
      {open && q.trim().length >= 2 && res && (
        <div className="search-pop" role="listbox">
          {total === 0 && <div className="empty small">No matches for “{q.trim()}”.</div>}
          {res.users.length > 0 && <h4>Users</h4>}
          {res.users.map((u) => (
            <Link key={u._id} to={`/admin/users/${u._id}`}><span className="avatar" style={{ width: 26, height: 26, fontSize: 10 }}>{initials(u.name)}</span><span className="ellipsis"><strong>{u.name}</strong> <span className="muted small">{u.email}</span></span><span className="spacer" /><span className="tag">{u.role}</span></Link>
          ))}
          {res.games.length > 0 && <h4>Games</h4>}
          {res.games.map((g) => (
            <Link key={g._id} to={`/admin/games/${g._id}`}><Icon name="dice" size={18} /><span className="ellipsis">{g.gameName}</span><span className="spacer" /><span className="small muted">{g.status.replace('_', ' ')}</span></Link>
          ))}
          {res.bets.length > 0 && <h4>Bets</h4>}
          {res.bets.map((b) => (
            <Link key={b._id} to={`/admin/games/${b.gameId}`}><Icon name="ticket" size={18} /><span className="mono">{b.betId}</span><span className="spacer" /><span className="small muted">{b.betType} {b.number} · {b.amount} pts · {b.status}</span></Link>
          ))}
        </div>
      )}
    </div>
  );
}

function AdminMenu() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  return (
    <div className="user-menu" ref={ref}>
      <button type="button" className="user-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="avatar" style={{ background: 'var(--gold-soft)', color: 'var(--gold)', border: '1px solid var(--gold-line)' }}><Icon name="star" size={18} /></span>
        <span className="user-name" style={{ textAlign: 'left', lineHeight: 1.2 }}><span style={{ display: 'block', fontSize: 14 }}>{user.name}</span><span className="small muted">Administrator</span></span>
        <Icon name="chevronDown" size={16} className="chev" />
      </button>
      {open && (
        <div className="menu" role="menu">
          <div className="menu-head"><div className="strong">{user.name}</div><div className="muted small">@{user.username}</div></div>
          <Link role="menuitem" to="/admin/settings" onClick={() => setOpen(false)}><Icon name="gear" size={18} />Settings</Link>
          <Link role="menuitem" to="/admin/audit" onClick={() => setOpen(false)}><Icon name="history" size={18} />Audit logs</Link>
          <button role="menuitem" type="button" onClick={() => { logout(); navigate('/login'); }}><Icon name="logout" size={18} />Log out</button>
        </div>
      )}
    </div>
  );
}

function MaintenanceQuick() {
  const { settings, reloadSettings, reloadSystem } = useAdmin();
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const on = settings?.maintenance?.enabled;
  const toggle = async () => {
    if (!armed) { setArmed(true); return; }
    setBusy(true);
    try {
      await api('/admin/settings', { method: 'PUT', body: { settings: { maintenance: { enabled: !on } } } });
      await Promise.all([reloadSettings(), reloadSystem()]);
    } catch (e) {
      window.alert(e.message);
    } finally {
      setBusy(false);
      setArmed(false);
    }
  };
  return (
    <button type="button" className={on ? 'on' : ''} disabled={!settings || busy} onClick={toggle} onBlur={() => setArmed(false)} aria-pressed={Boolean(on)}>
      <Icon name="lock" size={17} />
      {armed ? (on ? 'Click to reopen' : 'Click to confirm') : on ? 'Maintenance: ON' : 'Maintenance Mode'}
    </button>
  );
}

export default function AdminLayout() {
  const location = useLocation();
  const [drawer, setDrawer] = useState(false);
  const [system, setSystem] = useState(null);
  const [settings, setSettings] = useState(null);
  const [alertCount, setAlertCount] = useState(0);
  const [walletRequestCount, setWalletRequestCount] = useState(0);

  const reloadSystem = useCallback(() => api('/admin/system').then(setSystem).catch(() => setSystem((s) => s && { ...s, failed: true })), []);
  const reloadSettings = useCallback(() => api('/admin/settings').then((r) => setSettings(r.settings)).catch(() => {}), []);
  const reloadAlerts = useCallback(() => api('/admin/points/alerts', { query: { days: 7 } }).then((r) => setAlertCount(r.alerts.length)).catch(() => {}), []);
  const reloadWalletRequests = useCallback(() => api('/admin/wallet-requests', { query: { status: 'pending', limit: 1 } }).then((r) => setWalletRequestCount(r.pendingCount)).catch(() => {}), []);

  useEffect(() => {
    reloadSystem(); reloadSettings(); reloadAlerts(); reloadWalletRequests();
    const t = setInterval(() => { reloadSystem(); reloadAlerts(); reloadWalletRequests(); }, 60000);
    return () => clearInterval(t);
  }, [reloadSystem, reloadSettings, reloadAlerts, reloadWalletRequests]);
  useEffect(() => { setDrawer(false); }, [location.pathname]);

  const failing = system?.checks?.filter((c) => !c.ok) || [];
  const overdue = system?.checks?.find((c) => c.key === 'results');
  const badges = {
    results: overdue && !overdue.ok ? Number.parseInt(overdue.detail, 10) || 1 : 0,
    alerts: alertCount,
    walletRequests: walletRequestCount,
  };

  return (
    <AdminContext.Provider value={{ system, settings, reloadSystem, reloadSettings, reloadAlerts }}>
      <div className={`admin-root admin-shell ${drawer ? 'open' : ''}`}>
        <aside className="admin-side" aria-label="Admin navigation">
          <Link to="/admin" className="brand">
            <span className="brand-mark"><Crown size={38} /></span>
            <span><div className="brand-name" style={{ fontSize: 20 }}>Matka<span>Points</span></div><span className="admin-badge">Admin Panel</span></span>
          </Link>
          <nav className="admin-nav">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'active' : '')}>
                <Icon name={n.icon} size={19} />{n.label}
                {n.badge && badges[n.badge] > 0 && <span className="count" aria-label={`${badges[n.badge]} need attention`}>{badges[n.badge]}</span>}
              </NavLink>
            ))}
          </nav>
          <div className="admin-section">Quick Actions</div>
          <div className="quick">
            <Link to="/admin/games?new=1"><Icon name="plus" size={17} />Create Game</Link>
            <Link to="/admin/adjustments"><Icon name="coins" size={17} />Add Points</Link>
            <Link to="/admin/notifications?new=1"><Icon name="bell" size={17} />Send Notification</Link>
            <MaintenanceQuick />
          </div>
          <div className="admin-foot">
            <span>v{system?.version || '–'}</span>
            <span className={`health ${!system ? 'warn' : failing.some((c) => c.key === 'database' || c.key === 'api') ? 'bad' : failing.length ? 'warn' : ''}`}>
              {!system ? 'Checking…' : failing.length ? `${failing.length} check(s) need attention` : 'All systems normal'}
            </span>
          </div>
        </aside>
        <div className="admin-backdrop" onClick={() => setDrawer(false)} aria-hidden="true" />
        <div className="admin-main">
          <header className="admin-top">
            <button type="button" className="icon-btn mobile-only" aria-label="Open menu" onClick={() => setDrawer(true)}><Icon name="menu" /></button>
            {settings?.maintenance?.enabled && <Link to="/admin/settings#maintenance" className="tag bad">Maintenance mode on</Link>}
            <GlobalSearch />
            <Link to="/admin/points?tab=alerts" className="icon-btn" aria-label={`Point alerts${alertCount ? `: ${alertCount}` : ''}`} title="Unusual point activity (7 days)">
              <Icon name="bell" size={22} />
              {alertCount > 0 && <span className="dot-badge">{alertCount > 9 ? '9+' : alertCount}</span>}
            </Link>
            <AdminMenu />
          </header>
          <main className="admin-content" id="main">
            <Outlet />
          </main>
        </div>
      </div>
    </AdminContext.Provider>
  );
}
