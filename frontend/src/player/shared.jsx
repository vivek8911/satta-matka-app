import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/icons';
import { fmt } from '../format';

// ---------- Time ----------
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function splitDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return {
    d: Math.floor(total / 86400),
    h: Math.floor((total % 86400) / 3600),
    m: Math.floor((total % 3600) / 60),
    s: total % 60,
  };
}

export function Countdown({ to, now }) {
  const { d, h, m, s } = splitDuration(new Date(to).getTime() - now);
  const pad = (v) => String(v).padStart(2, '0');
  const parts = d > 0 ? [[d, 'days'], [h, 'hrs'], [m, 'min']] : [[h, 'hrs'], [m, 'min'], [s, 'sec']];
  return (
    <div className="countdown" role="timer" aria-label={`${d ? `${d} days ` : ''}${h} hours ${m} minutes ${s} seconds`}>
      {parts.map(([v, l]) => <div key={l}><b>{pad(v)}</b><span>{l}</span></div>)}
    </div>
  );
}

export const shortDuration = (ms) => {
  const { d, h, m, s } = splitDuration(ms);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s}s`;
  return `${s}s`;
};

// ---------- Games ----------
// What a player can do with a game right now (the server enforces the same rules).
export function gamePhase(game, now = Date.now()) {
  const start = new Date(game.startTime).getTime();
  const close = new Date(game.closingTime).getTime();
  switch (game.status) {
    case 'active':
      if (now < start) return { key: 'soon', label: 'Opens soon', tone: 'info' };
      if (now < close) return { key: 'open', label: 'Active', tone: 'live' };
      return { key: 'closed', label: 'Awaiting result', tone: 'warn' };
    case 'upcoming':
      if (now < start) return { key: 'upcoming', label: 'Upcoming', tone: 'info' };
      if (now < close) return { key: 'open', label: 'Active', tone: 'live' };
      return { key: 'closed', label: 'Awaiting result', tone: 'warn' };
    case 'closed': return { key: 'closed', label: 'Awaiting result', tone: 'warn' };
    case 'result_declared': return { key: 'result', label: 'Result out', tone: '' };
    case 'cancelled': return { key: 'cancelled', label: 'Cancelled', tone: 'bad' };
    default: return { key: game.status, label: game.status, tone: '' };
  }
}

export const GamePill = ({ phase, small }) => <span className={`pill ${phase.tone} ${small ? 'sm' : ''}`}>{phase.label}</span>;

// Icon chosen from the game's name (day/night/etc.), with a stable fallback.
const FALLBACK_ICONS = ['temple', 'star', 'dice', 'target'];
export function gameIcon(name = '') {
  const n = name.toLowerCase();
  if (/night|evening|raat|moon/.test(n)) return 'moon';
  if (/morning|sunrise|early/.test(n)) return 'sunrise';
  if (/day|noon|sun|afternoon/.test(n)) return 'sun';
  if (/mumbai|main|bazar|bazaar|city|milan/.test(n)) return 'temple';
  let h = 0;
  for (let i = 0; i < n.length; i += 1) h = (h * 31 + n.charCodeAt(i)) >>> 0;
  return FALLBACK_ICONS[h % FALLBACK_ICONS.length];
}

export const GameIcon = ({ name, size = 34 }) => <span className="game-icon"><Icon name={gameIcon(name)} size={size} strokeWidth={1.6} /></span>;

export function ResultDigits({ result }) {
  const open = result?.openNumber;
  const close = result?.closeNumber;
  const jodi = result?.jodi || (open && close ? `${open}${close}` : null);
  return (
    <>
      <div className="result-cell"><span className="sr-only">Open</span><span className={`digit ${open ? '' : 'empty'}`}>{open ?? '–'}</span></div>
      <div className="result-cell"><span className="sr-only">Close</span><span className={`digit ${close ? '' : 'empty'}`}>{close ?? '–'}</span></div>
      <div className="result-cell"><span className="sr-only">Jodi</span><span className={`digit jodi ${jodi ? '' : 'empty'}`}>{jodi ?? '––'}</span></div>
    </>
  );
}

// ---------- Copy ----------
export function VirtualNotice({ compact = false }) {
  if (compact) {
    return (
      <div className="vp-strip" role="note">
        <Icon name="info" size={18} />
        <span>Virtual points only. Points have no money value and can't be bought, paid out, redeemed or exchanged for cash.</span>
      </div>
    );
  }
  return (
    <section className="vp-notice" role="note" aria-labelledby="vp-title">
      <span className="watermark"><Icon name="shield" size={120} strokeWidth={1.2} /></span>
      <h3 id="vp-title"><Icon name="info" size={26} />Virtual Points Notice</h3>
      <p>This is a play-money platform. All points are virtual, have no real-money value and cannot be bought, paid out, redeemed or converted to cash.</p>
    </section>
  );
}

export function EmptyState({ icon = 'info', title, children, action }) {
  return (
    <div className="empty">
      <Icon name={icon} size={36} strokeWidth={1.5} />
      {title && <strong style={{ color: 'var(--text-primary)' }}>{title}</strong>}
      {children && <div className="small">{children}</div>}
      {action}
    </div>
  );
}

export function PlayerPageHeader({ icon, title, subtitle, crumbs, children }) {
  return (
    <header className="page-header">
      <div>
        {crumbs && (
          <nav className="crumbs" aria-label="Breadcrumb">
            {crumbs.map((c, i) => (
              <span key={c.label} className="row" style={{ gap: 6 }}>
                {i > 0 && <Icon name="chevronRight" size={14} />}
                {c.to ? <Link to={c.to}>{c.label}</Link> : <span aria-current="page">{c.label}</span>}
              </span>
            ))}
          </nav>
        )}
        <h1>{icon && <Icon name={icon} size={26} />}{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </header>
  );
}

export const PointsValue = ({ value, className = '' }) => (
  <span className={`tabular ${className}`}>{value === null || value === undefined ? '—' : fmt(value)}</span>
);

export const BET_STATUS_PILL = {
  pending: { tone: 'warn', label: 'Pending' },
  won: { tone: 'good', label: 'Won' },
  lost: { tone: '', label: 'Lost' },
  cancelled: { tone: 'info', label: 'Refunded' },
};

export const BetPill = ({ status }) => {
  const p = BET_STATUS_PILL[status] || { tone: '', label: status };
  return <span className={`pill sm ${p.tone}`}>{p.label}</span>;
};
