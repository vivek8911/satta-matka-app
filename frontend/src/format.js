const numberFormat = new Intl.NumberFormat('en-IN');
const compactFormat = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

export const fmt = (n) => (n === null || n === undefined ? '—' : numberFormat.format(n));
export const fmtCompact = (n) => (Math.abs(n) < 10000 ? numberFormat.format(n) : compactFormat.format(n));
export const fmtPercent = (n) => `${(n * 100).toFixed(1)}%`;
export const fmtSigned = (n) => (n > 0 ? `+${fmt(n)}` : fmt(n));

export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
}) : '—');
export const fmtDay = (isoDay) => new Date(`${isoDay}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

// For <input type="datetime-local"> values.
export const toLocalInput = (d) => {
  const date = new Date(d);
  const pad = (v) => String(v).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export const TX_LABELS = {
  signup_bonus: 'Welcome bonus',
  daily_bonus: 'Daily bonus',
  admin_credit: 'Added by admin',
  promo_bonus: 'Promotional bonus',
  admin_debit: 'Removed by admin',
  bet_stake: 'Bet placed',
  bet_win: 'Bet won',
  bet_refund: 'Bet refunded',
  player_withdrawal: 'Points removed',
  withdrawal_hold: 'Withdrawal request held',
  withdrawal_refund: 'Withdrawal request rejected · points returned',
};

export const BET_TYPE_LABELS = { open: 'Open', close: 'Close', jodi: 'Jodi', haruf: 'Haruf' };

export const GAME_STATUS_LABELS = {
  upcoming: 'Upcoming',
  active: 'Betting open',
  closed: 'Closed',
  result_declared: 'Result declared',
  cancelled: 'Cancelled',
};

export const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase() : '—');
export const fmtShortDateTime = (d) => (d ? `${new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${fmtTime(d)}` : '—');

export function fmtAgo(d) {
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  return fmtDate(d);
}

export const isSameDay = (a, b) => {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
};
