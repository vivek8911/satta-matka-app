import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useAction, useApi } from '../../hooks';
import { Alert, ConfirmButton, DataTable, Pagination } from '../../components/ui';
import { fmtDateTime } from '../../format';
import { useAdmin } from '../AdminLayout';
import { AdminPage, Field, Panel } from '../ui';

const AUDIENCE = { all: 'Everyone', players: 'Players', agents: 'Agents' };
const LINK_RE = /^\/(play|agent|profile)(\/[\w\-/?=&]*)?$/;
const blank = { title: '', body: '', audience: 'all', link: '', expiresInDays: '' };

export default function AdminNotifications() {
  const { settings } = useAdmin();
  const [params, setParams] = useSearchParams();
  const titleRef = useRef(null);
  const [form, setForm] = useState(blank);
  const [submitted, setSubmitted] = useState(false);
  const [page, setPage] = useState(1);
  const list = useApi(() => api('/admin/notifications', { query: { page, limit: 20 } }), [page]);
  const action = useAction();

  useEffect(() => {
    if (params.get('new') === '1') { titleRef.current?.focus(); setParams({}, { replace: true }); }
  }, [params, setParams]);

  const days = Number(form.expiresInDays);
  const errors = {
    title: form.title.trim().length < 3 ? 'Title must be 3–80 characters.' : null,
    body: form.body.trim().length < 3 ? 'Message must be 3–500 characters.' : null,
    link: form.link.trim() && !LINK_RE.test(form.link.trim()) ? 'Use an in-app path such as /play/games.' : null,
    expiresInDays: form.expiresInDays !== '' && (!Number.isInteger(days) || days < 1 || days > 90) ? '1 to 90 days, or leave empty.' : null,
  };
  const valid = !Object.values(errors).some(Boolean);
  const show = (k) => submitted && errors[k];
  const bind = (k) => ({ value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }) });

  const send = (e) => {
    e.preventDefault();
    setSubmitted(true);
    if (!valid) return;
    action.run(async () => {
      await api('/admin/notifications', {
        method: 'POST',
        body: {
          title: form.title.trim(), body: form.body.trim(), audience: form.audience, link: form.link.trim() || undefined, expiresInDays: form.expiresInDays ? days : undefined,
        },
      });
      setForm(blank);
      setSubmitted(false);
      setPage(1);
      await list.reload();
    }, 'Notification sent. Users see it in their notifications feed.');
  };
  const remove = (n) => action.run(async () => {
    await api(`/admin/notifications/${n._id}`, { method: 'DELETE' });
    await list.reload();
  }, 'Notification deleted.');

  const off = settings && !settings.notifications.broadcasts;
  const now = Date.now();

  return (
    <AdminPage icon="bell" title="Notifications" subtitle="Send announcements to players and agents. They appear in the in-app notifications feed for 30 days or until they expire.">
      {off && <div className="alert error" role="status">Broadcasts are turned off in <Link to="/admin/settings#notifications">Settings → Notifications</Link>. Users will not see notifications until you turn them on.</div>}
      <div className="agrid-12">
        <Panel icon="mail" title="Compose">
          <form className="stack" onSubmit={send} noValidate>
            <Field label="Title" error={show('title')}><input ref={titleRef} maxLength={80} placeholder="e.g. New game tonight" {...bind('title')} /></Field>
            <Field label="Message" error={show('body')} hint={`${form.body.length}/500`}><textarea rows={4} maxLength={500} {...bind('body')} /></Field>
            <div className="fgrid">
              <Field label="Audience">
                <select {...bind('audience')}>{Object.entries(AUDIENCE).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              </Field>
              <Field label="Expires after (days)" error={show('expiresInDays')} hint="Optional"><input type="number" min="1" max="90" {...bind('expiresInDays')} /></Field>
              <Field label="Link (optional)" className="full" error={show('link')} hint="In-app path, e.g. /play/games or /play/bonus"><input maxLength={120} placeholder="/play/games" {...bind('link')} /></Field>
            </div>
            <p className="small muted">Do not include payment details, contact numbers or anything that suggests points can be bought or cashed out.</p>
            <Alert error={action.error && { message: action.error }} message={action.message} />
            <div className="toolbar"><button type="submit" className="primary" disabled={action.busy}>{action.busy ? 'Sending…' : 'Send notification'}</button></div>
          </form>
        </Panel>
        <Panel icon="history" title="Sent" flush>
          <Alert error={list.error} />
          <div className={list.loading ? 'loading-fade' : ''}>
            <DataTable
              rows={list.data?.notifications}
              empty={list.loading ? 'Loading…' : 'No notifications sent yet.'}
              columns={[
                { key: 'title', label: 'Notification', render: (n) => <span><strong>{n.title}</strong><br /><span className="small muted">{n.body}</span>{n.link && <><br /><span className="small mono">{n.link}</span></>}</span> },
                { key: 'audience', label: 'To', render: (n) => <span className="tag">{AUDIENCE[n.audience]}</span> },
                { key: 'createdAt', label: 'Sent', render: (n) => <span className="small">{fmtDateTime(n.createdAt)}<br /><span className="muted">{n.createdBy?.name || ''}</span></span> },
                { key: 'state', label: 'Status', render: (n) => (n.expiresAt && new Date(n.expiresAt) < now ? <span className="tag">Expired</span> : <span className="tag good">Live</span>) },
                { key: 'del', label: '', render: (n) => <ConfirmButton className="danger" disabled={action.busy} onConfirm={() => remove(n)} confirmLabel="Delete?">Delete</ConfirmButton> },
              ]}
            />
            <div style={{ padding: '0 16px' }}><Pagination pagination={list.data?.pagination} onPage={setPage} /></div>
          </div>
        </Panel>
      </div>
    </AdminPage>
  );
}
