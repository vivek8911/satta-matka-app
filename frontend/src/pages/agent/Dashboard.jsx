import { SITE_URL, api } from '../../api';
import { useApi } from '../../hooks';
import {
  Alert, BetStatus, Card, DataTable, PageHeader, StatTile, UserStatus,
} from '../../components/ui';
import { BET_TYPE_LABELS, fmt, fmtDate, fmtDateTime } from '../../format';

export default function AgentDashboard() {
  const { data, error } = useApi(() => api('/agent/dashboard'), []);
  if (error) return <Alert error={error} />;
  if (!data) return <div className="empty">Loading…</div>;

  const signupLink = `${SITE_URL}/register?agent=${data.agent.id}`;

  return (
    <div className="stack">
      <PageHeader title={`Welcome, ${data.agent.name}`} subtitle="Players who register with your agent ID appear here." />
      <div className="tiles">
        <StatTile label="Players" value={fmt(data.stats.totalPlayers)} />
        <StatTile label="Bets by your players" value={fmt(data.stats.totalBets)} />
        <StatTile label="Points staked" value={fmt(data.stats.totalAmount)} />
        <StatTile label="Points won" value={fmt(data.stats.totalWinnings)} />
      </div>

      <Card title="Invite players" subtitle="Share your agent ID or sign-up link.">
        <div className="stack">
          <div className="row"><span className="muted">Agent ID</span><code>{data.agent.id}</code></div>
          <div className="row">
            <input readOnly value={signupLink} style={{ flex: 1, minWidth: 240 }} aria-label="Sign-up link" onFocus={(e) => e.target.select()} />
            <button type="button" onClick={() => navigator.clipboard?.writeText(signupLink)}>Copy link</button>
          </div>
        </div>
      </Card>

      <Card title="Your players">
        <DataTable
          rows={data.players}
          empty="No players yet."
          columns={[
            { key: 'name', label: 'Name' },
            { key: 'username', label: 'Username', render: (p) => p.username || '—' },
            { key: 'status', label: 'Status', render: (p) => <UserStatus user={p} /> },
            { key: 'balance', label: 'Balance', align: 'right', render: (p) => fmt(p.wallet?.balance) },
            { key: 'createdAt', label: 'Joined', render: (p) => fmtDate(p.createdAt) },
          ]}
        />
      </Card>

      <Card title="Recent bets by your players">
        <DataTable
          rows={data.recentBets}
          empty="No bets yet."
          columns={[
            { key: 'createdAt', label: 'When', render: (b) => fmtDateTime(b.createdAt) },
            { key: 'player', label: 'Player', render: (b) => b.playerId?.name || '—' },
            { key: 'game', label: 'Game', render: (b) => b.gameId?.gameName || '—' },
            { key: 'betType', label: 'Type', render: (b) => BET_TYPE_LABELS[b.betType] },
            { key: 'number', label: 'Number' },
            { key: 'amount', label: 'Stake', align: 'right', render: (b) => fmt(b.amount) },
            { key: 'status', label: 'Status', render: (b) => <BetStatus status={b.status} /> },
          ]}
        />
      </Card>
    </div>
  );
}
