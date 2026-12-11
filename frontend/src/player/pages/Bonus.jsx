import { api } from '../../api';
import { useApi } from '../../hooks';
import Icon, { GiftArt } from '../../components/icons';
import { Alert } from '../../components/ui';
import { fmt, fmtShortDateTime, isSameDay } from '../../format';
import { useDailyBonus } from '../PlayerLayout';
import Banner from '../Banner';
import {
  Countdown, EmptyState, PlayerPageHeader, VirtualNotice, useNow,
} from '../shared';

export default function Bonus() {
  const { bonus, claim, busy, error, message } = useDailyBonus();
  const now = useNow(1000);
  const history = useApi(() => api('/wallet/transactions', { query: { type: 'daily_bonus', limit: 30 } }), [message]);
  const claims = history.data?.transactions || [];
  const waitMs = bonus?.nextAvailableAt ? new Date(bonus.nextAvailableAt) - now : 0;
  const off = bonus && bonus.enabled === false;
  const available = bonus && !off && (bonus.available || waitMs <= 0);

  const days = [...Array(7).keys()].map((i) => {
    const d = new Date(now - (6 - i) * 86400000);
    return { d, claimed: claims.some((c) => isSameDay(c.createdAt, d)), today: i === 6 };
  });
  const claimedThisWeek = days.filter((d) => d.claimed).length;
  const totalClaimed = claims.reduce((s, c) => s + c.amount, 0);

  return (
    <div className="stack">
      <PlayerPageHeader icon="gift" title="Daily Bonus" subtitle="Free virtual points every day. Just come back and claim." />

      <section className="card raised gold-edge bonus-hero">
        <span className="gift"><GiftArt size={150} /></span>
        <div className="stack-sm">
          <h2 style={{ fontSize: 28 }}>{off ? 'Daily bonus is paused' : available ? <>Your <span className="gold">{fmt(bonus.amount)} points</span> are ready!</> : 'Bonus claimed'}</h2>
          <p className="muted" style={{ fontSize: 15 }}>
            {off ? 'The daily bonus is turned off right now. Check back later.' : available ? 'Claim them now and use them in any open game.' : 'Come back when the timer runs out for your next free points.'}
          </p>
          <div style={{ marginTop: 8 }}>
            {available ? (
              <button type="button" className="primary lg" onClick={claim} disabled={busy}>
                <Icon name="gift" size={20} />{busy ? 'Claiming…' : `Claim ${fmt(bonus.amount)} points`}
              </button>
            ) : off ? null : bonus?.nextAvailableAt ? (
              <div className="stack-sm"><span className="small muted">Next bonus in</span><Countdown to={bonus.nextAvailableAt} now={now} /></div>
            ) : <span className="muted">Loading…</span>}
          </div>
          <Alert error={error && { message: error }} message={message} />
        </div>
      </section>

      <Banner placement="bonus" />

      <div className="grid-dash">
        <section className="card">
          <div className="card-header"><h2><Icon name="calendar" size={22} />Last 7 days</h2><span className="small muted">{claimedThisWeek}/7 claimed</span></div>
          <div className="week">
            {days.map(({ d, claimed, today }) => (
              <div key={d.toDateString()} className={`week-day ${claimed ? 'claimed' : ''} ${today ? 'today' : ''}`}>
                <span>{today ? 'Today' : d.toLocaleDateString('en-IN', { weekday: 'short' })}</span>
                <Icon name={claimed ? 'check' : 'gift'} size={20} />
                <b>{d.getDate()}</b>
              </div>
            ))}
          </div>
        </section>

        <section className="card">
          <div className="card-header"><h2><Icon name="info" size={22} />How it works</h2></div>
          <ul className="prose" style={{ fontSize: 14 }}>
            <li>Claim <strong>{bonus ? fmt(bonus.amount) : '—'} points</strong> once every 24 hours.</li>
            <li>The timer starts when you claim, not at midnight.</li>
            <li>Bonus points work like any other points in games.</li>
            <li>Points are virtual: no cash value, no purchases and no cash withdrawals.</li>
          </ul>
        </section>
      </div>

      <section className="card flush">
        <div className="card-header"><h2><Icon name="history" size={22} />Bonus history</h2><span className="small muted">{fmt(totalClaimed)} points from your last {claims.length} claims</span></div>
        <Alert error={history.error} />
        {!history.loading && claims.length === 0 && <EmptyState icon="gift" title="No bonuses claimed yet" />}
        {claims.slice(0, 10).map((c) => (
          <div key={c._id} className="notif" style={{ alignItems: 'center' }}>
            <span className="disc round gold"><Icon name="gift" size={18} /></span>
            <div><div className="title">Daily bonus</div><div className="body">{fmtShortDateTime(c.createdAt)}</div></div>
            <strong className="good tabular">+{fmt(c.amount)}</strong>
          </div>
        ))}
      </section>
      <VirtualNotice compact />
    </div>
  );
}
