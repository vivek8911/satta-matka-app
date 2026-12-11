import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useApi } from '../../hooks';
import { Alert, DataTable, Pagination } from '../../components/ui';
import { fmt, fmtDateTime } from '../../format';
import {
  AdminPage, ExportButton, Panel, downloadCsv,
} from '../ui';

const GROUPS = [
  ['Access', { 'admin.login': 'Admin signed in', 'admin.login_failed': 'Failed admin sign-in' }],
  ['Users', { 'user.block': 'Blocked user', 'user.unblock': 'Unblocked user', 'user.role_change': 'Changed role' }],
  ['Points', { 'wallet.credit': 'Added points', 'wallet.debit': 'Removed points', 'points.promotion': 'Sent promotion' }],
  ['Games', {
    'game.create': 'Created game', 'game.update': 'Edited game', 'game.activate': 'Opened predictions', 'game.deactivate': 'Deactivated game',
    'game.close': 'Closed predictions', 'game.cancel': 'Cancelled game', 'game.declare_result': 'Declared result', 'game.settle': 'Re-checked settlement',
  }],
  ['Settings', { 'settings.update': 'Changed settings', 'settings.maintenance_on': 'Maintenance on', 'settings.maintenance_off': 'Maintenance off' }],
  ['Content', {
    'notification.send': 'Sent notification', 'notification.delete': 'Deleted notification', 'banner.upload': 'Uploaded banner', 'banner.update': 'Edited banner', 'banner.delete': 'Removed banner',
    'wallet.image_upload': 'Uploaded wallet image', 'wallet.image_remove': 'Removed wallet image',
  }],
];
const LABELS = Object.assign({}, ...GROUPS.map(([, m]) => m));
const TONE = (a) => (a.endsWith('login_failed') || a === 'user.block' || a === 'game.cancel' || a === 'wallet.debit' ? 'bad' : a.startsWith('settings') ? 'warn' : a === 'game.declare_result' || a.startsWith('points') || a === 'wallet.credit' ? 'good' : '');

function describe(l) {
  const d = l.details || {};
  if (l.action === 'wallet.image_upload') return `${d.contentType || 'Image'} · ${d.width || '?'} × ${d.height || '?'} px`;
  if (l.action === 'wallet.image_remove') return 'Wallet display image removed';
  if (l.action.startsWith('wallet.')) return `${fmt(d.amount)} points — ${d.reason || ''}`;
  if (l.action === 'points.promotion') return `${fmt(d.amount)} points × ${fmt(d.credited)} users — ${d.reason || ''}`;
  if (l.action === 'game.declare_result') return `Result ${d.openNumber}${d.closeNumber}`;
  if (l.action === 'user.role_change') return `${d.from || '?'} → ${d.to || '?'}`;
  if (l.action.startsWith('settings') && d.changed) return Object.entries(d.changed).map(([k, v]) => `${k}: ${JSON.stringify(v.from)} → ${JSON.stringify(v.to)}`).join('; ');
  if (l.action.startsWith('admin.login')) return d.userAgent ? d.userAgent.slice(0, 80) : (d.email || '');
  return d.gameName || d.title || d.reason || d.caption || '';
}

function target(l) {
  if (!l.targetId) return '—';
  if (l.targetType === 'user') return <Link to={`/admin/users/${l.targetId}`}>User</Link>;
  if (l.targetType === 'game') return <Link to={`/admin/games/${l.targetId}`}>Game</Link>;
  return <span className="small muted">{l.targetType}</span>;
}

export default function AdminAudit() {
  const [params, setParams] = useSearchParams();
  const action = params.get('action') || '';
  const from = params.get('from') || '';
  const to = params.get('to') || '';
  const [page, setPage] = useState(1);
  const query = {
    action, page, limit: 30,
    from: from ? new Date(`${from}T00:00:00`).toISOString() : undefined,
    to: to ? new Date(new Date(`${to}T00:00:00`).getTime() + 86400000).toISOString() : undefined,
  };
  const { data, error, loading } = useApi(() => api('/admin/audit-logs', { query }), [action, from, to, page]);
  const set = (k, v) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n); setPage(1); };

  return (
    <AdminPage icon="history" title="Audit Logs" subtitle="Every administrative action: who did what, when and from which IP. Entries cannot be edited.">
      <Panel
        flush
        title={data ? `${fmt(data.pagination.total)} entries` : 'Entries'}
        actions={(
          <>
            <select value={action} onChange={(e) => set('action', e.target.value)} aria-label="Action">
              <option value="">All actions</option>
              {GROUPS.map(([g, m]) => <optgroup key={g} label={g}>{Object.entries(m).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</optgroup>)}
            </select>
            <input type="date" aria-label="From date" value={from} max={to || undefined} onChange={(e) => set('from', e.target.value)} />
            <input type="date" aria-label="To date" value={to} min={from || undefined} onChange={(e) => set('to', e.target.value)} />
            <ExportButton
              label="Export page"
              disabled={!data?.logs?.length}
              onClick={() => downloadCsv('audit-log.csv', [
                { label: 'When', key: 'createdAt' }, { label: 'Admin', value: (l) => l.actorId?.name || '' }, { label: 'Action', key: 'action' },
                { label: 'Target type', key: 'targetType' }, { label: 'Target ID', key: 'targetId' }, { label: 'Details', value: describe }, { label: 'IP', key: 'ip' },
              ], data.logs)}
            />
          </>
        )}
      >
        <Alert error={error} />
        <div className={loading ? 'loading-fade' : ''}>
          <DataTable
            rows={data?.logs}
            empty={loading ? 'Loading…' : action || from || to ? 'No entries match these filters.' : 'No admin actions recorded yet.'}
            columns={[
              { key: 'createdAt', label: 'When', render: (l) => <span className="small">{fmtDateTime(l.createdAt)}</span> },
              { key: 'actor', label: 'Admin', render: (l) => l.actorId?.name || <span className="muted">—</span> },
              { key: 'action', label: 'Action', render: (l) => <span className={`tag ${TONE(l.action)}`}>{LABELS[l.action] || l.action}</span> },
              { key: 'target', label: 'Target', render: target },
              { key: 'details', label: 'Details', render: (l) => <span className="small" style={{ overflowWrap: 'anywhere' }}>{describe(l)}</span> },
              { key: 'ip', label: 'IP', render: (l) => <span className="mono small muted">{l.ip || '—'}</span> },
            ]}
          />
          <div style={{ padding: '0 16px' }}><Pagination pagination={data?.pagination} onPage={setPage} /></div>
        </div>
      </Panel>
    </AdminPage>
  );
}
