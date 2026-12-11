import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useAction, useApi } from '../../hooks';
import {
  Alert, ConfirmButton, DataTable, Pagination,
} from '../../components/ui';
import { fmt, fmtAgo, fmtDate, fmtDateTime } from '../../format';
import {
  AdminPage, ExportButton, Panel, ROLE_TAG, USER_STATUS, UserCell, downloadCsv,
} from '../ui';

const SORTS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'lastActive', label: 'Recently active' },
  { value: 'balance', label: 'Highest balance' },
  { value: 'name', label: 'Name A–Z' },
];
const KEYS = ['search', 'role', 'status', 'sort', 'page'];

export default function AdminUsers() {
  const [params, setParams] = useSearchParams();
  const f = Object.fromEntries(KEYS.map((k) => [k, params.get(k) || '']));
  const [searchInput, setSearchInput] = useState(f.search);
  useEffect(() => setSearchInput(f.search), [f.search]);
  const { data, error, loading, reload } = useApi(() => api('/admin/users', { query: { ...f, limit: 25 } }), [params.toString()]);
  const action = useAction();

  const setFilter = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next);
  };
  const toggleBlock = (u) => action.run(async () => {
    await api(`/admin/users/${u._id}/${u.isBlocked ? 'unblock' : 'block'}`, { method: 'PUT' });
    await reload();
  }, `${u.name} ${u.isBlocked ? 'unblocked' : 'blocked'}.`);

  const exportPage = () => downloadCsv(`users-page-${data.pagination.page}.csv`, [
    { label: 'Name', key: 'name' }, { label: 'Username', key: 'username' }, { label: 'Email', key: 'email' }, { label: 'Role', key: 'role' },
    { label: 'Status', value: (u) => (u.isBanned ? 'banned' : u.isBlocked ? 'blocked' : u.isActive === false ? 'inactive' : 'active') },
    { label: 'Balance (points)', value: (u) => u.wallet?.balance ?? 0 },
    { label: 'Registered', value: (u) => u.createdAt }, { label: 'Last active', value: (u) => u.lastActiveAt || '' },
  ], data.users);

  return (
    <AdminPage icon="users" title="User Management" subtitle="Players and agents. Blocking takes effect immediately, including signed-in sessions. Passwords and phone numbers are never shown.">
      <Panel
        flush
        title={data ? `${fmt(data.pagination.total)} users` : 'Users'}
        actions={(
          <>
            <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setFilter('search', searchInput.trim()); }}>
              <input type="search" placeholder="Name, username, email or phone" aria-label="Search users" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} style={{ minWidth: 220 }} />
              <button type="submit" className="small">Search</button>
            </form>
            <select value={f.role} onChange={(e) => setFilter('role', e.target.value)} aria-label="Role">
              <option value="">All roles</option><option value="player">Players</option><option value="agent">Agents</option>
            </select>
            <select value={f.status} onChange={(e) => setFilter('status', e.target.value)} aria-label="Status">
              <option value="">Any status</option><option value="active">Active</option><option value="blocked">Blocked / inactive</option>
            </select>
            <select value={f.sort || 'newest'} onChange={(e) => setFilter('sort', e.target.value === 'newest' ? '' : e.target.value)} aria-label="Sort">
              {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
            <ExportButton onClick={exportPage} disabled={!data?.users?.length} label="Export page" />
          </>
        )}
      >
        <div style={{ padding: error || action.error || action.message ? '12px 16px 0' : 0 }}>
          <Alert error={error || (action.error && { message: action.error })} message={action.message} />
        </div>
        <div className={loading ? 'loading-fade' : ''}>
          <DataTable
            rows={data?.users}
            empty={loading ? 'Loading users…' : f.search || f.role || f.status ? 'No users match these filters.' : 'No users have registered yet.'}
            columns={[
              { key: 'name', label: 'User', render: (u) => <UserCell user={u} sub={u.email} /> },
              { key: 'role', label: 'Role', render: (u) => ROLE_TAG(u.role) },
              { key: 'status', label: 'Status', render: USER_STATUS },
              { key: 'balance', label: 'Balance', align: 'right', render: (u) => fmt(u.wallet?.balance ?? 0) },
              { key: 'createdAt', label: 'Registered', render: (u) => <span className="small">{fmtDate(u.createdAt)}</span> },
              { key: 'lastActiveAt', label: 'Last active', render: (u) => <span className="small" title={fmtDateTime(u.lastActiveAt)}>{u.lastActiveAt ? fmtAgo(u.lastActiveAt) : <span className="muted" title="No visits recorded yet">—</span>}</span> },
              {
                key: 'actions',
                label: '',
                render: (u) => (
                  <div className="row-actions">
                    <Link className="btn small" to={`/admin/users/${u._id}`}>View</Link>
                    <ConfirmButton className={u.isBlocked ? '' : 'danger'} disabled={action.busy} onConfirm={() => toggleBlock(u)} confirmLabel={u.isBlocked ? 'Confirm unblock' : 'Confirm block'}>
                      {u.isBlocked ? 'Unblock' : 'Block'}
                    </ConfirmButton>
                  </div>
                ),
              },
            ]}
          />
          <div style={{ padding: '0 16px' }}><Pagination pagination={data?.pagination} onPage={(pg) => setFilter('page', String(pg))} /></div>
        </div>
      </Panel>
    </AdminPage>
  );
}
