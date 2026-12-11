import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useApi } from '../../hooks';
import { Alert, DataTable } from '../../components/ui';
import { BarList, ColumnChart, LineChart } from '../../components/charts';
import {
  BET_TYPE_LABELS, fmt, fmtCompact, fmtDay, fmtPercent,
} from '../../format';
import {
  AdminPage, ExportButton, GAME_TAG, Kpi, Loading, Panel, RangeControl, StackedColumns, Tabs,
  downloadCsv, rangeLabel, rangeQuery,
} from '../ui';

const STAKE_SERIES = [{ key: 'staked', label: 'Staked', color: 'var(--series-1)' }, { key: 'paidOut', label: 'Won back', color: 'var(--series-2)' }];
const POINT_SERIES = [{ key: 'issued', label: 'Issued', color: 'var(--series-1)' }, { key: 'removed', label: 'Removed', color: 'var(--series-2)' }];
const REPORT_FIELDS = [
  { key: 'active', label: 'Active users' }, { key: 'new', label: 'New registrations' }, { key: 'returning', label: 'Returning users' },
  { key: 'bettors', label: 'Players predicting' }, { key: 'bets', label: 'Predictions' }, { key: 'staked', label: 'Points staked' },
  { key: 'paidOut', label: 'Points won' }, { key: 'issued', label: 'Points issued' }, { key: 'removed', label: 'Points removed' },
];
const SUMMABLE = ['new', 'bets', 'staked', 'paidOut', 'issued', 'removed'];

const weekStart = (iso) => { const d = new Date(`${iso}T00:00:00Z`); const dow = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - dow); return d.toISOString().slice(0, 10); };
const periodOf = (iso, g) => (g === 'day' ? iso : g === 'week' ? weekStart(iso) : iso.slice(0, 7));
const periodLabel = (p, g) => (g === 'day' ? fmtDay(p) : g === 'week' ? `Week of ${fmtDay(p)}` : new Date(`${p}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }));

// Day rows merged from analytics + engagement, rolled up by day/week/month.
// Active-user counts are summed per day for weeks/months, so the report shows "active user-days";
// distinct weekly users come from the engagement weekly rollup.
function buildReport(a, e, g) {
  const eng = new Map((e?.daily || []).map((d) => [d.date, d]));
  const rows = new Map();
  a.daily.forEach((d) => {
    const x = eng.get(d.date) || { active: 0, new: 0, returning: 0 };
    const key = periodOf(d.date, g);
    const r = rows.get(key) || { period: key, days: 0, active: 0, new: 0, returning: 0, bettors: 0, bets: 0, staked: 0, paidOut: 0, issued: 0, removed: 0 };
    r.days += 1;
    r.active += x.active; r.new += d.newUsers; r.returning += x.returning; r.bettors += d.bettors;
    SUMMABLE.filter((k) => k !== 'new').forEach((k) => { r[k] += d[k]; });
    rows.set(key, r);
  });
  return [...rows.values()];
}

export default function AdminAnalytics() {
  const [range, setRange] = useState({ days: 30 });
  const [gran, setGran] = useState('day');
  const q = rangeQuery(range);
  const key = JSON.stringify(range);
  const an = useApi(() => api('/admin/analytics', { query: q }), [key]);
  const en = useApi(() => api('/admin/engagement', { query: q }), [key]);
  const a = an.data?.analytics;
  const e = en.data?.engagement;
  const report = useMemo(() => (a ? buildReport(a, e, gran) : []), [a, e, gran]);
  const stamp = range.from ? `${range.from}_to_${range.to}` : `last-${range.days}-days`;
  const sumLabel = gran === 'day' ? '' : ' (sum of days)';

  const exportReport = () => downloadCsv(`report-${gran}-${stamp}.csv`, [
    { label: gran === 'day' ? 'Date' : gran === 'week' ? 'Week starting' : 'Month', key: 'period' },
    ...REPORT_FIELDS.map((f) => ({ label: f.label + (['active', 'returning', 'bettors'].includes(f.key) ? sumLabel : ''), key: f.key })),
  ], report);

  return (
    <AdminPage
      icon="chart"
      title="Analytics & Reports"
      subtitle={`Engagement, game popularity and the points economy for the ${rangeLabel(range)}.`}
      actions={<RangeControl value={range} onChange={setRange} />}
    >
      <Alert error={an.error || en.error} />
      {!a && an.loading && <Loading label="Loading analytics…" />}
      {a && (
        <div className={`stack ${an.loading || en.loading ? 'loading-fade' : ''}`}>
          <div className="kpis">
            <Kpi icon="users" label="Active users" value={fmt(e?.totalActiveInRange ?? 0)} note={`${fmt(e?.newActiveInRange ?? 0)} on their first day`} />
            <Kpi icon="sun" label="Avg daily active" value={fmt(Math.round(e?.avgDau || 0))} note={`DAU/MAU ${fmtPercent(e?.stickiness || 0)}`} />
            <Kpi icon="user" tone="violet" label="New registrations" value={fmt(a.summary.users.newInRange)} />
            <Kpi icon="ticket" label="Predictions" value={fmtCompact(a.summary.bets.count)} note={`${fmt(a.summary.users.activePlayersInRange)} players`} />
            <Kpi icon="coins" tone="gold" label="Points staked" value={fmtCompact(a.summary.bets.staked)} note={`${fmtCompact(a.summary.bets.paidOut)} won back`} />
            <Kpi icon="gift" tone="gold" label="Points issued" value={fmtCompact(a.summary.points.issued)} note={`${fmtCompact(a.summary.points.removed)} removed`} />
          </div>

          <div className="agrid-21">
            <Panel
              icon="users"
              title="New vs returning users"
              subtitle="Daily active users"
              table={e && { columns: [{ key: 'date', label: 'Date', render: (r) => fmtDay(r.date) }, { key: 'new', label: 'New', align: 'right' }, { key: 'returning', label: 'Returning', align: 'right' }, { key: 'active', label: 'Total', align: 'right' }], rows: e.daily }}
            >
              {e && e.daily.every((d) => !d.active) ? <div className="empty">No user activity recorded in this range.</div> : e ? <StackedColumns data={e.daily} xKey="date" series={[{ key: 'returning', label: 'Returning' }, { key: 'new', label: 'New' }]} ariaLabel="New and returning daily active users" /> : <Loading />}
            </Panel>
            <Panel icon="refresh" title="Retention" subtitle={e ? `Users who registered in range (${fmt(e.cohortSize)}) and came back on day N` : ''} flush>
              {e ? (
                <DataTable
                  rowKey={(r) => r.day}
                  rows={e.retention}
                  columns={[
                    { key: 'day', label: 'Day', render: (r) => <strong>Day {r.day}</strong> },
                    { key: 'eligible', label: 'Eligible', align: 'right', render: (r) => fmt(r.eligible) },
                    { key: 'retained', label: 'Returned', align: 'right', render: (r) => fmt(r.retained) },
                    { key: 'rate', label: 'Rate', align: 'right', render: (r) => (r.rate === null ? '—' : <strong>{fmtPercent(r.rate)}</strong>) },
                  ]}
                />
              ) : <Loading />}
              {e && <p className="small muted" style={{ padding: '0 16px 12px' }}>“Eligible” counts only users old enough to have reached that day. WAU {fmt(e.wau)} · MAU {fmt(e.mau)}.</p>}
            </Panel>
          </div>

          <div className="agrid-2">
            <Panel icon="calendar" title="Weekly active users" subtitle="Distinct users per 7-day block in range" table={e && { columns: [{ key: 'weekStart', label: 'Week', render: (r) => `${fmtDay(r.weekStart)} – ${fmtDay(r.weekEnd)}` }, { key: 'active', label: 'Active', align: 'right' }], rows: e.weekly }}>
              {e ? <ColumnChart data={e.weekly} xKey="weekStart" valueKey="active" valueLabel="active users" formatX={fmtDay} ariaLabel="Weekly active users" /> : <Loading />}
            </Panel>
            <Panel icon="target" title="Activity trend" subtitle="Predictions placed per day" table={{ columns: [{ key: 'date', label: 'Date', render: (r) => fmtDay(r.date) }, { key: 'bets', label: 'Predictions', align: 'right' }, { key: 'bettors', label: 'Players', align: 'right' }], rows: a.daily }}>
              <ColumnChart data={a.daily} xKey="date" valueKey="bets" valueLabel="predictions" formatX={fmtDay} ariaLabel="Predictions per day" />
            </Panel>
          </div>

          <div className="agrid-2">
            <Panel icon="coins" title="Points staked and won back" subtitle="Per day, by prediction date" table={{ columns: [{ key: 'date', label: 'Date', render: (r) => fmtDay(r.date) }, { key: 'staked', label: 'Staked', align: 'right', render: (r) => fmt(r.staked) }, { key: 'paidOut', label: 'Won back', align: 'right', render: (r) => fmt(r.paidOut) }], rows: a.daily }}>
              <LineChart data={a.daily} xKey="date" series={STAKE_SERIES} formatX={fmtDay} ariaLabel="Points staked and won per day" />
            </Panel>
            <Panel icon="gift" title="Points issued and removed" subtitle="Issued: bonuses, promotions, grants. Removed: admin removals." table={{ columns: [{ key: 'date', label: 'Date', render: (r) => fmtDay(r.date) }, { key: 'issued', label: 'Issued', align: 'right', render: (r) => fmt(r.issued) }, { key: 'removed', label: 'Removed', align: 'right', render: (r) => fmt(r.removed) }], rows: a.daily }}>
              <LineChart data={a.daily} xKey="date" series={POINT_SERIES} formatX={fmtDay} ariaLabel="Points issued and removed per day" />
            </Panel>
          </div>

          <div className="agrid-12">
            <Panel
              icon="chart"
              title="Prediction categories"
              subtitle="Points staked by type"
              table={{
                columns: [
                  { key: 'betType', label: 'Type', render: (r) => BET_TYPE_LABELS[r.betType] || r.betType },
                  { key: 'bets', label: 'Predictions', align: 'right', render: (r) => fmt(r.bets) },
                  { key: 'staked', label: 'Staked', align: 'right', render: (r) => fmt(r.staked) },
                  { key: 'won', label: 'Won / settled', align: 'right', render: (r) => `${fmt(r.won)} / ${fmt(r.settled)}` },
                ],
                rows: a.betTypes,
              }}
            >
              <BarList rows={a.betTypes} labelKey="betType" valueKey="staked" valueLabel="points" formatLabel={(t) => BET_TYPE_LABELS[t] || t} />
            </Panel>
            <Panel
              icon="dice"
              title="Game popularity"
              subtitle="Top 10 games by points staked in range"
              flush
              actions={<ExportButton disabled={!a.topGames.length} onClick={() => downloadCsv(`top-games-${stamp}.csv`, [{ label: 'Game', key: 'gameName' }, { label: 'Status', key: 'status' }, { label: 'Predictions', key: 'bets' }, { label: 'Points staked', key: 'staked' }, { label: 'Points won', key: 'paidOut' }], a.topGames)} />}
            >
              <DataTable
                rows={a.topGames}
                rowKey={(r) => r.gameId}
                empty="No predictions in this range."
                columns={[
                  { key: 'gameName', label: 'Game', render: (r) => <Link to={`/admin/games/${r.gameId}`}>{r.gameName || 'Deleted game'}</Link> },
                  { key: 'status', label: 'Status', render: (r) => GAME_TAG[r.status] || '—' },
                  { key: 'bets', label: 'Predictions', align: 'right', render: (r) => fmt(r.bets) },
                  { key: 'staked', label: 'Staked', align: 'right', render: (r) => fmt(r.staked) },
                  { key: 'paidOut', label: 'Won', align: 'right', render: (r) => fmt(r.paidOut) },
                ]}
              />
            </Panel>
          </div>

          <Panel
            icon="trophy"
            title="Most engaged players"
            subtitle="By points staked in range"
            flush
            actions={<ExportButton disabled={!a.topPlayers.length} onClick={() => downloadCsv(`top-players-${stamp}.csv`, [{ label: 'Player', key: 'name' }, { label: 'Username', key: 'username' }, { label: 'Predictions', key: 'bets' }, { label: 'Points staked', key: 'staked' }, { label: 'Points won', key: 'paidOut' }, { label: 'Balance', key: 'balance' }], a.topPlayers)} />}
          >
            <DataTable
              rows={a.topPlayers}
              rowKey={(r) => r.userId}
              empty="No predictions in this range."
              columns={[
                { key: 'name', label: 'Player', render: (r) => <Link to={`/admin/users/${r.userId}`}>{r.name || 'Deleted user'}</Link> },
                { key: 'bets', label: 'Predictions', align: 'right', render: (r) => fmt(r.bets) },
                { key: 'staked', label: 'Staked', align: 'right', render: (r) => fmt(r.staked) },
                { key: 'paidOut', label: 'Won', align: 'right', render: (r) => fmt(r.paidOut) },
                { key: 'balance', label: 'Balance', align: 'right', render: (r) => fmt(r.balance) },
              ]}
            />
          </Panel>

          <Panel
            icon="list"
            title="Report"
            subtitle={gran === 'day' ? 'One row per day' : `Rolled up by ${gran}. Active, returning and predicting players are summed per day (user-days).`}
            flush
            actions={(
              <>
                <Tabs value={gran} onChange={setGran} tabs={[{ value: 'day', label: 'Daily' }, { value: 'week', label: 'Weekly' }, { value: 'month', label: 'Monthly' }]} />
                <ExportButton onClick={exportReport} disabled={!report.length} />
              </>
            )}
          >
            <div className="report-scroll">
            <DataTable
              rowKey={(r) => r.period}
              rows={[...report].reverse()}
              columns={[
                { key: 'period', label: gran === 'day' ? 'Date' : gran === 'week' ? 'Week' : 'Month', render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{periodLabel(r.period, gran)}</span> },
                ...REPORT_FIELDS.map((f) => ({ key: f.key, label: f.label, align: 'right', render: (r) => fmt(r[f.key]) })),
              ]}
            />
            </div>
          </Panel>
        </div>
      )}
    </AdminPage>
  );
}
