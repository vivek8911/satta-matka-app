import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '../auth';
import AdminLayout from './AdminLayout';
import AdminLogin from './AdminLogin';
import AdminDashboard from './pages/Dashboard';
import AdminUsers from './pages/Users';
import AdminUserDetail from './pages/UserDetail';
import AdminGames from './pages/Games';
import AdminGameDetail from './pages/GameDetail';
import AdminResults from './pages/Results';
import AdminBets from './pages/Bets';
import AdminPoints from './pages/Points';
import AdminPromotions from './pages/Promotions';
import AdminAnalytics from './pages/Analytics';
import AdminNotifications from './pages/Notifications';
import AdminAudit from './pages/Audit';
import AdminSettings from './pages/Settings';
import AdminBanners from './pages/Banners';
import AdminAdjustments from './pages/Adjustments';
import AdminWalletSettings from './pages/WalletSettings';
import AdminWalletRequests from './pages/WalletRequests';

function AdminOnly({ children }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== 'admin') return <div className="admin-access-denied"><h1>Admin access required</h1><p>This account cannot open the administration platform.</p><a href="/login">Sign in with an admin account</a></div>;
  return children;
}

function LedgerRedirect() {
  const params = new URLSearchParams(window.location.search);
  params.set('tab', 'ledger');
  return <Navigate to={`/admin/points?${params}`} replace />;
}

export default function AdminApp() {
  const { user } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={user?.role === 'admin' ? <Navigate to="/admin" replace /> : <AdminLogin />} />
      <Route path="/admin" element={<AdminOnly><AdminLayout /></AdminOnly>}>
        <Route index element={<AdminDashboard />} />
        <Route path="users" element={<AdminUsers />} />
        <Route path="users/:userId" element={<AdminUserDetail />} />
        <Route path="games" element={<AdminGames />} />
        <Route path="games/:gameId" element={<AdminGameDetail />} />
        <Route path="results" element={<AdminResults />} />
        <Route path="bets" element={<AdminBets />} />
        <Route path="points" element={<AdminPoints />} />
        <Route path="wallet-requests" element={<AdminWalletRequests />} />
        <Route path="transactions" element={<LedgerRedirect />} />
        <Route path="promotions" element={<AdminPromotions />} />
        <Route path="analytics" element={<AdminAnalytics />} />
        <Route path="notifications" element={<AdminNotifications />} />
        <Route path="banners" element={<AdminBanners />} />
        <Route path="banner" element={<Navigate to="/admin/banners" replace />} />
        <Route path="adjustments" element={<AdminAdjustments />} />
        <Route path="wallet-settings" element={<AdminWalletSettings />} />
        <Route path="audit" element={<AdminAudit />} />
        <Route path="settings" element={<AdminSettings />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
      <Route path="/" element={<Navigate to={user?.role === 'admin' ? '/admin' : '/login'} replace />} />
      <Route path="*" element={<Navigate to={user?.role === 'admin' ? '/admin' : '/login'} replace />} />
    </Routes>
  );
}
