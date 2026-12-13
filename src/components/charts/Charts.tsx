/**
 * Gráficos SVG próprios, sem bibliotecas: poucos tipos, marcas finas, grade quase invisível,
 * tooltip ao passar o mouse e clique para ver as movimentações correspondentes.
 *
 * Cores de série na paleta do app, sobre o fundo #161514: --viz-in (receitas, sálvia) e
 * --viz-out (despesas, ocre-dourado). Texto nunca usa a cor da série.
 */
import { CsvButton } from "../ui/Exportable";
import { ReactNode, useLayoutEffect, useRef, useState } from "react";
import { formatMoney, formatMoneyShort } from "../../lib/money";

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** Ticks "redondos" para o eixo de valores. */
function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

interface Tip {
  x: number;
  y: number;
  content: ReactNode;
}

function Tooltip({ tip }: { tip: Tip | null }) {
  if (!tip) return null;
  return (
    <div className="viz-tip" style={{ left: tip.x, top: tip.y }}>
      {tip.content}
    </div>
  );
}

export interface Series {
  key: string;
  label: string;
  color: string;
}

/** Colunas agrupadas (ex.: receitas × despesas por mês). */
function GroupedColumnsChart({
  data,
  series,
  height = 220,
  onSelect,
  format = formatMoney,
  formatAxis = formatMoneyShort,
}: {
  data: { key: string; label: string; values: number[] }[];
  series: Series[];
  height?: number;
  onSelect?: (key: string) => void;
  format?: (v: number) => string;
  formatAxis?: (v: number) => string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const padL = 56;
  const padB = 24;
  const padT = 8;
  const max = Math.max(0, ...data.flatMap((d) => d.values));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1] || 1;
  const plotW = Math.max(0, width - padL - 8);
  const plotH = height - padB - padT;
  const band = data.length ? plotW / data.length : 0;
  const barW = Math.min(18, Math.max(4, (band - 12) / series.length - 2));
  const y = (v: number) => padT + plotH - (v / top) * plotH;

  return (
    <div ref={ref} className="viz" style={{ height }}>
      <Legend series={series} />
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={`Gráfico: ${series.map((s) => s.label).join(" e ")}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={width - 8} y1={y(t)} y2={y(t)} className="viz-grid" />
              <text x={padL - 8} y={y(t) + 4} textAnchor="end" className="viz-axis">
                {formatAxis(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const groupW = series.length * (barW + 2) - 2;
            const x0 = padL + i * band + (band - groupW) / 2;
            return (
              <g
                key={d.key}
                className={`viz-hit ${hover && hover !== d.key ? "dim" : ""}`}
                onMouseMove={(e) => {
                  setHover(d.key);
                  const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                  setTip({
                    x: e.clientX - r.left,
                    y: e.clientY - r.top,
                    content: (
                      <>
                        <div className="viz-tip-title">{d.label}</div>
                        {series.map((s, si) => (
                          <div key={s.key} className="viz-tip-row">
                            <span className="viz-key" style={{ background: s.color }} />
                            {s.label}
                            <b>{format(d.values[si])}</b>
                          </div>
                        ))}
                        {onSelect && <div className="viz-tip-hint">Clique para ver as movimentações</div>}
                      </>
                    ),
                  });
                }}
                onMouseLeave={() => {
                  setHover(null);
                  setTip(null);
                }}
                onClick={() => onSelect?.(d.key)}
                style={{ cursor: onSelect ? "pointer" : "default" }}
              >
                <rect x={padL + i * band} y={padT} width={band} height={plotH} fill="transparent" />
                {d.values.map((v, si) => {
                  const h = Math.max(0, (v / top) * plotH);
                  const x = x0 + si * (barW + 2);
                  return h > 0 ? <path key={si} d={topRounded(x, y(v), barW, h)} fill={series[si].color} /> : null;
                })}
                <text x={padL + i * band + band / 2} y={height - 6} textAnchor="middle" className="viz-axis">
                  {d.label}
                </text>
              </g>
            );
          })}
          <line x1={padL} x2={width - 8} y1={y(0)} y2={y(0)} className="viz-base" />
        </svg>
      )}
      <Tooltip tip={tip} />
    </div>
  );
}

/** Retângulo com cantos superiores arredondados (4px) e base reta. */
function topRounded(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

export function Legend({ series }: { series: Series[] }) {
  if (series.length < 2) return null;
  return (
    <div className="viz-legend">
      {series.map((s) => (
        <span key={s.key}>
          <span className="viz-key" style={{ background: s.color }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

/** Linha única (ex.: patrimônio registrado ao fim de cada mês) com cruz de leitura. */
function LineSeriesChart({
  data,
  color = "var(--viz-in)",
  height = 180,
  label,
}: {
  data: { key: string; label: string; value: number }[];
  color?: string;
  height?: number;
  label: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [idx, setIdx] = useState<number | null>(null);
  const padL = 56;
  const padB = 24;
  const padT = 10;
  const values = data.map((d) => d.value);
  const minV = Math.min(0, ...values);
  const maxV = Math.max(0, ...values);
  const step = niceTicks(maxV - minV || 1)[1] || 1;
  const lo = Math.floor(minV / step) * step;
  const hi = Math.max(lo + step, Math.ceil(maxV / step) * step);
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  const plotW = Math.max(0, width - padL - 16);
  const plotH = height - padB - padT;
  const x = (i: number) => padL + (data.length <= 1 ? plotW / 2 : (i / (data.length - 1)) * plotW);
  const y = (v: number) => padT + plotH - ((v - lo) / (hi - lo || 1)) * plotH;
  const path = data.map((d, i) => `${i ? "L" : "M"}${x(i)},${y(d.value)}`).join(" ");
  const last = data.length - 1;

  return (
    <div ref={ref} className="viz" style={{ height }}>
      {width > 0 && data.length > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={label}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const px = e.clientX - r.left;
            const i = data.length <= 1 ? 0 : Math.round(((px - padL) / plotW) * (data.length - 1));
            setIdx(Math.max(0, Math.min(last, i)));
          }}
          onMouseLeave={() => setIdx(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={width - 16} y1={y(t)} y2={y(t)} className={t === 0 ? "viz-base" : "viz-grid"} />
              <text x={padL - 8} y={y(t) + 4} textAnchor="end" className="viz-axis">
                {formatMoneyShort(t)}
              </text>
            </g>
          ))}
          <path d={`${path} L${x(last)},${y(Math.max(lo, 0))} L${x(0)},${y(Math.max(lo, 0))} Z`} fill={color} opacity={0.1} />
          <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {data.map((d, i) =>
            i === 0 || i === last || i % Math.ceil(data.length / 6) === 0 ? (
              <text key={d.key} x={x(i)} y={height - 6} textAnchor="middle" className="viz-axis">
                {d.label}
              </text>
            ) : null,
          )}
          <circle cx={x(last)} cy={y(data[last].value)} r={4} fill={color} stroke="var(--c-bg)" strokeWidth={2} />
          {idx != null && (
            <>
              <line x1={x(idx)} x2={x(idx)} y1={padT} y2={padT + plotH} className="viz-cross" />
              <circle cx={x(idx)} cy={y(data[idx].value)} r={4} fill={color} stroke="var(--c-bg)" strokeWidth={2} />
            </>
          )}
        </svg>
      )}
      {idx != null && (
        <div className="viz-tip" style={{ left: x(idx), top: y(data[idx].value) }}>
          <div className="viz-tip-title">{data[idx].label}</div>
          <b>{formatMoney(data[idx].value)}</b>
        </div>
      )}
    </div>
  );
}

/** Barras horizontais rotuladas (ex.: despesas por categoria), com marcador opcional de limite. */
export function BarList({
  rows,
  color = "var(--viz-out)",
  onSelect,
  format = formatMoney,
}: {
  rows: { key: string; label: string; value: number; limit?: number | null; note?: string }[];
  color?: string;
  onSelect?: (key: string) => void;
  format?: (v: number) => string;
}) {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.value, r.limit ?? 0)));
  return (
    <div className="barlist">
      {rows.map((r) => {
        const over = r.limit != null && r.value > r.limit;
        return (
          <button key={r.key} className="barlist-row" onClick={() => onSelect?.(r.key)} disabled={!onSelect} title={onSelect ? "Ver movimentações" : undefined}>
            <span className="barlist-label">{r.label}</span>
            <span className="barlist-track">
              <span className="barlist-bar" style={{ width: `${(Math.max(0, r.value) / max) * 100}%`, background: color }} />
              {r.limit != null && <span className="barlist-limit" style={{ left: `${(r.limit / max) * 100}%` }} title={`Limite: ${format(r.limit)}`} />}
            </span>
            <span className={`barlist-value ${over ? "over" : ""}`}>
              {format(r.value)}
              {r.note && <small>{r.note}</small>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ───────────── Alternativa em tabela (acessibilidade) ───────────── */

/**
 * Todo gráfico tem uma alternativa em tabela: os mesmos números, legíveis por leitores de tela e
 * fáceis de conferir. A preferência (gráfico ou tabela) vale para a sessão.
 */
function WithTable({ children, caption, head, rows }: { children: ReactNode; caption: string; head: string[]; rows: (string | number)[][] }) {
  const [table, setTable] = useState(false);
  return (
    <div className="viz-wrap">
      <span className="viz-toggle">
        <button className="link small" onClick={() => setTable((t) => !t)} aria-pressed={table}>
          {table ? "Ver como gráfico" : "Ver como tabela"}
        </button>
        <CsvButton name={caption} rows={() => [head, ...rows]} />
      </span>
      {table ? (
        <table className="ledger viz-table">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {head.map((h) => (
                <th key={h} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (j === 0 ? <th key={j} scope="row">{c}</th> : <td key={j} className="mono">{c}</td>))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div aria-hidden={false}>{children}</div>
      )}
    </div>
  );
}

export function GroupedColumns(props: Parameters<typeof GroupedColumnsChart>[0]) {
  const fmt = props.format ?? formatMoney;
  return (
    <WithTable
      caption={props.series.map((s) => s.label).join(" e ")}
      head={["", ...props.series.map((s) => s.label)]}
      rows={props.data.map((d) => [d.label, ...d.values.map((v) => fmt(v))])}
    >
      <GroupedColumnsChart {...props} />
    </WithTable>
  );
}

export function LineSeries(props: Parameters<typeof LineSeriesChart>[0]) {
  return (
    <WithTable caption={props.label} head={["", props.label]} rows={props.data.map((d) => [d.label, formatMoney(d.value)])}>
      <LineSeriesChart {...props} />
    </WithTable>
  );
}
