import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../../api';
import { useAction, useApi } from '../../hooks';
import { Alert } from '../../components/ui';
import { useAdmin } from '../AdminLayout';
import {
  AdminPage, Field, Loading, Panel, Toggle,
} from '../ui';

// Labels and hints for every editable setting. Types and ranges come from the server's rules.
const SECTIONS = [
  {
    id: 'general', icon: 'gear', title: 'General', fields: [
      { key: 'platformName', label: 'Platform name', hint: 'Shown in titles and messages.' },
    ],
  },
  {
    id: 'app', icon: 'download', title: 'App download', note: 'Shows a "Download APK" button at the top of the login page and the player home page.', fields: [
      { key: 'downloadEnabled', label: 'Show download button', hint: 'Needs a link below.' },
      { key: 'apkUrl', label: 'APK link', hint: 'An https:// link (e.g. a GitHub release) or a file on this site such as /downloads/app.apk.', placeholder: 'https://… or /downloads/app.apk' },
      { key: 'version', label: 'Version (optional)', hint: 'Shown next to the button, e.g. 1.0.0.' },
    ],
  },
  {
    id: 'registration', icon: 'user', title: 'Registration', fields: [
      { key: 'open', label: 'New registrations', hint: 'When off, nobody can create an account.' },
      { key: 'agentSignupOpen', label: 'Agent sign-up', hint: 'When off, new accounts can only be players.' },
    ],
  },
  {
    id: 'games', icon: 'dice', title: 'Game defaults', note: 'Used to pre-fill new games. Existing games keep their own values.', fields: [
      { key: 'defaultMinBet', label: 'Default minimum stake', unit: 'points' },
      { key: 'defaultMaxBet', label: 'Default maximum stake', unit: 'points' },
      { key: 'payoutSingle', label: 'Open / Close payout', unit: '×', step: 0.5 },
      { key: 'payoutJodi', label: 'Jodi payout', unit: '×', step: 0.5 },
    ],
  },
  {
    id: 'notifications', icon: 'bell', title: 'Notifications', fields: [
      { key: 'broadcasts', label: 'Admin announcements', hint: 'Show notifications sent from the Notifications page.' },
      { key: 'gameOpen', label: 'Game open alerts', hint: 'Tell players when a game opens for predictions.' },
      { key: 'results', label: 'Result alerts', hint: 'Tell players when a result is declared.' },
    ],
  },
  {
    id: 'maintenance', icon: 'lock', title: 'Maintenance mode', note: 'While on, players and agents cannot sign in or use the app. Admins keep full access.', fields: [
      { key: 'enabled', label: 'Maintenance mode' },
      { key: 'message', label: 'Message shown to users', textarea: true },
    ],
  },
  {
    id: 'alerts', icon: 'bell', title: 'Unusual activity thresholds', note: 'Rules for the Wallet & Points → Unusual activity list.', fields: [
      { key: 'largeWinPoints', label: 'Large win', unit: 'points' },
      { key: 'rapidBetsPerHour', label: 'Rapid predictions', unit: 'per hour' },
      { key: 'highWinRate', label: 'High win rate', unit: '0.05–1', step: 0.05 },
      { key: 'highWinRateMinBets', label: 'Min. settled predictions for win rate', unit: 'predictions' },
      { key: 'largeAdjustmentPoints', label: 'Large admin adjustment', unit: 'points' },
    ],
  },
];

function checkValue(rule, raw) {
  const [type, min, max] = rule;
  if (type === 'boolean') return null;
  if (type === 'string') {
    const len = String(raw).trim().length;
    return len < min || len > max ? `${min}–${max} characters.` : null;
  }
  if (type === 'url') {
    const v = String(raw).trim();
    if (v.length > max) return `At most ${max} characters.`;
    return v && !/^https:\/\/\S+$/i.test(v) && !/^\/(?!\/)\S*$/.test(v) ? 'Use an https:// link or a path starting with /.' : null;
  }
  const n = Number(raw);
  if (raw === '' || Number.isNaN(n)) return 'Enter a number.';
  if (type === 'int' && !Number.isInteger(n)) return 'Whole numbers only.';
  if (n < min || n > max) return `Between ${min.toLocaleString('en-IN')} and ${max.toLocaleString('en-IN')}.`;
  return null;
}
const parse = (rule, raw) => (rule[0] === 'boolean' ? Boolean(raw) : ['string', 'url'].includes(rule[0]) ? String(raw).trim() : Number(raw));

export function Section({ section, values, rules, onSaved }) {
  const group = section.group || section.id;
  const [form, setForm] = useState(values);
  const action = useAction();
  useEffect(() => setForm(values), [values]);
  const rule = (k) => rules[`${group}.${k}`];
  const errors = Object.fromEntries(section.fields.map((f) => [f.key, rule(f.key) ? checkValue(rule(f.key), form[f.key]) : null]));
  const extra = section.id === 'games' && !errors.defaultMinBet && !errors.defaultMaxBet && Number(form.defaultMinBet) > Number(form.defaultMaxBet)
    ? 'Default minimum stake cannot exceed the maximum.'
    : section.id === 'adjustments' && !errors.minAdjustment && !errors.maxAdjustment && Number(form.minAdjustment) > Number(form.maxAdjustment)
      ? 'The minimum adjustment cannot exceed the maximum.' : null;
  const valid = !Object.values(errors).some(Boolean) && !extra;
  const changes = Object.fromEntries(section.fields
    .filter((f) => rule(f.key) && parse(rule(f.key), form[f.key]) !== values[f.key])
    .map((f) => [f.key, parse(rule(f.key), form[f.key])]));
  const dirty = Object.keys(changes).length > 0;

  const save = (e) => {
    e?.preventDefault();
    if (!valid || !dirty) return;
    action.run(async () => {
      const res = await api('/admin/settings', { method: 'PUT', body: { settings: { [group]: changes } } });
      await onSaved();
      return res;
    }, (res) => res.message);
  };

  return (
    <Panel icon={section.icon} title={section.title} subtitle={section.note} id={section.id} className={section.id === 'maintenance' && values.enabled ? 'danger-panel' : ''}>
      <form className="stack" onSubmit={save} noValidate>
        {section.fields.map((f) => {
          const r = rule(f.key);
          if (!r) return null;
          if (r[0] === 'boolean') {
            return (
              <div className="switch" key={f.key}>
                <span className="label"><strong>{f.label}</strong>{f.hint && <span>{f.hint}</span>}</span>
                <Toggle label={f.label} checked={Boolean(form[f.key])} onChange={(v) => setForm({ ...form, [f.key]: v })} />
              </div>
            );
          }
          return (
            <Field key={f.key} label={f.unit ? `${f.label} (${f.unit})` : f.label} hint={f.hint} error={errors[f.key]}>
              {f.textarea
                ? <textarea rows={3} maxLength={r[2]} value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                : <input type={r[0] === 'url' ? 'url' : r[0] === 'string' ? 'text' : 'number'} placeholder={f.placeholder} step={f.step || 1} min={r[1]} max={r[2]} maxLength={['string', 'url'].includes(r[0]) ? r[2] : undefined} value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />}
            </Field>
          );
        })}
        {extra && <span className="field-error">{extra}</span>}
        <Alert error={action.error && { message: action.error }} message={action.message} />
        <div className="toolbar">
          <button type="submit" className="primary small" disabled={!valid || !dirty || action.busy}>{action.busy ? 'Saving…' : 'Save changes'}</button>
          {dirty && <button type="button" className="small ghost" onClick={() => setForm(values)}>Discard</button>}
        </div>
      </form>
    </Panel>
  );
}

export default function AdminSettings() {
  const { reloadSettings, reloadSystem } = useAdmin();
  const { data, error, reload } = useApi(() => api('/admin/settings'), []);
  const location = useLocation();
  useEffect(() => {
    if (data && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [data, location.hash]);

  const saved = async () => { await Promise.all([reload(), reloadSettings(), reloadSystem()]); };

  return (
    <AdminPage icon="gear" title="System Settings" subtitle="Changes apply within a few seconds and are recorded in the audit log. Only administrators can see or change these.">
      <div className="alert success" role="note">Registration bonus, daily bonus, promotions and manual adjustment limits are now under <Link to="/admin/wallet-settings">Wallet Settings</Link>.</div>
      <Alert error={error} />
      {!data ? <Loading label="Loading settings…" /> : (
        <div className="agrid-2" style={{ alignItems: 'start' }}>
          {SECTIONS.map((s) => <Section key={s.id} section={s} values={data.settings[s.id]} rules={data.rules} onSaved={saved} />)}
        </div>
      )}
    </AdminPage>
  );
}
