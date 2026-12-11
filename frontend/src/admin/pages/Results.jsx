import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useAction, useApi } from '../../hooks';
import { Alert, DataTable, Pagination } from '../../components/ui';
import { fmt, fmtDateTime } from '../../format';
import { useAdmin } from '../AdminLayout';
import { DeclareResult } from '../gameParts';
import {
  AdminPage, ExportButton, GAME_TAG, Panel, downloadCsv,
} from '../ui';

export default function AdminResults() {
  const { reloadSystem } = useAdmin();
  const [page, setPage] = useState(1);
  const closed = useApi(() => api('/admin/games', { query: { status: 'closed', limit: 100 } }), []);
  const active = useApi(() => api('/admin/games', { query: { status: 'active', limit: 100 } }), []);
  const history = useApi(() => api('/admin/games', { query: { status: 'result_declared', page, limit: 15 } }), [page]);
  const action = useAction();

  const now = Date.now();
  const awaiting = [...(closed.data?.games || []), ...(active.data?.games || [])]
    .sort((a, b) => new Date(a.closingTime) - new Date(b.closingTime));
  const loading = closed.loading || active.loading;
  const done = async (msg) => {
    action.setMessage(msg);
    await Promise.all([closed.reload(), active.reload(), history.reload(), reloadSystem()]);
  };

  return (
    <AdminPage icon="target" title="Results" subtitle="Declare results for closed games. Each game can be declared once; settlement credits winners automatically.">
      <Alert error={closed.error || active.error || history.error} message={action.message} />
      <Panel icon="clock" title="Awaiting results" subtitle="Closed games first, then games still open for predictions" flush>
        <div className={loading ? 'loading-fade' : ''}>
          <DataTable
            rows={awaiting}
            empty={loading ? 'Loading…' : 'Nothing is waiting for a result.'}
            columns={[
              { key: 'gameName', label: 'Game', render: (g) => <Link to={`/admin/games/${g._id}`} className="strong">{g.gameName}</Link> },
              { key: 'status', label: 'Status', render: (g) => (
                <span className="row" style={{ gap: 6 }}>{GAME_TAG[g.status]}{new Date(g.closingTime) < now - 3600000 && <span className="tag bad">Overdue</span>}</span>
              ) },
              { key: 'closingTime', label: 'Closed / closes', render: (g) => <span className="small">{fmtDateTime(g.closingTime)}</span> },
              { key: 'players', label: 'Players', align: 'right', render: (g) => fmt(g.stats.players) },
              { key: 'staked', label: 'Staked', align: 'right', render: (g) => fmt(g.stats.staked) },
              { key: 'declare', label: 'Declare (Open · Close)', render: (g) => <DeclareResult key={g._id} game={g} compact onDone={done} /> },
            ]}
          />
        </div>
      </Panel>

      <Panel
        icon="history"
        title="Declared results"
        flush
        actions={(
          <ExportButton
            disabled={!history.data?.games?.length}
            label="Export page"
            onClick={() => downloadCsv('results.csv', [
              { label: 'Game', key: 'gameName' }, { label: 'Open', value: (g) => g.result.openNumber }, { label: 'Close', value: (g) => g.result.closeNumber },
              { label: 'Jodi', value: (g) => g.result.jodi }, { label: 'Declared at', key: 'resultTime' }, { label: 'Predictions', value: (g) => g.stats.bets },
              { label: 'Points staked', value: (g) => g.stats.staked }, { label: 'Points paid out', key: 'totalWinnings' },
            ], history.data.games)}
          />
        )}
      >
        <div className={history.loading ? 'loading-fade' : ''}>
          <DataTable
            rows={history.data?.games}
            empty={history.loading ? 'Loading…' : 'No results declared yet.'}
            columns={[
              { key: 'gameName', label: 'Game', render: (g) => <Link to={`/admin/games/${g._id}`} className="strong">{g.gameName}</Link> },
              { key: 'result', label: 'Result', render: (g) => <span className="digits"><span className="digit">{g.result.openNumber}</span><span className="digit">{g.result.closeNumber}</span></span> },
              { key: 'resultTime', label: 'Declared', render: (g) => <span className="small">{fmtDateTime(g.resultTime)}</span> },
              { key: 'bets', label: 'Predictions', align: 'right', render: (g) => fmt(g.stats.bets) },
              { key: 'staked', label: 'Staked', align: 'right', render: (g) => fmt(g.stats.staked) },
              { key: 'paid', label: 'Paid out', align: 'right', render: (g) => fmt(g.totalWinnings) },
              { key: 'settled', label: 'Settlement', render: (g) => (g.settlement?.settledAt ? <span className="tag good">Settled</span> : <span className="tag warn">Pending</span>) },
            ]}
          />
          <div style={{ padding: '0 16px' }}><Pagination pagination={history.data?.pagination} onPage={setPage} /></div>
        </div>
      </Panel>
    </AdminPage>
  );
}
