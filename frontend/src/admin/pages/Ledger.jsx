import { useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useApi } from '../../hooks';
import { Alert, DataTable, Pagination, Points } from '../../components/ui';
import { TX_LABELS, fmt, fmtDateTime } from '../../format';
import {
  ExportButton, Kpi, Panel, UserCell, downloadCsv,
} from '../ui';

const KEYS = ['userId', 'type', 'direction', 'from', 'to', 'page'];

// The append-only points ledger with filters kept in the URL.
export default function LedgerView() {
  const [params, setParams] = useSearchParams();
  const f = Object.fromEntries(KEYS.map((k) => [k, params.get(k) || '']));
  const query = {
    ...f,
    from: f.from ? new Date(`${f.from}T00:00:00`).toISOString() : undefined,
    to: f.to ? new Date(new Date(`${f.to}T00:00:00`).getTime() + 86400000).toISOString() : undefined,
    limit: 25,
  };
  const keyStr = KEYS.map((k) => f[k]).join('|');
  const { data, error, loading } = useApi(() => api('/admin/transactions', { query }), [keyStr]);
  const setFilter = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next);
  };
  const credit = data?.totals?.credit || { amount: 0, count: 0 };
  const debit = data?.totals?.debit || { amount: 0, count: 0 };

  return (
    <div className="stack">
      <div className="kpis">
        <Kpi icon="trendUp" tone="good" label="Points in" value={fmt(credit.amount)} note={`${fmt(credit.count)} credits`} />
        <Kpi icon="trendDown" tone="bad" label="Points out" value={fmt(debit.amount)} note={`${fmt(debit.count)} debits`} />
        <Kpi icon="coins" tone="gold" label="Net" value={fmt(credit.amount - debit.amount)} note="for these filters" />
      </div>
      <Panel
        flush
        icon="list"
        title="Points ledger"
        subtitle="Every change to every balance. Entries are never edited or deleted."
        actions={(
          <>
            <select value={f.type} onChange={(e) => setFilter('type', e.target.value)} aria-label="Type">
              <option value="">All types</option>
              {Object.entries(TX_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <select value={f.direction} onChange={(e) => setFilter('direction', e.target.value)} aria-label="Direction">
              <option value="">In and out</option><option value="credit">Points in</option><option value="debit">Points out</option>
            </select>
            <input type="date" aria-label="From date" value={f.from} max={f.to || undefined} onChange={(e) => setFilter('from', e.target.value)} />
            <input type="date" aria-label="To date" value={f.to} min={f.from || undefined} onChange={(e) => setFilter('to', e.target.value)} />
            {f.userId && <button type="button" className="small" onClick={() => setFilter('userId', '')}>Clear user filter</button>}
            <ExportButton
              label="Export page"
              disabled={!data?.transactions?.length}
              onClick={() => downloadCsv('points-ledger.csv', [
                { label: 'When', key: 'createdAt' }, { label: 'User', value: (t) => t.userId?.name }, { label: 'Type', value: (t) => TX_LABELS[t.type] || t.type },
                { label: 'Direction', key: 'direction' }, { label: 'Points', key: 'amount' }, { label: 'Balance after', key: 'balanceAfter' },
                { label: 'Details', value: (t) => t.reason || t.gameId?.gameName || '' }, { label: 'By', value: (t) => t.actorId?.name || 'System' },
              ], data.transactions)}
            />
          </>
        )}
      >
        <Alert error={error} />
        <div className={loading ? 'loading-fade' : ''}>
          <DataTable
            rows={data?.transactions}
            empty={loading ? 'Loading…' : 'No ledger entries match these filters.'}
            columns={[
              { key: 'createdAt', label: 'When', render: (t) => <span className="small">{fmtDateTime(t.createdAt)}</span> },
              { key: 'user', label: 'User', render: (t) => <UserCell user={t.userId} /> },
              { key: 'type', label: 'Type', render: (t) => TX_LABELS[t.type] || t.type },
              { key: 'details', label: 'Details', render: (t) => <span className="small">{t.reason || t.gameId?.gameName || '—'}</span> },
              { key: 'actor', label: 'By', render: (t) => <span className="small">{t.actorId ? `${t.actorId.name}${t.actorId.role === 'admin' ? ' (admin)' : ''}` : 'System'}</span> },
              { key: 'amount', label: 'Points', align: 'right', render: (t) => <Points value={t.amount} direction={t.direction} /> },
              { key: 'balanceAfter', label: 'Balance after', align: 'right', render: (t) => fmt(t.balanceAfter) },
            ]}
          />
          <div style={{ padding: '0 16px' }}><Pagination pagination={data?.pagination} onPage={(p) => setFilter('page', String(p))} /></div>
        </div>
      </Panel>
    </div>
  );
}
