import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../api';
import { useAction, useApi } from '../../hooks';
import Icon from '../../components/icons';
import { Alert } from '../../components/ui';
import { BET_TYPE_LABELS, fmt, fmtShortDateTime } from '../../format';
import { usePlayer } from '../PlayerContext';
import {
  BetPill, Countdown, EmptyState, GameIcon, GamePill, PlayerPageHeader, VirtualNotice, gamePhase, useNow,
} from '../shared';

const BET_TYPES = [
  { key: 'open', label: 'Open', help: 'Pick one digit (0–9). Wins if it matches the open result.' },
  { key: 'close', label: 'Close', help: 'Pick one digit (0–9). Wins if it matches the close result.' },
  { key: 'jodi', label: 'Jodi', help: 'Pick two digits (00–99). Wins if they match open followed by close.' },
];

function quickAmounts(min, max) {
  const base = [10, 50, 100, 250, 500, 1000, 5000];
  const set = new Set([min, ...base.filter((v) => v > min && v < max)]);
  return [...set].slice(0, 6);
}

function BetSlip({ game, onPlaced }) {
  const { balance, reloadWallet } = usePlayer();
  const [betType, setBetType] = useState('open');
  const [number, setNumber] = useState('');
  const [amount, setAmount] = useState(String(Math.max(game.minBet, Math.min(100, game.maxBet))));
  const action = useAction();
  const isJodi = betType === 'jodi';
  const amountNum = Number(amount);
  const multiplier = isJodi ? (game.payouts?.jodi ?? 90) : (game.payouts?.single ?? 9);
  const numberValid = isJodi ? /^\d{2}$/.test(number) : /^\d$/.test(number);
  const amountValid = Number.isInteger(amountNum) && amountNum >= game.minBet && amountNum <= game.maxBet;
  const enough = balance !== null && amountNum <= balance;
  const valid = numberValid && amountValid && enough;
  const digits = isJodi ? [...Array(100).keys()].map((n) => String(n).padStart(2, '0')) : [...Array(10).keys()].map(String);

  const submit = (e) => {
    e.preventDefault();
    action.run(async () => {
      const res = await api('/bets', { method: 'POST', body: { gameId: game._id, betType, number, amount: amountNum } });
      setNumber('');
      await Promise.all([reloadWallet(), onPlaced()]);
      return res;
    }, (res) => `Bet placed: ${BET_TYPE_LABELS[res.bet.betType]} ${res.bet.number} for ${fmt(res.bet.amount)} points. New balance ${fmt(res.wallet.balance)}.`);
  };

  return (
    <form className="card gold-edge stack" onSubmit={submit} aria-label="Bet slip">
      <div className="card-header" style={{ margin: 0 }}>
        <h2><Icon name="ticket" size={24} />Bet Slip</h2>
        <span className="small muted">Balance <strong className="gold tabular">{balance === null ? '—' : fmt(balance)}</strong></span>
      </div>

      <div className="stack-sm">
        <span className="small muted strong">1. Bet type</span>
        <div className="segmented" role="radiogroup" aria-label="Bet type" style={{ display: 'flex' }}>
          {BET_TYPES.map((t) => (
            <button key={t.key} type="button" role="radio" aria-checked={betType === t.key} className={betType === t.key ? 'selected' : ''} style={{ flex: 1 }} onClick={() => { setBetType(t.key); setNumber(''); }}>
              {t.label}
            </button>
          ))}
        </div>
        <p className="small muted">{BET_TYPES.find((t) => t.key === betType).help}</p>
      </div>

      <div className="stack-sm">
        <div className="row-between">
          <span className="small muted strong">2. Your number</span>
          {isJodi && (
            <input
              style={{ width: 90, textAlign: 'center' }}
              inputMode="numeric"
              maxLength={2}
              placeholder="00–99"
              aria-label="Type a jodi number"
              value={number}
              onChange={(e) => setNumber(e.target.value.replace(/\D/g, '').slice(0, 2))}
            />
          )}
        </div>
        <div className={`digit-grid ${isJodi ? 'jodi' : ''}`} role="radiogroup" aria-label="Number">
          {digits.map((d) => (
            <button key={d} type="button" role="radio" aria-checked={number === d} className={`digit-btn ${number === d ? 'selected' : ''}`} onClick={() => setNumber(d)}>
              {d}
            </button>
          ))}
        </div>
      </div>

      <div className="stack-sm">
        <span className="small muted strong">3. Points ({fmt(game.minBet)}–{fmt(game.maxBet)})</span>
        <div className="input-affix">
          <Icon name="coins" size={18} />
          <input type="number" inputMode="numeric" min={game.minBet} max={game.maxBet} step="1" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Points to stake" />
        </div>
        <div className="chips">
          {quickAmounts(game.minBet, game.maxBet).map((v) => (
            <button key={v} type="button" className={`chip ${amountNum === v ? 'selected' : ''}`} onClick={() => setAmount(String(v))}>{fmt(v)}</button>
          ))}
          {balance !== null && balance >= game.minBet && (
            <button type="button" className="chip" onClick={() => setAmount(String(Math.min(balance, game.maxBet)))}>Max</button>
          )}
        </div>
      </div>

      <div className="summary" aria-live="polite">
        <div className="summary-row"><span>Selection</span><strong>{BET_TYPE_LABELS[betType]} · {number || '—'}</strong></div>
        <div className="summary-row"><span>Stake</span><strong>{amountValid ? fmt(amountNum) : '—'} pts</strong></div>
        <div className="summary-row"><span>Payout</span><strong>{multiplier}×</strong></div>
        <div className="summary-row total"><span>If you win</span><strong>{amountValid ? fmt(Math.floor(amountNum * multiplier)) : '—'} pts</strong></div>
      </div>

      {!amountValid && amount !== '' && <p className="small bad">Enter a whole number between {fmt(game.minBet)} and {fmt(game.maxBet)}.</p>}
      {amountValid && !enough && <p className="small bad">Not enough points. <Link to="/play/bonus">Claim your daily bonus</Link></p>}
      <Alert error={action.error && { message: action.error }} message={action.message} />
      <button type="submit" className="primary lg block" disabled={!valid || action.busy}>
        {action.busy ? 'Placing…' : 'Place Bet'}
      </button>
      <p className="small faint" style={{ textAlign: 'center' }}>Virtual points only. No cash value.</p>
    </form>
  );
}

function MyGameBets({ gameId, reloadKey }) {
  const { data, error } = useApi(() => api('/bets/me', { query: { gameId, limit: 50 } }), [gameId, reloadKey]);
  const bets = data?.bets || [];
  return (
    <section className="card flush">
      <div className="card-header"><h2><Icon name="ticket" size={22} />Your bets in this game</h2><span className="small muted">{bets.length}</span></div>
      <Alert error={error} />
      {bets.length === 0 ? <EmptyState icon="ticket" title="No bets yet">Your bets for this game will appear here.</EmptyState> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Time</th><th>Type</th><th>Number</th><th className="num">Stake</th><th>Status</th><th className="num">Won</th></tr></thead>
            <tbody>
              {bets.map((b) => (
                <tr key={b._id}>
                  <td className="muted">{fmtShortDateTime(b.createdAt)}</td>
                  <td>{BET_TYPE_LABELS[b.betType]}</td>
                  <td><strong className="tabular">{b.number}</strong></td>
                  <td className="num">{fmt(b.amount)}</td>
                  <td><BetPill status={b.status} /></td>
                  <td className="num">{b.status === 'won' ? <span className="good strong">+{fmt(b.winnings)}</span> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function GameDetail() {
  const { gameId } = useParams();
  const now = useNow(1000);
  const [reloadKey, setReloadKey] = useState(0);
  const { data, error, loading } = useApi(() => api(`/games/${gameId}`), [gameId]);
  const game = data?.game;
  const phase = game ? gamePhase(game, now) : null;

  if (loading && !game) return <div className="empty">Loading game…</div>;
  if (!game) {
    return (
      <div className="stack">
        <PlayerPageHeader title="Game not found" crumbs={[{ to: '/play/games', label: 'Games' }, { label: 'Not found' }]} />
        <Alert error={error} />
        <Link to="/play/games" className="btn" style={{ justifySelf: 'start' }}><Icon name="arrowLeft" size={18} />Back to games</Link>
      </div>
    );
  }

  let timer = null;
  if (phase.key === 'open') timer = { label: 'Betting closes in', to: game.closingTime };
  else if (phase.key === 'soon' || (phase.key === 'upcoming' && new Date(game.startTime) > now)) timer = { label: 'Opens in', to: game.startTime };

  return (
    <div className="stack">
      <PlayerPageHeader crumbs={[{ to: '/play/games', label: 'Games' }, { label: game.gameName }]} title={game.gameName} subtitle={game.description}>
        <GamePill phase={phase} />
      </PlayerPageHeader>

      <div className="detail-grid">
        <div className="stack detail-main">
          <section className="card raised">
            <div className="row" style={{ gap: 18, alignItems: 'flex-start' }}>
              <span className="disc lg"><GameIcon name={game.gameName} size={32} /></span>
              <div style={{ flex: 1, minWidth: 200 }} className="stack-sm">
                <dl className="kv" style={{ margin: 0 }}>
                  <div><dt>Opens</dt><dd>{fmtShortDateTime(game.startTime)}</dd></div>
                  <div><dt>Betting closes</dt><dd>{fmtShortDateTime(game.closingTime)}</dd></div>
                  <div><dt>Bet range</dt><dd>{fmt(game.minBet)} – {fmt(game.maxBet)} pts</dd></div>
                  <div><dt>Open / Close pays</dt><dd>{game.payouts?.single ?? 9}×</dd></div>
                  <div><dt>Jodi pays</dt><dd>{game.payouts?.jodi ?? 90}×</dd></div>
                </dl>
              </div>
            </div>
            {timer && (
              <div className="row-between" style={{ marginTop: 20, paddingTop: 18, borderTop: '1px solid var(--border)' }}>
                <span className="muted">{timer.label}</span>
                <Countdown to={timer.to} now={now} />
              </div>
            )}
          </section>

          {(phase.key === 'result' || phase.key === 'closed') && (
            <section className="card">
              <div className="card-header"><h2><Icon name="target" size={22} />Result</h2>{game.resultTime && <span className="small muted">{fmtShortDateTime(game.resultTime)}</span>}</div>
              <div className="row" style={{ gap: 28, justifyContent: 'center' }}>
                {[['Open', game.result?.openNumber, ''], ['Close', game.result?.closeNumber, ''], ['Jodi', game.result?.jodi || (game.result?.openNumber ? `${game.result.openNumber}${game.result.closeNumber}` : null), 'jodi']].map(([label, v, cls]) => (
                  <div key={label} className="result-cell" style={{ fontSize: 14 }}>
                    <span>{label}</span>
                    <span className={`digit xl ${cls} ${v ? '' : 'empty'}`}>{v ?? '?'}</span>
                  </div>
                ))}
              </div>
              {phase.key === 'closed' && <p className="muted small" style={{ textAlign: 'center', marginTop: 14 }}>Betting is closed. The result will be declared soon.</p>}
            </section>
          )}

          <div className="detail-bets"><MyGameBets gameId={game._id} reloadKey={reloadKey} /></div>
        </div>

        <div className="stack detail-side">
          {phase.key === 'open' ? (
            <BetSlip game={game} onPlaced={async () => setReloadKey((k) => k + 1)} />
          ) : (
            <section className="card">
              <EmptyState
                icon={phase.key === 'cancelled' ? 'ban' : phase.key === 'result' ? 'check' : 'clock'}
                title={{
                  soon: 'Betting hasn\'t opened yet',
                  upcoming: 'This game is coming up',
                  closed: 'Betting is closed',
                  result: 'This game is finished',
                  cancelled: 'This game was cancelled',
                }[phase.key]}
                action={<Link to="/play/games" className="btn">See open games</Link>}
              >
                {phase.key === 'cancelled' ? 'Any bets you placed were refunded to your wallet.' : 'The bet slip appears here while the game is open.'}
              </EmptyState>
            </section>
          )}
          <VirtualNotice compact />
        </div>
      </div>
    </div>
  );
}
