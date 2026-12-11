import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../../api';
import { useApi } from '../../hooks';
import { Alert, DataTable, Points } from '../../components/ui';
import { TX_LABELS, fmt, fmtDateTime } from '../../format';
import { useAdmin } from '../AdminLayout';
import {
  AdminPage, Loading, Panel, UserCell,
} from '../ui';
import { Section } from './Settings';

// Every way points can enter a wallet is switched here. Logging in never credits points.
const SECTIONS = [
  {
    id: 'registration-bonus', group: 'points', icon: 'user', title: 'Registration bonus',
    note: 'Credited once when a new account is created. Off by default. Existing balances are never changed.',
    fields: [
      { key: 'signupBonusEnabled', label: 'Give new accounts a registration bonus' },
      { key: 'signupBonus', label: 'Registration bonus', unit: 'points' },
    ],
  },
  {
    id: 'daily-bonus', group: 'points', icon: 'gift', title: 'Daily bonus',
    note: 'Players press Claim to collect it. Nothing is credited automatically.',
    fields: [
      { key: 'dailyBonusEnabled', label: 'Allow daily bonus claims' },
      { key: 'dailyBonus', label: 'Daily bonus', unit: 'points' },
      { key: 'dailyBonusIntervalHours', label: 'Time between claims', unit: 'hours' },
    ],
  },
  {
    id: 'promotions', group: 'points', icon: 'sparkles', title: 'Promotional campaigns',
    note: 'Group grants sent from the Promotions page.',
    fields: [
      { key: 'promotionsEnabled', label: 'Allow promotional campaigns' },
      { key: 'maxPromotionPerUser', label: 'Maximum per user per campaign', unit: 'points' },
    ],
  },
  {
    id: 'adjustments', group: 'points', icon: 'coins', title: 'Manual adjustments',
    note: 'Limits for Points Adjustments. Every adjustment needs a reason and is audited.',
    fields: [
      { key: 'minAdjustment', label: 'Minimum per adjustment', unit: 'points' },
      { key: 'maxAdjustment', label: 'Maximum per adjustment', unit: 'points' },
      { key: 'allowDeductions', label: 'Allow admins to deduct points', hint: 'When off, admins can only add points.' },
    ],
  },
];

function RecentLedger() {
  const { data, error, loading } = useApi(() => api('/admin/transactions', { query: { limit: 8 } }), []);
  return (
    <Panel
      icon="history"
      title="Wallet transaction history"
      subtitle="The latest entries across all wallets. The ledger is append-only."
      flush
      actions={(
        <>
          <Link to="/admin/adjustments" className="small">Adjustment history</Link>
          <Link to="/admin/points?tab=ledger" className="btn small">Full ledger & export</Link>
        </>
      )}
    >
      <Alert error={error} />
      <DataTable
        rows={data?.transactions}
        empty={loading ? 'Loading…' : 'No transactions yet.'}
        columns={[
          { key: 'txn', label: 'Transaction ID', render: (t) => <span className="mono small">{t.transactionId || '—'}</span> },
          { key: 'when', label: 'When', render: (t) => <span className="small">{fmtDateTime(t.createdAt)}</span> },
          { key: 'user', label: 'User', render: (t) => <UserCell user={t.userId} sub={TX_LABELS[t.type] || t.type} /> },
          { key: 'amount', label: 'Points', align: 'right', render: (t) => <Points value={t.amount} direction={t.direction} /> },
          { key: 'bal', label: 'Balance after', align: 'right', render: (t) => fmt(t.balanceAfter) },
        ]}
      />
    </Panel>
  );
}

export default function AdminWalletSettings() {
  const { reloadSettings } = useAdmin();
  const { data, error, reload } = useApi(() => api('/admin/settings'), []);
  const location = useLocation();
  useEffect(() => {
    if (data && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [data, location.hash]);
  const saved = async () => { await Promise.all([reload(), reloadSettings()]); };
  const p = data?.settings.points;

  return (
    <AdminPage icon="wallet" title="Wallet Settings" subtitle="Choose exactly how users can receive virtual points. Logging in never adds points. Changes apply within a few seconds and are audited.">
      <Alert error={error} />
      {!data ? <Loading label="Loading settings…" /> : (
        <>
          <div className="checks panel" aria-label="Point sources">
            {[
              ['Registration bonus', p.signupBonusEnabled && p.signupBonus > 0, p.signupBonusEnabled ? `${fmt(p.signupBonus)} points per new account` : 'Off'],
              ['Daily bonus', p.dailyBonusEnabled && p.dailyBonus > 0, p.dailyBonusEnabled ? `${fmt(p.dailyBonus)} points every ${p.dailyBonusIntervalHours} h, when claimed` : 'Off'],
              ['Promotional campaigns', p.promotionsEnabled, p.promotionsEnabled ? `up to ${fmt(p.maxPromotionPerUser)} points per user` : 'Off'],
              ['Manual adjustments', true, `${fmt(p.minAdjustment)}–${fmt(p.maxAdjustment)} points · deductions ${p.allowDeductions ? 'allowed' : 'off'}`],
              ['Login', false, 'Never credits points'],
            ].map(([label, on, detail]) => (
              <div className="check" key={label}>
                <span className={on ? 'ok' : 'no'} aria-hidden="true">{on ? '●' : '○'}</span>
                <span><strong>{label}</strong> <span className="small muted">· {detail}</span></span>
                <span className={`tag ${on ? 'good' : ''}`}>{on ? 'On' : 'Off'}</span>
              </div>
            ))}
          </div>
          <div className="agrid-2" style={{ alignItems: 'start' }}>
            {SECTIONS.map((s) => <Section key={s.id} section={s} values={data.settings.points} rules={data.rules} onSaved={saved} />)}
          </div>
          <RecentLedger />
        </>
      )}
    </AdminPage>
  );
}
