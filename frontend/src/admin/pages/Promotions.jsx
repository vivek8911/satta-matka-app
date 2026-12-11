import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useAction, useApi } from '../../hooks';
import { Alert, ConfirmButton, DataTable, Pagination } from '../../components/ui';
import Icon from '../../components/icons';
import { fmt, fmtDateTime } from '../../format';
import { useAdmin } from '../AdminLayout';
import {
  AdminPage, Field, Panel, newRequestId,
} from '../ui';

const AUDIENCES = [
  { value: 'all_players', label: 'All active players' },
  { value: 'all_users', label: 'All active players and agents' },
  { value: 'selected', label: 'Selected users' },
];
const AUDIENCE_LABEL = Object.fromEntries(AUDIENCES.map((a) => [a.value, a.label]));

function UserPicker({ selected, onChange }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setResults([]); return undefined; }
    const t = setTimeout(() => {
      api('/admin/users', { query: { search: term, status: 'active', limit: 8 } }).then((r) => setResults(r.users)).catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const add = (u) => { if (!selected.some((s) => s._id === u._id)) onChange([...selected, u]); setQ(''); };
  return (
    <div className="stack" style={{ gap: 8 }}>
      <input type="search" placeholder="Search active users by name, username or email" aria-label="Find users" value={q} onChange={(e) => setQ(e.target.value)} />
      {results.length > 0 && (
        <div className="panel" style={{ maxHeight: 220, overflow: 'auto' }}>
          {results.map((u) => (
            <button key={u._id} type="button" className="ghost" style={{ width: '100%', justifyContent: 'flex-start', border: 0, borderRadius: 0 }} onClick={() => add(u)} disabled={selected.some((s) => s._id === u._id)}>
              <Icon name="plus" size={14} /><strong>{u.name}</strong><span className="small muted">{u.email} · {u.role}</span>
            </button>
          ))}
        </div>
      )}
      <div className="toolbar" aria-label="Selected users">
        {selected.length === 0 && <span className="small muted">No users selected yet.</span>}
        {selected.map((u) => (
          <span key={u._id} className="tag violet">{u.name}<button type="button" className="ghost" aria-label={`Remove ${u.name}`} style={{ padding: 0, border: 0, marginLeft: 4 }} onClick={() => onChange(selected.filter((s) => s._id !== u._id))}><Icon name="close" size={12} /></button></span>
        ))}
      </div>
    </div>
  );
}

function GrantForm({ onSent }) {
  const { settings } = useAdmin();
  const max = settings?.points.maxPromotionPerUser ?? 100000;
  const [form, setForm] = useState({ amount: '', reason: '', audience: 'all_players' });
  const [selected, setSelected] = useState([]);
  const [requestId, setRequestId] = useState(newRequestId);
  const [submitted, setSubmitted] = useState(false);
  const action = useAction();
  const amount = Number(form.amount);
  const errors = {
    amount: !Number.isInteger(amount) || amount < 1 ? 'Enter a whole number of points above 0.' : amount > max ? `At most ${fmt(max)} points per user (Settings → Points).` : null,
    reason: form.reason.trim().length < 3 ? 'A reason of at least 3 characters is required. Recipients see it.' : null,
    users: form.audience === 'selected' && selected.length === 0 ? 'Select at least one user.' : null,
  };
  const valid = !Object.values(errors).some(Boolean);
  const reset = () => { setForm({ amount: '', reason: '', audience: form.audience }); setSelected([]); setRequestId(newRequestId()); setSubmitted(false); };
  const send = () => action.run(async () => {
    const res = await api('/admin/promotions', {
      method: 'POST',
      body: {
        amount, reason: form.reason.trim(), audience: form.audience, requestId, ...(form.audience === 'selected' ? { userIds: selected.map((u) => u._id) } : {}),
      },
    });
    reset();
    await onSent();
    return res;
  }, (res) => res.message);

  return (
    <form className="stack" onSubmit={(e) => e.preventDefault()} noValidate>
      <div className="fgrid">
        <Field label="Points per user" error={submitted && errors.amount} hint={`Up to ${fmt(max)} per user.`}>
          <input type="number" min="1" step="1" inputMode="numeric" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
        </Field>
        <Field label="Recipients">
          <select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })}>
            {AUDIENCES.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
          </select>
        </Field>
        <Field label="Reason" className="full" error={submitted && errors.reason} hint="Shown in each recipient's points history.">
          <input maxLength={200} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="e.g. Diwali festival bonus" />
        </Field>
        {form.audience === 'selected' && (
          <div className="full">
            <UserPicker selected={selected} onChange={setSelected} />
            {submitted && errors.users && <span className="field-error">{errors.users}</span>}
          </div>
        )}
      </div>
      <p className="small muted">Blocked and inactive accounts are skipped. Each user is credited once per promotion, even if you click twice or the request is retried. Points are virtual and cannot be transferred or redeemed.</p>
      <Alert error={action.error && { message: action.error }} message={action.message} />
      <div className="toolbar">
        {valid ? (
          <ConfirmButton className="primary" disabled={action.busy} onConfirm={send} confirmLabel={`Send ${fmt(amount)} pts to ${form.audience === 'selected' ? `${selected.length} user(s)` : AUDIENCE_LABEL[form.audience].toLowerCase()}?`}>
            {action.busy ? 'Sending…' : 'Grant points'}
          </ConfirmButton>
        ) : (
          <button type="button" className="primary small" onClick={() => setSubmitted(true)}>Grant points</button>
        )}
      </div>
    </form>
  );
}

export default function AdminPromotions() {
  const { settings } = useAdmin();
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useApi(() => api('/admin/promotions', { query: { page, limit: 20 } }), [page]);
  useEffect(() => {
    if (params.get('new') === '1') {
      document.getElementById('grant')?.querySelector('input')?.focus();
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  return (
    <AdminPage icon="gift" title="Promotions" subtitle="Grant free points to groups of users. Every grant is recorded in the ledger and the audit log.">
      {settings && !settings.points.promotionsEnabled && <div className="alert error" role="status">Promotional campaigns are turned off. <Link to="/admin/wallet-settings#promotions">Turn them on in Wallet Settings</Link> to send grants.</div>}
      <div className="agrid-12">
        <Panel icon="coins" title="Grant points" id="grant"><GrantForm onSent={reload} /></Panel>
        <Panel icon="history" title="Promotion history" flush>
          <Alert error={error} />
          <div className={loading ? 'loading-fade' : ''}>
            <DataTable
              rows={data?.promotions}
              empty={loading ? 'Loading…' : 'No promotions sent yet.'}
              columns={[
                { key: 'createdAt', label: 'Sent', render: (p) => <span className="small">{fmtDateTime(p.createdAt)}</span> },
                { key: 'reason', label: 'Reason', render: (p) => <span className="small">{p.reason}<br /><span className="muted">{AUDIENCE_LABEL[p.audience]} · by {p.createdBy?.name || '—'}</span></span> },
                { key: 'amount', label: 'Per user', align: 'right', render: (p) => fmt(p.amount) },
                { key: 'credited', label: 'Credited', align: 'right', render: (p) => `${fmt(p.credited)} / ${fmt(p.recipients)}` },
                { key: 'total', label: 'Total points', align: 'right', render: (p) => fmt(p.totalPoints) },
                { key: 'status', label: 'Status', render: (p) => <span className={`tag ${p.status === 'completed' ? 'good' : 'warn'}`}>{p.status}</span> },
              ]}
            />
            <div style={{ padding: '0 16px' }}><Pagination pagination={data?.pagination} onPage={setPage} /></div>
          </div>
        </Panel>
      </div>
    </AdminPage>
  );
}
