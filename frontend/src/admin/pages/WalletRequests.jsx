import { useState } from 'react';
import { api } from '../../api';
import { useAction, useApi } from '../../hooks';
import { Alert, ConfirmButton, DataTable, Pagination } from '../../components/ui';
import { fmt, fmtDateTime } from '../../format';
import { AdminPage, Panel, UserCell } from '../ui';

const STATUS = {
  processing: ['Processing', 'warn'],
  pending: ['Pending', 'warn'],
  approved: ['Approved', 'good'],
  rejected: ['Rejected', 'bad'],
};

function RequestActions({ request, onResolved }) {
  const action = useAction();
  const [adminMessage, setAdminMessage] = useState(request.adminMessage || '');
  const canResolve = request.status === 'pending' || request.status === 'processing';
  const submit = (decision) => action.run(async () => {
    const result = await api(`/admin/wallet-requests/${request._id}/${decision}`, {
      method: 'POST',
      body: { adminMessage: adminMessage.trim() },
    });
    await onResolved();
    return result;
  }, (result) => result.message);

  if (!canResolve) return <span className="small muted">Resolved by {request.adminId?.name || 'admin'}</span>;
  const resume = request.status === 'processing';
  return (
    <div className="stack-sm" style={{ minWidth: 240 }}>
      <textarea maxLength="500" rows="2" aria-label="Message to player" placeholder="Optional message to player" value={adminMessage} onChange={(event) => setAdminMessage(event.target.value)} />
      <div className="row">
        <ConfirmButton className="primary small" disabled={action.busy || (resume && request.resolution && request.resolution !== 'approve')} onConfirm={() => submit('approve')} confirmLabel="Confirm approval">
          {resume && request.resolution === 'approve' ? 'Resume approval' : request.type === 'add_points' ? 'Approve points' : 'Approve withdrawal'}
        </ConfirmButton>
        <ConfirmButton className="danger small" disabled={action.busy || (resume && request.resolution && request.resolution !== 'reject')} onConfirm={() => submit('reject')} confirmLabel="Confirm rejection">
          {resume && request.resolution === 'reject' ? 'Resume rejection' : 'Reject'}
        </ConfirmButton>
      </div>
      <Alert error={action.error && { message: action.error }} message={action.message} />
    </div>
  );
}

export default function WalletRequests() {
  const [status, setStatus] = useState('pending');
  const [type, setType] = useState('all');
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const { data, error, loading, reload } = useApi(
    () => api('/admin/wallet-requests', { query: { status, type, page, limit: 20 } }),
    [status, type, page, version],
  );
  const refresh = async () => { await reload(); setVersion((value) => value + 1); };
  const changeFilter = (setter, value) => { setter(value); setPage(1); };

  return (
    <AdminPage
      icon="wallet"
      title="Wallet Requests"
      subtitle="Review player requests to add or withdraw virtual points. Approvals and rejections are recorded in the audit log."
    >
      <Panel
        flush
        title={data ? `${fmt(data.pendingCount)} awaiting review` : 'Requests'}
        actions={(
          <>
            <select aria-label="Request status" value={status} onChange={(event) => changeFilter(setStatus, event.target.value)}>
              <option value="pending">Pending</option><option value="processing">Processing</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="all">All requests</option>
            </select>
            <select aria-label="Request type" value={type} onChange={(event) => changeFilter(setType, event.target.value)}>
              <option value="all">All types</option><option value="add_points">Add points</option><option value="withdrawal">Withdrawals</option>
            </select>
            <button type="button" className="small" onClick={refresh} disabled={loading}>Refresh</button>
          </>
        )}
      >
        <Alert error={error} />
        <div className={loading ? 'loading-fade' : ''}>
          <DataTable
            rows={data?.requests}
            empty={loading ? 'Loading requests…' : 'No requests match these filters.'}
            columns={[
              { key: 'createdAt', label: 'Requested', render: (request) => <span className="small">{fmtDateTime(request.createdAt)}</span> },
              { key: 'user', label: 'Player', render: (request) => request.userId ? <UserCell user={request.userId} sub={`${request.userId.email} · ${fmt(request.userId.wallet?.balance || 0)} pts balance`} /> : 'Deleted user' },
              { key: 'type', label: 'Type', render: (request) => request.type === 'add_points' ? 'Add points' : 'Withdrawal' },
              { key: 'amount', label: 'Points', align: 'right', render: (request) => fmt(request.amount) },
              { key: 'message', label: 'Player message', render: (request) => <span className="small">{request.message || '—'}</span> },
              { key: 'status', label: 'Status', render: (request) => <span className={`tag ${STATUS[request.status]?.[1] || ''}`}>{STATUS[request.status]?.[0] || request.status}</span> },
              { key: 'adminMessage', label: 'Admin response', render: (request) => <span className="small">{request.adminMessage || '—'}</span> },
              { key: 'actions', label: 'Review', render: (request) => <RequestActions request={request} onResolved={refresh} /> },
            ]}
          />
          <div style={{ padding: '0 16px' }}><Pagination pagination={data?.pagination} onPage={setPage} /></div>
        </div>
      </Panel>
      <p className="muted small">Withdrawal requests hold the requested virtual points until review. Approving permanently removes them; rejecting returns the points. No money is paid out.</p>
    </AdminPage>
  );
}
