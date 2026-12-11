import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Link, NavLink, Outlet, useLocation, useNavigate,
} from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import Icon, { Crown } from '../components/icons';
import { fmt } from '../format';
import { PlayerProvider, usePlayer } from './PlayerContext';
import { shortDuration, useNow } from './shared';

const SIDE_NAV = [
  { to: '/play', label: 'Dashboard', icon: 'home', end: true },
  { to: '/play/games', label: 'Play Game', icon: 'dice' },
  { to: '/play/results', label: 'Results', icon: 'chart' },
  { to: '/play/bets', label: 'My Bets', icon: 'ticket' },
  { to: '/play/wallet', label: 'Wallet', icon: 'wallet' },
  { to: '/play/transactions', label: 'Transactions', icon: 'history' },
  { to: '/play/leaderboard', label: 'Leaderboard', icon: 'trophy' },
  { to: '/play/bonus', label: 'Daily Bonus', icon: 'gift' },
  { to: '/play/rules', label: 'Game Rules', icon: 'book' },
];

const TOP_NAV = [
  { to: '/play', label: 'Home', end: true },
  { to: '/play/games', label: 'Games' },
  { to: '/play/results', label: 'Results' },
  { to: '/play/leaderboard', label: 'Leaderboard' },
  { to: '/play/rules', label: 'Rules' },
];

const MOBILE_TABS = [
  { to: '/play', label: 'Home', icon: 'home', end: true },
  { to: '/play/games', label: 'Games', icon: 'dice' },
  { to: '/play/bets', label: 'My Bets', icon: 'ticket' },
  { to: '/play/wallet', label: 'Wallet', icon: 'wallet' },
  { to: '/play/results', label: 'Results', icon: 'chart' },
];

export const initials = (name = '') => name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';

// Claiming the daily bonus from anywhere (sidebar card, dashboard, bonus page).
export function useDailyBonus() {
  const { wallet, refresh } = usePlayer();
  const [state, setState] = useState({ busy: false, error: null, message: null });
  const claim = useCallback(async () => {
    setState({ busy: true, error: null, message: null });
    try {
      const res = await api('/wallet/daily-bonus', { method: 'POST' });
      await refresh();
      setState({ busy: false, error: null, message: res.message || 'Bonus claimed.' });
    } catch (err) {
      await refresh();
      setState({ busy: false, error: err.message, message: null });
    }
  }, [refresh]);
  return { ...state, claim, bonus: wallet?.dailyBonus };
}

function BonusPromo() {
  const { bonus, claim, busy, error, message } = useDailyBonus();
  const now = useNow(1000);
  const waitMs = bonus?.nextAvailableAt ? new Date(bonus.nextAvailableAt).getTime() - now : 0;
  const available = bonus && bonus.enabled !== false && (bonus.available || waitMs <= 0);
  if (bonus && bonus.enabled === false) return null;
  return (
    <section className="promo" aria-label="Daily bonus">
      <Icon name="gift" size={44} strokeWidth={1.5} className="gold" />
      <h3>Daily Bonus</h3>
      <p>Claim your free virtual points every day!</p>
      {available ? (
        <button type="button" className="primary block lg" onClick={claim} disabled={busy}>
          {busy ? 'Claiming…' : `Claim ${fmt(bonus.amount)}`}
        </button>
      ) : (
        <Link to="/play/bonus" className="btn block">
          {bonus ? <>Next in <span className="tabular">{shortDuration(waitMs)}</span></> : 'Daily Bonus'}
        </Link>
      )}
      {(message || error) && <p className={`small ${error ? 'bad' : 'good'}`} role="status">{error || message}</p>}
    </section>
  );
}

function UserMenu({ onLogout }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div className="user-menu" ref={ref}>
      <button type="button" className="user-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="avatar">{initials(user.name)}</span>
        <span className="user-name">{user.name}</span>
        <Icon name="chevronDown" size={18} className="chev" />
      </button>
      {open && (
        <div className="menu" role="menu">
          <div className="menu-head">
            <div className="strong">{user.name}</div>
            <div className="muted small">{user.email}</div>
          </div>
          <Link role="menuitem" to="/play/profile"><Icon name="user" size={18} />My profile</Link>
          <Link role="menuitem" to="/play/wallet"><Icon name="wallet" size={18} />Wallet</Link>
          <Link role="menuitem" to="/play/transactions"><Icon name="history" size={18} />Transactions</Link>
          <Link role="menuitem" to="/play/notifications"><Icon name="bell" size={18} />Notifications</Link>
          <Link role="menuitem" to="/play/rules"><Icon name="book" size={18} />Game rules</Link>
          <button role="menuitem" type="button" onClick={onLogout}><Icon name="logout" size={18} />Log out</button>
        </div>
      )}
    </div>
  );
}

function Shell() {
  const { logout } = useAuth();
  const { balance, unread } = usePlayer();
  const navigate = useNavigate();
  const location = useLocation();
  const [drawer, setDrawer] = useState(false);

  useEffect(() => {
    setDrawer(false);
    window.scrollTo(0, 0);
  }, [location.pathname]);

  const doLogout = () => { logout(); navigate('/login'); };

  const brand = (
    <Link to="/play" className="brand" aria-label="Matka Points home">
      <span className="brand-mark"><Crown size={42} /></span>
      <span>
        <div className="brand-name">Matka<span>Points</span></div>
        <div className="brand-tag">Number Prediction Game</div>
      </span>
    </Link>
  );

  return (
    <div className={`shell ${drawer ? 'drawer-open' : ''}`}>
      <aside className="shell-sidebar" aria-label="Main navigation">
        {brand}
        <nav className="side-nav">
          {SIDE_NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `side-link ${isActive ? 'active' : ''}`}>
              <Icon name={item.icon} size={22} />{item.label}
            </NavLink>
          ))}
        </nav>
        <BonusPromo />
      </aside>
      <div className="drawer-backdrop" onClick={() => setDrawer(false)} aria-hidden="true" />

      <div className="shell-main">
        <header className="topbar">
          <button type="button" className="icon-btn mobile-only" aria-label="Open menu" onClick={() => setDrawer(true)}>
            <Icon name="menu" />
          </button>
          {brand}
          <nav className="top-nav" aria-label="Primary">
            {TOP_NAV.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `top-link ${isActive ? 'active' : ''}`}>
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="top-actions">
            <Link to="/play/wallet" className="balance-chip" title="Your virtual points">
              <Icon name="coins" size={18} />{balance === null ? '—' : fmt(balance)}
            </Link>
            <Link to="/play/notifications" className="icon-btn" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
              <Icon name="bell" size={24} />
              {unread > 0 && <span className="dot-badge">{unread > 9 ? '9+' : unread}</span>}
            </Link>
            <UserMenu onLogout={doLogout} />
          </div>
        </header>

        <main className="page" id="main">
          <Outlet />
        </main>
      </div>

      <nav className="mobile-tabs" aria-label="Quick navigation">
        {MOBILE_TABS.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => (isActive ? 'active' : '')}>
            <Icon name={item.icon} size={22} />{item.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

export default function PlayerLayout() {
  return (
    <PlayerProvider>
      <Shell />
    </PlayerProvider>
  );
}
