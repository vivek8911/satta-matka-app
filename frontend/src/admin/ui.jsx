import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/icons';
import { DataTable } from '../components/ui';
import { fmt, fmtCompact, fmtDay } from '../format';

export const CAT = ['var(--cat-1)', 'var(--cat-2)', 'var(--cat-3)', 'var(--cat-4)', 'var(--cat-5)'];

// ---------- Layout pieces ----------
export function AdminPage({ icon, title, subtitle, actions, children }) {
  return (
    <>
      <header className="apage-head">
        <div>
          <h1>{icon && <Icon name={icon} size={24} />}{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {actions && <div className="toolbar">{actions}</div>}
      </header>
      {children}
    </>
  );
}

// Card with header. `table` adds a Chart/Table toggle so every value is readable without hovering.
export function Panel({ icon, title, subtitle, actions, children, flush = false, table, className = '', id }) {
  const [showTable, setShowTable] = useState(false);
  return (
    <section className={`panel ${className}`} id={id}>
      {(title || actions || table) && (
        <div className="panel-head">
          <div>
            {title && <h2>{icon && <Icon name={icon} size={19} />}{title}</h2>}
            {subtitle && <p>{subtitle}</p>}
          </div>
          <div className="toolbar">
            {actions}
            {table && (
              <button type="button" className="small" aria-pressed={showTable} onClick={() => setShowTable((v) => !v)}>
                {showTable ? 'Chart' : 'Table'}
              </button>
            )}
          </div>
        </div>
      )}
      <div className={`panel-body ${flush || (showTable && table) ? 'flush' : ''}`}>
        {showTable && table ? <DataTable columns={table.columns} rows={table.rows} /> : children}
      </div>
    </section>
  );
}

export function Kpi({ icon, tone = '', label, value, note, delta, spark, sparkColor }) {
  return (
    <div className="kpi">
      <span className={`kicon ${tone}`}><Icon name={icon} size={20} /></span>
      <span className="klabel" title={label}>{label}</span>
      {spark && <span className="spark"><Sparkline values={spark} color={sparkColor} label={label} width={64} height={26} /></span>}
      <span className="kvalue">{value}</span>
      {(note || delta) && (
        <span className="knote">
          {delta && <Delta value={delta} />} {note}
        </span>
      )}
    </div>
  );
}

// delta = { current, previous } -> % change vs the previous equal period.
export function Delta({ value }) {
  const { current, previous } = value;
  if (!previous) return current ? <span className="delta up" title="Nothing in the previous period">↑ from 0</span> : <span className="delta flat" title="No change from the previous period">→ 0%</span>;
  const pct = (current - previous) / previous;
  const cls = pct > 0.0005 ? 'up' : pct < -0.0005 ? 'down' : 'flat';
  const arrow = cls === 'up' ? '↑' : cls === 'down' ? '↓' : '→';
  return <span className={`delta ${cls}`} title={`Previous period: ${fmt(previous)}`}>{arrow} {Math.abs(pct * 100).toFixed(1)}%</span>;
}

// Tiny trend line inside a KPI tile (values readable in the page's charts and tables).
export function Sparkline({ values, width = 84, height = 30, color = 'var(--cat-1)', label }) {
  if (!values?.length) return null;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  const pts = values.map((v, i) => `${(i * step).toFixed(1)},${(height - 3 - ((v - min) / span) * (height - 6)).toFixed(1)}`);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${label} trend`}>
      <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

// Donut with a legend that carries labels, values and shares (identity is never colour-only).
export function Donut({ rows, centerLabel, centerValue, size = 170, formatValue = fmt }) {
  const [hover, setHover] = useState(null);
  const total = rows.reduce((s, r) => s + r.value, 0);
  const r = size / 2;
  const inner = r * 0.66;
  let angle = -Math.PI / 2;
  const gap = rows.filter((x) => x.value > 0).length > 1 ? 0.025 : 0;
  const arcs = rows.map((row, i) => {
    const sweep = total ? (row.value / total) * Math.PI * 2 : 0;
    const a0 = angle + gap / 2;
    const a1 = angle + sweep - gap / 2;
    angle += sweep;
    if (sweep <= gap) return null;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (rad, a) => `${r + rad * Math.cos(a)},${r + rad * Math.sin(a)}`;
    const d = `M${p(r, a0)} A${r},${r} 0 ${large} 1 ${p(r, a1)} L${p(inner, a1)} A${inner},${inner} 0 ${large} 0 ${p(inner, a0)} Z`;
    return <path key={row.label} d={d} fill={row.color || CAT[i % CAT.length]} opacity={hover === null || hover === i ? 1 : 0.35} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}><title>{`${row.label}: ${formatValue(row.value)} (${total ? ((row.value / total) * 100).toFixed(1) : 0}%)`}</title></path>;
  });
  return (
    <div className="donut-wrap">
      <div className="donut" style={{ position: 'relative', width: size, height: size }}>
        <svg width={size} height={size} role="img" aria-label={`${centerLabel}: ${rows.map((x) => `${x.label} ${formatValue(x.value)}`).join(', ')}`}>
          {total ? arcs : <circle cx={r} cy={r} r={(r + inner) / 2} fill="none" stroke="var(--surface-3)" strokeWidth={r - inner} />}
        </svg>
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center', pointerEvents: 'none' }}>
          <div>
            <div style={{ fontSize: 20, fontWeight: 700 }} className="tabular">{hover !== null ? formatValue(rows[hover].value) : centerValue}</div>
            <div className="small muted">{hover !== null ? rows[hover].label : centerLabel}</div>
          </div>
        </div>
      </div>
      <div className="donut-legend">
        {rows.map((row, i) => (
          <div key={row.label} className={hover === i ? 'hover' : ''} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
            <i style={{ background: row.color || CAT[i % CAT.length] }} />
            <span className="ellipsis">{row.label}</span>
            <span className="num">{formatValue(row.value)}</span>
            <span className="num">{total ? `${((row.value / total) * 100).toFixed(1)}%` : '–'}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// Stacked columns (2–3 series of the same unit), 2px surface gap between segments.
export function StackedColumns({ data, xKey, series, height = 220, formatX = fmtDay, ariaLabel }) {
  const ref = useRef(null);
  const [width, setWidth] = useState(600);
  const [hover, setHover] = useState(null);
  useEffect(() => {
    if (!ref.current) return undefined;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(260, Math.floor(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const pad = { top: 12, right: 12, bottom: 26, left: 44 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const totals = data.map((d) => series.reduce((s, k) => s + (d[k.key] || 0), 0));
  const { top, step } = useMemo(() => {
    const max = Math.max(1, ...totals);
    const raw = max / 4;
    const exp = 10 ** Math.floor(Math.log10(raw));
    const f = raw / exp;
    const st = Math.max(1, (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * exp);
    return { top: Math.ceil(max / st) * st, step: st };
  }, [totals]);
  const band = plotW / Math.max(1, data.length);
  const barW = Math.max(3, Math.min(22, band - 3));
  const y = (v) => pad.top + plotH - (v / top) * plotH;
  const ticks = [];
  for (let v = 0; v <= top; v += step) ticks.push(v);
  const every = Math.ceil(data.length / Math.max(2, Math.floor(plotW / 64)));
  return (
    <div className="chart" ref={ref}>
      <div className="legend">{series.map((s, i) => <span key={s.key} className="legend-item"><span className="legend-rect" style={{ background: s.color || CAT[i] }} />{s.label}</span>)}</div>
      <svg height={height} role="img" aria-label={ariaLabel} onPointerLeave={() => setHover(null)}>
        {ticks.map((v) => (
          <g key={v}>
            <line className={v === 0 ? 'baseline' : 'gridline'} x1={pad.left} x2={pad.left + plotW} y1={y(v)} y2={y(v)} />
            <text className="tick" x={pad.left - 8} y={y(v)} dy="0.32em" textAnchor="end">{fmtCompact(v)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          let acc = 0;
          const cx = pad.left + band * i + band / 2;
          return (
            <g key={d[xKey]} onPointerEnter={() => setHover(i)}>
              <rect x={pad.left + band * i} y={pad.top} width={band} height={plotH} fill="transparent" />
              {series.map((s, si) => {
                const v = d[s.key] || 0;
                if (!v) return null;
                const y0 = y(acc);
                acc += v;
                const y1 = y(acc);
                const isTop = series.slice(si + 1).every((n) => !(d[n.key] > 0));
                const h = Math.max(1, y0 - y1 - (si > 0 ? 2 : 0));
                const rr = isTop ? Math.min(4, barW / 2, h) : 0;
                const x0 = cx - barW / 2;
                const path = `M${x0},${y1 + h}V${y1 + rr}Q${x0},${y1} ${x0 + rr},${y1}H${x0 + barW - rr}Q${x0 + barW},${y1} ${x0 + barW},${y1 + rr}V${y1 + h}Z`;
                return <path key={s.key} d={path} fill={s.color || CAT[si]} opacity={hover === null || hover === i ? 1 : 0.55} />;
              })}
            </g>
          );
        })}
        {data.map((d, i) => (i % every === 0 || i === data.length - 1) && (
          <text key={d[xKey]} className="tick" x={pad.left + band * i + band / 2} y={height - 8} textAnchor="middle">{formatX(d[xKey])}</text>
        ))}
      </svg>
      {hover !== null && (
        <div className="tooltip" style={{ left: Math.min(width - 160, Math.max(0, pad.left + band * hover + band / 2 + 10)), top: 30 }}>
          <div className="tooltip-title">{formatX(data[hover][xKey])}</div>
          {series.map((s, i) => (
            <div key={s.key} className="tooltip-row"><span className="tooltip-key" style={{ background: s.color || CAT[i], height: 8 }} />{s.label}<span className="spacer" /><strong>{fmt(data[hover][s.key] || 0)}</strong></div>
          ))}
          <div className="tooltip-row" style={{ borderTop: '1px solid var(--border)', marginTop: 4, paddingTop: 4 }}>Total<span className="spacer" /><strong>{fmt(totals[hover])}</strong></div>
        </div>
      )}
    </div>
  );
}

// ---------- Controls ----------
const PRESETS = [{ value: 7, label: '7D' }, { value: 30, label: '30D' }, { value: 90, label: '90D' }];
const isoDay = (d) => new Date(d).toISOString().slice(0, 10);

// Date range: presets or a custom from/to. Value is { days } or { from, to } (YYYY-MM-DD).
export function RangeControl({ value, onChange, allowCustom = true }) {
  const custom = Boolean(value.from);
  const [draft, setDraft] = useState({ from: value.from || isoDay(Date.now() - 29 * 86400000), to: value.to || isoDay(Date.now()) });
  const invalid = !draft.from || !draft.to || draft.from > draft.to;
  return (
    <div className="range">
      <div className="segmented sm" role="group" aria-label="Date range">
        {PRESETS.map((p) => (
          <button key={p.value} type="button" aria-pressed={!custom && value.days === p.value} className={!custom && value.days === p.value ? 'selected' : ''} onClick={() => onChange({ days: p.value })}>{p.label}</button>
        ))}
        {allowCustom && <button type="button" aria-pressed={custom} className={custom ? 'selected' : ''} onClick={() => !invalid && onChange({ ...draft })}>Custom</button>}
      </div>
      {allowCustom && custom && (
        <>
          <input type="date" aria-label="From" value={draft.from} max={draft.to} onChange={(e) => { const d = { ...draft, from: e.target.value }; setDraft(d); if (d.from && d.from <= d.to) onChange(d); }} />
          <span className="muted">to</span>
          <input type="date" aria-label="To" value={draft.to} min={draft.from} max={isoDay(Date.now())} onChange={(e) => { const d = { ...draft, to: e.target.value }; setDraft(d); if (d.to && d.from <= d.to) onChange(d); }} />
        </>
      )}
    </div>
  );
}

// Converts a RangeControl value to API query params (custom "to" is inclusive of that day).
export function rangeQuery(value) {
  if (value.from) {
    const to = new Date(`${value.to}T00:00:00`);
    to.setDate(to.getDate() + 1);
    return { from: new Date(`${value.from}T00:00:00`).toISOString(), to: to.toISOString() };
  }
  return { days: value.days };
}
export const rangeLabel = (value) => (value.from ? `${value.from} to ${value.to}` : `last ${value.days} days`);

export function Toggle({ checked, onChange, label, disabled }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} className="toggle" disabled={disabled} onClick={() => onChange(!checked)} />;
}

export function Drawer({ title, onClose, children, footer }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <>
      <div className="drawer-bg" onClick={onClose} aria-hidden="true" />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={title}>
        <div className="drawer-head"><h2 style={{ fontSize: 17 }}>{title}</h2><button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={20} /></button></div>
        <div className="drawer-body">{children}</div>
        {footer && <div className="drawer-foot">{footer}</div>}
      </aside>
    </>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} type="button" role="tab" aria-selected={value === t.value} className={value === t.value ? 'selected' : ''} onClick={() => onChange(t.value)}>
          {t.label}{t.count !== undefined && <span className="tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------- Data helpers ----------
const csvCell = (v) => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  // Neutralise spreadsheet formulas and quote when needed.
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function downloadCsv(filename, columns, rows) {
  const lines = [columns.map((c) => csvCell(c.label)).join(',')];
  rows.forEach((r) => lines.push(columns.map((c) => csvCell(c.value ? c.value(r) : r[c.key])).join(',')));
  const blob = new Blob([`﻿${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const ExportButton = ({ onClick, label = 'Export CSV', disabled }) => (
  <button type="button" className="small" onClick={onClick} disabled={disabled}><Icon name="arrowRight" size={14} />{label}</button>
);

export const USER_STATUS = (u) => {
  if (u.isBanned) return <span className="tag bad">Banned</span>;
  if (u.isBlocked) return <span className="tag bad">Blocked</span>;
  if (u.isActive === false) return <span className="tag warn">Inactive</span>;
  return <span className="tag good">Active</span>;
};

export const ROLE_TAG = (role) => <span className={`tag ${role === 'agent' ? 'info' : role === 'admin' ? 'warn' : 'violet'}`}>{role}</span>;

export const GAME_TAG = {
  upcoming: <span className="tag info">Upcoming</span>,
  active: <span className="tag good">Active</span>,
  closed: <span className="tag warn">Closed</span>,
  result_declared: <span className="tag">Result declared</span>,
  cancelled: <span className="tag bad">Cancelled</span>,
};

export const BET_TAG = {
  pending: <span className="tag warn">Pending</span>,
  won: <span className="tag good">Won</span>,
  lost: <span className="tag">Lost</span>,
  cancelled: <span className="tag info">Refunded</span>,
};

export const Loading = ({ label = 'Loading…' }) => <div className="empty">{label}</div>;

// Previous equal-length period for a RangeControl value (for KPI deltas).
export function prevRangeQuery(value) {
  const cur = rangeQuery(value);
  const to = cur.to ? new Date(cur.to).getTime() : Date.now();
  const from = cur.from ? new Date(cur.from).getTime() : to - value.days * 86400000;
  const span = to - from;
  return { from: new Date(from - span).toISOString(), to: new Date(from).toISOString() };
}

export function UserCell({ user, sub }) {
  if (!user) return <span className="muted">Deleted user</span>;
  const name = user.name || 'Unknown';
  const parts = name.trim().split(/\s+/);
  const ini = `${parts[0]?.[0] || ''}${parts.length > 1 ? parts[parts.length - 1][0] : ''}`.toUpperCase();
  return (
    <span className="user-cell">
      <span className="avatar" aria-hidden="true">{ini}</span>
      <span style={{ minWidth: 0 }}>
        <Link to={`/admin/users/${user._id}`} className="ellipsis" style={{ display: 'block' }}>{name}</Link>
        {sub !== false && <span className="small muted ellipsis" style={{ display: 'block' }}>{sub || (user.username ? `@${user.username}` : user.email)}</span>}
      </span>
    </span>
  );
}

// Labelled form field with hint and inline error.
export function Field({ label, hint, error, children, className = '' }) {
  return (
    <label className={`field ${className}`}>
      {label}
      {children}
      {error ? <span className="field-error" role="alert">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export const newRequestId = () => (window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);

// Centered confirmation dialog.
export function Modal({ title, onClose, children, footer }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <>
      <div className="drawer-bg" onClick={onClose} aria-hidden="true" />
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="drawer-head"><h2 style={{ fontSize: 17 }}>{title}</h2><button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={20} /></button></div>
        <div className="drawer-body">{children}</div>
        {footer && <div className="drawer-foot">{footer}</div>}
      </div>
    </>
  );
}
