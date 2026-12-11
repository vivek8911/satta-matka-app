import { useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../components/icons';
import { fmt, fmtAgo } from '../../format';
import { usePlayer } from '../PlayerContext';
import { EmptyState, PlayerPageHeader } from '../shared';

const TONE_DISC = {
  gold: 'gold', good: 'good', bad: 'bad', info: 'info', muted: '',
};

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
  { key: 'wins', label: 'Wins', test: (n) => n.icon === 'trophy' },
  { key: 'games', label: 'Games', test: (n) => n.icon === 'dice' || n.icon === 'target' },
  { key: 'points', label: 'Points', test: (n) => ['gift', 'plus', 'minus', 'refresh'].includes(n.icon) },
];

export default function Notifications() {
  const {
    notifications, notificationsLoading, seenAt, markAllRead, wallet, refresh,
  } = usePlayer();
  const [filter, setFilter] = useState('all');
  const isUnread = (n) => new Date(n.at).getTime() > seenAt;
  const f = FILTERS.find((x) => x.key === filter);
  const items = notifications.filter((n) => (filter === 'unread' ? isUnread(n) : f.test ? f.test(n) : true));
  const unreadCount = notifications.filter(isUnread).length;

  return (
    <div className="stack">
      <PlayerPageHeader icon="bell" title="Notifications" subtitle="Wins, results, bonuses and games that just opened.">
        <button type="button" onClick={refresh}><Icon name="refresh" size={16} />Refresh</button>
        <button type="button" className="primary" onClick={markAllRead} disabled={unreadCount === 0}><Icon name="check" size={16} />Mark all read</button>
      </PlayerPageHeader>

      {wallet?.dailyBonus?.available && (
        <Link to="/play/bonus" className="card raised gold-edge row-between" style={{ color: 'inherit', textDecoration: 'none' }}>
          <span className="row" style={{ gap: 14 }}>
            <span className="disc gold round"><Icon name="gift" size={22} /></span>
            <span><strong>Your daily bonus is ready</strong><br /><span className="small muted">{fmt(wallet.dailyBonus.amount)} free points are waiting for you.</span></span>
          </span>
          <span className="btn primary small">Claim</span>
        </Link>
      )}

      <section className="card flush">
        <div className="card-header">
          <div className="tabs" role="tablist" aria-label="Filter notifications" style={{ border: 0 }}>
            {FILTERS.map((x) => (
              <button key={x.key} type="button" role="tab" aria-selected={filter === x.key} className={filter === x.key ? 'selected' : ''} onClick={() => setFilter(x.key)}>
                {x.label}{x.key === 'unread' && unreadCount > 0 && <span className="tab-count">{unreadCount}</span>}
              </button>
            ))}
          </div>
        </div>
        {notificationsLoading && notifications.length === 0 && <div className="empty">Loading…</div>}
        {!notificationsLoading && items.length === 0 && <EmptyState icon="bell" title="You're all caught up">New activity will show up here.</EmptyState>}
        {items.map((n) => (
          <Link key={n.id} to={n.to} className={`notif ${isUnread(n) ? 'unread' : ''}`}>
            <span className={`disc round ${TONE_DISC[n.tone] || ''}`}><Icon name={n.icon} size={20} /></span>
            <div style={{ minWidth: 0 }}>
              <div className="title">{n.title}</div>
              <div className="body">{n.body}</div>
            </div>
            <time dateTime={new Date(n.at).toISOString()}>{fmtAgo(n.at)}</time>
          </Link>
        ))}
      </section>
      <p className="small faint">Showing your latest 30 wallet updates, 10 settled losses and any games open right now. Read status is saved in this browser.</p>
    </div>
  );
}
