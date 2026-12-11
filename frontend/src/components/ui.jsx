import { useState } from 'react';
import { fmt, GAME_STATUS_LABELS } from '../format';

export function Card({ title, subtitle, actions, children, className = '' }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <div className="card-header">
          <div>
            {title && <h2>{title}</h2>}
            {subtitle && <p className="muted small">{subtitle}</p>}
          </div>
          {actions && <div className="row">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, subtitle, children }) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </header>
  );
}

export function StatTile({ label, value, note }) {
  return (
    <div className="tile">
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      {note && <div className="tile-note">{note}</div>}
    </div>
  );
}

export function Alert({ error, message }) {
  if (error) return <div className="alert error" role="alert">{error.message || String(error)}</div>;
  if (message) return <div className="alert success" role="status">{message}</div>;
  return null;
}

export function Badge({ tone = 'neutral', children }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

const GAME_TONES = { upcoming: 'neutral', active: 'good', closed: 'warning', result_declared: 'neutral', cancelled: 'critical' };
export const GameStatus = ({ status }) => <Badge tone={GAME_TONES[status]}>{GAME_STATUS_LABELS[status] || status}</Badge>;

const BET_TONES = { pending: 'warning', won: 'good', lost: 'neutral', cancelled: 'critical' };
const BET_LABELS = { pending: 'Pending', won: 'Won', lost: 'Lost', cancelled: 'Refunded' };
export const BetStatus = ({ status }) => <Badge tone={BET_TONES[status]}>{BET_LABELS[status] || status}</Badge>;

export function UserStatus({ user }) {
  if (user.isBanned) return <Badge tone="critical">Banned</Badge>;
  if (user.isBlocked) return <Badge tone="critical">Blocked</Badge>;
  if (user.isActive === false) return <Badge tone="warning">Inactive</Badge>;
  return <Badge tone="good">Active</Badge>;
}

export const Points = ({ value, signed = false, direction }) => {
  if (direction) {
    return <span className={`num ${direction === 'credit' ? 'good' : ''}`}>{direction === 'credit' ? '+' : '−'}{fmt(value)}</span>;
  }
  return <span className="num">{signed && value > 0 ? '+' : ''}{fmt(value)}</span>;
};

// columns: [{ key, label, render?(row), align? }]
export function DataTable({ columns, rows, empty = 'Nothing to show yet.', rowKey = (r, i) => r._id || i }) {
  if (!rows?.length) return <div className="empty">{empty}</div>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {columns.map((c) => <th key={c.key} className={c.align === 'right' ? 'num' : ''}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={rowKey(row, i)}>
              {columns.map((c) => (
                <td key={c.key} className={c.align === 'right' ? 'num' : ''}>
                  {c.render ? c.render(row) : row[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({ pagination, onPage }) {
  if (!pagination || pagination.totalPages <= 1) {
    return pagination ? <div className="pagination muted small">{fmt(pagination.total)} total</div> : null;
  }
  const { page, totalPages, total } = pagination;
  return (
    <div className="pagination">
      <span className="muted small">{fmt(total)} total · page {page} of {totalPages}</span>
      <button className="small" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <button className="small" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  );
}

export function Segmented({ options, value, onChange, label }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className={o.value === value ? 'selected' : ''} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// Confirm-on-second-click button for destructive or money-moving actions.
export function ConfirmButton({ children, confirmLabel = 'Click again to confirm', onConfirm, className = '', disabled }) {
  const [armed, setArmed] = useState(false);
  return (
    <button
      type="button"
      className={`${className} small`}
      disabled={disabled}
      onBlur={() => setArmed(false)}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else {
          setArmed(true);
        }
      }}
    >
      {armed ? confirmLabel : children}
    </button>
  );
}
