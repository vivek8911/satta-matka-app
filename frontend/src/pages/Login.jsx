import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { homeFor, useAuth } from '../auth';
import { useAction } from '../hooks';
import { Alert } from '../components/ui';
import AuthShell from '../components/AuthShell';

export default function Login() {
  const { loginPlayer } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const action = useAction();

  const submit = async (e) => {
    e.preventDefault();
    const user = await action.run(() => loginPlayer(email.trim(), password));
    if (user) navigate(homeFor(user.role), { replace: true });
  };

  return (
    <AuthShell>
      <form className="card auth-card" onSubmit={submit}>
        <div className="card-title">
          <h2>Welcome back</h2>
          <p>Sign in to your player or agent account.</p>
        </div>
        <label className="field">Email
          <input
            required
            autoComplete="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="field">Password
          <input required type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <Alert error={action.error && { message: action.error }} />
        <button className="primary lg block" type="submit" disabled={action.busy}>{action.busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="muted small" style={{ textAlign: 'center' }}>New here? <Link to="/register">Create a free account</Link></p>
      </form>
    </AuthShell>
  );
}
