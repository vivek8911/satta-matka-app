import {
  createContext, useCallback, useContext, useEffect, useMemo, useState,
} from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { fmt } from '../format';

// Shared player state: wallet (balance shown in header, sidebar and pages) and
// notifications. Notifications are built from data the API already returns
// (ledger, settled bets, open games); "read" is remembered per user in this browser.
const PlayerContext = createContext(null);

const POLL_MS = 60000;

function seenKey(userId) {
  return `matka_notifications_seen_${userId}`;
}

const TX_NOTICES = {
  signup_bonus: (t) => ({ icon: 'gift', tone: 'gold', title: 'Welcome bonus added', body: `${fmt(t.amount)} free points were added to start you off.`, to: '/play/transactions' }),
  daily_bonus: (t) => ({ icon: 'gift', tone: 'gold', title: 'Daily bonus claimed', body: `${fmt(t.amount)} points added to your wallet.`, to: '/play/bonus' }),
  admin_credit: (t) => ({ icon: 'plus', tone: 'good', title: 'Points added by admin', body: `${fmt(t.amount)} points${t.reason ? `: ${t.reason}` : ''}.`, to: '/play/transactions' }),
  admin_debit: (t) => ({ icon: 'minus', tone: 'bad', title: 'Points removed by admin', body: `${fmt(t.amount)} points${t.reason ? `: ${t.reason}` : ''}.`, to: '/play/transactions' }),
  withdrawal_hold: (t) => ({ icon: 'wallet', tone: 'info', title: 'Withdrawal request sent', body: `${fmt(t.amount)} points are held while the admin reviews your request.`, to: '/play/wallet' }),
  withdrawal_refund: (t) => ({ icon: 'refresh', tone: 'good', title: 'Withdrawal request rejected', body: `${fmt(t.amount)} points were returned to your balance.`, to: '/play/wallet' }),
  bet_win: (t) => ({ icon: 'trophy', tone: 'good', title: 'You won!', body: `${fmt(t.amount)} points${t.gameId?.gameName ? ` from ${t.gameId.gameName}` : ''}.`, to: '/play/bets?status=won' }),
  bet_refund: (t) => ({ icon: 'refresh', tone: 'info', title: 'Bet refunded', body: `${fmt(t.amount)} points returned${t.gameId?.gameName ? ` (${t.gameId.gameName} was cancelled)` : ''}.`, to: '/play/bets?status=cancelled' }),
};

export function PlayerProvider({ children }) {
  const { user } = useAuth();
  const [wallet, setWallet] = useState(null);
  const [walletError, setWalletError] = useState(null);
  const [feed, setFeed] = useState({ items: [], loading: true });
  const [seenAt, setSeenAt] = useState(() => Number(localStorage.getItem(seenKey(user.id))) || 0);

  const reloadWallet = useCallback(async () => {
    try {
      const data = await api('/wallet');
      setWallet(data);
      setWalletError(null);
      return data;
    } catch (err) {
      setWalletError(err);
      return null;
    }
  }, []);

  const reloadFeed = useCallback(async () => {
    try {
      const [tx, lost, games] = await Promise.all([
        api('/wallet/transactions', { query: { limit: 30 } }),
        api('/bets/me', { query: { status: 'lost', limit: 10 } }),
        api('/games/active'),
      ]);
      const items = [];
      (tx.transactions || []).forEach((t) => {
        const make = TX_NOTICES[t.type];
        if (make) items.push({ id: `tx-${t._id}`, at: t.createdAt, ...make(t) });
      });
      (lost.bets || []).forEach((b) => {
        const r = b.gameId?.result;
        items.push({
          id: `lost-${b._id}`,
          at: b.resultAt || b.createdAt,
          icon: 'target',
          tone: 'muted',
          title: `Result: ${b.gameId?.gameName || 'game'}`,
          body: `Your ${b.betType} bet on ${b.number} didn't win this time${r?.openNumber ? ` (result ${r.openNumber}-${r.closeNumber})` : ''}.`,
          to: '/play/results',
        });
      });
      const now = Date.now();
      (games.games || []).forEach((g) => {
        if (g.status === 'active' && new Date(g.startTime) <= now && new Date(g.closingTime) > now) {
          items.push({
            id: `open-${g._id}`,
            at: g.startTime,
            icon: 'dice',
            tone: 'good',
            title: `${g.gameName} is open`,
            body: 'Betting is open now. Place your prediction before it closes.',
            to: `/play/games/${g._id}`,
          });
        }
      });
      items.sort((a, b) => new Date(b.at) - new Date(a.at));
      setFeed({ items, loading: false });
    } catch {
      setFeed((f) => ({ ...f, loading: false }));
    }
  }, []);

  const refresh = useCallback(() => Promise.all([reloadWallet(), reloadFeed()]), [reloadWallet, reloadFeed]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, POLL_MS);
    return () => clearInterval(t);
  }, [refresh]);

  const markAllRead = useCallback(() => {
    const now = Date.now();
    localStorage.setItem(seenKey(user.id), String(now));
    setSeenAt(now);
  }, [user]);

  const unread = feed.items.filter((n) => new Date(n.at).getTime() > seenAt).length
    + (wallet?.dailyBonus?.available ? 1 : 0);

  const value = useMemo(() => ({
    wallet,
    walletError,
    balance: wallet?.wallet?.balance ?? null,
    reloadWallet,
    notifications: feed.items,
    notificationsLoading: feed.loading,
    seenAt,
    unread,
    markAllRead,
    refresh,
  }), [wallet, walletError, reloadWallet, feed, seenAt, unread, markAllRead, refresh]);

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export const usePlayer = () => useContext(PlayerContext);
