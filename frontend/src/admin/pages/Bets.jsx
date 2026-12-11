import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useApi } from '../../hooks';
import { Alert, DataTable, Pagination } from '../../components/ui';
import { BET_TYPE_LABELS, fmt, fmtDateTime } from '../../format';
import {
  AdminPage, BET_TAG, ExportButton, Panel, UserCell, downloadCsv,
} from '../ui';

const KEYS = ['gameId', 'userId', 'status', 'betType', 'from', 'to', 'page'];
const ENABLED_TYPES = ['open', 'close', 'jodi'];

export default function AdminBets() {
  const [params, setParams] = useSearchParams();
  const f = Object.fromEntries(KEYS.map((k) => [k, params.get(k) || '']));
  const games = useApi(() => api('/admin/games', { query: { limit: 100 } }), []);
  const query = {
    ...f,
    from: f.from ? new Date(`${f.from}T00:00:00`).toISOString() : undefined,
    to: f.to ? new Date(new Date(`${f.to}T00:00:00`).getTime() + 86400000).toISOString() : undefined,
    limit: 25,
  };
  const { data, error, loading } = useApi(() => api('/admin/bets', { query }), [params.toString()]);

  const setFilter = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next);
  };

  return (
    <AdminPage icon="ticket" title="Predictions" subtitle="Every prediction placed, newest first. Stakes and winnings are virtual points.">
      <Panel
        flush
        title={data ? `${fmt(data.pagination.total)} predictions` : 'Predictions'}
        actions={(
          <>
            <select value={f.gameId} onChange={(e) => setFilter('gameId', e.target.value)} aria-label="Game" style={{ maxWidth: 220 }}>
              <option value="">All games</option>
              {(games.data?.games || []).map((g) => <option key={g._id} value={g._id}>{g.gameName} · {fmtDateTime(g.startTime)}</option>)}
            </select>
            <select value={f.status} onChange={(e) => setFilter('status', e.target.value)} aria-label="Status">
              <option value="">Any status</option><option value="pending">Pending</option><option value="won">Won</option><option value="lost">Lost</option><option value="cancelled">Refunded</option>
            </select>
            <select value={f.betType} onChange={(e) => setFilter('betType', e.target.value)} aria-label="Prediction type">
              <option value="">Any type</option>
              {ENABLED_TYPES.map((v) => <option key={v} value={v}>{BET_TYPE_LABELS[v]}</option>)}
            </select>
            <input type="date" aria-label="From date" value={f.from} max={f.to || undefined} onChange={(e) => setFilter('from', e.target.value)} />
            <input type="date" aria-label="To date" value={f.to} min={f.from || undefined} onChange={(e) => setFilter('to', e.target.value)} />
            {(f.userId || f.from || f.to) && <button type="button" className="small" onClick={() => setParams(new URLSearchParams(f.gameId ? { gameId: f.gameId } : {}))}>Clear filters</button>}
            <ExportButton
              label="Export page"
              disabled={!data?.bets?.length}
              onClick={() => downloadCsv('predictions.csv', [
                { label: 'Bet ID', key: 'betId' }, { label: 'Placed', key: 'createdAt' }, { label: 'Player', value: (b) => b.playerId?.name },
                { label: 'Game', value: (b) => b.gameId?.gameName }, { label: 'Type', key: 'betType' }, { label: 'Number', key: 'number' },
                { label: 'Stake (points)', key: 'amount' }, { label: 'Status', key: 'status' }, { label: 'Won (points)', value: (b) => (b.status === 'won' ? b.winnings : 0) },
              ], data.bets)}
            />
          </>
        )}
      >
        <Alert error={error} />
        <div className={loading ? 'loading-fade' : ''}>
          <DataTable
            rows={data?.bets}
            empty={loading ? 'Loading…' : 'No predictions match these filters.'}
            columns={[
              { key: 'createdAt', label: 'Placed', render: (b) => <span className="small">{fmtDateTime(b.createdAt)}</span> },
              { key: 'player', label: 'Player', render: (b) => <UserCell user={b.playerId} /> },
              { key: 'betId', label: 'Bet ID', render: (b) => <span className="mono small">{b.betId}</span> },
              { key: 'game', label: 'Game', render: (b) => (b.gameId ? <Link to={`/admin/games/${b.gameId._id}`}>{b.gameId.gameName}</Link> : '—') },
              { key: 'agent', label: 'Agent', render: (b) => <span className="small">{b.agentId?.name || '—'}</span> },
              { key: 'betType', label: 'Type', render: (b) => BET_TYPE_LABELS[b.betType] },
              { key: 'number', label: 'Number', render: (b) => <strong>{b.number}</strong> },
              { key: 'amount', label: 'Stake', align: 'right', render: (b) => fmt(b.amount) },
              { key: 'status', label: 'Status', render: (b) => BET_TAG[b.status] },
              { key: 'winnings', label: 'Won', align: 'right', render: (b) => (b.status === 'won' ? fmt(b.winnings) : '—') },
            ]}
          />
          <div style={{ padding: '0 16px' }}><Pagination pagination={data?.pagination} onPage={(p) => setFilter('page', String(p))} /></div>
        </div>
      </Panel>
    </AdminPage>
  );
}
