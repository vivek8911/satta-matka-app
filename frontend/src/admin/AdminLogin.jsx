import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { useAction } from '../hooks';
import { Alert } from '../components/ui';
import Icon, { Crown } from '../components/icons';
import './admin.css';

export default function AdminLogin() {
  const { user, loginAdmin } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const action = useAction();

  if (user?.role === 'admin') return <Navigate to="/admin" replace />;

  const submit = async (event) => {
    event.preventDefault();
    const signedIn = await action.run(() => loginAdmin(username.trim(), password));
    if (signedIn?.role === 'admin') navigate('/admin', { replace: true });
    else if (signedIn) action.setError('This account does not have administrator access.');
  };

  return (
    <main className="admin-login-page">
      <section className="admin-login-card">
        <div className="admin-login-brand"><span className="brand-mark"><Crown size={36} /></span><div><strong>Matka<span>Points</span></strong><small>Administration</small></div></div>
        <div className="admin-login-heading"><span className="admin-login-icon"><Icon name="lock" size={21} /></span><div><h1>Admin sign in</h1><p>Use your administrator username and password.</p></div></div>
        <form onSubmit={submit}>
          <label className="field">Username
            <input required autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} />
          </label>
          <label className="field">Password
            <input required type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          <Alert error={action.error && { message: action.error }} />
          <button className="primary lg block" type="submit" disabled={action.busy}>{action.busy ? 'Signing in…' : 'Sign in to admin'}</button>
        </form>
        <p className="admin-login-note"><Icon name="shield" size={16} /> Admin access is verified by the server for every protected request.</p>
      </section>
    </main>
  );
}
