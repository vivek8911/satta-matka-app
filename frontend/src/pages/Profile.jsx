import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { Alert, Card, PageHeader } from '../components/ui';
import { fmtDate } from '../format';

export default function Profile() {
  const { data, error, reload } = useApi(() => api('/users/profile'), []);
  const [form, setForm] = useState({ name: '', phone: '' });
  const action = useAction();

  useEffect(() => {
    if (data?.user) setForm({ name: data.user.name, phone: data.user.phone });
  }, [data]);

  const submit = (e) => {
    e.preventDefault();
    action.run(async () => {
      await api('/users/profile', { method: 'PUT', body: { name: form.name.trim(), phone: form.phone.trim() } });
      await reload();
    }, 'Profile saved.');
  };

  return (
    <div className="stack">
      <PageHeader title="Profile" />
      <Alert error={error} />
      {data && (
        <Card title="Your details" subtitle={`${data.user.email} · joined ${fmtDate(data.user.createdAt)}`}>
          <form className="stack" onSubmit={submit} style={{ maxWidth: 420 }}>
            <label className="field">Name<input required minLength={2} maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label className="field">Phone<input required pattern="\d{10,15}" inputMode="numeric" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
            <Alert error={action.error && { message: action.error }} message={action.message} />
            <div className="row"><button className="primary" type="submit" disabled={action.busy}>Save</button></div>
          </form>
        </Card>
      )}
    </div>
  );
}
