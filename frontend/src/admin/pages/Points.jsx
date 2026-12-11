import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useApi } from '../../hooks';
import { Alert, DataTable } from '../../components/ui';
import { ColumnChart } from '../../components/charts';
import { TX_LABELS, fmt, fmtCompact, fmtDateTime } from '../../format';
import { useAdmin } from '../AdminLayout';
import {
  AdminPage, CAT, Donut, Kpi, Loading, Panel, Tabs, UserCell,
} from '../ui';
import LedgerView from './Ledger';

const DAY_OPTIONS = [7, 30, 90, 365];
const ALERT_LABEL = {
  large_win: 'Large win', rapid_betting: 'Rapid predictions', high_win_rate: 'High win rate', large_adjustment: 'Large adjustment',
};

function BonusConfig() {
  const { settings } = useAdmin();
  if (!settings) return <Loading />;
  const p = settings.points;
  const rows = [
    ['Registration bonus', p.signupBonusEnabled ? `${fmt(p.signupBonus)} points` : 'Off'],
    ['Daily bonus', p.dailyBonusEnabled ? `${fmt(p.dailyBonus)} points / ${p.dailyBonusIntervalHours} h` : 'Off'],
    ['Promotions', p.promotionsEnabled ? `up to ${fmt(p.maxPromotionPerUser)} per user` : 'Off'],
    ['Manual adjustments', `${fmt(p.minAdjustment)}–${fmt(p.maxAdjustment)} · deductions ${p.allowDeductions ? 'on' : 'off'}`],
  ];
  return (
    <div className="stack">
      <dl className="dl">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p className="small muted">Logging in never adds points.</p>
      <div className="toolbar"><Link to="/admin/wallet-settings" className="btn small primary">Open Wallet Settings</Link><Link to="/admin/adjustments" className="btn small">Adjust a user's points</Link></div>
    </div>
  );
}

function Overview() {
  const [days, setDays] = useState(30);
  const { data, error, loading } = useApi(() => api('/admin/points/overview', { query: { days } }), [days]);
  if (error && !data) return <Alert error={error} />;
  if (!data) return <Loading label="Loading points overview…" />;
  const r = data.range;
  const c = data.circulation;
  const flowRows = [
    { label: 'Issued (bonuses, promotions, grants)', allTime: data.allTime.issued, range: r.issued },
    { label: 'Staked on predictions', allTime: data.allTime.staked, range: r.staked },
    { label: 'Won from predictions', allTime: data.allTime.won, range: r.won },
    { label: 'Refunded (cancelled games)', allTime: data.allTime.refunded, range: r.refunded },
    { label: 'Removed by admins / players', allTime: data.allTime.removed, range: r.removed },
  ];
  const consumed = r.staked - r.refunded - r.won;
  const sourceRows = ['signup_bonus', 'daily_bonus', 'promo_bonus', 'admin_credit'].map((t, i) => ({ label: TX_LABELS[t], value: r.byType[t]?.amount || 0, color: CAT[i] }));
  return (
    <div className={`stack ${loading ? 'loading-fade' : ''}`}>
      <div className="toolbar">
        <div className="segmented sm" role="group" aria-label="Range">
          {DAY_OPTIONS.map((d) => <button key={d} type="button" className={d === days ? 'selected' : ''} aria-pressed={d === days} onClick={() => setDays(d)}>{d === 365 ? '1Y' : `${d}D`}</button>)}
        </div>
        <span className="small muted">Points are virtual, non-transferable and have no cash value.</span>
      </div>
      <div className="kpis">
        <Kpi icon="gift" tone="gold" label="Points issued" value={fmtCompact(r.issued)} note={`last ${days} days`} />
        <Kpi icon="ticket" label="Points staked" value={fmtCompact(r.staked)} note={`${fmtCompact(r.won)} won back`} />
        <Kpi icon="trendDown" tone="info" label="Net consumed by games" value={fmtCompact(consumed)} note={consumed < 0 ? 'negative: players won more than they staked' : 'staked − refunded − won'} />
        <Kpi icon="wallet" tone="gold" label="In circulation" value={fmtCompact(c.total)} note={`${fmt(c.holders)} of ${fmt(c.users)} users hold points`} />
        <Kpi icon="star" label="Largest balance" value={fmtCompact(c.max || 0)} note={`avg ${fmt(c.users ? Math.round(c.total / c.users) : 0)}`} />
      </div>
      <div className="agrid-21">
        <Panel icon="coins" title="Issued vs consumed" subtitle={`Points flows, last ${days} days and all time`} flush>
          <DataTable
            rowKey={(x) => x.label}
            rows={flowRows}
            columns={[
              { key: 'label', label: 'Flow' },
              { key: 'range', label: `Last ${days} days`, align: 'right', render: (x) => fmt(x.range) },
              { key: 'allTime', label: 'All time', align: 'right', render: (x) => fmt(x.allTime) },
            ]}
          />
        </Panel>
        <Panel icon="gift" title="Where free points came from" subtitle={`Last ${days} days`} table={{ columns: [{ key: 'label', label: 'Source' }, { key: 'value', label: 'Points', align: 'right', render: (x) => fmt(x.value) }], rows: sourceRows }}>
          <Donut rows={sourceRows} centerLabel="issued" centerValue={fmtCompact(r.issued)} size={150} />
        </Panel>
      </div>
      <div className="agrid-21">
        <Panel
          icon="chart"
          title="Balance distribution"
          subtitle="Players and agents by current balance"
          table={{ columns: [{ key: 'label', label: 'Balance (points)' }, { key: 'users', label: 'Users', align: 'right', render: (x) => fmt(x.users) }, { key: 'points', label: 'Points held', align: 'right', render: (x) => fmt(x.points) }], rows: data.balanceBuckets }}
        >
          <ColumnChart data={data.balanceBuckets} xKey="label" valueKey="users" valueLabel="users" formatX={(l) => l} ariaLabel="Users by balance range" />
        </Panel>
        <Panel icon="gear" title="Wallet configuration" subtitle="How users can receive points">
          <BonusConfig />
        </Panel>
      </div>
      <Panel icon="trophy" title="Highest balances" flush>
        <DataTable
          rows={data.topBalances}
          empty="No users yet."
          columns={[
            { key: 'user', label: 'User', render: (u) => <UserCell user={u} sub={u.email} /> },
            { key: 'role', label: 'Role', render: (u) => <span className="small">{u.role}</span> },
            { key: 'status', label: 'Status', render: (u) => (u.isBlocked ? <span className="tag bad">Blocked</span> : <span className="tag good">Active</span>) },
            { key: 'winnings', label: 'Total won', align: 'right', render: (u) => fmt(u.wallet?.winnings || 0) },
            { key: 'balance', label: 'Balance', align: 'right', render: (u) => <strong>{fmt(u.wallet?.balance || 0)}</strong> },
          ]}
        />
      </Panel>
    </div>
  );
}

function Alerts() {
  const { reloadAlerts } = useAdmin();
  const [days, setDays] = useState(7);
  const { data, error, loading } = useApi(() => api('/admin/points/alerts', { query: { days } }), [days]);
  useEffect(() => { reloadAlerts(); }, [reloadAlerts]);
  return (
    <Panel
      flush
      icon="bell"
      title="Unusual activity"
      subtitle={data ? `Thresholds: wins ≥ ${fmt(data.thresholds.largeWinPoints)} pts · ≥ ${data.thresholds.rapidBetsPerHour} predictions/hour · win rate ≥ ${Math.round(data.thresholds.highWinRate * 100)}% over ${data.thresholds.highWinRateMinBets}+ · adjustments ≥ ${fmt(data.thresholds.largeAdjustmentPoints)} pts` : 'Rules that flag point activity worth a look'}
      actions={(
        <>
          <select aria-label="Days" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[1, 7, 30, 90].map((d) => <option key={d} value={d}>Last {d} day{d > 1 ? 's' : ''}</option>)}
          </select>
          <Link to="/admin/settings#alerts" className="small">Change thresholds</Link>
        </>
      )}
    >
      <Alert error={error} />
      <div className={loading ? 'loading-fade' : ''}>
        <DataTable
          rows={data?.alerts}
          rowKey={(a, i) => `${a.kind}-${a.user?._id}-${i}`}
          empty={loading ? 'Checking…' : 'Nothing unusual in this period.'}
          columns={[
            { key: 'sev', label: 'Severity', render: (a) => <span className={`tag ${a.severity === 'high' ? 'bad' : a.severity === 'medium' ? 'warn' : 'info'}`}>{a.severity}</span> },
            { key: 'kind', label: 'Rule', render: (a) => <strong>{ALERT_LABEL[a.kind] || a.kind}</strong> },
            { key: 'user', label: 'User', render: (a) => <UserCell user={a.user} /> },
            { key: 'message', label: 'Details', render: (a) => <span className="small">{a.message}</span> },
            { key: 'points', label: 'Points', align: 'right', render: (a) => fmt(a.points) },
            { key: 'at', label: 'When', render: (a) => <span className="small">{a.at ? fmtDateTime(a.at) : `last ${days}d`}</span> },
            { key: 'go', label: '', render: (a) => a.user?._id && <Link className="btn small" to={`/admin/points?tab=ledger&userId=${a.user._id}`}>Ledger</Link> },
          ]}
        />
      </div>
    </Panel>
  );
}

export default function AdminPoints() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'overview';
  const setTab = (t) => setParams(t === 'overview' ? {} : { tab: t });
  return (
    <AdminPage
      icon="coins"
      title="Wallet & Points"
      subtitle="Points economy, balances and the full ledger. Points are virtual, non-transferable and have no cash value."
      actions={<><Link to="/admin/adjustments" className="btn primary">Adjust points</Link><Link to="/admin/promotions?new=1" className="btn">Run a promotion</Link></>}
    >
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'overview', label: 'Overview' }, { value: 'alerts', label: 'Unusual activity' }, { value: 'ledger', label: 'Ledger' }]} />
      {tab === 'overview' && <Overview />}
      {tab === 'alerts' && <Alerts />}
      {tab === 'ledger' && <LedgerView />}
    </AdminPage>
  );
}
