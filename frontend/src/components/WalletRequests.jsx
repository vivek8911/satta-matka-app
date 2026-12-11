import { useState } from 'react';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import Icon from './icons';
import { Alert } from './ui';
import { fmt, fmtDateTime } from '../format';
import Banner from '../player/Banner';

const newRequestId = () => (window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);
const STATUS = {
  processing: ['Processing', 'warning'],
  pending: ['Awaiting admin', 'warning'],
  approved: ['Approved', 'good'],
  rejected: ['Rejected', 'critical'],
};

export default function WalletRequests({ balance = 0, onSubmitted }) {
  const list = useApi(() => api('/wallet/requests'), []);
  const addAction = useAction();
  const withdrawAction = useAction();
  const [addAmount, setAddAmount] = useState('');
  const [addMessage, setAddMessage] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawMessage, setWithdrawMessage] = useState('');
  const [addRequestId, setAddRequestId] = useState(newRequestId);
  const [withdrawRequestId, setWithdrawRequestId] = useState(newRequestId);

  const addValue = Number(addAmount);
  const withdrawValue = Number(withdrawAmount);
  const addValid = Number.isSafeInteger(addValue) && addValue > 0 && addValue <= 1000000;
  const withdrawValid = Number.isSafeInteger(withdrawValue) && withdrawValue > 0 && withdrawValue <= balance
    && withdrawMessage.trim().length >= 3 && withdrawMessage.trim().length <= 500;

  const submitAdd = () => addAction.run(async () => {
    const result = await api('/wallet/requests', {
      method: 'POST',
      body: { type: 'add_points', amount: addValue, message: addMessage.trim(), requestId: addRequestId },
    });
    setAddAmount('');
    setAddMessage('');
    setAddRequestId(newRequestId());
    await Promise.all([list.reload(), onSubmitted?.()]);
    return result;
  }, (result) => result.message);

  const submitWithdrawal = () => withdrawAction.run(async () => {
    const result = await api('/wallet/requests', {
      method: 'POST',
      body: { type: 'withdrawal', amount: withdrawValue, message: withdrawMessage.trim(), requestId: withdrawRequestId },
    });
    setWithdrawAmount('');
    setWithdrawMessage('');
    setWithdrawRequestId(newRequestId());
    await Promise.all([list.reload(), onSubmitted?.()]);
    return result;
  }, (result) => result.message);

  return (
    <div className="stack wallet-requests">
      <div className="grid-dash">
        <section className="card">
          <div className="card-header"><div><h2><Icon name="plus" size={21} />Request points</h2><p className="small muted">An admin reviews your request before points are added.</p></div></div>
          <Banner placement="request_points" />
          <form className="stack-sm" onSubmit={(event) => { event.preventDefault(); submitAdd(); }}>
            <label className="field">Points to request
              <input type="number" min="1" max="1000000" step="1" inputMode="numeric" value={addAmount} onChange={(event) => setAddAmount(event.target.value)} required />
            </label>
            <label className="field">Message to admin <span className="muted small">(optional)</span>
              <textarea maxLength="500" rows="3" value={addMessage} onChange={(event) => setAddMessage(event.target.value)} placeholder="Add context for your request" />
            </label>
            <Alert error={addAction.error && { message: addAction.error }} message={addAction.message} />
            <button className="primary" type="submit" disabled={!addValid || addAction.busy}>{addAction.busy ? 'Sending…' : 'Send points request'}</button>
          </form>
        </section>

        <section className="card">
          <div className="card-header"><div><h2><Icon name="wallet" size={21} />Request withdrawal</h2><p className="small muted">Ask the admin to remove virtual points from your balance.</p></div></div>
          <form className="stack-sm" onSubmit={(event) => { event.preventDefault(); submitWithdrawal(); }}>
            <label className="field">Points to withdraw
              <input type="number" min="1" max={balance} step="1" inputMode="numeric" value={withdrawAmount} onChange={(event) => setWithdrawAmount(event.target.value)} required />
            </label>
            <label className="field">Message to admin
              <textarea maxLength="500" minLength="3" rows="3" value={withdrawMessage} onChange={(event) => setWithdrawMessage(event.target.value)} placeholder="Tell the admin about this request" required />
            </label>
            <div className="notice small">Requested points are held while the admin reviews your request. If it is rejected, the points return to your balance. No money is paid out.</div>
            <Alert error={withdrawAction.error && { message: withdrawAction.error }} message={withdrawAction.message} />
            <button className="primary" type="submit" disabled={!withdrawValid || withdrawAction.busy}>{withdrawAction.busy ? 'Sending…' : 'Send withdrawal request'}</button>
          </form>
        </section>
      </div>

      <section className="card flush">
        <div className="card-header"><div><h2><Icon name="history" size={21} />Your requests</h2><p className="small muted">Review the status and any admin response.</p></div><button type="button" className="small" onClick={list.reload} disabled={list.loading}>Refresh</button></div>
        <Alert error={list.error} />
        {list.loading && !list.data ? <div className="empty">Loading requests…</div> : !list.data?.requests?.length ? <div className="empty">You have not sent any wallet requests.</div> : (
          <div className="wallet-request-list">
            {list.data.requests.map((request) => {
              const [status, tone] = STATUS[request.status] || [request.status, 'neutral'];
              return (
                <article key={request._id} className="wallet-request-row">
                  <div className="wallet-request-summary">
                    <strong>{request.type === 'add_points' ? 'Add points' : 'Withdraw points'} · {fmt(request.amount)} pts</strong>
                    <span className={`badge ${tone}`}>{status}</span>
                    <span className="spacer" />
                    <time className="small muted">{fmtDateTime(request.createdAt)}</time>
                  </div>
                  {request.message && <p className="small">{request.message}</p>}
                  {request.adminMessage && <p className="small muted"><strong>Admin response:</strong> {request.adminMessage}</p>}
                  {request.type === 'withdrawal' && request.status === 'pending' && <p className="small faint">{fmt(request.amount)} points are held from your available balance while this is reviewed.</p>}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
