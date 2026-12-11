import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../api';
import { useAction, useApi } from '../../hooks';
import {
  Alert, ConfirmButton, DataTable, Pagination, Points,
} from '../../components/ui';
import Icon from '../../components/icons';
import {
  BET_TYPE_LABELS, TX_LABELS, fmt, fmtAgo, fmtDate, fmtDateTime, fmtPercent,
} from '../../format';
import { useAdmin } from '../AdminLayout';
import {
  BET_TAG, Drawer, Field, Kpi, Loading, Panel, ROLE_TAG, Tabs, USER_STATUS, newRequestId,
} from '../ui';

function AdjustPoints({ user, onClose, onDone }) {
  const { settings } = useAdmin();
  const p = settings?.points;
  const [form, setForm] = useState({ direction: 'credit', amount: '', reason: '' });
  const [requestId] = useState(newRequestId);
  const [touched, setTouched] = useState(false);
  const action = useAction();
  const amount = Number(form.amount);
  const errors = {
    amount: !Number.isInteger(amount) || amount <= 0 ? 'Enter a whole number of points above 0.'
      : p && (amount < p.minAdjustment || amount > p.maxAdjustment) ? `Between ${fmt(p.minAdjustment)} and ${fmt(p.maxAdjustment)} points (Wallet Settings).`
        : form.direction === 'debit' && p && !p.allowDeductions ? 'Deductions are turned off in Wallet Settings.'
          : form.direction === 'debit' && amount > user.wallet.balance ? `Balance is only ${fmt(user.wallet.balance)} points.` : null,
    reason: form.reason.trim().length < 3 ? 'Give a reason (at least 3 characters). It is shown in the ledger.' : null,
  };
  const valid = !errors.amount && !errors.reason;
  const submit = () => action.run(async () => {
    const res = await api(`/admin/users/${user._id}/wallet/adjustments`, { method: 'POST', body: { direction: form.direction, amount, reason: form.reason.trim(), requestId } });
    await onDone(`${res.message} New balance: ${fmt(res.wallet.balance)} points. Transaction ${res.transaction?.transactionId || ''}`);
  });
  return (
    <Drawer
      title={`Adjust points · ${user.name}`}
      onClose={onClose}
      footer={(
        <>
          <button type="button" onClick={onClose}>Cancel</button>
          <ConfirmButton className="primary" disabled={action.busy || !valid} onConfirm={submit} confirmLabel={`Confirm: ${form.direction === 'credit' ? 'add' : 'remove'} ${fmt(amount)} points`}>
            {form.direction === 'credit' ? 'Add points' : 'Remove points'}
          </ConfirmButton>
        </>
      )}
    >
      <div className="stack">
        <p className="muted small">Current balance: <strong>{fmt(user.wallet.balance)}</strong> points. Points are virtual, cannot be transferred and have no cash value. Every adjustment is recorded in the ledger and the audit log.</p>
        <div className="segmented" role="group" aria-label="Direction">
          {[['credit', 'Credit (add)'], ['debit', 'Debit (remove)']].map(([v, l]) => (
            <button key={v} type="button" className={form.direction === v ? 'selected' : ''} aria-pressed={form.direction === v} onClick={() => setForm({ ...form, direction: v })}>{l}</button>
          ))}
        </div>
        <Field label="Points" error={touched && errors.amount}>
          <input type="number" min="1" step="1" inputMode="numeric" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} onBlur={() => setTouched(true)} autoFocus />
        </Field>
        <Field label="Reason" hint="Visible to the user in their points history." error={touched && errors.reason}>
          <input maxLength={200} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} onBlur={() => setTouched(true)} placeholder="e.g. Quiz contest prize" />
        </Field>
        {!errors.amount && (
          <div className="balance-preview">
            <div><div className="lbl">Current</div><div className="num">{fmt(user.wallet.balance)}</div></div>
            <Icon name="arrowRight" size={20} />
            <div><div className="lbl">After</div><div className={`num ${form.direction === 'debit' ? 'bad' : 'good'}`}>{fmt(user.wallet.balance + (form.direction === 'debit' ? -amount : amount))}</div></div>
          </div>
        )}
        <Alert error={action.error && { message: action.error }} />
      </div>
    </Drawer>
  );
}

function BetsTab({ userId }) {
  const [page, setPage] = useState(1);
  const { data, error, loading } = useApi(() => api('/admin/bets', { query: { userId, page, limit: 20 } }), [userId, page]);
  return (
    <>
      <Alert error={error} />
      <div className={loading ? 'loading-fade' : ''}>
        <DataTable
          rows={data?.bets}
          empty={loading ? 'Loading…' : 'No predictions yet.'}
          columns={[
            { key: 'createdAt', label: 'When', render: (b) => <span className="small">{fmtDateTime(b.createdAt)}</span> },
            { key: 'betId', label: 'Bet ID', render: (b) => <span className="mono small">{b.betId}</span> },
            { key: 'game', label: 'Game', render: (b) => (b.gameId ? <Link to={`/admin/games/${b.gameId._id}`}>{b.gameId.gameName}</Link> : '—') },
            { key: 'type', label: 'Type', render: (b) => BET_TYPE_LABELS[b.betType] },
            { key: 'number', label: 'Number', render: (b) => <strong>{b.number}</strong> },
            { key: 'amount', label: 'Stake', align: 'right', render: (b) => fmt(b.amount) },
            { key: 'status', label: 'Status', render: (b) => BET_TAG[b.status] },
            { key: 'winnings', label: 'Won', align: 'right', render: (b) => (b.status === 'won' ? fmt(b.winnings) : '—') },
          ]}
        />
        <div style={{ padding: '0 16px' }}><Pagination pagination={data?.pagination} onPage={setPage} /></div>
      </div>
    </>
  );
}

function PointsTab({ userId }) {
  const [page, setPage] = useState(1);
  const [direction, setDirection] = useState('');
  const { data, error, loading } = useApi(() => api('/admin/transactions', { query: { userId, page, direction, limit: 20 } }), [userId, page, direction]);
  return (
    <>
      <div className="toolbar" style={{ padding: '12px 16px' }}>
        <select aria-label="Direction" value={direction} onChange={(e) => { setDirection(e.target.value); setPage(1); }}>
          <option value="">In and out</option><option value="credit">Points in</option><option value="debit">Points out</option>
        </select>
        {data && <span className="small muted">In: <strong>{fmt(data.totals.credit?.amount || 0)}</strong> · Out: <strong>{fmt(data.totals.debit?.amount || 0)}</strong></span>}
      </div>
      <Alert error={error} />
      <div className={loading ? 'loading-fade' : ''}>
        <DataTable
          rows={data?.transactions}
          empty={loading ? 'Loading…' : 'No points activity yet.'}
          columns={[
            { key: 'createdAt', label: 'When', render: (t) => <span className="small">{fmtDateTime(t.createdAt)}<br /><span className="mono muted">{t.transactionId || ''}</span></span> },
            { key: 'type', label: 'Type', render: (t) => TX_LABELS[t.type] || t.type },
            { key: 'details', label: 'Details', render: (t) => <span className="small">{t.reason || t.gameId?.gameName || '—'}</span> },
            { key: 'actor', label: 'By', render: (t) => <span className="small">{t.actorId ? `${t.actorId.name}${t.actorId.role === 'admin' ? ' (admin)' : ''}` : 'System'}</span> },
            { key: 'amount', label: 'Points', align: 'right', render: (t) => <Points value={t.amount} direction={t.direction} /> },
            { key: 'balanceAfter', label: 'Balance', align: 'right', render: (t) => fmt(t.balanceAfter) },
          ]}
        />
        <div style={{ padding: '0 16px' }}><Pagination pagination={data?.pagination} onPage={setPage} /></div>
      </div>
    </>
  );
}

function AuditTab({ userId }) {
  const { data, error, loading } = useApi(() => api('/admin/audit-logs', { query: { targetId: userId, limit: 30 } }), [userId]);
  return (
    <>
      <Alert error={error} />
      <DataTable
        rows={data?.logs}
        empty={loading ? 'Loading…' : 'No admin actions on this account.'}
        columns={[
          { key: 'createdAt', label: 'When', render: (l) => <span className="small">{fmtDateTime(l.createdAt)}</span> },
          { key: 'actor', label: 'Admin', render: (l) => l.actorId?.name || '—' },
          { key: 'action', label: 'Action', render: (l) => <span className="mono small">{l.action}</span> },
          { key: 'details', label: 'Details', render: (l) => <span className="small">{l.details?.reason || (l.details?.amount ? `${fmt(l.details.amount)} points` : '') || (l.details?.to ? `→ ${l.details.to}` : '—')}</span> },
        ]}
      />
    </>
  );
}

export default function AdminUserDetail() {
  const { userId } = useParams();
  const { data, error, reload } = useApi(() => api(`/admin/users/${userId}`), [userId]);
  const action = useAction();
  const [tab, setTab] = useState('bets');
  const [adjusting, setAdjusting] = useState(false);

  if (error && !data) return <Alert error={error} />;
  if (!data) return <Loading label="Loading user…" />;
  const { user, betStats } = data;
  const settled = betStats.won + betStats.lost;
  const isAdmin = user.role === 'admin';

  const toggleBlock = () => action.run(async () => {
    await api(`/admin/users/${user._id}/${user.isBlocked ? 'unblock' : 'block'}`, { method: 'PUT' });
    await reload();
  }, user.isBlocked ? 'User unblocked.' : 'User blocked. Their signed-in sessions stop working immediately.');
  const changeRole = (role) => action.run(async () => {
    const res = await api(`/admin/users/${user._id}/role`, { method: 'PUT', body: { role } });
    await reload();
    return res;
  }, (res) => res.message);

  return (
    <>
      <div className="apage-head">
        <div className="row" style={{ gap: 14 }}>
          <Link to="/admin/users" className="icon-btn" aria-label="Back to users"><Icon name="arrowLeft" size={20} /></Link>
          <span className="avatar lg" style={{ width: 56, height: 56, fontSize: 20 }} aria-hidden="true">{user.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
          <div>
            <h1 style={{ margin: 0 }}>{user.name}</h1>
            <div className="row small muted" style={{ gap: 8, marginTop: 4 }}>
              {ROLE_TAG(user.role)} {USER_STATUS(user)}
              <span>{user.email}</span>{user.username && <span>@{user.username}</span>}
            </div>
          </div>
        </div>
        {!isAdmin && (
          <div className="toolbar">
            <button type="button" className="primary small" onClick={() => setAdjusting(true)} disabled={user.isBlocked}><Icon name="coins" size={15} />Adjust points</button>
            {user.role === 'player'
              ? <ConfirmButton disabled={action.busy} onConfirm={() => changeRole('agent')} confirmLabel="Make agent?">Make agent</ConfirmButton>
              : <ConfirmButton disabled={action.busy || data.playerCount > 0} onConfirm={() => changeRole('player')} confirmLabel="Make player?">{data.playerCount > 0 ? `Agent of ${data.playerCount} player(s)` : 'Make player'}</ConfirmButton>}
            <ConfirmButton className={user.isBlocked ? '' : 'danger'} disabled={action.busy} onConfirm={toggleBlock} confirmLabel={user.isBlocked ? 'Confirm unblock' : 'Confirm block'}>
              {user.isBlocked ? 'Unblock user' : 'Block user'}
            </ConfirmButton>
          </div>
        )}
      </div>
      <Alert error={action.error && { message: action.error }} message={action.message} />

      <div className="stack">
        <div className="kpis">
          <Kpi icon="wallet" tone="gold" label="Balance" value={fmt(user.wallet.balance)} note="points" />
          <Kpi icon="trophy" tone="good" label="Total won" value={fmt(user.wallet.winnings)} note="points from correct predictions" />
          <Kpi icon="ticket" label="Predictions" value={fmt(betStats.bets)} note={`${fmt(betStats.pending)} pending`} />
          <Kpi icon="target" tone="info" label="Win rate" value={settled ? fmtPercent(betStats.won / settled) : '—'} note={`${fmt(betStats.won)} won · ${fmt(betStats.lost)} lost`} />
          <Kpi icon="coins" label="Points staked" value={fmt(betStats.staked)} note={`${fmt(betStats.paidOut)} won back`} />
          {user.role === 'agent' && <Kpi icon="users" label="Players" value={fmt(data.playerCount)} note="registered with this agent" />}
        </div>

        <Panel icon="user" title="Account">
          <dl className="dl">
            <div><dt>User ID</dt><dd className="mono small">{user._id}</dd></div>
            <div><dt>Registered</dt><dd>{fmtDate(user.createdAt)}</dd></div>
            <div><dt>Last active</dt><dd title={fmtDateTime(user.lastActiveAt)}>{user.lastActiveAt ? fmtAgo(user.lastActiveAt) : 'Never'}</dd></div>
            <div><dt>Last login</dt><dd>{fmtDateTime(user.lastLoginAt)}</dd></div>
            <div><dt>Last daily bonus</dt><dd>{fmtDateTime(user.lastDailyBonusAt)}</dd></div>
            <div><dt>Agent</dt><dd>{user.agentId ? <Link to={`/admin/users/${user.agentId._id}`}>{user.agentId.name}</Link> : '—'}</dd></div>
          </dl>
        </Panel>

        <Panel flush>
          <div style={{ padding: '12px 16px 0' }}>
            <Tabs value={tab} onChange={setTab} tabs={[{ value: 'bets', label: 'Game history', count: betStats.bets }, { value: 'points', label: 'Points history' }, { value: 'audit', label: 'Admin actions' }]} />
          </div>
          {tab === 'bets' && <BetsTab userId={user._id} />}
          {tab === 'points' && <PointsTab userId={user._id} key={user.wallet.balance} />}
          {tab === 'audit' && <AuditTab userId={user._id} />}
        </Panel>
      </div>

      {adjusting && (
        <AdjustPoints
          user={user}
          onClose={() => setAdjusting(false)}
          onDone={async (msg) => { setAdjusting(false); action.setMessage(msg); await reload(); }}
        />
      )}
    </>
  );
}
