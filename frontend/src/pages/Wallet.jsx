import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import Banner from '../player/Banner';
import WalletRequests from '../components/WalletRequests';
import {
  Alert, Card, DataTable, PageHeader, Pagination, Points,
} from '../components/ui';
import { TX_LABELS, fmt, fmtDateTime } from '../format';

function useCountdown(target) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!target) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [target]);
  if (!target) return null;
  const ms = new Date(target).getTime() - now;
  if (ms <= 0) return null;
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${h}h ${m}m ${s}s`;
}

export default function Wallet() {
  const wallet = useApi(() => api('/wallet'), []);
  const [page, setPage] = useState(1);
  const [type, setType] = useState('');
  const history = useApi(() => api('/wallet/transactions', { query: { page, type, limit: 15 } }), [page, type]);
  const bonus = useAction();
  const countdown = useCountdown(wallet.data?.dailyBonus?.nextAvailableAt);

  const refresh = async () => { await Promise.all([wallet.reload(), history.reload()]); };
  const claim = () => bonus.run(async () => { const r = await api('/wallet/daily-bonus', { method: 'POST' }); await refresh(); return r; }, (r) => r.message);
  const w = wallet.data;
  return (
    <div className="stack">
      <PageHeader title="Wallet" subtitle="Play-money points. They can't be bought, sold or exchanged for cash." />
      <Banner placement="wallet" />
      <Alert error={wallet.error} />
      {w && (
        <div className="grid-2">
          <Card title="Balance">
            <div className="hero">{fmt(w.wallet.balance)}</div>
            <p className="muted" style={{ marginTop: 6 }}>points · {fmt(w.wallet.winnings)} won from bets so far</p>
          </Card>
          <Card title="Daily bonus" subtitle={w.dailyBonus.enabled === false ? 'Turned off right now' : `${fmt(w.dailyBonus.amount)} free points once a day`}>
            <div className="stack">
              {w.dailyBonus.enabled === false ? <p className="muted">The daily bonus is not available at the moment.</p> : w.dailyBonus.available || !countdown
                ? <button className="primary" type="button" disabled={bonus.busy} onClick={claim}>Claim {fmt(w.dailyBonus.amount)} points</button>
                : <p className="muted">Next bonus in <strong>{countdown}</strong></p>}
              <Alert error={bonus.error && { message: bonus.error }} message={bonus.message} />
            </div>
          </Card>
        </div>
      )}

      <WalletRequests balance={w?.wallet.balance || 0} onSubmitted={refresh} />

      <Card
        title="History"
        actions={(
          <select value={type} onChange={(e) => { setType(e.target.value); setPage(1); }} aria-label="Type">
            <option value="">All activity</option>
            {Object.entries(TX_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        )}
      >
        <Alert error={history.error} />
        <div className={history.loading ? 'loading-fade' : ''}>
          <DataTable
            rows={history.data?.transactions}
            empty={history.loading ? 'Loading…' : 'No activity yet.'}
            columns={[
              { key: 'createdAt', label: 'When', render: (t) => fmtDateTime(t.createdAt) },
              { key: 'type', label: 'Activity', render: (t) => TX_LABELS[t.type] || t.type },
              { key: 'reason', label: 'Details', render: (t) => t.reason || '—' },
              { key: 'amount', label: 'Points', align: 'right', render: (t) => <Points value={t.amount} direction={t.direction} /> },
              { key: 'balanceAfter', label: 'Balance', align: 'right', render: (t) => fmt(t.balanceAfter) },
            ]}
          />
          <Pagination pagination={history.data?.pagination} onPage={setPage} />
        </div>
      </Card>
    </div>
  );
}
