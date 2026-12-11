import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../../api';
import { useAction, useApi } from '../../hooks';
import { Alert, DataTable, Pagination } from '../../components/ui';
import { ColumnChart } from '../../components/charts';
import Icon from '../../components/icons';
import {
  BET_TYPE_LABELS, fmt, fmtDateTime, fmtSigned,
} from '../../format';
import { useAdmin } from '../AdminLayout';
import {
  DeclareResult, GameActions, GameFormDrawer, lifecycleCall,
} from '../gameParts';
import {
  BET_TAG, GAME_TAG, Kpi, Loading, Panel, Tabs, UserCell,
} from '../ui';

const digitCols = [
  { key: 'number', label: 'Digit', render: (r) => <strong>{r.number}</strong> },
  { key: 'bets', label: 'Predictions', align: 'right', render: (r) => fmt(r.bets) },
  { key: 'staked', label: 'Staked', align: 'right', render: (r) => fmt(r.staked) },
  { key: 'potentialPayout', label: 'Payout if drawn', align: 'right', render: (r) => fmt(r.potentialPayout) },
];

function GameBets({ gameId, version }) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const { data, error, loading } = useApi(() => api('/admin/bets', { query: { gameId, page, status, limit: 20 } }), [gameId, page, status, version]);
  return (
    <Panel
      flush
      icon="ticket"
      title="Predictions"
      actions={(
        <select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">Any status</option><option value="pending">Pending</option><option value="won">Won</option><option value="lost">Lost</option><option value="cancelled">Refunded</option>
        </select>
      )}
    >
      <Alert error={error} />
      <div className={loading ? 'loading-fade' : ''}>
        <DataTable
          rows={data?.bets}
          empty={loading ? 'Loading…' : 'No predictions for this game yet.'}
          columns={[
            { key: 'player', label: 'Player', render: (b) => <UserCell user={b.playerId} /> },
            { key: 'betId', label: 'Bet ID', render: (b) => <span className="mono small">{b.betId}</span> },
            { key: 'type', label: 'Type', render: (b) => BET_TYPE_LABELS[b.betType] },
            { key: 'number', label: 'Number', render: (b) => <strong>{b.number}</strong> },
            { key: 'amount', label: 'Stake', align: 'right', render: (b) => fmt(b.amount) },
            { key: 'status', label: 'Status', render: (b) => BET_TAG[b.status] },
            { key: 'winnings', label: 'Won', align: 'right', render: (b) => (b.status === 'won' ? fmt(b.winnings) : '—') },
            { key: 'createdAt', label: 'Placed', render: (b) => <span className="small">{fmtDateTime(b.createdAt)}</span> },
          ]}
        />
        <div style={{ padding: '0 16px' }}><Pagination pagination={data?.pagination} onPage={setPage} /></div>
      </div>
    </Panel>
  );
}

export default function AdminGameDetail() {
  const { gameId } = useParams();
  const location = useLocation();
  const { reloadSystem } = useAdmin();
  const { data, error, loading, reload } = useApi(() => api(`/admin/games/${gameId}/stats`), [gameId]);
  const action = useAction();
  const [editing, setEditing] = useState(false);
  const [dist, setDist] = useState('open');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (location.hash === '#declare' && data) document.getElementById('declare')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [location.hash, data]);

  if (error && !data) return <Alert error={error} />;
  if (!data) return <Loading label="Loading game…" />;
  const {
    game, participation: p, byType, distribution, settlement,
  } = data;
  const refresh = async () => { await Promise.all([reload(), reloadSystem()]); setVersion((v) => v + 1); };
  const run = (step, message) => action.run(async () => { await lifecycleCall(game._id, step); await refresh(); }, message);
  const canDeclare = ['active', 'closed'].includes(game.status);
  const declared = game.status === 'result_declared';
  const rows = dist === 'jodi' ? distribution.jodiTop : distribution[dist];

  return (
    <>
      <div className="apage-head">
        <div className="row" style={{ gap: 14 }}>
          <Link to="/admin/games" className="icon-btn" aria-label="Back to games"><Icon name="arrowLeft" size={20} /></Link>
          <div>
            <h1 style={{ margin: 0 }}>{game.gameName}</h1>
            <div className="row small muted" style={{ gap: 8, marginTop: 4 }}>
              {GAME_TAG[game.status]}
              <span>{fmtDateTime(game.startTime)} → {fmtDateTime(game.closingTime)}</span>
              <span>Stake {fmt(game.minBet)}–{fmt(game.maxBet)} · ×{game.payouts?.single ?? 9} · jodi ×{game.payouts?.jodi ?? 90}</span>
            </div>
          </div>
        </div>
        <GameActions game={game} busy={action.busy} run={run} onEdit={() => setEditing(true)} hasBets={p.bets > 0} />
      </div>
      <Alert error={(action.error && { message: action.error }) || (error && data ? error : null)} message={action.message} />

      <div className={`stack ${loading ? 'loading-fade' : ''}`}>
        <div className="kpis">
          <Kpi icon="users" label="Players" value={fmt(p.players)} />
          <Kpi icon="ticket" label="Predictions" value={fmt(p.bets)} note={`${fmt(p.pending)} pending`} />
          <Kpi icon="coins" tone="gold" label="Points staked" value={fmt(p.staked)} />
          <Kpi icon="trophy" tone="good" label="Points paid out" value={fmt(p.paidOut)} note={`${fmt(p.won)} winning predictions`} />
          <Kpi icon="refresh" tone="info" label="Refunded" value={fmt(p.refundedPoints)} note={`${fmt(p.refunded)} predictions`} />
        </div>

        <div className="agrid-21">
          <Panel
            icon="chart"
            title="Prediction distribution"
            subtitle={dist === 'jodi' ? `Top 20 of ${fmt(distribution.jodiNumbers)} jodi numbers by points staked` : `Points staked on each ${dist} digit (refunds excluded)`}
            actions={<Tabs value={dist} onChange={setDist} tabs={[{ value: 'open', label: 'Open' }, { value: 'close', label: 'Close' }, { value: 'jodi', label: 'Jodi' }]} />}
            table={{ columns: digitCols, rows }}
          >
            {rows.length === 0 || rows.every((r) => !r.staked)
              ? <div className="empty">No {dist} predictions yet.</div>
              : <ColumnChart data={rows} xKey="number" valueKey="staked" valueLabel="points staked" formatX={(n) => n} ariaLabel={`Points staked per ${dist} number`} />}
          </Panel>

          <Panel icon="target" title={declared ? 'Result' : 'Declare result'} id="declare">
            {declared ? (
              <div className="stack">
                <div className="row" style={{ gap: 10 }}>
                  <span className="digits" style={{ transform: 'scale(1.4)', transformOrigin: 'left' }}><span className="digit">{game.result.openNumber}</span><span className="digit">{game.result.closeNumber}</span></span>
                  <span className="muted small" style={{ marginLeft: 24 }}>Jodi {game.result.jodi} · declared {fmtDateTime(game.resultTime)}</span>
                </div>
                <p className="small muted">A result can only be declared once. Use “Re-check settlement” if a payout looks missing; it never pays twice.</p>
              </div>
            ) : canDeclare ? (
              <div className="stack">
                <p className="small muted">Enter the Open and Close digits. Declaring closes predictions, settles every pending prediction and credits winners. This cannot be undone.</p>
                <DeclareResult game={game} onDone={async (msg) => { action.setMessage(msg); await refresh(); }} />
              </div>
            ) : (
              <div className="empty small">{game.status === 'upcoming' ? 'Activate the game first. Results can be declared once predictions are open or closed.' : 'This game was cancelled. All pending predictions were refunded.'}</div>
            )}
          </Panel>
        </div>

        <div className="agrid-2">
          <Panel icon="list" title="By prediction type" flush>
            <DataTable
              rows={byType}
              rowKey={(r) => r.betType}
              empty="No predictions yet."
              columns={[
                { key: 'betType', label: 'Type', render: (r) => BET_TYPE_LABELS[r.betType] || r.betType },
                { key: 'players', label: 'Players', align: 'right', render: (r) => fmt(r.players) },
                { key: 'bets', label: 'Predictions', align: 'right', render: (r) => fmt(r.bets) },
                { key: 'staked', label: 'Staked', align: 'right', render: (r) => fmt(r.staked) },
              ]}
            />
          </Panel>
          <Panel icon="shield" title="Settlement summary">
            <dl className="dl">
              <div><dt>Status</dt><dd>{GAME_TAG[settlement.status]}</dd></div>
              <div><dt>Settled at</dt><dd>{fmtDateTime(settlement.settledAt)}</dd></div>
              <div><dt>Won</dt><dd>{fmt(settlement.won)}</dd></div>
              <div><dt>Lost</dt><dd>{fmt(settlement.lost)}</dd></div>
              <div><dt>Refunded</dt><dd>{fmt(settlement.refunded)}</dd></div>
              <div><dt>Still pending</dt><dd className={settlement.pending && ['result_declared', 'cancelled'].includes(settlement.status) ? 'bad' : ''}>{fmt(settlement.pending)}</dd></div>
              <div><dt>Points paid out</dt><dd>{fmt(settlement.paidOut)}</dd></div>
              <div><dt>Points refunded</dt><dd>{fmt(settlement.refundedPoints)}</dd></div>
              <div><dt>Net points (staked − refunded − paid)</dt><dd>{fmtSigned(settlement.net)}</dd></div>
            </dl>
          </Panel>
        </div>

        <GameBets gameId={game._id} version={version} />
      </div>

      {editing && (
        <GameFormDrawer editing={game} onClose={() => setEditing(false)} onSaved={async (_g, msg) => { setEditing(false); action.setMessage(msg); await refresh(); }} />
      )}
    </>
  );
}
