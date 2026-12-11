import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useApi } from '../../hooks';
import Icon from '../../components/icons';
import { Alert, Pagination } from '../../components/ui';
import { BET_TYPE_LABELS, fmt, fmtPercent, fmtShortDateTime } from '../../format';
import { BetPill, EmptyState, PlayerPageHeader } from '../shared';

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'pending', label: 'Pending' },
  { value: 'won', label: 'Won' },
  { value: 'lost', label: 'Lost' },
  { value: 'cancelled', label: 'Refunded' },
];

export function BetStatsTiles({ stats }) {
  const net = stats ? stats.winnings - stats.staked : null;
  return (
    <div className="tiles">
      <div className="tile"><span className="tile-label"><Icon name="ticket" size={18} />Total bets</span><span className="tile-value">{stats ? fmt(stats.total) : '—'}</span><span className="tile-note">{stats ? `${fmt(stats.pending)} pending` : ''}</span></div>
      <div className="tile"><span className="tile-label"><Icon name="trophy" size={18} />Wins</span><span className="tile-value">{stats ? fmt(stats.won) : '—'}</span><span className="tile-note">{stats ? `${fmtPercent(stats.winRate)} win rate` : ''}</span></div>
      <div className="tile"><span className="tile-label"><Icon name="coins" size={18} />Points played</span><span className="tile-value">{stats ? fmt(stats.staked) : '—'}</span><span className="tile-note">refunds excluded</span></div>
      <div className="tile"><span className="tile-label"><Icon name={net >= 0 ? 'trendUp' : 'trendDown'} size={18} />Points won</span><span className="tile-value gold">{stats ? fmt(stats.winnings) : '—'}</span><span className={`tile-note ${net > 0 ? 'good' : net < 0 ? 'bad' : ''}`}>{stats ? `${net >= 0 ? '+' : '−'}${fmt(Math.abs(net))} net` : ''}</span></div>
    </div>
  );
}

export default function MyBets() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || '';
  const page = Number(params.get('page')) || 1;
  const stats = useApi(() => api('/bets/me/stats'), []);
  const { data, error, loading } = useApi(() => api('/bets/me', { query: { status, page, limit: 15 } }), [status, page]);
  const set = (next) => setParams(Object.fromEntries(Object.entries({ status, page, ...next }).filter(([k, v]) => v && !(k === 'page' && v === 1))), { replace: true });
  const bets = data?.bets || [];

  return (
    <div className="stack">
      <PlayerPageHeader icon="ticket" title="My Bets" subtitle="Every prediction you've made and how it turned out.">
        <Link to="/play/games" className="btn primary"><Icon name="dice" size={18} />Play a game</Link>
      </PlayerPageHeader>
      <BetStatsTiles stats={stats.data?.stats} />

      <section className="card flush">
        <div className="card-header">
          <h2><Icon name="history" size={22} />Prediction history</h2>
          <div className="segmented" role="group" aria-label="Filter by status">
            {FILTERS.map((f) => (
              <button key={f.label} type="button" aria-pressed={status === f.value} className={status === f.value ? 'selected' : ''} onClick={() => set({ status: f.value, page: 1 })}>{f.label}</button>
            ))}
          </div>
        </div>
        <Alert error={error} />
        <div className={loading ? 'loading-fade' : ''}>
          {!loading && bets.length === 0 ? (
            <EmptyState icon="ticket" title={status ? 'No bets with this status' : 'No bets yet'} action={<Link to="/play/games" className="btn primary">Find a game</Link>}>
              Your predictions will be listed here.
            </EmptyState>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Game</th><th className="hide-sm">Placed</th><th>Bet</th><th className="num">Stake</th><th className="hide-sm">Result</th><th>Status</th><th className="num">Won</th></tr>
                </thead>
                <tbody>
                  {bets.map((b) => {
                    const r = b.gameId?.result;
                    return (
                      <tr key={b._id}>
                        <td>{b.gameId ? <Link to={`/play/games/${b.gameId._id}`} className="strong" style={{ color: 'var(--text-primary)' }}>{b.gameId.gameName}</Link> : '—'}</td>
                        <td className="muted hide-sm">{fmtShortDateTime(b.createdAt)}</td>
                        <td><span className="muted">{BET_TYPE_LABELS[b.betType]}</span> <strong className="tabular">{b.number}</strong></td>
                        <td className="num">{fmt(b.amount)}</td>
                        <td className="hide-sm">{r?.openNumber ? <span className="tabular">{r.openNumber}-{r.closeNumber} <span className="gold">({r.jodi || `${r.openNumber}${r.closeNumber}`})</span></span> : <span className="faint">—</span>}</td>
                        <td><BetPill status={b.status} /></td>
                        <td className="num">{b.status === 'won' ? <span className="good strong">+{fmt(b.winnings)}</span> : b.status === 'cancelled' ? <span className="muted">refunded</span> : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <Pagination pagination={data?.pagination} onPage={(p) => set({ page: p })} />
        </div>
      </section>
    </div>
  );
}
