import { useState } from 'react';
import { api } from '../api';
import { useAction } from '../hooks';
import { Alert, ConfirmButton } from '../components/ui';
import { toLocalInput } from '../format';
import { useAdmin } from './AdminLayout';
import { Drawer, Field } from './ui';

const blank = (g) => ({
  gameName: '',
  description: '',
  startTime: toLocalInput(Date.now() + 5 * 60 * 1000),
  closingTime: toLocalInput(Date.now() + 2 * 60 * 60 * 1000),
  minBet: g?.defaultMinBet ?? 10,
  maxBet: g?.defaultMaxBet ?? 10000,
  single: g?.payoutSingle ?? 9,
  jodi: g?.payoutJodi ?? 90,
});

function validateGame(f) {
  const e = {};
  if (f.gameName.trim().length < 2) e.gameName = 'Name must be at least 2 characters.';
  const start = new Date(f.startTime).getTime();
  const close = new Date(f.closingTime).getTime();
  if (Number.isNaN(start)) e.startTime = 'Pick a start time.';
  if (Number.isNaN(close)) e.closingTime = 'Pick a closing time.';
  else if (close <= start) e.closingTime = 'Closing must be after opening.';
  else if (close <= Date.now()) e.closingTime = 'Closing time must be in the future.';
  const min = Number(f.minBet);
  const max = Number(f.maxBet);
  if (!Number.isInteger(min) || min < 1) e.minBet = 'Whole number, at least 1.';
  if (!Number.isInteger(max) || max < 1) e.maxBet = 'Whole number, at least 1.';
  else if (!e.minBet && max < min) e.maxBet = 'Must be at least the minimum.';
  if (!(Number(f.single) >= 1)) e.single = 'At least 1×.';
  if (!(Number(f.jodi) >= 1)) e.jodi = 'At least 1×.';
  return e;
}

// Create or edit (upcoming games only) in a side drawer.
export function GameFormDrawer({ editing, onClose, onSaved }) {
  const { settings } = useAdmin();
  const [form, setForm] = useState(() => (editing ? {
    gameName: editing.gameName,
    description: editing.description || '',
    startTime: toLocalInput(editing.startTime),
    closingTime: toLocalInput(editing.closingTime),
    minBet: editing.minBet,
    maxBet: editing.maxBet,
    single: editing.payouts?.single ?? 9,
    jodi: editing.payouts?.jodi ?? 90,
  } : blank(settings?.games)));
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const action = useAction();
  const errors = validateGame(form);
  const show = (k) => (submitted || touched[k]) && errors[k];
  const bind = (k) => ({
    value: form[k],
    onChange: (e) => setForm({ ...form, [k]: e.target.value }),
    onBlur: () => setTouched({ ...touched, [k]: true }),
    'aria-invalid': Boolean(show(k)),
  });

  const submit = (e) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length) return;
    action.run(async () => {
      const body = {
        gameName: form.gameName.trim(),
        description: form.description.trim() || undefined,
        startTime: new Date(form.startTime).toISOString(),
        closingTime: new Date(form.closingTime).toISOString(),
        minBet: Number(form.minBet),
        maxBet: Number(form.maxBet),
        payouts: { single: Number(form.single), jodi: Number(form.jodi) },
      };
      const res = await api(editing ? `/games/${editing._id}` : '/games', { method: editing ? 'PATCH' : 'POST', body });
      await onSaved(res.game, editing ? 'Game updated.' : `${body.gameName} created. Activate it to open predictions.`);
    });
  };

  return (
    <Drawer
      title={editing ? `Edit ${editing.gameName}` : 'Create game'}
      onClose={onClose}
      footer={(
        <>
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" form="game-form" className="primary" disabled={action.busy}>{action.busy ? 'Saving…' : editing ? 'Save changes' : 'Create game'}</button>
        </>
      )}
    >
      <form id="game-form" className="stack" onSubmit={submit} noValidate>
        <p className="small muted">A new game starts as <strong>upcoming</strong>. Activate it to open predictions. Settings can only change while it is upcoming. Payouts multiply the stake in points.</p>
        <div className="fgrid">
          <Field label="Name" className="full" error={show('gameName')}><input maxLength={60} placeholder="e.g. Kalyan Morning" {...bind('gameName')} /></Field>
          <Field label="Predictions open" error={show('startTime')}><input type="datetime-local" {...bind('startTime')} /></Field>
          <Field label="Predictions close" error={show('closingTime')}><input type="datetime-local" {...bind('closingTime')} /></Field>
          <Field label="Minimum stake (points)" error={show('minBet')}><input type="number" min="1" step="1" {...bind('minBet')} /></Field>
          <Field label="Maximum stake (points)" error={show('maxBet')}><input type="number" min="1" step="1" {...bind('maxBet')} /></Field>
          <Field label="Open / Close payout ×" error={show('single')}><input type="number" min="1" step="0.5" {...bind('single')} /></Field>
          <Field label="Jodi payout ×" error={show('jodi')}><input type="number" min="1" step="0.5" {...bind('jodi')} /></Field>
          <Field label="Description (optional)" className="full"><input maxLength={300} {...bind('description')} /></Field>
        </div>
        <Alert error={action.error && { message: action.error }} />
      </form>
    </Drawer>
  );
}

// Two digits, confirm, declare. The server refuses a second declaration.
export function DeclareResult({ game, onDone, compact = false }) {
  const [open, setOpen] = useState('');
  const [close, setClose] = useState('');
  const action = useAction();
  const valid = /^\d$/.test(open) && /^\d$/.test(close);
  const submit = () => action.run(async () => {
    const res = await api(`/games/${game._id}/result`, { method: 'POST', body: { openNumber: open, closeNumber: close } });
    const s = res.settlement || {};
    await onDone(`Result ${open}${close} declared for ${game.gameName}: ${s.won ?? 0} won, ${s.lost ?? 0} lost, ${s.refunded ?? 0} refunded.`);
  });
  const digit = (label, value, set) => (
    <input aria-label={`${label} digit for ${game.gameName}`} placeholder={label} maxLength={1} inputMode="numeric" value={value} onChange={(e) => set(e.target.value.replace(/\D/g, '').slice(-1))} style={{ width: compact ? 58 : 72, textAlign: 'center', fontWeight: 700 }} />
  );
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="toolbar" style={{ justifyContent: compact ? 'flex-end' : 'flex-start' }}>
        {digit('Open', open, setOpen)}
        {digit('Close', close, setClose)}
        <ConfirmButton className="primary" disabled={!valid || action.busy} onConfirm={submit} confirmLabel={`Declare ${open}${close}? Final`}>
          {action.busy ? 'Settling…' : 'Declare'}
        </ConfirmButton>
      </div>
      {action.error && <span className="field-error">{action.error}</span>}
    </div>
  );
}

// Lifecycle buttons valid for the game's current status.
export function GameActions({ game, busy, run, onEdit, hasBets }) {
  const s = game.status;
  return (
    <div className="row-actions">
      {s === 'upcoming' && onEdit && <button type="button" className="small" onClick={onEdit}>Edit</button>}
      {s === 'upcoming' && <button type="button" className="small primary" disabled={busy} onClick={() => run('activate', `${game.gameName} is open for predictions.`)}>Activate</button>}
      {s === 'active' && !hasBets && <ConfirmButton disabled={busy} onConfirm={() => run('deactivate', `${game.gameName} moved back to upcoming.`, true)} confirmLabel="Deactivate?">Deactivate</ConfirmButton>}
      {s === 'active' && <ConfirmButton disabled={busy} onConfirm={() => run('close', `Predictions closed for ${game.gameName}.`)} confirmLabel="Close predictions?">Close</ConfirmButton>}
      {['upcoming', 'active', 'closed'].includes(s) && (
        <ConfirmButton className="danger" disabled={busy} onConfirm={() => run('cancel', `${game.gameName} cancelled; pending predictions refunded.`)} confirmLabel="Cancel & refund all?">Cancel</ConfirmButton>
      )}
      {['result_declared', 'cancelled'].includes(s) && (
        <button type="button" className="small" disabled={busy} title="Re-runs settlement. It never pays twice." onClick={() => run('settle', 'Settlement re-checked.')}>Re-check settlement</button>
      )}
    </div>
  );
}

// POSTs a lifecycle step. `admin` routes deactivate through /admin/games.
export const lifecycleCall = (gameId, step) => api(step === 'deactivate' ? `/admin/games/${gameId}/deactivate` : `/games/${gameId}/${step}`, { method: 'POST' });
