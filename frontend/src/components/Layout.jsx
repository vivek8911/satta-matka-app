import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { Crown } from './icons';

const NAV = {
  // Admins use admin/AdminLayout.
  agent: [
    { to: '/agent', label: 'Dashboard', end: true },
    { to: '/agent/wallet', label: 'Wallet' },
    { to: '/profile', label: 'Profile' },
  ],
  player: [
    { to: '/play', label: 'Games', end: true },
    { to: '/play/wallet', label: 'Wallet' },
    { to: '/play/bets', label: 'My bets' },
    { to: '/profile', label: 'Profile' },
  ],
};

const ROLE_TITLES = { admin: 'Admin panel', agent: 'Agent', player: 'Player' };

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="app">
      <nav className="sidebar" aria-label="Main">
        <div className="brand">
          <span className="brand-mark"><Crown size={34} /></span>
          <span className="brand-name" style={{ fontSize: 19 }}>Matka<span>Points</span></span>
        </div>
        <div className="brand-sub muted small">{ROLE_TITLES[user.role]} · points have no cash value</div>
        {NAV[user.role].map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            {item.label}
          </NavLink>
        ))}
        <div className="sidebar-footer">
          <div>
            <div>{user.name}</div>
            <div className="muted small">{user.username || user.email}</div>
          </div>
          <button type="button" onClick={() => { logout(); navigate('/login'); }}>Log out</button>
        </div>
      </nav>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
