import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { useAction, useApi } from '../../hooks';
import Icon from '../../components/icons';
import { Alert } from '../../components/ui';
import { fmt, fmtDate } from '../../format';
import { usePlayer } from '../PlayerContext';
import { initials } from '../PlayerLayout';
import { PlayerPageHeader, VirtualNotice } from '../shared';
import { BetStatsTiles } from './MyBets';

export default function Profile() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const { balance } = usePlayer();
  const { data, error, reload } = useApi(() => api('/users/profile'), []);
  const stats = useApi(() => api('/bets/me/stats'), []);
  const [form, setForm] = useState({ name: '', phone: '' });
  const action = useAction();
  const u = data?.user;

  useEffect(() => {
    if (u) setForm({ name: u.name, phone: u.phone || '' });
  }, [u]);

  const dirty = u && (form.name.trim() !== u.name || form.phone.trim() !== (u.phone || ''));
  const submit = (e) => {
    e.preventDefault();
    action.run(async () => {
      await api('/users/profile', { method: 'PUT', body: { name: form.name.trim(), phone: form.phone.trim() } });
      await reload();
    }, 'Profile saved.');
  };

  return (
    <div className="stack">
      <PlayerPageHeader icon="user" title="My Profile" subtitle="Your account details and playing stats." />
      <Alert error={error} />

      <section className="card raised row-between">
        <div className="row" style={{ gap: 20 }}>
          <span className="avatar lg">{initials(u?.name || '')}</span>
          <div className="stack-sm" style={{ gap: 4 }}>
            <h2 style={{ fontSize: 24 }}>{u?.name || '—'}</h2>
            <span className="muted row" style={{ gap: 6 }}><Icon name="mail" size={16} />{u?.email}</span>
            <span className="small faint">Member since {u ? fmtDate(u.createdAt) : '—'}</span>
          </div>
        </div>
        <div className="row" style={{ gap: 14 }}>
          <span className="disc lg gold"><Icon name="coins" size={28} /></span>
          <div><div className="small muted">Virtual points</div><div className="strong tabular" style={{ fontSize: 26 }}>{balance === null ? '—' : fmt(balance)}</div></div>
        </div>
      </section>

      <BetStatsTiles stats={stats.data?.stats} />

      <div className="grid-2">
        <section className="card">
          <div className="card-header"><h2><Icon name="gear" size={22} />Account details</h2></div>
          {u && (
            <form className="stack-sm" onSubmit={submit} style={{ gap: 14 }}>
              <label className="field">Full name<input required minLength={2} maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" /></label>
              <label className="field">Phone<input required pattern="\d{10,15}" inputMode="numeric" title="10–15 digits" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} autoComplete="tel" /></label>
              <label className="field">Email<input value={u.email} disabled /></label>
              <p className="small faint">Email can't be changed. Your phone number is never shown to other players or agents.</p>
              <Alert error={action.error && { message: action.error }} message={action.message} />
              <div className="row"><button className="primary" type="submit" disabled={action.busy || !dirty}>{action.busy ? 'Saving…' : 'Save changes'}</button></div>
            </form>
          )}
        </section>

        <div className="stack">
          <section className="card">
            <div className="card-header"><h2><Icon name="list" size={22} />Shortcuts</h2></div>
            <div className="menu" style={{ position: 'static', boxShadow: 'none', border: 0, padding: 0, background: 'transparent' }}>
              <Link to="/play/bets"><Icon name="ticket" size={18} />My bets<span className="spacer" /><Icon name="chevronRight" size={16} /></Link>
              <Link to="/play/transactions"><Icon name="history" size={18} />Transaction history<span className="spacer" /><Icon name="chevronRight" size={16} /></Link>
              <Link to="/play/notifications"><Icon name="bell" size={18} />Notifications<span className="spacer" /><Icon name="chevronRight" size={16} /></Link>
              <Link to="/play/rules"><Icon name="book" size={18} />Game rules<span className="spacer" /><Icon name="chevronRight" size={16} /></Link>
              <button type="button" onClick={() => { logout(); navigate('/login'); }} style={{ color: 'var(--critical-text)' }}><Icon name="logout" size={18} />Log out</button>
            </div>
          </section>
          <VirtualNotice />
        </div>
      </div>
    </div>
  );
}
