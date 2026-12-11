import { useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useApi } from '../../hooks';
import Icon from '../../components/icons';
import { Alert } from '../../components/ui';
import { fmt, fmtPercent } from '../../format';
import { initials } from '../PlayerLayout';
import { EmptyState, PlayerPageHeader } from '../shared';

const PERIODS = [
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'all', label: 'All time' },
];

function Podium({ leaders }) {
  const order = [leaders[1], leaders[0], leaders[2]];
  return (
    <div className="podium">
      {order.map((p, i) => {
        if (!p) return <div key={i} />;
        const place = p.rank;
        return (
          <div key={p.rank} className={`podium-card ${place === 1 ? 'first' : ''}`}>
            <span className={`medal m${place}`}>{place}</span>
            <span className="avatar" style={place === 1 ? { width: 56, height: 56, fontSize: 18 } : undefined}>{initials(p.name)}</span>
            <strong>{p.name}{p.isYou && <span className="gold"> (you)</span>}</strong>
            <span className="gold strong tabular" style={{ fontSize: 20 }}>{fmt(p.pointsWon)}</span>
            <span className="small muted">{p.wins} win{p.wins === 1 ? '' : 's'} · {fmtPercent(p.winRate)}</span>
          </div>
        );
      })}
    </div>
  );
}

export default function Leaderboard() {
  const [params, setParams] = useSearchParams();
  const period = PERIODS.find((p) => p.value === params.get('period'))?.value || 'week';
  const { data, error, loading } = useApi(() => api('/leaderboard', { query: { period, limit: 50 } }), [period]);
  const leaders = data?.leaders || [];
  const you = data?.you;

  return (
    <div className="stack">
      <PlayerPageHeader icon="trophy" title="Leaderboard" subtitle="Top players by virtual points won on settled predictions.">
        <div className="segmented" role="group" aria-label="Period">
          {PERIODS.map((p) => (
            <button key={p.value} type="button" aria-pressed={period === p.value} className={period === p.value ? 'selected' : ''} onClick={() => setParams(p.value === 'week' ? {} : { period: p.value }, { replace: true })}>
              {p.label}
            </button>
          ))}
        </div>
      </PlayerPageHeader>
      <Alert error={error} />

      <section className="card raised row-between">
        <div className="row" style={{ gap: 14 }}>
          <span className="disc lg gold"><Icon name="medal" size={28} /></span>
          <div>
            <div className="muted small">Your rank · {PERIODS.find((p) => p.value === period).label.toLowerCase()}</div>
            <div className="strong" style={{ fontSize: 22 }}>
              {you ? <>#{you.rank} <span className="muted small">of {data.totalPlayers}</span></> : 'Not ranked yet'}
            </div>
          </div>
        </div>
        {you ? (
          <dl className="kv" style={{ margin: 0, minWidth: 280 }}>
            <div><dt>Points won</dt><dd className="gold">{fmt(you.pointsWon)}</dd></div>
            <div><dt>Wins</dt><dd>{you.wins} / {you.bets}</dd></div>
            <div><dt>Net</dt><dd className={you.net >= 0 ? 'good' : 'bad'}>{you.net >= 0 ? '+' : '−'}{fmt(Math.abs(you.net))}</dd></div>
          </dl>
        ) : <span className="small muted">Win a settled prediction in this period to join the board.</span>}
      </section>

      {loading && !data && <div className="empty">Loading…</div>}
      {!loading && leaders.length === 0 && <section className="card"><EmptyState icon="trophy" title="No rankings yet">Once results are declared, the top players appear here.</EmptyState></section>}
      {leaders.length > 0 && <Podium leaders={leaders} />}

      {leaders.length > 3 && (
        <section className="card flush">
          <div className="card-header"><h2><Icon name="list" size={22} />Rankings</h2><span className="small muted">Top {leaders.length}</span></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Rank</th><th>Player</th><th className="num">Points won</th><th className="num hide-sm">Wins</th><th className="num hide-sm">Win rate</th></tr></thead>
              <tbody>
                {leaders.slice(3).map((p) => (
                  <tr key={p.rank} className={p.isYou ? 'me' : ''}>
                    <td><span className="rank-badge">{p.rank}</span></td>
                    <td><span className="row" style={{ gap: 10 }}><span className="avatar" style={{ width: 32, height: 32, fontSize: 12 }}>{initials(p.name)}</span><strong>{p.name}</strong>{p.isYou && <span className="pill sm warn">You</span>}</span></td>
                    <td className="num gold strong">{fmt(p.pointsWon)}</td>
                    <td className="num hide-sm">{p.wins} / {p.bets}</td>
                    <td className="num hide-sm">{fmtPercent(p.winRate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <p className="small faint">Only first names and last initials are shown. Rankings are for fun: virtual points have no cash value and there are no prizes.</p>
    </div>
  );
}
