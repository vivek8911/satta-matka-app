import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import { RequireRole, homeFor, useAuth } from './auth';
import Layout from './components/Layout';
import Login from './pages/Login';
import Register from './pages/Register';
import Profile from './pages/Profile';
import Wallet from './pages/Wallet';
import PlayerLayout from './player/PlayerLayout';
import PlayerDashboard from './player/pages/Dashboard';
import PlayerGames from './player/pages/Games';
import PlayerGameDetail from './player/pages/GameDetail';
import PlayerResults from './player/pages/Results';
import PlayerBets from './player/pages/MyBets';
import PlayerWallet from './player/pages/Wallet';
import PlayerTransactions from './player/pages/Transactions';
import PlayerLeaderboard from './player/pages/Leaderboard';
import PlayerBonus from './player/pages/Bonus';
import PlayerNotifications from './player/pages/Notifications';
import PlayerProfile from './player/pages/Profile';
import PlayerRules from './player/pages/Rules';
import AgentDashboard from './pages/agent/Dashboard';

const guard = (roles, element) => <RequireRole roles={roles}>{element}</RequireRole>;

// Admin URLs on the player origin forward to the separately hosted admin app.
const adminAppUrl = (import.meta.env.VITE_ADMIN_URL || (import.meta.env.DEV ? 'http://127.0.0.1:5174' : '')).replace(/\/+$/, '');
function AdminPlatformRedirect() {
  const { pathname, search, hash } = useLocation();
  useEffect(() => {
    if (adminAppUrl) window.location.replace(`${adminAppUrl}${pathname}${search}${hash}`);
  }, [pathname, search, hash]);

  if (adminAppUrl) return <main className="auth-page"><div className="card auth-card"><h2>Opening admin platform…</h2><p>If you are not redirected, <a href={`${adminAppUrl}${pathname}${search}${hash}`}>continue to admin</a>.</p></div></main>;
  return <main className="auth-page"><div className="card auth-card"><h2>Admin platform is separate</h2><p>Open the admin website address provided by your administrator.</p></div></main>;
}

export default function App() {
  const { user } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to={homeFor(user.role)} replace /> : <Login />} />
      <Route path="/register" element={user ? <Navigate to={homeFor(user.role)} replace /> : <Register />} />

      <Route path="/admin/*" element={<AdminPlatformRedirect />} />

      <Route element={guard(['agent', 'player'], <Layout />)}>
        <Route path="/agent" element={guard(['agent'], <AgentDashboard />)} />
        <Route path="/agent/wallet" element={guard(['agent'], <Wallet />)} />

        <Route path="/profile" element={user?.role === 'player' ? <Navigate to="/play/profile" replace /> : guard(['agent'], <Profile />)} />
      </Route>

      <Route path="/play" element={guard(['player'], <PlayerLayout />)}>
        <Route index element={<PlayerDashboard />} />
        <Route path="games" element={<PlayerGames />} />
        <Route path="games/:gameId" element={<PlayerGameDetail />} />
        <Route path="results" element={<PlayerResults />} />
        <Route path="bets" element={<PlayerBets />} />
        <Route path="wallet" element={<PlayerWallet />} />
        <Route path="transactions" element={<PlayerTransactions />} />
        <Route path="leaderboard" element={<PlayerLeaderboard />} />
        <Route path="bonus" element={<PlayerBonus />} />
        <Route path="notifications" element={<PlayerNotifications />} />
        <Route path="profile" element={<PlayerProfile />} />
        <Route path="rules" element={<PlayerRules />} />
        <Route path="*" element={<Navigate to="/play" replace />} />
      </Route>

      <Route path="*" element={<Navigate to={user ? homeFor(user.role) : '/login'} replace />} />
    </Routes>
  );
}
