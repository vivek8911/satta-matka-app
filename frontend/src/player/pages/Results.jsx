import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useApi } from '../../hooks';
import Icon from '../../components/icons';
import { Alert } from '../../components/ui';
import { fmtDate, fmtShortDateTime, isSameDay } from '../../format';
import {
  EmptyState, GameIcon, PlayerPageHeader, ResultDigits,
} from '../shared';

const PAGE = 15;

export default function Results() {
  const { data, error, loading } = useApi(() => api('/results'), []);
  const [game, setGame] = useState('');
  const [shown, setShown] = useState(PAGE);
  const all = data?.results || [];
  const names = [...new Set(all.map((g) => g.gameName))].sort();
  const filtered = all.filter((g) => !game || g.gameName === game);
  const visible = filtered.slice(0, shown);
  const latest = all[0];

  // Group by day for scanning.
  const groups = [];
  visible.forEach((g) => {
    const last = groups[groups.length - 1];
    if (last && isSameDay(last.day, g.resultTime)) last.items.push(g);
    else groups.push({ day: g.resultTime, items: [g] });
  });
  const dayLabel = (d) => {
    if (isSameDay(d, Date.now())) return 'Today';
    if (isSameDay(d, Date.now() - 86400000)) return 'Yesterday';
    return fmtDate(d);
  };

  return (
    <div className="stack">
      <PlayerPageHeader icon="chart" title="Results" subtitle="Declared results for every game, newest first.">
        <select value={game} onChange={(e) => { setGame(e.target.value); setShown(PAGE); }} aria-label="Filter by game">
          <option value="">All games</option>
          {names.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </PlayerPageHeader>
      <Alert error={error} />

      {latest && (
        <section className="card raised">
          <div className="row-between">
            <div className="row" style={{ gap: 14 }}>
              <span className="disc lg gold"><GameIcon name={latest.gameName} size={30} /></span>
              <div>
                <div className="small muted">Latest result</div>
                <div className="strong" style={{ fontSize: 20 }}>{latest.gameName}</div>
                <div className="small muted">{fmtShortDateTime(latest.resultTime)}</div>
              </div>
            </div>
            <div className="row" style={{ gap: 22 }}>
              {[['Open', latest.result?.openNumber, ''], ['Close', latest.result?.closeNumber, ''], ['Jodi', latest.result?.jodi || `${latest.result?.openNumber}${latest.result?.closeNumber}`, 'jodi']].map(([l, v, c]) => (
                <div key={l} className="result-cell" style={{ fontSize: 13 }}><span>{l}</span><span className={`digit xl ${c}`}>{v}</span></div>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="card flush">
        <div className="card-header">
          <h2><Icon name="target" size={22} />All results</h2>
          <span className="small muted">{filtered.length} result{filtered.length === 1 ? '' : 's'}</span>
        </div>
        {loading && !data && <div className="empty">Loading…</div>}
        {!loading && filtered.length === 0 && <EmptyState icon="chart" title="No results yet">Results appear here once a game is declared.</EmptyState>}
        {groups.map((grp) => (
          <div key={grp.day}>
            <div className="result-row" style={{ background: 'rgba(255,255,255,0.02)', paddingTop: 8, paddingBottom: 8 }}>
              <span className="result-icon" />
              <span className="small strong muted">{dayLabel(grp.day)}</span>
              <span className="result-head">Open</span><span className="result-head">Close</span><span className="result-head">Jodi</span>
            </div>
            {grp.items.map((g) => (
              <Link key={g._id} to={`/play/games/${g._id}`} className="result-row" style={{ color: 'inherit', textDecoration: 'none' }}>
                <span className="result-icon"><GameIcon name={g.gameName} size={26} /></span>
                <div style={{ minWidth: 0 }}>
                  <div className="title">{g.gameName}</div>
                  <div className="small muted">{fmtShortDateTime(g.resultTime)}</div>
                </div>
                <ResultDigits result={g.result} />
              </Link>
            ))}
          </div>
        ))}
        {filtered.length > shown && (
          <div style={{ padding: 16, textAlign: 'center' }}>
            <button type="button" onClick={() => setShown((s) => s + PAGE)}>Show more</button>
          </div>
        )}
      </section>
    </div>
  );
}
