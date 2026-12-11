import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useApi } from '../../hooks';
import Icon from '../../components/icons';
import { Alert } from '../../components/ui';
import { fmt, fmtShortDateTime, fmtTime } from '../../format';
import {
  EmptyState, GameIcon, GamePill, PlayerPageHeader, ResultDigits, VirtualNotice, gamePhase, shortDuration, useNow,
} from '../shared';

const TABS = [
  { key: 'open', label: 'Open now', phases: ['open'] },
  { key: 'upcoming', label: 'Upcoming', phases: ['soon', 'upcoming'] },
  { key: 'closed', label: 'Awaiting result', phases: ['closed'] },
  { key: 'finished', label: 'Finished', phases: ['result', 'cancelled'] },
];

function GameCard({ game, phase, now }) {
  const live = phase.key === 'open';
  let timing;
  if (live) timing = <>Closes in <strong className="tabular">{shortDuration(new Date(game.closingTime) - now)}</strong></>;
  else if (phase.key === 'soon' || phase.key === 'upcoming') timing = <>Starts {fmtShortDateTime(game.startTime)}</>;
  else if (phase.key === 'result') timing = <>Declared {fmtShortDateTime(game.resultTime)}</>;
  else timing = <>Closed {fmtShortDateTime(game.closingTime)}</>;

  return (
    <Link to={`/play/games/${game._id}`} className={`game-card ${live ? 'live' : ''}`}>
      <div className="game-card-head">
        <span className="disc"><GameIcon name={game.gameName} size={26} /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="title">{game.gameName}</div>
          <div className="small muted row" style={{ gap: 6 }}><Icon name="clock" size={14} />{fmtTime(game.startTime)} – {fmtTime(game.closingTime)}</div>
        </div>
        <GamePill phase={phase} small />
      </div>

      {phase.key === 'result' ? (
        <div className="row" style={{ gap: 10 }}><ResultDigits result={game.result} /></div>
      ) : (
        <dl className="kv" style={{ margin: 0 }}>
          <div><dt>Bet range</dt><dd>{fmt(game.minBet)} – {fmt(game.maxBet)}</dd></div>
          <div><dt>Single pays</dt><dd>{game.payouts?.single ?? 9}×</dd></div>
          <div><dt>Jodi pays</dt><dd>{game.payouts?.jodi ?? 90}×</dd></div>
        </dl>
      )}

      <div className="game-card-foot">
        <span className="small muted">{timing}</span>
        <span className={`btn small ${live ? 'primary' : ''}`}>{live ? 'Play Now' : 'View'}</span>
      </div>
    </Link>
  );
}

export default function Games() {
  const now = useNow(1000);
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t.key === params.get('tab'))?.key || 'open';
  const [search, setSearch] = useState('');
  const { data, error, loading } = useApi(() => api('/games'), []);

  const all = (data?.games || []).map((g) => ({ g, phase: gamePhase(g, now) }));
  const counts = Object.fromEntries(TABS.map((t) => [t.key, all.filter((x) => t.phases.includes(x.phase.key)).length]));
  const current = TABS.find((t) => t.key === tab);
  const q = search.trim().toLowerCase();
  const shown = all
    .filter((x) => current.phases.includes(x.phase.key))
    .filter((x) => !q || x.g.gameName.toLowerCase().includes(q))
    .sort((a, b) => (tab === 'finished'
      ? new Date(b.g.resultTime || b.g.closingTime) - new Date(a.g.resultTime || a.g.closingTime)
      : new Date(a.g.startTime) - new Date(b.g.startTime)));

  return (
    <div className="stack">
      <PlayerPageHeader icon="dice" title="Games" subtitle="Pick a game, choose your numbers and play with virtual points.">
        <label className="input-affix" style={{ width: 240 }}>
          <Icon name="search" size={18} />
          <input type="search" placeholder="Search games" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search games" />
        </label>
      </PlayerPageHeader>

      <div className="tabs" role="tablist" aria-label="Game status">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className={tab === t.key ? 'selected' : ''}
            onClick={() => setParams(t.key === 'open' ? {} : { tab: t.key }, { replace: true })}
          >
            {t.label}<span className="tab-count">{counts[t.key]}</span>
          </button>
        ))}
      </div>

      <Alert error={error} />
      {loading && !data && <div className="empty">Loading games…</div>}
      {!loading && shown.length === 0 && (
        <div className="card">
          <EmptyState icon="calendar" title={q ? 'No games match your search' : `No ${current.label.toLowerCase()} games`}>
            {tab === 'open' && counts.upcoming > 0 ? 'Some games are scheduled. Check the Upcoming tab.' : 'Check back soon.'}
          </EmptyState>
        </div>
      )}
      <div className="game-cards">
        {shown.map(({ g, phase }) => <GameCard key={g._id} game={g} phase={phase} now={now} />)}
      </div>
      <VirtualNotice compact />
    </div>
  );
}
