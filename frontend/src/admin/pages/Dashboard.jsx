import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useApi } from '../../hooks';
import { useAuth } from '../../auth';
import { Alert, DataTable, Points } from '../../components/ui';
import { BarList, ColumnChart } from '../../components/charts';
import Icon from '../../components/icons';
import {
  BET_TYPE_LABELS, TX_LABELS, fmt, fmtAgo, fmtCompact, fmtDateTime, fmtDay, fmtPercent,
} from '../../format';
import { useAdmin } from '../AdminLayout';
import {
  AdminPage, CAT, Donut, GAME_TAG, Kpi, Loading, Panel, RangeControl, StackedColumns,
  UserCell, prevRangeQuery, rangeLabel, rangeQuery,
} from '../ui';

const ISSUE_ROWS = [
  { type: 'signup_bonus', label: 'Registration bonus' },
  { type: 'daily_bonus', label: 'Daily bonus' },
  { type: 'promo_bonus', label: 'Promotions' },
  { type: 'admin_credit', label: 'Admin grants' },
];
const FEED_ICON = { signup: 'user', result: 'target', admin: 'shield', win: 'trophy' };
const dayCols = (cols) => [{ key: 'date', label: 'Date', render: (r) => fmtDay(r.date) }, ...cols.map((c) => ({ align: 'right', render: (r) => fmt(r[c.key]), ...c }))];

export default function AdminDashboard() {
  const { user } = useAuth();
  const { system } = useAdmin();
  const [range, setRange] = useState({ days: 30 });
  const q = rangeQuery(range);
  const key = JSON.stringify(range);

  const cur = useApi(() => api('/admin/analytics', { query: q }), [key]);
  const prev = useApi(() => api('/admin/analytics', { query: prevRangeQuery(range) }), [key]);
  const eng = useApi(() => api('/admin/engagement', { query: q }), [key]);
  const prevEng = useApi(() => api('/admin/engagement', { query: prevRangeQuery(range) }), [key]);
  const live = useApi(() => api('/admin/games', { query: { status: 'active', limit: 6 } }), []);
  const feed = useApi(() => api('/admin/activity', { query: { limit: 12 } }), []);
  const ledger = useApi(() => api('/admin/transactions', { query: { limit: 7 } }), []);

  const a = cur.data?.analytics;
  const p = prev.data?.analytics;
  const e = eng.data?.engagement;
  const pe = prevEng.data?.engagement;
  const games = a?.summary.games || {};
  const totalGames = Object.values(games).reduce((s, n) => s + n, 0);
  const issueRows = ISSUE_ROWS.map((r, i) => ({ label: r.label, value: a?.ledger.find((x) => x.type === r.type)?.amount || 0, color: CAT[i] }));
  const delta = (c, pv) => (pv === undefined ? undefined : { current: c, previous: pv });

  return (
    <AdminPage
      icon="home"
      title="Dashboard Overview"
      subtitle={`Welcome back, ${user.name.split(' ')[0]}. Activity for the ${rangeLabel(range)}. All figures are virtual points with no cash value.`}
      actions={<RangeControl value={range} onChange={setRange} />}
    >
      <Alert error={cur.error || eng.error} />
      {!a && cur.loading && <Loading label="Loading dashboard…" />}

      {a && (
        <div className={`stack ${cur.loading || eng.loading ? 'loading-fade' : ''}`}>
          <div className="kpis">
            <Kpi icon="users" label="Total players" value={fmt(a.summary.users.players)} note={`${fmt(a.summary.users.agents)} agents · ${fmt(a.summary.users.blocked)} blocked`} />
            <Kpi icon="bolt" tone="good" label="Active users" value={fmt(e?.totalActiveInRange ?? 0)} delta={delta(e?.totalActiveInRange ?? 0, pe?.totalActiveInRange)} note="signed in during range" spark={e?.daily.map((d) => d.active)} />
            <Kpi icon="user" tone="violet" label="New registrations" value={fmt(a.summary.users.newInRange)} delta={delta(a.summary.users.newInRange, p?.summary.users.newInRange)} spark={a.daily.map((d) => d.newUsers)} />
            <Kpi icon="dice" tone="info" label="Games" value={fmt(totalGames)} note={`${fmt(games.active || 0)} active · ${fmt(games.result_declared || 0)} completed`} />
            <Kpi icon="coins" tone="gold" label="Points distributed" value={fmtCompact(a.summary.points.issued)} delta={delta(a.summary.points.issued, p?.summary.points.issued)} spark={a.daily.map((d) => d.issued)} sparkColor="var(--cat-2)" />
            <Kpi icon="wallet" tone="gold" label="Points in circulation" value={fmtCompact(a.summary.points.inCirculation)} note={`held by ${fmt(a.summary.points.holders)} users`} />
          </div>
          <div className="kpis">
            <Kpi icon="sun" label="Daily active (today)" value={fmt(e?.dau ?? 0)} note={`avg ${fmt(Math.round(e?.avgDau || 0))} per day`} />
            <Kpi icon="calendar" label="Weekly active" value={fmt(e?.wau ?? 0)} note="last 7 days" />
            <Kpi icon="calendar" label="Monthly active" value={fmt(e?.mau ?? 0)} note={`stickiness ${fmtPercent(e?.stickiness || 0)}`} />
            <Kpi icon="ticket" tone="violet" label="Predictions placed" value={fmtCompact(a.summary.bets.count)} delta={delta(a.summary.bets.count, p?.summary.bets.count)} spark={a.daily.map((d) => d.bets)} />
            <Kpi icon="target" label="Players who predicted" value={fmt(a.summary.users.activePlayersInRange)} delta={delta(a.summary.users.activePlayersInRange, p?.summary.users.activePlayersInRange)} />
            <Kpi icon="trophy" tone="good" label="Winning predictions" value={fmtPercent(a.summary.bets.winRate)} note={`${fmt(a.summary.bets.won)} of ${fmt(a.summary.bets.settled)} settled`} />
          </div>

          <div className="agrid-21">
            <Panel
              icon="users"
              title="Daily active users"
              subtitle="Users who opened the app each day, split by first day vs returning"
              table={e && { columns: dayCols([{ key: 'active', label: 'Active' }, { key: 'new', label: 'New' }, { key: 'returning', label: 'Returning' }]), rows: e.daily }}
            >
              {e && e.daily.every((d) => !d.active) ? <div className="empty">No players or agents have used the app in this range yet. Activity is recorded each time someone opens the app.</div> : e ? <StackedColumns data={e.daily} xKey="date" series={[{ key: 'returning', label: 'Returning' }, { key: 'new', label: 'New' }]} ariaLabel="Daily active users, new and returning" /> : <Loading />}
            </Panel>
            <Panel
              icon="coins"
              title="Points distribution"
              subtitle="Free points issued in range, by source"
              table={{ columns: [{ key: 'label', label: 'Source' }, { key: 'value', label: 'Points', align: 'right', render: (r) => fmt(r.value) }], rows: issueRows }}
            >
              <Donut rows={issueRows} centerLabel="points issued" centerValue={fmtCompact(a.summary.points.issued)} size={160} />
            </Panel>
          </div>

          <div className="agrid-3">
            <Panel icon="user" title="New registrations" subtitle="Players and agents per day" table={{ columns: dayCols([{ key: 'newUsers', label: 'New users' }]), rows: a.daily }}>
              <ColumnChart data={a.daily} xKey="date" valueKey="newUsers" valueLabel="new users" formatX={fmtDay} ariaLabel="New registrations per day" />
            </Panel>
            <Panel icon="target" title="Game participation" subtitle="Players who placed a prediction each day" table={{ columns: dayCols([{ key: 'bettors', label: 'Players' }, { key: 'bets', label: 'Predictions' }]), rows: a.daily }}>
              <ColumnChart data={a.daily} xKey="date" valueKey="bettors" valueLabel="players" formatX={fmtDay} ariaLabel="Players participating per day" />
            </Panel>
            <Panel
              icon="chart"
              title="Prediction types"
              subtitle="Points staked by category in range"
              table={{
                columns: [
                  { key: 'betType', label: 'Type', render: (r) => BET_TYPE_LABELS[r.betType] || r.betType },
                  { key: 'bets', label: 'Predictions', align: 'right', render: (r) => fmt(r.bets) },
                  { key: 'staked', label: 'Staked', align: 'right', render: (r) => fmt(r.staked) },
                ],
                rows: a.betTypes,
              }}
            >
              <BarList rows={a.betTypes} labelKey="betType" valueKey="staked" valueLabel="points" formatLabel={(t) => BET_TYPE_LABELS[t] || t} />
            </Panel>
          </div>

          <div className="agrid-21">
            <Panel icon="dice" title="Live games" subtitle="Open for predictions now" flush actions={<Link to="/admin/games" className="small">All games</Link>}>
              <DataTable
                rows={live.data?.games}
                empty={live.loading ? 'Loading…' : 'No active games. Create one from Quick Actions.'}
                columns={[
                  { key: 'gameName', label: 'Game', render: (g) => <Link to={`/admin/games/${g._id}`} className="strong">{g.gameName}</Link> },
                  { key: 'status', label: 'Status', render: (g) => GAME_TAG[g.status] },
                  { key: 'closes', label: 'Closes', render: (g) => <span className="small">{fmtDateTime(g.closingTime)}</span> },
                  { key: 'players', label: 'Players', align: 'right', render: (g) => fmt(g.stats.players) },
                  { key: 'staked', label: 'Staked', align: 'right', render: (g) => fmt(g.stats.staked) },
                ]}
              />
            </Panel>
            <Panel icon="shield" title="System status" flush actions={<span className="small muted">v{system?.version || '–'}</span>}>
              {!system ? <Loading label="Checking…" /> : (
                <div className="checks">
                  {system.checks.map((c) => (
                    <div className="check" key={c.key}>
                      <Icon name={c.ok ? 'check' : 'info'} size={18} className={c.ok ? 'ok' : 'no'} />
                      <span><strong>{c.label}</strong><br /><span className="small muted">{c.detail}</span></span>
                      <span className={`tag ${c.ok ? 'good' : 'bad'}`}>{c.ok ? 'OK' : 'Check'}</span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          </div>

          <div className="agrid-2">
            <Panel icon="history" title="Recent activity" flush actions={<Link to="/admin/audit" className="small">Audit log</Link>}>
              <Alert error={feed.error} />
              {!feed.data ? <Loading /> : feed.data.items.length === 0 ? <div className="empty">No activity yet.</div> : (
                <div className="feed">
                  {feed.data.items.map((it, i) => (
                    <div className="feed-item" key={`${it.kind}-${i}`}>
                      <span className={`ficon ${it.kind}`}><Icon name={FEED_ICON[it.kind] || 'info'} size={16} /></span>
                      <span className="ellipsis" title={it.text}>
                        {it.userId ? <Link to={`/admin/users/${it.userId}`}>{it.text}</Link> : it.gameId ? <Link to={`/admin/games/${it.gameId}`}>{it.text}</Link> : it.text}
                      </span>
                      <time dateTime={it.at} title={fmtDateTime(it.at)}>{fmtAgo(it.at)}</time>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
            <Panel icon="coins" title="Latest points movements" flush actions={<Link to="/admin/points?tab=ledger" className="small">Full ledger</Link>}>
              <DataTable
                rows={ledger.data?.transactions}
                empty={ledger.loading ? 'Loading…' : 'No points activity yet.'}
                columns={[
                  { key: 'user', label: 'User', render: (t) => <UserCell user={t.userId} sub={TX_LABELS[t.type] || t.type} /> },
                  { key: 'when', label: 'When', render: (t) => <span className="small muted">{fmtAgo(t.createdAt)}</span> },
                  { key: 'amount', label: 'Points', align: 'right', render: (t) => <Points value={t.amount} direction={t.direction} /> },
                ]}
              />
            </Panel>
          </div>
        </div>
      )}
    </AdminPage>
  );
}
