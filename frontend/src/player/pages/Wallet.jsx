import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useAction } from '../../hooks';
import Icon from '../../components/icons';
import { Alert } from '../../components/ui';
import { TX_LABELS, fmt, fmtShortDateTime } from '../../format';
import { usePlayer } from '../PlayerContext';
import Banner from '../Banner';
import { useDailyBonus } from '../PlayerLayout';
import WalletRequests from '../../components/WalletRequests';
import {
  EmptyState, PlayerPageHeader, VirtualNotice, shortDuration, useNow,
} from '../shared';

export const TX_ICONS = {
  signup_bonus: 'gift', daily_bonus: 'gift', admin_credit: 'plus', promo_bonus: 'sparkles', admin_debit: 'minus', bet_stake: 'ticket', bet_win: 'trophy', bet_refund: 'refresh', player_withdrawal: 'ban', withdrawal_hold: 'wallet', withdrawal_refund: 'refresh',
};

export function TxRow({ t }) {
  const credit = t.direction === 'credit';
  return (
    <div className="notif" style={{ alignItems: 'center' }}>
      <span className={`disc round ${credit ? 'good' : ''}`}><Icon name={TX_ICONS[t.type] || 'coins'} size={20} /></span>
      <div style={{ minWidth: 0 }}>
        <div className="title" style={{ fontWeight: 600 }}>{TX_LABELS[t.type] || t.type}</div>
        <div className="body">
          {[t.gameId?.gameName, t.reason, fmtShortDateTime(t.createdAt)].filter(Boolean).join(' · ')}
        </div>
      </div>
      <div style={{ textAlign: 'right' }}>
        <div className={`strong tabular ${credit ? 'good' : ''}`}>{credit ? '+' : '−'}{fmt(t.amount)}</div>
        <div className="small faint tabular">Bal {fmt(t.balanceAfter)}</div>
      </div>
    </div>
  );
}

export default function Wallet() {
  const { wallet, walletError, balance, refresh } = usePlayer();
  const { bonus, claim, busy, error, message } = useDailyBonus();
  const now = useNow(1000);
  const waitMs = bonus?.nextAvailableAt ? new Date(bonus.nextAvailableAt) - now : 0;
  const off = bonus && bonus.enabled === false;
  const available = bonus && !off && (bonus.available || waitMs <= 0);
  const recent = wallet?.recentTransactions || [];

  return (
    <div className="stack">
      <PlayerPageHeader icon="wallet" title="Virtual Points Wallet" subtitle="Your play-money balance and recent activity." />
      <Banner />
      <VirtualNotice compact />
      <Alert error={walletError} />

      <div className="grid-dash">
        <section className="card raised gold-edge">
          <div className="row" style={{ gap: 18 }}>
            <span className="disc lg gold"><Icon name="coins" size={30} /></span>
            <div style={{ flex: 1 }}>
              <div className="muted">Available points</div>
              <div className="hero">{balance === null ? '—' : fmt(balance)}</div>
            </div>
            <Link to="/play/games" className="btn primary lg"><Icon name="dice" size={18} />Play now</Link>
          </div>
          <dl className="kv" style={{ margin: '20px 0 0', paddingTop: 18, borderTop: '1px solid var(--border)' }}>
            <div><dt>Won from predictions</dt><dd className="good">{wallet ? fmt(wallet.wallet.winnings) : '—'}</dd></div>
            <div><dt>Daily bonus</dt><dd>{off ? 'Off' : bonus ? `${fmt(bonus.amount)} pts / day` : '—'}</dd></div>
            <div><dt>Cash value</dt><dd>None</dd></div>
          </dl>
        </section>

        <section className="card" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
          <h2 className="row" style={{ gap: 10 }}><Icon name="gift" size={22} className="gold" />Daily bonus</h2>
          <p className="muted small">{off ? 'The daily bonus is turned off right now.' : `Free ${bonus ? fmt(bonus.amount) : ''} virtual points once a day.`}</p>
          {off ? null : available ? (
            <button type="button" className="primary block" onClick={claim} disabled={busy}>{busy ? 'Claiming…' : `Claim ${fmt(bonus.amount)} points`}</button>
          ) : (
            <div className="notice">Next bonus in <strong className="tabular" style={{ color: 'var(--text-primary)' }}>{bonus ? shortDuration(waitMs) : '—'}</strong></div>
          )}
          <Alert error={error && { message: error }} message={message} />
          <Link to="/play/bonus" className="card-link small">Bonus details <Icon name="arrowRight" size={14} /></Link>
        </section>
      </div>

      <WalletRequests balance={balance || 0} onSubmitted={refresh} />

      <section className="card flush">
        <div className="card-header">
          <h2><Icon name="history" size={22} />Recent activity</h2>
          <Link to="/play/transactions" className="card-link">Full history <Icon name="arrowRight" size={16} /></Link>
        </div>
        {wallet && recent.length === 0 && <EmptyState icon="history" title="No activity yet" />}
        {recent.map((t) => <TxRow key={t._id} t={t} />)}
      </section>
    </div>
  );
}
