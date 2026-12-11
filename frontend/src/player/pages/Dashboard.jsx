import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { useApi } from '../../hooks';
import Icon, { CrownTrophy } from '../../components/icons';
import { Alert } from '../../components/ui';
import AppDownload from '../../components/AppDownload';
import { fmt, fmtShortDateTime, fmtTime } from '../../format';
import { usePlayer } from '../PlayerContext';
import { useDailyBonus } from '../PlayerLayout';
import {
  EmptyState, GameIcon, GamePill, ResultDigits, VirtualNotice, gamePhase, useNow,
} from '../shared';

const PHASE_ORDER = {
  open: 0, soon: 1, upcoming: 2, closed: 3,
};

function Banner() {
  return (
    <section className="banner" aria-label="Play, predict and win">
      <div className="balls" aria-hidden="true">
        <span className="ball red"><b>3</b></span>
        <span className="ball yellow"><b>7</b></span>
        <span className="ball green"><b>9</b></span>
      </div>
      <div className="banner-text">
        <div className="banner-title">Play, Predict &amp; <span>Win</span></div>
        <div className="banner-sub">The play-money number prediction game</div>
        <div className="banner-features">
          <span><Icon name="shield" />Fair &amp; transparent</span>
          <span><Icon name="bolt" />Instant results</span>
          <span><Icon name="trophy" />Win virtual points</span>
        </div>
      </div>
      <div className="crown-art"><CrownTrophy size={180} /></div>
    </section>
  );
}

function PointsCard() {
  const { balance, wallet } = usePlayer();
  const { bonus, claim, busy } = useDailyBonus();
  return (
    <section className="card points-card" aria-label="Your points">
      <span className="disc lg gold coins"><Icon name="coins" size={30} /></span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="label">
          Your Points (Virtual)
          <span title="Play-money points. No cash value; can't be bought, paid out or redeemed."><Icon name="info" size={16} /></span>
        </div>
        <div className="value">{balance === null ? '—' : fmt(balance)}</div>
        {wallet && <div className="small faint">{fmt(wallet.wallet.winnings)} won from predictions</div>}
      </div>
      {bonus?.available ? (
        <button type="button" className="primary lg btn" onClick={claim} disabled={busy}>
          <Icon name="plus" size={18} />Get {fmt(bonus.amount)} free
        </button>
      ) : (
        <Link to="/play/bonus" className="btn primary lg"><Icon name="plus" size={18} />Free Points</Link>
      )}
    </section>
  );
}

function TodaysGames({ now }) {
  const { data, error, loading } = useApi(() => api('/games'), []);
  const games = (data?.games || [])
    .map((g) => ({ g, phase: gamePhase(g, now) }))
    .filter(({ phase }) => phase.key in PHASE_ORDER)
    .sort((a, b) => PHASE_ORDER[a.phase.key] - PHASE_ORDER[b.phase.key] || new Date(a.g.startTime) - new Date(b.g.startTime))
    .slice(0, 4);

  return (
    <section className="card">
      <div className="card-header">
        <h2><Icon name="calendar" size={24} />Today&apos;s Games</h2>
        <Link to="/play/games" className="card-link">View All <Icon name="arrowRight" size={16} /></Link>
      </div>
      <Alert error={error} />
      {!loading && games.length === 0 && (
        <EmptyState icon="calendar" title="No games scheduled right now">New games appear here as soon as they're scheduled.</EmptyState>
      )}
      <div className="list">
        {games.map(({ g, phase }) => (
          <div key={g._id} className={`list-row ${phase.key === 'open' ? 'highlight' : ''}`}>
            <GameIcon name={g.gameName} />
            <div style={{ minWidth: 0 }}>
              <div className="title">{g.gameName}</div>
              <div className="meta"><Icon name="clock" size={15} />{fmtTime(g.startTime)} – {fmtTime(g.closingTime)}</div>
            </div>
            <div className="row-status"><GamePill phase={phase} /></div>
            <div className="row-action">
              {phase.key === 'open'
                ? <Link to={`/play/games/${g._id}`} className="btn primary">Play Now</Link>
                : <Link to={`/play/games/${g._id}`} className="btn">View</Link>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function LastResults() {
  const { data, error, loading } = useApi(() => api('/results'), []);
  const results = (data?.results || []).slice(0, 3);
  return (
    <section className="card flush">
      <div className="card-header">
        <h2><Icon name="target" size={24} />Last Results</h2>
        <Link to="/play/results" className="card-link">View All <Icon name="arrowRight" size={16} /></Link>
      </div>
      <Alert error={error} />
      {!loading && results.length === 0 && <EmptyState icon="chart" title="No results yet">Declared results will show up here.</EmptyState>}
      {results.length > 0 && (
        <div className="result-row" style={{ paddingTop: 10, paddingBottom: 0, borderBottom: 0 }} aria-hidden="true">
          <span className="result-icon" /><span />
          <span className="result-head">Open</span><span className="result-head">Close</span><span className="result-head">Jodi</span>
        </div>
      )}
      {results.map((g) => (
        <Link to={`/play/games/${g._id}`} key={g._id} className="result-row" style={{ color: 'inherit', textDecoration: 'none' }}>
          <span className="result-icon"><GameIcon name={g.gameName} size={28} /></span>
          <div style={{ minWidth: 0 }}>
            <div className="title">{g.gameName}</div>
            <div className="small muted">{fmtShortDateTime(g.resultTime)}</div>
          </div>
          <ResultDigits result={g.result} />
        </Link>
      ))}
    </section>
  );
}

const STEPS = [
  { icon: 'dice', title: 'Select a Game', note: 'Pick any game that is open' },
  { icon: 'list', title: 'Choose Bet Type', note: '(Open, Close, Jodi)' },
  { icon: 'coins', title: 'Place Your Bet', note: 'with virtual points' },
  { icon: 'trophy', title: 'Check Results', note: '& win points!' },
];

function HowItWorks() {
  return (
    <section className="card">
      <div className="card-header">
        <h2><Icon name="gear" size={24} />How It Works?</h2>
        <Link to="/play/rules" className="card-link">Full rules <Icon name="arrowRight" size={16} /></Link>
      </div>
      <ol className="steps" style={{ listStyle: 'none', margin: 0, padding: '4px 0 0' }}>
        {STEPS.map((s, i) => (
          <li key={s.title} style={{ display: 'contents' }}>
            {i > 0 && <span className="step-arrow"><Icon name="arrowRight" size={22} /></span>}
            <div className="step">
              <span className="step-icon"><Icon name={s.icon} size={28} /><span className="step-num">{i + 1}</span></span>
              <span className="step-title">{s.title}</span>
              <span className="step-note">{s.note}</span>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const now = useNow(30000);
  const first = user.name.split(' ')[0];
  return (
    <div className="stack">
      <AppDownload />
      <Banner />
      <div className="grid-dash">
        <section className="card welcome">
          <h2>Welcome back, {first} <span aria-hidden="true">👋</span></h2>
          <p>Ready to make your next prediction?</p>
        </section>
        <PointsCard />
      </div>
      <div className="grid-dash">
        <TodaysGames now={now} />
        <LastResults />
      </div>
      <div className="grid-dash">
        <HowItWorks />
        <VirtualNotice />
      </div>
    </div>
  );
}
