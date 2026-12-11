import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useAction, useApi } from '../../hooks';
import { Alert, DataTable, Pagination, Points } from '../../components/ui';
import Icon from '../../components/icons';
import { fmt, fmtDateTime } from '../../format';
import { useAdmin } from '../AdminLayout';
import {
  AdminPage, ExportButton, Field, Kpi, Modal, Panel, ROLE_TAG, USER_STATUS, UserCell, downloadCsv, newRequestId,
} from '../ui';

function UserPicker({ onPick }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setResults(null); return undefined; }
    const t = setTimeout(() => {
      api('/admin/users', { query: { search: term, limit: 8 } }).then((r) => setResults(r.users)).catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <Field label="Find a user" hint="Search by name, username, email or phone. Phone numbers are never displayed.">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Rohit or rohit@…" autoFocus />
      </Field>
      {results && (
        <div className="picker-results" role="listbox" aria-label="Matching users">
          {results.length === 0 && <div className="empty small">No users match “{q.trim()}”.</div>}
          {results.map((u) => (
            <button key={u._id} type="button" role="option" aria-selected="false" onClick={() => { onPick(u._id); setQ(''); }}>
              <UserCell user={u} sub={`${u.email} · ${u.role}`} />
              <span className="spacer" />
              <span className="small muted tabular">{fmt(u.wallet?.balance ?? 0)} pts</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function AdjustForm({ onApplied }) {
  const { settings } = useAdmin();
  const p = settings?.points;
  const [params, setParams] = useSearchParams();
  const userId = params.get('userId') || '';
  const user = useApi(() => (userId ? api(`/admin/users/${userId}`) : Promise.resolve(null)), [userId]);
  const [form, setForm] = useState({ direction: 'credit', amount: '', reason: '' });
  const [touched, setTouched] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [requestId, setRequestId] = useState(newRequestId);
  const [result, setResult] = useState(null);
  const action = useAction();

  const pick = (id) => { const n = new URLSearchParams(params); n.set('userId', id); setParams(n); setResult(null); };
  const clear = () => { const n = new URLSearchParams(params); n.delete('userId'); setParams(n); setResult(null); };

  const u = user.data?.user;
  const balance = u?.wallet.balance ?? 0;
  const amount = Number(form.amount);
  const deductionsOff = p && !p.allowDeductions;
  const isDebit = form.direction === 'debit';
  const after = isDebit ? balance - amount : balance + amount;
  const errors = {
    user: !u ? 'Choose a user first.' : u.role === 'admin' ? 'Admin accounts have no wallet.' : null,
    amount: !Number.isInteger(amount) || amount < 1 ? 'Enter a whole number of points.'
      : p && amount < p.minAdjustment ? `At least ${fmt(p.minAdjustment)} points.`
        : p && amount > p.maxAdjustment ? `At most ${fmt(p.maxAdjustment)} points (Wallet Settings).`
          : isDebit && amount > balance ? `Balance is only ${fmt(balance)} points.` : null,
    reason: form.reason.trim().length < 3 ? 'A reason of at least 3 characters is required.' : null,
    direction: isDebit && deductionsOff ? 'Deductions are turned off in Wallet Settings.' : null,
  };
  const valid = !Object.values(errors).some(Boolean);

  const apply = () => action.run(async () => {
    const res = await api(`/admin/users/${u._id}/wallet/adjustments`, {
      method: 'POST', body: { direction: form.direction, amount, reason: form.reason.trim(), requestId },
    });
    setConfirming(false);
    setResult({ ...res.transaction, userName: u.name });
    setForm({ direction: form.direction, amount: '', reason: '' });
    setTouched(false);
    setRequestId(newRequestId());
    await Promise.all([user.reload(), onApplied()]);
  });

  return (
    <Panel icon="coins" title="New adjustment" subtitle="Add or deduct virtual points for one user. Points have no cash value and cannot be transferred.">
      <div className="stack">
        {result && (
          <div className="alert success" role="status">
            Applied {result.direction === 'credit' ? '+' : '−'}{fmt(result.amount)} points for {result.userName}. New balance {fmt(result.balanceAfter)}.
            <br /><span className="small">Transaction ID <span className="mono">{result.transactionId}</span></span>
          </div>
        )}
        {!userId ? <UserPicker onPick={pick} /> : user.loading && !u ? <div className="empty small">Loading user…</div> : user.error ? <Alert error={user.error} /> : u && (
          <div className="picked-user">
            <UserCell user={u} sub={u.email} />
            {ROLE_TAG(u.role)} {USER_STATUS(u)}
            <span className="spacer" />
            <span className="small muted">Balance <strong className="tabular" style={{ color: 'var(--text-primary)' }}>{fmt(balance)}</strong></span>
            <button type="button" className="small ghost" onClick={clear}>Change</button>
          </div>
        )}
        {u?.isBlocked && <div className="alert error">This account is blocked. You can still correct its balance.</div>}

        <div className="segmented" role="group" aria-label="Adjustment type">
          <button type="button" className={!isDebit ? 'selected' : ''} aria-pressed={!isDebit} onClick={() => setForm({ ...form, direction: 'credit' })}>Credit (add)</button>
          <button type="button" className={isDebit ? 'selected' : ''} aria-pressed={isDebit} disabled={deductionsOff} title={deductionsOff ? 'Turned off in Wallet Settings' : undefined} onClick={() => setForm({ ...form, direction: 'debit' })}>Debit (deduct)</button>
        </div>
        {deductionsOff && <span className="field-hint">Deductions are turned off. <Link to="/admin/wallet-settings#adjustments">Change in Wallet Settings</Link></span>}
        <div className="fgrid">
          <Field label="Points" error={touched && errors.amount} hint={p ? `${fmt(p.minAdjustment)}–${fmt(p.maxAdjustment)} per adjustment` : undefined}>
            <input type="number" min={p?.minAdjustment || 1} max={p?.maxAdjustment} step="1" inputMode="numeric" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} onBlur={() => setTouched(true)} />
          </Field>
          <Field label="Reason" error={touched && errors.reason} hint="Shown in the user's points history and the audit log.">
            <input maxLength={200} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} onBlur={() => setTouched(true)} placeholder="e.g. Quiz contest prize" />
          </Field>
        </div>

        {u && (
          <div className="balance-preview" aria-live="polite">
            <div><div className="lbl">Current balance</div><div className="num">{fmt(balance)}</div></div>
            <Icon name="arrowRight" size={20} />
            <div><div className="lbl">Balance after</div><div className={`num ${!errors.amount && amount ? (isDebit ? 'bad' : 'good') : ''}`}>{!errors.amount && amount ? fmt(after) : '—'}</div></div>
          </div>
        )}
        <Alert error={action.error && !confirming && { message: action.error }} />
        <div className="toolbar">
          <button type="button" className="primary" onClick={() => { setTouched(true); if (valid) setConfirming(true); }} disabled={!u}>Review adjustment</button>
          {touched && !valid && <span className="field-error">{errors.user || errors.direction || errors.amount || errors.reason}</span>}
        </div>
      </div>

      {confirming && u && (
        <Modal
          title="Confirm adjustment"
          onClose={() => !action.busy && setConfirming(false)}
          footer={(
            <>
              <button type="button" onClick={() => setConfirming(false)} disabled={action.busy}>Cancel</button>
              <button type="button" className={isDebit ? 'danger' : 'primary'} onClick={apply} disabled={action.busy}>{action.busy ? 'Applying…' : `${isDebit ? 'Deduct' : 'Add'} ${fmt(amount)} points`}</button>
            </>
          )}
        >
          <div className="stack">
            <dl className="dl">
              <div><dt>User</dt><dd>{u.name}</dd></div>
              <div><dt>Type</dt><dd>{isDebit ? 'Debit (deduct)' : 'Credit (add)'}</dd></div>
              <div><dt>Points</dt><dd>{fmt(amount)}</dd></div>
              <div><dt>Reason</dt><dd>{form.reason.trim()}</dd></div>
            </dl>
            <div className="balance-preview">
              <div><div className="lbl">Now</div><div className="num">{fmt(balance)}</div></div>
              <Icon name="arrowRight" size={20} />
              <div><div className="lbl">After</div><div className={`num ${isDebit ? 'bad' : 'good'}`}>{fmt(after)}</div></div>
            </div>
            <p className="small muted">This is recorded permanently in the ledger and the audit log under your name. To undo it, make an opposite adjustment.</p>
            <Alert error={action.error && { message: action.error }} />
          </div>
        </Modal>
      )}
    </Panel>
  );
}

const KEYS = ['q', 'direction', 'actorId', 'from', 'to', 'hpage'];

function History({ version }) {
  const [params, setParams] = useSearchParams();
  const f = Object.fromEntries(KEYS.map((k) => [k, params.get(k) || '']));
  const userId = params.get('userId') || '';
  const [onlyUser, setOnlyUser] = useState(false);
  const [qInput, setQInput] = useState(f.q);
  const query = {
    q: f.q, direction: f.direction, actorId: f.actorId, page: f.hpage || 1, limit: 20,
    userId: onlyUser ? userId : undefined,
    from: f.from ? new Date(`${f.from}T00:00:00`).toISOString() : undefined,
    to: f.to ? new Date(new Date(`${f.to}T00:00:00`).getTime() + 86400000).toISOString() : undefined,
  };
  const { data, error, loading } = useApi(() => api('/admin/adjustments', { query }), [JSON.stringify(query), version]);
  const set = (k, v) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); if (k !== 'hpage') n.delete('hpage'); setParams(n); };
  const credit = data?.totals?.credit || { amount: 0, count: 0 };
  const debit = data?.totals?.debit || { amount: 0, count: 0 };

  return (
    <>
      <div className="kpis">
        <Kpi icon="trendUp" tone="good" label="Points added" value={fmt(credit.amount)} note={`${fmt(credit.count)} credits`} />
        <Kpi icon="trendDown" tone="bad" label="Points deducted" value={fmt(debit.amount)} note={`${fmt(debit.count)} debits`} />
        <Kpi icon="coins" tone="gold" label="Net" value={fmt(credit.amount - debit.amount)} note="for these filters" />
      </div>
      <Panel
        flush
        icon="history"
        title="Points adjustment history"
        subtitle="Every manual credit and debit, newest first. Entries are never edited or deleted."
        actions={(
          <>
            <form className="toolbar" onSubmit={(e) => { e.preventDefault(); set('q', qInput.trim()); }}>
              <input type="search" placeholder="Transaction ID or reason" aria-label="Search adjustments" value={qInput} onChange={(e) => setQInput(e.target.value)} />
              <button type="submit" className="small">Search</button>
            </form>
            <select aria-label="Type" value={f.direction} onChange={(e) => set('direction', e.target.value)}>
              <option value="">Credits and debits</option><option value="credit">Credits</option><option value="debit">Debits</option>
            </select>
            <select aria-label="Admin" value={f.actorId} onChange={(e) => set('actorId', e.target.value)}>
              <option value="">Any admin</option>
              {(data?.admins || []).map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
            </select>
            <input type="date" aria-label="From date" value={f.from} max={f.to || undefined} onChange={(e) => set('from', e.target.value)} />
            <input type="date" aria-label="To date" value={f.to} min={f.from || undefined} onChange={(e) => set('to', e.target.value)} />
            {userId && <label className="check-inline small"><input type="checkbox" checked={onlyUser} onChange={(e) => setOnlyUser(e.target.checked)} />Selected user only</label>}
            <ExportButton
              label="Export page"
              disabled={!data?.adjustments?.length}
              onClick={() => downloadCsv('points-adjustments.csv', [
                { label: 'Transaction ID', value: (t) => t.transactionId || t._id }, { label: 'Date and time', key: 'createdAt' },
                { label: 'User', value: (t) => t.userId?.name }, { label: 'User email', value: (t) => t.userId?.email },
                { label: 'Type', value: (t) => (t.direction === 'credit' ? 'credit' : 'debit') }, { label: 'Points', key: 'amount' },
                { label: 'Balance before', key: 'balanceBefore' }, { label: 'Balance after', key: 'balanceAfter' },
                { label: 'Reason', key: 'reason' }, { label: 'Admin', value: (t) => t.actorId?.name },
              ], data.adjustments)}
            />
          </>
        )}
      >
        <Alert error={error} />
        <div className={loading ? 'loading-fade' : ''}>
          <DataTable
            rows={data?.adjustments}
            empty={loading ? 'Loading…' : 'No adjustments match these filters.'}
            columns={[
              { key: 'txn', label: 'Transaction ID', render: (t) => <span className="mono small">{t.transactionId || <span className="muted" title={t._id}>legacy</span>}</span> },
              { key: 'createdAt', label: 'Date and time', render: (t) => <span className="small">{fmtDateTime(t.createdAt)}</span> },
              { key: 'user', label: 'User', render: (t) => <UserCell user={t.userId} /> },
              { key: 'amount', label: 'Points', align: 'right', render: (t) => <Points value={t.amount} direction={t.direction} /> },
              { key: 'bal', label: 'Balance', align: 'right', render: (t) => <span className="small tabular">{fmt(t.balanceBefore)} → <strong>{fmt(t.balanceAfter)}</strong></span> },
              { key: 'reason', label: 'Reason', render: (t) => <span className="small">{t.reason || '—'}</span> },
              { key: 'admin', label: 'Admin', render: (t) => <span className="small">{t.actorId?.name || '—'}</span> },
            ]}
          />
          <div style={{ padding: '0 16px' }}><Pagination pagination={data?.pagination} onPage={(pg) => set('hpage', String(pg))} /></div>
        </div>
      </Panel>
    </>
  );
}

export default function AdminAdjustments() {
  const [version, setVersion] = useState(0);
  return (
    <AdminPage icon="coins" title="Points Adjustments" subtitle="Manually allocate or deduct virtual points. Every adjustment gets a unique transaction ID and is recorded with the admin, time and reason.">
      <AdjustForm onApplied={async () => setVersion((v) => v + 1)} />
      <History version={version} />
    </AdminPage>
  );
}
