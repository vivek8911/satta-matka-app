import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useAction, useApi } from '../../hooks';
import { Alert, DataTable, Pagination } from '../../components/ui';
import Icon from '../../components/icons';
import { fmt, fmtDateTime } from '../../format';
import { useAdmin } from '../AdminLayout';
import { GameActions, GameFormDrawer, lifecycleCall } from '../gameParts';
import {
  AdminPage, ExportButton, GAME_TAG, Panel, Tabs, downloadCsv,
} from '../ui';

const STATUSES = [
  { value: '', label: 'All' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'active', label: 'Active' },
  { value: 'closed', label: 'Closed' },
  { value: 'result_declared', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

export default function AdminGames() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { reloadSystem } = useAdmin();
  const status = params.get('status') || '';
  const search = params.get('search') || '';
  const page = Number(params.get('page')) || 1;
  const [searchInput, setSearchInput] = useState(search);
  useEffect(() => setSearchInput(search), [search]);
  const [editing, setEditing] = useState(null); // null | 'new' | game
  const { data, error, loading, reload } = useApi(() => api('/admin/games', { query: { status, search, page, limit: 20 } }), [status, search, page]);
  const action = useAction();

  useEffect(() => {
    if (params.get('new') === '1') {
      setEditing('new');
      const next = new URLSearchParams(params);
      next.delete('new');
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  const setParam = (k, v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    if (k !== 'page') next.delete('page');
    setParams(next);
  };
  const run = (game) => (step, message) => action.run(async () => {
    await lifecycleCall(game._id, step);
    await Promise.all([reload(), reloadSystem()]);
  }, message);

  const counts = data?.statusCounts || {};
  const total = Object.values(counts).reduce((s, n) => s + n, 0);

  return (
    <AdminPage
      icon="dice"
      title="Game Management"
      subtitle="Upcoming → active (predictions open) → closed → result declared. Cancelling refunds every pending prediction."
      actions={<button type="button" className="primary" onClick={() => setEditing('new')}><Icon name="plus" size={16} />Create game</button>}
    >
      <Alert error={error || (action.error && { message: action.error })} message={action.message} />
      <Panel flush>
        <div className="panel-head" style={{ borderBottom: 0 }}>
          <Tabs value={status} onChange={(v) => setParam('status', v)} tabs={STATUSES.map((s) => ({ ...s, count: s.value ? counts[s.value] || 0 : total }))} />
          <div className="toolbar">
            <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setParam('search', searchInput.trim()); }}>
              <input type="search" placeholder="Search game name" aria-label="Search games" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
              <button type="submit" className="small">Search</button>
            </form>
            <ExportButton
              disabled={!data?.games?.length}
              label="Export page"
              onClick={() => downloadCsv('games.csv', [
                { label: 'Game', key: 'gameName' }, { label: 'Status', key: 'status' }, { label: 'Opens', key: 'startTime' }, { label: 'Closes', key: 'closingTime' },
                { label: 'Predictions', value: (g) => g.stats.bets }, { label: 'Players', value: (g) => g.stats.players }, { label: 'Points staked', value: (g) => g.stats.staked },
                { label: 'Result', value: (g) => (g.result?.jodi ? `${g.result.openNumber}${g.result.closeNumber}` : '') },
              ], data.games)}
            />
          </div>
        </div>
        <div className={loading ? 'loading-fade' : ''}>
          <DataTable
            rows={data?.games}
            empty={loading ? 'Loading games…' : search ? `No games match “${search}”.` : 'No games here yet. Create one to get started.'}
            columns={[
              { key: 'gameName', label: 'Game', render: (g) => <Link to={`/admin/games/${g._id}`} className="strong">{g.gameName}</Link> },
              { key: 'status', label: 'Status', render: (g) => GAME_TAG[g.status] },
              { key: 'window', label: 'Prediction window', render: (g) => <span className="small">{fmtDateTime(g.startTime)}<br /><span className="muted">→ {fmtDateTime(g.closingTime)}</span></span> },
              { key: 'players', label: 'Players', align: 'right', render: (g) => fmt(g.stats.players) },
              { key: 'bets', label: 'Predictions', align: 'right', render: (g) => fmt(g.stats.bets) },
              { key: 'staked', label: 'Staked', align: 'right', render: (g) => fmt(g.stats.staked) },
              { key: 'result', label: 'Result', render: (g) => (g.status === 'result_declared' ? <span className="digits"><span className="digit">{g.result.openNumber}</span><span className="digit">{g.result.closeNumber}</span></span> : '—') },
              {
                key: 'actions',
                label: '',
                render: (g) => (
                  <div className="row-actions">
                    {['active', 'closed'].includes(g.status) && <button type="button" className="small primary" onClick={() => navigate(`/admin/games/${g._id}#declare`)}>Declare</button>}
                    <GameActions game={g} busy={action.busy} run={run(g)} onEdit={() => setEditing(g)} hasBets={g.stats.bets > 0} />
                  </div>
                ),
              },
            ]}
          />
          <div style={{ padding: '0 16px' }}><Pagination pagination={data?.pagination} onPage={(p) => setParam('page', String(p))} /></div>
        </div>
      </Panel>

      {editing && (
        <GameFormDrawer
          key={editing === 'new' ? 'new' : editing._id}
          editing={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async (_game, msg) => { setEditing(null); action.setMessage(msg); await reload(); }}
        />
      )}
    </AdminPage>
  );
}
