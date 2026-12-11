import { useEffect, useMemo, useRef, useState } from 'react';
import { fmt, fmtCompact } from '../format';
import { DataTable } from './ui';

// Chart specs follow the dataviz guidelines: hairline solid grid, 2px lines,
// <=24px bars with 4px rounded data-ends, legend for >=2 series, selective
// direct labels, crosshair/per-mark tooltips with keyboard support, table view.

const PAD = { top: 12, right: 64, bottom: 28, left: 48 };

function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    if (!ref.current) return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.floor(entry.contentRect.width))));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

// Clean axis maximum and step: 0 / 250 / 500 ... never 0 / 137 / 274.
function niceScale(max, ticks = 4) {
  if (!max || max <= 0) return { top: ticks, step: 1 };
  const raw = max / ticks;
  const exp = 10 ** Math.floor(Math.log10(raw));
  const f = raw / exp;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * exp;
  return { top: Math.ceil(max / step) * step, step };
}

function xTickIndexes(n, maxTicks) {
  if (n <= maxTicks) return [...Array(n).keys()];
  const every = Math.ceil((n - 1) / (maxTicks - 1));
  const out = [];
  for (let i = 0; i < n; i += every) out.push(i);
  if (out[out.length - 1] !== n - 1) {
    if (n - 1 - out[out.length - 1] < every / 2) out.pop();
    out.push(n - 1);
  }
  return out;
}

function YAxis({ scale, plotW, y }) {
  const ticks = [];
  for (let v = 0; v <= scale.top + 1e-9; v += scale.step) ticks.push(v);
  return (
    <g>
      {ticks.map((v) => (
        <g key={v}>
          <line className={v === 0 ? 'baseline' : 'gridline'} x1={PAD.left} x2={PAD.left + plotW} y1={y(v)} y2={y(v)} />
          <text className="tick" x={PAD.left - 8} y={y(v)} dy="0.32em" textAnchor="end">{fmtCompact(v)}</text>
        </g>
      ))}
    </g>
  );
}

function Tooltip({ x, y, width, title, rows }) {
  const left = Math.min(Math.max(x + 12, 0), width - 170);
  return (
    <div className="tooltip" style={{ left, top: Math.max(0, y) }}>
      <div className="tooltip-title">{title}</div>
      {rows.map((r) => (
        <div className="tooltip-row" key={r.label}>
          {r.color && <span className="tooltip-key" style={{ background: r.color }} />}
          <strong>{fmt(r.value)}</strong>
          <span className="muted">{r.label}</span>
        </div>
      ))}
    </div>
  );
}

export function Legend({ series, shape = 'line' }) {
  if (series.length < 2) return null;
  return (
    <div className="legend">
      {series.map((s) => (
        <span className="legend-item" key={s.key}>
          <span className={shape === 'line' ? 'legend-line' : 'legend-rect'} style={{ background: s.color }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

// Multi-series line chart sharing one y-axis (same unit only).
export function LineChart({ data, xKey, series, formatX, height = 220, ariaLabel }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const plotW = width - PAD.left - PAD.right;
  const plotH = height - PAD.top - PAD.bottom;
  const n = data.length;

  const scale = useMemo(() => niceScale(Math.max(0, ...data.flatMap((d) => series.map((s) => d[s.key] || 0)))), [data, series]);
  const x = (i) => PAD.left + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const y = (v) => PAD.top + plotH - (v / scale.top) * plotH;

  const paths = series.map((s) => ({
    ...s,
    d: data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d[s.key] || 0).toFixed(1)}`).join(''),
  }));

  // End labels only when they don't collide; otherwise legend + tooltip carry identity.
  const last = data[n - 1];
  const endYs = last ? series.map((s) => y(last[s.key] || 0)) : [];
  const endLabelsFit = endYs.every((a, i) => endYs.every((b, j) => i === j || Math.abs(a - b) >= 16));

  const pick = (clientX) => {
    const rect = ref.current.getBoundingClientRect();
    const rel = clientX - rect.left - PAD.left;
    const i = Math.round((rel / plotW) * (n - 1));
    setHover(Math.min(n - 1, Math.max(0, i)));
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowRight') setHover((h) => Math.min(n - 1, (h ?? -1) + 1));
    if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? n) - 1));
    if (e.key === 'Escape') setHover(null);
  };

  return (
    <div className="chart" ref={ref}>
      <Legend series={series} />
      <svg
        height={height}
        role="img"
        aria-label={ariaLabel}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onFocus={() => setHover((h) => h ?? n - 1)}
        onBlur={() => setHover(null)}
      >
        <YAxis scale={scale} plotW={plotW} y={y} />
        {xTickIndexes(n, Math.max(2, Math.floor(plotW / 70))).map((i) => (
          <text key={i} className="tick" x={x(i)} y={height - 8} textAnchor="middle">{formatX ? formatX(data[i][xKey]) : data[i][xKey]}</text>
        ))}
        {paths.map((p) => (
          <path key={p.key} d={p.d} fill="none" stroke={p.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {last && endLabelsFit && series.map((s, i) => (
          <text key={s.key} className="end-label" x={x(n - 1) + 8} y={endYs[i]} dy="0.32em">{fmtCompact(last[s.key] || 0)}</text>
        ))}
        {hover !== null && (
          <g>
            <line className="crosshair" x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + plotH} />
            {series.map((s) => (
              <circle key={s.key} cx={x(hover)} cy={y(data[hover][s.key] || 0)} r="4" fill={s.color} stroke="var(--surface-1)" strokeWidth="2" />
            ))}
          </g>
        )}
        <rect
          x={PAD.left}
          y={PAD.top}
          width={Math.max(0, plotW)}
          height={plotH}
          fill="transparent"
          onPointerMove={(e) => pick(e.clientX)}
          onPointerLeave={() => setHover(null)}
        />
      </svg>
      {hover !== null && (
        <Tooltip
          x={x(hover)}
          y={PAD.top + 20}
          width={width}
          title={formatX ? formatX(data[hover][xKey]) : data[hover][xKey]}
          rows={series.map((s) => ({ label: s.label, value: data[hover][s.key] || 0, color: s.color }))}
        />
      )}
    </div>
  );
}

const columnPath = (x, y, w, h, r = 4) => {
  const rr = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
};

// Single-series column chart (one colour for every bar; the title names the series).
export function ColumnChart({ data, xKey, valueKey, valueLabel, formatX, height = 200, ariaLabel }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const plotW = width - PAD.left - PAD.right;
  const plotH = height - PAD.top - PAD.bottom;
  const n = data.length;
  const band = plotW / Math.max(1, n);
  const barW = Math.max(2, Math.min(24, band - 2));
  const max = Math.max(0, ...data.map((d) => d[valueKey] || 0));
  const scale = niceScale(max);
  const y = (v) => PAD.top + plotH - (v / scale.top) * plotH;
  const cx = (i) => PAD.left + band * i + band / 2;
  const maxIndex = data.findIndex((d) => (d[valueKey] || 0) === max && max > 0);

  const onKeyDown = (e) => {
    if (e.key === 'ArrowRight') setHover((h) => Math.min(n - 1, (h ?? -1) + 1));
    if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? n) - 1));
    if (e.key === 'Escape') setHover(null);
  };

  return (
    <div className="chart" ref={ref}>
      <svg
        height={height}
        role="img"
        aria-label={ariaLabel}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onFocus={() => setHover((h) => h ?? n - 1)}
        onBlur={() => setHover(null)}
        onPointerLeave={() => setHover(null)}
      >
        <YAxis scale={scale} plotW={plotW} y={y} />
        {xTickIndexes(n, Math.max(2, Math.floor(plotW / 70))).map((i) => (
          <text key={i} className="tick" x={cx(i)} y={height - 8} textAnchor="middle">{formatX ? formatX(data[i][xKey]) : data[i][xKey]}</text>
        ))}
        {data.map((d, i) => {
          const v = d[valueKey] || 0;
          const h = PAD.top + plotH - y(v);
          return (
            <g key={d[xKey]} onPointerEnter={() => setHover(i)}>
              {/* Hit target spans the whole band, not just the painted bar. */}
              <rect x={PAD.left + band * i} y={PAD.top} width={band} height={plotH} fill="transparent" />
              {h > 0 && (
                <path className={`bar ${hover === i ? 'hover' : ''}`} d={columnPath(cx(i) - barW / 2, y(v), barW, h)} fill="var(--series-1)" />
              )}
            </g>
          );
        })}
        {maxIndex >= 0 && (
          <text className="end-label" x={cx(maxIndex)} y={y(max) - 6} textAnchor="middle">{fmtCompact(max)}</text>
        )}
      </svg>
      {hover !== null && data[hover] && (
        <Tooltip
          x={cx(hover)}
          y={PAD.top + 20}
          width={width}
          title={formatX ? formatX(data[hover][xKey]) : data[hover][xKey]}
          rows={[{ label: valueLabel, value: data[hover][valueKey] || 0, color: 'var(--series-1)' }]}
        />
      )}
    </div>
  );
}

// Ranked horizontal bars for a handful of categories; value printed at the tip column.
export function BarList({ rows, labelKey, valueKey, formatLabel, valueLabel }) {
  const max = Math.max(1, ...rows.map((r) => r[valueKey] || 0));
  if (!rows.length) return <div className="empty">No data in this range.</div>;
  return (
    <div className="barlist" role="list">
      {rows.map((r) => (
        <div className="barlist-row" role="listitem" key={r[labelKey]} title={`${formatLabel ? formatLabel(r[labelKey]) : r[labelKey]}: ${fmt(r[valueKey])} ${valueLabel || ''}`}>
          <span>{formatLabel ? formatLabel(r[labelKey]) : r[labelKey]}</span>
          <div className="barlist-track">
            <div className="barlist-bar" style={{ width: `${((r[valueKey] || 0) / max) * 100}%` }} />
          </div>
          <span className="num">{fmt(r[valueKey])}</span>
        </div>
      ))}
    </div>
  );
}

// Card wrapper with a "Table" toggle so every value is reachable without hovering.
export function ChartCard({ title, subtitle, table, children }) {
  const [showTable, setShowTable] = useState(false);
  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2>{title}</h2>
          {subtitle && <p className="muted small">{subtitle}</p>}
        </div>
        {table && (
          <button type="button" className="small" aria-pressed={showTable} onClick={() => setShowTable((v) => !v)}>
            {showTable ? 'Chart' : 'Table'}
          </button>
        )}
      </div>
      {showTable && table ? <DataTable columns={table.columns} rows={table.rows} /> : children}
    </section>
  );
}
