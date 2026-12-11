import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { homeFor, useAuth } from '../auth';
import { useAction } from '../hooks';
import { Alert } from '../components/ui';
import AuthShell from '../components/AuthShell';

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [form, setForm] = useState({
    name: '', email: '', phone: '', password: '', role: 'player', agentId: params.get('agent') || '',
  });
  const action = useAction();
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    const body = { ...form, agentId: form.role === 'player' && form.agentId.trim() ? form.agentId.trim() : undefined };
    const user = await action.run(() => register(body));
    if (user) navigate(homeFor(user.role), { replace: true });
  };

  return (
    <AuthShell>
      <form className="card auth-card" onSubmit={submit}>
        <div className="card-title">
          <h2>Create your account</h2>
          <p>Points are virtual: they can't be bought or cashed out. Signing in never adds points.</p>
        </div>
        <label className="field">Name<input required minLength={2} maxLength={80} value={form.name} onChange={set('name')} autoComplete="name" /></label>
        <label className="field">Email<input required type="email" value={form.email} onChange={set('email')} autoComplete="email" /></label>
        <label className="field">Phone (10–15 digits)<input required pattern="\d{10,15}" inputMode="numeric" value={form.phone} onChange={set('phone')} autoComplete="tel" /></label>
        <label className="field">Password (at least 8 characters)<input required type="password" minLength={8} value={form.password} onChange={set('password')} autoComplete="new-password" /></label>
        <label className="field">I am a
          <select value={form.role} onChange={set('role')}>
            <option value="player">Player</option>
            <option value="agent">Agent</option>
          </select>
        </label>
        {form.role === 'player' && (
          <label className="field">Agent ID (optional)<input value={form.agentId} onChange={set('agentId')} placeholder="Given to you by your agent" /></label>
        )}
        <Alert error={action.error && { message: action.error }} />
        <button className="primary lg block" type="submit" disabled={action.busy}>{action.busy ? 'Creating…' : 'Create account'}</button>
        <p className="muted small" style={{ textAlign: 'center' }}>Already registered? <Link to="/login">Sign in</Link></p>
      </form>
    </AuthShell>
  );
}
